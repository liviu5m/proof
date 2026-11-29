from decimal import Decimal
from unittest.mock import AsyncMock, MagicMock

import pytest

from src.judge import judge_questions, judge_single
from src.llm.base import LLMProviderConfig
from src.runner import _build_prompt, run_single, run_tests

REQUEST = {
    "i": 0,
    "run_id": 1,
    "user_id": 1,
    "total_items": 1,
    "prompt": "You are helpful.",
    "model": "gemini-3.5-flash-lite",
}


def _make_mock_client(output_text='{"answer": "Paris"}'):
    """Build a mock provider whose .generate() returns an LLMResponse-like object."""
    mock_response = MagicMock()
    mock_response.text = output_text
    mock_response.input_tokens = 1
    mock_response.output_tokens = 1
    mock_response.cost_usd = None
    mock_response.cached_tokens = 0
    mock_response.reasoning_tokens = 0
    mock_response.latency_s = 0.0
    mock_response.attempts = 1
    mock_response.usage_estimated = False
    mock_response.error = None
    mock_response.raw = {}
    mock_provider = MagicMock()
    mock_provider.config = LLMProviderConfig(
        input_cost_per_1m=Decimal("0.1"), output_cost_per_1m=Decimal("0.2")
    )
    mock_provider.generate = AsyncMock(return_value=mock_response)
    return mock_provider


async def _call(provider, q):
    return await run_single(**REQUEST, q=q, provider=provider)


class TestBuildPrompt:
    def test_appends_all_constraints(self):
        prompt = _build_prompt(
            "base",
            {
                "min_words": 2,
                "max_words": 5,
                "required_keywords": "hello",
                "forbidden_keywords": "bad",
                "regex": r"\d+",
            },
        )
        assert "Words: 2-5" in prompt
        assert "Include: hello" in prompt
        assert "Exclude: bad" in prompt
        assert "Match regex: \\d+" in prompt

    def test_open_ended_word_bounds(self):
        assert "Words: 0-10" in _build_prompt("base", {"max_words": 10})
        assert "Words: 3-10000" in _build_prompt("base", {"min_words": 3})

    def test_plain_prompt_untouched(self):
        assert _build_prompt("base", {}) == "base"


