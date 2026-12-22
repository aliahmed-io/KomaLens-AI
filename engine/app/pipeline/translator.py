"""Stage 4: Context-aware Japanese -> EN / AR / FR / ES translator.

Backends (100% free, zero paid API keys):
1. `ollama` — Local Ollama server (default: `qwen2.5:7b`)
2. `deep-translator` — Free zero-key neural translation for arbitrary real Japanese manga pages
3. `nllb` — Local Hugging Face `facebook/nllb-200-distilled-600M` (optional offline)
4. `demo-cache` — Instant offline curated localization dictionary
"""

from __future__ import annotations

import json
import os
import re
from dataclasses import dataclass
from typing import Any

import httpx

from app.pipeline.demo_data import CURATED_BY_JA
from app.schemas import TargetLanguage, TranslatorBackend

LANGUAGE_NAMES: dict[TargetLanguage, str] = {
    "en": "English",
    "ar": "Arabic (natural modern standard Arabic for comics, RTL)",
    "fr": "French",
    "es": "Spanish",
}

NLLB_LANG_CODES: dict[TargetLanguage, str] = {
    "en": "eng_Latn",
    "ar": "arb_Arab",
    "fr": "fra_Latn",
    "es": "spa_Latn",
}


@dataclass(frozen=True)
class TranslatedLine:
    """Localized translation plus brief literal/nuance note."""

    translated_text: str
    literal_note: str


