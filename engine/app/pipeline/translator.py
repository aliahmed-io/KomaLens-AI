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

    @staticmethod
    def parse_glossary(glossary_text: str | None) -> list[tuple[str, str, str]]:
        """Parse glossary lines of form '晴山空 = Sora Harayama (he/him)' into (ja, target, note)."""
        if not glossary_text:
            return []
        entries: list[tuple[str, str, str]] = []
        for raw_line in glossary_text.splitlines():
            line = raw_line.strip()
            if not line or line.startswith("#"):
                continue
            sep = "=" if "=" in line else ("->" if "->" in line else None)
            if not sep:
                continue
            left, right = line.split(sep, 1)
            ja_term = left.strip()
            right = right.strip()
            if not ja_term or not right:
                continue
            note_match = re.search(r"\(([^)]+)\)\s*$", right)
            note = note_match.group(1).strip() if note_match else ""
            target_term = re.sub(r"\s*\([^)]+\)\s*$", "", right).strip()
            if target_term:
                entries.append((ja_term, target_term, note))
        return entries

    def translate_script(
        self,
        ja_lines: list[str],
        target_lang: TargetLanguage,
        requested_backend: TranslatorBackend = "auto",
        glossary_text: str | None = None,
    ) -> tuple[list[TranslatedLine], str]:
        """Translate a full page's dialogue lines with optional character glossary."""
        if not ja_lines:
            return [], "noop"

        glossary = self.parse_glossary(glossary_text)

        if requested_backend == "demo-cache":
            return self._translate_demo_cache(ja_lines, target_lang), "demo-cache"

        if requested_backend in ("auto", "ollama"):
            ollama_result = self._try_translate_ollama(ja_lines, target_lang, glossary)
            if ollama_result is not None:
                return ollama_result, f"ollama:{self.ollama_model}"

        # Substitute exact Japanese glossary names with stable placeholder tokens before neural MT
        # so GTX / MyMemory / NLLB never corrupt character names!
        prep_lines, token_maps = self._protect_glossary_terms(ja_lines, glossary)

        if requested_backend in ("auto", "nllb"):
            nllb_result = self._try_translate_nllb(prep_lines, target_lang)
            if nllb_result is not None:
                return self._restore_glossary_terms(nllb_result, token_maps), "nllb:facebook/nllb-200-distilled-600M"

        if requested_backend in ("auto", "ollama"):
            free_result = self._try_translate_free(prep_lines, target_lang)
            if free_result is not None:
                return self._restore_glossary_terms(free_result, token_maps), "free-neural:ja-to-" + target_lang

        return self._translate_demo_cache(ja_lines, target_lang), "demo-cache"

    @staticmethod
    def _protect_glossary_terms(
        ja_lines: list[str],
        glossary: list[tuple[str, str, str]],
    ) -> tuple[list[str], list[dict[str, str]]]:
        if not glossary:
            return ja_lines, [{} for _ in ja_lines]
        sorted_g = sorted(glossary, key=lambda item: len(item[0]), reverse=True)
        out_lines: list[str] = []
        maps: list[dict[str, str]] = []
        for line in ja_lines:
            cur = line
            line_map: dict[str, str] = {}
            for idx, (ja_term, target_term, _note) in enumerate(sorted_g):
                if ja_term in cur:
                    token = f"KLNAME{idx}X"
                    cur = cur.replace(ja_term, token)
                    line_map[token] = target_term
            out_lines.append(cur)
            maps.append(line_map)
        return out_lines, maps

    @staticmethod
    def _restore_glossary_terms(
        lines: list[TranslatedLine],
        token_maps: list[dict[str, str]],
    ) -> list[TranslatedLine]:
        restored: list[TranslatedLine] = []
        for tr_line, line_map in zip(lines, token_maps):
            text = tr_line.translated_text
            for token, target_term in line_map.items():
                text = re.sub(re.escape(token), target_term, text, flags=re.IGNORECASE)
            restored.append(TranslatedLine(translated_text=text, literal_note=tr_line.literal_note))
        return restored

    def _try_translate_free(
        self, ja_lines: list[str], target_lang: TargetLanguage
    ) -> list[TranslatedLine] | None:
        """Translate all bubbles using free zero-key neural endpoints with automatic fallback."""
        cleaned_lines = [line.strip() or "…" for line in ja_lines]

        # Attempt 1: Google GTX single-request batch (fastest when available)
        gtx = self._try_gtx_batch(cleaned_lines, target_lang)
        if gtx is not None:
            return gtx

        # Attempt 2: MyMemory free API (reliable when GTX returns 429)
        mymemory = self._try_mymemory(cleaned_lines, target_lang)
        if mymemory is not None:
            return mymemory

        return None

    @staticmethod
    def _clean_punctuation(text: str) -> str:
        t = text.strip()
        # Strip MyMemory crowdsourced dictionary glosses like "/(INT) UH-HUH/SOUND INDICATING.../"
        if "/" in t and ("(INT)" in t.upper() or "(N)" in t.upper() or "(V)" in t.upper() or t.startswith("/")):
            parts = [
                re.sub(r"^\([^)]*\)\s*", "", p).strip()
                for p in t.split("/")
                if p.strip()
            ]
            concise = [p for p in parts if p and len(p) <= 28 and "SOUND INDICATING" not in p.upper()]
            t = concise[0] if concise else (parts[0] if parts else t)
        t = re.sub(r"\s+([!?.,:;])", r"\1", t)
        t = re.sub(r"([!?])\s+([!?])", r"\1\2", t)
        t = t.replace("．．", "..").replace("．", ".")
        return t.strip()

    @staticmethod
    def _lookup_short_interjection(ja_text: str, target_lang: TargetLanguage) -> str | None:
        key = re.sub(r"[\s。、！？!?…．.ー〜～—―\-「」『』：:]", "", ja_text)
        mapping: dict[str, dict[TargetLanguage, str]] = {
            "うんうん": {"en": "Mm-hmm!", "ar": "أجل!", "fr": "Mm-hmm!", "es": "¡Ajá!"},
            "うん": {"en": "Yeah", "ar": "أجل", "fr": "Ouais", "es": "Sí"},
            "え": {"en": "Huh?", "ar": "هاه؟", "fr": "Hein?", "es": "¿Eh?"},
            "えっ": {"en": "Huh?!", "ar": "ماذا؟!", "fr": "Hein?!", "es": "¿¡Eh?!"},
            "あっ": {"en": "Ah!", "ar": "آه!", "fr": "Ah!", "es": "¡Ah!"},
            "あれ": {"en": "Huh?", "ar": "أوه؟", "fr": "Hein ?", "es": "¿Eh?"},
            "わあ": {"en": "Whoa!", "ar": "واو!", "fr": "Waouh !", "es": "¡Guau!"},
            "わぁ": {"en": "Whoa!", "ar": "واو!", "fr": "Waouh !", "es": "¡Guau!"},
            "ひぇ": {"en": "Eek!", "ar": "إيك!", "fr": "Hii !", "es": "¡Ay!"},
            "ひえ": {"en": "Eek!", "ar": "إيك!", "fr": "Hii !", "es": "¡Ay!"},
            "ア": {"en": "Ah...", "ar": "آه...", "fr": "Ah...", "es": "Ah..."},
            "ワ": {"en": "Wa-", "ar": "وا...", "fr": "Wa-", "es": "Wa-"},
            "どッ": {"en": "Wh-", "ar": "تـ...", "fr": "M-", "es": "¡Ah-!"},
            "ドモ": {"en": "Th-thanks...", "ar": "شـ-شكراً...", "fr": "M-merci...", "es": "G-gracias..."},
            "先生": {"en": "Teacher", "ar": "المعلّم", "fr": "Prof", "es": "Profe"},
            "つづく": {"en": "To be continued", "ar": "يتبع...", "fr": "À suivre", "es": "Continuará"},
            "よしよし": {"en": "There, there", "ar": "لا بأس، لا بأس", "fr": "Là, là", "es": "Ya, ya"},
            "ふふっ": {"en": "Heh", "ar": "ههه", "fr": "Hé hé", "es": "Jeje"},
            "ふふ": {"en": "Heh", "ar": "ههه", "fr": "Hé hé", "es": "Jeje"},
            "合格": {"en": "PASS!", "ar": "ناجح!", "fr": "ADMIS!", "es": "¡APROBADO!"},
            "わあいいね": {"en": "Whoa, nice!", "ar": "واو، رائع!", "fr": "Waouh, super!", "es": "¡Vaya, genial!"},
            "ごろん": {"en": "*roll*", "ar": "*تقلب*", "fr": "*roule*", "es": "*rueda*"},
            "もじ": {"en": "*fidget*", "ar": "*توتر*", "fr": "*gêne*", "es": "*nervios*"},
        }
        entry = mapping.get(key)
        return entry[target_lang] if entry else None

    @staticmethod
    def _normalize_ja_stammer(ja_text: str) -> str:
        """Remove leading Japanese single-kana stutter (e.g. 'さ さっきの' -> 'さっきの')
        so machine translators don't misread 'さ' as 'Now' (さあ)."""
        t = re.sub(r"^[—―\-ー〜]+\s*", "", ja_text.strip())
        # Pattern: single kana followed by space/ellipsis then the same kana starting the next word
        t = re.sub(r"^([ぁ-んァ-ヶ])[\s、…・]+\1", r"\1", t)
        return t

    def _try_gtx_batch(
        self, cleaned_lines: list[str], target_lang: TargetLanguage
    ) -> list[TranslatedLine] | None:
        try:
            normalized = [self._normalize_ja_stammer(ln) for ln in cleaned_lines]
            joined = "\n".join(normalized)
            with httpx.Client(timeout=8.0) as client:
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
                short = self._lookup_short_interjection(orig, target_lang)
                if short is not None:
                    results.append(TranslatedLine(translated_text=short, literal_note=f"Manga interjection/SFX: {orig}"))
                    continue
                raw = split_lines[idx] if idx < len(split_lines) and split_lines[idx] else orig
                results.append(
                    TranslatedLine(
                        translated_text=self._clean_punctuation(raw),
                        literal_note=f"Live neural translation from manga-ocr: {orig}",
                    )
                )
            return results
        except Exception:
            return None

    def _try_mymemory(
        self, cleaned_lines: list[str], target_lang: TargetLanguage
    ) -> list[TranslatedLine] | None:
        try:
            results: list[TranslatedLine] = []
            with httpx.Client(timeout=10.0) as client:
                for orig in cleaned_lines:
                    if orig in ("…", "...", ""):
                        results.append(TranslatedLine(translated_text="...", literal_note="Pause / silence"))
                        continue
                    short = self._lookup_short_interjection(orig, target_lang)
                    if short is not None:
                        results.append(TranslatedLine(translated_text=short, literal_note=f"Manga interjection/SFX: {orig}"))
                        continue
                    curated = CURATED_BY_JA.get(orig)
                    if curated is not None:
                        results.append(
                            TranslatedLine(
                                translated_text=curated.translations[target_lang],
                                literal_note=curated.literal_notes[target_lang],
                            )
                        )
                        continue
                    query_ja = self._normalize_ja_stammer(orig)
                    resp = client.get(
                        "https://api.mymemory.translated.net/get",
                        params={"q": query_ja, "langpair": f"ja|{target_lang}"},
                    )
                    if resp.status_code != 200:
                        return None
                    data = resp.json()
                    tr = str(data.get("responseData", {}).get("translatedText", "")).strip()
                    if not tr or "MYMEMORY WARNING" in tr.upper():
                        return None
                    results.append(
                        TranslatedLine(
                            translated_text=self._clean_punctuation(tr),
                            literal_note=f"Live neural translation (MyMemory) from manga-ocr: {orig}",
                        )
                    )
            return results
        except Exception:
            return None

    def _try_translate_ollama(
        self,
        ja_lines: list[str],
        target_lang: TargetLanguage,
        glossary: list[tuple[str, str, str]] | None = None,
    ) -> list[TranslatedLine] | None:
        numbered = "\n".join(f"{i + 1}. {line}" for i, line in enumerate(ja_lines))
        lang_desc = LANGUAGE_NAMES[target_lang]
        glossary_block = ""
        if glossary:
            rules = "\n".join(
                f"- {ja} => {tgt}" + (f" ({note})" if note else "")
                for ja, tgt, note in glossary
            )
            glossary_block = f"Character Name & Pronoun Glossary (ALWAYS obey strictly):\n{rules}\n"

        prompt = (
            "You are a professional manga letterer and literary translator.\n"
            f"Translate this sequential manga page dialogue from Japanese into concise, punchy {lang_desc} "
            "that fits inside speech bubbles while preserving pronouns and tone across panels.\n"
            f"{glossary_block}"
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
