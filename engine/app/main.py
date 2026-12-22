"""KomaLens-AI Local FastAPI Inference Server."""

from __future__ import annotations

from typing import Literal

from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware

from app.archive import extract_chapter_archive
from app.pipeline.orchestrator import KomaLensPipeline
from app.schemas import (
    ArchiveExtractResponse,
    ExtractedPageSchema,
    HealthResponse,
    TargetLanguage,
    TranslatePageResponse,
    TranslatorBackend,
)

APP_VERSION = "1.1.0"

app = FastAPI(
    title="KomaLens-AI Local Inference Engine",
    version=APP_VERSION,
    description="100% free, local-first live manga & comic translation pipeline.",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["GET", "POST", "DELETE", "OPTIONS"],
    allow_headers=["*"],
)

pipeline = KomaLensPipeline()


def _detect_device() -> Literal["cuda", "mps", "cpu"]:
    try:
        import torch  # type: ignore

        if torch.cuda.is_available():
            return "cuda"
        if hasattr(torch.backends, "mps") and torch.backends.mps.is_available():
            return "mps"
    except Exception:
        pass
    return "cpu"


@app.get("/api/health", response_model=HealthResponse)
def health_check() -> HealthResponse:
    """Report loaded models, active translator backend, and CPU/GPU status."""
    ollama_ok = pipeline.translator.is_ollama_available()
    active_translator = (
        f"ollama:{pipeline.translator.ollama_model}" if ollama_ok else "demo-cache (offline-ready)"
    )
    return HealthResponse(
        status="ok",
        version=APP_VERSION,
        device=_detect_device(),
        models={
            "detector": pipeline.detector.active_name,
            "ocr": pipeline.ocr_engine.active_name,
            "inpainter": "opencv:lab-dualbox-v3",
            "translator": active_translator,
        },
        ollama_available=ollama_ok,
        ollama_model=pipeline.translator.ollama_model,
        cache_entries=pipeline.cache.count(),
        offline_ready=True,
    )


@app.post("/api/translate-page", response_model=TranslatePageResponse)
async def translate_page(
    file: UploadFile = File(..., description="Manga page image (PNG/JPEG/WebP)"),
    target_lang: TargetLanguage = Form(default="en"),
    backend: TranslatorBackend = Form(default="auto"),
    page_hint: str | None = Form(default=None),
    bypass_cache: bool = Form(default=False),
    glossary: str | None = Form(default=None),
) -> TranslatePageResponse:
    """Detect bubbles, OCR Japanese text, inpaint bubbles, and translate page contextually."""
    image_bytes = await file.read()
    if not image_bytes:
        raise HTTPException(status_code=400, detail="Uploaded image file is empty.")
    if len(image_bytes) > 25 * 1024 * 1024:
        raise HTTPException(status_code=413, detail="Image exceeds 25 MB limit.")

    hint = page_hint or file.filename
    try:
        return pipeline.translate_page(
            image_bytes=image_bytes,
            target_lang=target_lang,
            backend=backend,
            page_hint=hint,
            bypass_cache=bypass_cache,
            glossary=glossary,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/extract-archive", response_model=ArchiveExtractResponse)
async def extract_archive(
    file: UploadFile = File(..., description="Manga chapter archive (.cbz, .zip, or .pdf)"),
) -> ArchiveExtractResponse:
    """Extract ordered manga page images from a .cbz, .zip, or .pdf chapter archive."""
    raw = await file.read()
    if not raw:
        raise HTTPException(status_code=400, detail="Uploaded archive is empty.")
    if len(raw) > 120 * 1024 * 1024:
        raise HTTPException(status_code=413, detail="Archive exceeds 120 MB limit.")

    filename = file.filename or "chapter.cbz"
    try:
        extracted = extract_chapter_archive(filename, raw)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    return ArchiveExtractResponse(
        archive_name=filename,
        page_count=len(extracted),
        pages=[
            ExtractedPageSchema(
                filename=p.filename,
                data_url=p.data_url,
                width=p.width,
                height=p.height,
            )
            for p in extracted
        ],
    )


@app.delete("/api/cache")
def clear_cache() -> dict[str, str]:
    """Clear in-memory and disk SHA-256 translation cache."""
    pipeline.cache.clear()
    return {"status": "cleared"}
