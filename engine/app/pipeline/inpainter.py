"""Stage 3: Speech-bubble text eraser / inpainter.

Uses OpenCV adaptive interior masking + `cv2.inpaint` (Telea) to cleanly erase
original Japanese ink inside each speech bubble while preserving crisp black
bubble outlines and surrounding panel screentone.
"""

from __future__ import annotations

import base64
from dataclasses import dataclass

import cv2
import numpy as np

from app.schemas import BoundingBox


@dataclass(frozen=True)
class InpaintResult:
    """Cleaned BGR image, base64 data URL, and sampled interior fill hex per bubble."""

    cleaned_bgr: np.ndarray
    data_url: str
    bubble_fills: list[str]


class BubbleInpainter:
    """Erases text strokes inside speech bubbles while preserving outlines."""

    def clean_page(self, image_bgr: np.ndarray, boxes: list[BoundingBox]) -> InpaintResult:
        """Inpaint all detected bubbles and encode the cleaned page as a PNG data URL."""
        cleaned = image_bgr.copy()
        bubble_fills: list[str] = []

        for box in boxes:
            fill_hex = self._inpaint_single_bubble(cleaned, box)
            bubble_fills.append(fill_hex)

        ok, encoded = cv2.imencode(".png", cleaned)
        if not ok:
            raise RuntimeError("Failed to encode cleaned manga page as PNG")
        b64 = base64.b64encode(encoded.tobytes()).decode("ascii")
        return InpaintResult(
            cleaned_bgr=cleaned,
            data_url=f"data:image/png;base64,{b64}",
            bubble_fills=bubble_fills,
        )

    def _inpaint_single_bubble(self, canvas_bgr: np.ndarray, box: BoundingBox) -> str:
        roi = canvas_bgr[box.y : box.y + box.height, box.x : box.x + box.width]
        h, w = roi.shape[:2]
        if h < 8 or w < 8:
            return "#FFFFFF"

        gray = cv2.cvtColor(roi, cv2.COLOR_BGR2GRAY)

        # Build an elliptical interior safe-zone mask so we never damage the bubble's black border
        safe_mask = np.zeros((h, w), dtype=np.uint8)
        center = (w // 2, h // 2)
        axes = (max(2, int(w * 0.41)), max(2, int(h * 0.41)))
        cv2.ellipse(safe_mask, center, axes, 0, 0, 360, 255, -1)

        # Sample dominant bright interior color
        bright_pixels = roi[(gray > 210) & (safe_mask > 0)]
        if len(bright_pixels) > 0:
            median_bgr = np.median(bright_pixels, axis=0).astype(int)
            fill_hex = f"#{median_bgr[2]:02X}{median_bgr[1]:02X}{median_bgr[0]:02X}"
        else:
            fill_hex = "#FFFFFF"

        # Identify dark ink text pixels strictly inside the safe interior
        text_mask = np.zeros((h, w), dtype=np.uint8)
        text_mask[(gray < 195) & (safe_mask > 0)] = 255

        # Dilate slightly to catch anti-aliased glyph edges
        dilate_kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5))
        text_mask = cv2.dilate(text_mask, dilate_kernel, iterations=1)
        text_mask = cv2.bitwise_and(text_mask, safe_mask)

        if np.any(text_mask > 0):
            inpainted = cv2.inpaint(roi, text_mask, inpaintRadius=4, flags=cv2.INPAINT_TELEA)
            canvas_bgr[box.y : box.y + box.height, box.x : box.x + box.width] = inpainted

        return fill_hex
