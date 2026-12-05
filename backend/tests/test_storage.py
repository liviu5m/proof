"""Storage seam: SDK wrapper calls, signed-url shape, health swallow, factory."""

from unittest.mock import MagicMock

import pytest

from src import storage


@pytest.fixture(autouse=True)
def _fake_supabase(monkeypatch):
    proxy = MagicMock()
    bucket = proxy.storage.from_.return_value
    bucket.download.return_value = b"input,expected\nq,a\n"
    bucket.create_signed_url.return_value = {"signedURL": "http://example.com/s"}
    monkeypatch.setattr(storage, "supabase", proxy)
    monkeypatch.setattr(storage, "_backend", None)
    return bucket


@pytest.mark.asyncio
async def test_upload_passes_path_and_options(_fake_supabase):
    await storage.get_storage().upload("1/abc.csv", b"data")

    storage.supabase.storage.from_.assert_called_once_with("datasets")
    _fake_supabase.upload.assert_called_once_with(
        path="1/abc.csv",
        file=b"data",
        file_options={"content-type": "text/csv", "upsert": "true"},
    )


@pytest.mark.asyncio
async def test_download_returns_bytes(_fake_supabase):
    assert await storage.get_storage().download("1/abc.csv") == b"input,expected\nq,a\n"


@pytest.mark.asyncio
async def test_signed_url_accepts_lowercase_key(_fake_supabase):
    _fake_supabase.create_signed_url.return_value = {"signedUrl": "http://x"}
    assert await storage.get_storage().signed_url("1/abc.csv") == "http://x"


@pytest.mark.asyncio
async def test_health_swallows_failure(_fake_supabase):
    _fake_supabase.create_signed_url.side_effect = None
    storage.supabase.storage.list_buckets.side_effect = RuntimeError("down")
    assert await storage.get_storage().health() is False


def test_factory_is_cached():
    assert storage.get_storage() is storage.get_storage()


def test_factory_rejects_unknown_driver(monkeypatch):
    monkeypatch.setattr(storage.settings, "STORAGE_DRIVER", "s3")
    with pytest.raises(RuntimeError, match="unknown STORAGE_DRIVER"):
        storage.get_storage()
