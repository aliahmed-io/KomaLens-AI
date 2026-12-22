import { useCallback, useEffect, useRef, useState, type ChangeEvent, type DragEvent } from "react";
import {
  Eye,
  Languages,
  PanelRightClose,
  PanelRightOpen,
  ScanLine,
  SlidersHorizontal,
  Upload,
} from "lucide-react";
import { BubbleInspector } from "../components/BubbleInspector";
import { MangaStage } from "../components/MangaStage";
import { SegmentedControl, type SegmentOption } from "../components/SegmentedControl";
import {
  DEFAULT_ENGINE_URL,
  fetchEngineHealth,
  translatePageBlob,
} from "../lib/apiClient";
import type {
  HealthResponse,
  TargetLanguage,
  TranslatePageResponse,
  TranslatorBackend,
  ViewMode,
} from "../types/komalens";
import { SAMPLE_MANGA_PAGES } from "./samplePages";

const LANG_OPTIONS: readonly SegmentOption<TargetLanguage>[] = [
  { value: "en", label: "English", shortLabel: "EN" },
  { value: "ar", label: "العربية (RTL)", shortLabel: "AR" },
  { value: "fr", label: "Français", shortLabel: "FR" },
  { value: "es", label: "Español", shortLabel: "ES" },
];

const VIEW_OPTIONS: readonly SegmentOption<ViewMode>[] = [
  { value: "translated", label: "Translated", shortLabel: "Trans", icon: <Languages className="h-3.5 w-3.5" /> },
  { value: "wipe", label: "Before / After", shortLabel: "Wipe", icon: <SlidersHorizontal className="h-3.5 w-3.5" /> },
  { value: "original", label: "Original", shortLabel: "Raw", icon: <Eye className="h-3.5 w-3.5" /> },
];

