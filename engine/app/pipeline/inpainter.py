"""Stage 3: Color-aware speech-bubble & free-text inpainter.

Inspired by `ogkalu2/comic-translate` and `zyddnys/manga-image-translator`:
1. **CIE Lab background sampling:** Samples the true dominant bubble color from
   the interior ring in Lab space (so yellow, pink, blue, cream, and dark bubbles
   are restored to their EXACT color — never turned into white blotches!).
2. **Variance-guided cleaning:**
   - Low variance (solid white/yellow/pink/dark bubble): spotless flat fill with
     the exact sampled RGB color.
   - High variance (radial burst thought bubbles, gradients, `text_free` over art):
     tight stroke-only OpenCV Telea inpainting preserving background linework!
3. **Hole-filled safe mask:** Fills internal holes caused by dense kanji strokes
   before eroding so zero residual Japanese characters remain.
4. **Adaptive foreground contrast:** Computes high-contrast `text_color_hex`
   (sumi ink on light/colored bubbles, crisp ivory ink on dark bubbles).
"""

from __future__ import annotations

import base64
from dataclasses import dataclass, field
from typing import Sequence

import cv2
import numpy as np

from app.schemas import BoundingBox, BubbleKind


@dataclass(frozen=True)
class InpaintResult:
    """Cleaned BGR image, base64 PNG data URL, fill hexes, and foreground ink hexes."""

    cleaned_bgr: np.ndarray
    data_url: str
    bubble_fills: list[str]
    text_colors: list[str] = field(default_factory=list)


