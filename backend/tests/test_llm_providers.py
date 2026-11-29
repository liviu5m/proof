"""Unit tests for the provider adapters, with every network SDK mocked."""

from decimal import Decimal
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock

import pytest

from src.llm import providers
from src.llm.base import LLMProviderConfig


def _config(**overrides):
    cfg = {
        "api_key": "key",
        "timeout": 5,
        "max_retries": 2,
        "input_cost_per_1m": Decimal("1"),
        "output_cost_per_1m": Decimal("2"),
    }
    cfg.update(overrides)
    return LLMProviderConfig(**cfg)


class TestHelpers:
    def test_int_handles_none_and_missing(self):
        assert providers._int(None, "x") == 0
        assert providers._int(SimpleNamespace(a=None), "a") == 0
        assert providers._int(SimpleNamespace(a=7), "a") == 7
        assert providers._int(SimpleNamespace(a="5"), "a") == 5

    def test_estimate_tokens_minimum_one(self):
        assert providers._estimate_tokens("") == 1
        assert providers._estimate_tokens("a" * 40) == 10

    def test_error_response_shape(self):
        resp = providers._error_response(ValueError("bad"), 0.0, attempts=3)
        assert resp.error == "ValueError: bad"
        assert resp.raw == {"error": "ValueError: bad"}
        assert resp.attempts == 3
        assert resp.text == ""

    def test_retry_predicate_without_genai_errors(self, monkeypatch):
        monkeypatch.setattr(providers, "genai_errors", None)
        assert providers._is_retryable_genai(TimeoutError()) is True
        assert providers._is_retryable_genai(ValueError()) is False

    def test_retry_predicate_with_api_error(self, monkeypatch):
        class APIError(Exception):
            def __init__(self, code):
                self.code = code

        monkeypatch.setattr(providers, "genai_errors", SimpleNamespace(APIError=APIError))
        assert providers._is_retryable_genai(APIError(429)) is True
        assert providers._is_retryable_genai(APIError(400)) is False


class TestGoogleProvider:
    def _install(self, monkeypatch, interaction=None, error=None):
        client = MagicMock()
        if error is not None:
            client.aio.interactions.create = AsyncMock(side_effect=error)
        else:
            client.aio.interactions.create = AsyncMock(return_value=interaction)
        fake_genai = MagicMock()
        fake_genai.Client.return_value = client
        monkeypatch.setattr(providers, "genai", fake_genai)
        monkeypatch.setattr(providers, "genai_errors", None)
        return providers.GoogleGenAIProvider(_config()), client

    @pytest.mark.asyncio
    async def test_generate_maps_usage_and_cost(self, monkeypatch):
        interaction = MagicMock()
        interaction.output_text = "hello"
        interaction.usage = SimpleNamespace(
            total_input_tokens=100,
            total_output_tokens=20,
            total_thought_tokens=5,
            total_cached_tokens=10,
        )
        provider, client = self._install(monkeypatch, interaction)

        resp = await provider.generate(
            "prompt",
            "gemini",
            system_instruction="sys",
            response_format={"type": "object"},
            config={"temperature": 0.2},
        )

        assert resp.text == "hello"
        assert resp.input_tokens == 100
        assert resp.output_tokens == 25
        assert resp.cached_tokens == 10
        assert resp.reasoning_tokens == 5
        assert resp.error is None
        assert resp.cost_usd == Decimal("0.000150")
        kwargs = client.aio.interactions.create.call_args.kwargs
        assert kwargs["system_instruction"] == "sys"
        assert kwargs["generation_config"]["response_mime_type"] == "application/json"
        assert kwargs["generation_config"]["temperature"] == 0.2

    @pytest.mark.asyncio
    async def test_generate_falls_back_to_legacy_usage_fields(self, monkeypatch):
        interaction = MagicMock()
        interaction.output_text = None
        interaction.usage = SimpleNamespace(
            prompt_token_count=7, candidates_token_count=3, thoughts_token_count=1,
            cached_content_token_count=2,
        )
        provider, _ = self._install(monkeypatch, interaction)
        resp = await provider.generate("p", "m")
        assert resp.text == ""
        assert resp.input_tokens == 7
        assert resp.output_tokens == 4

    @pytest.mark.asyncio
    async def test_generate_uses_usage_metadata_fallback(self, monkeypatch):
        interaction = MagicMock()
        interaction.output_text = "x"
        interaction.usage = None
        interaction.usage_metadata = SimpleNamespace(
            prompt_token_count=1, candidates_token_count=1
        )
        provider, _ = self._install(monkeypatch, interaction)
        resp = await provider.generate("p", "m")
        assert resp.input_tokens == 1

    @pytest.mark.asyncio
    async def test_generate_error_returns_error_response(self, monkeypatch):
        provider, _ = self._install(monkeypatch, error=RuntimeError("boom"))
        resp = await provider.generate("p", "m")
        assert resp.error == "RuntimeError: boom"
        assert resp.text == ""

    def test_constructor_requires_sdk(self, monkeypatch):
        monkeypatch.setattr(providers, "genai", None)
        with pytest.raises(ImportError):
            providers.GoogleGenAIProvider(_config())

    def test_count_tokens(self, monkeypatch):
        provider, _ = self._install(monkeypatch, MagicMock())
        assert provider.count_tokens("a" * 8) == 2

    @pytest.mark.asyncio
    async def test_acount_tokens(self, monkeypatch):
        provider, client = self._install(monkeypatch, MagicMock())
        client.aio.models.count_tokens = AsyncMock(
            return_value=SimpleNamespace(total_tokens=42)
        )
        assert await provider.acount_tokens("p", "m") == 42


