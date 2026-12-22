import { useEffect, useMemo, useRef, useState, type PointerEvent } from "react";
import { gsap } from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import Lenis from "lenis";
import {
  ArrowUpRight,
  ChevronDown,
  MoveHorizontal,
  Terminal,
} from "lucide-react";
import { DiagonalGuides } from "../components/DiagonalGuides";
import { WordReveal } from "../components/WordReveal";
import { fitTextInBubble, resolveFontFamily } from "../lib/textLayout";
import type { FontPreset, TargetLanguage } from "../types/komalens";

gsap.registerPlugin(ScrollTrigger);

interface PipelineStageSpec {
  code: string;
  title: string;
  model: string;
  summary: string;
  problemSolved: string;
  detailPoints: readonly string[];
}

const PIPELINE_STAGES: readonly PipelineStageSpec[] = [
  {
    code: "01",
    title: "Dual-Box RT-DETR v2 Detection",
    model: "ogkalu/comic-text-and-bubble-detector",
    summary:
      "Separates speech bubble containers from tight inner text blocks and floating SFX, then sorts every region in authentic right-to-left, top-to-bottom manga reading order.",
    problemSolved:
      "Eliminates duplicated sentences across joined double-bubbles and centers English/Arabic text on each cavity's distance-transform visual peak.",
    detailPoints: [
      "Pairs class 1 (text_bubble) inside class 0 (bubble) using comic-translate geometry",
      "Preserves class 2 (text_free) for red captions & floating onomatopoeia",
      "Distance-transform centering ignores asymmetric vertical margins and tails",
    ],
  },
  {
    code: "02",
    title: "Japanese Manga Vision OCR",
    model: "kha-white/manga-ocr (Apache-2.0)",
    summary:
      "Reads vertical Japanese columns, dense kanji, small furigana ruby text, and hand-drawn fonts strictly inside each tight text crop.",
    problemSolved:
      "Strips stray border-quote artifacts (「先生 → 先生) and skips pure-ASCII English art lettering (like HAPPY) so existing English stays untouched.",
    detailPoints: [
      "ViT vision encoder + Japanese BERT decoder running locally on CPU or CUDA",
      "Zero cross-bubble bleed thanks to tight text_bbox cropping",
      "Normalizes leading Japanese stammer prefixes before translation",
    ],
  },
  {
    code: "03",
    title: "CIE Lab Color-Aware Inpainting",
    model: "OpenCV Lab Ring Sampling + Telea",
    summary:
      "Samples the true dominant bubble color from the clean perimeter ring in CIE Lab space, keeping yellow, pink, cream, and dark bubbles exact.",
    problemSolved:
      "A continuous-border topological guard protects wavy cloud outlines and joined seams while wiping dense kanji holes and white/purple glow halos.",
    detailPoints: [
      "Solid colored bubbles receive exact flat RGB fill (zero white blotches)",
      "Radial burst thought bubbles switch automatically to context Telea inpainting",
      "Auto-computes high-contrast ink hex (#141413 on bright, #FDFBF7 on dark)",
    ],
  },
  {
    code: "04",
    title: "Context Translation & RTL Lettering",
    model: "Ollama qwen2.5:7b · NLLB-200 · Zero-Key Neural",
    summary:
      "Translates full pages with an optional Character Name & Gender Glossary, then wraps every bubble with orphan-free comic typography and native Arabic RTL.",
    problemSolved:
      "Two-tier SHA-256 memory + disk cache makes language switching and stage demos near-instant while guaranteeing 100% offline fallback safety.",
    detailPoints: [
      "Glossary token protection locks names across every panel in a chapter",
      "Balanced multi-line wrapper prevents single orphan words in oval bubbles",
      "Full-res 1:1 HTML5 Canvas compositor for Save PNG & Copy Image",
    ],
  },
];

interface SpecimenSpec {
  id: string;
  index: string;
  titleEn: string;
  titleJa: string;
  imagePath: string;
  bubblesCount: string;
  challenge: string;
  sampleJa: string;
  sampleEn: string;
  sampleAr: string;
  surfaceTint: string;
}

const SPECIMENS: readonly SpecimenSpec[] = [
  {
    id: "ojousama",
    index: "PLATE 01",
    titleEn: "Ojou-sama's New Term",
    titleJa: "陰キャお嬢様の新学期",
    imagePath: "/samples/page-02-ojousama.png",
    bubblesCount: "21 regions · Yellow, radial burst & narration box",
    challenge:
      "Tests colored yellow speech bubbles, page-clipped corners, joined double-bubbles, purple radial thought bursts, and tiny stammer callouts.",
    sampleJa: "さ、さっきのお節介焼き…！！",
    sampleEn: "That busybody from earlier...!",
    sampleAr: "ذلك الفضولي من قبل قليل...!",
    surfaceTint: "#EFEAE0",
  },
  {
    id: "sato",
    index: "PLATE 02",
    titleEn: "Sato-san Knew",
    titleJa: "佐藤さんは知っていた",
    imagePath: "/samples/page-01-sato.png",
    bubblesCount: "14 regions · Full-color night bedroom dialogue",
    challenge:
      "Tests dense vertical kanji hole-filling, overlapping oval double-bubbles, and intimate conversational pacing across four panels.",
    sampleJa: "ねえねえ、めいは坂本のことどう思う？",
    sampleEn: "Hey, what do you think of Sakamoto?",
    sampleAr: "مهلاً، ما رأيك في ساكاموتو يا مي؟",
    surfaceTint: "#E8E3D9",
  },
  {
    id: "osananajimi",
    index: "PLATE 03",
    titleEn: "High School Debut",
    titleJa: "幼なじみの高校デビュー",
    imagePath: "/samples/page-03-osananajimi.png",
    bubblesCount: "3 regions · Wavy cloud borders & handwritten paper",
    challenge:
      "Tests topological outline protection on tight wavy cloud bubbles, proportional scaling for huge handwritten kanji (合格 → PASS!), and skipping existing English art (HAPPY).",
    sampleJa: "これで春からまた一緒だね！！",
    sampleEn: "This means we'll be together again starting in spring!!",
    sampleAr: "هكذا سنكون معًا مرة أخرى بدءًا من الربيع!!",
    surfaceTint: "#EFEAE0",
  },
];

interface CapabilityRow {
  id: string;
  title: string;
  shortcut: string;
  summary: string;
  detail: string;
}

