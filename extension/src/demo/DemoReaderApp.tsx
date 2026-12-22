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
  ArrowLeft,
  BookMarked,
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
  Type,
  Upload,
} from "lucide-react";
import { BubbleInspector } from "../components/BubbleInspector";
import { MangaStage } from "../components/MangaStage";
import { SegmentedControl, type SegmentOption } from "../components/SegmentedControl";
import {
  DEFAULT_ENGINE_URL,
  extractArchiveFile,
  fetchEngineHealth,
  translatePageBlob,
} from "../lib/apiClient";
import {
  copyTranslatedPageToClipboard,
  downloadTranslatedPage,
} from "../lib/exportCanvas";
import type {
  BubbleResult,
  FontPreset,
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

const GLOSSARY_STORAGE_KEY = "komalens_demo_glossary";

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

function resolveInitialPlateId(): string {
  if (typeof window !== "undefined") {
    const param = new URLSearchParams(window.location.search).get("plate");
    if (param && INITIAL_PAGES.some((p) => p.id === param)) {
      return param;
    }
  }
  return INITIAL_PAGES[0]?.id ?? "sato";
}

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return (
    target.tagName === "INPUT" ||
    target.tagName === "TEXTAREA" ||
    target.tagName === "SELECT" ||
    target.isContentEditable
  );
}

