import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from "react";
import { MoveHorizontal } from "lucide-react";
import { evaluateScanPose, type ScanPose } from "../lib/scanClock";
import { fitTextInBubble } from "../lib/textLayout";
import { MOTION_TOKENS } from "../tokens/designTokens";
import type {
  BubbleResult,
  TargetLanguage,
  TranslatePageResponse,
  ViewMode,
} from "../types/komalens";

interface MangaStageProps {
  sourceImageUrl: string;
  translation: TranslatePageResponse | null;
  targetLang: TargetLanguage;
  viewMode: ViewMode;
  isTranslating: boolean;
  selectedBubbleId: string | null;
  onSelectBubble: (bubbleId: string) => void;
  scanTriggerKey: number;
}

export function MangaStage({
  sourceImageUrl,
  translation,
  targetLang,
  viewMode,
  isTranslating,
  selectedBubbleId,
  onSelectBubble,
  scanTriggerKey,
}: MangaStageProps) {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const [renderedSize, setRenderedSize] = useState<{ w: number; h: number }>({
    w: 900,
    h: 1280,
  });
  const [wipePercent, setWipePercent] = useState<number>(52);
  const [draggingWipe, setDraggingWipe] = useState<boolean>(false);
  const [hoveredBubbleId, setHoveredBubbleId] = useState<string | null>(null);
  const [scanPose, setScanPose] = useState<ScanPose>({
    reveal: 1,
    beamAlpha: 0,
    active: false,
  });

  // Track rendered image dimensions for pixel-accurate bubble scaling
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setRenderedSize({ w: rect.width, h: rect.height });
      }
    };
    updateSize();
    const observer = new ResizeObserver(updateSize);
    observer.observe(el);
    return () => observer.disconnect();
  }, [sourceImageUrl, translation]);

  // Single-clock optical scanline sweep (MengTo project-scan-ui)
  useEffect(() => {
    if (scanTriggerKey === 0) return;

    const reducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    if (reducedMotion) {
      setScanPose({ reveal: 1, beamAlpha: 0, active: false });
      return;
    }

    let rafId = 0;
    const startTs = performance.now();
    const duration = MOTION_TOKENS.scanDurationMs;

    const tick = (now: number) => {
      const pose = evaluateScanPose(now - startTs, duration, false);
      setScanPose(pose);
      if (pose.active) {
        rafId = window.requestAnimationFrame(tick);
      }
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [scanTriggerKey]);

  const updateWipeFromClientX = useCallback((clientX: number) => {
    const el = stageRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const pct = ((clientX - rect.left) / Math.max(1, rect.width)) * 100;
    setWipePercent(Math.max(2, Math.min(98, pct)));
  }, []);

  const handleWipePointerDown = (e: PointerEvent<HTMLButtonElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    setDraggingWipe(true);
    updateWipeFromClientX(e.clientX);
  };

  const handleWipePointerMove = (e: PointerEvent<HTMLButtonElement>) => {
    if (!draggingWipe) return;
    updateWipeFromClientX(e.clientX);
  };

  const handleWipePointerUp = (e: PointerEvent<HTMLButtonElement>) => {
    if (draggingWipe) {
      e.currentTarget.releasePointerCapture(e.pointerId);
      setDraggingWipe(false);
    }
  };

  const handleWipeKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === "ArrowLeft") {
      e.preventDefault();
      setWipePercent((p) => Math.max(2, p - 4));
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      setWipePercent((p) => Math.min(98, p + 4));
    }
  };

  const scaleX = translation ? renderedSize.w / translation.image_width : 1;
  const scaleY = translation ? renderedSize.h / translation.image_height : 1;

  const activePeekBubble: BubbleResult | null = useMemo(() => {
    if (!translation || !hoveredBubbleId) return null;
    return translation.bubbles.find((b) => b.id === hoveredBubbleId) ?? null;
  }, [translation, hoveredBubbleId]);

  // Clip path for translated layer:
  // - "original": hidden
  // - "wipe": reveals translated layer to the left of wipePercent (or full scan sweep)
  // - "translated": reveals down to scanPose.reveal during active sweep
  const translatedClipPath = useMemo(() => {
    if (!translation || viewMode === "original") {
      return "inset(0 100% 0 0)";
    }
    if (scanPose.active) {
      const bottomClip = Math.max(0, (1 - scanPose.reveal) * 100);
      return `inset(0 0 ${bottomClip.toFixed(2)}% 0)`;
    }
    if (viewMode === "wipe") {
      const rightClip = Math.max(0, 100 - wipePercent);
      return `inset(0 ${rightClip.toFixed(2)}% 0 0)`;
    }
    return "inset(0 0 0 0)";
  }, [translation, viewMode, scanPose.active, scanPose.reveal, wipePercent]);

  return (
    <div className="relative mx-auto w-full max-w-[740px] select-none">
      <div
        ref={stageRef}
        className="relative w-full overflow-hidden border border-[#141413]/20 bg-[#FDFBF7] shadow-[0_12px_32px_rgba(20,20,19,0.12)]"
      >
        {/* Base Layer: Original Raw Japanese Manga Page */}
        <img
          src={sourceImageUrl}
          alt="Original Japanese manga page"
          className="block h-auto w-full"
          draggable={false}
        />

        {/* Translated Layer: Cleaned Inpainted Image + Auto-Fitted Comic/RTL Bubble Lettering */}
        {translation ? (
          <div
            className="pointer-events-none absolute inset-0"
            style={{ clipPath: translatedClipPath }}
          >
            <img
              src={translation.cleaned_image_data_url}
              alt="Inpainted manga page with Japanese bubble text erased"
              className="block h-full w-full"
              draggable={false}
            />

            {/* Accessible DOM/RTL Comic Lettering Overlay */}
            <div className="absolute inset-0">
              {translation.bubbles.map((bubble) => {
                const left = bubble.bbox.x * scaleX;
                const top = bubble.bbox.y * scaleY;
                const width = bubble.bbox.width * scaleX;
                const height = bubble.bbox.height * scaleY;

                const bubbleCenterRatio =
                  (bubble.bbox.y + bubble.bbox.height * 0.5) / translation.image_height;
                const revealedByScan = !scanPose.active || scanPose.reveal >= bubbleCenterRatio;
                const isSelected = selectedBubbleId === bubble.id;
                const isPeeking = hoveredBubbleId === bubble.id;

                const plan = fitTextInBubble(
                  bubble.translated_text,
                  width,
                  height,
                  targetLang,
                );

                return (
                  <button
                    key={bubble.id}
                    type="button"
                    onMouseEnter={() => setHoveredBubbleId(bubble.id)}
                    onMouseLeave={() =>
                      setHoveredBubbleId((prev) => (prev === bubble.id ? null : prev))
                    }
                    onFocus={() => setHoveredBubbleId(bubble.id)}
                    onBlur={() =>
                      setHoveredBubbleId((prev) => (prev === bubble.id ? null : prev))
                    }
                    onClick={() => onSelectBubble(bubble.id)}
                    aria-label={`Bubble ${bubble.reading_order}: ${bubble.translated_text}. Original Japanese: ${bubble.original_ja}`}
                    style={{
                      left: `${left}px`,
                      top: `${top}px`,
                      width: `${width}px`,
                      height: `${height}px`,
                      opacity: revealedByScan ? 1 : 0,
                    }}
                    className={`pointer-events-auto absolute flex cursor-pointer items-center justify-center rounded-lg border px-1.5 text-center transition-opacity duration-200 ${
                      revealedByScan ? "kl-bubble-revealed" : ""
                    } ${
                      isSelected
                        ? "border-dashed border-[#D93829]/80 bg-[#D93829]/5"
                        : isPeeking
                          ? "border-[#141413]/35 bg-[#F8F5EE]/25"
                          : "border-transparent hover:border-[#141413]/25"
                    }`}
                  >
                    <span
                      dir={plan.direction}
                      style={{
                        fontSize: `${plan.fontSizePx}px`,
                        lineHeight: plan.lineHeight,
                      }}
                      className={`block max-w-[88%] text-[#141413] ${
                        plan.isArabic ? "kl-bubble-arabic" : "kl-bubble-latin"
                      }`}
                    >
                      {plan.lines.map((line, lineIdx) => (
                        <span key={lineIdx} className="block">
                          {line}
                        </span>
                      ))}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}

        {/* MengTo project-scan-ui: Single-clock vermilion optical scanline sweep */}
        {scanPose.active || isTranslating ? (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 z-20"
            style={{
              transform: `translateY(${
                isTranslating && !scanPose.active
                  ? renderedSize.h * 0.35
                  : scanPose.reveal * renderedSize.h
              }px)`,
              opacity: isTranslating && !scanPose.active ? 0.85 : scanPose.beamAlpha,
            }}
          >
            {/* Directional light trail behind the beam */}
            <div
              className="h-14 w-full -translate-y-full"
              style={{
                background:
                  "linear-gradient(to top, rgba(217,56,41,0.28), rgba(217,56,41,0.0))",
              }}
            />
            {/* Razor-sharp vermilion emitter line */}
            <div className="h-[2px] w-full bg-[#D93829] shadow-[0_0_12px_rgba(217,56,41,0.9)]" />
          </div>
        ) : null}

        {/* Before / After Wipe Slider (only active in Wipe mode) */}
        {translation && viewMode === "wipe" && !scanPose.active ? (
          <>
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 z-20 w-[2px] bg-[#D93829]"
              style={{ left: `${wipePercent}%` }}
            />
            <button
              type="button"
              role="slider"
              aria-label="Before and after comparison wipe slider"
              aria-valuemin={2}
              aria-valuemax={98}
              aria-valuenow={Math.round(wipePercent)}
              onPointerDown={handleWipePointerDown}
              onPointerMove={handleWipePointerMove}
              onPointerUp={handleWipePointerUp}
              onPointerCancel={handleWipePointerUp}
              onKeyDown={handleWipeKeyDown}
              style={{ left: `${wipePercent}%` }}
              className="absolute top-1/2 z-30 flex h-10 w-10 -translate-x-1/2 -translate-y-1/2 cursor-ew-resize items-center justify-center rounded-full border border-[#F8F5EE] bg-[#141413] text-[#F8F5EE] shadow-[0_4px_16px_rgba(0,0,0,0.35)] transition-transform hover:scale-105"
            >
              <MoveHorizontal className="h-4 w-4" aria-hidden="true" />
            </button>

            {/* Minimal Wipe Side Labels */}
            <div className="pointer-events-none absolute top-3 left-3 z-20 rounded-[3px] bg-[#141413]/85 px-2 py-0.5 text-[11px] font-medium text-[#F8F5EE]">
              Translated ({targetLang.toUpperCase()})
            </div>
            <div className="pointer-events-none absolute top-3 right-3 z-20 rounded-[3px] bg-[#141413]/85 px-2 py-0.5 text-[11px] font-medium text-[#F8F5EE]">
              Original (JA)
            </div>
          </>
        ) : null}
      </div>

      {/* MengTo reveal-ink-on-hover: Floating Ink-Proof Peek Card (non-clipping, outside mask) */}
      {activePeekBubble && translation ? (
        <div
          role="status"
          aria-live="polite"
          className="kl-frame-brackets mt-3 border border-[#141413]/20 bg-[#FDFBF7] px-4 py-3 text-sm text-[#141413]"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#141413]/12 pb-2">
            <div className="flex items-center gap-2">
              <span className="inline-flex h-5 w-5 items-center justify-center rounded-[2px] bg-[#D93829] kl-font-mono text-[11px] font-semibold text-[#F8F5EE]">
                {activePeekBubble.reading_order}
              </span>
              <span className="kl-font-serif text-base font-semibold text-[#141413]">
                {activePeekBubble.original_ja}
              </span>
            </div>
            <span className="kl-font-mono text-xs text-[#52504B]">
              OCR {Math.round(activePeekBubble.ocr_confidence * 100)}%
            </span>
          </div>
          {activePeekBubble.literal_note ? (
            <p className="mt-2 text-xs leading-relaxed text-[#52504B]">
              {activePeekBubble.literal_note}
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
