export type TargetLanguage = "en" | "ar" | "fr" | "es";
export type TranslatorBackend = "auto" | "ollama" | "nllb" | "demo-cache";
export type TextDirection = "ltr" | "rtl";
export type BubbleKind = "bubble" | "text_free";
export type ViewMode = "translated" | "wipe" | "original";
export type FontPreset = "comic" | "wild" | "editorial" | "arabic-cairo" | "arabic-tajawal";

export interface BoundingBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface BubbleResult {
  id: string;
  reading_order: number;
  kind?: BubbleKind;
  bbox: BoundingBox;
  original_ja: string;
  translated_text: string;
  literal_note: string;
  ocr_confidence: number;
  direction: TextDirection;
  background_hex: string;
  text_color_hex?: string;
  is_vertical_source: boolean;
}

export interface PipelineTimings {
  detect_ms: number;
  ocr_ms: number;
  inpaint_ms: number;
  translate_ms: number;
  total_ms: number;
}

export interface TranslatePageResponse {
  page_hash: string;
  target_lang: TargetLanguage;
  backend_used: string;
  detector_used: string;
  ocr_used: string;
  cache_hit: boolean;
  image_width: number;
  image_height: number;
  cleaned_image_data_url: string;
  bubbles: BubbleResult[];
  timings: PipelineTimings;
}

export interface HealthResponse {
  status: "ok" | "degraded";
  version: string;
  device: "cuda" | "mps" | "cpu";
  models: Record<string, string>;
  ollama_available: boolean;
  ollama_model: string;
  cache_entries: number;
  offline_ready: boolean;
}

export interface ExtractedArchivePage {
  filename: string;
  data_url: string;
  width: number;
  height: number;
}

export interface ArchiveExtractResponse {
  archive_name: string;
  page_count: number;
  pages: ExtractedArchivePage[];
}

export interface ReaderSettings {
  targetLang: TargetLanguage;
  backend: TranslatorBackend;
  fontPreset: FontPreset;
  fontScale: number;
  glossary: string;
  autoScroll: boolean;
}

export interface SampleMangaPage {
  id: string;
  titleEn: string;
  titleJa: string;
  hint: string;
  imagePath: string;
  genre: string;
}
