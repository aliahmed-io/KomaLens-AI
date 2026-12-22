import { fitTextInBubble, resolveFontFamily } from "../lib/textLayout";
import type {
  FontPreset,
  ReaderSettings,
  TargetLanguage,
  TranslatePageResponse,
  TranslatorBackend,
} from "../types/komalens";

interface TranslatePageCommand {
  type: "KOMALENS_TRANSLATE_PAGE";
  targetLang: TargetLanguage;
  backend: TranslatorBackend;
  fontPreset?: FontPreset;
  fontScale?: number;
  glossary?: string;
}

interface TranslateSingleImageCommand {
  type: "KOMALENS_TRANSLATE_SINGLE_IMAGE";
  imageUrl: string;
  targetLang: TargetLanguage;
  backend: TranslatorBackend;
  fontPreset?: FontPreset;
  fontScale?: number;
  glossary?: string;
}

interface StartSnipCommand {
  type: "KOMALENS_START_SNIP";
  targetLang: TargetLanguage;
  backend: TranslatorBackend;
  fontPreset?: FontPreset;
  fontScale?: number;
  glossary?: string;
}

interface SetAutoScrollCommand {
  type: "KOMALENS_SET_AUTO_SCROLL";
  enabled: boolean;
  targetLang: TargetLanguage;
  backend: TranslatorBackend;
  fontPreset?: FontPreset;
  fontScale?: number;
  glossary?: string;
}

interface ClearOverlaysCommand {
  type: "KOMALENS_CLEAR_OVERLAYS";
}

type ContentCommand =
  | TranslatePageCommand
  | TranslateSingleImageCommand
  | StartSnipCommand
  | SetAutoScrollCommand
  | ClearOverlaysCommand;

const OVERLAY_ATTR = "data-komalens-overlay";
const PROCESSED_ATTR = "data-komalens-processed";
const PEEK_ID = "komalens-fixed-peek-bar";
const STORAGE_KEY = "komalens_settings";

let activeAutoScrollObserver: IntersectionObserver | null = null;
let autoScrollSettings: ReaderSettings = {
  targetLang: "en",
  backend: "auto",
  fontPreset: "comic",
  fontScale: 1.0,
  glossary: "",
  autoScroll: false,
};
let isPeekingRaw = false;

function isTypingElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return (
    tag === "INPUT" ||
    tag === "TEXTAREA" ||
    tag === "SELECT" ||
    target.isContentEditable
  );
}

function setAllOverlaysRawPeek(peekRaw: boolean): void {
  if (isPeekingRaw === peekRaw) return;
  isPeekingRaw = peekRaw;
  document.querySelectorAll<HTMLElement>(`[${OVERLAY_ATTR}]`).forEach((el) => {
    el.style.opacity = peekRaw ? "0" : "1";
    el.style.transition = "opacity 120ms ease";
  });
}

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
  document.querySelectorAll(`[${PROCESSED_ATTR}]`).forEach((el) =>
    el.removeAttribute(PROCESSED_ATTR),
  );
  const peek = document.getElementById(PEEK_ID);
  if (peek) peek.style.display = "none";
}

