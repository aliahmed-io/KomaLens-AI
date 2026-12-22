"""Unit & integration tests for the KomaLens-AI 4-stage pipeline and FastAPI server."""

from __future__ import annotations

from pathlib import Path
from unittest.mock import MagicMock

import cv2
import numpy as np
from fastapi.testclient import TestClient

from app.cache import TranslationCache
from app.main import app
from app.pipeline.detector import BubbleDetector
from app.pipeline.inpainter import BubbleInpainter
from app.pipeline.orchestrator import KomaLensPipeline, sort_manga_reading_order
from app.pipeline.translator import ContextTranslator
from app.schemas import BoundingBox


def _make_synthetic_manga_page() -> bytes:
    """Create a crisp 800x1100 manga page with dark panels and 4 white speech bubbles containing ink."""
    img = np.full((1100, 800, 3), 24, dtype=np.uint8)
    # Two panel frames with halftone gray artwork
    cv2.rectangle(img, (32, 32), (768, 520), (88, 88, 88), -1)
    cv2.rectangle(img, (32, 32), (768, 520), (12, 12, 12), 6)
    cv2.rectangle(img, (32, 556), (768, 1068), (74, 74, 74), -1)
    cv2.rectangle(img, (32, 556), (768, 1068), (12, 12, 12), 6)

    # 4 white speech bubbles with dark outlines and internal vertical-like ink strokes
    bubbles = [
        (600, 175, 110, 85),  # Top-right (reading order #1)
        (210, 210, 115, 85),  # Top-left  (reading order #2)
        (585, 725, 115, 90),  # Bot-right (reading order #3)
        (225, 760, 115, 90),  # Bot-left  (reading order #4)
    ]
    for cx, cy, rx, ry in bubbles:
        cv2.ellipse(img, (cx, cy), (rx, ry), 0, 0, 360, (255, 255, 255), -1)
        cv2.ellipse(img, (cx, cy), (rx, ry), 0, 0, 360, (15, 15, 15), 4)
        # Simulated vertical Japanese ink columns inside each bubble
        for dx in (-26, 0, 26):
            for dy in range(-36, 40, 18):
                cv2.rectangle(img, (cx + dx - 5, cy + dy - 5), (cx + dx + 5, cy + dy + 5), (18, 18, 18), -1)

    ok, buf = cv2.imencode(".png", img)
    assert ok
    return buf.tobytes()


def test_sort_manga_reading_order_rtl_top_to_bottom() -> None:
    top_left = BoundingBox(x=80, y=120, width=140, height=120)
    top_right = BoundingBox(x=540, y=100, width=140, height=120)
    bottom_left = BoundingBox(x=90, y=680, width=140, height=120)
    bottom_right = BoundingBox(x=520, y=660, width=140, height=120)

    ordered = sort_manga_reading_order([bottom_left, top_left, bottom_right, top_right])
    assert ordered == [top_right, top_left, bottom_right, bottom_left]


def test_opencv_detector_finds_all_speech_bubbles() -> None:
    raw = _make_synthetic_manga_page()
    bgr = cv2.imdecode(np.frombuffer(raw, dtype=np.uint8), cv2.IMREAD_COLOR)
    detector = BubbleDetector(prefer_hf=False)
    result = detector.detect(bgr)
    assert result.detector_name == "opencv:adaptive-bubble-v2"
    assert len(result.boxes) == 4


def test_inpainter_erases_interior_ink_while_preserving_border() -> None:
    raw = _make_synthetic_manga_page()
    bgr = cv2.imdecode(np.frombuffer(raw, dtype=np.uint8), cv2.IMREAD_COLOR)
    detector = BubbleDetector(prefer_hf=False)
    boxes = detector.detect(bgr).boxes
    assert boxes

    inpainter = BubbleInpainter()
    res = inpainter.clean_page(bgr, boxes)
    assert res.data_url.startswith("data:image/png;base64,")
    assert len(res.bubble_fills) == len(boxes)

    # Interior center of first bubble should be overwhelmingly bright after inpainting
    b0 = boxes[0]
    cx, cy = b0.x + b0.width // 2, b0.y + b0.height // 2
    patch = res.cleaned_bgr[cy - 20 : cy + 20, cx - 20 : cx + 20]
    assert float(np.mean(patch)) > 235.0


def test_context_translator_demo_cache_arabic_and_english() -> None:
    translator = ContextTranslator(ollama_url="http://127.0.0.1:1")
    lines = ["終電、もう行っちゃったよ…", "大丈夫。朝まで歩こう。"]

    en_out, en_backend = translator.translate_script(lines, target_lang="en", requested_backend="demo-cache")
    assert en_backend == "demo-cache"
    assert "last train" in en_out[0].translated_text.lower()
    assert en_out[0].literal_note != ""

    ar_out, ar_backend = translator.translate_script(lines, target_lang="ar", requested_backend="demo-cache")
    assert ar_backend == "demo-cache"
    assert "القطار" in ar_out[0].translated_text


def test_context_translator_ollama_mock_json_parsing() -> None:
    translator = ContextTranslator()
    mock_resp = MagicMock()
    mock_resp.status_code = 200
    mock_resp.json.return_value = {
        "response": '{"items": [{"translation": "Move!", "note": "Imperative"}, {"translation": "Got it!", "note": "Casual"}]}'
    }
    parsed = translator._parse_json_response(mock_resp.json()["response"], 2)
    assert parsed is not None
    assert parsed[0].translated_text == "Move!"
    assert parsed[1].translated_text == "Got it!"


