"""Rate limiter and concurrent-run counter tests, with a fake Redis and no network."""

import asyncio

import pytest
from fastapi import HTTPException
from starlette.requests import Request

from src import rate_limit


class FakePipeline:
    def __init__(self, redis):
        self.redis = redis
        self.keys = []

    def incr(self, key):
        self.keys.append(key)
        return self

    def expire(self, key, seconds):
        self.redis.expiries.append((key, seconds))
        return self

    async def execute(self):
        if self.redis.fail_pipeline:
            raise RuntimeError("redis down")
        key = self.keys[0]
        self.redis.counts[key] = self.redis.counts.get(key, 0) + 1
        return [self.redis.counts[key], True]


class FakeRedis:
    def __init__(self, counts=None, ttl=30, fail_pipeline=False, fail_all=False):
        self.counts = counts or {}
        self.ttl_value = ttl
        self.fail_pipeline = fail_pipeline
        self.fail_all = fail_all
        self.expiries = []
        self.decrs = []

    def pipeline(self):
        return FakePipeline(self)

    async def expire(self, key, seconds):
        self.expiries.append((key, seconds))
        return True

    async def ttl(self, key):
        return self.ttl_value

    async def incr(self, key):
        if self.fail_all:
            raise RuntimeError("redis down")
        self.counts[key] = self.counts.get(key, 0) + 1
        return self.counts[key]

    async def decr(self, key):
        self.decrs.append(key)
        if self.fail_all:
            raise RuntimeError("redis down")
        self.counts[key] = self.counts.get(key, 0) - 1
        return self.counts[key]


def _request(host="1.2.3.4"):
    scope = {"type": "http", "client": (host, 1234) if host else None}
    return Request(scope)


@pytest.fixture(autouse=True)
def _reset_state():
    rate_limit._active_runs.clear()
    yield
    rate_limit._active_runs.clear()


class TestSlidingWindow:
    @pytest.mark.asyncio
    async def test_allows_without_redis(self, monkeypatch):
        monkeypatch.setattr(rate_limit, "_get_redis", lambda: None)
        window = rate_limit._SlidingWindow(1, 60)
        assert await window.check("k") == (True, None)

    @pytest.mark.asyncio
    async def test_allows_under_limit_and_sets_ttl_on_first(self, monkeypatch):
        redis = FakeRedis()
        monkeypatch.setattr(rate_limit, "_get_redis", lambda: redis)
        window = rate_limit._SlidingWindow(5, 60)

        assert await window.check("k") == (True, None)
        # pipeline expire + explicit expire on first hit
        assert ("k", 60) in redis.expiries
        assert len(redis.expiries) == 2

        assert await window.check("k") == (True, None)
        assert len(redis.expiries) == 3  # pipeline expire per call, extra only on first

    @pytest.mark.asyncio
    async def test_blocks_over_limit_with_retry_after(self, monkeypatch):
        redis = FakeRedis(counts={"k": 2}, ttl=9)
        monkeypatch.setattr(rate_limit, "_get_redis", lambda: redis)
        window = rate_limit._SlidingWindow(2, 60)
        assert await window.check("k") == (False, 9)

    @pytest.mark.asyncio
    async def test_retry_after_never_below_one(self, monkeypatch):
        redis = FakeRedis(counts={"k": 1}, ttl=0)
        monkeypatch.setattr(rate_limit, "_get_redis", lambda: redis)
        window = rate_limit._SlidingWindow(1, 60)
        assert await window.check("k") == (False, 1)

    @pytest.mark.asyncio
    async def test_pipeline_failure_allows_request(self, monkeypatch):
        redis = FakeRedis(fail_pipeline=True)
        monkeypatch.setattr(rate_limit, "_get_redis", lambda: redis)
        window = rate_limit._SlidingWindow(1, 60)
        assert await window.check("k") == (True, None)