function populateBubblesOnHost(
  host: HTMLDivElement,
  hostW: number,
  hostH: number,
  result: TranslatePageResponse,
  targetLang: TargetLanguage,
  fontPreset: FontPreset,
  fontScale: number,
): void {
  const cleanedImg = document.createElement("img");
  cleanedImg.src = result.cleaned_image_data_url;
  cleanedImg.alt = "KomaLens translated manga layer";
  cleanedImg.style.width = "100%";
  cleanedImg.style.height = "100%";
  cleanedImg.style.display = "block";
  host.appendChild(cleanedImg);

  const peekBar = ensurePeekBar();
  const scaleX = hostW / result.image_width;
  const scaleY = hostH / result.image_height;

  for (const bubble of result.bubbles) {
    const bw = bubble.bbox.width * scaleX;
    const bh = bubble.bbox.height * scaleY;
    const plan = fitTextInBubble(bubble.translated_text, bw, bh, targetLang, fontScale);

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
    slot.style.fontFamily = resolveFontFamily(fontPreset, plan.isArabic);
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
}

function mountOverlayOnImage(
  img: HTMLImageElement,
  result: TranslatePageResponse,
  targetLang: TargetLanguage,
  fontPreset: FontPreset = "comic",
  fontScale: number = 1.0,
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

  populateBubblesOnHost(
    host,
    img.clientWidth,
    img.clientHeight,
    result,
    targetLang,
    fontPreset,
    fontScale,
  );
  parent.appendChild(host);
}

async function translateSingleImageElement(
  img: HTMLImageElement,
  opts: {
    targetLang: TargetLanguage;
    backend: TranslatorBackend;
    fontPreset?: FontPreset;
    fontScale?: number;
    glossary?: string;
  },
): Promise<boolean> {
  const imageUrl = img.currentSrc || img.src;
  if (!imageUrl) return false;
  img.setAttribute(PROCESSED_ATTR, opts.targetLang);

  const reply = (await chrome.runtime.sendMessage({
    type: "KOMALENS_FETCH_AND_TRANSLATE",
    imageUrl,
    targetLang: opts.targetLang,
    backend: opts.backend,
    glossary: opts.glossary,
  })) as { ok: boolean; data?: TranslatePageResponse; error?: string };

  if (reply?.ok && reply.data) {
    mountOverlayOnImage(
      img,
      reply.data,
      opts.targetLang,
      opts.fontPreset ?? "comic",
      opts.fontScale ?? 1.0,
    );
    return true;
  }
  img.removeAttribute(PROCESSED_ATTR);
  return false;
}

// Screen-Crop / Region Snip Tool (Alt+S) — works on <canvas> and DRM/protected manga sites
function startScreenCropSnip(opts: {
  targetLang: TargetLanguage;
  backend: TranslatorBackend;
  fontPreset?: FontPreset;
  fontScale?: number;
  glossary?: string;
}): void {
  const existing = document.getElementById("komalens-snip-scrim");
  if (existing) existing.remove();

  const scrim = document.createElement("div");
  scrim.id = "komalens-snip-scrim";
  scrim.style.position = "fixed";
  scrim.style.inset = "0";
  scrim.style.zIndex = "2147483646";
  scrim.style.background = "rgba(20, 20, 19, 0.28)";
  scrim.style.cursor = "crosshair";

  const banner = document.createElement("div");
  banner.textContent = "KomaLens Snip — Drag over any manga panel (Esc to cancel)";
  banner.style.position = "fixed";
  banner.style.top = "16px";
  banner.style.left = "50%";
  banner.style.transform = "translateX(-50%)";
  banner.style.padding = "6px 14px";
  banner.style.background = "#141413";
  banner.style.color = "#F8F5EE";
  banner.style.fontFamily = "system-ui, sans-serif";
  banner.style.fontSize = "12px";
  banner.style.borderRadius = "4px";
  banner.style.pointerEvents = "none";
  scrim.appendChild(banner);

  const selection = document.createElement("div");
  selection.style.position = "fixed";
  selection.style.border = "2px solid #D93829";
  selection.style.background = "rgba(217, 56, 41, 0.08)";
  selection.style.pointerEvents = "none";
  selection.style.display = "none";
  scrim.appendChild(selection);

  let startX = 0;
  let startY = 0;
  let dragging = false;

  const cleanup = () => {
    window.removeEventListener("keydown", onEsc);
    scrim.remove();
  };

  const onEsc = (e: KeyboardEvent) => {
    if (e.key === "Escape") cleanup();
  };
  window.addEventListener("keydown", onEsc);

  scrim.addEventListener("mousedown", (e) => {
    dragging = true;
    startX = e.clientX;
    startY = e.clientY;
    selection.style.left = `${startX}px`;
    selection.style.top = `${startY}px`;
    selection.style.width = "0px";
    selection.style.height = "0px";
    selection.style.display = "block";
  });

  scrim.addEventListener("mousemove", (e) => {
    if (!dragging) return;
    const x = Math.min(startX, e.clientX);
    const y = Math.min(startY, e.clientY);
    const w = Math.abs(e.clientX - startX);
    const h = Math.abs(e.clientY - startY);
    selection.style.left = `${x}px`;
    selection.style.top = `${y}px`;
    selection.style.width = `${w}px`;
    selection.style.height = `${h}px`;
  });

  scrim.addEventListener("mouseup", (e) => {
    if (!dragging) return;
    dragging = false;
    const x = Math.min(startX, e.clientX);
    const y = Math.min(startY, e.clientY);
    const w = Math.abs(e.clientX - startX);
    const h = Math.abs(e.clientY - startY);
    cleanup();
    if (w < 40 || h < 40) return;

    const scrollX = window.scrollX;
    const scrollY = window.scrollY;

    // Wait 1 animation frame so the scrim is completely gone before capturing tab pixels
    window.requestAnimationFrame(() => {
      void (async () => {
        const cap = (await chrome.runtime.sendMessage({
          type: "KOMALENS_CAPTURE_TAB",
        })) as { ok: boolean; dataUrl?: string };
        if (!cap?.ok || !cap.dataUrl) return;

        const img = new Image();
        img.onload = () => {
          const dpr = window.devicePixelRatio || 1;
          const canvas = document.createElement("canvas");
          canvas.width = Math.round(w * dpr);
          canvas.height = Math.round(h * dpr);
          const ctx = canvas.getContext("2d");
          if (!ctx) return;
          ctx.drawImage(
            img,
            Math.round(x * dpr),
            Math.round(y * dpr),
            Math.round(w * dpr),
            Math.round(h * dpr),
            0,
            0,
            canvas.width,
            canvas.height,
          );
          const croppedUrl = canvas.toDataURL("image/png");

          void (async () => {
            const reply = (await chrome.runtime.sendMessage({
              type: "KOMALENS_TRANSLATE_DATA_URL",
              dataUrl: croppedUrl,
              targetLang: opts.targetLang,
              backend: opts.backend,
              glossary: opts.glossary,
            })) as { ok: boolean; data?: TranslatePageResponse };

            if (!reply?.ok || !reply.data) return;

            const host = document.createElement("div");
            host.setAttribute(OVERLAY_ATTR, `snip-${Date.now()}`);
            host.style.position = "absolute";
            host.style.left = `${x + scrollX}px`;
            host.style.top = `${y + scrollY}px`;
            host.style.width = `${w}px`;
            host.style.height = `${h}px`;
            host.style.zIndex = "99999";
            host.style.boxShadow = "0 0 0 1px rgba(217, 56, 41, 0.55)";

            populateBubblesOnHost(
              host,
              w,
              h,
              reply.data,
              opts.targetLang,
              opts.fontPreset ?? "comic",
              opts.fontScale ?? 1.0,
            );

            const closeBtn = document.createElement("button");
            closeBtn.type = "button";
            closeBtn.textContent = "×";
            closeBtn.setAttribute("aria-label", "Dismiss snipped translation");
            closeBtn.style.position = "absolute";
            closeBtn.style.top = "4px";
            closeBtn.style.right = "4px";
            closeBtn.style.width = "22px";
            closeBtn.style.height = "22px";
            closeBtn.style.border = "none";
            closeBtn.style.borderRadius = "3px";
            closeBtn.style.background = "#141413";
            closeBtn.style.color = "#F8F5EE";
            closeBtn.style.cursor = "pointer";
            closeBtn.style.pointerEvents = "auto";
            closeBtn.addEventListener("click", () => host.remove());
            host.appendChild(closeBtn);

            document.body.appendChild(host);
          })();
        };
        img.src = cap.dataUrl;
      })();
    });
  });

  document.body.appendChild(scrim);
}

// Auto-Translate on Scroll (Webtoon Mode) using IntersectionObserver
function configureAutoScroll(enabled: boolean, settings: ReaderSettings): void {
  autoScrollSettings = settings;
  if (activeAutoScrollObserver) {
    activeAutoScrollObserver.disconnect();
    activeAutoScrollObserver = null;
  }
  if (!enabled) return;

  activeAutoScrollObserver = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        const img = entry.target as HTMLImageElement;
        if (img.getAttribute(PROCESSED_ATTR) === autoScrollSettings.targetLang) {
          continue;
        }
        void translateSingleImageElement(img, autoScrollSettings);
      }
    },
    { rootMargin: "350px 0px" },
  );

  for (const img of findMangaImages()) {
    activeAutoScrollObserver.observe(img);
  }
}

