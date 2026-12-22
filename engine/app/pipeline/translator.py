"""Stage 4: Context-aware Japanese -> EN / AR / FR / ES translator.

Translates all bubbles on a manga page together as a numbered dialogue script so
pronouns, speaker tone, and continuity stay natural across panels.

Backends (100% free, zero paid API keys):
1. `ollama` — Local Ollama server (default model: `qwen2.5:7b`, configurable via KOMALENS_OLLAMA_MODEL)
2. `nllb`   — Local Hugging Face `facebook/nllb-200-distilled-600M` (if installed)
3. `demo-cache` — Instant offline curated localization dictionary (zero Wi-Fi guarantee)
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
    """Context-aware manga dialogue translator with automatic local fallback."""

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
            with httpx.Client(timeout=1.2) as client:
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
        """Translate a full page's dialogue lines with cross-panel context."""
        if not ja_lines:
            return [], "noop"

        if requested_backend == "demo-cache":
            return self._translate_demo_cache(ja_lines, target_lang), "demo-cache"

        if requested_backend in ("auto", "ollama"):
            ollama_result = self._try_translate_ollama(ja_lines, target_lang)
            if ollama_result is not None:
                return ollama_result, f"ollama:{self.ollama_model}"
            if requested_backend == "ollama":
                # Graceful fallback instead of crashing live demo
                return self._translate_demo_cache(ja_lines, target_lang), "demo-cache (ollama-offline)"

        if requested_backend in ("auto", "nllb"):
            nllb_result = self._try_translate_nllb(ja_lines, target_lang)
            if nllb_result is not None:
                return nllb_result, "nllb:facebook/nllb-200-distilled-600M"

        return self._translate_demo_cache(ja_lines, target_lang), "demo-cache"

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
                # Honest fallback for unknown custom uploads when Ollama/NLLB are offline
                fallback_prefix = {
                    "en": "[Local LLM offline] ",
                    "ar": "[النموذج المحلي غير متصل] ",
                    "fr": "[LLM local hors ligne] ",
                    "es": "[LLM local desconectado] ",
                }[target_lang]
                results.append(
                    TranslatedLine(
                        translated_text=f"{fallback_prefix}{line}",
                        literal_note="Start Ollama (qwen2.5:7b) or enable NLLB-200 for arbitrary Japanese pages.",
                    )
                )
        return results