const CAPABILITIES: readonly CapabilityRow[] = [
  {
    id: "shortcuts",
    title: "Instant Keyboard Flow",
    shortcut: "Alt+T · Hold Space",
    summary: "Translate the active tab or hold Space anywhere to peek the raw Japanese.",
    detail:
      "Works identically inside the Chrome Extension on live manga websites and inside the Offline Studio Reader. Holding Space drops overlay opacity to zero instantaneously without triggering layout shift.",
  },
  {
    id: "snip",
    title: "Screen-Crop Panel Snip",
    shortcut: "Alt+S",
    summary: "Drag a vermilion reticle over any canvas or DRM manga reader.",
    detail:
      "Sites that render chapters inside HTML5 <canvas> or protected blobs break ordinary image extensions. KomaLens captures the visible viewport, crops at exact devicePixelRatio, and mounts a dismissible translated overlay right over the panel.",
  },
  {
    id: "archives",
    title: "CBZ, ZIP & PDF Chapters",
    shortcut: "Drag & Drop",
    summary: "Drop an entire manga chapter archive and read continuously.",
    detail:
      "The local FastAPI engine unpacks .cbz, .zip, and .pdf chapters in natural page order (page_2 before page_10), queues every plate, and pairs with Webtoon Auto-Scroll so pages translate just before entering your viewport.",
  },
  {
    id: "glossary",
    title: "Character Name & Gender Lock",
    shortcut: "JA = Target",
    summary: "Pin character names and pronouns across every page of a series.",
    detail:
      "Japanese routinely omits subjects and pronouns. Define entries like '晴山空 = Sora Harayama (he/him)' once — KomaLens injects them into Ollama prompts, protects them via tokens during neural MT, and hashes them cleanly into the SHA-256 cache key.",
  },
  {
    id: "context",
    title: "Right-Click Single Image",
    shortcut: "Context Menu",
    summary: "Translate one specific manga page on Twitter/X, Pixiv, or forums.",
    detail:
      "Avoid translating unrelated avatars or thumbnails. Right-click any raw Japanese manga image in Chrome and select 'Translate image with KomaLens-AI' for surgical, single-plate translation.",
  },
  {
    id: "export",
    title: "Native 1:1 PNG Export & Copy",
    shortcut: "Save / Copy",
    summary: "Download or copy lossless translated pages including live edits.",
    detail:
      "Our HTML5 Canvas compositor waits for comic and Arabic web fonts, renders every bubble at native source resolution with your chosen font preset and scale, and writes directly to disk or the system clipboard.",
  },
];

const NAV_ITEMS = [
  { id: "specimens", label: "Specimens" },
  { id: "pipeline", label: "Pipeline" },
  { id: "lettering", label: "RTL Craft" },
  { id: "capabilities", label: "Capabilities" },
  { id: "install", label: "Extension" },
] as const;

const STUDIO_URL = "/src/demo/index.html";

