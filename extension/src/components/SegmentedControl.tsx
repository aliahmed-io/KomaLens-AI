import type { ReactNode } from "react";

export interface SegmentOption<T extends string> {
  value: T;
  label: string;
  shortLabel?: string;
  icon?: ReactNode;
}

interface SegmentedControlProps<T extends string> {
  label: string;
  value: T;
  options: readonly SegmentOption<T>[];
  onChange: (value: T) => void;
  size?: "sm" | "md";
}

/**
 * MengTo `segmented-field-menu` unified with KomaLens v2 Obsidian Studio tokens:
 * Charcoal housing (#161614, 1px subtle ivory hairline) with 4px inner padding;
 * selected segment reverses onto warm washi ivory (#F5F0E6).
 */
export function SegmentedControl<T extends string>({
  label,
  value,
  options,
  onChange,
  size = "md",
}: SegmentedControlProps<T>) {
  const padClass = size === "sm" ? "px-2.5 py-1 text-xs" : "px-3 py-1.5 text-xs";

  return (
    <div
      role="radiogroup"
      aria-label={label}
      className="inline-flex items-center gap-1 rounded-[6px] border border-[#F5F0E6]/12 bg-[#161614] p-1"
    >
      {options.map((opt) => {
        const selected = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            role="radio"
            aria-checked={selected}
            onClick={() => onChange(opt.value)}
            className={`inline-flex cursor-pointer items-center gap-1.5 rounded-[4px] font-medium transition-colors duration-150 ${padClass} ${
              selected
                ? "bg-[#F5F0E6] text-[#0C0C0B] shadow-[0_1px_2px_rgba(0,0,0,0.3)]"
                : "text-[#F5F0E6]/72 hover:bg-[#F5F0E6]/10 hover:text-[#F5F0E6]"
            }`}
          >
            {opt.icon ? (
              <span aria-hidden="true" className="inline-flex items-center">
                {opt.icon}
              </span>
            ) : null}
            <span className="hidden sm:inline">{opt.label}</span>
            <span className="sm:hidden">{opt.shortLabel ?? opt.label}</span>
          </button>
        );
      })}
    </div>
  );
}
