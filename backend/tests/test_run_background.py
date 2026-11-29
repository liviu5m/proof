import os
import sys
from unittest.mock import AsyncMock

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "../src")))

import pytest
from sqlmodel import Session

from src.models import Datasets, Runs
from src.routes import runs as runs_mod
from tests.conftest import test_engine


def _seed_run() -> int:
    with Session(test_engine) as session:
        dataset = Datasets(
            name="bg-dataset",
            source_path="bg.csv",
            item_count=1,
            hash="bg-hash",
            user_id=1,
        )
        session.add(dataset)
        session.commit()
        session.refresh(dataset)
        run = Runs(
            dataset_id=dataset.id,
            model="m",
            provider="google",
            provider_judge="google",
            system_prompt="p",
            judge_model="j",
            total=0,
        )
        session.add(run)
        session.commit()
        session.refresh(run)
        return run.id  # type: ignore[return-value]


@pytest.mark.asyncio
async def test_execute_run_marks_completed(monkeypatch):
    run_id = _seed_run()
    release = AsyncMock()
    # one engine only: two sqlite engines on the same file deadlock each other
    monkeypatch.setattr(runs_mod, "engine", test_engine)

    monkeypatch.setattr(runs_mod, "get_llm_provider", lambda **kwargs: object())
    monkeypatch.setattr(
        runs_mod, "run_tests", AsyncMock(return_value=[{"response": "a"}])
    )
    monkeypatch.setattr(
        runs_mod,
        "judge_questions",
        AsyncMock(return_value=[{"score": 4.0, "reason": "ok"}]),
    )
    monkeypatch.setattr(runs_mod, "release_concurrent_run", release)

    await runs_mod._execute_run(
        run_id=run_id,
        user_id=1,
        rows_as_dicts=[{"input": "q"}],
        rows=[],
        system_prompt="p",
        model="m",
        provider_name="google",
        judge_model="j",
        judge_provider="google",
        ollama_base_url=None,
        ollama_base_url_judge=None,
        scorer_weights=None,
    )

    with Session(test_engine) as session:
        run = session.get(Runs, run_id)
    assert run.status == "Completed"
    assert run.avg_score == 4.0
    release.assert_awaited_once_with(1)


@pytest.mark.asyncio
async def test_execute_run_marks_failed_and_releases_slot(monkeypatch):
    run_id = _seed_run()
    release = AsyncMock()
    monkeypatch.setattr(runs_mod, "engine", test_engine)

    monkeypatch.setattr(runs_mod, "get_llm_provider", lambda **kwargs: object())
    monkeypatch.setattr(
        runs_mod, "run_tests", AsyncMock(side_effect=RuntimeError("provider down"))
    )
    monkeypatch.setattr(runs_mod, "release_concurrent_run", release)

    await runs_mod._execute_run(
        run_id=run_id,
        user_id=1,
        rows_as_dicts=[{"input": "q"}],
        rows=[],
        system_prompt="p",
        model="m",
        provider_name="google",
        judge_model="j",
        judge_provider="google",
        ollama_base_url=None,
        ollama_base_url_judge=None,
        scorer_weights=None,
    )

    with Session(test_engine) as session:
        run = session.get(Runs, run_id)
    assert run.status == "Failed"
    release.assert_awaited_once_with(1)
