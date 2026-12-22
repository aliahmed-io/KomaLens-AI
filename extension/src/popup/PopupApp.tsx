import { useEffect, useState } from "react";
import { BookOpen, Cpu, ScanLine, Trash2 } from "lucide-react";
import { SegmentedControl, type SegmentOption } from "../components/SegmentedControl";
import { DEFAULT_ENGINE_URL, fetchEngineHealth } from "../lib/apiClient";
import type {
  HealthResponse,
  TargetLanguage,
  TranslatorBackend,
} from "../types/komalens";

const LANG_OPTIONS: readonly SegmentOption<TargetLanguage>[] = [
  { value: "en", label: "EN", shortLabel: "EN" },
  { value: "ar", label: "AR", shortLabel: "AR" },
  { value: "fr", label: "FR", shortLabel: "FR" },
  { value: "es", label: "ES", shortLabel: "ES" },
];

export function PopupApp() {
  const [targetLang, setTargetLang] = useState<TargetLanguage>("en");
  const [backend, setBackend] = useState<TranslatorBackend>("auto");
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [statusMessage, setStatusMessage] = useState<string>(
    "Ready to scan manga images on the active tab.",
  );
  const [busy, setBusy] = useState<boolean>(false);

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
      })) as { ok?: boolean; translatedCount?: number; error?: string } | undefined;

      if (response?.ok) {
        setStatusMessage(
          `Translated ${response.translatedCount ?? 0} manga page(s) in ${targetLang.toUpperCase()}.`,
        );
      } else {
        setStatusMessage(
          response?.error ??
            "No manga images detected on this tab. Try the built-in Demo Reader.",
        );
      }
    } catch {
      setStatusMessage(
        "Reload the tab or open the Offline Demo Reader to translate.",
      );
    } finally {
      setBusy(false);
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
    <div className="bg-[#141413] p-2">
      <div className="kl-frame-brackets rounded-[6px] border border-[#141413]/20 bg-[#F8F5EE] p-4">
        {/* Masthead */}
        <div className="flex items-center justify-between border-b border-[#141413]/14 pb-3">
          <div className="flex items-center gap-2.5">
            <div
              aria-hidden="true"
              className="flex h-8 w-8 items-center justify-center rounded-[2px] border-2 border-[#D93829] bg-[#D93829]/8 kl-font-serif text-sm font-bold text-[#D93829]"
            >
              駒
            </div>
            <div>
              <h1 className="text-sm font-bold leading-tight text-[#141413]">
                KomaLens-AI
              </h1>
              <p className="kl-font-mono text-[10px] text-[#52504B]">
                LOCAL MANGA TRANSLATOR
              </p>
            </div>
          </div>

          <span className="kl-font-mono inline-flex items-center gap-1 border border-[#141413]/14 bg-[#FDFBF7] px-2 py-0.5 text-[10px] text-[#141413]">
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                health ? "bg-[#2D6A4F]" : "bg-[#D93829]"
              }`}
            />
            {health ? health.device.toUpperCase() : "OFFLINE"}
          </span>
        </div>

        {/* Language Segmented Dock */}
        <div className="mt-3.5">
          <div className="mb-1.5 flex items-center justify-between text-[11px] font-medium text-[#52504B]">
            <span>Target language</span>
            <span className="kl-font-mono text-[10px]">
              {targetLang === "ar" ? "RTL Cairo" : "Comic LTR"}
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

        {/* Backend Selector */}
        <div className="mt-3">
          <label
            htmlFor="popup-backend"
            className="block text-[11px] font-medium text-[#52504B]"
          >
            Translation backend
          </label>
          <select
            id="popup-backend"
            value={backend}
            onChange={(e) => setBackend(e.target.value as TranslatorBackend)}
            className="mt-1 w-full border border-[#141413]/20 bg-[#FDFBF7] px-2 py-1.5 text-xs text-[#141413]"
          >
            <option value="auto">Auto (Ollama → NLLB → Cache)</option>
            <option value="ollama">Ollama Local LLM</option>
            <option value="nllb">NLLB-200 Local</option>
            <option value="demo-cache">Offline Demo Cache</option>
          </select>
        </div>

        {/* Primary Action: Vermilion Hanko Stamp */}
        <div className="mt-4 flex gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleTranslateActiveTab()}
            className="flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-[4px] bg-[#D93829] px-3 py-2 text-xs font-semibold text-[#F8F5EE] transition-colors hover:bg-[#B92D20] disabled:opacity-65"
          >
            <ScanLine className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{busy ? "Translating..." : "Translate Page"}</span>
          </button>
          <button
            type="button"
            onClick={() => void handleClearOverlays()}
            aria-label="Clear translated overlays"
            className="inline-flex cursor-pointer items-center justify-center border border-[#141413]/20 bg-[#FDFBF7] px-2.5 py-2 text-[#141413] hover:border-[#141413]"
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>

        {/* Open Built-in Offline Demo Reader */}
        <button
          type="button"
          onClick={handleOpenDemoReader}
          className="mt-2 flex w-full cursor-pointer items-center justify-center gap-1.5 border border-[#141413]/20 bg-[#EFECE3] px-3 py-2 text-xs font-medium text-[#141413] transition-colors hover:border-[#141413]"
        >
          <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Open Offline Demo Reader</span>
        </button>

        {/* Engine Telemetry Footer */}
        <div className="mt-3.5 border-t border-[#141413]/14 pt-2.5 text-[11px] text-[#52504B]">
          <div className="flex items-center gap-1.5">
            <Cpu className="h-3 w-3 shrink-0 text-[#141413]" aria-hidden="true" />
            <span className="truncate">
              {health
                ? `${health.models["translator"] ?? "demo-cache"} · ${health.cache_entries} cached`
                : "Start engine: .\\start-komalens.ps1"}
            </span>
          </div>
          <p className="mt-1 leading-snug text-[#141413]">{statusMessage}</p>
        </div>
      </div>
    </div>
  );
}
