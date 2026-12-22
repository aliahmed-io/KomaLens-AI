"""Stage 3: Speech-bubble text eraser / inpainter.

Uses exact exterior contour hole-filling + gentle interior erosion + OpenCV
inpainting to erase ALL Japanese ink (including dense kanji, furigana, and
punctuation) inside each speech bubble while keeping black bubble outlines,
tails, and surrounding screentone razor-sharp.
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

        # Threshold bright bubble paper interior; close small gaps along ink near the rim
        _, bright = cv2.threshold(gray, 205, 255, cv2.THRESH_BINARY)
        close_k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (7, 7))
        interior = cv2.morphologyEx(bright, cv2.MORPH_CLOSE, close_k, iterations=2)

        # Keep only the largest connected bright component (the speech bubble itself)
        num_labels, labels, stats, _ = cv2.connectedComponentsWithStats(interior, connectivity=8)
        safe_mask = np.zeros((h, w), dtype=np.uint8)
        if num_labels > 1:
            largest_label = 1 + int(np.argmax(stats[1:, cv2.CC_STAT_AREA]))
            comp_mask = np.zeros((h, w), dtype=np.uint8)
            comp_mask[labels == largest_label] = 255

            # CRITICAL FIX: Fill ALL internal holes caused by thick/dense kanji strokes
            # before eroding, so erosion never expands a protective ring around leftover kanji!
            ext_contours, _ = cv2.findContours(
                comp_mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE
            )
            filled_mask = np.zeros((h, w), dtype=np.uint8)
            cv2.drawContours(filled_mask, ext_contours, -1, 255, thickness=-1)

            # Gentle inward erosion (3px) keeps the black speech-bubble border razor-sharp
            # while still covering every single stroke of Japanese ink inside the bubble
            erode_k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (7, 7))
            safe_mask = cv2.erode(filled_mask, erode_k, iterations=1)
        else:
            # Fallback to conservative inset ellipse for dark/colored text boxes
            cv2.ellipse(
                safe_mask,
                (w // 2, h // 2),
                (max(2, int(w * 0.40)), max(2, int(h * 0.40))),
                0,
                0,
                360,
                255,
                -1,
            )

        # Sample dominant bright interior paper color
        bright_pixels = roi[(gray > 220) & (safe_mask > 0)]
        if len(bright_pixels) == 0:
            bright_pixels = roi[(gray > 195) & (safe_mask > 0)]

        if len(bright_pixels) > 0:
            median_bgr = np.median(bright_pixels, axis=0).astype(int)
            fill_bgr = (int(median_bgr[0]), int(median_bgr[1]), int(median_bgr[2]))
            fill_hex = f"#{fill_bgr[2]:02X}{fill_bgr[1]:02X}{fill_bgr[0]:02X}"
        else:
            fill_bgr = (255, 255, 255)
            fill_hex = "#FFFFFF"

        # Identify ALL non-paper ink pixels strictly inside the hole-filled safe interior
        text_mask = np.zeros((h, w), dtype=np.uint8)
        text_mask[(gray < 222) & (safe_mask > 0)] = 255

        # Dilate slightly to catch anti-aliased gray halos around dark Japanese strokes
        dilate_k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5))
        text_mask = cv2.dilate(text_mask, dilate_k, iterations=1)
        text_mask = cv2.bitwise_and(text_mask, safe_mask)

        if np.any(text_mask > 0):
            # Solid/clean white or cream bubbles get spotless flat fill with zero smudge artifacts
            if len(bright_pixels) > 0 and float(np.std(bright_pixels)) < 22.0:
                roi_copy = roi.copy()
                roi_copy[text_mask > 0] = fill_bgr
                canvas_bgr[box.y : box.y + box.height, box.x : box.x + box.width] = roi_copy
            else:
                inpainted = cv2.inpaint(roi, text_mask, inpaintRadius=5, flags=cv2.INPAINT_TELEA)
                canvas_bgr[box.y : box.y + box.height, box.x : box.x + box.width] = inpainted

        return fill_hex
