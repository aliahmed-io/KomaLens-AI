import type {
  ArchiveExtractResponse,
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
  glossary?: string;
  baseUrl?: string;
}): Promise<TranslatePageResponse> {
  const {
    blob,
    filename,
    targetLang,
    backend,
    pageHint,
    bypassCache = false,
    glossary,
    baseUrl = DEFAULT_ENGINE_URL,
  } = params;

  const formData = new FormData();
  formData.append("file", blob, filename);
  formData.append("target_lang", targetLang);
  formData.append("backend", backend);
  if (pageHint) {
    formData.append("page_hint", pageHint);
  }
  if (glossary && glossary.trim()) {
    formData.append("glossary", glossary.trim());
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

export async function extractArchiveFile(
  file: File,
  baseUrl: string = DEFAULT_ENGINE_URL,
): Promise<ArchiveExtractResponse> {
  const formData = new FormData();
  formData.append("file", file, file.name);

  const response = await fetch(`${baseUrl}/api/extract-archive`, {
    method: "POST",
    body: formData,
  });

  if (!response.ok) {
    const detail = await response.text().catch(() => "Archive extraction failed");
    throw new Error(`Archive import failed (${response.status}): ${detail}`);
  }

  return (await response.json()) as ArchiveExtractResponse;
}