def test_pipeline_cache_hit_on_second_call(tmp_path: Path) -> None:
    raw = _make_synthetic_manga_page()
    pipe = KomaLensPipeline(cache=TranslationCache(cache_dir=tmp_path))

    first = pipe.translate_page(raw, target_lang="ar", backend="demo-cache", page_hint="station")
    assert first.cache_hit is False
    assert len(first.bubbles) == 4
    assert all(b.direction == "rtl" for b in first.bubbles)

    second = pipe.translate_page(raw, target_lang="ar", backend="demo-cache", page_hint="station")
    assert second.cache_hit is True
    assert second.page_hash == first.page_hash


def test_fastapi_health_and_translate_endpoints() -> None:
    client = TestClient(app)

    health = client.get("/api/health")
    assert health.status_code == 200
    data = health.json()
    assert data["status"] == "ok"
    assert data["offline_ready"] is True

    raw = _make_synthetic_manga_page()
    resp = client.post(
        "/api/translate-page",
        files={"file": ("page-01-station.png", raw, "image/png")},
        data={"target_lang": "en", "backend": "demo-cache"},
    )
    assert resp.status_code == 200
    body = resp.json()
    assert len(body["bubbles"]) == 4
    assert body["bubbles"][0]["reading_order"] == 1
    assert body["timings"]["total_ms"] >= 0.0


def test_inpainter_preserves_colored_yellow_bubble_fill() -> None:
    """Yellow speech bubble with black ink must stay yellow, never turn into white blotches."""
    img = np.full((300, 300, 3), 245, dtype=np.uint8)
    # Draw yellow bubble (BGR: B=110, G=235, R=250) with black outline & dark text
    cv2.ellipse(img, (150, 150), (95, 110), 0, 0, 360, (110, 235, 250), -1)
    cv2.ellipse(img, (150, 150), (95, 110), 0, 0, 360, (20, 20, 20), 4)
    cv2.rectangle(img, (130, 90), (170, 210), (15, 15, 15), -1)

    inpainter = BubbleInpainter()
    res = inpainter.clean_page(img, [BoundingBox(x=45, y=30, width=210, height=240)], kinds=["bubble"])
    center_bgr = res.cleaned_bgr[150, 150]
    # Center where black text stood must be restored to YELLOW (low B, high G, high R), NOT white!
    assert int(center_bgr[2]) > 220  # R
    assert int(center_bgr[1]) > 200  # G
    assert int(center_bgr[0]) < 150  # B (white would be > 230!)


def test_translator_strips_verbose_mymemory_dictionary_gloss() -> None:
    raw = "/(INT) UH-HUH/SOUND INDICATING AGREEMENT/GRUNTING OR GROANING SOUND/"
    cleaned = ContextTranslator._clean_punctuation(raw)
    assert "SOUND INDICATING" not in cleaned
    assert "/" not in cleaned
    assert len(cleaned) <= 20


def test_ocr_cleaner_and_stammer_normalization() -> None:
    from app.pipeline.ocr import MangaOcrEngine
    from app.pipeline.orchestrator import _contains_japanese

    assert MangaOcrEngine._clean_ocr_text("「先生") == "先生"
    assert MangaOcrEngine._clean_ocr_text("「執事とお嬢様」") == "「執事とお嬢様」"
    assert ContextTranslator._normalize_ja_stammer("さ さっきのお節介焼き…!!") == "さっきのお節介焼き…!!"
    assert ContextTranslator._lookup_short_interjection("——わあ！", "en") == "Whoa!"
    assert ContextTranslator._lookup_short_interjection("ワ", "en") == "Wa-"
    assert ContextTranslator._lookup_short_interjection("ドモ：", "en") == "Th-thanks..."
    assert ContextTranslator._lookup_short_interjection("つづく", "en") == "To be continued"
    assert _contains_japanese("HAPPY") is False
    assert _contains_japanese("HARPY") is False
    assert _contains_japanese("合格") is True


def test_character_glossary_parse_and_protection() -> None:
    glossary_text = "晴山空 = Sora Harayama (he/him)\n雨宮静久 -> Shizuku Amamiya"
    parsed = ContextTranslator.parse_glossary(glossary_text)
    assert len(parsed) == 2
    assert parsed[0] == ("晴山空", "Sora Harayama", "he/him")
    assert parsed[1] == ("雨宮静久", "Shizuku Amamiya", "")

    protected, maps = ContextTranslator._protect_glossary_terms(
        ["俺は晴山空だ！", "雨宮静久さん…だっけ？"], parsed
    )
    assert "KLNAME" in protected[0]
    assert "晴山空" not in protected[0]

    from app.pipeline.translator import TranslatedLine

    restored = ContextTranslator._restore_glossary_terms(
        [
            TranslatedLine(translated_text=f"I am {protected[0].replace('俺は', '').replace('だ！', '')}!", literal_note=""),
            TranslatedLine(translated_text=f"{protected[1].replace('さん…だっけ？', '')}... right?", literal_note=""),
        ],
        maps,
    )
    assert "Sora Harayama" in restored[0].translated_text
    assert "Shizuku Amamiya" in restored[1].translated_text


def test_extract_cbz_archive_natural_page_order() -> None:
    import io
    import zipfile

    page_bytes = _make_synthetic_manga_page()
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as zf:
        zf.writestr("ch01/page_10.png", page_bytes)
        zf.writestr("ch01/page_2.png", page_bytes)
        zf.writestr("ch01/page_1.png", page_bytes)

    client = TestClient(app)
    resp = client.post(
        "/api/extract-archive",
        files={"file": ("chapter-01.cbz", buf.getvalue(), "application/zip")},
    )
    assert resp.status_code == 200
    body = resp.json()
    assert body["page_count"] == 3
    assert [p["filename"] for p in body["pages"]] == ["page_1.png", "page_2.png", "page_10.png"]
    assert body["pages"][0]["data_url"].startswith("data:image/png;base64,")



