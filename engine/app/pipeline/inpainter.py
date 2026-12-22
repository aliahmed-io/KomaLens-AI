"""Stage 3: Speech-bubble text eraser / inpainter.

Uses exact interior contour erosion + OpenCV Telea inpainting to cleanly erase
original Japanese ink inside each speech bubble while keeping black bubble
outlines, tails, and surrounding screentone razor-sharp.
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
    """Erases text strokes inside speech bubbles while preserving exact outlines."""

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
        if h < 10 or w < 10:
            return "#FFFFFF"

        gray = cv2.cvtColor(roi, cv2.COLOR_BGR2GRAY)

        # Close text strokes to reconstruct the exact solid interior silhouette of THIS bubble
        _, bright = cv2.threshold(gray, 215, 255, cv2.THRESH_BINARY)
        close_k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (9, 9))
        interior = cv2.morphologyEx(bright, cv2.MORPH_CLOSE, close_k, iterations=2)

        # Keep only the largest connected bright component (the bubble interior itself)
        num_labels, labels, stats, _ = cv2.connectedComponentsWithStats(interior, connectivity=8)
        safe_mask = np.zeros((h, w), dtype=np.uint8)
        if num_labels > 1:
            largest_label = 1 + int(np.argmax(stats[1:, cv2.CC_STAT_AREA]))
            safe_mask[labels == largest_label] = 255
            # Erode inward by 5px so the black speech-bubble outline & tail seam are 100% untouched
            erode_k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (11, 11))
            safe_mask = cv2.erode(safe_mask, erode_k, iterations=1)
        else:
            # Fallback to conservative inset ellipse for dark/colored text boxes
            cv2.ellipse(
                safe_mask,
                (w // 2, h // 2),
                (max(2, int(w * 0.38)), max(2, int(h * 0.38))),
                0,
                0,
                360,
                255,
                -1,
            )

        # Sample dominant interior paper color
        bright_pixels = roi[(gray > 210) & (safe_mask > 0)]
        if len(bright_pixels) > 0:
            median_bgr = np.median(bright_pixels, axis=0).astype(int)
            fill_bgr = (int(median_bgr[0]), int(median_bgr[1]), int(median_bgr[2]))
            fill_hex = f"#{fill_bgr[2]:02X}{fill_bgr[1]:02X}{fill_bgr[0]:02X}"
        else:
            fill_bgr = (255, 255, 255)
            fill_hex = "#FFFFFF"

        # Identify dark Japanese ink strictly inside the eroded safe interior
        text_mask = np.zeros((h, w), dtype=np.uint8)
        text_mask[(gray < 205) & (safe_mask > 0)] = 255

        dilate_k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5))
        text_mask = cv2.dilate(text_mask, dilate_k, iterations=1)
        text_mask = cv2.bitwise_and(text_mask, safe_mask)

        if np.any(text_mask > 0):
            # If the bubble interior is clean white/solid paper, direct fill + Telea blend is spotless
            if len(bright_pixels) > 0 and float(np.std(bright_pixels)) < 18.0:
                roi_copy = roi.copy()
                roi_copy[text_mask > 0] = fill_bgr
                canvas_bgr[box.y : box.y + box.height, box.x : box.x + box.width] = roi_copy
            else:
                inpainted = cv2.inpaint(roi, text_mask, inpaintRadius=4, flags=cv2.INPAINT_TELEA)
                canvas_bgr[box.y : box.y + box.height, box.x : box.x + box.width] = inpainted

        return fill_hex
