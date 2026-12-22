import { fitTextInBubble } from "../lib/textLayout";
import type {
  TargetLanguage,
  TranslatePageResponse,
  TranslatorBackend,
} from "../types/komalens";

interface TranslatePageCommand {
  type: "KOMALENS_TRANSLATE_PAGE";
  targetLang: TargetLanguage;
  backend: TranslatorBackend;
}

interface ClearOverlaysCommand {
  type: "KOMALENS_CLEAR_OVERLAYS";
}

type ContentCommand = TranslatePageCommand | ClearOverlaysCommand;

const OVERLAY_ATTR = "data-komalens-overlay";
const PEEK_ID = "komalens-fixed-peek-bar";

function ensurePeekBar(): HTMLDivElement {
  const existing = document.getElementById(PEEK_ID) as HTMLDivElement | null;
  if (existing) return existing;
  const bar = document.createElement("div");
  bar.id = PEEK_ID;
  bar.style.position = "fixed";
  bar.style.bottom = "16px";
  bar.style.left = "50%";
  bar.style.transform = "translateX(-50%)";
  bar.style.zIndex = "2147483647";
  bar.style.maxWidth = "min(680px, calc(100vw - 32px))";
  bar.style.padding = "8px 14px";
  bar.style.background = "rgba(253, 251, 247, 0.98)";
  bar.style.color = "#141413";
  bar.style.border = "1px solid rgba(20, 20, 19, 0.30)";
  bar.style.boxShadow = "0 12px 36px rgba(20, 20, 19, 0.24)";
  bar.style.fontFamily = "system-ui, -apple-system, sans-serif";
  bar.style.fontSize = "12px";
  bar.style.pointerEvents = "none";
  bar.style.display = "none";
  document.body.appendChild(bar);
  return bar;
}

function findMangaImages(): HTMLImageElement[] {
  const imgs = Array.from(document.querySelectorAll("img"));
  return imgs.filter((img) => {
    const rect = img.getBoundingClientRect();
    const visible = rect.width >= 260 && rect.height >= 340;
    const hasSrc = Boolean(img.currentSrc || img.src);
    return visible && hasSrc && !img.hasAttribute(OVERLAY_ATTR);
  });
}

function clearAllOverlays(): void {
  document.querySelectorAll(`[${OVERLAY_ATTR}]`).forEach((el) => el.remove());
  const peek = document.getElementById(PEEK_ID);
  if (peek) peek.style.display = "none";
}

function mountOverlayOnImage(
  img: HTMLImageElement,
  result: TranslatePageResponse,
  targetLang: TargetLanguage,
): void {
  const parent = img.parentElement;
  if (!parent) return;

  const computedParentPos = window.getComputedStyle(parent).position;
  if (computedParentPos === "static") {
    parent.style.position = "relative";
  }

  parent.querySelectorAll(`[${OVERLAY_ATTR}="${img.src}"]`).forEach((el) => el.remove());

  const host = document.createElement("div");
  host.setAttribute(OVERLAY_ATTR, img.src);
  host.style.position = "absolute";
  host.style.left = `${img.offsetLeft}px`;
  host.style.top = `${img.offsetTop}px`;
  host.style.width = `${img.clientWidth}px`;
  host.style.height = `${img.clientHeight}px`;
  host.style.pointerEvents = "none";
  host.style.zIndex = "99999";

  const cleanedImg = document.createElement("img");
  cleanedImg.src = result.cleaned_image_data_url;
  cleanedImg.alt = "KomaLens translated manga layer";
  cleanedImg.style.width = "100%";
  cleanedImg.style.height = "100%";
  cleanedImg.style.display = "block";
  host.appendChild(cleanedImg);

  const peekBar = ensurePeekBar();
  const scaleX = img.clientWidth / result.image_width;
  const scaleY = img.clientHeight / result.image_height;

  for (const bubble of result.bubbles) {
    const bw = bubble.bbox.width * scaleX;
    const bh = bubble.bbox.height * scaleY;
    const plan = fitTextInBubble(bubble.translated_text, bw, bh, targetLang);

    const slot = document.createElement("div");
    slot.tabIndex = 0;
    slot.setAttribute("role", "note");
    slot.setAttribute("aria-label", `${bubble.translated_text} (${bubble.original_ja})`);
    slot.style.position = "absolute";
    slot.style.left = `${bubble.bbox.x * scaleX}px`;
    slot.style.top = `${bubble.bbox.y * scaleY}px`;
    slot.style.width = `${bw}px`;
    slot.style.height = `${bh}px`;
    slot.style.display = "flex";
    slot.style.alignItems = "center";
    slot.style.justifyContent = "center";
    slot.style.textAlign = "center";
    slot.style.pointerEvents = "auto";
    slot.style.cursor = "help";
    slot.style.color = bubble.text_color_hex ?? "#141413";
    slot.style.fontWeight = "700";
    slot.style.fontSize = `${plan.fontSizePx}px`;
    slot.style.lineHeight = String(plan.lineHeight);
    slot.style.fontFamily = plan.isArabic
      ? '"Cairo", "Tajawal", Tahoma, sans-serif'
      : '"Comic Neue", "Trebuchet MS", sans-serif';
    slot.style.textTransform = plan.isArabic ? "none" : "uppercase";
    if (bubble.kind === "text_free") {
      slot.style.textShadow =
        "-2px -2px 0 #FDFBF7, 2px -2px 0 #FDFBF7, -2px 2px 0 #FDFBF7, 2px 2px 0 #FDFBF7, 0 0 6px #FDFBF7";
    }
    slot.dir = plan.direction;
    slot.innerText = plan.lines.join("\n");

    const showPeek = () => {
      peekBar.style.display = "block";
      peekBar.textContent = `#${bubble.reading_order} ${bubble.original_ja}  ·  OCR ${Math.round(bubble.ocr_confidence * 100)}%${bubble.literal_note ? `  —  ${bubble.literal_note}` : ""}`;
    };
    const hidePeek = () => {
      peekBar.style.display = "none";
    };

    slot.addEventListener("mouseenter", showPeek);
    slot.addEventListener("mouseleave", hidePeek);
    slot.addEventListener("focus", showPeek);
    slot.addEventListener("blur", hidePeek);

    host.appendChild(slot);
  }

  parent.appendChild(host);
}

chrome.runtime.onMessage.addListener((message: unknown, _sender, sendResponse) => {
  const cmd = message as ContentCommand | undefined;
  if (!cmd) return false;

  if (cmd.type === "KOMALENS_CLEAR_OVERLAYS") {
    clearAllOverlays();
    sendResponse({ ok: true });
    return false;
  }

  if (cmd.type === "KOMALENS_TRANSLATE_PAGE") {
    void (async () => {
      const targets = findMangaImages();
      if (targets.length === 0) {
        sendResponse({
          ok: false,
          translatedCount: 0,
          error: "No large manga images found on this page.",
        });
        return;
      }

      let translatedCount = 0;
      for (const img of targets) {
        const imageUrl = img.currentSrc || img.src;
        const reply = (await chrome.runtime.sendMessage({
          type: "KOMALENS_FETCH_AND_TRANSLATE",
          imageUrl,
          targetLang: cmd.targetLang,
          backend: cmd.backend,
        })) as { ok: boolean; data?: TranslatePageResponse; error?: string };

        if (reply?.ok && reply.data) {
          mountOverlayOnImage(img, reply.data, cmd.targetLang);
          translatedCount += 1;
        }
      }

      sendResponse({ ok: translatedCount > 0, translatedCount });
    })();

    return true;
  }

  return false;
});
