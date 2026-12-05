# 0001 — Provider abstraction behind one interface

**Context.** Evaluation has to work across Gemini, OpenAI, Anthropic and local Ollama, with different SDKs and auth. Runner and judge code must not care which one is used.

**Decision.** Every backend implements `LLMProvider` in `src/llm/base.py`: a `generate` coroutine returning `LLMResponse` (text, token usage, latency, attempts, cost fields). Selection happens once in `get_llm_provider`, which resolves credentials from the user's stored key or the server env var and reads pricing from `ModelCatalog`.

**Consequences.** Adding a provider is one class plus a `PROVIDERS` entry. Provider-specific quirks (retry semantics, usage shape) live in the provider, not in runner/judge. Cost reporting depends on the catalog being seeded, so an unknown model reports tokens with `cost_usd = NULL`.
