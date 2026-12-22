"""Stage 1: Dual-box speech-bubble & free-text detector.

Directly inspired by `ogkalu2/comic-translate` (`rtdetr_v2.py` + `detection/base.py`):
- Uses Hugging Face `ogkalu/comic-text-and-bubble-detector` (RT-DETR-v2):
    - Class 0: `bubble`       (speech/thought bubble container)
    - Class 1: `text_bubble`  (tight text box inside a bubble)
    - Class 2: `text_free`    (floating SFX / narration / colored text outside bubbles)
- Treats `text_boxes` as primary units and pairs each `text_box` with its enclosing
  `bubble_box`, keeping separate `ocr_bbox` (tight text crop) and `layout_bbox`
  (rendering safe area). This eliminates:
    * Duplicate OCR text in joined double-bubbles
    * Stray frame-border quote artifacts (`「先生`)
    * Edge-eroded leftover kanji (`一今`, `桜`, `た`)
"""

from __future__ import annotations

import os
from dataclasses import dataclass
from typing import Any

import cv2
import numpy as np

from app.schemas import BoundingBox, BubbleKind


@dataclass(frozen=True)
class DetectedRegion:
    """Paired tight text box + enclosing bubble container (if any)."""

    text_bbox: BoundingBox
    bubble_bbox: BoundingBox | None
    layout_bbox: BoundingBox
    kind: BubbleKind


@dataclass(frozen=True)
class DetectionResult:
    """Detected regions plus active detector name."""

    boxes: list[BoundingBox]
    detector_name: str
    regions: list[DetectedRegion]

    def kind_for(self, index: int) -> BubbleKind:
        if index < len(self.regions):
            return self.regions[index].kind
        return "bubble"


