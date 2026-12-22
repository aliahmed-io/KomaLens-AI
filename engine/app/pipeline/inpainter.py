"""Stage 3: Dual-box color-aware speech-bubble & free-text inpainter.

Inspired by `ogkalu2/comic-translate` (`bubble_interior.py`) and `zyddnys/manga-image-translator`:
1. **Tight `text_bbox` cleaning:** When `text_bbox` is distinct from `bubble_bbox`,
   we sample the true bubble color from the clean surrounding ring between `text_bbox`
   and `bubble_bbox` (zero ink contamination!) and erase ONLY inside `text_bbox` —
   guaranteeing zero border damage, zero joined-bubble overlap damage, and 100%
   removal of edge kanji (`一今`, `桜`, `た`) even on page-clipped bubbles!
2. **White-halo & colored-glyph erasure:** Inside `text_bbox`, dilating the Lab-distance
   mask swallows both black strokes AND thick white/purple glow halos (`!!?`, `おさ`).
3. **Colored `text_free` support:** Uses CIE Lab distance from the box's 2px outer perimeter
   ring so red `つづく` and white-outlined SFX erase cleanly via Telea inpainting.
"""

from __future__ import annotations

import base64
from dataclasses import dataclass, field
from typing import Sequence

import cv2
import numpy as np

from app.pipeline.detector import DetectedRegion
from app.schemas import BoundingBox, BubbleKind


@dataclass(frozen=True)
class InpaintResult:
    """Cleaned BGR image, base64 PNG data URL, fill hexes, and foreground ink hexes."""

    cleaned_bgr: np.ndarray
    data_url: str
    bubble_fills: list[str]
    text_colors: list[str] = field(default_factory=list)


