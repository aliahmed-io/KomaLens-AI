"""4-stage KomaLens-AI pipeline orchestrator with authentic manga RTL reading order."""

from __future__ import annotations

import re
import time
from typing import Sequence

import cv2
import numpy as np

from app.cache import TranslationCache
from app.pipeline.detector import BubbleDetector
from app.pipeline.inpainter import BubbleInpainter
from app.pipeline.ocr import MangaOcrEngine
from app.pipeline.translator import ContextTranslator
from app.schemas import (
    BoundingBox,
    BubbleResult,
    PipelineTimings,
    TargetLanguage,
    TranslatePageResponse,
    TranslatorBackend,
)

_JAPANESE_CHAR_RE = re.compile(r"[\u3040-\u309F\u30A0-\u30FF\u4E00-\u9FFF\u3400-\u4DBF]")


def _contains_japanese(text: str) -> bool:
    """Return True if text contains at least one Japanese hiragana, katakana, or kanji character."""
    return bool(_JAPANESE_CHAR_RE.search(text))


def sort_manga_reading_order(
    boxes: Sequence[BoundingBox],
    row_band_ratio: float = 0.22,
) -> list[BoundingBox]:
    """Sort speech bubbles in authentic Japanese manga reading order:
    top-to-bottom across horizontal panel bands, and right-to-left within each band.
    """
    if len(boxes) <= 1:
        return list(boxes)

    # Estimate page height span from boxes to cluster panels into vertical bands
    max_bottom = max(b.y + b.height for b in boxes)
    min_top = min(b.y for b in boxes)
    span = max(1, max_bottom - min_top)
    band_tolerance = max(60.0, span * row_band_ratio)

    # First sort top-to-bottom by center Y to group into panel rows
    by_top = sorted(boxes, key=lambda b: b.y + b.height * 0.5)
    bands: list[list[BoundingBox]] = []

    for box in by_top:
        center_y = box.y + box.height * 0.5
        if not bands:
            bands.append([box])
            continue
        band_anchor_y = sum(b.y + b.height * 0.5 for b in bands[-1]) / len(bands[-1])
        if abs(center_y - band_anchor_y) <= band_tolerance:
            bands[-1].append(box)
        else:
            bands.append([box])

    # Within each panel band, read right-to-left (highest right edge / center X first)
    ordered: list[BoundingBox] = []
    for band in bands:
        band.sort(key=lambda b: -(b.x + b.width * 0.5))
        ordered.extend(band)
    return ordered