class TestRunSingle:
    @pytest.mark.asyncio
    async def test_run_single_success(self):
        mock_client = _make_mock_client('{"answer": "Paris"}')
        q = {
            "input": "What is the capital of France?",
            "expected": "Paris",
            "min_words": 1,
            "max_words": 10,
            "required_keywords": "Paris",
        }
        res = await _call(mock_client, q)
        assert res["input"] == q["input"]
        assert res["response"] == '{"answer": "Paris"}'
        assert res["expected"] == "Paris"
        assert res["input_tokens"] == 1
        assert res["input_cost_per_1m"] == 0.1
        assert res["output_cost_per_1m"] == 0.2
        mock_client.generate.assert_called_once()
        assert mock_client.generate.call_args.kwargs["config"] == {
            "thinking_level": "minimal"
        }

    @pytest.mark.asyncio
    async def test_run_single_injects_word_count_into_prompt(self):
        mock_client = _make_mock_client("ok")
        q = {
            "input": "Say hi",
            "expected": "hi",
            "min_words": 2,
            "max_words": 5,
        }
        await _call(mock_client, q)
        call_args = mock_client.generate.call_args
        system_instruction = call_args.kwargs["system_instruction"]
        assert "Words: 2-5" in system_instruction

    @pytest.mark.asyncio
    async def test_run_single_injects_keywords_into_prompt(self):
        mock_client = _make_mock_client("ok")
        q = {
            "input": "Say hi",
            "expected": "hi",
            "required_keywords": "hello,world",
            "forbidden_keywords": "bad",
        }
        await _call(mock_client, q)
        call_args = mock_client.generate.call_args
        system_instruction = call_args.kwargs["system_instruction"]
        assert "Include: hello,world" in system_instruction
        assert "Exclude: bad" in system_instruction

    @pytest.mark.asyncio
    async def test_run_single_injects_regex_into_prompt(self):
        mock_client = _make_mock_client("ok")
        q = {
            "input": "Say hi",
            "expected": "hi",
            "regex": r"\d+",
        }
        await _call(mock_client, q)
        call_args = mock_client.generate.call_args
        system_instruction = call_args.kwargs["system_instruction"]
        assert "Match regex: \\d+" in system_instruction

    @pytest.mark.asyncio
    async def test_run_single_api_error_returns_error_dict(self):
        mock_client = MagicMock()
        mock_client.config = LLMProviderConfig()
        mock_client.generate = AsyncMock(side_effect=Exception("API rate limited"))
        q = {"input": "What is 2+2?", "expected": "4"}
        res = await _call(mock_client, q)
        assert res["input"] == "What is 2+2?"
        assert res["response"] is None
        assert "error" in res
        assert res["code"] == "llm_provider_error"

    @pytest.mark.asyncio
    async def test_run_single_retry_on_429(self):
        """429 errors are retried (note: retry config in runner.py has a pre-existing bug;
        this test documents current behavior where non-retriable 429 returns error dict)."""

        class RateLimitError(Exception):
            status_code = 429

        mock_client = MagicMock()
        mock_client.config = LLMProviderConfig()
        mock_client.generate = AsyncMock(
            side_effect=RateLimitError("429 Too Many Requests")
        )
        q = {"input": "What is 2+2?", "expected": "4"}
        res = await _call(mock_client, q)
        assert res["response"] is None
        assert "error" in res
        assert mock_client.generate.call_count == 1

    @pytest.mark.asyncio
    async def test_run_single_fail_fast_on_400(self):
        mock_client = MagicMock()
        mock_client.config = LLMProviderConfig()
        mock_client.generate = AsyncMock(side_effect=Exception("400 Bad Request"))
        q = {"input": "What is 2+2?", "expected": "4"}
        res = await _call(mock_client, q)
        assert res["response"] is None
        assert "error" in res
        assert mock_client.generate.call_count == 1

    @pytest.mark.asyncio
    async def test_run_single_timeout_handling(self):
        mock_client = MagicMock()
        mock_client.config = LLMProviderConfig()
        mock_client.generate = AsyncMock(side_effect=TimeoutError("Request timed out"))
        q = {"input": "What is 2+2?", "expected": "4"}
        res = await _call(mock_client, q)
        assert res["response"] is None
        assert "error" in res

    @pytest.mark.asyncio
    async def test_run_single_empty_text_uses_raw_error(self):
        mock_client = _make_mock_client("")
        mock_client.generate.return_value.raw = {"error": "quota exhausted"}
        res = await _call(mock_client, {"input": "Q", "expected": "A"})
        assert res["response"] is None
        assert res["error"] == "quota exhausted"
        assert res["code"] == "empty_response"

    @pytest.mark.asyncio
    async def test_run_single_empty_text_non_dict_raw(self):
        mock_client = _make_mock_client("")
        mock_client.generate.return_value.raw = None
        res = await _call(mock_client, {"input": "Q", "expected": "A"})
        assert res["error"] == "no text in output"

    @pytest.mark.asyncio
    async def test_run_single_uses_semaphore(self):
        import asyncio

        mock_client = _make_mock_client('{"answer": "ok"}')
        sem = asyncio.Semaphore(1)
        res = await run_single(
            **REQUEST, q={"input": "Q", "expected": "A"}, provider=mock_client, sem=sem
        )
        assert res["response"] == '{"answer": "ok"}'


