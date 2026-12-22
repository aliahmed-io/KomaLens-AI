/**
 * KomaLens-AI Studio Design Tokens (v2 — Tokyo Print-House Editorial System)
 * Anchored in MengTo `build-awwwards-quality-sites`, `editorial-portfolio-chapters`,
 * `align-diagonal-guides`, `segmented-field-menu`, and `cinematic-gsap-lenis-motion-system`.
 */

export const COLOR_TOKENS = {
  /** Deep obsidian sumi-e canvas for hero, dark studio chrome, and editorial bands */
  obsidianInk: "#0C0C0B",
  /** Elevated architectural charcoal slab */
  charcoalSlab: "#161614",
  /** Subtle dark hairline rule */
  obsidianRule: "rgba(245, 240, 230, 0.11)",
  /** Printmaker guide rail on dark surfaces */
  obsidianRail: "rgba(245, 240, 230, 0.18)",
  /** Warm archival Japanese print paper for light proof chapters & manga mount */
  washiIvory: "#F5F0E6",
  /** Secondary recessed ivory for inset ledgers */
  washiRecessed: "#EAE4D7",
  /** Pure bright print surface */
  washiBright: "#FBF8F2",
  /** Quiet technical metadata ink */
  ashOnDark: "#9B9589",
  ashOnLight: "#5A554C",
  /** Hairline rule on warm ivory */
  ivoryRule: "rgba(12, 12, 11, 0.14)",
  /** Printmaker corner registration mark */
  ivoryBracket: "rgba(12, 12, 11, 0.36)",
  /** Single unmistakable vermilion hanko stamp accent */
  vermilionSeal: "#E23D28",
  vermilionHover: "#C7321F",
  vermilionGlow: "rgba(226, 61, 40, 0.16)",
  /** Semantic status indicators */
  mossOk: "#3A8B64",
  amberWarn: "#D18A29",
} as const;

/** 8pt grid spacing scale */
export const SPACING_TOKENS = {
  xs: "4px",
  sm: "8px",
  md: "16px",
  lg: "24px",
  xl: "32px",
  xxl: "48px",
  chapter: "120px",
} as const;

export const RADIUS_TOKENS = {
  shell: "8px",
  frame: "2px",
  dock: "6px",
  segment: "4px",
} as const;

export const TYPOGRAPHY_TOKENS = {
  displaySerif: '"Cormorant Garamond", "Shippori Mincho", Georgia, serif',
  editorialSans: '"Space Grotesk", "Inter", system-ui, -apple-system, sans-serif',
  japaneseSerif: '"Shippori Mincho", Georgia, serif',
  monoSpec: '"JetBrains Mono", ui-monospace, SFMono-Regular, monospace',
  comicLatin: '"Comic Neue", "Bangers", "Trebuchet MS", sans-serif',
  comicArabic: '"Cairo", "Tajawal", "Segoe UI", Tahoma, sans-serif',
} as const;

export const MOTION_TOKENS = {
  /** Single-clock optical scanline sweep duration (ms) */
  scanDurationMs: 1180,
  /** Editorial section entrance (ms) */
  chapterRevealMs: 760,
  /** Staggered word reveal step (s) */
  wordStaggerSec: 0.065,
  /** Control feedback (ms) */
  controlMs: 180,
  /** Cinematic deceleration curve */
  easeEditorial: "cubic-bezier(0.16, 1, 0.3, 1)",
} as const;

export type ColorTokenName = keyof typeof COLOR_TOKENS;
export type SpacingTokenName = keyof typeof SPACING_TOKENS;
export type RadiusTokenName = keyof typeof RADIUS_TOKENS;