class BubbleInpainter:
    """Color-aware inpainter preserving colored bubbles, burst lines, and borders."""

    def clean_page(
        self,
        image_bgr: np.ndarray,
        boxes: list[BoundingBox],
        kinds: Sequence[BubbleKind] | None = None,
    ) -> InpaintResult:
        """Clean all detected bubbles/text regions and encode the cleaned page as PNG."""
        cleaned = image_bgr.copy()
        bubble_fills: list[str] = []
        text_colors: list[str] = []

        for idx, box in enumerate(boxes):
            kind: BubbleKind = kinds[idx] if (kinds and idx < len(kinds)) else "bubble"
            fill_hex, text_hex = self._inpaint_region(cleaned, box, kind)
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

    def _inpaint_region(
        self, canvas_bgr: np.ndarray, box: BoundingBox, kind: BubbleKind
    ) -> tuple[str, str]:
        roi = canvas_bgr[box.y : box.y + box.height, box.x : box.x + box.width]
        h, w = roi.shape[:2]
        if h < 10 or w < 10:
            return "#FFFFFF", "#141413"

        gray = cv2.cvtColor(roi, cv2.COLOR_BGR2GRAY)
        lab = cv2.cvtColor(roi, cv2.COLOR_BGR2LAB).astype(np.float32)

        # Build safe interior region mask
        safe_mask = self._build_safe_mask(gray, lab, h, w, kind)

        # Sample dominant TRUE background color in CIE Lab from non-dark interior pixels
        interior_mask = safe_mask > 0
        if not np.any(interior_mask):
            return "#FFFFFF", "#141413"

        # Exclude very dark ink strokes when estimating bubble fill color (unless bubble itself is dark)
        bright_interior = interior_mask & (gray > 140)
        sample_mask = bright_interior if np.count_nonzero(bright_interior) > 40 else interior_mask
        sample_bgr = roi[sample_mask]
        sample_lab = lab[sample_mask]

        # Median BGR/Lab rejects ink outliers & white text halos around colored bubbles
        bg_bgr = np.median(sample_bgr, axis=0).astype(np.uint8)
        bg_lab = np.median(sample_lab, axis=0).astype(np.float32)

        # Calculate background color variance (low = solid white/yellow/pink, high = art/burst/gradient)
        color_dist = np.linalg.norm(sample_lab - bg_lab, axis=1)
        bg_variance = float(np.percentile(color_dist, 75))

        fill_bgr = (int(bg_bgr[0]), int(bg_bgr[1]), int(bg_bgr[2]))
        fill_hex = f"#{fill_bgr[2]:02X}{fill_bgr[1]:02X}{fill_bgr[0]:02X}"

        # Luminance of sampled background determines dark vs light text ink
        bg_lum = 0.299 * fill_bgr[2] + 0.587 * fill_bgr[1] + 0.114 * fill_bgr[0]
        text_hex = "#FDFBF7" if bg_lum < 120 else "#141413"

        # Text mask via CIE Lab color distance from true bubble background (catches white outlines AND black kanji!)
        full_dist = np.linalg.norm(lab - bg_lab, axis=2)
        text_mask = np.zeros((h, w), dtype=np.uint8)

        if kind == "text_free":
            # Free-floating SFX/text: strictly target high-contrast ink strokes so background art survives
            is_dark_ink = gray < 115
            text_mask[is_dark_ink & interior_mask] = 255
            dilate_k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (3, 3))
            text_mask = cv2.dilate(text_mask, dilate_k, iterations=1)
            text_mask = cv2.bitwise_and(text_mask, safe_mask)
            if np.any(text_mask > 0):
                inpainted = cv2.inpaint(roi, text_mask, inpaintRadius=3, flags=cv2.INPAINT_TELEA)
                canvas_bgr[box.y : box.y + box.height, box.x : box.x + box.width] = inpainted
            return fill_hex, "#141413"

        # Enclosed speech bubble: detect dark ink AND any color differing strongly from bg_lab
        # For colored bubbles (e.g. yellow), distance catches BOTH black kanji AND white text halos!
        dist_thresh = 24.0 if bg_variance < 12.0 else 32.0
        text_mask[(full_dist > dist_thresh) & interior_mask] = 255
        if bg_lum >= 120:
            text_mask[(gray < 195) & interior_mask] = 255

        dilate_k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5))
        text_mask = cv2.dilate(text_mask, dilate_k, iterations=1)
        text_mask = cv2.bitwise_and(text_mask, safe_mask)

        if np.any(text_mask > 0):
            if bg_variance < 15.0:
                # Solid bubble (white, cream, yellow, pink, blue, dark): spotless flat fill with true bubble color!
                roi_copy = roi.copy()
                roi_copy[text_mask > 0] = fill_bgr
                canvas_bgr[box.y : box.y + box.height, box.x : box.x + box.width] = roi_copy
            else:
                # High-variance radial burst / gradient bubble: Telea inpainting strictly on text strokes
                inpainted = cv2.inpaint(roi, text_mask, inpaintRadius=4, flags=cv2.INPAINT_TELEA)
                canvas_bgr[box.y : box.y + box.height, box.x : box.x + box.width] = inpainted

        return fill_hex, text_hex

    @staticmethod
    def _build_safe_mask(
        gray: np.ndarray,
        lab: np.ndarray,
        h: int,
        w: int,
        kind: BubbleKind,
    ) -> np.ndarray:
        if kind == "text_free":
            mask = np.zeros((h, w), dtype=np.uint8)
            pad_x = max(2, int(w * 0.04))
            pad_y = max(2, int(h * 0.04))
            mask[pad_y : max(pad_y + 1, h - pad_y), pad_x : max(pad_x + 1, w - pad_x)] = 255
            return mask

        # Estimate interior color near center to build a color-aware bubble silhouette
        # (works on WHITE bubbles, YELLOW bubbles, PINK bubbles, etc.)
        cy1, cy2 = int(h * 0.25), max(int(h * 0.25) + 1, int(h * 0.75))
        cx1, cx2 = int(w * 0.25), max(int(w * 0.25) + 1, int(w * 0.75))
        center_gray = gray[cy1:cy2, cx1:cx2]
        center_lab = lab[cy1:cy2, cx1:cx2]

        light_center = center_gray > 140
        if np.count_nonzero(light_center) > 20:
            seed_lab = np.median(center_lab[light_center], axis=0).astype(np.float32)
        else:
            seed_lab = np.median(center_lab.reshape(-1, 3), axis=0).astype(np.float32)

        dist_from_seed = np.linalg.norm(lab - seed_lab, axis=2)
        similar_mask = np.zeros((h, w), dtype=np.uint8)
        similar_mask[dist_from_seed < 36.0] = 255

        # Bridge thin kanji strokes to form the complete bubble interior silhouette
        close_k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (7, 7))
        interior = cv2.morphologyEx(similar_mask, cv2.MORPH_CLOSE, close_k, iterations=2)

        num_labels, labels, stats, _ = cv2.connectedComponentsWithStats(interior, connectivity=8)
        if num_labels > 1:
            largest_label = 1 + int(np.argmax(stats[1:, cv2.CC_STAT_AREA]))
            comp_mask = np.zeros((h, w), dtype=np.uint8)
            comp_mask[labels == largest_label] = 255

            # Fill ALL internal holes caused by dense kanji strokes before eroding
            ext_contours, _ = cv2.findContours(
                comp_mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE
            )
            filled_mask = np.zeros((h, w), dtype=np.uint8)
            cv2.drawContours(filled_mask, ext_contours, -1, 255, thickness=-1)

            # Reject mask leaking all the way across the ROI (borderless radial thought bubble)
            coverage = float(np.count_nonzero(filled_mask)) / float(h * w)
            if coverage <= 0.90:
                erode_k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (7, 7))
                return cv2.erode(filled_mask, erode_k, iterations=1)

        # Conservative inset ellipse for borderless / radial burst thought bubbles
        fallback = np.zeros((h, w), dtype=np.uint8)
        cv2.ellipse(
            fallback,
            (w // 2, h // 2),
            (max(2, int(w * 0.40)), max(2, int(h * 0.40))),
            0,
            0,
            360,
            255,
            -1,
        )
        return fallback
