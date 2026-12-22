import { Clock, Layers, Sparkles } from "lucide-react";
import type { BubbleResult, TranslatePageResponse } from "../types/komalens";

interface BubbleInspectorProps {
  translation: TranslatePageResponse | null;
  selectedBubbleId: string | null;
  onSelectBubble: (bubbleId: string) => void;
  onEditBubbleText: (bubbleId: string, nextText: string) => void;
}

export function BubbleInspector({
  translation,
  selectedBubbleId,
  onSelectBubble,
  onEditBubbleText,
}: BubbleInspectorProps) {
  if (!translation) {
    return (
      <aside className="kl-frame kl-frame-brackets p-5">
        <div className="flex items-center gap-2 text-sm font-semibold text-[#141413]">
          <Layers className="h-4 w-4 text-[#D93829]" aria-hidden="true" />
          <h2>Bubble Inspector</h2>
        </div>
        <p className="mt-2 text-xs leading-relaxed text-[#52504B]">
          Translate a page to inspect detected speech bubbles, per-stage pipeline
          timings, and edit any localized line live.
        </p>
      </aside>
    );
  }

  const { timings } = translation;

  return (
    <aside className="kl-frame kl-frame-brackets flex flex-col gap-4 p-4">
      {/* Header + Cache Badge */}
      <div className="flex items-center justify-between border-b border-[#141413]/14 pb-3">
        <div className="flex items-center gap-2">
          <Layers className="h-4 w-4 text-[#D93829]" aria-hidden="true" />
          <h2 className="text-sm font-semibold text-[#141413]">
            Bubble Inspector ({translation.bubbles.length})
          </h2>
        </div>
        <span
          className={`kl-font-mono rounded-[2px] px-2 py-0.5 text-[11px] font-medium ${
            translation.cache_hit
              ? "bg-[#2D6A4F]/12 text-[#2D6A4F]"
              : "bg-[#141413]/8 text-[#52504B]"
          }`}
        >
          {translation.cache_hit ? "SHA-256 HIT" : "LIVE RUN"}
        </span>
      </div>

      {/* Real Per-Stage Timings Grid */}
      <div>
        <div className="mb-2 flex items-center gap-1.5 text-xs font-medium text-[#52504B]">
          <Clock className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Pipeline telemetry</span>
        </div>
        <div className="grid grid-cols-2 gap-2">
          {[
            { label: "Detect", value: `${timings.detect_ms.toFixed(0)} ms` },
            { label: "OCR", value: `${timings.ocr_ms.toFixed(0)} ms` },
            { label: "Inpaint", value: `${timings.inpaint_ms.toFixed(0)} ms` },
            { label: "Translate", value: `${timings.translate_ms.toFixed(0)} ms` },
          ].map((item) => (
            <div
              key={item.label}
              className="border border-[#141413]/12 bg-[#EFECE3]/65 px-2.5 py-2"
            >
              <div className="text-[11px] text-[#52504B]">{item.label}</div>
              <div className="kl-font-mono text-sm font-semibold text-[#141413]">
                {item.value}
              </div>
            </div>
          ))}
        </div>
        <div className="mt-2 flex items-center justify-between border-t border-[#141413]/10 pt-2 text-[11px] text-[#52504B]">
          <span className="truncate">{translation.backend_used}</span>
          <span className="kl-font-mono font-semibold text-[#141413]">
            {timings.total_ms.toFixed(0)} ms total
          </span>
        </div>
      </div>

      {/* Editable Bubble List in Authentic RTL Reading Order */}
      <div className="flex flex-col gap-2.5">
        <div className="flex items-center gap-1.5 text-xs font-medium text-[#52504B]">
          <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Reading order (right-to-left)</span>
        </div>

        <div className="flex max-h-[460px] flex-col gap-2 overflow-y-auto pr-0.5">
          {translation.bubbles.map((bubble: BubbleResult) => {
            const selected = bubble.id === selectedBubbleId;
            return (
              <div
                key={bubble.id}
                onClick={() => onSelectBubble(bubble.id)}
                className={`border p-2.5 transition-colors ${
                  selected
                    ? "border-[#D93829] bg-[#FDFBF7]"
                    : "border-[#141413]/14 bg-[#F8F5EE]/80 hover:border-[#141413]/30"
                }`}
              >
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="kl-font-mono inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-[2px] bg-[#141413] text-[11px] text-[#F8F5EE]">
                      {bubble.reading_order}
                    </span>
                    <span className="kl-font-serif truncate text-xs font-medium text-[#141413]">
                      {bubble.original_ja}
                    </span>
                  </div>
                  <span className="kl-font-mono shrink-0 text-[11px] text-[#52504B]">
                    {Math.round(bubble.ocr_confidence * 100)}%
                  </span>
                </div>

                <label className="sr-only" htmlFor={`edit-${bubble.id}`}>
                  Edit translation for bubble {bubble.reading_order}
                </label>
                <textarea
                  id={`edit-${bubble.id}`}
                  rows={2}
                  dir={bubble.direction}
                  value={bubble.translated_text}
                  onChange={(e) => onEditBubbleText(bubble.id, e.target.value)}
                  className="w-full resize-none border border-[#141413]/18 bg-[#FDFBF7] px-2 py-1.5 text-xs text-[#141413] focus:border-[#D93829]"
                />
              </div>
            );
          })}
        </div>
      </div>
    </aside>
  );
}
