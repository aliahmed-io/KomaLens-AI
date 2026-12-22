/**
 * KomaLens-AI Design Tokens
 * Grounded in MengTo `light-mode-paper-technical`, `framed-grid-layout`,
 * `segmented-field-menu`, and Japanese editorial ink-and-paper craft.
 */

export const COLOR_TOKENS = {
  /** Warm Japanese washi manuscript paper */
  washiPaper: "#F8F5EE",
  /** Secondary recessed paper tone for controls & inspector headers */
  washiRecessed: "#EFECE3",
  /** Pure bright print surface for active plates & speech bubbles */
  washiBright: "#FDFBF7",
  /** Sumi ink primary foreground & outer architectural framing */
  sumiInk: "#141413",
  /** Softened sumi charcoal for secondary metadata */
  sumiMuted: "#52504B",
  /** Hairline 1px editorial rule */
  sumiHairline: "rgba(20, 20, 19, 0.14)",
  /** Printmaker L-bracket registration mark */
  sumiBracket: "rgba(20, 20, 19, 0.36)",
  /** Diagonal technical hatch texture (< 0.04 opacity) */
  sumiHatch: "rgba(20, 20, 19, 0.032)",
  /** Restrained vermilion hanko stamp accent — active live states & primary action ONLY */
  hankoVermilion: "#D93829",
  hankoVermilionHover: "#B92D20",
  hankoTint: "rgba(217, 56, 41, 0.10)",
  /** Semantic status indicators */
  mossOk: "#2D6A4F",
  amberWarn: "#B4690E",
} as const;

/** 8pt grid spacing scale */
export const SPACING_TOKENS = {
  xs: "4px",
  sm: "8px",
  md: "16px",
  lg: "24px",
  xl: "32px",
  xxl: "48px",
} as const;

export const RADIUS_TOKENS = {
  /** Outer architectural shell radius (softly framed per light-mode-paper-technical) */
  shell: "12px",
  /** Internal technical frames stay crisp & rectangular */
  frame: "2px",
  /** Segmented dock housing & active plate */
  dock: "6px",
  segment: "4px",
} as const;

export const TYPOGRAPHY_TOKENS = {
  editorialSans: '"Space Grotesk", "Inter", system-ui, -apple-system, sans-serif',
  editorialSerif: '"Shippori Mincho", "Georgia", serif',
  monoSpec: '"JetBrains Mono", ui-monospace, SFMono-Regular, monospace',
  comicLatin: '"Comic Neue", "Bangers", "Trebuchet MS", sans-serif',
  comicArabic: '"Cairo", "Tajawal", "Segoe UI", Tahoma, sans-serif',
} as const;

export const MOTION_TOKENS = {
  /** Single-clock optical scanline sweep duration (ms) */
  scanDurationMs: 1180,
  /** Bubble reveal settle duration (ms) */
  bubbleRevealMs: 320,
  /** Ink-on-hover tooltip entrance (ms) */
  peekMs: 160,
  /** Crisp deceleration curve */
  easeEditorial: "cubic-bezier(0.22, 1, 0.36, 1)",
} as const;

export type ColorTokenName = keyof typeof COLOR_TOKENS;
export type SpacingTokenName = keyof typeof SPACING_TOKENS;
export type RadiusTokenName = keyof typeof RADIUS_TOKENS;
