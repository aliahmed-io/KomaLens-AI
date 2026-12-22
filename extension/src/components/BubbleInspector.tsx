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
      <aside className="kl-brackets-dark border border-[#F5F0E6]/12 p-5 text-[#F5F0E6]">
        <div className="flex items-center gap-2 text-sm font-semibold">
          <Layers className="h-4 w-4 text-[#E23D28]" aria-hidden="true" />
          <h2>Bubble Inspector</h2>
        </div>
        <p className="mt-2.5 text-xs leading-relaxed text-[#9B9589]">
          Translate any plate to inspect detected regions, per-stage pipeline latency,
          and live-edit localized dialogue right on the canvas.
        </p>
      </aside>
    );
  }

  const { timings } = translation;

  return (
    <aside className="kl-brackets-dark flex flex-col gap-4 border border-[#F5F0E6]/12 p-4 text-[#F5F0E6]">
      {/* Header + Cache Badge */}
      <div className="flex items-center justify-between border-b border-[#F5F0E6]/12 pb-3">
        <div className="flex items-center gap-2">
          <Layers className="h-4 w-4 text-[#E23D28]" aria-hidden="true" />
          <h2 className="text-sm font-semibold text-[#F5F0E6]">
            Inspector ({translation.bubbles.length})
          </h2>
        </div>
        <span
          className={`kl-font-mono rounded-[2px] px-2 py-0.5 text-[10px] font-medium ${
            translation.cache_hit
              ? "bg-[#3A8B64]/20 text-[#86EFAC]"
              : "bg-[#F5F0E6]/10 text-[#9B9589]"
          }`}
        >
          {translation.cache_hit ? "SHA-256 HIT" : "LIVE RUN"}
        </span>
      </div>

      {/* Real Per-Stage Timings Grid */}
      <div>
        <div className="mb-2 flex items-center gap-1.5 text-[11px] font-medium text-[#9B9589]">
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
              className="border border-[#F5F0E6]/10 bg-[#0C0C0B]/80 px-2.5 py-2"
            >
              <div className="text-[10px] text-[#9B9589]">{item.label}</div>
              <div className="kl-font-mono mt-0.5 text-sm font-semibold text-[#F5F0E6]">
                {item.value}
              </div>
            </div>
          ))}
        </div>
        <div className="mt-2.5 flex items-center justify-between border-t border-[#F5F0E6]/10 pt-2 text-[11px] text-[#9B9589]">
          <span className="truncate">{translation.backend_used}</span>
          <span className="kl-font-mono font-semibold text-[#F5F0E6]">
            {timings.total_ms.toFixed(0)} ms
          </span>
        </div>
      </div>

      {/* Editable Bubble List in Authentic RTL Reading Order */}
      <div className="flex flex-col gap-2.5">
        <div className="flex items-center gap-1.5 text-[11px] font-medium text-[#9B9589]">
          <Sparkles className="h-3.5 w-3.5 text-[#E23D28]" aria-hidden="true" />
          <span>Reading order (right-to-left)</span>
        </div>

        <div className="flex max-h-[470px] flex-col gap-2 overflow-y-auto pr-0.5">
          {translation.bubbles.map((bubble: BubbleResult) => {
            const selected = bubble.id === selectedBubbleId;
            return (
              <div
                key={bubble.id}
                onClick={() => onSelectBubble(bubble.id)}
                className={`border p-2.5 transition-colors ${
                  selected
                    ? "border-[#E23D28] bg-[#0C0C0B]"
                    : "border-[#F5F0E6]/10 bg-[#0C0C0B]/60 hover:border-[#F5F0E6]/28"
                }`}
              >
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-1.5">
                    <span
                      className={`kl-font-mono inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-[2px] text-[10px] font-semibold ${
                        selected
                          ? "bg-[#E23D28] text-[#F5F0E6]"
                          : "bg-[#F5F0E6]/14 text-[#F5F0E6]"
                      }`}
                    >
                      {bubble.reading_order}
                    </span>
                    <span className="kl-font-serif truncate text-xs font-medium text-[#F5F0E6]">
                      {bubble.original_ja}
                    </span>
                  </div>
                  <span className="kl-font-mono shrink-0 text-[10px] text-[#9B9589]">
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
                  className="w-full resize-none border border-[#F5F0E6]/14 bg-[#161614] px-2 py-1.5 text-xs text-[#F5F0E6] focus:border-[#E23D28]"
                />
              </div>
            );
          })}
        </div>
      </div>
    </aside>
  );
}