export function DemoReaderApp() {
  const [activeSampleId, setActiveSampleId] = useState<string>(SAMPLE_MANGA_PAGES[0]?.id ?? "station");
  const [customImageUrl, setCustomImageUrl] = useState<string | null>(null);
  const [customFile, setCustomFile] = useState<File | null>(null);
  const [targetLang, setTargetLang] = useState<TargetLanguage>("en");
  const [backend, setBackend] = useState<TranslatorBackend>("auto");
  const [viewMode, setViewMode] = useState<ViewMode>("translated");
  const [inspectorOpen, setInspectorOpen] = useState<boolean>(true);
  const [isTranslating, setIsTranslating] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [translation, setTranslation] = useState<TranslatePageResponse | null>(null);
  const [selectedBubbleId, setSelectedBubbleId] = useState<string | null>(null);
  const [scanTriggerKey, setScanTriggerKey] = useState<number>(0);
  const [isDragOver, setIsDragOver] = useState<boolean>(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const activeSample =
    SAMPLE_MANGA_PAGES.find((p) => p.id === activeSampleId) ?? SAMPLE_MANGA_PAGES[0];

  const activeImageUrl = customImageUrl ?? activeSample?.imagePath ?? "/samples/page-01-station.png";

  // Poll local FastAPI engine health once on mount
  useEffect(() => {
    let cancelled = false;
    fetchEngineHealth(DEFAULT_ENGINE_URL)
      .then((res) => {
        if (!cancelled) setHealth(res);
      })
      .catch(() => {
        if (!cancelled) setHealth(null);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const runTranslation = useCallback(
    async (langOverride?: TargetLanguage, bypassCache = false) => {
      const effectiveLang = langOverride ?? targetLang;
      setIsTranslating(true);
      setErrorMessage(null);

      try {
        let blob: Blob;
        let filename: string;
        let hint: string | undefined;

        if (customFile) {
          blob = customFile;
          filename = customFile.name;
        } else {
          const url = activeSample?.imagePath ?? "/samples/page-01-station.png";
          const res = await fetch(url);
          if (!res.ok) {
            throw new Error(`Could not load sample manga page (${res.status})`);
          }
          blob = await res.blob();
          filename = `${activeSample?.id ?? "station"}.png`;
          hint = activeSample?.hint;
        }

        const result = await translatePageBlob({
          blob,
          filename,
          targetLang: effectiveLang,
          backend,
          pageHint: hint,
          bypassCache,
        });

        setTranslation(result);
        setSelectedBubbleId(result.bubbles[0]?.id ?? null);
        setScanTriggerKey((k) => k + 1);
        if (viewMode === "original") {
          setViewMode("translated");
        }
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : "Could not reach local FastAPI engine at http://127.0.0.1:8765.";
        setErrorMessage(
          `${msg} — Start the local Python engine with start-komalens.ps1.`,
        );
      } finally {
        setIsTranslating(false);
      }
    },
    [activeSample, backend, customFile, targetLang, viewMode],
  );

  // Instant language switch when a page is already translated
  const handleLanguageChange = (nextLang: TargetLanguage) => {
    setTargetLang(nextLang);
    if (translation) {
      void runTranslation(nextLang);
    }
  };

  const handleSelectSample = (sampleId: string) => {
    if (customImageUrl) {
      URL.revokeObjectURL(customImageUrl);
      setCustomImageUrl(null);
    }
    setCustomFile(null);
    setActiveSampleId(sampleId);
    setTranslation(null);
    setSelectedBubbleId(null);
    setErrorMessage(null);
  };

  const acceptCustomFile = (file: File) => {
    if (!file.type.startsWith("image/")) {
      setErrorMessage("Please drop a PNG, JPEG, or WebP manga page image.");
      return;
    }
    if (customImageUrl) {
      URL.revokeObjectURL(customImageUrl);
    }
    setCustomFile(file);
    setCustomImageUrl(URL.createObjectURL(file));
    setTranslation(null);
    setSelectedBubbleId(null);
    setErrorMessage(null);
  };

  const handleFileInput = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) acceptCustomFile(file);
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragOver(false);
    const file = e.dataTransfer.files?.[0];
    if (file) acceptCustomFile(file);
  };

  const handleEditBubbleText = (bubbleId: string, nextText: string) => {
    setTranslation((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        bubbles: prev.bubbles.map((b) =>
          b.id === bubbleId ? { ...b, translated_text: nextText } : b,
        ),
      };
    });
  };

  return (
    <div className="kl-outer-shell">
      <div className="kl-paper-vessel">
        {/* Top Editorial Masthead & Segmented Field Controls */}
        <header className="flex flex-wrap items-center justify-between gap-4 border-b border-[#141413]/14 bg-[#FDFBF7]/85 px-6 py-4">
          <div className="flex items-center gap-3.5">
            {/* Vermilion Hanko Seal Mark */}
            <div
              aria-hidden="true"
              className="flex h-10 w-10 items-center justify-center rounded-[3px] border-2 border-[#D93829] bg-[#D93829]/8 kl-font-serif text-lg font-bold text-[#D93829]"
            >
              駒
            </div>
            <div>
              <div className="flex items-center gap-2.5">
                <h1 className="text-lg font-bold tracking-tight text-[#141413]">
                  KomaLens-AI
                </h1>
                <span className="kl-font-mono inline-flex items-center gap-1.5 border border-[#141413]/14 bg-[#F8F5EE] px-2 py-0.5 text-[11px] text-[#52504B]">
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      health ? "bg-[#2D6A4F]" : "bg-[#B4690E]"
                    }`}
                  />
                  {health ? `Local ${health.device.toUpperCase()}` : "Engine offline"}
                </span>
              </div>
              <p className="text-xs text-[#52504B]">
                Local-first Japanese manga translator · Zero cloud cost · Full Arabic RTL
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <SegmentedControl
              label="Target translation language"
              value={targetLang}
              options={LANG_OPTIONS}
              onChange={handleLanguageChange}
            />

            <button
              type="button"
              onClick={() => void runTranslation()}
              disabled={isTranslating}
              className="inline-flex cursor-pointer items-center gap-2 rounded-[4px] bg-[#D93829] px-4 py-2 text-xs font-semibold text-[#F8F5EE] transition-colors hover:bg-[#B92D20] disabled:cursor-wait disabled:opacity-65"
            >
              <ScanLine className="h-4 w-4" aria-hidden="true" />
              <span>{isTranslating ? "Scanning page..." : "Translate Page"}</span>
            </button>
          </div>
        </header>

        {/* Framed Grid Workspace (MengTo framed-grid-layout) */}
        <main className="grid grid-cols-1 gap-4 p-4 lg:grid-cols-12">
          {/* Left Rail: Sample Pages + Custom Drag-and-Drop + Backend Selector */}
          <section className="kl-frame kl-frame-brackets flex flex-col gap-4 p-4 lg:col-span-3">
            <div className="border-b border-[#141413]/14 pb-3">
              <h2 className="text-sm font-semibold text-[#141413]">Manuscript Plates</h2>
              <p className="mt-0.5 text-xs text-[#52504B]">
                Offline CC0 Japanese pages or drop any raw scan.
              </p>
            </div>

            <div className="flex flex-col gap-2">
              {SAMPLE_MANGA_PAGES.map((page) => {
                const selected = !customFile && activeSampleId === page.id;
                return (
                  <button
                    key={page.id}
                    type="button"
                    onClick={() => handleSelectSample(page.id)}
                    className={`flex cursor-pointer items-center gap-3 border p-2 text-left transition-colors ${
                      selected
                        ? "border-[#141413] bg-[#141413] text-[#F8F5EE]"
                        : "border-[#141413]/14 bg-[#F8F5EE]/80 text-[#141413] hover:border-[#141413]/38"
                    }`}
                  >
                    <img
                      src={page.imagePath}
                      alt={page.titleEn}
                      className="h-14 w-10 shrink-0 border border-[#141413]/20 object-cover"
                    />
                    <div className="min-w-0">
                      <div className="truncate text-xs font-semibold">{page.titleEn}</div>
                      <div
                        className={`kl-font-serif truncate text-xs ${
                          selected ? "text-[#F8F5EE]/80" : "text-[#52504B]"
                        }`}
                      >
                        {page.titleJa}
                      </div>
                      <div
                        className={`kl-font-mono mt-0.5 text-[10px] ${
                          selected ? "text-[#F8F5EE]/65" : "text-[#52504B]"
                        }`}
                      >
                        {page.genre}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Drag-and-Drop Uploader */}
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragOver(true);
              }}
              onDragLeave={() => setIsDragOver(false)}
              onDrop={handleDrop}
              className={`flex flex-col items-center justify-center border border-dashed px-3 py-5 text-center transition-colors ${
                isDragOver
                  ? "border-[#D93829] bg-[#D93829]/8"
                  : "border-[#141413]/28 bg-[#EFECE3]/55"
              }`}
            >
              <Upload className="h-4 w-4 text-[#52504B]" aria-hidden="true" />
              <p className="mt-1.5 text-xs font-medium text-[#141413]">
                {customFile ? customFile.name : "Drop a raw manga page"}
              </p>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="mt-2 cursor-pointer border border-[#141413]/25 bg-[#FDFBF7] px-3 py-1 text-xs font-medium text-[#141413] hover:border-[#141413]"
              >
                Choose image
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={handleFileInput}
                className="sr-only"
                aria-label="Upload custom manga page image"
              />
            </div>

            {/* Backend Selector */}
            <div className="mt-auto border-t border-[#141413]/14 pt-3">
              <label
                htmlFor="backend-select"
                className="block text-xs font-medium text-[#52504B]"
              >
                Translation backend
              </label>
              <select
                id="backend-select"
                value={backend}
                onChange={(e) => setBackend(e.target.value as TranslatorBackend)}
                className="mt-1.5 w-full border border-[#141413]/20 bg-[#FDFBF7] px-2.5 py-1.5 text-xs text-[#141413]"
              >
                <option value="auto">Auto (Ollama → NLLB → Demo Cache)</option>
                <option value="ollama">Ollama Local LLM (qwen2.5:7b)</option>
                <option value="nllb">Local NLLB-200 (600M)</option>
                <option value="demo-cache">Offline Demo Cache (0.1s)</option>
              </select>
            </div>
          </section>

          {/* Center Canvas Stage */}
          <section
            className={`kl-frame kl-frame-brackets flex flex-col gap-4 p-4 ${
              inspectorOpen ? "lg:col-span-6" : "lg:col-span-9"
            }`}
          >
            {/* Stage Utility Bar */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#141413]/14 pb-3">
              <SegmentedControl
                label="Page view mode"
                value={viewMode}
                options={VIEW_OPTIONS}
                onChange={setViewMode}
                size="sm"
              />

              <div className="flex items-center gap-2">
                {translation ? (
                  <span className="kl-font-mono text-xs text-[#52504B]">
                    Hover any bubble to peek Japanese
                  </span>
                ) : null}
                <button
                  type="button"
                  onClick={() => setInspectorOpen((open) => !open)}
                  aria-expanded={inspectorOpen}
                  className="inline-flex cursor-pointer items-center gap-1.5 border border-[#141413]/20 bg-[#FDFBF7] px-2.5 py-1.5 text-xs font-medium text-[#141413] hover:border-[#141413]"
                >
                  {inspectorOpen ? (
                    <PanelRightClose className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    <PanelRightOpen className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  <span>Inspector</span>
                </button>
              </div>
            </div>

            {errorMessage ? (
              <div
                role="alert"
                className="border border-[#D93829]/45 bg-[#D93829]/8 px-3.5 py-2.5 text-xs text-[#141413]"
              >
                {errorMessage}
              </div>
            ) : null}

            <MangaStage
              sourceImageUrl={activeImageUrl}
              translation={translation}
              targetLang={targetLang}
              viewMode={viewMode}
              isTranslating={isTranslating}
              selectedBubbleId={selectedBubbleId}
              onSelectBubble={setSelectedBubbleId}
              scanTriggerKey={scanTriggerKey}
            />
          </section>

          {/* Right Rail: Toggleable Bubble Inspector Drawer */}
          {inspectorOpen ? (
            <div className="lg:col-span-3">
              <BubbleInspector
                translation={translation}
                selectedBubbleId={selectedBubbleId}
                onSelectBubble={setSelectedBubbleId}
                onEditBubbleText={handleEditBubbleText}
              />
            </div>
          ) : null}
        </main>
      </div>
    </div>
  );
}
