import { useEffect, useRef, useState, type CSSProperties } from "react";

interface WordRevealProps {
  text: string;
  as?: "h1" | "h2" | "h3" | "p";
  className?: string;
  immediate?: boolean;
}

/**
 * MengTo `staggered-word-reveal` component:
 * - Preserves full accessible sentence via `aria-label`
 * - Hides split spans with `aria-hidden="true"`
 * - Triggers once at ~20% viewport intersection; renders settled immediately under reduced motion
 */
export function WordReveal({
  text,
  as = "h2",
  className = "",
  immediate = false,
}: WordRevealProps) {
  const ref = useRef<HTMLElement | null>(null);
  const [visible, setVisible] = useState<boolean>(() => {
    if (immediate) return true;
    if (typeof window !== "undefined") {
      return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    }
    return false;
  });

  useEffect(() => {
    if (visible) return;
    const node = ref.current;
    if (!node || typeof IntersectionObserver === "undefined") {
      setVisible(true);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { threshold: 0.18, rootMargin: "0px 0px -6% 0px" },
    );

    observer.observe(node);
    return () => observer.disconnect();
  }, [visible]);

  const words = text.trim().split(/\s+/);
  const Tag = as;

  return (
    <Tag
      ref={ref as never}
      aria-label={text}
      className={`${visible ? "kl-word-visible" : ""} ${className}`}
    >
      {words.map((word, idx) => (
        <span key={`${word}-${idx}`} aria-hidden="true" className="kl-word-mask mr-[0.26em] last:mr-0">
          <span
            className="kl-word-inner"
            style={{ "--word-index": idx } as CSSProperties}
          >
            {word}
          </span>
        </span>
      ))}
    </Tag>
  );
}