class TestOpenAIProvider:
    def _install(self, monkeypatch, response=None, error=None):
        client = MagicMock()
        if error is not None:
            client.chat.completions.create = AsyncMock(side_effect=error)
        else:
            client.chat.completions.create = AsyncMock(return_value=response)
        monkeypatch.setattr(providers, "AsyncOpenAI", MagicMock(return_value=client))
        return providers.OpenAIProvider(_config(base_url="http://x")), client

    @pytest.mark.asyncio
    async def test_generate_success(self, monkeypatch):
        response = MagicMock()
        response.choices = [SimpleNamespace(message=SimpleNamespace(content="hi"))]
        response.usage = SimpleNamespace(
            prompt_tokens=10,
            completion_tokens=4,
            prompt_tokens_details=SimpleNamespace(cached_tokens=2),
            completion_tokens_details=SimpleNamespace(reasoning_tokens=1),
        )
        provider, client = self._install(monkeypatch, response)

        resp = await provider.generate(
            "p",
            "gpt",
            system_instruction="sys",
            response_format={"type": "json_object"},
            config={"temperature": 0},
        )

        assert resp.text == "hi"
        assert resp.input_tokens == 10
        assert resp.output_tokens == 4
        assert resp.cached_tokens == 2
        assert resp.reasoning_tokens == 1
        assert resp.cost_usd == Decimal("0.000018")
        kwargs = client.chat.completions.create.call_args.kwargs
        assert kwargs["messages"][0] == {"role": "system", "content": "sys"}
        assert kwargs["response_format"] == {"type": "json_object"}
        assert kwargs["temperature"] == 0

    @pytest.mark.asyncio
    async def test_generate_error(self, monkeypatch):
        provider, _ = self._install(monkeypatch, error=RuntimeError("down"))
        resp = await provider.generate("p", "m")
        assert resp.error == "RuntimeError: down"

    def test_generate_without_options(self, monkeypatch):
        provider, _ = self._install(monkeypatch, MagicMock())
        # no system_instruction / response_format / config
        provider._client.chat.completions.create = AsyncMock(
            return_value=SimpleNamespace(
                choices=[SimpleNamespace(message=SimpleNamespace(content=None))],
                usage=None,
            )
        )
        import asyncio

        resp = asyncio.run(provider.generate("p", "m"))
        assert resp.text == ""
        assert resp.input_tokens == 0

    def test_count_tokens_without_tiktoken(self, monkeypatch):
        provider, _ = self._install(monkeypatch, MagicMock())
        monkeypatch.setattr(providers, "tiktoken", None)
        assert provider.count_tokens("a" * 8) == 2

    def test_count_tokens_with_tiktoken(self, monkeypatch):
        provider, _ = self._install(monkeypatch, MagicMock())

        class Encoding:
            def encode(self, text):
                return list(text)

        fake = MagicMock()
        fake.encoding_for_model.return_value = Encoding()
        fake.get_encoding.return_value = Encoding()
        monkeypatch.setattr(providers, "tiktoken", fake)

        assert provider.count_tokens("abcd", model="gpt") == 4
        assert provider.count_tokens("abc") == 3
        fake.encoding_for_model.side_effect = KeyError("unknown")
        assert provider.count_tokens("ab", model="unknown") == 2

    def test_constructor_requires_sdk(self, monkeypatch):
        monkeypatch.setattr(providers, "AsyncOpenAI", None)
        with pytest.raises(ImportError):
            providers.OpenAIProvider(_config())

    @pytest.mark.asyncio
    async def test_acount_tokens_includes_system(self, monkeypatch):
        provider, _ = self._install(monkeypatch, MagicMock())
        monkeypatch.setattr(providers, "tiktoken", None)
        with_system = await provider.acount_tokens("abcd", "m", "1234")
        without = await provider.acount_tokens("abcd", "m")
        assert with_system == 2  # "1234\nabcd" -> 9 chars -> 2
        assert without == 1