class BubbleDetector:
    """Dual-box detector pairing tight text boxes with enclosing bubbles."""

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
        """Detect paired text/bubble regions in a BGR image."""
        if self._try_load_hf():
            regions = self._detect_hf(image_bgr)
            if regions:
                return DetectionResult(
                    boxes=[r.layout_bbox for r in regions],
                    detector_name=self.active_name,
                    regions=regions,
                )
        cv_boxes = self._detect_opencv(image_bgr)
        regions = [
            DetectedRegion(
                text_bbox=b,
                bubble_bbox=b,
                layout_bbox=b,
                kind="bubble",
            )
            for b in cv_boxes
        ]
        return DetectionResult(
            boxes=cv_boxes,
            detector_name="opencv:adaptive-bubble-v2",
            regions=regions,
        )

    def _detect_hf(self, image_bgr: np.ndarray) -> list[DetectedRegion]:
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
            outputs, threshold=0.35, target_sizes=target_sizes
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
            if bw < 16 or bh < 16:
                continue

            label_name = str(id2label.get(int(label_id.item()), "")).lower()
            conf = float(score.item())
            bbox = BoundingBox(x=x1, y=y1, width=bw, height=bh)

            if label_name == "bubble":
                if conf >= 0.42 and bw >= 24 and bh >= 24:
                    bubble_boxes.append(bbox)
            elif label_name == "text_bubble":
                if conf >= 0.40 and bw >= 16 and bh >= 16:
                    text_bubble_boxes.append(bbox)
            elif label_name == "text_free":
                # Allow shorter wide SFX / captions like つづく while filtering tiny noise
                if conf >= 0.48 and bw >= 24 and bh >= 22 and (bw * bh) >= 750:
                    text_free_boxes.append(bbox)

        bubble_boxes = self._non_max_suppression(bubble_boxes, iou_threshold=0.45)
        text_bubble_boxes = self._non_max_suppression(text_bubble_boxes, iou_threshold=0.40)
        text_free_boxes = self._non_max_suppression(text_free_boxes, iou_threshold=0.40)

        # Pair each text_bubble box to its best enclosing bubble_box (comic-translate pattern)
        bubble_to_texts: dict[int, list[BoundingBox]] = {i: [] for i in range(len(bubble_boxes))}
        unmatched_text_bubbles: list[BoundingBox] = []

        for tb in text_bubble_boxes:
            best_idx: int | None = None
            best_score = 0.0
            for bi, bb in enumerate(bubble_boxes):
                overlap = self._overlap_ratio(tb, bb)
                if overlap > 0.50:
                    # Prefer the tightest enclosing bubble (highest IoU among containing bubbles)
                    score = overlap + self._iou(tb, bb)
                    if score > best_score:
                        best_score = score
                        best_idx = bi
            if best_idx is not None:
                bubble_to_texts[best_idx].append(tb)
            else:
                unmatched_text_bubbles.append(tb)

        regions: list[DetectedRegion] = []

        for bi, bb in enumerate(bubble_boxes):
            children = bubble_to_texts[bi]
            if len(children) == 1:
                tb = children[0]
                # Single text block inside bubble: OCR & inpaint on tight tb,
                # layout dead-centered on the bubble interior's visual core!
                layout = self._center_layout_in_bubble(image_bgr, tb, bb)
                regions.append(
                    DetectedRegion(
                        text_bbox=tb,
                        bubble_bbox=bb,
                        layout_bbox=layout,
                        kind="bubble",
                    )
                )
            elif len(children) >= 2:
                # Joined peanut / double-bubble: keep EACH text_bbox separate so they never duplicate!
                for tb in children:
                    regions.append(
                        DetectedRegion(
                            text_bbox=tb,
                            bubble_bbox=bb,
                            layout_bbox=self._pad_box(tb, 6, w, h),
                            kind="bubble",
                        )
                    )
            else:
                # Bubble detected without inner text_bubble box: fallback to bubble itself
                regions.append(
                    DetectedRegion(
                        text_bbox=bb,
                        bubble_bbox=bb,
                        layout_bbox=self._center_layout_in_bubble(image_bgr, bb, bb),
                        kind="bubble",
                    )
                )

        # Add unmatched text_bubble boxes
        for tb in unmatched_text_bubbles:
            if not any(self._iou(tb, r.text_bbox) > 0.35 for r in regions):
                regions.append(
                    DetectedRegion(
                        text_bbox=tb,
                        bubble_bbox=None,
                        layout_bbox=self._pad_box(tb, 4, w, h),
                        kind="bubble",
                    )
                )

        # Add distinct text_free regions (SFX, captions, red つづく, handwritten notes)
        for tf in text_free_boxes:
            overlaps_existing = any(
                self._iou(tf, r.text_bbox) > 0.25 or self._overlap_ratio(tf, r.layout_bbox) > 0.55
                for r in regions
            )
            if not overlaps_existing:
                regions.append(
                    DetectedRegion(
                        text_bbox=tf,
                        bubble_bbox=None,
                        layout_bbox=self._pad_box(tf, 4, w, h),
                        kind="text_free",
                    )
                )

        return regions

    @staticmethod
    def _center_layout_in_bubble(
        image_bgr: np.ndarray,
        text_box: BoundingBox,
        bubble_box: BoundingBox,
    ) -> BoundingBox:
        """Compute a layout box dead-centered on the bubble interior's visual peak
        (via cv2.distanceTransform, ignoring speech-bubble tails and asymmetric margins)."""
        img_h, img_w = image_bgr.shape[:2]
        roi = image_bgr[
            bubble_box.y : min(img_h, bubble_box.y + bubble_box.height),
            bubble_box.x : min(img_w, bubble_box.x + bubble_box.width),
        ]
        bh, bw = roi.shape[:2]
        if bh < 16 or bw < 16:
            return bubble_box

        # Estimate interior color near text_box center in Lab space to mask the bubble interior
        lab = cv2.cvtColor(roi, cv2.COLOR_BGR2LAB).astype(np.float32)
        gray = cv2.cvtColor(roi, cv2.COLOR_BGR2GRAY)
        cy1, cy2 = int(bh * 0.25), max(int(bh * 0.25) + 1, int(bh * 0.75))
        cx1, cx2 = int(bw * 0.25), max(int(bw * 0.25) + 1, int(bw * 0.75))
        center_gray = gray[cy1:cy2, cx1:cx2]
        center_lab = lab[cy1:cy2, cx1:cx2]
        light = center_gray > 140
        seed_lab = (
            np.median(center_lab[light], axis=0).astype(np.float32)
            if np.count_nonzero(light) > 15
            else np.median(center_lab.reshape(-1, 3), axis=0).astype(np.float32)
        )

        similar = (np.linalg.norm(lab - seed_lab, axis=2) < 38.0).astype(np.uint8) * 255
        close_k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (9, 9))
        interior = cv2.morphologyEx(similar, cv2.MORPH_CLOSE, close_k, iterations=2)

        # Fill holes & take largest connected component (the speech bubble cavity)
        num_labels, labels, stats, _ = cv2.connectedComponentsWithStats(interior, connectivity=8)
        cavity = np.zeros((bh, bw), dtype=np.uint8)
        if num_labels > 1:
            largest = 1 + int(np.argmax(stats[1:, cv2.CC_STAT_AREA]))
            comp = np.zeros((bh, bw), dtype=np.uint8)
            comp[labels == largest] = 255
            ext, _ = cv2.findContours(comp, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
            cv2.drawContours(cavity, ext, -1, 255, thickness=-1)
        else:
            cavity[:, :] = 255

        # Distance transform finds the exact inscribed center (naturally ignores pointy tails!)
        dist_map = cv2.distanceTransform(cavity, cv2.DIST_L2, 5)
        _, max_val, _, max_loc = cv2.minMaxLoc(dist_map)

        # Use the average of the distance-transform peak and cavity moments centroid for balanced centering
        peak_x, peak_y = float(max_loc[0]), float(max_loc[1])
        moments = cv2.moments(cavity)
        if moments["m00"] > 0:
            cent_x = moments["m10"] / moments["m00"]
            cent_y = moments["m01"] / moments["m00"]
            cx = 0.55 * peak_x + 0.45 * cent_x
            cy = 0.55 * peak_y + 0.45 * cent_y
        else:
            cx, cy = bw * 0.5, bh * 0.5

        # Measure horizontal & vertical span of the cavity passing through (cx, cy)
        row_y = int(max(0, min(bh - 1, round(cy))))
        col_x = int(max(0, min(bw - 1, round(cx))))
        row_nz = np.where(cavity[row_y, :] > 0)[0]
        col_nz = np.where(cavity[:, col_x] > 0)[0]

        if len(row_nz) >= 16 and len(col_nz) >= 16 and max_val >= 8.0:
            half_w = min(cx - float(row_nz[0]), float(row_nz[-1]) - cx)
            half_h = min(cy - float(col_nz[0]), float(col_nz[-1]) - cy)
            # Symmetric box around (cx, cy) bounded by cavity walls, at least as wide as text_box
            final_w = max(int(round(half_w * 2.0)), min(bw, text_box.width))
            final_h = max(int(round(half_h * 2.0)), min(bh, text_box.height))
            final_w = min(bw, final_w)
            final_h = min(bh, final_h)

            x1 = int(round(bubble_box.x + cx - final_w / 2.0))
            y1 = int(round(bubble_box.y + cy - final_h / 2.0))
            x1 = max(bubble_box.x, min(bubble_box.x + bw - final_w, x1))
            y1 = max(bubble_box.y, min(bubble_box.y + bh - final_h, y1))
            if final_w >= 16 and final_h >= 16:
                return BoundingBox(x=x1, y=y1, width=final_w, height=final_h)

        return bubble_box

    @staticmethod
    def _pad_box(box: BoundingBox, pad: int, img_w: int, img_h: int) -> BoundingBox:
        x1 = max(0, box.x - pad)
        y1 = max(0, box.y - pad)
        x2 = min(img_w, box.x + box.width + pad)
        y2 = min(img_h, box.y + box.height + pad)
        return BoundingBox(x=x1, y=y1, width=max(1, x2 - x1), height=max(1, y2 - y1))

    @staticmethod
    def _overlap_ratio(inner: BoundingBox, outer: BoundingBox) -> float:
        """Fraction of `inner`'s area that lies inside `outer`."""
        x1 = max(inner.x, outer.x)
        y1 = max(inner.y, outer.y)
        x2 = min(inner.x + inner.width, outer.x + outer.width)
        y2 = min(inner.y + inner.height, outer.y + outer.height)
        inter = max(0, x2 - x1) * max(0, y2 - y1)
        area = inner.width * inner.height
        return inter / float(area) if area > 0 else 0.0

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
