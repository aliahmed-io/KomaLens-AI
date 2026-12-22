import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
} from "react";
import {
  Check,
  CheckCircle2,
  Copy,
  Download,
  Eye,
  Languages,
  Layers,
  PanelRightClose,
  PanelRightOpen,
  ScanLine,
  SlidersHorizontal,
  Trash2,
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
import {
  copyTranslatedPageToClipboard,
  downloadTranslatedPage,
} from "../lib/exportCanvas";
import type {
  BubbleResult,
  HealthResponse,
  TargetLanguage,
  TranslatePageResponse,
  TranslatorBackend,
  ViewMode,
} from "../types/komalens";
import { SAMPLE_MANGA_PAGES } from "./samplePages";

interface QueuePage {
  id: string;
  titleEn: string;
  titleJa: string;
  hint?: string;
  imageUrl: string;
  file?: File;
  subtitle: string;
  isCustom: boolean;
}

type ReaderLayout = "single" | "scroll";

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

const LAYOUT_OPTIONS: readonly SegmentOption<ReaderLayout>[] = [
  { value: "single", label: "Single", shortLabel: "1" },
  { value: "scroll", label: "All Pages", shortLabel: "All", icon: <Layers className="h-3.5 w-3.5" /> },
];

const INITIAL_PAGES: QueuePage[] = SAMPLE_MANGA_PAGES.map((p) => ({
  id: p.id,
  titleEn: p.titleEn,
  titleJa: p.titleJa,
  hint: p.hint,
  imageUrl: p.imagePath,
  subtitle: p.genre,
  isCustom: false,
}));

export function DemoReaderApp() {
  const [pages, setPages] = useState<QueuePage[]>(INITIAL_PAGES);
  const [activePageId, setActivePageId] = useState<string>(INITIAL_PAGES[0]?.id ?? "sato");
  const [readerLayout, setReaderLayout] = useState<ReaderLayout>("single");
  const [targetLang, setTargetLang] = useState<TargetLanguage>("en");
  const [backend, setBackend] = useState<TranslatorBackend>("auto");
  const [viewMode, setViewMode] = useState<ViewMode>("translated");
  const [inspectorOpen, setInspectorOpen] = useState<boolean>(true);
  const [isTranslating, setIsTranslating] = useState<boolean>(false);
  const [batchProgress, setBatchProgress] = useState<{ done: number; total: number } | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [health, setHealth] = useState<HealthResponse | null>(null);
  // Cached translations keyed by `${pageId}::${targetLang}`
  const [translations, setTranslations] = useState<Record<string, TranslatePageResponse>>({});
  const [selectedBubbleId, setSelectedBubbleId] = useState<string | null>(null);
  const [peekBubble, setPeekBubble] = useState<BubbleResult | null>(null);
  const [scanKeys, setScanKeys] = useState<Record<string, number>>({});
  const [isDragOver, setIsDragOver] = useState<boolean>(false);
  const [exportStatus, setExportStatus] = useState<"idle" | "saving" | "copying" | "copied">("idle");
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const activePage = useMemo(
    () => pages.find((p) => p.id === activePageId) ?? pages[0],
    [pages, activePageId],
  );

  const cacheKey = useCallback(
    (pageId: string, lang: TargetLanguage) => `${pageId}::${lang}`,
    [],
  );

  const activeTranslation = activePage
    ? translations[cacheKey(activePage.id, targetLang)] ?? null
    : null;

  const handleSaveOutput = useCallback(async () => {
    setErrorMessage(null);
    setExportStatus("saving");
    try {
      if (readerLayout === "scroll") {
        const translatedPages = pages
          .map((p) => ({ page: p, tr: translations[cacheKey(p.id, targetLang)] }))
          .filter((item): item is { page: QueuePage; tr: TranslatePageResponse } => Boolean(item.tr));
        if (translatedPages.length === 0) return;
        for (const item of translatedPages) {
          await downloadTranslatedPage(item.tr, targetLang, item.page.titleEn);
        }
      } else if (activePage && activeTranslation) {
        await downloadTranslatedPage(activeTranslation, targetLang, activePage.titleEn);
      }
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Failed to save translated PNG.");
    } finally {
      setExportStatus("idle");
    }
  }, [activePage, activeTranslation, cacheKey, pages, readerLayout, targetLang, translations]);

  const handleCopyOutput = useCallback(async () => {
    if (!activeTranslation) return;
    setErrorMessage(null);
    setExportStatus("copying");
    try {
      await copyTranslatedPageToClipboard(activeTranslation, targetLang);
      setExportStatus("copied");
      window.setTimeout(() => setExportStatus("idle"), 1800);
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? `${err.message} — Use Save PNG instead.`
          : "Clipboard copy unavailable — use Save PNG instead.",
      );
      setExportStatus("idle");
    }
  }, [activeTranslation, targetLang]);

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

  const translateSinglePage = useCallback(
    async (page: QueuePage, lang: TargetLanguage, bypassCache = false): Promise<TranslatePageResponse> => {
      let blob: Blob;
      let filename: string;
      if (page.file) {
        blob = page.file;
        filename = page.file.name;
      } else {
        const res = await fetch(page.imageUrl);
        if (!res.ok) {
          throw new Error(`Could not load ${page.titleEn} (${res.status})`);
        }
        blob = await res.blob();
        filename = `${page.id}.png`;
      }

      const result = await translatePageBlob({
        blob,
        filename,
        targetLang: lang,
        backend,
        pageHint: page.hint,
        bypassCache,
      });

      const key = cacheKey(page.id, lang);
      setTranslations((prev) => ({ ...prev, [key]: result }));
      setScanKeys((prev) => ({ ...prev, [page.id]: (prev[page.id] ?? 0) + 1 }));
      return result;
    },
    [backend, cacheKey],
  );

  const runActiveTranslation = useCallback(
    async (langOverride?: TargetLanguage, bypassCache = false) => {
      if (!activePage) return;
      const effectiveLang = langOverride ?? targetLang;
      setIsTranslating(true);
      setErrorMessage(null);
      try {
        await translateSinglePage(activePage, effectiveLang, bypassCache);
        setSelectedBubbleId(null);
        if (viewMode === "original") {
          setViewMode("translated");
        }
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : "Could not reach local FastAPI engine at http://127.0.0.1:8787.";
        setErrorMessage(`${msg} — Start the local Python engine with start-komalens.ps1.`);
      } finally {
        setIsTranslating(false);
      }
    },
    [activePage, targetLang, translateSinglePage, viewMode],
  );

  const runBatchTranslation = useCallback(
    async (langOverride?: TargetLanguage) => {
      const effectiveLang = langOverride ?? targetLang;
      if (pages.length === 0) return;

      setIsTranslating(true);
      setErrorMessage(null);
      setBatchProgress({ done: 0, total: pages.length });
      setReaderLayout("scroll");
      if (viewMode === "original") {
        setViewMode("translated");
      }

      try {
        for (let i = 0; i < pages.length; i += 1) {
          const page = pages[i];
          if (!page) continue;
          await translateSinglePage(page, effectiveLang);
          setBatchProgress({ done: i + 1, total: pages.length });
        }
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : "Batch translation interrupted.";
        setErrorMessage(msg);
      } finally {
        setIsTranslating(false);
        setBatchProgress(null);
      }
    },
    [pages, targetLang, translateSinglePage, viewMode],
  );

  const handleLanguageChange = (nextLang: TargetLanguage) => {
    setTargetLang(nextLang);
    setPeekBubble(null);
    if (readerLayout === "scroll") {
      // Translate any page visible in scroll mode if at least one page was translated
      const anyTranslated = pages.some((p) => Boolean(translations[cacheKey(p.id, targetLang)]));
      if (anyTranslated) {
        void runBatchTranslation(nextLang);
      }
      return;
    }
    if (activePage && translations[cacheKey(activePage.id, targetLang)]) {
      void runActiveTranslation(nextLang);
    }
  };

  const acceptCustomFiles = (fileList: FileList | File[]) => {
    const valid = Array.from(fileList).filter((f) => f.type.startsWith("image/"));
    if (valid.length === 0) {
      setErrorMessage("Please choose PNG, JPEG, or WebP manga page images.");
      return;
    }

    const added: QueuePage[] = valid.map((file, idx) => {
      const baseName = file.name.replace(/\.[^.]+$/, "");
      return {
        id: `upload-${Date.now()}-${idx}`,
        titleEn: baseName,
        titleJa: "Custom scan",
        imageUrl: URL.createObjectURL(file),
        file,
        subtitle: `${Math.max(1, Math.round(file.size / 1024))} KB · Uploaded`,
        isCustom: true,
      };
    });

    setPages((prev) => [...prev, ...added]);
    if (added[0]) {
      setActivePageId(added[0].id);
    }
    if (added.length > 1) {
      setReaderLayout("scroll");
    }
    setErrorMessage(null);
  };

  const handleRemoveCustomPage = (pageId: string) => {
    setPages((prev) => {
      const target = prev.find((p) => p.id === pageId);
      if (target?.isCustom) {
        URL.revokeObjectURL(target.imageUrl);
      }
      const next = prev.filter((p) => p.id !== pageId);
      if (activePageId === pageId && next[0]) {
        setActivePageId(next[0].id);
      }
      return next;
    });
  };

  const handleFileInput = (e: ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      acceptCustomFiles(e.target.files);
      e.target.value = "";
    }
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragOver(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      acceptCustomFiles(e.dataTransfer.files);
    }
  };

  const handleEditBubbleText = (bubbleId: string, nextText: string) => {
    if (!activePage) return;
    const key = cacheKey(activePage.id, targetLang);
    setTranslations((prev) => {
      const current = prev[key];
      if (!current) return prev;
      return {
        ...prev,
        [key]: {
          ...current,
          bubbles: current.bubbles.map((b) =>
            b.id === bubbleId ? { ...b, translated_text: nextText } : b,
          ),
        },
      };
    });
  };

  const visiblePages = readerLayout === "scroll" ? pages : activePage ? [activePage] : [];

  return (
    <div className="kl-outer-shell">
      <div className="kl-paper-vessel">
        {/* Top Editorial Masthead & Segmented Field Controls */}
        <header className="flex flex-wrap items-center justify-between gap-4 border-b border-[#141413]/14 bg-[#FDFBF7]/85 px-6 py-4">
          <div className="flex items-center gap-3.5">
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
                Local-first Japanese manga translator · Multi-page batch · Arabic RTL
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <SegmentedControl
              label="Target translation language"
              value={targetLang}
              options={LANG_OPTIONS}
              onChange={handleLanguageChange}
            />

            <button
              type="button"
              onClick={() => void runActiveTranslation()}
              disabled={isTranslating}
              className="inline-flex cursor-pointer items-center gap-2 rounded-[4px] bg-[#D93829] px-3.5 py-2 text-xs font-semibold text-[#F8F5EE] transition-colors hover:bg-[#B92D20] disabled:cursor-wait disabled:opacity-65"
            >
              <ScanLine className="h-4 w-4" aria-hidden="true" />
              <span>
                {batchProgress
                  ? `Scanning ${batchProgress.done}/${batchProgress.total}...`
                  : isTranslating
                    ? "Scanning..."
                    : "Translate Page"}
              </span>
            </button>

            <button
              type="button"
              onClick={() => void runBatchTranslation()}
              disabled={isTranslating}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-[4px] border border-[#141413] bg-[#141413] px-3 py-2 text-xs font-semibold text-[#F8F5EE] transition-colors hover:bg-[#2a2a28] disabled:cursor-wait disabled:opacity-65"
            >
              <Layers className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Translate All ({pages.length})</span>
            </button>
          </div>
        </header>

        {/* Framed Grid Workspace */}
        <main className="grid grid-cols-1 gap-4 p-4 lg:grid-cols-12">
          {/* Left Rail: Multi-Page Queue + Multi-File Drag-and-Drop */}
          <section className="kl-frame kl-frame-brackets flex flex-col gap-4 p-4 lg:col-span-3">
            <div className="border-b border-[#141413]/14 pb-3">
              <h2 className="text-sm font-semibold text-[#141413]">
                Manuscript Queue ({pages.length})
              </h2>
              <p className="mt-0.5 text-xs text-[#52504B]">
                Published manga plates or drop multiple scans at once.
              </p>
            </div>

            <div className="flex flex-col gap-2">
              {pages.map((page, idx) => {
                const selected = readerLayout === "single" && activePageId === page.id;
                const tr = translations[cacheKey(page.id, targetLang)];
                return (
                  <div
                    key={page.id}
                    className={`flex items-center gap-2 border p-2 transition-colors ${
                      selected
                        ? "border-[#141413] bg-[#141413] text-[#F8F5EE]"
                        : "border-[#141413]/14 bg-[#F8F5EE]/80 text-[#141413] hover:border-[#141413]/38"
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setActivePageId(page.id);
                        setSelectedBubbleId(null);
                      }}
                      className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 text-left"
                    >
                      <img
                        src={page.imageUrl}
                        alt={page.titleEn}
                        className="h-14 w-10 shrink-0 border border-[#141413]/20 object-cover"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="kl-font-mono text-[10px] opacity-65">
                            {String(idx + 1).padStart(2, "0")}
                          </span>
                          <span className="truncate text-xs font-semibold">
                            {page.titleEn}
                          </span>
                        </div>
                        <div
                          className={`kl-font-serif truncate text-xs ${
                            selected ? "text-[#F8F5EE]/80" : "text-[#52504B]"
                          }`}
                        >
                          {page.titleJa}
                        </div>
                        <div
                          className={`kl-font-mono mt-0.5 flex items-center gap-1 text-[10px] ${
                            tr
                              ? selected
                                ? "text-[#A7F3D0]"
                                : "text-[#2D6A4F]"
                              : selected
                                ? "text-[#F8F5EE]/65"
                                : "text-[#52504B]"
                          }`}
                        >
                          {tr ? (
                            <>
                              <CheckCircle2 className="h-3 w-3 shrink-0" aria-hidden="true" />
                              <span>{tr.bubbles.length} bubbles ready</span>
                            </>
                          ) : (
                            <span className="truncate">{page.subtitle}</span>
                          )}
                        </div>
                      </div>
                    </button>

                    {page.isCustom ? (
                      <button
                        type="button"
                        onClick={() => handleRemoveCustomPage(page.id)}
                        aria-label={`Remove ${page.titleEn}`}
                        className={`shrink-0 cursor-pointer p-1 hover:text-[#D93829] ${
                          selected ? "text-[#F8F5EE]/70" : "text-[#52504B]"
                        }`}
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    ) : null}
                  </div>
                );
              })}
            </div>

            {/* Multi-File Drag-and-Drop Uploader */}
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
                Drop 1 or more manga pages
              </p>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="mt-2 cursor-pointer border border-[#141413]/25 bg-[#FDFBF7] px-3 py-1 text-xs font-medium text-[#141413] hover:border-[#141413]"
              >
                Add images
              </button>
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept="image/png,image/jpeg,image/webp"
                onChange={handleFileInput}
                className="sr-only"
                aria-label="Upload one or more manga page images"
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
                <option value="auto">Auto (Ollama → Neural → Demo Cache)</option>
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
            <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-[#141413]/14 pb-3">
              <div className="flex flex-wrap items-center gap-2">
                <SegmentedControl
                  label="Page view mode"
                  value={viewMode}
                  options={VIEW_OPTIONS}
                  onChange={setViewMode}
                  size="sm"
                />
                <SegmentedControl
                  label="Reader layout"
                  value={readerLayout}
                  options={LAYOUT_OPTIONS}
                  onChange={setReaderLayout}
                  size="sm"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {activeTranslation ? (
                  <>
                    <button
                      type="button"
                      disabled={exportStatus === "copying"}
                      onClick={() => void handleCopyOutput()}
                      className="inline-flex cursor-pointer items-center gap-1.5 border border-[#141413]/20 bg-[#FDFBF7] px-2.5 py-1.5 text-xs font-medium text-[#141413] transition-colors hover:border-[#141413] disabled:opacity-60"
                    >
                      {exportStatus === "copied" ? (
                        <Check className="h-3.5 w-3.5 text-[#2D6A4F]" aria-hidden="true" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      <span>
                        {exportStatus === "copied"
                          ? "Copied"
                          : exportStatus === "copying"
                            ? "Copying..."
                            : "Copy"}
                      </span>
                    </button>

                    <button
                      type="button"
                      disabled={exportStatus === "saving"}
                      onClick={() => void handleSaveOutput()}
                      className="inline-flex cursor-pointer items-center gap-1.5 border border-[#141413] bg-[#141413] px-2.5 py-1.5 text-xs font-medium text-[#F8F5EE] transition-colors hover:bg-[#2a2a28] disabled:opacity-60"
                    >
                      <Download className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>
                        {exportStatus === "saving"
                          ? "Saving..."
                          : readerLayout === "scroll"
                            ? "Save All PNG"
                            : "Save PNG"}
                      </span>
                    </button>
                  </>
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

            <div className="flex flex-col gap-8">
              {visiblePages.map((page, idx) => {
                const pageTr = translations[cacheKey(page.id, targetLang)] ?? null;
                return (
                  <MangaStage
                    key={page.id}
                    sourceImageUrl={page.imageUrl}
                    translation={pageTr}
                    targetLang={targetLang}
                    viewMode={viewMode}
                    isTranslating={isTranslating && (activePageId === page.id || readerLayout === "scroll")}
                    selectedBubbleId={activePageId === page.id ? selectedBubbleId : null}
                    onSelectBubble={(bubbleId) => {
                      setActivePageId(page.id);
                      setSelectedBubbleId(bubbleId);
                    }}
                    onPeekBubble={(bubble) => setPeekBubble(bubble)}
                    scanTriggerKey={scanKeys[page.id] ?? 0}
                    pageLabel={
                      readerLayout === "scroll"
                        ? `${String(idx + 1).padStart(2, "0")} · ${page.titleEn} (${page.titleJa})`
                        : undefined
                    }
                  />
                );
              })}
            </div>
          </section>

          {/* Right Rail: Toggleable Bubble Inspector Drawer */}
          {inspectorOpen ? (
            <div className="lg:col-span-3">
              <div className="sticky top-4">
                <BubbleInspector
                  translation={activeTranslation}
                  selectedBubbleId={selectedBubbleId}
                  onSelectBubble={setSelectedBubbleId}
                  onEditBubbleText={handleEditBubbleText}
                />
              </div>
            </div>
          ) : null}
        </main>
      </div>

      {/* Fixed non-reflowing Hover-to-Peek Japanese Ink Proof Bar (CLS = 0, zero scroll glitch) */}
      {peekBubble ? (
        <div
          role="status"
          aria-live="polite"
          className="pointer-events-none fixed bottom-4 left-1/2 z-50 w-[min(680px,calc(100vw-32px))] -translate-x-1/2 border border-[#141413]/30 bg-[#FDFBF7]/98 px-4 py-2.5 text-sm text-[#141413] shadow-[0_12px_36px_rgba(20,20,19,0.24)] backdrop-blur-sm"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-[2px] bg-[#D93829] kl-font-mono text-[11px] font-semibold text-[#F8F5EE]">
                {peekBubble.reading_order}
              </span>
              <span className="kl-font-serif truncate text-sm font-semibold text-[#141413]">
                {peekBubble.original_ja}
              </span>
            </div>
            <span className="kl-font-mono shrink-0 text-[11px] text-[#52504B]">
              OCR {Math.round(peekBubble.ocr_confidence * 100)}%
            </span>
          </div>
          {peekBubble.literal_note ? (
            <p className="mt-1 truncate text-[11px] text-[#52504B]">
              {peekBubble.literal_note}
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
