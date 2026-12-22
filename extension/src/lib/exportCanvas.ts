import type {
  FontPreset,
  TargetLanguage,
  TranslatePageResponse,
} from "../types/komalens";
import { fitTextInBubble, resolveFontFamily } from "./textLayout";

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Failed to load translated image for export."));
    img.src = src;
  });
}

/**
 * Composite the cleaned inpainted manga plate + all re-lettered comic / Arabic RTL
 * bubbles (including live Inspector edits, font preset, and size scale) into a full-res PNG Blob.
 */
export async function renderTranslatedPageToBlob(
  translation: TranslatePageResponse,
  targetLang: TargetLanguage,
  fontPreset: FontPreset = "comic",
  fontScale: number = 1.0,
): Promise<Blob> {
  if ("fonts" in document) {
    await document.fonts.ready;
  }

  const baseImg = await loadImage(translation.cleaned_image_data_url);
  const canvas = document.createElement("canvas");
  canvas.width = translation.image_width;
  canvas.height = translation.image_height;

  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Could not initialize 2D export canvas.");
  }

  ctx.drawImage(baseImg, 0, 0, canvas.width, canvas.height);

  for (const bubble of translation.bubbles) {
    const { x, y, width, height } = bubble.bbox;
    const plan = fitTextInBubble(bubble.translated_text, width, height, targetLang, fontScale);
    const fontFamily = resolveFontFamily(fontPreset, plan.isArabic);

    ctx.save();
    ctx.font = `700 ${plan.fontSizePx}px ${fontFamily}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.direction = plan.direction;

    const lineStep = plan.fontSizePx * plan.lineHeight;
    const totalHeight = plan.lines.length * lineStep;
    const centerX = x + width / 2;
    const startY = y + height / 2 - totalHeight / 2 + lineStep / 2;

    const inkColor = bubble.text_color_hex ?? "#141413";
    const isFreeText = bubble.kind === "text_free";

    plan.lines.forEach((rawLine, idx) => {
      const displayLine = plan.isArabic ? rawLine : rawLine.toUpperCase();
      const drawY = startY + idx * lineStep;

      if (isFreeText) {
        ctx.lineJoin = "round";
        ctx.lineWidth = Math.max(4, Math.round(plan.fontSizePx * 0.22));
        ctx.strokeStyle = "#FDFBF7";
        ctx.strokeText(displayLine, centerX, drawY);
      }

      ctx.fillStyle = inkColor;
      ctx.fillText(displayLine, centerX, drawY);
    });

    ctx.restore();
  }

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) {
          resolve(blob);
        } else {
          reject(new Error("Canvas failed to encode PNG."));
        }
      },
      "image/png",
      1.0,
    );
  });
}

export async function downloadTranslatedPage(
  translation: TranslatePageResponse,
  targetLang: TargetLanguage,
  filePrefix: string,
  fontPreset: FontPreset = "comic",
  fontScale: number = 1.0,
): Promise<void> {
  const blob = await renderTranslatedPageToBlob(translation, targetLang, fontPreset, fontScale);
  const url = URL.createObjectURL(blob);
  const safeName = filePrefix.replace(/[^a-zA-Z0-9_-]+/g, "-").toLowerCase();
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `komalens-${safeName}-${targetLang}.png`;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function copyTranslatedPageToClipboard(
  translation: TranslatePageResponse,
  targetLang: TargetLanguage,
  fontPreset: FontPreset = "comic",
  fontScale: number = 1.0,
): Promise<void> {
  if (!navigator.clipboard || typeof ClipboardItem === "undefined") {
    throw new Error("Clipboard image copy is not supported in this browser context.");
  }
  const blob = await renderTranslatedPageToBlob(translation, targetLang, fontPreset, fontScale);
  await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
}
