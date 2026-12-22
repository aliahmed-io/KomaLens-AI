import type { FontPreset, TargetLanguage, TextDirection } from "../types/komalens";

export interface BubbleLayoutPlan {
  lines: string[];
  fontSizePx: number;
  lineHeight: number;
  direction: TextDirection;
  isArabic: boolean;
}

const ARABIC_CHAR_RE = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]/;

/**
 * Resolve CSS font-family stack for the selected comic / Arabic lettering preset.
 */
export function resolveFontFamily(preset: FontPreset, isArabic: boolean): string {
  if (isArabic) {
    if (preset === "arabic-tajawal") {
      return '"Tajawal", "Cairo", "Segoe UI", Tahoma, sans-serif';
    }
    return '"Cairo", "Tajawal", "Segoe UI", Tahoma, sans-serif';
  }
  switch (preset) {
    case "wild":
      return '"Bangers", "Comic Neue", "Trebuchet MS", sans-serif';
    case "editorial":
      return '"Space Grotesk", "Inter", system-ui, sans-serif';
    case "comic":
    default:
      return '"Comic Neue", "Trebuchet MS", "Arial Narrow", sans-serif';
  }
}

/**
 * Determine whether text should render right-to-left (Arabic target or Arabic script).
 */
export function resolveDirection(targetLang: TargetLanguage, text: string): TextDirection {
  if (targetLang === "ar" || ARABIC_CHAR_RE.test(text)) {
    return "rtl";
  }
  return "ltr";
}

function estimateLineWidthPx(line: string, fontSizePx: number, isArabic: boolean): number {
  const avgFactor = isArabic ? 0.54 : 0.6;
  let units = 0;
  for (const ch of line) {
    if (ch === " ") {
      units += 0.32;
    } else if ("ilI1!.,:;'|".includes(ch)) {
      units += 0.34;
    } else if ("mwMW".includes(ch)) {
      units += 0.85;
    } else {
      units += avgFactor;
    }
  }
  return units * fontSizePx;
}

/**
 * Wrap words into balanced lines that fit within `maxWidthPx` and actively eliminate
 * orphan single words on the final line (authentic comic lettering diamond/oval balance).
 */
export function wrapBalancedLines(
  text: string,
  maxWidthPx: number,
  fontSizePx: number,
  isArabic: boolean,
): string[] {
  const cleaned = text.trim().replace(/\s+/g, " ");
  if (!cleaned) return [];

  const words = cleaned.split(" ");
  if (words.length <= 1) return [cleaned];

  const greedyLines: string[] = [];
  let current = words[0] ?? "";
  for (let i = 1; i < words.length; i += 1) {
    const word = words[i];
    if (word === undefined) continue;
    const candidate = `${current} ${word}`;
    if (estimateLineWidthPx(candidate, fontSizePx, isArabic) <= maxWidthPx) {
      current = candidate;
    } else {
      greedyLines.push(current);
      current = word;
    }
  }
  greedyLines.push(current);

  if (greedyLines.length <= 1) {
    return greedyLines;
  }

  const targetLines = greedyLines.length;
  const totalWidth = estimateLineWidthPx(cleaned, fontSizePx, isArabic);
  const idealLineWidth = Math.min(maxWidthPx, (totalWidth / targetLines) * 1.12);

  const balanced: string[] = [];
  let buf = words[0] ?? "";

  for (let i = 1; i < words.length; i += 1) {
    const word = words[i];
    if (word === undefined) continue;
    const remainingWords = words.length - i;
    const linesLeft = targetLines - balanced.length;

    const candidate = `${buf} ${word}`;
    const candWidth = estimateLineWidthPx(candidate, fontSizePx, isArabic);

    const shouldBreak =
      candWidth > maxWidthPx ||
      (linesLeft > 1 && candWidth > idealLineWidth && remainingWords >= linesLeft);

    if (shouldBreak) {
      balanced.push(buf);
      buf = word;
    } else {
      buf = candidate;
    }
  }
  balanced.push(buf);

  if (balanced.length >= 2) {
    const lastIdx = balanced.length - 1;
    const prevIdx = lastIdx - 1;
    const lastLine = balanced[lastIdx] ?? "";
    const prevLine = balanced[prevIdx] ?? "";
    const lastWords = lastLine.split(" ");
    const prevWords = prevLine.split(" ");

    if (lastWords.length === 1 && prevWords.length >= 3) {
      const movedWord = prevWords[prevWords.length - 1];
      if (movedWord !== undefined) {
        const candidateLast = `${movedWord} ${lastLine}`;
        if (estimateLineWidthPx(candidateLast, fontSizePx, isArabic) <= maxWidthPx) {
          balanced[prevIdx] = prevWords.slice(0, -1).join(" ");
          balanced[lastIdx] = candidateLast;
        }
      }
    }
  }

  return balanced;
}

/**
 * Compute optimal font size + balanced lines so translated comic dialogue fits
 * cleanly inside an elliptical speech bubble's safe interior, respecting user `fontScale`.
 */
export function fitTextInBubble(
  text: string,
  bubbleWidthPx: number,
  bubbleHeightPx: number,
  targetLang: TargetLanguage,
  fontScale: number = 1.0,
): BubbleLayoutPlan {
  const direction = resolveDirection(targetLang, text);
  const isArabic = direction === "rtl";
  const lineHeight = isArabic ? 1.32 : 1.18;

  const safeW = Math.max(36, bubbleWidthPx * 0.72);
  const safeH = Math.max(30, bubbleHeightPx * 0.68);

  const clampedScale = Math.max(0.7, Math.min(1.4, fontScale));
  const wordCount = text.trim().split(/\s+/).filter(Boolean).length;
  const sizeRatio = wordCount <= 2 ? 0.56 : 0.36;
  const minFont = 9;
  const maxFont = Math.min(120, Math.max(12, Math.floor(Math.min(safeW, safeH) * sizeRatio)));

  let bestSize = minFont;
  let bestLines = wrapBalancedLines(text, safeW, minFont, isArabic);

  for (let size = maxFont; size >= minFont; size -= 1) {
    const lines = wrapBalancedLines(text, safeW, size, isArabic);
    const widest = lines.reduce(
      (maxW, line) => Math.max(maxW, estimateLineWidthPx(line, size, isArabic)),
      0,
    );
    const totalH = lines.length * size * lineHeight;

    if (widest <= safeW && totalH <= safeH) {
      bestSize = size;
      bestLines = lines;
      break;
    }
  }

  // Apply user's global font size multiplier while keeping lines cleanly wrapped
  if (Math.abs(clampedScale - 1.0) > 0.01) {
    const scaledSize = Math.max(8, Math.min(128, Math.round(bestSize * clampedScale)));
    bestSize = scaledSize;
    bestLines = wrapBalancedLines(text, safeW * 1.06, scaledSize, isArabic);
  }

  return {
    lines: bestLines,
    fontSizePx: bestSize,
    lineHeight,
    direction,
    isArabic,
  };
}
