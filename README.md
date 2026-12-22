<div align="center">

# 駒 KomaLens-AI

**100% Free, Local-First Live Manga & Comic Translator**  
*Chrome Extension (Manifest V3) · Offline Studio Reader · 7-Chapter Editorial Landing Page · Local Python FastAPI Inference Engine*

[![Cost](https://img.shields.io/badge/API%20Cost-%240%20Forever-E23D28?style=flat-square)](#)
[![Chrome MV3](https://img.shields.io/badge/Chrome-Manifest%20V3-0C0C0B?style=flat-square)](#chrome-extension-setup-manifest-v3)
[![Python](https://img.shields.io/badge/Python-3.12%20%2B%20FastAPI-161614?style=flat-square)](#architecture)
[![TypeScript](https://img.shields.io/badge/TypeScript-Strict%20Mode-0C0C0B?style=flat-square)](#verification--testing-gate)
[![Arabic RTL](https://img.shields.io/badge/Typography-English%20%2B%20Arabic%20RTL-3A8B64?style=flat-square)](#key-features)

</div>

---

## Before & After Showcase

All examples below are **real published Japanese manga pages** processed end-to-end by KomaLens-AI's local pipeline (`ogkalu/comic-text-and-bubble-detector` → `kha-white/manga-ocr` → CIE Lab Color-Aware Inpainting → Context Translation → Dead-Centered Comic Re-Lettering).

<table>
  <thead>
    <tr>
      <th align="center" width="50%">Original Raw Japanese (Input)</th>
      <th align="center" width="50%">KomaLens-AI Translated Output</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td align="center" width="50%">
        <img src="docs/assets/before-ojousama.jpg" alt="Original Japanese manga page — Ojou-sama's New Term" />
        <br />
        <sub><strong>Plate 01 · 陰キャお嬢様の新学期</strong> — Colored yellow bubbles, radial thought bursts, joined double-bubbles, clipped corners, and pink narration box.</sub>
      </td>
      <td align="center" width="50%">
        <img src="docs/assets/after-ojousama-en.jpg" alt="KomaLens-AI translated output — Ojou-sama's New Term" />
        <br />
        <sub><strong>21 regions translated</strong> — Exact yellow bubble fill preserved in CIE Lab space, zero duplicate double-bubble OCR, zero edge-kanji artifacts, centered comic lettering.</sub>
      </td>
    </tr>
    <tr>
      <td align="center" width="50%">
        <img src="docs/assets/before-osananajimi.jpg" alt="Original Japanese manga page — High School Debut" />
        <br />
        <sub><strong>Plate 02 · 幼なじみの高校デビュー</strong> — Tight wavy cloud speech bubbles, large handwritten kanji (<code>合格</code>), and existing English art (<code>HAPPY</code>).</sub>
      </td>
      <td align="center" width="50%">
        <img src="docs/assets/after-osananajimi-en.jpg" alt="KomaLens-AI translated output — High School Debut" />
        <br />
        <sub><strong>Topological outline guard + English skip</strong> — Crisp wavy cloud borders preserved, <code>合格</code> scaled proportionally to <code>PASS!</code>, and original <code>HAPPY</code> left untouched.</sub>
      </td>
    </tr>
  </tbody>
</table>

---

## System Enhancement Brief

KomaLens-AI pairs a **Manifest V3 Chrome Extension**, a **7-chapter editorial landing page**, and an **Offline Studio Reader** with a modular 4-stage **Local Python FastAPI Inference Engine** (`Dual-Box Detect → Manga-OCR → CIE Lab Inpaint → Context Translate`) backed by a two-tier **SHA-256 memory + disk cache**.

- **3-Line Impact:**
  1. Eliminates paid API subscriptions, word-credit caps, and campus Wi-Fi demo risk by executing bubble detection, Japanese OCR, color-aware inpainting, and caching locally on `127.0.0.1`.
  2. Delivers publication-grade comic lettering for English/French/Spanish and native **Arabic RTL (`Cairo` / `Tajawal`)** with orphan-word avoidance, distance-transform dead-centering, and full-resolution `1:1` PNG Save/Copy export.
  3. Solves real-world scanlation failure modes—colored yellow/pink bubbles, radial burst thought bubbles, joined double-bubbles, `<canvas>` DRM sites (`Alt+S` Screen-Crop Snip), and `.cbz` / `.zip` / `.pdf` chapter archives.
- **2 Technical Changes:**
  1. Engineered a dual-box FastAPI pipeline ([`BubbleDetector`](engine/app/pipeline/detector.py) → [`MangaOcrEngine`](engine/app/pipeline/ocr.py) → [`BubbleInpainter`](engine/app/pipeline/inpainter.py) → [`ContextTranslator`](engine/app/pipeline/translator.py)) with authentic right-to-left top-to-bottom reading order, CIE Lab ring background sampling, continuous-border topological guards, Character Name Glossary token protection, and CBZ/ZIP/PDF extraction.
  2. Built a strict TypeScript MV3 extension (self-contained IIFE `content.js`, `contextMenus`, `commands`, `captureVisibleTab` snip overlay, `IntersectionObserver` webtoon auto-scroll) and unified Tokyo Print-House Obsidian & Washi UI (`GSAP` + `Lenis` landing page, Studio Reader, and Popup).
- **1 Measurable Metric to Monitor:** End-to-end page translation latency (`timings.total_ms` — targeting `< 15 ms` on SHA-256 cache hits and zero `CLS` on hover-peek/scroll) with `0` TypeScript/ESLint warnings and 100% unit test pass rate.

---

## Architecture

```mermaid
flowchart LR
  subgraph Client["Chrome Extension (MV3) + Studio Reader"]
    UI["7-Chapter Landing Page &<br/>Obsidian Studio Reader"]
    EXT["MV3 Popup · Content Script (IIFE)<br/>Alt+T · Alt+S Snip · Hold Space · Auto-Scroll"]
  end

  Client -->|"POST /api/translate-page<br/>(PNG/JPEG + lang + glossary)"| API["Local FastAPI Engine<br/>http://127.0.0.1:8787"]
  Client -->|"POST /api/extract-archive<br/>(.cbz / .zip / .pdf)"| ARCH["Archive Extractor<br/>zipfile + pypdfium2"]

  API --> CACHE{"Two-Tier SHA-256 Cache<br/>(RAM + Disk + Glossary Hash)"}
  CACHE -->|"HIT (< 15ms)"| Client
  CACHE -->|"MISS"| S1["1. Dual-Box RT-DETR v2<br/>ogkalu/comic-text-and-bubble-detector<br/>+ distanceTransform Centering"]
  S1 -->|"RTL Top-to-Bottom Sort"| S2["2. Japanese Manga OCR<br/>kha-white/manga-ocr<br/>+ ASCII Skip & Quote Cleaner"]
  S2 --> S3["3. CIE Lab Color-Aware Inpainter<br/>Ring Sampling + Hole Fill<br/>+ Continuous-Border Guard"]
  S3 --> S4["4. Context Translator<br/>Ollama qwen2.5:7b → NLLB-200<br/>→ Zero-Key Neural → Offline Cache"]
  S4 -->|"Cleaned PNG + Centered Bubbles + Telemetry"| Client
```

---

## Key Features

### Real Open-Source Computer Vision & AI Pipeline (`$0`)
- **Dual-Box Detection (`ogkalu/comic-text-and-bubble-detector`):** Separates `bubble`, `text_bubble`, and `text_free` classes (inspired by `ogkalu2/comic-translate`). Keeps joined double-bubbles separate for OCR while dead-centering translated lettering via `cv2.distanceTransform`.
- **Japanese Manga OCR (`kha-white/manga-ocr`):** Handles vertical text, dense kanji, furigana, and stylized comic lettering, automatically skipping already-English art (e.g., `HAPPY`) and stripping stray border quotes (`「先生`).
- **CIE Lab Color-Aware Inpainting:** Samples true bubble colors from the clean outer perimeter ring so yellow, pink, cream, and dark bubbles keep their exact hue, while radial burst thought bubbles switch to Telea inpainting and a continuous-border guard protects wavy cloud outlines.
- **Flexible Free Translation Backends:** Supports local **Ollama (`qwen2.5:7b`)**, local **NLLB-200 (`facebook/nllb-200-distilled-600M`)**, zero-key batched neural fallback (Google GTX → MyMemory with dictionary-gloss sanitizer & manga interjection lexicon), and offline cache.

### Power-User Reader & Browser Extension Toolkit
- **Keyboard Flow:** `Alt+T` translates the active page; **Hold `Space`** anywhere reveals the raw original Japanese instantaneously; `Alt+S` launches the Screen-Crop Snip tool.
- **Screen-Crop Panel Snip (`Alt+S`):** Works on `<canvas>`-rendered and anti-scraping manga sites using `chrome.tabs.captureVisibleTab` + `devicePixelRatio` cropping.
- **Right-Click Single Image:** Right-click any image on Twitter/X, Pixiv, or MangaDex → *"Translate image with KomaLens-AI"*.
- **CBZ, ZIP & PDF Chapter Import:** Drop entire chapter archives into the Studio Reader for natural-order extraction (`page_2` before `page_10`) + **Translate All** batching.
- **Auto-Translate on Scroll (Webtoon Mode):** `IntersectionObserver` translates upcoming manga pages seamlessly just before they enter your viewport.
- **Character Name & Gender Glossary:** Lock character names and pronouns (`晴山空 = Sora Harayama (he/him)`) across an entire chapter.
- **Comic & Arabic RTL Lettering Controls:** Live font switcher (**Comic Neue**, **Wild Display / Bangers**, **Editorial Sans**, **Arabic Cairo**, **Arabic Tajawal**), global text size slider (`75%–135%`), Hover-to-Peek Japanese ink proof (`CLS = 0`), Before/After Wipe Slider, Live Bubble Inspector editor, and **1:1 Native Resolution Save PNG / Copy Image**.

---

## Quick Start

### 1. One-Command Windows Launch
```powershell
.\start-komalens.ps1
```
This starts:
- **Local FastAPI Engine:** `http://127.0.0.1:8787` (`/api/health`)
- **Editorial Landing Page:** `http://127.0.0.1:5173/`
- **Offline Studio Reader:** `http://127.0.0.1:5173/src/demo/index.html`

### 2. Manual Setup (Python 3.12+ & Node 22+)
```powershell
# Backend engine
cd engine
py -3.12 -m venv .venv
.\.venv\Scripts\pip install -r requirements.txt
# Optional: full local ML weights (manga-ocr, RT-DETR v2, torch CPU, pypdfium2)
.\.venv\Scripts\pip install --index-url https://download.pytorch.org/whl/cpu torch torchvision
.\.venv\Scripts\pip install manga-ocr transformers timm pypdfium2
.\.venv\Scripts\python -m uvicorn app.main:app --host 127.0.0.1 --port 8787

# Frontend & Chrome MV3 Extension (new terminal)
cd extension
npm install
npm run build
npm run dev
```

### 3. Chrome Extension Setup (Manifest V3)
1. Ensure `extension/dist` is built (`cd extension && npm run build`).
2. Open Chrome and navigate to `chrome://extensions`.
3. Enable **Developer mode** (top-right toggle).
4. Click **Load unpacked** and select `KomaLens-AI/extension/dist`.
5. Pin **KomaLens-AI** in your toolbar, open any raw manga site, and press **`Alt+T`** (or **`Alt+S`** on `<canvas>` sites, or right-click any image).

### 4. Optional: Local Ollama LLM (100% Offline Context Translation)
```powershell
ollama pull qwen2.5:7b
```
KomaLens automatically detects local Ollama at `http://127.0.0.1:11434` and translates full pages as numbered dialogue scripts with your Character Glossary rules.

---

## Keyboard Shortcuts & API Reference

| Shortcut | Context | Action |
|---|---|---|
| `Alt + T` | Chrome Extension & Studio Reader | Translate active page(s) |
| `Hold Space` | Chrome Extension & Studio Reader | Temporarily hide overlays to peek raw Japanese |
| `Alt + S` | Chrome Extension (any website) | Drag vermilion reticle to snip & translate any panel (`<canvas>`-safe) |
| `Esc` | Snip Mode | Cancel active snip selection |
| `←` / `→` | Wipe Slider focused | Nudge Before/After comparison divider |

| Endpoint | Method | Purpose |
|---|---|---|
| `/api/health` | `GET` | Loaded models, active translator, device (`cpu`/`cuda`/`mps`), SHA-256 cache count |
| `/api/translate-page` | `POST` | Multipart image + `target_lang` (`en`/`ar`/`fr`/`es`) + `backend` + optional `glossary` |
| `/api/extract-archive` | `POST` | Unpacks `.cbz`, `.zip`, or `.pdf` manga chapters in natural page order |
| `/api/cache` | `DELETE` | Clears in-memory and disk SHA-256 cache |

---

## Project Structure

```text
KomaLens-AI/
├── engine/                       # Local Python FastAPI Inference Server
│   ├── app/
│   │   ├── main.py               # FastAPI endpoints (/health, /translate-page, /extract-archive)
│   │   ├── archive.py            # Natural-sorted CBZ / ZIP / PDF chapter extractor
│   │   ├── cache.py              # Two-tier SHA-256 memory + disk cache (glossary-aware)
│   │   ├── schemas.py            # Strict Pydantic v2 contracts
│   │   └── pipeline/
│   │       ├── detector.py       # Dual-box RT-DETR v2 + distanceTransform centering
│   │       ├── ocr.py            # manga-ocr + unmatched quote cleaner
│   │       ├── inpainter.py      # CIE Lab color-aware ring sampling + border guard
│   │       ├── translator.py     # Ollama / NLLB / zero-key neural + Glossary + stammer fixes
│   │       └── orchestrator.py   # 4-stage pipeline + RTL reading-order sort + ASCII skip
│   └── tests/test_pipeline.py    # 12 pytest unit & FastAPI integration tests
├── extension/                    # Chrome MV3 Extension + Landing Page + Studio Reader
│   ├── manifest.json             # MV3 manifest (contextMenus, commands, IIFE content.js)
│   ├── index.html                # 7-chapter MengTo editorial landing page
│   ├── src/
│   │   ├── landing/              # GSAP + Lenis 7-chapter landing showcase + live RTL lab
│   │   ├── demo/                 # Unified Obsidian Studio Reader (multi-page, CBZ, Save/Copy)
│   │   ├── popup/                # Unified Obsidian Chrome Extension Popup
│   │   ├── background/           # MV3 service worker (CORS proxy, contextMenu, captureVisibleTab)
│   │   ├── content/              # Self-contained IIFE content script (Hold Space, Snip, Auto-Scroll)
│   │   ├── components/           # MangaStage, BubbleInspector, SegmentedControl, WordReveal, DiagonalGuides
│   │   ├── lib/                  # textLayout (RTL/orphan-free), exportCanvas, scanClock, apiClient
│   │   └── tokens/               # Typed v2 Tokyo Print-House design tokens
│   └── tests/textLayout.test.ts  # 8 Vitest unit tests
├── docs/assets/                  # Before & After showcase plates
├── start-komalens.ps1            # One-command Windows launcher
└── Makefile                      # Cross-platform setup / lint / test / build targets
```

---

## Verification & Testing Gate

```powershell
# Backend tests (12/12 passing)
cd engine && .\.venv\Scripts\pytest tests -v

# Frontend strict TypeScript, zero-warning ESLint, Vitest (8/8 passing), dual MV3 production build
cd extension && npm run typecheck && npm run lint && npm run test && npm run build
```

---

## Live Presentation Checklist
- [ ] Run `.\start-komalens.ps1` before stepping on stage.
- [ ] Open `http://127.0.0.1:5173/` to walk judges through the interactive **Hero Optical Wipe** and **Live Arabic RTL Lettering Lab**.
- [ ] Click **Translate This Plate Live** on **Plate 01 (Ojou-sama's New Term)** to jump straight into the Studio Reader.
- [ ] Demo **English → العربية (RTL)** one-click switch, **Hold `Space`** raw peek, **Before / After Wipe**, live text edit in **Bubble Inspector**, and **Copy / Save PNG**.
- [ ] Open any raw manga site in Chrome and demo **`Alt+T`**, **Right-Click → Translate image**, or **`Alt+S` Screen-Crop Snip**.