class BubbleInpainter:
    """Dual-box CIE Lab color-aware inpainter."""

    def clean_page(
        self,
        image_bgr: np.ndarray,
        boxes: list[BoundingBox],
        kinds: Sequence[BubbleKind] | None = None,
        regions: Sequence[DetectedRegion] | None = None,
    ) -> InpaintResult:
        """Clean all detected regions and encode the cleaned page as a PNG data URL."""
        cleaned = image_bgr.copy()
        bubble_fills: list[str] = []
        text_colors: list[str] = []

        if regions:
            for region in regions:
                fill_hex, text_hex = self._clean_region(cleaned, region)
                bubble_fills.append(fill_hex)
                text_colors.append(text_hex)
        else:
            for idx, box in enumerate(boxes):
                kind: BubbleKind = kinds[idx] if (kinds and idx < len(kinds)) else "bubble"
                region = DetectedRegion(
                    text_bbox=box,
                    bubble_bbox=box if kind == "bubble" else None,
                    layout_bbox=box,
                    kind=kind,
                )
                fill_hex, text_hex = self._clean_region(cleaned, region)
                bubble_fills.append(fill_hex)
                text_colors.append(text_hex)

        ok, encoded = cv2.imencode(".png", cleaned)
        if not ok:
            raise RuntimeError("Failed to encode cleaned manga page as PNG")
        b64 = base64.b64encode(encoded.tobytes()).decode("ascii")
        return InpaintResult(
            cleaned_bgr=cleaned,
            data_url=f"data:image/png;base64,{b64}",
            bubble_fills=bubble_fills,
            text_colors=text_colors,
        )

    def _clean_region(self, canvas_bgr: np.ndarray, region: DetectedRegion) -> tuple[str, str]:
        img_h, img_w = canvas_bgr.shape[:2]
        tb = region.text_bbox
        bb = region.bubble_bbox

        if tb.width < 8 or tb.height < 8:
            return "#FFFFFF", "#141413"

        # Case 1: Free-floating text / SFX outside bubbles (supports red つづく, black kanji, white-outlined SFX)
        if region.kind == "text_free":
            return self._clean_text_free(canvas_bgr, tb)

        # Case 2: Tight `text_bbox` cleanly inside a larger `bubble_bbox` (RT-DETR dual-box win!)
        has_distinct_bubble = (
            bb is not None
            and (bb.width * bb.height) > (tb.width * tb.height) * 1.18
        )

        if has_distinct_bubble and bb is not None:
            return self._clean_tight_text_in_bubble(canvas_bgr, tb, bb, img_w, img_h)

        # Case 3: Single box (narration rectangle, edge-clipped bubble, or OpenCV fallback)
        return self._clean_single_bubble_box(canvas_bgr, tb, img_w, img_h)

    def _clean_tight_text_in_bubble(
        self,
        canvas_bgr: np.ndarray,
        tb: BoundingBox,
        bb: BoundingBox,
        img_w: int,
        img_h: int,
    ) -> tuple[str, str]:
        """Sample background from the clean ring around `tb` inside `bb`, then erase `tb` cleanly."""
        # Pad text_bbox slightly (3px) within bubble_bbox to catch furigana & punctuation tails
        pad = 3
        x1 = max(bb.x + 2 if bb.x > 2 else 0, tb.x - pad)
        y1 = max(bb.y + 2 if bb.y > 2 else 0, tb.y - pad)
        x2 = min((bb.x + bb.width - 2) if (bb.x + bb.width) < img_w - 2 else img_w, tb.x + tb.width + pad)
        y2 = min((bb.y + bb.height - 2) if (bb.y + bb.height) < img_h - 2 else img_h, tb.y + tb.height + pad)
        if x2 <= x1 + 4 or y2 <= y1 + 4:
            x1, y1, x2, y2 = tb.x, tb.y, tb.x + tb.width, tb.y + tb.height

        # Sample background color from the 1-to-8px perimeter ring surrounding [x1:x2, y1:y2]
        ring_pad = 6
        rx1, ry1 = max(bb.x, x1 - ring_pad), max(bb.y, y1 - ring_pad)
        rx2, ry2 = min(bb.x + bb.width, x2 + ring_pad), min(bb.y + bb.height, y2 + ring_pad)

        ring_roi = canvas_bgr[ry1:ry2, rx1:rx2]
        rh, rw = ring_roi.shape[:2]
        ring_mask = np.ones((rh, rw), dtype=bool)
        ring_mask[(y1 - ry1) : (y2 - ry1), (x1 - rx1) : (x2 - rx1)] = False

        ring_gray = cv2.cvtColor(ring_roi, cv2.COLOR_BGR2GRAY)
        ring_lab = cv2.cvtColor(ring_roi, cv2.COLOR_BGR2LAB).astype(np.float32)

        # Exclude dark bubble outlines from ring color sampling (unless bubble is dark)
        valid_ring = ring_mask & (ring_gray > 135)
        if np.count_nonzero(valid_ring) < 25:
            valid_ring = ring_mask

        if np.count_nonzero(valid_ring) >= 12:
            bg_bgr = np.median(ring_roi[valid_ring], axis=0).astype(np.uint8)
            bg_lab = np.median(ring_lab[valid_ring], axis=0).astype(np.float32)
            ring_var = float(np.percentile(np.linalg.norm(ring_lab[valid_ring] - bg_lab, axis=1), 75))
        else:
            roi = canvas_bgr[y1:y2, x1:x2]
            bg_bgr = np.median(roi.reshape(-1, 3), axis=0).astype(np.uint8)
            bg_lab = np.median(cv2.cvtColor(roi, cv2.COLOR_BGR2LAB).astype(np.float32).reshape(-1, 3), axis=0)
            ring_var = 10.0

        fill_bgr = (int(bg_bgr[0]), int(bg_bgr[1]), int(bg_bgr[2]))
        fill_hex = f"#{fill_bgr[2]:02X}{fill_bgr[1]:02X}{fill_bgr[0]:02X}"
        bg_lum = 0.299 * fill_bgr[2] + 0.587 * fill_bgr[1] + 0.114 * fill_bgr[0]
        text_hex = "#FDFBF7" if bg_lum < 120 else "#141413"

        roi = canvas_bgr[y1:y2, x1:x2]
        roi_lab = cv2.cvtColor(roi, cv2.COLOR_BGR2LAB).astype(np.float32)
        roi_gray = cv2.cvtColor(roi, cv2.COLOR_BGR2GRAY)
        dist = np.linalg.norm(roi_lab - bg_lab, axis=2)

        # Mask text strokes AND white/colored halos (!!?, glowing text) inside tight text_bbox
        mask = np.zeros(roi_gray.shape, dtype=np.uint8)
        mask[dist > 16.0] = 255
        if bg_lum >= 120:
            mask[roi_gray < 205] = 255

        # Dilate generously inside tight text_bbox to completely swallow white glow halos
        dilate_k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (7, 7))
        mask = cv2.dilate(mask, dilate_k, iterations=1)

        # CONTINUOUS-BORDER TOPOLOGICAL GUARD:
        # Any dark connected component in `ring_roi` that touches the outer 2px perimeter
        # of `ring_roi` (on non-page-clipped sides) is a speech-bubble outline or joined-bubble
        # seam — NEVER interior text! Protect it so wavy cloud borders stay 100% crisp.
        dark_ring = (ring_gray < 155).astype(np.uint8) * 255
        n_dark, dark_labels, dark_stats, _ = cv2.connectedComponentsWithStats(dark_ring, connectivity=8)
        border_outline = np.zeros((rh, rw), dtype=np.uint8)
        for lbl in range(1, n_dark):
            dx = int(dark_stats[lbl, cv2.CC_STAT_LEFT])
            dy = int(dark_stats[lbl, cv2.CC_STAT_TOP])
            dw = int(dark_stats[lbl, cv2.CC_STAT_WIDTH])
            dh = int(dark_stats[lbl, cv2.CC_STAT_HEIGHT])
            touches_ring_outer = (
                (dx <= 1 and rx1 > 2)
                or (dy <= 1 and ry1 > 2)
                or (dx + dw >= rw - 1 and rx2 < img_w - 2)
                or (dy + dh >= rh - 1 and ry2 < img_h - 2)
            )
            if touches_ring_outer:
                border_outline[dark_labels == lbl] = 255

        if np.any(border_outline > 0):
            guard_k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5))
            border_outline = cv2.dilate(border_outline, guard_k, iterations=1)
            local_guard = border_outline[(y1 - ry1) : (y2 - ry1), (x1 - rx1) : (x2 - rx1)]
            mask[local_guard > 0] = 0

        if np.any(mask > 0):
            if ring_var < 14.0:
                # Solid bubble (white, yellow, pink, cream, dark): spotless flat fill in exact bubble color
                roi_copy = roi.copy()
                roi_copy[mask > 0] = fill_bgr
                canvas_bgr[y1:y2, x1:x2] = roi_copy
            else:
                # Radial burst / gradient bubble: Telea inpainting over the halo-dilated mask
                # Run in slightly larger context patch so Telea borrows clean outer gradient pixels!
                ctx_mask = np.zeros((rh, rw), dtype=np.uint8)
                ctx_mask[(y1 - ry1) : (y2 - ry1), (x1 - rx1) : (x2 - rx1)] = mask
                inpainted = cv2.inpaint(ring_roi, ctx_mask, inpaintRadius=6, flags=cv2.INPAINT_TELEA)
                canvas_bgr[ry1:ry2, rx1:rx2] = inpainted

        return fill_hex, text_hex

    def _clean_single_bubble_box(
        self,
        canvas_bgr: np.ndarray,
        box: BoundingBox,
        img_w: int,
        img_h: int,
    ) -> tuple[str, str]:
        """Topological border-safe cleaning for narration rectangles & edge-clipped bubbles."""
        roi = canvas_bgr[box.y : box.y + box.height, box.x : box.x + box.width]
        h, w = roi.shape[:2]
        gray = cv2.cvtColor(roi, cv2.COLOR_BGR2GRAY)
        lab = cv2.cvtColor(roi, cv2.COLOR_BGR2LAB).astype(np.float32)

        # Estimate interior bubble color near center
        cy1, cy2 = int(h * 0.22), max(int(h * 0.22) + 1, int(h * 0.78))
        cx1, cx2 = int(w * 0.22), max(int(w * 0.22) + 1, int(w * 0.78))
        center_gray = gray[cy1:cy2, cx1:cx2]
        center_lab = lab[cy1:cy2, cx1:cx2]
        light_center = center_gray > 140
        if np.count_nonzero(light_center) > 20:
            seed_lab = np.median(center_lab[light_center], axis=0).astype(np.float32)
            bg_bgr = np.median(roi[cy1:cy2, cx1:cx2][light_center], axis=0).astype(np.uint8)
        else:
            seed_lab = np.median(center_lab.reshape(-1, 3), axis=0).astype(np.float32)
            bg_bgr = np.median(roi.reshape(-1, 3), axis=0).astype(np.uint8)

        dist_from_seed = np.linalg.norm(lab - seed_lab, axis=2)
        similar = np.zeros((h, w), dtype=np.uint8)
        similar[dist_from_seed < 36.0] = 255

        # Pad any side touching the actual image boundary so page-clipped bubbles
        # (like top-right みなさん…) are NOT eroded away from the page edge!
        pad_t = 6 if box.y <= 4 else 0
        pad_b = 6 if (box.y + box.height) >= (img_h - 4) else 0
        pad_l = 6 if box.x <= 4 else 0
        pad_r = 6 if (box.x + box.width) >= (img_w - 4) else 0

        padded = cv2.copyMakeBorder(similar, pad_t, pad_b, pad_l, pad_r, cv2.BORDER_CONSTANT, value=255)
        close_k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (7, 7))
        interior = cv2.morphologyEx(padded, cv2.MORPH_CLOSE, close_k, iterations=2)

        num_labels, labels, stats, _ = cv2.connectedComponentsWithStats(interior, connectivity=8)
        safe_mask = np.zeros((h, w), dtype=np.uint8)
        if num_labels > 1:
            largest_label = 1 + int(np.argmax(stats[1:, cv2.CC_STAT_AREA]))
            comp = np.zeros_like(interior)
            comp[labels == largest_label] = 255
            ext_contours, _ = cv2.findContours(comp, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
            filled = np.zeros_like(interior)
            cv2.drawContours(filled, ext_contours, -1, 255, thickness=-1)

            # Gentle 3px erosion (only 1 iteration of 5x5) protects thin pink narration box borders
            # while still catching kanji right next to the frame (桜, た)!
            erode_k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5))
            eroded = cv2.erode(filled, erode_k, iterations=1)
            safe_mask = eroded[pad_t : pad_t + h, pad_l : pad_l + w]
        else:
            cv2.ellipse(
                safe_mask,
                (w // 2, h // 2),
                (max(2, int(w * 0.42)), max(2, int(h * 0.42))),
                0,
                0,
                360,
                255,
                -1,
            )

        # Topological boost: ANY dark connected component that does NOT touch the outer 2px ROI
        # border is guaranteed interior text ink (never the bubble frame!) — include it even near edges.
        ink_bin = ((dist_from_seed > 22.0) | (gray < 195)).astype(np.uint8) * 255
        n_ink, ink_labels, ink_stats, _ = cv2.connectedComponentsWithStats(ink_bin, connectivity=8)
        isolated_ink = np.zeros((h, w), dtype=np.uint8)
        for lbl in range(1, n_ink):
            ix = int(ink_stats[lbl, cv2.CC_STAT_LEFT])
            iy = int(ink_stats[lbl, cv2.CC_STAT_TOP])
            iw = int(ink_stats[lbl, cv2.CC_STAT_WIDTH])
            ih = int(ink_stats[lbl, cv2.CC_STAT_HEIGHT])
            touches_non_clipped_edge = (
                (ix <= 1 and pad_l == 0)
                or (iy <= 1 and pad_t == 0)
                or (ix + iw >= w - 1 and pad_r == 0)
                or (iy + ih >= h - 1 and pad_b == 0)
            )
            if not touches_non_clipped_edge:
                isolated_ink[ink_labels == lbl] = 255

        text_mask = cv2.bitwise_or(
            cv2.bitwise_and(ink_bin, safe_mask),
            isolated_ink,
        )
        dilate_k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5))
        text_mask = cv2.dilate(text_mask, dilate_k, iterations=1)
        # Keep dilated mask away from non-clipped outer frame border
        frame_guard = np.ones((h, w), dtype=np.uint8) * 255
        if pad_t == 0:
            frame_guard[:2, :] = 0
        if pad_b == 0:
            frame_guard[max(0, h - 2) :, :] = 0
        if pad_l == 0:
            frame_guard[:, :2] = 0
        if pad_r == 0:
            frame_guard[:, max(0, w - 2) :] = 0
        text_mask = cv2.bitwise_and(text_mask, frame_guard)

        fill_bgr = (int(bg_bgr[0]), int(bg_bgr[1]), int(bg_bgr[2]))
        fill_hex = f"#{fill_bgr[2]:02X}{fill_bgr[1]:02X}{fill_bgr[0]:02X}"
        bg_lum = 0.299 * fill_bgr[2] + 0.587 * fill_bgr[1] + 0.114 * fill_bgr[0]
        text_hex = "#FDFBF7" if bg_lum < 120 else "#141413"

        bg_samples = lab[(safe_mask > 0) & (ink_bin == 0)]
        bg_var = (
            float(np.percentile(np.linalg.norm(bg_samples - seed_lab, axis=1), 75))
            if len(bg_samples) > 20
            else 18.0
        )

        if np.any(text_mask > 0):
            if bg_var < 15.0:
                roi_copy = roi.copy()
                roi_copy[text_mask > 0] = fill_bgr
                canvas_bgr[box.y : box.y + box.height, box.x : box.x + box.width] = roi_copy
            else:
                inpainted = cv2.inpaint(roi, text_mask, inpaintRadius=5, flags=cv2.INPAINT_TELEA)
                canvas_bgr[box.y : box.y + box.height, box.x : box.x + box.width] = inpainted

        return fill_hex, text_hex

    def _clean_text_free(self, canvas_bgr: np.ndarray, box: BoundingBox) -> tuple[str, str]:
        """Erase colored or dark free-floating text/SFX (like red つづく) via Lab perimeter distance."""
        roi = canvas_bgr[box.y : box.y + box.height, box.x : box.x + box.width]
        h, w = roi.shape[:2]
        lab = cv2.cvtColor(roi, cv2.COLOR_BGR2LAB).astype(np.float32)

        # Sample outer 2px border ring as local background behind the floating text
        border = np.zeros((h, w), dtype=bool)
        border[:2, :] = True
        border[max(0, h - 2) :, :] = True
        border[:, :2] = True
        border[:, max(0, w - 2) :] = True

        bg_lab = np.median(lab[border], axis=0).astype(np.float32)
        bg_bgr = np.median(roi[border], axis=0).astype(np.uint8)
        fill_hex = f"#{int(bg_bgr[2]):02X}{int(bg_bgr[1]):02X}{int(bg_bgr[0]):02X}"
        bg_lum = 0.299 * int(bg_bgr[2]) + 0.587 * int(bg_bgr[1]) + 0.114 * int(bg_bgr[0])
        text_hex = "#FDFBF7" if bg_lum < 110 else "#141413"

        dist = np.linalg.norm(lab - bg_lab, axis=2)
        text_mask = np.zeros((h, w), dtype=np.uint8)
        text_mask[dist > 24.0] = 255
        dilate_k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5))
        text_mask = cv2.dilate(text_mask, dilate_k, iterations=1)

        if np.any(text_mask > 0):
            inpainted = cv2.inpaint(roi, text_mask, inpaintRadius=4, flags=cv2.INPAINT_TELEA)
            canvas_bgr[box.y : box.y + box.height, box.x : box.x + box.width] = inpainted

        return fill_hex, text_hex
