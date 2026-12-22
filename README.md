# KomaLens-AI — 100% Free, Local-First Live Manga & Comic Translator

**KomaLens-AI** translates raw Japanese manga pages directly inside Chrome or the built-in offline **Demo Reader** with **$0 API cost, zero cloud lock-in, and 100% offline presentation safety**.

---

## System Enhancement Brief

KomaLens-AI pairs a **Manifest V3 Chrome Extension** and Japanese ink-and-paper **Offline Demo Reader** with a modular 4-stage **Local Python FastAPI Inference Engine** (`Detect -> OCR -> Inpaint -> Context Translate`) backed by a two-tier **SHA-256 memory + disk cache**.

- **3-Line Impact:**
  1. Eliminates cloud API keys, rate limits, and campus Wi-Fi risk by executing computer vision, OCR, and LLM translation locally on CPU/GPU.
  2. Delivers publication-grade comic lettering for English/French/Spanish and balanced **Arabic RTL (`Cairo` / `Tajawal`)** typography with orphan-word avoidance inside every speech bubble.
  3. Elevates the live senior-project presentation with a single-clock optical scanline reveal, interactive Before/After wipe slider, Hover-to-Peek Japanese ink proof, and live-editable Bubble Inspector.
- **2 Technical Changes:**
  1. Built a modular 4-stage FastAPI pipeline (`BubbleDetector` -> `MangaOcrEngine` -> `BubbleInpainter` -> `ContextTranslator`) with authentic right-to-left, top-to-bottom manga reading-order sorting and SHA-256 caching.
  2. Engineered a strict TypeScript (`strict`, `noImplicitAny`, `noUncheckedIndexedAccess`) MV3 extension & Demo Reader grounded in MengTo design skills (`light-mode-paper-technical`, `framed-grid-layout`, `segmented-field-menu`, `project-scan-ui`, `reveal-ink-on-hover`, `no-ai-design-slop`).
- **1 Measurable Metric to Monitor:** End-to-end page translation latency (`timings.total_ms` — targeting `< 150 ms` on SHA-256 cache hits and `< 450 ms` on uncached OpenCV CPU inference) alongside zero lint/type warnings.

---

## Architecture

```mermaid
flowchart LR
  A["Chrome Extension (MV3)<br/>Popup + Content Script + Offline Demo Reader"] -->|"POST /api/translate-page<br/>(PNG/JPEG + target_lang + backend)"| B["Local FastAPI Engine<br/>127.0.0.1:8765"]
  B --> C{"SHA-256 Cache<br/>(RAM + Disk)"}
  C -->|"HIT (~2ms)"| A
  C -->|"MISS"| D["1. Bubble Detector<br/>HF comic-detector / OpenCV"]
  D -->|"RTL Top-to-Bottom Sort"| E["2. Manga OCR<br/>kha-white/manga-ocr"]
  E --> F["3. Adaptive Inpainter<br/>OpenCV Telea"]
  F --> G["4. Context Translator<br/>Ollama qwen2.5:7b / NLLB-200 / Offline Cache"]
  G -->|"Cleaned PNG + Bubbles + Timings"| A
```

---

## Quick Start (One Command)

```powershell
.\start-komalens.ps1
```

This starts:
1. **Local FastAPI Engine** at `http://127.0.0.1:8765` (`/api/health`, `/api/translate-page`)
2. **Offline Demo Reader** at `http://127.0.0.1:5173/src/demo/index.html`

### Load the Chrome Extension (Manifest V3)
1. Build once: `cd extension && npm run build`
2. Open `chrome://extensions` in Chrome and enable **Developer mode**.
3. Click **Load unpacked** and select `extension/dist`.
4. Open any manga page (or click **Open Offline Demo Reader** inside the popup) and click **Translate Page**.

### Optional: Enable Full Local ML Weights (100% Free)
```powershell
# Install manga-ocr, Hugging Face bubble detector, and NLLB-200
.\engine\.venv\Scripts\pip install -r .\engine\requirements-ml.txt

# Or run Ollama locally for context-aware multi-panel translation
ollama pull qwen2.5:7b
```

---

## Live Presentation Checklist
- [ ] Run `.\start-komalens.ps1` before stepping on stage.
- [ ] Pre-translate 1–2 sample pages once to warm the **SHA-256 disk cache** (`engine/.cache/`) for instant 0.1s backup switching.
- [ ] Keep **Page 3 (Rooftop Signal)** uncached so judges see the live 4-stage pipeline telemetry (`Detect / OCR / Inpaint / Translate`).
- [ ] Demo **English → Arabic (RTL)** one-click switching, **Before / After Wipe Slider**, **Hover-to-Peek**, and live bubble editing inside the **Bubble Inspector**.
