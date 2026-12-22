import { useEffect, useState } from "react";
import { BookOpen, Cpu, Crop, ScanLine, Trash2 } from "lucide-react";
import { SegmentedControl, type SegmentOption } from "../components/SegmentedControl";
import { DEFAULT_ENGINE_URL, fetchEngineHealth } from "../lib/apiClient";
import type {
  FontPreset,
  HealthResponse,
  ReaderSettings,
  TargetLanguage,
  TranslatorBackend,
} from "../types/komalens";

const STORAGE_KEY = "komalens_settings";

const LANG_OPTIONS: readonly SegmentOption<TargetLanguage>[] = [
  { value: "en", label: "EN", shortLabel: "EN" },
  { value: "ar", label: "AR", shortLabel: "AR" },
  { value: "fr", label: "FR", shortLabel: "FR" },
  { value: "es", label: "ES", shortLabel: "ES" },
];

export function PopupApp() {
  const [targetLang, setTargetLang] = useState<TargetLanguage>("en");
  const [backend, setBackend] = useState<TranslatorBackend>("auto");
  const [fontPreset, setFontPreset] = useState<FontPreset>("comic");
  const [fontScale, setFontScale] = useState<number>(1.0);
  const [glossary, setGlossary] = useState<string>("");
  const [autoScroll, setAutoScroll] = useState<boolean>(false);
  const [glossaryOpen, setGlossaryOpen] = useState<boolean>(false);
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [statusMessage, setStatusMessage] = useState<string>(
    "Alt+T translate · Alt+S snip · Hold Space raw.",
  );
  const [busy, setBusy] = useState<boolean>(false);

  useEffect(() => {
    try {
      void chrome.storage.local.get(STORAGE_KEY).then((res) => {
        const saved = res[STORAGE_KEY] as Partial<ReaderSettings> | undefined;
        if (!saved) return;
        if (saved.targetLang) setTargetLang(saved.targetLang);
        if (saved.backend) setBackend(saved.backend);
        if (saved.fontPreset) setFontPreset(saved.fontPreset);
        if (typeof saved.fontScale === "number") setFontScale(saved.fontScale);
        if (typeof saved.glossary === "string") setGlossary(saved.glossary);
        if (typeof saved.autoScroll === "boolean") setAutoScroll(saved.autoScroll);
      });
    } catch {
      // Ignore outside chrome extension runtime
    }
  }, []);

  useEffect(() => {
    const next: ReaderSettings = {
      targetLang,
      backend,
      fontPreset,
      fontScale,
      glossary,
      autoScroll,
    };
    try {
      void chrome.storage.local.set({ [STORAGE_KEY]: next });
    } catch {
      // Ignore outside chrome extension runtime
    }
  }, [targetLang, backend, fontPreset, fontScale, glossary, autoScroll]);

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

  const handleTranslateActiveTab = async () => {
    setBusy(true);
    setStatusMessage("Scanning active tab for manga pages...");
    try {
      const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
      const activeTab = tabs[0];
      if (!activeTab?.id) {
        setStatusMessage("No active browser tab found.");
        return;
      }
      const response = (await chrome.tabs.sendMessage(activeTab.id, {
        type: "KOMALENS_TRANSLATE_PAGE",
        targetLang,
        backend,
        fontPreset,
        fontScale,
        glossary,
      })) as { ok?: boolean; translatedCount?: number; error?: string } | undefined;

      if (response?.ok) {
        setStatusMessage(
          `Translated ${response.translatedCount ?? 0} page(s) in ${targetLang.toUpperCase()}. Hold Space to peek raw.`,
        );
      } else {
        setStatusMessage(
          response?.error ??
            "No manga images found. Use Snip (Alt+S) for canvas sites.",
        );
      }
    } catch {
      setStatusMessage("Reload the tab or open the Offline Studio Reader.");
    } finally {
      setBusy(false);
    }
  };

  const handleSnipRegion = async () => {
    try {
      const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
      const activeTab = tabs[0];
      if (!activeTab?.id) return;
      await chrome.tabs.sendMessage(activeTab.id, {
        type: "KOMALENS_START_SNIP",
        targetLang,
        backend,
        fontPreset,
        fontScale,
        glossary,
      });
      window.close();
    } catch {
      setStatusMessage("Reload the webpage first, then press Alt+S to snip.");
    }
  };

  const handleToggleAutoScroll = async (enabled: boolean) => {
    setAutoScroll(enabled);
    try {
      const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
      const activeTab = tabs[0];
      if (activeTab?.id) {
        await chrome.tabs.sendMessage(activeTab.id, {
          type: "KOMALENS_SET_AUTO_SCROLL",
          enabled,
          targetLang,
          backend,
          fontPreset,
          fontScale,
          glossary,
        });
      }
      setStatusMessage(
        enabled
          ? "Webtoon Auto-Scroll ON: pages translate as you scroll."
          : "Webtoon Auto-Scroll OFF.",
      );
    } catch {
      setStatusMessage("Preference saved for next manga page.");
    }
  };

  const handleClearOverlays = async () => {
    try {
      const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
      const activeTab = tabs[0];
      if (activeTab?.id) {
        await chrome.tabs.sendMessage(activeTab.id, {
          type: "KOMALENS_CLEAR_OVERLAYS",
        });
        setStatusMessage("Cleared translated overlays.");
      }
    } catch {
      setStatusMessage("No active overlays on this tab.");
    }
  };

  const handleOpenDemoReader = () => {
    const demoUrl = chrome.runtime.getURL("src/demo/index.html");
    void chrome.tabs.create({ url: demoUrl });
  };

  return (
    <div className="bg-[#0C0C0B] p-2.5 text-[#F5F0E6]">
      <div className="kl-brackets-dark border border-[#F5F0E6]/14 p-4">
        {/* Masthead */}
        <div className="flex items-center justify-between border-b border-[#F5F0E6]/12 pb-3">
          <div className="flex items-center gap-2.5">
            <div
              aria-hidden="true"
              className="flex h-8 w-8 items-center justify-center rounded-[2px] border border-[#E23D28] bg-[#E23D28]/14 kl-font-serif text-sm font-bold text-[#E23D28]"
            >
              駒
            </div>
            <div>
              <h1 className="text-sm font-bold leading-tight text-[#F5F0E6]">
                KomaLens-AI
              </h1>
              <p className="kl-font-mono text-[10px] text-[#9B9589]">
                LOCAL STUDIO EXTENSION
              </p>
            </div>
          </div>

          <span className="kl-font-mono inline-flex items-center gap-1.5 border border-[#F5F0E6]/14 bg-[#0C0C0B] px-2 py-0.5 text-[10px] text-[#F5F0E6]">
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                health ? "bg-[#3A8B64]" : "bg-[#E23D28]"
              }`}
            />
            {health ? health.device.toUpperCase() : "OFFLINE"}
          </span>
        </div>

        {/* Language Segmented Dock */}
        <div className="mt-3">
          <div className="mb-1.5 flex items-center justify-between text-[11px] font-medium text-[#9B9589]">
            <span>Target language</span>
            <span className="kl-font-mono text-[10px] text-[#F5F0E6]/75">
              {targetLang === "ar" ? "RTL Arabic" : "Comic LTR"}
            </span>
          </div>
          <SegmentedControl
            label="Target language"
            value={targetLang}
            options={LANG_OPTIONS}
            onChange={setTargetLang}
            size="sm"
          />
        </div>

        {/* Font Preset + Size Scale */}
        <div className="mt-3 grid grid-cols-2 gap-2">
          <div>
            <label htmlFor="popup-font" className="block text-[11px] font-medium text-[#9B9589]">
              Font style
            </label>
            <select
              id="popup-font"
              value={fontPreset}
              onChange={(e) => setFontPreset(e.target.value as FontPreset)}
              className="mt-1 w-full border border-[#F5F0E6]/14 bg-[#0C0C0B] px-2 py-1 text-xs text-[#F5F0E6]"
            >
              <option value="comic">Comic Neue</option>
              <option value="wild">Wild Display</option>
              <option value="editorial">Editorial Sans</option>
              <option value="arabic-cairo">Arabic Cairo</option>
              <option value="arabic-tajawal">Arabic Tajawal</option>
            </select>
          </div>
          <div>
            <label htmlFor="popup-scale" className="block text-[11px] font-medium text-[#9B9589]">
              Size ({Math.round(fontScale * 100)}%)
            </label>
            <input
              id="popup-scale"
              type="range"
              min={0.75}
              max={1.35}
              step={0.05}
              value={fontScale}
              onChange={(e) => setFontScale(Number(e.target.value))}
              className="mt-2 w-full accent-[#E23D28]"
            />
          </div>
        </div>

        {/* Auto-Scroll Toggle */}
        <div className="mt-3 flex items-center justify-between gap-2 border-y border-[#F5F0E6]/12 py-2">
          <label htmlFor="popup-autoscroll" className="text-[11px] font-medium text-[#F5F0E6]">
            Auto-translate on scroll (Webtoon)
          </label>
          <input
            id="popup-autoscroll"
            type="checkbox"
            checked={autoScroll}
            onChange={(e) => void handleToggleAutoScroll(e.target.checked)}
            className="h-4 w-4 accent-[#E23D28]"
          />
        </div>

        {/* Collapsible Glossary */}
        <div className="mt-2">
          <button
            type="button"
            onClick={() => setGlossaryOpen((o) => !o)}
            className="flex w-full cursor-pointer items-center justify-between text-[11px] font-medium text-[#9B9589] hover:text-[#F5F0E6]"
          >
            <span>Character Glossary {glossary.trim() ? "(active)" : ""}</span>
            <span className="kl-font-mono">{glossaryOpen ? "−" : "+"}</span>
          </button>
          {glossaryOpen ? (
            <textarea
              rows={2}
              value={glossary}
              onChange={(e) => setGlossary(e.target.value)}
              placeholder={"晴山空 = Sora Harayama (he/him)\n雨宮静久 = Shizuku Amamiya"}
              className="mt-1.5 w-full resize-none border border-[#F5F0E6]/14 bg-[#0C0C0B] px-2 py-1 text-[11px] text-[#F5F0E6]"
            />
          ) : null}
        </div>

        {/* Backend Selector */}
        <div className="mt-2.5">
          <select
            aria-label="Translation backend"
            value={backend}
            onChange={(e) => setBackend(e.target.value as TranslatorBackend)}
            className="w-full border border-[#F5F0E6]/14 bg-[#0C0C0B] px-2 py-1 text-[11px] text-[#F5F0E6]"
          >
            <option value="auto">Backend: Auto (Ollama → Neural → Cache)</option>
            <option value="ollama">Backend: Ollama Local LLM</option>
            <option value="nllb">Backend: NLLB-200 Local</option>
            <option value="demo-cache">Backend: Offline Demo Cache</option>
          </select>
        </div>

        {/* Primary Actions */}
        <div className="mt-3 flex gap-1.5">
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleTranslateActiveTab()}
            className="flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-[4px] bg-[#E23D28] px-2.5 py-2 text-xs font-semibold text-[#F5F0E6] transition-colors hover:bg-[#C7321F] disabled:opacity-65"
          >
            <ScanLine className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{busy ? "Scanning..." : "Translate (Alt+T)"}</span>
          </button>
          <button
            type="button"
            onClick={() => void handleSnipRegion()}
            title="Snip any region or canvas panel (Alt+S)"
            aria-label="Snip screen region (Alt+S)"
            className="inline-flex cursor-pointer items-center justify-center gap-1 rounded-[4px] border border-[#F5F0E6]/22 bg-[#0C0C0B] px-2.5 py-2 text-xs font-medium text-[#F5F0E6] hover:border-[#F5F0E6]/60"
          >
            <Crop className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Snip</span>
          </button>
          <button
            type="button"
            onClick={() => void handleClearOverlays()}
            aria-label="Clear translated overlays"
            className="inline-flex cursor-pointer items-center justify-center rounded-[4px] border border-[#F5F0E6]/14 bg-[#0C0C0B] px-2 py-2 text-[#9B9589] hover:text-[#F5F0E6]"
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>

        {/* Open Built-in Offline Studio Reader */}
        <button
          type="button"
          onClick={handleOpenDemoReader}
          className="mt-2 flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-[4px] border border-[#F5F0E6]/14 bg-[#F5F0E6] px-3 py-1.5 text-xs font-semibold text-[#0C0C0B] transition-colors hover:bg-[#EAE4D7]"
        >
          <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Open Studio Reader</span>
        </button>

        {/* Engine Telemetry Footer */}
        <div className="mt-3 border-t border-[#F5F0E6]/12 pt-2 text-[11px] text-[#9B9589]">
          <div className="flex items-center gap-1.5">
            <Cpu className="h-3 w-3 shrink-0 text-[#E23D28]" aria-hidden="true" />
            <span className="truncate">
              {health
                ? `${health.models["translator"] ?? "demo-cache"} · ${health.cache_entries} cached`
                : "Start engine: .\\start-komalens.ps1"}
            </span>
          </div>
          <p className="mt-1 leading-snug text-[#F5F0E6]/88">{statusMessage}</p>
        </div>
      </div>
    </div>
  );
}