class ContextTranslator:
    """Context-aware manga dialogue translator with automatic free fallback chain."""

    def __init__(
        self,
        ollama_url: str | None = None,
        ollama_model: str | None = None,
    ) -> None:
        self.ollama_url = (ollama_url or os.getenv("KOMALENS_OLLAMA_URL", "http://127.0.0.1:11434")).rstrip("/")
        self.ollama_model = ollama_model or os.getenv("KOMALENS_OLLAMA_MODEL", "qwen2.5:7b")
        self._nllb_pipeline: Any = None
        self._nllb_attempted = False

    def is_ollama_available(self) -> bool:
        """Check whether a local Ollama server is reachable."""
        try:
            with httpx.Client(timeout=0.8) as client:
                resp = client.get(f"{self.ollama_url}/api/tags")
                return resp.status_code == 200
        except Exception:
            return False

    def translate_script(
        self,
        ja_lines: list[str],
        target_lang: TargetLanguage,
        requested_backend: TranslatorBackend = "auto",
    ) -> tuple[list[TranslatedLine], str]:
        """Translate a full page's dialogue lines."""
        if not ja_lines:
            return [], "noop"

        if requested_backend == "demo-cache":
            return self._translate_demo_cache(ja_lines, target_lang), "demo-cache"

        if requested_backend in ("auto", "ollama"):
            ollama_result = self._try_translate_ollama(ja_lines, target_lang)
            if ollama_result is not None:
                return ollama_result, f"ollama:{self.ollama_model}"

        if requested_backend in ("auto", "nllb"):
            nllb_result = self._try_translate_nllb(ja_lines, target_lang)
            if nllb_result is not None:
                return nllb_result, "nllb:facebook/nllb-200-distilled-600M"

        # Free zero-key neural translator for arbitrary real Japanese manga pages
        if requested_backend in ("auto", "ollama"):
            free_result = self._try_translate_free(ja_lines, target_lang)
            if free_result is not None:
                return free_result, "free-neural:ja-to-" + target_lang

        return self._translate_demo_cache(ja_lines, target_lang), "demo-cache"

    def _try_translate_free(
        self, ja_lines: list[str], target_lang: TargetLanguage
    ) -> list[TranslatedLine] | None:
        """Translate all bubbles on the page in a single batched zero-key request."""
        try:
            # Join all bubbles with a unique newline separator so 20 bubbles = 1 request
            cleaned_lines = [line.strip() or "…" for line in ja_lines]
            joined = "\n".join(cleaned_lines)

            with httpx.Client(timeout=15.0) as client:
                resp = client.get(
                    "https://translate.googleapis.com/translate_a/single",
                    params={
                        "client": "gtx",
                        "sl": "ja",
                        "tl": target_lang,
                        "dt": "t",
                        "q": joined,
                    },
                )
                if resp.status_code != 200:
                    return None
                payload = resp.json()
                full_translated = "".join(
                    str(seg[0]) for seg in payload[0] if isinstance(seg, list) and seg and seg[0]
                )

            split_lines = [ln.strip() for ln in full_translated.split("\n")]
            results: list[TranslatedLine] = []
            for idx, orig in enumerate(cleaned_lines):
                tr = split_lines[idx] if idx < len(split_lines) and split_lines[idx] else orig
                # Clean spaced punctuation artifacts like "! !" -> "!!" or "? !" -> "?!"
                tr = re.sub(r"\s+([!?.,:;])", r"\1", tr)
                tr = re.sub(r"([!?])\s+([!?])", r"\1\2", tr)
                results.append(
                    TranslatedLine(
                        translated_text=tr,
                        literal_note=f"Live neural translation from manga-ocr: {orig}",
                    )
                )
            return results
        except Exception:
            return None

    def _try_translate_ollama(
        self, ja_lines: list[str], target_lang: TargetLanguage
    ) -> list[TranslatedLine] | None:
        numbered = "\n".join(f"{i + 1}. {line}" for i, line in enumerate(ja_lines))
        lang_desc = LANGUAGE_NAMES[target_lang]
        prompt = (
            "You are a professional manga letterer and literary translator.\n"
            f"Translate this sequential manga page dialogue from Japanese into concise, punchy {lang_desc} "
            "that fits inside speech bubbles while preserving pronouns and tone across panels.\n"
            'Return ONLY valid JSON: {"items": [{"translation": "...", "note": "short literal nuance"}]}\n'
            f"Dialogue lines ({len(ja_lines)} total, in reading order):\n{numbered}"
        )

        try:
            with httpx.Client(timeout=25.0) as client:
                resp = client.post(
                    f"{self.ollama_url}/api/generate",
                    json={
                        "model": self.ollama_model,
                        "prompt": prompt,
                        "stream": False,
                        "format": "json",
                        "options": {"temperature": 0.25},
                    },
                )
                if resp.status_code != 200:
                    return None
                payload = resp.json()
                raw_text = str(payload.get("response", "")).strip()
                parsed = self._parse_json_response(raw_text, len(ja_lines))
                if parsed is not None:
                    return parsed
        except Exception:
            return None
        return None

    @staticmethod
    def _parse_json_response(raw_text: str, expected_count: int) -> list[TranslatedLine] | None:
        match = re.search(r"\{.*\}", raw_text, flags=re.DOTALL)
        if not match:
            return None
        try:
            data = json.loads(match.group(0))
            items = data.get("items")
            if not isinstance(items, list) or len(items) < expected_count:
                return None
            results: list[TranslatedLine] = []
            for item in items[:expected_count]:
                if not isinstance(item, dict):
                    return None
                tr = str(item.get("translation", "")).strip()
                note = str(item.get("note", "")).strip()
                if not tr:
                    return None
                results.append(TranslatedLine(translated_text=tr, literal_note=note))
            return results
        except Exception:
            return None

    def _try_translate_nllb(
        self, ja_lines: list[str], target_lang: TargetLanguage
    ) -> list[TranslatedLine] | None:
        if os.getenv("KOMALENS_ENABLE_NLLB", "0").strip() != "1":
            return None
        if not self._nllb_attempted:
            self._nllb_attempted = True
            try:
                from transformers import pipeline  # type: ignore

                self._nllb_pipeline = pipeline(
                    "translation",
                    model="facebook/nllb-200-distilled-600M",
                    src_lang="jpn_Jpan",
                )
            except Exception:
                self._nllb_pipeline = None

        if self._nllb_pipeline is None:
            return None

        try:
            tgt_code = NLLB_LANG_CODES[target_lang]
            outputs = self._nllb_pipeline(ja_lines, tgt_lang=tgt_code, max_length=128)
            return [
                TranslatedLine(
                    translated_text=str(out["translation_text"]).strip(),
                    literal_note="Translated locally via NLLB-200-distilled-600M",
                )
                for out in outputs
            ]
        except Exception:
            return None

    @staticmethod
    def _translate_demo_cache(
        ja_lines: list[str], target_lang: TargetLanguage
    ) -> list[TranslatedLine]:
        results: list[TranslatedLine] = []
        for line in ja_lines:
            entry = CURATED_BY_JA.get(line.strip())
            if entry is not None:
                results.append(
                    TranslatedLine(
                        translated_text=entry.translations[target_lang],
                        literal_note=entry.literal_notes[target_lang],
                    )
                )
            else:
                fallback_prefix = {
                    "en": "[Offline] ",
                    "ar": "[غير متصل] ",
                    "fr": "[Hors ligne] ",
                    "es": "[Sin conexión] ",
                }[target_lang]
                results.append(
                    TranslatedLine(
                        translated_text=f"{fallback_prefix}{line}",
                        literal_note="Connect internet or start local Ollama (qwen2.5:7b) for uncached lines.",
                    )
                )
        return results
