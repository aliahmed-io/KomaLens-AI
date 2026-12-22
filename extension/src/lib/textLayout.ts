import type { TargetLanguage, TextDirection } from "../types/komalens";

export interface BubbleLayoutPlan {
  lines: string[];
  fontSizePx: number;
  lineHeight: number;
  direction: TextDirection;
  isArabic: boolean;
}

const ARABIC_CHAR_RE = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]/;

/**
 * Determine whether text should render right-to-left (Arabic target or Arabic script).
 */
export function resolveDirection(targetLang: TargetLanguage, text: string): TextDirection {
  if (targetLang === "ar" || ARABIC_CHAR_RE.test(text)) {
    return "rtl";
  }
  return "ltr";
}

/**
 * Estimate visual character width factor in comic lettering (Arabic glyphs are slightly wider
 * due to cursive ligatures & diacritics; uppercase Latin comic lettering is ~0.58em average).
 */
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

  // Greedy pass first to find minimum line count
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

  // Rebalance lines toward equal visual width so no awkward orphan single word sits alone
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
      (linesLeft > 1 &&
        candWidth > idealLineWidth &&
        remainingWords >= linesLeft);

    if (shouldBreak) {
      balanced.push(buf);
      buf = word;
    } else {
      buf = candidate;
    }
  }
  balanced.push(buf);

  // Final orphan guard: if last line has 1 short word and previous line has >= 3 words, pull 1 word down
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
 * cleanly inside an elliptical speech bubble's safe interior.
 */
export function fitTextInBubble(
  text: string,
  bubbleWidthPx: number,
  bubbleHeightPx: number,
  targetLang: TargetLanguage,
): BubbleLayoutPlan {
  const direction = resolveDirection(targetLang, text);
  const isArabic = direction === "rtl";
  const lineHeight = isArabic ? 1.32 : 1.18;

  // Elliptical speech bubble safe interior (~72% width, ~68% height) centered inside bubble
  const safeW = Math.max(36, bubbleWidthPx * 0.72);
  const safeH = Math.max(30, bubbleHeightPx * 0.68);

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

  return {
    lines: bestLines,
    fontSizePx: bestSize,
    lineHeight,
    direction,
    isArabic,
  };
}