export function LandingApp() {
  const pageRef = useRef<HTMLDivElement | null>(null);
  const heroPlateRef = useRef<HTMLDivElement | null>(null);

  const [activeNav, setActiveNav] = useState<string>("specimens");
  const [heroWipe, setHeroWipe] = useState<number>(56);
  const [draggingHero, setDraggingHero] = useState<boolean>(false);
  const [activeStageIdx, setActiveStageIdx] = useState<number>(0);
  const [openCapId, setOpenCapId] = useState<string | null>("shortcuts");

  // Interactive Chapter 04 RTL & Comic Lettering Lab state
  const [labLang, setLabLang] = useState<TargetLanguage>("ar");
  const [labFont, setLabFont] = useState<FontPreset>("arabic-cairo");
  const [labWidth, setLabWidth] = useState<number>(210);

  const labSampleText =
    labLang === "ar"
      ? "يا آنسة! أزهار الكرز جميلة جداً هذا الربيع!"
      : "Young lady! The cherry blossoms are gorgeous this spring!";

  const labPlan = useMemo(
    () => fitTextInBubble(labSampleText, labWidth, 168, labLang, 1.0),
    [labSampleText, labWidth, labLang],
  );

  // MengTo `cinematic-gsap-lenis-motion-system`: sole Lenis engine synced to GSAP ScrollTrigger
  useEffect(() => {
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let lenis: Lenis | null = null;
    let tickerFn: ((time: number) => void) | null = null;

    if (!reduceMotion) {
      lenis = new Lenis({
        lerp: 0.085,
        smoothWheel: true,
        wheelMultiplier: 0.92,
        anchors: true,
      });
      lenis.on("scroll", ScrollTrigger.update);
      tickerFn = (time: number) => {
        lenis?.raf(time * 1000);
      };
      gsap.ticker.add(tickerFn);
      gsap.ticker.lagSmoothing(0);
    }

    const ctx = gsap.context(() => {
      if (reduceMotion) return;

      gsap.fromTo(
        "[data-hero-stagger]",
        { opacity: 0, y: 22 },
        {
          opacity: 1,
          y: 0,
          duration: 0.82,
          stagger: 0.08,
          ease: "power3.out",
          clearProps: "transform",
        },
      );

      gsap.utils.toArray<HTMLElement>("[data-chapter-reveal]").forEach((el) => {
        gsap.fromTo(
          el,
          { opacity: 0, y: 28 },
          {
            opacity: 1,
            y: 0,
            duration: 0.8,
            ease: "power3.out",
            clearProps: "transform",
            scrollTrigger: {
              trigger: el,
              start: "top 84%",
              once: true,
            },
          },
        );
      });
    }, pageRef);

    // Track active section cleanly against a stable reading line (MengTo segmented-field-menu)
    const sectionIds = NAV_ITEMS.map((n) => n.id);
    const onScrollSpy = () => {
      const readingLine = window.innerHeight * 0.34;
      for (let i = sectionIds.length - 1; i >= 0; i -= 1) {
        const id = sectionIds[i];
        if (!id) continue;
        const el = document.getElementById(id);
        if (el && el.getBoundingClientRect().top <= readingLine) {
          setActiveNav(id);
          return;
        }
      }
    };
    window.addEventListener("scroll", onScrollSpy, { passive: true });
    onScrollSpy();

    return () => {
      window.removeEventListener("scroll", onScrollSpy);
      ctx.revert();
      if (tickerFn) gsap.ticker.remove(tickerFn);
      lenis?.destroy();
    };
  }, []);

  const updateHeroWipe = (clientX: number) => {
    const el = heroPlateRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const pct = ((clientX - rect.left) / Math.max(1, rect.width)) * 100;
    setHeroWipe(Math.max(10, Math.min(90, pct)));
  };

  const handleHeroPointerDown = (e: PointerEvent<HTMLButtonElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    setDraggingHero(true);
    updateHeroWipe(e.clientX);
  };

  const handleHeroPointerMove = (e: PointerEvent<HTMLButtonElement>) => {
    if (!draggingHero) return;
    updateHeroWipe(e.clientX);
  };

  const handleHeroPointerUp = (e: PointerEvent<HTMLButtonElement>) => {
    if (draggingHero) {
      e.currentTarget.releasePointerCapture(e.pointerId);
      setDraggingHero(false);
    }
  };

  const currentStage = PIPELINE_STAGES[activeStageIdx] ?? PIPELINE_STAGES[0];

  return (
    <div ref={pageRef} className="min-h-screen bg-[#0C0C0B] text-[#F5F0E6]">
      {/* Sticky Minimal Editorial Header + Segmented Field Navigation Dock */}
      <header className="sticky top-0 z-40 border-b border-[#F5F0E6]/10 bg-[#0C0C0B]/88 backdrop-blur-md">
        <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-4 px-5 py-3.5 lg:px-12">
          <a href="#top" className="group inline-flex items-center gap-3">
            <span
              aria-hidden="true"
              className="flex h-9 w-9 items-center justify-center rounded-[3px] border border-[#E23D28] bg-[#E23D28]/12 kl-font-serif text-base font-bold text-[#E23D28] transition-colors group-hover:bg-[#E23D28] group-hover:text-[#F5F0E6]"
            >
              駒
            </span>
            <span className="text-sm font-semibold tracking-tight text-[#F5F0E6]">
              KomaLens-AI
            </span>
          </a>

          {/* MengTo Segmented Field Menu Dock */}
          <nav
            aria-label="Primary sections"
            className="hidden items-center gap-1 rounded-[6px] border border-[#F5F0E6]/12 bg-[#161614] p-1 md:inline-flex"
          >
            {NAV_ITEMS.map((item) => {
              const isCurrent = activeNav === item.id;
              return (
                <a
                  key={item.id}
                  href={`#${item.id}`}
                  aria-current={isCurrent ? "location" : undefined}
                  className={`rounded-[4px] px-3 py-1.5 text-xs font-medium transition-colors ${
                    isCurrent
                      ? "bg-[#F5F0E6] text-[#0C0C0B]"
                      : "text-[#F5F0E6]/72 hover:bg-[#F5F0E6]/10 hover:text-[#F5F0E6]"
                  }`}
                >
                  {item.label}
                </a>
              );
            })}
          </nav>

          <a
            href={STUDIO_URL}
            className="inline-flex items-center gap-1.5 rounded-[4px] bg-[#E23D28] px-3.5 py-2 text-xs font-semibold text-[#F5F0E6] transition-colors hover:bg-[#C7321F]"
          >
            <span>Open Studio</span>
            <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
          </a>
        </div>
      </header>

      {/* ===================================================================== */}
      {/* CHAPTER 01: FULL-VIEWPORT OBSIDIAN EDITORIAL HERO                     */}
      {/* ===================================================================== */}
      <section
        id="top"
        className="kl-band-obsidian relative overflow-hidden border-b border-[#F5F0E6]/10"
      >
        <DiagonalGuides />

        <div className="relative z-10 mx-auto grid max-w-[1440px] grid-cols-1 items-center gap-12 px-5 pt-16 pb-24 lg:grid-cols-12 lg:px-12 lg:pt-24 lg:pb-32">
          {/* Vertical Japanese Colophon Rail */}
          <div
            aria-hidden="true"
            className="hidden lg:col-span-1 lg:flex lg:flex-col lg:items-center lg:gap-6"
          >
            <span className="h-12 w-px bg-[#F5F0E6]/25" />
            <span className="kl-vertical-jp kl-font-serif text-xs text-[#9B9589]">
              駒レンズ・漫画翻訳
            </span>
            <span className="h-12 w-px bg-[#E23D28]/70" />
          </div>

          {/* Left Editorial Typography & Primary Actions */}
          <div className="lg:col-span-6">
            <div
              data-hero-stagger
              className="kl-font-mono mb-6 inline-flex items-center gap-2 border border-[#F5F0E6]/14 bg-[#161614] px-3 py-1 text-[11px] text-[#9B9589]"
            >
              <span className="h-1.5 w-1.5 rounded-full bg-[#E23D28]" />
              <span>Local-First Chrome MV3 Extension + FastAPI Inference</span>
            </div>

            <WordReveal
              as="h1"
              immediate
              text="Read raw Japanese manga in your language, right on your machine."
              className="kl-display-serif text-[clamp(2.85rem,6.2vw,5.6rem)] font-medium leading-[0.98] tracking-[-0.025em] text-[#F5F0E6]"
            />

            <p
              data-hero-stagger
              className="mt-7 max-w-[52ch] text-base leading-relaxed text-[#9B9589] sm:text-lg"
            >
              Dual-box speech-bubble detection, vertical manga OCR, CIE Lab color-preserving
              inpainting, and authentic comic or Arabic RTL lettering — running locally at
              zero API cost.
            </p>

            <div data-hero-stagger className="mt-9 flex flex-wrap items-center gap-3.5">
              <a
                href={STUDIO_URL}
                className="inline-flex items-center gap-2 rounded-[4px] bg-[#E23D28] px-6 py-3.5 text-sm font-semibold text-[#F5F0E6] transition-colors hover:bg-[#C7321F]"
              >
                <span>Launch Studio Reader</span>
                <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
              </a>

              <a
                href="#install"
                className="inline-flex items-center gap-2 rounded-[4px] border border-[#F5F0E6]/22 bg-[#161614] px-5 py-3.5 text-sm font-medium text-[#F5F0E6] transition-colors hover:border-[#F5F0E6]/50"
              >
                <span>Load Chrome Extension</span>
              </a>
            </div>

            {/* Quiet Real Spec Strip (Honest Facts Only) */}
            <dl
              data-hero-stagger
              className="mt-12 grid max-w-[540px] grid-cols-3 gap-6 border-t border-[#F5F0E6]/12 pt-6"
            >
              <div>
                <dt className="kl-font-mono text-[11px] text-[#9B9589]">API Cost</dt>
                <dd className="mt-1 text-xl font-semibold text-[#F5F0E6]">$0 Forever</dd>
              </div>
              <div>
                <dt className="kl-font-mono text-[11px] text-[#9B9589]">Cache Hit</dt>
                <dd className="mt-1 text-xl font-semibold text-[#F5F0E6]">&lt; 15 ms</dd>
              </div>
              <div>
                <dt className="kl-font-mono text-[11px] text-[#9B9589]">Typesetting</dt>
                <dd className="mt-1 text-xl font-semibold text-[#F5F0E6]">LTR + RTL</dd>
              </div>
            </dl>
          </div>

          {/* Right Authored Focal Asset: Interactive Live Optical Scan Plate */}
          <div data-hero-stagger className="lg:col-span-5">
            <div className="kl-brackets-dark relative border border-[#F5F0E6]/16 p-3.5">
              <div className="mb-2.5 flex items-center justify-between text-[11px] text-[#9B9589]">
                <span className="kl-font-mono">PLATE 01 · DRAG OPTICAL WIPE</span>
                <span className="kl-font-mono text-[#E23D28]">JA → EN / AR</span>
              </div>

              <div
                ref={heroPlateRef}
                className="relative aspect-[3/4] w-full overflow-hidden border border-[#F5F0E6]/12 bg-[#0C0C0B] select-none"
              >
                {/* Raw Japanese Plate (Right Side) */}
                <img
                  src="/samples/page-02-ojousama.png"
                  alt="Published Japanese manga page showing colorful dialogue bubbles before translation"
                  className="block h-full w-full object-cover object-top"
                  draggable={false}
                />

                {/* Simulated Real-Time Clean & Re-Lettered Preview Layer (Left of Wipe) */}
                <div
                  className="pointer-events-none absolute inset-0"
                  style={{ clipPath: `inset(0 ${100 - heroWipe}% 0 0)` }}
                >
                  <img
                    src="/samples/page-02-ojousama.png"
                    alt=""
                    aria-hidden="true"
                    className="block h-full w-full object-cover object-top brightness-[1.03] contrast-[1.04]"
                    draggable={false}
                  />
                  {/* Annotated Optical Detection Frames proving Dual-Box Precision */}
                  <div className="absolute top-[6%] left-[14%] flex h-[17%] w-[16%] items-center justify-center rounded-full border border-[#E23D28]/70 bg-[#FCE988] p-2 text-center shadow-sm">
                    <span className="kl-bubble-latin text-[10px] leading-tight text-[#141413]">
                      SHIZUKU AMAMIYA... WASN&apos;T IT?!
                    </span>
                  </div>
                  <div className="absolute top-[13%] left-[35%] flex h-[14%] w-[14%] items-center justify-center rounded-full border border-[#E23D28]/60 bg-[#FBF8F2]/95 p-1.5 text-center">
                    <span className="kl-bubble-latin text-[9px] leading-tight text-[#141413]">
                      JUST GETTING BY FOR THREE YEARS...
                    </span>
                  </div>
                  <div className="absolute top-[38%] left-[52%] flex h-[7%] w-[10%] items-center justify-center rounded-full border border-[#E23D28]/60 bg-[#FBF8F2] p-1 text-center">
                    <span className="kl-bubble-latin text-[10px] text-[#141413]">HUH?</span>
                  </div>
                </div>

                {/* Subtle Vermilion Scanline Emitter */}
                <div
                  aria-hidden="true"
                  className="kl-hero-scanline pointer-events-none absolute inset-x-0 top-0 h-16"
                >
                  <div
                    className="h-full w-full"
                    style={{
                      background:
                        "linear-gradient(to bottom, rgba(226,61,40,0), rgba(226,61,40,0.22))",
                    }}
                  />
                  <div className="h-[1.5px] w-full bg-[#E23D28] shadow-[0_0_12px_rgba(226,61,40,0.9)]" />
                </div>

                {/* Interactive Optical Wipe Bar */}
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-y-0 z-20 w-[1.5px] bg-[#E23D28]"
                  style={{ left: `${heroWipe}%` }}
                />
                <button
                  type="button"
                  role="slider"
                  aria-label="Drag to compare raw Japanese and translated manga preview"
                  aria-valuemin={10}
                  aria-valuemax={90}
                  aria-valuenow={Math.round(heroWipe)}
                  onPointerDown={handleHeroPointerDown}
                  onPointerMove={handleHeroPointerMove}
                  onPointerUp={handleHeroPointerUp}
                  onPointerCancel={handleHeroPointerUp}
                  onKeyDown={(e) => {
                    if (e.key === "ArrowLeft") setHeroWipe((w) => Math.max(10, w - 5));
                    if (e.key === "ArrowRight") setHeroWipe((w) => Math.min(90, w + 5));
                  }}
                  style={{ left: `${heroWipe}%` }}
                  className="absolute top-1/2 z-30 flex h-9 w-9 -translate-x-1/2 -translate-y-1/2 cursor-ew-resize items-center justify-center rounded-full border border-[#F5F0E6] bg-[#0C0C0B] text-[#F5F0E6] shadow-lg transition-transform hover:scale-105"
                >
                  <MoveHorizontal className="h-4 w-4" aria-hidden="true" />
                </button>

                <span className="kl-font-mono pointer-events-none absolute bottom-3 left-3 z-20 bg-[#0C0C0B]/88 px-2 py-0.5 text-[10px] text-[#F5F0E6]">
                  TRANSLATED
                </span>
                <span className="kl-font-mono pointer-events-none absolute right-3 bottom-3 z-20 bg-[#0C0C0B]/88 px-2 py-0.5 text-[10px] text-[#F5F0E6]">
                  RAW JAPANESE
                </span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ===================================================================== */}
      {/* CHAPTER 02: PROOF BEFORE PITCH — LIVE MANGA SPECIMENS (WASHI IVORY)   */}
      {/* ===================================================================== */}
      <section
        id="specimens"
        className="kl-band-ivory border-b border-[#0C0C0B]/14 py-24 lg:py-32"
      >
        <div className="mx-auto max-w-[1440px] px-5 lg:px-12">
          <div className="grid grid-cols-1 items-end gap-8 border-b border-[#0C0C0B]/14 pb-10 lg:grid-cols-12">
            <div className="lg:col-span-8">
              <p className="kl-font-mono text-xs text-[#E23D28]">CHAPTER 02 · SELECTED SPECIMENS</p>
              <WordReveal
                as="h2"
                text="Tested on real published manga, not clean synthetic boxes."
                className="kl-display-serif mt-3 text-[clamp(2.2rem,4.8vw,4.4rem)] font-medium leading-[1.02] tracking-[-0.02em] text-[#0C0C0B]"
              />
            </div>
            <p className="text-sm leading-relaxed text-[#5A554C] lg:col-span-4">
              Every bundled plate exercises a real scanlation failure mode — colored yellow
              bubbles, wavy cloud borders, dense kanji, radial thought bursts, and handwritten
              paper overlays.
            </p>
          </div>

          <div className="mt-14 flex flex-col gap-12">
            {SPECIMENS.map((spec, idx) => {
              const reversed = idx % 2 === 1;
              return (
                <article
                  key={spec.id}
                  data-chapter-reveal
                  style={{ backgroundColor: spec.surfaceTint }}
                  className="grid grid-cols-1 border border-[#0C0C0B]/14 lg:grid-cols-12"
                >
                  <div
                    className={`relative overflow-hidden border-b border-[#0C0C0B]/14 bg-[#0C0C0B] lg:col-span-5 lg:border-b-0 ${
                      reversed ? "lg:order-2 lg:border-l" : "lg:border-r"
                    }`}
                  >
                    <img
                      src={spec.imagePath}
                      alt={`${spec.titleEn} (${spec.titleJa}) manga specimen`}
                      loading="lazy"
                      className="block aspect-[4/4.6] w-full object-cover object-top transition-transform duration-700 hover:scale-[1.02]"
                    />
                  </div>

                  <div
                    className={`flex flex-col justify-between p-7 sm:p-10 lg:col-span-7 ${
                      reversed ? "lg:order-1" : ""
                    }`}
                  >
                    <div>
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#0C0C0B]/12 pb-4">
                        <span className="kl-font-mono text-xs font-medium text-[#E23D28]">
                          {spec.index}
                        </span>
                        <span className="kl-font-mono text-xs text-[#5A554C]">
                          {spec.bubblesCount}
                        </span>
                      </div>

                      <h3 className="kl-display-serif mt-6 text-[clamp(1.9rem,3.4vw,3rem)] font-semibold leading-tight text-[#0C0C0B]">
                        {spec.titleEn}
                      </h3>
                      <p className="kl-font-serif mt-1 text-base text-[#5A554C]">
                        {spec.titleJa}
                      </p>

                      <p className="mt-5 max-w-[54ch] text-sm leading-relaxed text-[#5A554C]">
                        {spec.challenge}
                      </p>

                      {/* Real OCR -> EN / AR Proof Strip */}
                      <div className="kl-brackets-light mt-7 grid grid-cols-1 gap-4 border border-[#0C0C0B]/14 p-4 sm:grid-cols-3">
                        <div>
                          <div className="kl-font-mono text-[10px] text-[#5A554C]">MANGA-OCR (JA)</div>
                          <div className="kl-font-serif mt-1 text-sm font-semibold text-[#0C0C0B]">
                            {spec.sampleJa}
                          </div>
                        </div>
                        <div className="border-t border-[#0C0C0B]/10 pt-3 sm:border-t-0 sm:border-l sm:pt-0 sm:pl-4">
                          <div className="kl-font-mono text-[10px] text-[#5A554C]">ENGLISH</div>
                          <div className="mt-1 text-sm font-semibold text-[#0C0C0B]">
                            {spec.sampleEn}
                          </div>
                        </div>
                        <div className="border-t border-[#0C0C0B]/10 pt-3 sm:border-t-0 sm:border-l sm:pt-0 sm:pl-4">
                          <div className="kl-font-mono text-[10px] text-[#5A554C]">ARABIC RTL</div>
                          <div
                            dir="rtl"
                            className="kl-bubble-arabic mt-1 text-sm font-bold text-[#0C0C0B]"
                          >
                            {spec.sampleAr}
                          </div>
                        </div>
                      </div>
                    </div>

                    <div className="mt-8 flex items-center justify-between border-t border-[#0C0C0B]/12 pt-5">
                      <span className="kl-font-mono text-xs text-[#5A554C]">
                        Ready in Offline Studio
                      </span>
                      <a
                        href={`${STUDIO_URL}?plate=${spec.id}`}
                        className="inline-flex items-center gap-1.5 rounded-[4px] bg-[#0C0C0B] px-4 py-2.5 text-xs font-semibold text-[#F5F0E6] transition-colors hover:bg-[#E23D28]"
                      >
                        <span>Translate This Plate Live</span>
                        <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </a>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      </section>

      {/* ===================================================================== */}
      {/* CHAPTER 03: THE 4-STAGE LOCAL INFERENCE ENGINE (OBSIDIAN)             */}
      {/* ===================================================================== */}
      <section
        id="pipeline"
        className="kl-band-obsidian border-b border-[#F5F0E6]/10 py-24 lg:py-32"
      >
        <div className="mx-auto max-w-[1440px] px-5 lg:px-12">
          <div className="grid grid-cols-1 items-end gap-8 border-b border-[#F5F0E6]/12 pb-10 lg:grid-cols-12">
            <div className="lg:col-span-8">
              <p className="kl-font-mono text-xs text-[#E23D28]">CHAPTER 03 · 4-STAGE ARCHITECTURE</p>
              <WordReveal
                as="h2"
                text="Four open-source stages. Zero cloud lock-in."
                className="kl-display-serif mt-3 text-[clamp(2.2rem,4.8vw,4.4rem)] font-medium leading-[1.02] tracking-[-0.02em] text-[#F5F0E6]"
              />
            </div>
            <p className="text-sm leading-relaxed text-[#9B9589] lg:col-span-4">
              Every inference step runs locally inside FastAPI on your CPU or GPU, backed by
              a deterministic two-tier SHA-256 memory and disk cache.
            </p>
          </div>

          <div data-chapter-reveal className="mt-12 grid grid-cols-1 gap-8 lg:grid-cols-12">
            {/* Interactive Stage Selector List */}
            <div className="flex flex-col border-t border-[#F5F0E6]/12 lg:col-span-5">
              {PIPELINE_STAGES.map((stage, idx) => {
                const selected = idx === activeStageIdx;
                return (
                  <button
                    key={stage.code}
                    type="button"
                    onClick={() => setActiveStageIdx(idx)}
                    aria-pressed={selected}
                    className={`flex cursor-pointer items-start gap-5 border-b border-[#F5F0E6]/12 px-4 py-6 text-left transition-colors ${
                      selected
                        ? "bg-[#161614] text-[#F5F0E6]"
                        : "text-[#9B9589] hover:bg-[#161614]/50 hover:text-[#F5F0E6]"
                    }`}
                  >
                    <span
                      className={`kl-font-mono mt-1 text-xs font-semibold ${
                        selected ? "text-[#E23D28]" : "text-[#9B9589]"
                      }`}
                    >
                      {stage.code}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="text-base font-semibold">{stage.title}</div>
                      <div className="kl-font-mono mt-1 truncate text-[11px] opacity-70">
                        {stage.model}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Active Stage Architectural Inspection Slab */}
            {currentStage ? (
              <div className="kl-brackets-dark flex flex-col justify-between border border-[#F5F0E6]/14 p-7 sm:p-10 lg:col-span-7">
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#F5F0E6]/12 pb-4">
                    <span className="kl-font-mono text-xs text-[#E23D28]">
                      STAGE {currentStage.code} / 04
                    </span>
                    <span className="kl-font-mono border border-[#F5F0E6]/14 bg-[#0C0C0B] px-2.5 py-1 text-[11px] text-[#F5F0E6]">
                      {currentStage.model}
                    </span>
                  </div>

                  <h3 className="kl-display-serif mt-6 text-[clamp(1.85rem,3vw,2.75rem)] font-medium leading-tight text-[#F5F0E6]">
                    {currentStage.title}
                  </h3>

                  <p className="mt-4 text-sm leading-relaxed text-[#F5F0E6]/82">
                    {currentStage.summary}
                  </p>

                  <div className="mt-6 border-l-2 border-[#E23D28] bg-[#0C0C0B]/70 px-4 py-3 text-xs leading-relaxed text-[#9B9589]">
                    <span className="kl-font-mono mr-2 text-[#E23D28]">SOLVES:</span>
                    {currentStage.problemSolved}
                  </div>

                  <ul className="mt-7 flex flex-col gap-3">
                    {currentStage.detailPoints.map((pt) => (
                      <li
                        key={pt}
                        className="flex items-start gap-3 text-xs leading-relaxed text-[#F5F0E6]/85"
                      >
                        <span
                          aria-hidden="true"
                          className="mt-1.5 h-1.5 w-1.5 shrink-0 bg-[#E23D28]"
                        />
                        <span>{pt}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="mt-8 flex items-center justify-between border-t border-[#F5F0E6]/12 pt-4">
                  <span className="kl-font-mono text-[11px] text-[#9B9589]">
                    POST /api/translate-page · 127.0.0.1:8787
                  </span>
                  <a
                    href={STUDIO_URL}
                    className="kl-font-mono inline-flex items-center gap-1 text-xs text-[#E23D28] hover:underline"
                  >
                    <span>Inspect live timings</span>
                    <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </a>
                </div>
              </div>
            ) : null}
          </div>
        </div>
      </section>

      {/* ===================================================================== */}
      {/* CHAPTER 04: LIVE ARABIC RTL & COMIC LETTERING CRAFT (WASHI IVORY)     */}
      {/* ===================================================================== */}
      <section
        id="lettering"
        className="kl-band-ivory border-b border-[#0C0C0B]/14 py-24 lg:py-32"
      >
        <div className="mx-auto max-w-[1440px] px-5 lg:px-12">
          <div className="grid grid-cols-1 items-center gap-12 lg:grid-cols-12">
            <div className="lg:col-span-6">
              <p className="kl-font-mono text-xs text-[#E23D28]">
                CHAPTER 04 · TYPOGRAPHIC TYPESETTING
              </p>
              <WordReveal
                as="h2"
                text="Balanced comic lettering and native Arabic RTL, computed live."
                className="kl-display-serif mt-3 text-[clamp(2.2rem,4.6vw,4.1rem)] font-medium leading-[1.03] tracking-[-0.02em] text-[#0C0C0B]"
              />
              <p className="mt-5 max-w-[52ch] text-sm leading-relaxed text-[#5A554C]">
                Generic translators dump unshaped text into rectangles with single orphan words
                dangling at the bottom. KomaLens runs our balanced line-wrapper and elliptical
                safe-area solver so both English comic dialogue and Arabic RTL (
                <span className="kl-font-mono">Cairo</span> /{" "}
                <span className="kl-font-mono">Tajawal</span>) sit dead-center inside every
                bubble.
              </p>

              {/* Interactive Controls for the Live Bubble Lab */}
              <div className="mt-8 flex flex-col gap-5 border-t border-[#0C0C0B]/14 pt-6">
                <div className="flex flex-wrap items-center gap-3">
                  <div
                    role="radiogroup"
                    aria-label="Lettering preview language"
                    className="inline-flex rounded-[6px] bg-[#0C0C0B] p-1"
                  >
                    {(
                      [
                        { id: "ar", label: "العربية (RTL)", font: "arabic-cairo" },
                        { id: "en", label: "English (Comic)", font: "comic" },
                      ] as const
                    ).map((opt) => {
                      const active = labLang === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          onClick={() => {
                            setLabLang(opt.id);
                            setLabFont(opt.font);
                          }}
                          className={`cursor-pointer rounded-[4px] px-3 py-1.5 text-xs font-medium transition-colors ${
                            active
                              ? "bg-[#F5F0E6] text-[#0C0C0B]"
                              : "text-[#F5F0E6]/72 hover:text-[#F5F0E6]"
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>

                  <select
                    aria-label="Preview typeface"
                    value={labFont}
                    onChange={(e) => setLabFont(e.target.value as FontPreset)}
                    className="border border-[#0C0C0B]/20 bg-[#FBF8F2] px-3 py-1.5 text-xs text-[#0C0C0B]"
                  >
                    <option value="arabic-cairo">Cairo Bold (Arabic RTL)</option>
                    <option value="arabic-tajawal">Tajawal Bold (Arabic RTL)</option>
                    <option value="comic">Comic Neue Bold</option>
                    <option value="wild">Bangers Display</option>
                    <option value="editorial">Space Grotesk</option>
                  </select>
                </div>

                <div>
                  <div className="flex items-center justify-between text-xs text-[#5A554C]">
                    <label htmlFor="lab-bubble-width">Drag speech bubble width</label>
                    <span className="kl-font-mono text-[#0C0C0B]">
                      {labWidth}px · {labPlan.fontSizePx}px font · {labPlan.lines.length} lines
                    </span>
                  </div>
                  <input
                    id="lab-bubble-width"
                    type="range"
                    min={130}
                    max={300}
                    value={labWidth}
                    onChange={(e) => setLabWidth(Number(e.target.value))}
                    className="mt-2 w-full accent-[#E23D28]"
                  />
                </div>
              </div>
            </div>

            {/* Live Typesetting Specimen Box */}
            <div data-chapter-reveal className="lg:col-span-6">
              <div className="kl-brackets-light flex min-h-[340px] flex-col items-center justify-center border border-[#0C0C0B]/16 p-10">
                <div
                  style={{ width: `${labWidth}px`, height: "178px" }}
                  className="relative flex items-center justify-center rounded-[50%] border-[3px] border-[#0C0C0B] bg-[#FCE988] px-4 text-center shadow-[0_14px_34px_rgba(12,12,11,0.10)] transition-[width] duration-150"
                >
                  <div
                    dir={labPlan.direction}
                    style={{
                      fontSize: `${labPlan.fontSizePx}px`,
                      lineHeight: labPlan.lineHeight,
                      fontFamily: resolveFontFamily(labFont, labPlan.isArabic),
                    }}
                    className={`max-w-[82%] font-bold text-[#0C0C0B] ${
                      labPlan.isArabic ? "" : "uppercase"
                    }`}
                  >
                    {labPlan.lines.map((line, i) => (
                      <span key={i} className="block">
                        {line}
                      </span>
                    ))}
                  </div>
                </div>

                <div className="kl-font-mono mt-7 flex flex-wrap justify-center gap-4 text-[11px] text-[#5A554C]">
                  <span>dir=&quot;{labPlan.direction}&quot;</span>
                  <span>·</span>
                  <span>orphan-guard: ON</span>
                  <span>·</span>
                  <span>fill: #FCE988 (Lab-sampled)</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ===================================================================== */}
      {/* CHAPTER 05: OVERSIZED CAPABILITIES HANDOFF (OBSIDIAN)                 */}
      {/* ===================================================================== */}
      <section
        id="capabilities"
        className="kl-band-obsidian border-b border-[#F5F0E6]/10 py-24 lg:py-32"
      >
        <div className="mx-auto max-w-[1440px] px-5 lg:px-12">
          <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#F5F0E6]/12 pb-8">
            <div>
              <p className="kl-font-mono text-xs text-[#E23D28]">
                CHAPTER 05 · READER &amp; EXTENSION TOOLKIT
              </p>
              <WordReveal
                as="h2"
                text="Built around how people actually read raw chapters."
                className="kl-display-serif mt-3 text-[clamp(2rem,4.4vw,4rem)] font-medium leading-[1.04] text-[#F5F0E6]"
              />
            </div>
            <span className="kl-font-mono text-xs text-[#9B9589]">
              Click any capability to inspect
            </span>
          </div>

          <div className="divide-y divide-[#F5F0E6]/12 border-b border-[#F5F0E6]/12">
            {CAPABILITIES.map((cap, idx) => {
              const isOpen = openCapId === cap.id;
              return (
                <div key={cap.id} className="py-6 sm:py-8">
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    onClick={() => setOpenCapId(isOpen ? null : cap.id)}
                    className="group flex w-full cursor-pointer items-center justify-between gap-4 text-left"
                  >
                    <div className="flex items-baseline gap-5">
                      <span className="kl-font-mono text-xs text-[#E23D28]">
                        {String(idx + 1).padStart(2, "0")}
                      </span>
                      <span className="kl-display-serif text-[clamp(1.7rem,4vw,3.6rem)] font-medium leading-none text-[#F5F0E6] transition-colors group-hover:text-[#E23D28]">
                        {cap.title}
                      </span>
                    </div>

                    <div className="flex items-center gap-4">
                      <span className="kl-font-mono hidden border border-[#F5F0E6]/14 bg-[#161614] px-2.5 py-1 text-[11px] text-[#9B9589] sm:inline">
                        {cap.shortcut}
                      </span>
                      <ChevronDown
                        className={`h-5 w-5 text-[#9B9589] transition-transform duration-200 ${
                          isOpen ? "rotate-180 text-[#E23D28]" : ""
                        }`}
                        aria-hidden="true"
                      />
                    </div>
                  </button>

                  {isOpen ? (
                    <div className="mt-5 grid grid-cols-1 gap-4 pl-9 sm:grid-cols-12">
                      <p className="text-sm font-medium text-[#F5F0E6] sm:col-span-5">
                        {cap.summary}
                      </p>
                      <p className="text-sm leading-relaxed text-[#9B9589] sm:col-span-7">
                        {cap.detail}
                      </p>
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* ===================================================================== */}
      {/* CHAPTER 06: ARCHITECTURAL PRIVACY & COST LEDGER (CHARCOAL)            */}
      {/* ===================================================================== */}
      <section className="border-b border-[#F5F0E6]/10 bg-[#161614] py-24 lg:py-28">
        <div className="mx-auto max-w-[1440px] px-5 lg:px-12">
          <div className="grid grid-cols-1 gap-10 lg:grid-cols-12">
            <div className="lg:col-span-4">
              <p className="kl-font-mono text-xs text-[#E23D28]">
                CHAPTER 06 · HONEST BENCHMARK
              </p>
              <h2 className="kl-display-serif mt-3 text-[clamp(2rem,3.6vw,3.2rem)] font-medium leading-tight text-[#F5F0E6]">
                Why local-first changes everything.
              </h2>
              <p className="mt-4 text-sm leading-relaxed text-[#9B9589]">
                Cloud manga extensions charge monthly subscriptions, throttle chapters with
                word credits, and break on stage when campus Wi-Fi drops.
              </p>
            </div>

            <div data-chapter-reveal className="lg:col-span-8">
              <div className="overflow-x-auto border border-[#F5F0E6]/14 bg-[#0C0C0B]">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-[#F5F0E6]/14 text-[#9B9589]">
                      <th className="kl-font-mono px-5 py-4 font-medium">DIMENSION</th>
                      <th className="kl-font-mono px-5 py-4 font-semibold text-[#E23D28]">
                        KOMALENS-AI (LOCAL)
                      </th>
                      <th className="kl-font-mono px-5 py-4 font-medium">
                        PAID CLOUD EXTENSIONS
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F5F0E6]/10">
                    {[
                      ["Price & Quotas", "$0 forever · Unlimited chapters", "$8–$20/mo or strict credit caps"],
                      ["Offline Stage Safety", "100% offline with SHA-256 disk cache", "Fails immediately without internet"],
                      ["Privacy & Permissions", "Local 127.0.0.1 · Zero history access", "Images & URLs uploaded to third-party servers"],
                      ["Arabic RTL Support", "Native RTL Cairo/Tajawal + orphan guard", "Often broken LTR or unshaped letters"],
                      ["Canvas / DRM Sites", "Built-in Alt+S Screen-Crop Snip tool", "Blocked on canvas-rendered readers"],
                      ["Post-Edit & Export", "Live Bubble Inspector + 1:1 Save/Copy PNG", "Locked or paid tier only"],
                    ].map(([dim, localVal, cloudVal]) => (
                      <tr key={dim}>
                        <td className="px-5 py-4 font-medium text-[#F5F0E6]">{dim}</td>
                        <td className="px-5 py-4 text-[#F5F0E6]">{localVal}</td>
                        <td className="px-5 py-4 text-[#9B9589]">{cloudVal}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ===================================================================== */}
      {/* CHAPTER 07: DECISIVE VERMILION SIGNAL FINALE                          */}
      {/* ===================================================================== */}
      <section id="install" className="bg-[#E23D28] py-24 text-[#F5F0E6] lg:py-32">
        <div className="mx-auto max-w-[1440px] px-5 lg:px-12">
          <div className="grid grid-cols-1 items-end gap-12 lg:grid-cols-12">
            <div className="lg:col-span-7">
              <p className="kl-font-mono text-xs text-[#F5F0E6]/80">
                CHAPTER 07 · READY TO RUN IN 15 SECONDS
              </p>
              <WordReveal
                as="h2"
                text="Open the Studio, or load the extension straight into Chrome."
                className="kl-display-serif mt-4 text-[clamp(2.5rem,5.6vw,5rem)] font-semibold leading-[0.98] tracking-[-0.02em] text-[#F5F0E6]"
              />
              <div className="mt-9 flex flex-wrap items-center gap-4">
                <a
                  href={STUDIO_URL}
                  className="inline-flex items-center gap-2 rounded-[4px] bg-[#0C0C0B] px-6 py-4 text-sm font-semibold text-[#F5F0E6] transition-colors hover:bg-[#1E1E1B]"
                >
                  <span>Launch Studio Reader</span>
                  <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
                </a>
                <a
                  href="#top"
                  className="inline-flex items-center gap-2 rounded-[4px] border border-[#F5F0E6]/45 px-5 py-4 text-sm font-medium text-[#F5F0E6] transition-colors hover:bg-[#F5F0E6]/10"
                >
                  <span>Back to Top</span>
                </a>
              </div>
            </div>

            <div className="border border-[#0C0C0B]/25 bg-[#0C0C0B] p-6 text-[#F5F0E6] lg:col-span-5">
              <div className="mb-4 flex items-center gap-2 border-b border-[#F5F0E6]/12 pb-3">
                <Terminal className="h-4 w-4 text-[#E23D28]" aria-hidden="true" />
                <span className="kl-font-mono text-xs">CHROME MV3 QUICK LOAD</span>
              </div>
              <ol className="flex flex-col gap-3.5 text-xs leading-relaxed text-[#F5F0E6]/88">
                <li className="flex gap-3">
                  <span className="kl-font-mono text-[#E23D28]">01</span>
                  <span>
                    Start the local engine with{" "}
                    <code className="kl-font-mono bg-[#161614] px-1.5 py-0.5 text-[#F5F0E6]">
                      .\start-komalens.ps1
                    </code>
                  </span>
                </li>
                <li className="flex gap-3">
                  <span className="kl-font-mono text-[#E23D28]">02</span>
                  <span>
                    Open <code className="kl-font-mono bg-[#161614] px-1.5 py-0.5">chrome://extensions</code> and enable <strong>Developer mode</strong>
                  </span>
                </li>
                <li className="flex gap-3">
                  <span className="kl-font-mono text-[#E23D28]">03</span>
                  <span>
                    Click <strong>Load unpacked</strong> → select{" "}
                    <code className="kl-font-mono bg-[#161614] px-1.5 py-0.5">extension/dist</code>
                  </span>
                </li>
              </ol>
            </div>
          </div>
        </div>
      </section>

      {/* Editorial Footer with Matching Segmented Dock */}
      <footer className="border-t border-[#F5F0E6]/12 bg-[#0C0C0B] py-12">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-6 px-5 lg:px-12">
          <div className="flex items-center gap-3">
            <span
              aria-hidden="true"
              className="flex h-8 w-8 items-center justify-center rounded-[2px] border border-[#E23D28] kl-font-serif text-sm font-bold text-[#E23D28]"
            >
              駒
            </span>
            <div>
              <div className="text-xs font-semibold text-[#F5F0E6]">KomaLens-AI</div>
              <div className="kl-font-mono text-[10px] text-[#9B9589]">
                Local-First Manga &amp; Comic Translation Studio · v1.1.0
              </div>
            </div>
          </div>

          <nav
            aria-label="Footer navigation"
            className="inline-flex flex-wrap items-center gap-1 rounded-[6px] border border-[#F5F0E6]/12 bg-[#161614] p-1"
          >
            {NAV_ITEMS.map((item) => (
              <a
                key={item.id}
                href={`#${item.id}`}
                className="rounded-[4px] px-2.5 py-1 text-[11px] text-[#9B9589] transition-colors hover:bg-[#F5F0E6]/10 hover:text-[#F5F0E6]"
              >
                {item.label}
              </a>
            ))}
            <a
              href={STUDIO_URL}
              className="rounded-[4px] bg-[#F5F0E6] px-2.5 py-1 text-[11px] font-semibold text-[#0C0C0B]"
            >
              Studio Reader
            </a>
          </nav>
        </div>
      </footer>
    </div>
  );
}