export function DemoReaderApp() {
  const [pages, setPages] = useState<QueuePage[]>(INITIAL_PAGES);
  const [activePageId, setActivePageId] = useState<string>(resolveInitialPlateId);
  const [readerLayout, setReaderLayout] = useState<ReaderLayout>("single");
  const [targetLang, setTargetLang] = useState<TargetLanguage>("en");
  const [backend, setBackend] = useState<TranslatorBackend>("auto");
  const [fontPreset, setFontPreset] = useState<FontPreset>("comic");
  const [fontScale, setFontScale] = useState<number>(1.0);
  const [glossary, setGlossary] = useState<string>(() => {
    try {
      return window.localStorage.getItem(GLOSSARY_STORAGE_KEY) ?? "";
    } catch {
      return "";
    }
  });
  const [glossaryOpen, setGlossaryOpen] = useState<boolean>(false);
  const [autoScrollTranslate, setAutoScrollTranslate] = useState<boolean>(false);
  const [viewMode, setViewMode] = useState<ViewMode>("translated");
  const [holdingSpace, setHoldingSpace] = useState<boolean>(false);
  const [inspectorOpen, setInspectorOpen] = useState<boolean>(true);
  const [isTranslating, setIsTranslating] = useState<boolean>(false);
  const [isExtractingArchive, setIsExtractingArchive] = useState<boolean>(false);
  const [batchProgress, setBatchProgress] = useState<{ done: number; total: number } | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [translations, setTranslations] = useState<Record<string, TranslatePageResponse>>({});
  const [selectedBubbleId, setSelectedBubbleId] = useState<string | null>(null);
  const [peekBubble, setPeekBubble] = useState<BubbleResult | null>(null);
  const [scanKeys, setScanKeys] = useState<Record<string, number>>({});
  const [isDragOver, setIsDragOver] = useState<boolean>(false);
  const [exportStatus, setExportStatus] = useState<"idle" | "saving" | "copying" | "copied">("idle");
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const pageNodeRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const inFlightKeysRef = useRef<Set<string>>(new Set());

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

  useEffect(() => {
    try {
      window.localStorage.setItem(GLOSSARY_STORAGE_KEY, glossary);
    } catch {
      // Ignore storage quota errors
    }
  }, [glossary]);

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
        glossary: glossary.trim() || undefined,
      });

      const key = cacheKey(page.id, lang);
      setTranslations((prev) => ({ ...prev, [key]: result }));
      setScanKeys((prev) => ({ ...prev, [page.id]: (prev[page.id] ?? 0) + 1 }));
      return result;
    },
    [backend, cacheKey, glossary],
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

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (isTypingTarget(e.target)) return;
      if (e.code === "Space" && !e.repeat) {
        e.preventDefault();
        setHoldingSpace(true);
      } else if (e.altKey && e.key.toLowerCase() === "t") {
        e.preventDefault();
        void runActiveTranslation();
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === "Space") setHoldingSpace(false);
    };
    const onBlur = () => setHoldingSpace(false);

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
    };
  }, [runActiveTranslation]);

  useEffect(() => {
    if (!autoScrollTranslate || readerLayout !== "scroll") return;

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const pageId = entry.target.getAttribute("data-page-id");
          if (!pageId) continue;
          const key = cacheKey(pageId, targetLang);
          if (translations[key] || inFlightKeysRef.current.has(key)) continue;

          const targetPage = pages.find((p) => p.id === pageId);
          if (!targetPage) continue;

          inFlightKeysRef.current.add(key);
          void translateSinglePage(targetPage, targetLang)
            .catch(() => {
              // Keep scrolling smooth
            })
            .finally(() => {
              inFlightKeysRef.current.delete(key);
            });
        }
      },
      { rootMargin: "250px 0px" },
    );

    for (const page of pages) {
      const node = pageNodeRefs.current[page.id];
      if (node) observer.observe(node);
    }

    return () => observer.disconnect();
  }, [autoScrollTranslate, readerLayout, pages, targetLang, translations, cacheKey, translateSinglePage]);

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
          await downloadTranslatedPage(item.tr, targetLang, item.page.titleEn, fontPreset, fontScale);
        }
      } else if (activePage && activeTranslation) {
        await downloadTranslatedPage(activeTranslation, targetLang, activePage.titleEn, fontPreset, fontScale);
      }
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Failed to save translated PNG.");
    } finally {
      setExportStatus("idle");
    }
  }, [activePage, activeTranslation, cacheKey, fontPreset, fontScale, pages, readerLayout, targetLang, translations]);

  const handleCopyOutput = useCallback(async () => {
    if (!activeTranslation) return;
    setErrorMessage(null);
    setExportStatus("copying");
    try {
      await copyTranslatedPageToClipboard(activeTranslation, targetLang, fontPreset, fontScale);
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
  }, [activeTranslation, fontPreset, fontScale, targetLang]);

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
        const msg = err instanceof Error ? err.message : "Batch translation interrupted.";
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

  const acceptUploadedFiles = async (fileList: FileList | File[]) => {
    const incoming = Array.from(fileList);
    const images = incoming.filter((f) => f.type.startsWith("image/"));
    const archives = incoming.filter((f) =>
      /\.(cbz|zip|pdf)$/i.test(f.name) || f.type === "application/pdf",
    );

    if (images.length === 0 && archives.length === 0) {
      setErrorMessage("Please drop PNG/JPEG/WebP images or .cbz / .zip / .pdf chapter archives.");
      return;
    }

    setErrorMessage(null);
    const added: QueuePage[] = images.map((file, idx) => ({
      id: `upload-${Date.now()}-${idx}`,
      titleEn: file.name.replace(/\.[^.]+$/, ""),
      titleJa: "Custom scan",
      imageUrl: URL.createObjectURL(file),
      file,
      subtitle: `${Math.max(1, Math.round(file.size / 1024))} KB · Uploaded`,
      isCustom: true,
    }));

    if (archives.length > 0) {
      setIsExtractingArchive(true);
      try {
        for (const archive of archives) {
          const res = await extractArchiveFile(archive);
          res.pages.forEach((p, idx) => {
            added.push({
              id: `arch-${Date.now()}-${idx}-${p.filename}`,
              titleEn: p.filename.replace(/\.[^.]+$/, ""),
              titleJa: res.archive_name,
              imageUrl: p.data_url,
              subtitle: `${p.width}×${p.height} · Chapter`,
              isCustom: true,
            });
          });
        }
      } catch (err) {
        setErrorMessage(err instanceof Error ? err.message : "Failed to extract chapter archive.");
      } finally {
        setIsExtractingArchive(false);
      }
    }

    if (added.length > 0) {
      setPages((prev) => [...prev, ...added]);
      if (added[0]) setActivePageId(added[0].id);
      if (added.length > 1) setReaderLayout("scroll");
    }
  };

  const handleRemoveCustomPage = (pageId: string) => {
    setPages((prev) => {
      const target = prev.find((p) => p.id === pageId);
      if (target?.isCustom && target.imageUrl.startsWith("blob:")) {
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
      void acceptUploadedFiles(e.target.files);
      e.target.value = "";
    }
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragOver(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      void acceptUploadedFiles(e.dataTransfer.files);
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
    <div className="kl-band-obsidian min-h-screen text-[#F5F0E6]">
      {/* Unified Studio Header matching the v2 Editorial Landing Page */}
      <header className="sticky top-0 z-40 border-b border-[#F5F0E6]/10 bg-[#0C0C0B]/92 backdrop-blur-md">
        <div className="mx-auto flex max-w-[1520px] flex-wrap items-center justify-between gap-4 px-5 py-3.5 lg:px-8">
          <div className="flex items-center gap-3.5">
            <a
              href="/"
              className="inline-flex items-center gap-1.5 border border-[#F5F0E6]/14 bg-[#161614] px-2.5 py-1.5 text-xs text-[#9B9589] transition-colors hover:border-[#F5F0E6]/40 hover:text-[#F5F0E6]"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Overview</span>
            </a>

            <div className="flex items-center gap-3">
              <div
                aria-hidden="true"
                className="flex h-9 w-9 items-center justify-center rounded-[3px] border border-[#E23D28] bg-[#E23D28]/14 kl-font-serif text-base font-bold text-[#E23D28]"
              >
                駒
              </div>
              <div>
                <div className="flex items-center gap-2.5">
                  <h1 className="kl-display-serif text-xl font-semibold tracking-tight text-[#F5F0E6]">
                    KomaLens Studio
                  </h1>
                  <span className="kl-font-mono inline-flex items-center gap-1.5 border border-[#F5F0E6]/12 bg-[#161614] px-2 py-0.5 text-[10px] text-[#9B9589]">
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        health ? "bg-[#3A8B64]" : "bg-[#D18A29]"
                      }`}
                    />
                    {health ? `LOCAL ${health.device.toUpperCase()}` : "ENGINE OFFLINE"}
                  </span>
                </div>
                <p className="hidden text-[11px] text-[#9B9589] sm:block">
                  Alt+T translate · Hold Space peek raw · CBZ / ZIP / PDF chapters
                </p>
              </div>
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
              className="inline-flex cursor-pointer items-center gap-2 rounded-[4px] bg-[#E23D28] px-3.5 py-2 text-xs font-semibold text-[#F5F0E6] transition-colors hover:bg-[#C7321F] disabled:cursor-wait disabled:opacity-65"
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
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-[4px] border border-[#F5F0E6]/22 bg-[#161614] px-3 py-2 text-xs font-semibold text-[#F5F0E6] transition-colors hover:border-[#F5F0E6]/55 disabled:cursor-wait disabled:opacity-65"
            >
              <Layers className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Translate All ({pages.length})</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Obsidian Studio Grid */}
      <main className="mx-auto grid max-w-[1520px] grid-cols-1 gap-4 p-4 lg:grid-cols-12 lg:px-8 lg:py-6">
        {/* Left Rail: Manuscript Queue + Archive Dropzone + Glossary */}
        <section className="kl-brackets-dark flex flex-col gap-4 border border-[#F5F0E6]/12 p-4 lg:col-span-3">
          <div className="border-b border-[#F5F0E6]/12 pb-3">
            <h2 className="text-sm font-semibold text-[#F5F0E6]">
              Manuscript Queue ({pages.length})
            </h2>
            <p className="mt-0.5 text-xs text-[#9B9589]">
              Drop raw scans or .cbz / .zip / .pdf chapters.
            </p>
          </div>

          <div className="flex max-h-[300px] flex-col gap-2 overflow-y-auto pr-0.5">
            {pages.map((page, idx) => {
              const selected = readerLayout === "single" && activePageId === page.id;
              const tr = translations[cacheKey(page.id, targetLang)];
              return (
                <div
                  key={page.id}
                  className={`flex items-center gap-2 border p-2 transition-colors ${
                    selected
                      ? "border-[#F5F0E6] bg-[#F5F0E6] text-[#0C0C0B]"
                      : "border-[#F5F0E6]/10 bg-[#0C0C0B]/70 text-[#F5F0E6] hover:border-[#F5F0E6]/32"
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
                      className="h-14 w-10 shrink-0 border border-[#0C0C0B]/20 object-cover"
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
                          selected ? "text-[#0C0C0B]/75" : "text-[#9B9589]"
                        }`}
                      >
                        {page.titleJa}
                      </div>
                      <div
                        className={`kl-font-mono mt-0.5 flex items-center gap-1 text-[10px] ${
                          tr
                            ? selected
                              ? "text-[#166534]"
                              : "text-[#86EFAC]"
                            : selected
                              ? "text-[#0C0C0B]/65"
                              : "text-[#9B9589]"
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
                      className={`shrink-0 cursor-pointer p-1 hover:text-[#E23D28] ${
                        selected ? "text-[#0C0C0B]/60" : "text-[#9B9589]"
                      }`}
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  ) : null}
                </div>
              );
            })}
          </div>

          {/* Multi-File & Chapter Archive Dropzone */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragOver(true);
            }}
            onDragLeave={() => setIsDragOver(false)}
            onDrop={handleDrop}
            className={`flex flex-col items-center justify-center border border-dashed px-3 py-4 text-center transition-colors ${
              isDragOver
                ? "border-[#E23D28] bg-[#E23D28]/12"
                : "border-[#F5F0E6]/20 bg-[#0C0C0B]/60"
            }`}
          >
            <Upload className="h-4 w-4 text-[#9B9589]" aria-hidden="true" />
            <p className="mt-1.5 text-xs font-medium text-[#F5F0E6]">
              {isExtractingArchive
                ? "Extracting chapter pages..."
                : "Drop images or .cbz / .zip / .pdf"}
            </p>
            <button
              type="button"
              disabled={isExtractingArchive}
              onClick={() => fileInputRef.current?.click()}
              className="mt-2 cursor-pointer border border-[#F5F0E6]/22 bg-[#161614] px-3 py-1 text-xs font-medium text-[#F5F0E6] hover:border-[#F5F0E6]/60 disabled:opacity-60"
            >
              Import files / chapter
            </button>
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept="image/png,image/jpeg,image/webp,.cbz,.zip,.pdf"
              onChange={handleFileInput}
              className="sr-only"
              aria-label="Upload manga pages or CBZ/ZIP/PDF chapter archives"
            />
          </div>

          {/* Character Name Glossary & Gender Lock */}
          <div className="border-t border-[#F5F0E6]/12 pt-3">
            <button
              type="button"
              onClick={() => setGlossaryOpen((open) => !open)}
              className="flex w-full cursor-pointer items-center justify-between text-xs font-medium text-[#F5F0E6]"
            >
              <span className="inline-flex items-center gap-1.5">
                <BookMarked className="h-3.5 w-3.5 text-[#E23D28]" aria-hidden="true" />
                <span>Character Glossary</span>
              </span>
              <span className="kl-font-mono text-[11px] text-[#9B9589]">
                {glossary.trim() ? "ACTIVE" : glossaryOpen ? "−" : "+"}
              </span>
            </button>
            {glossaryOpen ? (
              <div className="mt-2">
                <textarea
                  rows={3}
                  value={glossary}
                  onChange={(e) => setGlossary(e.target.value)}
                  placeholder={"晴山空 = Sora Harayama (he/him)\n雨宮静久 = Shizuku Amamiya (she/her)"}
                  aria-label="Character name and gender glossary"
                  className="w-full resize-none border border-[#F5F0E6]/16 bg-[#0C0C0B] px-2 py-1.5 text-xs text-[#F5F0E6]"
                />
                <p className="mt-1 text-[10px] text-[#9B9589]">
                  Locks names &amp; pronouns across every page in this chapter.
                </p>
              </div>
            ) : null}
          </div>

          {/* Backend & Webtoon Auto-Scroll */}
          <div className="mt-auto flex flex-col gap-2.5 border-t border-[#F5F0E6]/12 pt-3">
            <label className="flex cursor-pointer items-center justify-between gap-2 text-xs text-[#F5F0E6]">
              <span>Auto-translate on scroll</span>
              <input
                type="checkbox"
                checked={autoScrollTranslate}
                onChange={(e) => {
                  setAutoScrollTranslate(e.target.checked);
                  if (e.target.checked) setReaderLayout("scroll");
                }}
                className="h-4 w-4 accent-[#E23D28]"
              />
            </label>

            <div>
              <label
                htmlFor="backend-select"
                className="block text-[11px] font-medium text-[#9B9589]"
              >
                Translation backend
              </label>
              <select
                id="backend-select"
                value={backend}
                onChange={(e) => setBackend(e.target.value as TranslatorBackend)}
                className="mt-1 w-full border border-[#F5F0E6]/16 bg-[#0C0C0B] px-2.5 py-1.5 text-xs text-[#F5F0E6]"
              >
                <option value="auto">Auto (Ollama → Neural → Demo Cache)</option>
                <option value="ollama">Ollama Local LLM (qwen2.5:7b)</option>
                <option value="nllb">Local NLLB-200 (600M)</option>
                <option value="demo-cache">Offline Demo Cache (0.1s)</option>
              </select>
            </div>
          </div>
        </section>

        {/* Center Gallery-Lit Manga Lightbox */}
        <section
          className={`kl-brackets-dark flex flex-col gap-4 border border-[#F5F0E6]/12 p-4 ${
            inspectorOpen ? "lg:col-span-6" : "lg:col-span-9"
          }`}
        >
          {/* Stage Utility Bar */}
          <div className="flex flex-col gap-2.5 border-b border-[#F5F0E6]/12 pb-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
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
                      className="inline-flex cursor-pointer items-center gap-1.5 border border-[#F5F0E6]/18 bg-[#0C0C0B] px-2.5 py-1.5 text-xs font-medium text-[#F5F0E6] transition-colors hover:border-[#F5F0E6]/50 disabled:opacity-60"
                    >
                      {exportStatus === "copied" ? (
                        <Check className="h-3.5 w-3.5 text-[#86EFAC]" aria-hidden="true" />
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
                      className="inline-flex cursor-pointer items-center gap-1.5 bg-[#F5F0E6] px-2.5 py-1.5 text-xs font-semibold text-[#0C0C0B] transition-colors hover:bg-[#EAE4D7] disabled:opacity-60"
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
                  className="inline-flex cursor-pointer items-center gap-1.5 border border-[#F5F0E6]/18 bg-[#0C0C0B] px-2.5 py-1.5 text-xs font-medium text-[#F5F0E6] hover:border-[#F5F0E6]/50"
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

            {/* Typography & Lettering Controls Row */}
            <div className="flex flex-wrap items-center justify-between gap-3 border border-[#F5F0E6]/10 bg-[#0C0C0B]/85 px-3 py-1.5 text-xs">
              <div className="flex flex-wrap items-center gap-2.5">
                <span className="inline-flex items-center gap-1 font-medium text-[#9B9589]">
                  <Type className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Lettering:</span>
                </span>
                <select
                  aria-label="Comic font preset"
                  value={fontPreset}
                  onChange={(e) => setFontPreset(e.target.value as FontPreset)}
                  className="border border-[#F5F0E6]/16 bg-[#161614] px-2 py-0.5 text-xs text-[#F5F0E6]"
                >
                  <option value="comic">Comic Neue</option>
                  <option value="wild">Wild Display (Bangers)</option>
                  <option value="editorial">Editorial Sans</option>
                  <option value="arabic-cairo">Arabic Cairo (RTL)</option>
                  <option value="arabic-tajawal">Arabic Tajawal (RTL)</option>
                </select>

                <label className="inline-flex items-center gap-1.5 text-[#9B9589]">
                  <span className="kl-font-mono text-[11px] text-[#F5F0E6]">
                    {Math.round(fontScale * 100)}%
                  </span>
                  <input
                    type="range"
                    min={0.75}
                    max={1.35}
                    step={0.05}
                    value={fontScale}
                    aria-label="Bubble text size multiplier"
                    onChange={(e) => setFontScale(Number(e.target.value))}
                    className="w-20 accent-[#E23D28]"
                  />
                </label>
              </div>

              <span className="kl-font-mono text-[11px] text-[#9B9589]">
                {holdingSpace ? "PEEKING ORIGINAL (JA)" : "Hold Space to peek raw"}
              </span>
            </div>
          </div>

          {errorMessage ? (
            <div
              role="alert"
              className="border border-[#E23D28]/60 bg-[#E23D28]/14 px-3.5 py-2.5 text-xs text-[#F5F0E6]"
            >
              {errorMessage}
            </div>
          ) : null}

          <div className="flex flex-col gap-8">
            {visiblePages.map((page, idx) => {
              const pageTr = translations[cacheKey(page.id, targetLang)] ?? null;
              return (
                <div
                  key={page.id}
                  data-page-id={page.id}
                  ref={(el) => {
                    pageNodeRefs.current[page.id] = el;
                  }}
                >
                  <MangaStage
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
                    fontPreset={fontPreset}
                    fontScale={fontScale}
                    forceOriginal={holdingSpace}
                    pageLabel={
                      readerLayout === "scroll"
                        ? `${String(idx + 1).padStart(2, "0")} · ${page.titleEn} (${page.titleJa})`
                        : undefined
                    }
                  />
                </div>
              );
            })}
          </div>
        </section>

        {/* Right Rail: Unified Obsidian Bubble Inspector */}
        {inspectorOpen ? (
          <div className="lg:col-span-3">
            <div className="sticky top-20">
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

      {/* Fixed non-reflowing Hover-to-Peek Japanese Ink Proof Bar (CLS = 0) */}
      {peekBubble ? (
        <div
          role="status"
          aria-live="polite"
          className="pointer-events-none fixed bottom-4 left-1/2 z-50 w-[min(680px,calc(100vw-32px))] -translate-x-1/2 border border-[#F5F0E6]/22 bg-[#161614]/96 px-4 py-2.5 text-sm text-[#F5F0E6] shadow-[0_16px_44px_rgba(0,0,0,0.55)] backdrop-blur-md"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-[2px] bg-[#E23D28] kl-font-mono text-[11px] font-semibold text-[#F5F0E6]">
                {peekBubble.reading_order}
              </span>
              <span className="kl-font-serif truncate text-sm font-semibold text-[#F5F0E6]">
                {peekBubble.original_ja}
              </span>
            </div>
            <span className="kl-font-mono shrink-0 text-[11px] text-[#9B9589]">
              OCR {Math.round(peekBubble.ocr_confidence * 100)}%
            </span>
          </div>
          {peekBubble.literal_note ? (
            <p className="mt-1 truncate text-[11px] text-[#9B9589]">
              {peekBubble.literal_note}
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