class TestAnthropicProvider:
    def _install(self, monkeypatch, response=None, error=None):
        client = MagicMock()
        if error is not None:
            client.messages.create = AsyncMock(side_effect=error)
        else:
            client.messages.create = AsyncMock(return_value=response)
        monkeypatch.setattr(providers, "AsyncAnthropic", MagicMock(return_value=client))
        return providers.AnthropicProvider(_config()), client

    @pytest.mark.asyncio
    async def test_generate_success(self, monkeypatch):
        response = MagicMock()
        response.content = [
            SimpleNamespace(text="he"),
            SimpleNamespace(text="llo"),
            SimpleNamespace(no_text=True),
        ]
        response.usage = SimpleNamespace(
            input_tokens=8,
            output_tokens=3,
            cache_read_input_tokens=2,
        )
        provider, client = self._install(monkeypatch, response)

        resp = await provider.generate("p", "claude", system_instruction="sys")

        assert resp.text == "hello"
        assert resp.input_tokens == 8
        assert resp.output_tokens == 3
        assert resp.cached_tokens == 2
        assert resp.cost_usd == Decimal("0.000014")
        assert client.messages.create.call_args.kwargs["system"] == "sys"

    @pytest.mark.asyncio
    async def test_generate_error(self, monkeypatch):
        provider, _ = self._install(monkeypatch, error=RuntimeError("boom"))
        resp = await provider.generate("p", "m")
        assert resp.error == "RuntimeError: boom"

    def test_generate_without_options(self, monkeypatch):
        provider, client = self._install(monkeypatch, MagicMock())
        provider._client.messages.create = AsyncMock(
            return_value=SimpleNamespace(content=[], usage=None)
        )
        import asyncio

        resp = asyncio.run(provider.generate("p", "m"))
        assert resp.text == ""
        assert "system" not in client.messages.create.call_args.kwargs

    def test_constructor_requires_sdk(self, monkeypatch):
        monkeypatch.setattr(providers, "AsyncAnthropic", None)
        with pytest.raises(ImportError):
            providers.AnthropicProvider(_config())

    def test_count_tokens(self, monkeypatch):
        provider, _ = self._install(monkeypatch, MagicMock())
        assert provider.count_tokens("abcd") == 1

    @pytest.mark.asyncio
    async def test_acount_tokens(self, monkeypatch):
        provider, client = self._install(monkeypatch, MagicMock())
        client.messages.count_tokens = AsyncMock(
            return_value=SimpleNamespace(input_tokens=12)
        )
        assert await provider.acount_tokens("p", "m", "sys") == 12
        assert client.messages.count_tokens.call_args.kwargs["system"] == "sys"


