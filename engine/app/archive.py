"""Chapter archive extractor supporting .cbz, .zip, and .pdf manga chapters."""

from __future__ import annotations

import base64
import io
import re
import zipfile
from dataclasses import dataclass

from PIL import Image

SUPPORTED_IMAGE_EXTS = (".png", ".jpg", ".jpeg", ".webp", ".bmp")
MAX_ARCHIVE_PAGES = 40


@dataclass(frozen=True)
class ExtractedPage:
    """Single extracted manga page ready for the reader queue."""

    filename: str
    data_url: str
    width: int
    height: int


def _natural_sort_key(text: str) -> list[int | str]:
    return [int(tok) if tok.isdigit() else tok.lower() for tok in re.split(r"(\d+)", text)]


def extract_chapter_archive(filename: str, raw_bytes: bytes) -> list[ExtractedPage]:
    """Extract ordered manga pages from a .cbz, .zip, or .pdf upload."""
    lower = filename.lower()
    if lower.endswith((".cbz", ".zip")):
        return _extract_zip(raw_bytes)
    if lower.endswith(".pdf"):
        return _extract_pdf(raw_bytes)
    raise ValueError("Unsupported archive type. Upload .cbz, .zip, or .pdf.")


def _encode_pil_png(img: Image.Image) -> tuple[str, int, int]:
    rgb = img.convert("RGB")
    buf = io.BytesIO()
    rgb.save(buf, format="PNG", optimize=True)
    b64 = base64.b64encode(buf.getvalue()).decode("ascii")
    return f"data:image/png;base64,{b64}", rgb.width, rgb.height


def _extract_zip(raw_bytes: bytes) -> list[ExtractedPage]:
    pages: list[ExtractedPage] = []
    with zipfile.ZipFile(io.BytesIO(raw_bytes)) as zf:
        names = [
            name
            for name in zf.namelist()
            if not name.endswith("/")
            and not name.startswith("__MACOSX/")
            and name.lower().endswith(SUPPORTED_IMAGE_EXTS)
        ]
        names.sort(key=_natural_sort_key)

        for name in names[:MAX_ARCHIVE_PAGES]:
            try:
                img_bytes = zf.read(name)
                with Image.open(io.BytesIO(img_bytes)) as img:
                    data_url, w, h = _encode_pil_png(img)
                short_name = name.rsplit("/", 1)[-1]
                pages.append(ExtractedPage(filename=short_name, data_url=data_url, width=w, height=h))
            except Exception:
                continue

    if not pages:
        raise ValueError("No valid manga images found inside the archive.")
    return pages


def _extract_pdf(raw_bytes: bytes) -> list[ExtractedPage]:
    try:
        import pypdfium2 as pdfium  # type: ignore
    except ImportError as exc:
        raise ValueError(
            "PDF import requires pypdfium2. Install with: pip install pypdfium2"
        ) from exc

    pages: list[ExtractedPage] = []
    doc = pdfium.PdfDocument(raw_bytes)
    try:
        count = min(len(doc), MAX_ARCHIVE_PAGES)
        for idx in range(count):
            page = doc[idx]
            bitmap = page.render(scale=2.0)
            pil_img = bitmap.to_pil()
            data_url, w, h = _encode_pil_png(pil_img)
            pages.append(
                ExtractedPage(
                    filename=f"page-{idx + 1:03d}.png",
                    data_url=data_url,
                    width=w,
                    height=h,
                )
            )
    finally:
        doc.close()

    if not pages:
        raise ValueError("PDF contained zero renderable pages.")
    return pages