class KomaLensPipeline:
    """Coordinates Detection -> OCR -> Inpainting -> Context Translation with SHA-256 caching."""

    def __init__(
        self,
        detector: BubbleDetector | None = None,
        ocr_engine: MangaOcrEngine | None = None,
        inpainter: BubbleInpainter | None = None,
        translator: ContextTranslator | None = None,
        cache: TranslationCache | None = None,
    ) -> None:
        self.detector = detector or BubbleDetector()
        self.ocr_engine = ocr_engine or MangaOcrEngine()
        self.inpainter = inpainter or BubbleInpainter()
        self.translator = translator or ContextTranslator()
        self.cache = cache or TranslationCache()

    def translate_page(
        self,
        image_bytes: bytes,
        target_lang: TargetLanguage = "en",
        backend: TranslatorBackend = "auto",
        page_hint: str | None = None,
        bypass_cache: bool = False,
        glossary: str | None = None,
    ) -> TranslatePageResponse:
        """Execute full 4-stage pipeline on raw image bytes."""
        total_start = time.perf_counter()
        page_hash = self.cache.compute_page_hash(image_bytes)
        clean_glossary = (glossary or "").strip()
        glossary_hash = (
            self.cache.compute_page_hash(clean_glossary.encode("utf-8"))[:12]
            if clean_glossary
            else ""
        )

        if not bypass_cache:
            cached = self.cache.get(page_hash, target_lang, backend, glossary_hash=glossary_hash)
            if cached is not None:
                return cached

        np_buf = np.frombuffer(image_bytes, dtype=np.uint8)
        image_bgr = cv2.imdecode(np_buf, cv2.IMREAD_COLOR)
        if image_bgr is None:
            raise ValueError("Uploaded bytes could not be decoded as a valid image")

        img_h, img_w = image_bgr.shape[:2]

        # Stage 1: Dual-box detection (tight text_bbox + enclosing bubble_bbox) + RTL manga reading order
        t0 = time.perf_counter()
        detection = self.detector.detect(image_bgr)
        region_by_box = {id(r.layout_bbox): r for r in detection.regions}
        ordered_layout_boxes = sort_manga_reading_order([r.layout_bbox for r in detection.regions])
        ordered_regions = [region_by_box[id(b)] for b in ordered_layout_boxes]
        ordered_ocr_boxes = [r.text_bbox for r in ordered_regions]
        detect_ms = round((time.perf_counter() - t0) * 1000.0, 2)

        # Stage 2: Japanese Manga OCR on TIGHT text_bbox crops (zero bleed from joined bubbles!)
        t1 = time.perf_counter()
        raw_ocr_outputs, ocr_used = self.ocr_engine.recognize_bubbles(
            image_bgr, ordered_ocr_boxes, page_hint=page_hint
        )
        # Filter out pure ASCII / already-English regions (e.g. "HAPPY" in manga panels)
        # so we never overwrite English art text with OCR hallucinations like "HARPY"!
        filtered_regions = []
        ocr_outputs = []
        for region, ocr_out in zip(ordered_regions, raw_ocr_outputs):
            if _contains_japanese(ocr_out.text):
                filtered_regions.append(region)
                ocr_outputs.append(ocr_out)
        ordered_regions = filtered_regions
        ordered_layout_boxes = [r.layout_bbox for r in ordered_regions]
        ocr_ms = round((time.perf_counter() - t1) * 1000.0, 2)

        # Stage 3: Dual-box CIE Lab color-aware inpainting
        t2 = time.perf_counter()
        inpaint_res = self.inpainter.clean_page(
            image_bgr, ordered_layout_boxes, regions=ordered_regions
        )
        inpaint_ms = round((time.perf_counter() - t2) * 1000.0, 2)

        # Stage 4: Context-aware full-page translation with optional Character Name Glossary
        t3 = time.perf_counter()
        ja_lines = [o.text for o in ocr_outputs]
        translated_lines, backend_used = self.translator.translate_script(
            ja_lines,
            target_lang=target_lang,
            requested_backend=backend,
            glossary_text=clean_glossary or None,
        )
        translate_ms = round((time.perf_counter() - t3) * 1000.0, 2)

        direction = "rtl" if target_lang == "ar" else "ltr"
        bubbles: list[BubbleResult] = []
        for idx, (region, ocr_out, tr_out, fill_hex) in enumerate(
            zip(ordered_regions, ocr_outputs, translated_lines, inpaint_res.bubble_fills),
            start=1,
        ):
            text_hex = (
                inpaint_res.text_colors[idx - 1]
                if (idx - 1) < len(inpaint_res.text_colors)
                else "#141413"
            )
            bubbles.append(
                BubbleResult(
                    id=f"b-{idx:02d}",
                    reading_order=idx,
                    kind=region.kind,
                    bbox=region.layout_bbox,
                    original_ja=ocr_out.text,
                    translated_text=tr_out.translated_text,
                    literal_note=tr_out.literal_note,
                    ocr_confidence=ocr_out.confidence,
                    direction=direction,
                    background_hex=fill_hex,
                    text_color_hex=text_hex,
                    is_vertical_source=ocr_out.is_vertical,
                )
            )

        total_ms = round((time.perf_counter() - total_start) * 1000.0, 2)
        response = TranslatePageResponse(
            page_hash=page_hash,
            target_lang=target_lang,
            backend_used=backend_used,
            detector_used=detection.detector_name,
            ocr_used=ocr_used,
            cache_hit=False,
            image_width=img_w,
            image_height=img_h,
            cleaned_image_data_url=inpaint_res.data_url,
            bubbles=bubbles,
            timings=PipelineTimings(
                detect_ms=detect_ms,
                ocr_ms=ocr_ms,
                inpaint_ms=inpaint_ms,
                translate_ms=translate_ms,
                total_ms=total_ms,
            ),
        )

        has_offline_fallback = any(
            b.translated_text.startswith(("[Offline]", "[غير متصل]", "[Hors ligne]", "[Sin conexión]"))
            for b in bubbles
        )
        if not has_offline_fallback:
            self.cache.set(page_hash, target_lang, backend, response, glossary_hash=glossary_hash)
        return response