class TestRouteDependencies:
    @pytest.mark.asyncio
    async def test_rate_limit_runs_blocks_with_headers(self, monkeypatch):
        class Limiter:
            async def check(self, key):
                assert key == "rate_limit:runs:user:7"
                return False, 12

        monkeypatch.setattr(rate_limit, "_limiter_runs", Limiter())
        with pytest.raises(HTTPException) as exc:
            await rate_limit.rate_limit_runs(_request(), user=type("U", (), {"id": 7})())
        assert exc.value.status_code == 429
        assert exc.value.headers == {"Retry-After": "12"}
        assert exc.value.detail["code"] == "rate_limited"

    @pytest.mark.asyncio
    async def test_rate_limit_runs_anonymous_uses_ip(self, monkeypatch):
        seen = {}

        class Limiter:
            async def check(self, key):
                seen["key"] = key
                return True, None

        monkeypatch.setattr(rate_limit, "_limiter_runs", Limiter())
        await rate_limit.rate_limit_runs(_request("9.9.9.9"), user=None)
        assert seen["key"] == "rate_limit:runs:ip:9.9.9.9"

    @pytest.mark.asyncio
    async def test_rate_limit_anonymous_without_client(self, monkeypatch):
        seen = {}

        class Limiter:
            async def check(self, key):
                seen["key"] = key
                return True, None

        monkeypatch.setattr(rate_limit, "_limiter_runs", Limiter())
        await rate_limit.rate_limit_runs(_request(host=None), user=None)
        assert seen["key"] == "rate_limit:runs:ip:unknown"

    @pytest.mark.asyncio
    async def test_rate_limit_datasets_key_and_allow(self, monkeypatch):
        seen = {}

        class Limiter:
            async def check(self, key):
                seen["key"] = key
                return True, None

        monkeypatch.setattr(rate_limit, "_limiter_runs", Limiter())
        await rate_limit.rate_limit_datasets(_request(), user=type("U", (), {"id": 3})())
        assert seen["key"] == "rate_limit:datasets:user:3"


class TestConcurrentRuns:
    @pytest.mark.asyncio
    async def test_redis_path_increments(self, monkeypatch):
        redis = FakeRedis()
        monkeypatch.setattr(rate_limit, "_get_redis", lambda: redis)
        monkeypatch.setattr(rate_limit.settings, "MAX_CONCURRENT_RUNS", 2)

        await rate_limit.check_concurrent_run(1)
        assert redis.counts["concurrent_runs:user:1"] == 1
        await rate_limit.release_concurrent_run(1)
        assert redis.decrs == ["concurrent_runs:user:1"]

    @pytest.mark.asyncio
    async def test_redis_limit_swallowed_by_broad_except(self, monkeypatch):
        # Known bug in check_concurrent_run: the `except Exception` catches the
        # HTTPException raised when the Redis counter exceeds the limit, then
        # falls through to the in-memory path, which allows the run.
        redis = FakeRedis(counts={"concurrent_runs:user:1": 2})
        monkeypatch.setattr(rate_limit, "_get_redis", lambda: redis)
        monkeypatch.setattr(rate_limit.settings, "MAX_CONCURRENT_RUNS", 2)

        await rate_limit.check_concurrent_run(1)
        assert redis.counts["concurrent_runs:user:1"] == 2  # incr then decr
        assert rate_limit._active_runs[1] == 1  # memory fallback allowed it
        assert redis.decrs == ["concurrent_runs:user:1"]

    @pytest.mark.asyncio
    async def test_memory_fallback_when_redis_errors(self, monkeypatch):
        redis = FakeRedis(fail_all=True)
        monkeypatch.setattr(rate_limit, "_get_redis", lambda: redis)
        monkeypatch.setattr(rate_limit.settings, "MAX_CONCURRENT_RUNS", 1)

        await rate_limit.check_concurrent_run(5)
        assert rate_limit._active_runs[5] == 1

        with pytest.raises(HTTPException):
            await rate_limit.check_concurrent_run(5)

        # release falls back to memory too (redis raises)
        await rate_limit.release_concurrent_run(5)
        assert rate_limit._active_runs[5] == 0

    @pytest.mark.asyncio
    async def test_release_without_redis_never_negative(self, monkeypatch):
        monkeypatch.setattr(rate_limit, "_get_redis", lambda: None)
        await rate_limit.release_concurrent_run(99)
        assert rate_limit._active_runs[99] == 0

    @pytest.mark.asyncio
    async def test_memory_lock_serializes(self, monkeypatch):
        monkeypatch.setattr(rate_limit, "_get_redis", lambda: None)
        monkeypatch.setattr(rate_limit.settings, "MAX_CONCURRENT_RUNS", 5)
        await asyncio.gather(*(rate_limit.check_concurrent_run(1) for _ in range(3)))
        assert rate_limit._active_runs[1] == 3
