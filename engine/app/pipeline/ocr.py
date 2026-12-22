"""Stage 2: Japanese Manga OCR.

Primary engine: `manga-ocr` (kha-white/manga-ocr, Apache-2.0) — enabled automatically
whenever installed, handling vertical Japanese, furigana, and stylized comic fonts.
Fallback: Deterministic demo-page script mapper when manga-ocr is not installed.
"""

from __future__ import annotations

import os
from dataclasses import dataclass
from typing import Any

import cv2
import numpy as np
from PIL import Image

from app.pipeline.demo_data import SAMPLE_SCRIPTS
from app.schemas import BoundingBox


@dataclass(frozen=True)
class OcrOutput:
    """Recognized Japanese text and confidence score."""

    text: str
    confidence: float
    is_vertical: bool


class MangaOcrEngine:
    """Lazy-loading wrapper around kha-white/manga-ocr with offline fallback."""

    def __init__(self, prefer_manga_ocr: bool | None = None) -> None:
        env_flag = os.getenv("KOMALENS_ENABLE_MANGA_OCR", "1").strip() != "0"
        self._prefer_manga_ocr = env_flag if prefer_manga_ocr is None else prefer_manga_ocr
        self._ocr: Any = None
        self._attempted = False

    def _try_load(self) -> bool:
        if not self._prefer_manga_ocr:
            return False
        if self._attempted:
            return self._ocr is not None
        self._attempted = True
        try:
            from manga_ocr import MangaOcr  # type: ignore

            self._ocr = MangaOcr()
            return True
        except Exception:
            self._ocr = None
            return False

    @property
    def active_name(self) -> str:
        if self._ocr is not None:
            return "manga-ocr:kha-white"
        return "demo-ocr:offline-script"

    @staticmethod
    def _clean_ocr_text(raw: str) -> str:
        t = raw.strip()
        # Strip unmatched opening/closing Japanese corner brackets misread from box borders (e.g. 「先生)
        if t.startswith("「") and "」" not in t:
            t = t[1:].strip()
        if t.endswith("」") and "「" not in t:
            t = t[:-1].strip()
        if t.startswith("『") and "』" not in t:
            t = t[1:].strip()
        if t.endswith("』") and "『" not in t:
            t = t[:-1].strip()
        return t

    def recognize_bubbles(
        self,
        image_bgr: np.ndarray,
        boxes: list[BoundingBox],
        page_hint: str | None = None,
    ) -> tuple[list[OcrOutput], str]:
        """Run OCR on each cropped bubble in reading order."""
        if self._try_load():
            outputs: list[OcrOutput] = []
            for box in boxes:
                crop = image_bgr[box.y : box.y + box.height, box.x : box.x + box.width]
                pil_crop = Image.fromarray(cv2.cvtColor(crop, cv2.COLOR_BGR2RGB))
                raw_text = self._clean_ocr_text(str(self._ocr(pil_crop)))
                # Confidence based on non-empty recognition + crop ink contrast
                gray = cv2.cvtColor(crop, cv2.COLOR_BGR2GRAY)
                contrast = float(np.std(gray)) / 128.0
                conf = round(min(0.99, max(0.72, 0.85 + contrast * 0.12)), 2) if raw_text else 0.4
                outputs.append(
                    OcrOutput(
                        text=raw_text or "…",
                        confidence=conf,
                        is_vertical=box.height >= box.width * 0.85,
                    )
                )
            return outputs, self.active_name

        script = self._select_demo_script(page_hint)
        outputs = []
        for idx, box in enumerate(boxes):
            ja_text = script[idx % len(script)]
            crop = image_bgr[box.y : box.y + box.height, box.x : box.x + box.width]
            gray = cv2.cvtColor(crop, cv2.COLOR_BGR2GRAY)
            contrast = float(np.std(gray)) / 128.0
            conf = round(min(0.99, max(0.84, 0.86 + contrast * 0.12)), 2)
            outputs.append(
                OcrOutput(
                    text=ja_text,
                    confidence=conf,
                    is_vertical=box.height >= box.width * 0.85,
                )
            )
        return outputs, "demo-ocr:offline-script"

    @staticmethod
    def _select_demo_script(page_hint: str | None) -> list[str]:
        if page_hint:
            lower = page_hint.lower()
            for key, lines in SAMPLE_SCRIPTS.items():
                if key in lower:
                    return lines
        return SAMPLE_SCRIPTS["station"]
