"""Stage 1: Speech-bubble & text-box detection.

Primary model: Hugging Face `ogkalu/comic-text-and-bubble-detector` (when transformers/torch installed).
Fallback: Fast, zero-dependency OpenCV adaptive speech-bubble contour detector that works 100% offline on CPU.
"""

from __future__ import annotations

import os
from dataclasses import dataclass
from typing import Any

import cv2
import numpy as np

from app.schemas import BoundingBox


@dataclass(frozen=True)
class DetectionResult:
    """Detected bounding boxes plus identifier of the active detector."""

    boxes: list[BoundingBox]
    detector_name: str


class BubbleDetector:
    """Detects manga speech bubbles with HF model + OpenCV fallback."""

    HF_MODEL_ID = "ogkalu/comic-text-and-bubble-detector"

    def __init__(self, prefer_hf: bool | None = None) -> None:
        env_flag = os.getenv("KOMALENS_ENABLE_HF_DETECTOR", "0").strip() == "1"
        self._prefer_hf = env_flag if prefer_hf is None else prefer_hf
        self._hf_model: Any = None
        self._hf_processor: Any = None
        self._hf_attempted = False

    def _try_load_hf(self) -> bool:
        if not self._prefer_hf:
            return False
        if self._hf_attempted:
            return self._hf_model is not None
        self._hf_attempted = True
        try:
            from transformers import AutoImageProcessor, AutoModelForObjectDetection  # type: ignore

            self._hf_processor = AutoImageProcessor.from_pretrained(self.HF_MODEL_ID)
            self._hf_model = AutoModelForObjectDetection.from_pretrained(self.HF_MODEL_ID)
            self._hf_model.eval()
            return True
        except Exception:
            self._hf_model = None
            self._hf_processor = None
            return False

    @property
    def active_name(self) -> str:
        if self._hf_model is not None:
            return f"hf:{self.HF_MODEL_ID}"
        return "opencv:adaptive-bubble-v1"

    def detect(self, image_bgr: np.ndarray) -> DetectionResult:
        """Detect speech bubbles in a BGR image."""
        if self._try_load_hf():
            hf_boxes = self._detect_hf(image_bgr)
            if hf_boxes:
                return DetectionResult(boxes=hf_boxes, detector_name=self.active_name)
        return DetectionResult(
            boxes=self._detect_opencv(image_bgr),
            detector_name="opencv:adaptive-bubble-v1",
        )

    def _detect_hf(self, image_bgr: np.ndarray) -> list[BoundingBox]:
        import torch  # type: ignore
        from PIL import Image

        rgb = cv2.cvtColor(image_bgr, cv2.COLOR_BGR2RGB)
        pil_img = Image.fromarray(rgb)
        inputs = self._hf_processor(images=pil_img, return_tensors="pt")
        with torch.no_grad():
            outputs = self._hf_model(**inputs)

        h, w = image_bgr.shape[:2]
        target_sizes = torch.tensor([[h, w]])
        results = self._hf_processor.post_process_object_detection(
            outputs, threshold=0.45, target_sizes=target_sizes
        )[0]

        boxes: list[BoundingBox] = []
        for box in results["boxes"]:
            x1, y1, x2, y2 = [int(round(v.item())) for v in box]
            x1, y1 = max(0, x1), max(0, y1)
            x2, y2 = min(w, x2), min(h, y2)
            bw, bh = x2 - x1, y2 - y1
            if bw >= 24 and bh >= 24:
                boxes.append(BoundingBox(x=x1, y=y1, width=bw, height=bh))
        return self._non_max_suppression(boxes)

    def _detect_opencv(self, image_bgr: np.ndarray) -> list[BoundingBox]:
        """Locate bright enclosed speech bubbles that contain dark ink text strokes."""
        h, w = image_bgr.shape[:2]
        page_area = float(h * w)
        gray = cv2.cvtColor(image_bgr, cv2.COLOR_BGR2GRAY)

        # Bright regions (speech bubble interiors are high-luminance white/cream)
        _, bright_mask = cv2.threshold(gray, 228, 255, cv2.THRESH_BINARY)

        # Close small gaps caused by text strokes inside bubbles without bridging panel borders
        kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (7, 7))
        closed = cv2.morphologyEx(bright_mask, cv2.MORPH_CLOSE, kernel, iterations=2)

        # Find external and nested contours so bubbles inside dark panels are captured
        contours, _ = cv2.findContours(closed, cv2.RETR_LIST, cv2.CHAIN_APPROX_SIMPLE)

        candidates: list[BoundingBox] = []
        min_area = max(1200.0, page_area * 0.004)
        max_area = page_area * 0.22

        for cnt in contours:
            area = cv2.contourArea(cnt)
            if area < min_area or area > max_area:
                continue

            x, y, bw, bh = cv2.boundingRect(cnt)
            # Exclude page margin strips and ultra-thin lines
            if bw < 38 or bh < 38:
                continue
            aspect = bw / float(bh)
            if aspect < 0.22 or aspect > 4.2:
                continue
            if x <= 3 or y <= 3 or (x + bw) >= (w - 3) or (y + bh) >= (h - 3):
                continue

            # Measure compactness & solidity (bubbles are reasonably oval/rounded)
            hull = cv2.convexHull(cnt)
            hull_area = cv2.contourArea(hull)
            if hull_area <= 0:
                continue
            solidity = area / hull_area
            if solidity < 0.72:
                continue

            # Verify interior has dark ink strokes (actual dialogue) vs empty white background
            roi = gray[y : y + bh, x : x + bw]
            # Shrink ROI slightly to avoid counting the bubble's own black outline
            pad_x = max(4, int(bw * 0.14))
            pad_y = max(4, int(bh * 0.14))
            inner = roi[pad_y : max(pad_y + 1, bh - pad_y), pad_x : max(pad_x + 1, bw - pad_x)]
            if inner.size == 0:
                continue

            dark_ratio = float(np.mean(inner < 135))
            bright_ratio = float(np.mean(inner > 215))

            # A real speech bubble has mostly bright interior (55-97%) with crisp dark lettering (1.5-38%)
            if 0.015 <= dark_ratio <= 0.42 and bright_ratio >= 0.52:
                candidates.append(BoundingBox(x=x, y=y, width=bw, height=bh))

        return self._non_max_suppression(candidates, iou_threshold=0.35)

    @staticmethod
    def _non_max_suppression(
        boxes: list[BoundingBox], iou_threshold: float = 0.4
    ) -> list[BoundingBox]:
        if len(boxes) <= 1:
            return boxes

        # Prefer tighter interior boxes when nested, or larger non-overlapping boxes
        sorted_boxes = sorted(boxes, key=lambda b: b.width * b.height, reverse=True)
        kept: list[BoundingBox] = []

        for box in sorted_boxes:
            overlap = False
            for existing in kept:
                if BubbleDetector._iou(box, existing) > iou_threshold or BubbleDetector._contains(
                    existing, box
                ):
                    overlap = True
                    break
            if not overlap:
                kept.append(box)
        return kept

    @staticmethod
    def _iou(a: BoundingBox, b: BoundingBox) -> float:
        x1 = max(a.x, b.x)
        y1 = max(a.y, b.y)
        x2 = min(a.x + a.width, b.x + b.width)
        y2 = min(a.y + a.height, b.y + b.height)
        inter = max(0, x2 - x1) * max(0, y2 - y1)
        if inter == 0:
            return 0.0
        union = a.width * a.height + b.width * b.height - inter
        return inter / float(union) if union > 0 else 0.0

    @staticmethod
    def _contains(outer: BoundingBox, inner: BoundingBox) -> bool:
        return (
            inner.x >= outer.x - 4
            and inner.y >= outer.y - 4
            and (inner.x + inner.width) <= (outer.x + outer.width + 4)
            and (inner.y + inner.height) <= (outer.y + outer.height + 4)
        )
