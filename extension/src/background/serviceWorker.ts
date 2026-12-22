import { DEFAULT_ENGINE_URL } from "../lib/apiClient";
import type {
  ReaderSettings,
  TargetLanguage,
  TranslatePageResponse,
  TranslatorBackend,
} from "../types/komalens";

const CONTEXT_MENU_ID = "komalens-translate-image";
const STORAGE_KEY = "komalens_settings";

const DEFAULT_SETTINGS: ReaderSettings = {
  targetLang: "en",
  backend: "auto",
  fontPreset: "comic",
  fontScale: 1.0,
  glossary: "",
  autoScroll: false,
};

interface FetchAndTranslateMessage {
  type: "KOMALENS_FETCH_AND_TRANSLATE";
  imageUrl: string;
  targetLang: TargetLanguage;
  backend: TranslatorBackend;
  glossary?: string;
}

interface TranslateDataUrlMessage {
  type: "KOMALENS_TRANSLATE_DATA_URL";
  dataUrl: string;
  targetLang: TargetLanguage;
  backend: TranslatorBackend;
  glossary?: string;
}

interface CaptureTabMessage {
  type: "KOMALENS_CAPTURE_TAB";
}

type WorkerMessage =
  | FetchAndTranslateMessage
  | TranslateDataUrlMessage
  | CaptureTabMessage;

async function loadSettings(): Promise<ReaderSettings> {
  try {
    const stored = await chrome.storage.local.get(STORAGE_KEY);
    const saved = stored[STORAGE_KEY] as Partial<ReaderSettings> | undefined;
    return { ...DEFAULT_SETTINGS, ...saved };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

async function postBlobToEngine(
  blob: Blob,
  targetLang: TargetLanguage,
  backend: TranslatorBackend,
  glossary?: string,
): Promise<TranslatePageResponse> {
  const formData = new FormData();
  formData.append("file", blob, "manga-page.png");
  formData.append("target_lang", targetLang);
  formData.append("backend", backend);
  if (glossary && glossary.trim()) {
    formData.append("glossary", glossary.trim());
  }

  const engineResp = await fetch(`${DEFAULT_ENGINE_URL}/api/translate-page`, {
    method: "POST",
    body: formData,
  });

  if (!engineResp.ok) {
    throw new Error(`Local engine returned ${engineResp.status}`);
  }

  return (await engineResp.json()) as TranslatePageResponse;
}

// Register right-click context menu on images (Pixiv, Twitter/X, MangaDex, forums)
chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: CONTEXT_MENU_ID,
      title: "Translate image with KomaLens-AI",
      contexts: ["image"],
    });
  });
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId !== CONTEXT_MENU_ID || !info.srcUrl || !tab?.id) {
    return;
  }
  const tabId = tab.id;
  const imageUrl = info.srcUrl;
  void (async () => {
    const settings = await loadSettings();
    try {
      await chrome.tabs.sendMessage(tabId, {
        type: "KOMALENS_TRANSLATE_SINGLE_IMAGE",
        imageUrl,
        ...settings,
      });
    } catch {
      // Tab may not have content script injected (e.g. chrome:// page)
    }
  })();
});

// Keyboard shortcuts: Alt+T (translate page), Alt+S (screen-crop region snip)
chrome.commands.onCommand.addListener((command) => {
  void (async () => {
    const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
    const tabId = tabs[0]?.id;
    if (!tabId) return;

    const settings = await loadSettings();
    try {
      if (command === "translate-page") {
        await chrome.tabs.sendMessage(tabId, {
          type: "KOMALENS_TRANSLATE_PAGE",
          ...settings,
        });
      } else if (command === "snip-region") {
        await chrome.tabs.sendMessage(tabId, {
          type: "KOMALENS_START_SNIP",
          ...settings,
        });
      }
    } catch {
      // Ignore unsupported tabs
    }
  })();
});

chrome.runtime.onMessage.addListener((message: unknown, sender, sendResponse) => {
  const msg = message as WorkerMessage | undefined;
  if (!msg) return false;

  if (msg.type === "KOMALENS_FETCH_AND_TRANSLATE") {
    void (async () => {
      try {
        const imgResp = await fetch(msg.imageUrl);
        if (!imgResp.ok) {
          throw new Error(`Image fetch failed (${imgResp.status})`);
        }
        const blob = await imgResp.blob();
        const data = await postBlobToEngine(blob, msg.targetLang, msg.backend, msg.glossary);
        sendResponse({ ok: true, data });
      } catch (err) {
        const error = err instanceof Error ? err.message : "Unknown background worker error";
        sendResponse({ ok: false, error });
      }
    })();
    return true;
  }

  if (msg.type === "KOMALENS_TRANSLATE_DATA_URL") {
    void (async () => {
      try {
        const resp = await fetch(msg.dataUrl);
        const blob = await resp.blob();
        const data = await postBlobToEngine(blob, msg.targetLang, msg.backend, msg.glossary);
        sendResponse({ ok: true, data });
      } catch (err) {
        const error = err instanceof Error ? err.message : "Snip translation failed";
        sendResponse({ ok: false, error });
      }
    })();
    return true;
  }

  if (msg.type === "KOMALENS_CAPTURE_TAB") {
    void (async () => {
      try {
        const windowId = sender.tab?.windowId ?? chrome.windows.WINDOW_ID_CURRENT;
        const dataUrl = await chrome.tabs.captureVisibleTab(windowId, { format: "png" });
        sendResponse({ ok: true, dataUrl });
      } catch (err) {
        const error = err instanceof Error ? err.message : "Tab capture unavailable";
        sendResponse({ ok: false, error });
      }
    })();
    return true;
  }

  return false;
});
