# Providers

A run names two providers: one answers the dataset questions, one grades the answers.

| Provider | Key env var | Base URL |
| --- | --- | --- |
| `google` | `GEMINI_API_KEY` | Google GenAI SDK |
| `openai` | `OPENAI_API_KEY` | OpenAI SDK |
| `anthropic` | `ANTHROPIC_API_KEY` | Anthropic SDK |
| `ollama` | none | `OLLAMA_BASE_URL`, default `http://localhost:11434` |

## Resolution order

`get_llm_provider(provider, user_id, session, ollama_base_url, model)` picks credentials in this order:

1. the caller's stored `ProviderCredential` for that provider (decrypted, encrypted at rest with `ENCRYPTION_KEY`)
2. the server env var above

So a user can bring their own key through `POST /api/provider-credentials` without touching the deployment env. Keys are write-only over the API — the GET routes never return them.

## Ollama

Ollama needs no key, only a reachable server. Two separate base URLs are supported per run:

- `ollama_base_url` — the model under test
- `ollama_base_url_judge` — the judge model

That split exists because a small local judge and a large local target often run on different hosts. Both are passed through the job payload to the worker, since they are not persisted on the run row.

## Judge

The judge is an LLM call per question, combined with rule scorers:

1. rule checks from the dataset row (`regex`, word bounds, keywords, `requires_json`) score deterministically
2. the judge scores semantic similarity against `expected`
3. results are blended using `scorer_weights` (per run, defaulting to the dataset's weights)

Judge failures degrade to score `1.0` with the reason recorded, so one bad judge call does not sink a whole run.

## Cost and usage

`ModelCatalog` holds `input_cost_per_1m` / `output_cost_per_1m` per `(provider, model)`. It is read when the provider is built, so a run reports cost even if it fails midway. Refresh it with:

```bash
cd backend
python scripts/seed_model_costs.py
```

Or `POST /api/models/sync`. If a model has no catalog row, tokens are still counted and `cost_usd` stays `NULL` — the frontend shows usage without a price rather than a wrong one.

## Retries

429 and timeouts are retried with exponential backoff; 400/401/403 fail fast so an auth mistake is not masked by three retries. See `DECISIONS/0004-retry-policy.md`.
