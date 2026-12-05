"""Object storage seam. Callers use get_storage(), never the SDK."""

import asyncio
import logging
from typing import Protocol

from src.config import settings
from src.db import supabase

logger = logging.getLogger("proof.storage")


class StorageBackend(Protocol):
    async def upload(
        self, path: str, data: bytes, content_type: str = "text/csv"
    ) -> None: ...
    async def download(self, path: str) -> bytes: ...
    async def signed_url(self, path: str, expires_in: int = 3600) -> str: ...
    async def health(self) -> bool: ...


class SupabaseStorage:
    """Sync SDK wrapped in to_thread so the call leaves the event loop."""

    def _sdk(self):
        return supabase.storage.from_(settings.STORAGE_BUCKET)

    def _upload(self, path: str, data: bytes, content_type: str) -> None:
        self._sdk().upload(
            path=path,
            file=data,
            file_options={"content-type": content_type, "upsert": "true"},
        )

    async def upload(
        self, path: str, data: bytes, content_type: str = "text/csv"
    ) -> None:
        await asyncio.to_thread(self._upload, path, data, content_type)

    async def download(self, path: str) -> bytes:
        return await asyncio.to_thread(self._sdk().download, path)

    async def signed_url(self, path: str, expires_in: int = 3600) -> str:
        res = await asyncio.to_thread(self._sdk().create_signed_url, path, expires_in)
        return res.get("signedURL") or res.get("signedUrl")

    async def health(self) -> bool:
        try:
            await asyncio.to_thread(supabase.storage.list_buckets)
            return True
        except Exception:
            logger.warning("storage health check failed", exc_info=True)
            return False


_backend: StorageBackend | None = None


def get_storage() -> StorageBackend:
    """shortcut: only Supabase driver, add S3/local behind STORAGE_DRIVER when needed"""
    global _backend
    if _backend is None:
        if settings.STORAGE_DRIVER != "supabase":
            raise RuntimeError(f"unknown STORAGE_DRIVER: {settings.STORAGE_DRIVER}")
        _backend = SupabaseStorage()
    return _backend
