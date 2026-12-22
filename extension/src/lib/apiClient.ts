import type {
  HealthResponse,
  TargetLanguage,
  TranslatePageResponse,
  TranslatorBackend,
} from "../types/komalens";

export const DEFAULT_ENGINE_URL = "http://127.0.0.1:8787";

export async function fetchEngineHealth(
  baseUrl: string = DEFAULT_ENGINE_URL,
): Promise<HealthResponse> {
  const response = await fetch(`${baseUrl}/api/health`, {
    method: "GET",
    headers: { Accept: "application/json" },
  });
  if (!response.ok) {
    throw new Error(`Engine health check failed (${response.status})`);
  }
  return (await response.json()) as HealthResponse;
}

export async function translatePageBlob(params: {
  blob: Blob;
  filename: string;
  targetLang: TargetLanguage;
  backend: TranslatorBackend;
  pageHint?: string;
  bypassCache?: boolean;
  baseUrl?: string;
}): Promise<TranslatePageResponse> {
  const {
    blob,
    filename,
    targetLang,
    backend,
    pageHint,
    bypassCache = false,
    baseUrl = DEFAULT_ENGINE_URL,
  } = params;

  const formData = new FormData();
  formData.append("file", blob, filename);
  formData.append("target_lang", targetLang);
  formData.append("backend", backend);
  if (pageHint) {
    formData.append("page_hint", pageHint);
  }
  formData.append("bypass_cache", String(bypassCache));

  const response = await fetch(`${baseUrl}/api/translate-page`, {
    method: "POST",
    body: formData,
  });

  if (!response.ok) {
    const detail = await response.text().catch(() => "Unknown engine error");
    throw new Error(`Translation failed (${response.status}): ${detail}`);
  }

  return (await response.json()) as TranslatePageResponse;
}
