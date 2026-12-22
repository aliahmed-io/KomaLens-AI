"""Strict Pydantic v2 schemas for KomaLens-AI inference API."""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field

TargetLanguage = Literal["en", "ar", "fr", "es"]
TranslatorBackend = Literal["auto", "ollama", "nllb", "demo-cache"]
TextDirection = Literal["ltr", "rtl"]
BubbleKind = Literal["bubble", "text_free"]


class BoundingBox(BaseModel):
    """Pixel coordinates of a detected speech bubble or text region."""

    x: int = Field(..., ge=0, description="Left coordinate in source image pixels")
    y: int = Field(..., ge=0, description="Top coordinate in source image pixels")
    width: int = Field(..., gt=0, description="Width in source image pixels")
    height: int = Field(..., gt=0, description="Height in source image pixels")


class BubbleResult(BaseModel):
    """Single detected, OCR'd, and translated manga speech bubble or free-floating text."""

    id: str = Field(..., description="Stable bubble identifier (e.g. b-01)")
    reading_order: int = Field(..., ge=1, description="1-based authentic RTL top-to-bottom manga order")
    kind: BubbleKind = Field(default="bubble", description="Whether text is inside a speech bubble or floating free")
    bbox: BoundingBox
    original_ja: str = Field(..., description="Recognized Japanese text")
    translated_text: str = Field(..., description="Localized translation in target language")
    literal_note: str = Field(default="", description="Literal meaning or localization nuance note")
    ocr_confidence: float = Field(..., ge=0.0, le=1.0, description="OCR confidence score")
    direction: TextDirection = Field(default="ltr", description="Text layout direction (rtl for Arabic)")
    background_hex: str = Field(default="#FFFFFF", description="Sampled interior fill color of the bubble")
    text_color_hex: str = Field(default="#141413", description="High-contrast foreground ink color")
    is_vertical_source: bool = Field(default=True, description="Whether source Japanese text is vertical")


class PipelineTimings(BaseModel):
    """Per-stage latency measurements in milliseconds."""

    detect_ms: float = Field(..., ge=0.0)
    ocr_ms: float = Field(..., ge=0.0)
    inpaint_ms: float = Field(..., ge=0.0)
    translate_ms: float = Field(..., ge=0.0)
    total_ms: float = Field(..., ge=0.0)


class TranslatePageResponse(BaseModel):
    """Full response returned by POST /api/translate-page."""

    page_hash: str = Field(..., description="SHA-256 hash of input image bytes")
    target_lang: TargetLanguage
    backend_used: str = Field(..., description="Active translation backend used for this response")
    detector_used: str = Field(..., description="Active detector model/fallback used")
    ocr_used: str = Field(..., description="Active OCR engine used")
    cache_hit: bool = Field(default=False, description="True if served from SHA-256 memory/disk cache")
    image_width: int = Field(..., gt=0)
    image_height: int = Field(..., gt=0)
    cleaned_image_data_url: str = Field(
        ...,
        description="Base64 PNG data URL of the page with Japanese bubble text cleanly inpainted",
    )
    bubbles: list[BubbleResult]
    timings: PipelineTimings


class HealthResponse(BaseModel):
    """System status payload returned by GET /api/health."""

    status: Literal["ok", "degraded"]
    version: str
    device: Literal["cuda", "mps", "cpu"]
    models: dict[str, str]
    ollama_available: bool
    ollama_model: str
    cache_entries: int
    offline_ready: bool


class ExtractedPageSchema(BaseModel):
    """Single page extracted from a CBZ/ZIP/PDF manga chapter."""

    filename: str
    data_url: str
    width: int = Field(..., gt=0)
    height: int = Field(..., gt=0)


class ArchiveExtractResponse(BaseModel):
    """Response returned by POST /api/extract-archive."""

    archive_name: str
    page_count: int = Field(..., ge=1)
    pages: list[ExtractedPageSchema]