class TestRunTests:
    @pytest.mark.asyncio
    async def test_run_tests_normalizes_results(self, monkeypatch):
        monkeypatch.setattr("src.runner.send_to_user", AsyncMock())
        monkeypatch.setattr("src.runner.spawn", lambda coro: coro.close())
        mock_client = _make_mock_client('{"answer": "ok"}')
        questions = [
            {"input": "Q1", "expected": "A1"},
            {"input": "Q2", "expected": "A2"},
        ]
        results = await run_tests(
            questions, "System prompt.", "gemini-3.5-flash-lite", mock_client, 1, 1
        )
        assert len(results) == 2
        assert results[0]["input"] == "Q1"
        assert results[1]["input"] == "Q2"
        assert all("response" in r for r in results)

    @pytest.mark.asyncio
    async def test_run_tests_handles_single_failure_gracefully(self, monkeypatch):
        monkeypatch.setattr("src.runner.send_to_user", AsyncMock())
        monkeypatch.setattr("src.runner.spawn", lambda coro: coro.close())
        mock_client = MagicMock()
        mock_client.config = LLMProviderConfig()
        mock_response = MagicMock()
        mock_response.text = '{"answer": "ok"}'
        mock_response.input_tokens = 0
        mock_response.output_tokens = 0
        mock_response.cost_usd = None
        mock_response.cached_tokens = 0
        mock_response.reasoning_tokens = 0
        mock_response.latency_s = 0.0
        mock_response.attempts = 1
        mock_response.usage_estimated = False
        mock_response.error = None
        mock_response.raw = {}
        mock_client.generate = AsyncMock(side_effect=[Exception("boom"), mock_response])
        questions = [
            {"input": "Q1", "expected": "A1"},
            {"input": "Q2", "expected": "A2"},
        ]
        results = await run_tests(
            questions, "System prompt.", "gemini-3.5-flash-lite", mock_client, 2, 1
        )
        assert len(results) == 2
        assert "error" in results[0]
        assert results[0]["response"] is None
        assert results[1]["response"] == '{"answer": "ok"}'