// Global keyboard UX: Hold Space to peek raw Japanese; Alt+T / Alt+S fallback triggers
window.addEventListener("keydown", (e) => {
  if (isTypingElement(e.target)) return;

  if (e.code === "Space" && !e.repeat) {
    if (document.querySelector(`[${OVERLAY_ATTR}]`)) {
      e.preventDefault();
      setAllOverlaysRawPeek(true);
    }
    return;
  }

  if (e.altKey && e.key.toLowerCase() === "s") {
    e.preventDefault();
    startScreenCropSnip(autoScrollSettings);
  } else if (e.altKey && e.key.toLowerCase() === "t") {
    e.preventDefault();
    void (async () => {
      for (const img of findMangaImages()) {
        await translateSingleImageElement(img, autoScrollSettings);
      }
    })();
  }
});

window.addEventListener("keyup", (e) => {
  if (e.code === "Space" && isPeekingRaw) {
    setAllOverlaysRawPeek(false);
  }
});

window.addEventListener("blur", () => {
  if (isPeekingRaw) setAllOverlaysRawPeek(false);
});

// Sync persisted settings (including Auto-Scroll Webtoon mode) on page load
try {
  void chrome.storage.local.get(STORAGE_KEY).then((stored) => {
    const saved = stored[STORAGE_KEY] as Partial<ReaderSettings> | undefined;
    if (saved) {
      autoScrollSettings = { ...autoScrollSettings, ...saved };
      if (autoScrollSettings.autoScroll) {
        configureAutoScroll(true, autoScrollSettings);
      }
    }
  });
} catch {
  // Ignore when not in extension context
}