class TestOllamaProvider:
    def _install(self, monkeypatch, json_data=None, status=200, error=None):
        response = MagicMock()
        response.status_code = status
        response.json.return_value = json_data or {}
        response.raise_for_status = MagicMock(
            side_effect=error if error is not None else None
        )
        http = MagicMock()
        http.post = AsyncMock(return_value=response)
        context = MagicMock()
        context.__aenter__ = AsyncMock(return_value=http)
        context.__aexit__ = AsyncMock(return_value=False)
        monkeypatch.setattr(
            providers.httpx, "AsyncClient", MagicMock(return_value=context)
        )
        return providers.OllamaProvider(_config(base_url="http://ollama:11434/")), http

    @pytest.mark.asyncio
    async def test_generate_success(self, monkeypatch):
        provider, http = self._install(
            monkeypatch,
            {"response": "hi", "prompt_eval_count": 9, "eval_count": 3},
        )
        resp = await provider.generate(
            "p", "llama", system_instruction="sys", response_format={"type": "object"}
        )
        assert resp.text == "hi"
        assert resp.input_tokens == 9
        assert resp.output_tokens == 3
        assert resp.usage_estimated is False
        payload = http.post.call_args.kwargs["json"]
        assert payload["system"] == "sys"
        assert payload["format"] == "json"
        assert http.post.call_args.args[0] == "http://ollama:11434/api/generate"

    @pytest.mark.asyncio
    async def test_generate_estimates_missing_counts(self, monkeypatch):
        provider, _ = self._install(monkeypatch, {"response": "abcd"})
        resp = await provider.generate("prompt", "llama", system_instruction="sys")
        assert resp.input_tokens == 2  # len("sysprompt") // 4
        assert resp.output_tokens == 1
        assert resp.usage_estimated is True

    @pytest.mark.asyncio
    async def test_generate_empty_response_without_counts(self, monkeypatch):
        provider, _ = self._install(monkeypatch, {})
        resp = await provider.generate("p", "llama")
        assert resp.text == ""
        assert resp.output_tokens == 0

    @pytest.mark.asyncio
    async def test_generate_http_error(self, monkeypatch):
        import httpx

        provider, _ = self._install(
            monkeypatch, error=httpx.HTTPStatusError("bad", request=MagicMock(), response=MagicMock())
        )
        resp = await provider.generate("p", "llama")
        assert resp.error is not None
        assert "HTTPStatusError" in resp.error

    def test_count_tokens(self, monkeypatch):
        provider, _ = self._install(monkeypatch)
        assert provider.count_tokens("a" * 8) == 2

    @pytest.mark.asyncio
    async def test_acount_tokens(self, monkeypatch):
        provider, _ = self._install(monkeypatch)
        assert await provider.acount_tokens("abcd", "m", "1234") == 2


class TestCostAndBase:
    def test_calculate_cost_zero_prices(self):
        from src.llm.cost import calculate_cost

        assert calculate_cost(100, 100, None, None) is None
        assert calculate_cost(0, 0, Decimal("1"), Decimal("2")) == Decimal("0")

    def test_calculate_cost_values(self):
        from src.llm.cost import calculate_cost

        assert calculate_cost(1000, 500, Decimal("1"), Decimal("2")) == Decimal("0.002")

    def test_llm_response_properties(self):
        from src.llm.base import LLMResponse

        resp = LLMResponse(text="x", input_tokens=2, output_tokens=3)
        assert resp.total_tokens == 5
        assert resp.ok is True
        assert LLMResponse(text="", error="bad").ok is False

    @pytest.mark.asyncio
    async def test_base_acount_tokens_default(self):
        from src.llm.base import LLMProvider

        class Mini(LLMProvider):
            provider_name = "mini"

            async def generate(self, *a, **k):
                return None

            def count_tokens(self, text):
                return len(text)

        provider = Mini(_config())
        assert await provider.acount_tokens("abc", "m") == 3
        assert await provider.acount_tokens("abc", "m", "de") == 6
