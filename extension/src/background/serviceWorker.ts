import { DEFAULT_ENGINE_URL } from "../lib/apiClient";
import type {
  TargetLanguage,
  TranslatePageResponse,
  TranslatorBackend,
} from "../types/komalens";

interface FetchAndTranslateMessage {
  type: "KOMALENS_FETCH_AND_TRANSLATE";
  imageUrl: string;
  targetLang: TargetLanguage;
  backend: TranslatorBackend;
}

/**
 * MV3 Background Service Worker:
 * Fetches cross-origin manga image bytes without webpage CORS restrictions
 * and proxies them to the local KomaLens-AI FastAPI engine at 127.0.0.1:8765.
 */
chrome.runtime.onMessage.addListener((message: unknown, _sender, sendResponse) => {
  const msg = message as FetchAndTranslateMessage | undefined;
  if (!msg || msg.type !== "KOMALENS_FETCH_AND_TRANSLATE") {
    return false;
  }

  void (async () => {
    try {
      const imgResp = await fetch(msg.imageUrl);
      if (!imgResp.ok) {
        throw new Error(`Image fetch failed (${imgResp.status})`);
      }
      const blob = await imgResp.blob();

      const formData = new FormData();
      formData.append("file", blob, "manga-page.png");
      formData.append("target_lang", msg.targetLang);
      formData.append("backend", msg.backend);

      const engineResp = await fetch(`${DEFAULT_ENGINE_URL}/api/translate-page`, {
        method: "POST",
        body: formData,
      });

      if (!engineResp.ok) {
        throw new Error(`Local engine returned ${engineResp.status}`);
      }

      const data = (await engineResp.json()) as TranslatePageResponse;
      sendResponse({ ok: true, data });
    } catch (err) {
      const error = err instanceof Error ? err.message : "Unknown background worker error";
      sendResponse({ ok: false, error });
    }
  })();

  return true;
});