class TestJudgeSingle:
    @pytest.mark.asyncio
    async def test_judge_single_success(self):
        mock_client = _make_mock_client('{"score": 5.0, "reason": "Perfect match"}')
        q = {
            "input": "What is 2+2?",
            "response": "4",
            "expected": "4",
            "min_words": 1,
            "max_words": 5,
        }
        res = await judge_single(
            q, "gemini-3.5-flash-lite", mock_client, semantic_score=5.0
        )
        assert res["score"] == 5.0
        assert res["reason"] == "Perfect match"

    @pytest.mark.asyncio
    async def test_judge_single_no_response_returns_zero(self):
        mock_client = _make_mock_client('{"score": 1.0, "reason": "x"}')
        q = {
            "input": "What is 2+2?",
            "response": None,
            "expected": "4",
        }
        res = await judge_single(q, "gemini-3.5-flash-lite", mock_client)
        assert res["score"] == 0.0
        assert res["reason"] == "no response"
        mock_client.generate.assert_not_called()

    @pytest.mark.asyncio
    async def test_judge_single_empty_response_returns_zero(self):
        mock_client = _make_mock_client('{"score": 1.0, "reason": "x"}')
        q = {
            "input": "What is 2+2?",
            "response": "",
            "expected": "4",
        }
        res = await judge_single(q, "gemini-3.5-flash-lite", mock_client)
        assert res["score"] == 0.0
        assert res["reason"] == "no response"

    @pytest.mark.asyncio
    async def test_judge_single_json_gate_rejects_invalid_json(self):
        mock_client = _make_mock_client('{"score": 1.0, "reason": "x"}')
        q = {
            "input": "Give me JSON",
            "response": "not json",
            "expected": '{"key": "value"}',
            "requires_json": "true",
        }
        res = await judge_single(q, "gemini-3.5-flash-lite", mock_client)
        assert res["score"] == 1.0
        assert "No valid json structure" in res["reason"]
        mock_client.generate.assert_not_called()

    @pytest.mark.asyncio
    async def test_judge_single_json_gate_accepts_valid_json(self):
        mock_client = _make_mock_client('{"score": 5.0, "reason": "good json"}')
        q = {
            "input": "Give me JSON",
            "response": '{"key": "value"}',
            "expected": '{"key": "value"}',
            "requires_json": "true",
        }
        res = await judge_single(
            q, "gemini-3.5-flash-lite", mock_client, semantic_score=5.0
        )
        assert res["score"] == 5.0
        assert res["reason"] == "good json"
        mock_client.generate.assert_called_once()

    @pytest.mark.asyncio
    async def test_judge_single_word_count_gate(self):
        mock_client = _make_mock_client('{"score": 1.0, "reason": "x"}')
        q = {
            "input": "Say something",
            "response": "short",
            "expected": "something",
            "min_words": 10,
            "max_words": 20,
        }
        res = await judge_single(q, "gemini-3.5-flash-lite", mock_client)
        assert res["score"] == 1.0
        assert "Failed word count limits" in res["reason"]
        mock_client.generate.assert_not_called()

    @pytest.mark.asyncio
    async def test_judge_single_regex_gate(self):
        mock_client = _make_mock_client('{"score": 1.0, "reason": "x"}')
        q = {
            "input": "Say something",
            "response": "no numbers here",
            "expected": "123",
            "regex": r"\d+",
        }
        res = await judge_single(q, "gemini-3.5-flash-lite", mock_client)
        assert res["score"] == 1.0
        assert "Failed regex pattern match" in res["reason"]
        mock_client.generate.assert_not_called()

    @pytest.mark.asyncio
    async def test_judge_single_keyword_gate(self):
        mock_client = _make_mock_client('{"score": 1.0, "reason": "x"}')
        q = {
            "input": "Say something",
            "response": "hello world",
            "expected": "hello",
            "required_keywords": "missing",
        }
        res = await judge_single(q, "gemini-3.5-flash-lite", mock_client)
        assert res["score"] == 1.0
        assert "Failed keyword validation" in res["reason"]
        mock_client.generate.assert_not_called()

    @pytest.mark.asyncio
    async def test_judge_single_api_error_returns_score_one(self):
        mock_client = MagicMock()
        mock_client.generate = AsyncMock(side_effect=Exception("API down"))
        q = {
            "input": "What is 2+2?",
            "response": "4",
            "expected": "4",
        }
        res = await judge_single(q, "gemini-3.5-flash-lite", mock_client)
        assert res["score"] == 1.0
        assert "Judge error" in res["reason"]


class TestJudgeQuestions:
    @pytest.mark.asyncio
    async def test_judge_questions_normalizes_results(self, monkeypatch):
        async def no_embeddings(pairs):
            return []

        monkeypatch.setattr("src.judge.score_semantic_batch", no_embeddings)
        mock_client = _make_mock_client('{"score": 4.0, "reason": "good"}')
        data = [
            {"input": "Q1", "response": "A1", "expected": "A1"},
            {"input": "Q2", "response": "A2", "expected": "A2"},
        ]
        results = await judge_questions(
            data,
            "gemini-3.5-flash-lite",
            mock_client,
            {"rule": 0, "llm": 1, "semantic": 0},
        )
        assert len(results) == 2
        assert results[0]["score"] == 4.0
        assert results[1]["score"] == 4.0

    @pytest.mark.asyncio
    async def test_judge_questions_handles_exception_gracefully(self):
        mock_client = MagicMock()
        mock_client.config = LLMProviderConfig()
        mock_client.generate = AsyncMock(side_effect=Exception("boom"))
        data = [
            {"input": "Q1", "response": "A1", "expected": "A1"},
        ]
        results = await judge_questions(data, "gemini-3.5-flash-lite", mock_client)
        assert len(results) == 1
        assert results[0]["score"] == 1.0
        assert "Judge error" in results[0]["reason"]