chrome.runtime.onMessage.addListener((message: unknown, _sender, sendResponse) => {
  const cmd = message as ContentCommand | undefined;
  if (!cmd) return false;

  if (cmd.type === "KOMALENS_CLEAR_OVERLAYS") {
    clearAllOverlays();
    sendResponse({ ok: true });
    return false;
  }

  if (cmd.type === "KOMALENS_START_SNIP") {
    startScreenCropSnip(cmd);
    sendResponse({ ok: true });
    return false;
  }

  if (cmd.type === "KOMALENS_SET_AUTO_SCROLL") {
    const nextSettings: ReaderSettings = {
      targetLang: cmd.targetLang,
      backend: cmd.backend,
      fontPreset: cmd.fontPreset ?? "comic",
      fontScale: cmd.fontScale ?? 1.0,
      glossary: cmd.glossary ?? "",
      autoScroll: cmd.enabled,
    };
    configureAutoScroll(cmd.enabled, nextSettings);
    sendResponse({ ok: true });
    return false;
  }

  if (cmd.type === "KOMALENS_TRANSLATE_SINGLE_IMAGE") {
    void (async () => {
      const target = Array.from(document.querySelectorAll("img")).find(
        (img) => img.currentSrc === cmd.imageUrl || img.src === cmd.imageUrl,
      );
      if (!target) {
        sendResponse({ ok: false, error: "Could not locate clicked image on page." });
        return;
      }
      const ok = await translateSingleImageElement(target, cmd);
      sendResponse({ ok, translatedCount: ok ? 1 : 0 });
    })();
    return true;
  }

  if (cmd.type === "KOMALENS_TRANSLATE_PAGE") {
    void (async () => {
      const targets = findMangaImages();
      if (targets.length === 0) {
        sendResponse({
          ok: false,
          translatedCount: 0,
          error: "No large manga images found. Try Snip Region (Alt+S) for canvas sites!",
        });
        return;
      }

      let translatedCount = 0;
      for (const img of targets) {
        if (await translateSingleImageElement(img, cmd)) {
          translatedCount += 1;
        }
      }

      sendResponse({ ok: translatedCount > 0, translatedCount });
    })();

    return true;
  }

  return false;
});
