"""Stage 1: Speech-bubble & text-box detection.

Uses Hugging Face `ogkalu/comic-text-and-bubble-detector` (RT-DETR-v2) with its
3 real class labels:
  - 0: `bubble`       (dialogue/thought speech bubble container)
  - 1: `text_bubble`  (text block inside a speech bubble)
  - 2: `text_free`    (floating SFX / narration / handwritten text outside bubbles)

Inspired by `ogkalu2/comic-translate` and `zyddnys/manga-image-translator`:
- `text_bubble` boxes are matched to their enclosing `bubble` box.
- `text_free` regions are kept separate so the inpainter uses tight stroke-only
  Telea inpainting and the renderer applies a crisp comic white halo outline.
"""

from __future__ import annotations

import os
from dataclasses import dataclass, field
from typing import Any

import cv2
import numpy as np

from app.schemas import BoundingBox, BubbleKind


@dataclass(frozen=True)
class DetectionResult:
    """Detected bounding boxes, their region kind, and active detector name."""

    boxes: list[BoundingBox]
    detector_name: str
    kinds: list[BubbleKind] = field(default_factory=list)

    def kind_for(self, index: int) -> BubbleKind:
        if index < len(self.kinds):
            return self.kinds[index]
        return "bubble"


class BubbleDetector:
    """Detects manga speech bubbles and free-floating text with HF RT-DETR + OpenCV fallback."""

    HF_MODEL_ID = "ogkalu/comic-text-and-bubble-detector"

    def __init__(self, prefer_hf: bool | None = None) -> None:
        env_flag = os.getenv("KOMALENS_ENABLE_HF_DETECTOR", "1").strip() != "0"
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
        return "opencv:adaptive-bubble-v2"

    def detect(self, image_bgr: np.ndarray) -> DetectionResult:
        """Detect speech bubbles and free-floating text in a BGR image."""
        if self._try_load_hf():
            hf_boxes, hf_kinds = self._detect_hf(image_bgr)
            if hf_boxes:
                return DetectionResult(
                    boxes=hf_boxes,
                    detector_name=self.active_name,
                    kinds=hf_kinds,
                )
        cv_boxes = self._detect_opencv(image_bgr)
        return DetectionResult(
            boxes=cv_boxes,
            detector_name="opencv:adaptive-bubble-v2",
            kinds=["bubble"] * len(cv_boxes),
        )

    def _detect_hf(self, image_bgr: np.ndarray) -> tuple[list[BoundingBox], list[BubbleKind]]:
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

        id2label = getattr(self._hf_model.config, "id2label", {})
        bubble_boxes: list[BoundingBox] = []
        text_bubble_boxes: list[BoundingBox] = []
        text_free_boxes: list[BoundingBox] = []

        for box, score, label_id in zip(results["boxes"], results["scores"], results["labels"]):
            x1, y1, x2, y2 = [int(round(v.item())) for v in box]
            x1, y1 = max(0, x1), max(0, y1)
            x2, y2 = min(w, x2), min(h, y2)
            bw, bh = x2 - x1, y2 - y1
            if bw < 28 or bh < 28:
                continue

            label_name = str(id2label.get(int(label_id.item()), "")).lower()
            conf = float(score.item())
            bbox = BoundingBox(x=x1, y=y1, width=bw, height=bh)

            if label_name == "bubble":
                if conf >= 0.48:
                    bubble_boxes.append(bbox)
            elif label_name == "text_bubble":
                if conf >= 0.48:
                    text_bubble_boxes.append(bbox)
            elif label_name == "text_free":
                # Keep higher-confidence free text (narration / large SFX) to avoid random art noise
                if conf >= 0.56 and bw >= 42 and bh >= 42:
                    text_free_boxes.append(bbox)

        kept_bubbles = self._non_max_suppression(bubble_boxes, iou_threshold=0.38)
        chosen_boxes: list[BoundingBox] = list(kept_bubbles)
        chosen_kinds: list[BubbleKind] = ["bubble"] * len(kept_bubbles)

        # Add text_bubble boxes that weren't captured by an enclosing bubble
        for tb in self._non_max_suppression(text_bubble_boxes, iou_threshold=0.35):
            if not any(self._iou(tb, b) > 0.25 or self._contains(b, tb) for b in chosen_boxes):
                chosen_boxes.append(tb)
                chosen_kinds.append("bubble")

        # Add distinct text_free regions (floating text/SFX outside any speech bubble)
        for tf in self._non_max_suppression(text_free_boxes, iou_threshold=0.35):
            if not any(self._iou(tf, b) > 0.20 or self._contains(b, tf) for b in chosen_boxes):
                chosen_boxes.append(tf)
                chosen_kinds.append("text_free")

        return chosen_boxes, chosen_kinds

    def _detect_opencv(self, image_bgr: np.ndarray) -> list[BoundingBox]:
        """Locate bright enclosed speech bubbles and lock onto their tail-free core."""
        h, w = image_bgr.shape[:2]
        page_area = float(h * w)
        gray = cv2.cvtColor(image_bgr, cv2.COLOR_BGR2GRAY)

        _, bright_mask = cv2.threshold(gray, 226, 255, cv2.THRESH_BINARY)
        kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (7, 7))
        closed = cv2.morphologyEx(bright_mask, cv2.MORPH_CLOSE, kernel, iterations=2)

        contours, _ = cv2.findContours(closed, cv2.RETR_LIST, cv2.CHAIN_APPROX_SIMPLE)

        candidates: list[BoundingBox] = []
        min_area = max(1200.0, page_area * 0.0035)
        max_area = page_area * 0.22

        for cnt in contours:
            area = cv2.contourArea(cnt)
            if area < min_area or area > max_area:
                continue

            x, y, bw, bh = cv2.boundingRect(cnt)
            if bw < 38 or bh < 38:
                continue
            aspect = bw / float(bh)
            if aspect < 0.22 or aspect > 4.2:
                continue
            if x <= 3 or y <= 3 or (x + bw) >= (w - 3) or (y + bh) >= (h - 3):
                continue

            hull = cv2.convexHull(cnt)
            hull_area = cv2.contourArea(hull)
            if hull_area <= 0 or (area / hull_area) < 0.68:
                continue

            # Trim speech-bubble tail via morphological opening on this contour's local mask
            local_mask = np.zeros((bh, bw), dtype=np.uint8)
            shifted = cnt - np.array([[[x, y]]])
            cv2.drawContours(local_mask, [shifted], -1, 255, -1)

            trim_k = max(9, int(min(bw, bh) * 0.16) | 1)
            open_kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (trim_k, trim_k))
            core_mask = cv2.morphologyEx(local_mask, cv2.MORPH_OPEN, open_kernel)

            core_pts = cv2.findNonZero(core_mask)
            if core_pts is not None:
                cx, cy, cbw, cbh = cv2.boundingRect(core_pts)
                if cbw >= 32 and cbh >= 32:
                    x, y, bw, bh = x + cx, y + cy, cbw, cbh

            roi = gray[y : y + bh, x : x + bw]
            pad_x = max(4, int(bw * 0.14))
            pad_y = max(4, int(bh * 0.14))
            inner = roi[pad_y : max(pad_y + 1, bh - pad_y), pad_x : max(pad_x + 1, bw - pad_x)]
            if inner.size == 0:
                continue

            dark_ratio = float(np.mean(inner < 140))
            bright_ratio = float(np.mean(inner > 212))

            if 0.012 <= dark_ratio <= 0.45 and bright_ratio >= 0.48:
                candidates.append(BoundingBox(x=x, y=y, width=bw, height=bh))

        return self._non_max_suppression(candidates, iou_threshold=0.35)

    @staticmethod
    def _non_max_suppression(
        boxes: list[BoundingBox], iou_threshold: float = 0.4
    ) -> list[BoundingBox]:
        if len(boxes) <= 1:
            return boxes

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
