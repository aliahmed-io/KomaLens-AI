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
import { fitTextInBubble, resolveFontFamily } from "../lib/textLayout";
import { MOTION_TOKENS } from "../tokens/designTokens";
import type {
  BubbleResult,
  FontPreset,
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
  onPeekBubble?: (bubble: BubbleResult | null) => void;
  scanTriggerKey: number;
  pageLabel?: string;
  fontPreset?: FontPreset;
  fontScale?: number;
  forceOriginal?: boolean;
}

export function MangaStage({
  sourceImageUrl,
  translation,
  targetLang,
  viewMode,
  isTranslating,
  selectedBubbleId,
  onSelectBubble,
  onPeekBubble,
  scanTriggerKey,
  pageLabel,
  fontPreset = "comic",
  fontScale = 1.0,
  forceOriginal = false,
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
    if (!translation || viewMode === "original" || forceOriginal) {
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
  }, [translation, viewMode, forceOriginal, scanPose.active, scanPose.reveal, wipePercent]);

  const handleEnterBubble = useCallback(
    (bubble: BubbleResult) => {
      setHoveredBubbleId(bubble.id);
      onPeekBubble?.(bubble);
    },
    [onPeekBubble],
  );

  const handleLeaveBubble = useCallback(
    (bubbleId: string) => {
      setHoveredBubbleId((prev) => (prev === bubbleId ? null : prev));
      onPeekBubble?.(null);
    },
    [onPeekBubble],
  );

  return (
    <div className="relative mx-auto w-full max-w-[740px] select-none">
      {pageLabel ? (
        <div className="mb-1.5 flex items-center justify-between border-b border-[#141413]/14 pb-1">
          <span className="kl-font-mono text-[11px] font-medium text-[#52504B]">
            {pageLabel}
          </span>
          {translation ? (
            <span className="kl-font-mono text-[10px] text-[#52504B]">
              {translation.bubbles.length} bubbles · {translation.cache_hit ? "CACHED" : `${translation.timings.total_ms.toFixed(0)} ms`}
            </span>
          ) : null}
        </div>
      ) : null}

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
                  fontScale,
                );

                return (
                  <button
                    key={bubble.id}
                    type="button"
                    onMouseEnter={() => handleEnterBubble(bubble)}
                    onMouseLeave={() => handleLeaveBubble(bubble.id)}
                    onFocus={() => handleEnterBubble(bubble)}
                    onBlur={() => handleLeaveBubble(bubble.id)}
                    onClick={() => onSelectBubble(bubble.id)}
                    aria-label={`Bubble ${bubble.reading_order}: ${bubble.translated_text}. Original Japanese: ${bubble.original_ja}`}
                    style={{
                      left: `${left}px`,
                      top: `${top}px`,
                      width: `${width}px`,
                      height: `${height}px`,
                      opacity: revealedByScan ? 1 : 0,
                    }}
                    className={`pointer-events-auto absolute flex cursor-pointer items-center justify-center rounded-full border bg-transparent px-1 text-center transition-[opacity,border-color] duration-150 focus-visible:outline-none ${
                      revealedByScan ? "kl-bubble-revealed" : ""
                    } ${
                      isSelected
                        ? "border-dashed border-[#D93829]/85"
                        : isPeeking
                          ? "border-transparent"
                          : "border-transparent"
                    }`}
                  >
                    <span
                      dir={plan.direction}
                      style={{
                        fontSize: `${plan.fontSizePx}px`,
                        lineHeight: plan.lineHeight,
                        fontFamily: resolveFontFamily(fontPreset, plan.isArabic),
                        color: bubble.text_color_hex ?? "#141413",
                        textShadow:
                          bubble.kind === "text_free"
                            ? "-2px -2px 0 #FDFBF7, 2px -2px 0 #FDFBF7, -2px 2px 0 #FDFBF7, 2px 2px 0 #FDFBF7, 0 0 6px #FDFBF7"
                            : undefined,
                      }}
                      className={`block max-w-[90%] ${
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

      {/* MengTo reveal-ink-on-hover: Fixed non-reflowing Ink-Proof Peek Card (CLS = 0, zero scroll glitch) */}
      {!onPeekBubble && activePeekBubble && translation ? (
        <div
          role="status"
          aria-live="polite"
          className="pointer-events-none fixed bottom-4 left-1/2 z-50 w-[min(680px,calc(100vw-32px))] -translate-x-1/2 border border-[#141413]/28 bg-[#FDFBF7]/98 px-4 py-2.5 text-sm text-[#141413] shadow-[0_12px_36px_rgba(20,20,19,0.22)] backdrop-blur-sm"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-[2px] bg-[#D93829] kl-font-mono text-[11px] font-semibold text-[#F8F5EE]">
                {activePeekBubble.reading_order}
              </span>
              <span className="kl-font-serif truncate text-sm font-semibold text-[#141413]">
                {activePeekBubble.original_ja}
              </span>
            </div>
            <span className="kl-font-mono shrink-0 text-[11px] text-[#52504B]">
              OCR {Math.round(activePeekBubble.ocr_confidence * 100)}%
            </span>
          </div>
          {activePeekBubble.literal_note ? (
            <p className="mt-1 truncate text-[11px] text-[#52504B]">
              {activePeekBubble.literal_note}
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
