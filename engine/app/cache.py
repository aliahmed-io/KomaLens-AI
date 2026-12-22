"""In-memory + disk SHA-256 cache for instant live-demo page re-translation."""

from __future__ import annotations

import hashlib
import json
from pathlib import Path
from typing import Optional

from app.schemas import TargetLanguage, TranslatePageResponse


class TranslationCache:
    """Two-tier SHA-256 cache (RAM LRU dict + JSON files on disk)."""

    def __init__(self, cache_dir: Optional[Path] = None, max_memory_entries: int = 64) -> None:
        self._cache_dir = cache_dir or (Path(__file__).resolve().parent.parent / ".cache")
        self._cache_dir.mkdir(parents=True, exist_ok=True)
        self._max_memory_entries = max_memory_entries
        self._memory: dict[str, TranslatePageResponse] = {}

    @staticmethod
    def compute_page_hash(image_bytes: bytes) -> str:
        """Compute deterministic SHA-256 hex digest of raw image bytes."""
        return hashlib.sha256(image_bytes).hexdigest()

    @staticmethod
    def _make_key(
        page_hash: str,
        target_lang: TargetLanguage,
        backend: str,
        glossary_hash: str = "",
    ) -> str:
        suffix = f"_{glossary_hash}" if glossary_hash else ""
        return f"{page_hash}_{target_lang}_{backend}{suffix}"

    def _disk_path(self, key: str) -> Path:
        return self._cache_dir / f"{key}.json"

    def get(
        self,
        page_hash: str,
        target_lang: TargetLanguage,
        backend: str,
        glossary_hash: str = "",
    ) -> Optional[TranslatePageResponse]:
        """Look up cached translation in memory first, then disk."""
        key = self._make_key(page_hash, target_lang, backend, glossary_hash)
        cached = self._memory.get(key)
        if cached is not None:
            return cached.model_copy(update={"cache_hit": True})

        disk_file = self._disk_path(key)
        if disk_file.exists():
            try:
                raw = json.loads(disk_file.read_text(encoding="utf-8"))
                parsed = TranslatePageResponse.model_validate(raw)
                self._store_memory(key, parsed)
                return parsed.model_copy(update={"cache_hit": True})
            except Exception:
                # Corrupted cache file should never crash inference
                disk_file.unlink(missing_ok=True)
        return None

    def set(
        self,
        page_hash: str,
        target_lang: TargetLanguage,
        backend: str,
        response: TranslatePageResponse,
        glossary_hash: str = "",
    ) -> None:
        """Persist response to both memory and disk."""
        key = self._make_key(page_hash, target_lang, backend, glossary_hash)
        stored = response.model_copy(update={"cache_hit": False})
        self._store_memory(key, stored)
        try:
            self._disk_path(key).write_text(
                stored.model_dump_json(indent=2),
                encoding="utf-8",
            )
        except OSError:
            pass

    def _store_memory(self, key: str, value: TranslatePageResponse) -> None:
        if len(self._memory) >= self._max_memory_entries and key not in self._memory:
            oldest_key = next(iter(self._memory))
            del self._memory[oldest_key]
        self._memory[key] = value

    def count(self) -> int:
        """Return count of cached JSON entries on disk."""
        return sum(1 for _ in self._cache_dir.glob("*.json"))

    def clear(self) -> None:
        """Clear both memory and disk cache."""
        self._memory.clear()
        for f in self._cache_dir.glob("*.json"):
            f.unlink(missing_ok=True)
