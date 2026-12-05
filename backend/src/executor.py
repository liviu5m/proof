"""Executes one run end to end. Called by the worker, never by the request path."""

import csv
import io
import logging
from decimal import Decimal

from sqlalchemy import delete, update

from src.db import Session, engine
from src.deps import get_llm_provider
from src.judge import judge_questions
from src.logs import run_id as run_id_var
from src.models import Datasets, Results, Runs, TokenUsage
from src.rate_limit import release_concurrent_run
from src.runner import run_tests
from src.storage import get_storage
from src.validators import validate_csv_rows

logger = logging.getLogger("proof.executor")


async def _load_rows(run: Runs, session) -> list:
    dataset = session.get(Datasets, run.dataset_id)
    if dataset is None or dataset.deleted_at is not None:
        raise ValueError(f"dataset {run.dataset_id} missing or deleted")
    file_bytes = await get_storage().download(dataset.source_path)
    rows, errors = validate_csv_rows(
        list(csv.DictReader(io.StringIO(file_bytes.decode())))
    )
    if errors:
        raise ValueError(f"dataset {dataset.id} invalid: {errors[:1]}")
    return rows


def mark_stale_runs_failed() -> int:
    """Fail runs a dead worker left 'Running'. Requeued jobs set the status back."""
    with Session(engine) as session:
        result = session.exec(
            update(Runs).where(Runs.status == "Running").values(status="Failed")
        )
        session.commit()
    return int(result.rowcount or 0)


async def execute_run(
    run_id: int,
    ollama_base_url: str | None = None,
    ollama_base_url_judge: str | None = None,
    user_id: int | None = None,
) -> None:
    token = run_id_var.set(run_id)
    try:
        with Session(engine) as session:
            run = session.get(Runs, run_id)
            if run is None or run.deleted_at is not None:
                logger.warning("run %s missing or deleted, nothing to execute", run_id)
                return
            if user_id is None:
                dataset = session.get(Datasets, run.dataset_id)
                user_id = dataset.user_id if dataset is not None else None
            run.status = "Running"
            session.add(run)
            session.commit()

            try:
                rows = await _load_rows(run, session)
                provider = get_llm_provider(
                    provider=run.provider,
                    user_id=user_id,
                    session=session,
                    ollama_base_url=ollama_base_url,
                    model=run.model,
                )
                provider_judge = get_llm_provider(
                    provider=run.provider_judge,
                    user_id=user_id,
                    session=session,
                    ollama_base_url=ollama_base_url_judge,
                    model=run.judge_model,
                )

                data = await run_tests(
                    [r.model_dump() for r in rows],
                    run.system_prompt,
                    run.model,
                    provider,
                    run_id,
                    user_id,
                )
                scores = await judge_questions(
                    data,
                    run.judge_model,
                    provider_judge,
                    run.scorer_weights,
                    run_id=run_id,
                    user_id=user_id,
                )

                avg = sum(s["score"] for s in scores) / len(scores) if scores else 0.0
                all_rows = data + scores
                pick = next(
                    (r for r in all_rows if r.get("input_cost_per_1m") is not None), {}
                )
                total_cost = sum(r.get("cost_usd", 0) or 0 for r in all_rows)

                # idempotency: a retried job must not duplicate results
                session.exec(delete(Results).where(Results.run_id == run_id))
                session.add(
                    TokenUsage(
                        run_id=run_id,
                        model=run.model,
                        provider=run.provider,
                        prompt_tokens=sum(
                            r.get("input_tokens", 0) or 0 for r in all_rows
                        ),
                        completion_tokens=sum(
                            r.get("output_tokens", 0) or 0 for r in all_rows
                        ),
                        cost_usd=Decimal(str(total_cost)) if total_cost else None,
                        input_cost_per_1m=Decimal(str(pick["input_cost_per_1m"]))
                        if pick.get("input_cost_per_1m")
                        else None,
                        output_cost_per_1m=Decimal(str(pick["output_cost_per_1m"]))
                        if pick.get("output_cost_per_1m")
                        else None,
                        cached_tokens=sum(
                            r.get("cached_tokens", 0) or 0 for r in all_rows
                        ),
                        reasoning_tokens=sum(
                            r.get("reasoning_tokens", 0) or 0 for r in all_rows
                        ),
                        total_latency_s=sum(
                            r.get("latency_s", 0.0) or 0.0 for r in all_rows
                        ),
                        total_attempts=sum(r.get("attempts", 0) or 0 for r in all_rows),
                        usage_estimated=any(r.get("usage_estimated") for r in all_rows),
                    )
                )
                run.status = "Completed"
                run.avg_score = avg
                run.total = len(data)
                session.add(run)
                for idx, (row, result, score) in enumerate(
                    zip(rows, data, scores, strict=False)
                ):
                    session.add(
                        Results(
                            run_id=run_id,
                            idx=idx,
                            question=row.input,
                            expected=row.expected,
                            response=result.get("response"),
                            score=score["score"],
                            reason=score["reason"],
                        )
                    )
                session.commit()
            except Exception as e:
                logger.exception("run failed: %s: %s", type(e).__name__, e)
                session.rollback()
                run = session.get(Runs, run_id)
                if run is not None:
                    run.status = "Failed"
                    session.add(run)
                    session.commit()
    finally:
        run_id_var.reset(token)
        if user_id is not None:
            await release_concurrent_run(user_id)
