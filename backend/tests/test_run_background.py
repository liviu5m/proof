import os
import sys
from unittest.mock import AsyncMock

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "../src")))

import pytest
from sqlmodel import Session

from src import executor as executor_mod
from src.models import Datasets, Runs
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
    monkeypatch.setattr(executor_mod, "engine", test_engine)
    monkeypatch.setattr(executor_mod, "_load_rows", AsyncMock(return_value=[]))

    monkeypatch.setattr(executor_mod, "get_llm_provider", lambda **kwargs: object())
    monkeypatch.setattr(
        executor_mod, "run_tests", AsyncMock(return_value=[{"response": "a"}])
    )
    monkeypatch.setattr(
        executor_mod,
        "judge_questions",
        AsyncMock(return_value=[{"score": 4.0, "reason": "ok"}]),
    )
    monkeypatch.setattr(executor_mod, "release_concurrent_run", release)

    await executor_mod.execute_run(run_id)

    with Session(test_engine) as session:
        run = session.get(Runs, run_id)
    assert run.status == "Completed"
    assert run.avg_score == 4.0
    release.assert_awaited_once_with(1)


@pytest.mark.asyncio
async def test_execute_run_marks_failed_and_releases_slot(monkeypatch):
    run_id = _seed_run()
    release = AsyncMock()
    monkeypatch.setattr(executor_mod, "engine", test_engine)
    monkeypatch.setattr(executor_mod, "_load_rows", AsyncMock(return_value=[]))

    monkeypatch.setattr(executor_mod, "get_llm_provider", lambda **kwargs: object())
    monkeypatch.setattr(
        executor_mod, "run_tests", AsyncMock(side_effect=RuntimeError("provider down"))
    )
    monkeypatch.setattr(executor_mod, "release_concurrent_run", release)

    await executor_mod.execute_run(run_id)

    with Session(test_engine) as session:
        run = session.get(Runs, run_id)
    assert run.status == "Failed"
    release.assert_awaited_once_with(1)


@pytest.mark.asyncio
async def test_execute_run_releases_slot_when_run_missing(monkeypatch):
    """A deleted run must still free the user's slot, so take it from the job."""
    release = AsyncMock()
    monkeypatch.setattr(executor_mod, "engine", test_engine)
    monkeypatch.setattr(executor_mod, "release_concurrent_run", release)

    await executor_mod.execute_run(999_999, user_id=7)

    release.assert_awaited_once_with(7)


def test_mark_stale_runs_failed(monkeypatch):
    run_id = _seed_run()
    monkeypatch.setattr(executor_mod, "engine", test_engine)
    with Session(test_engine) as session:
        run = session.get(Runs, run_id)
        run.status = "Running"
        session.add(run)
        session.commit()

    assert executor_mod.mark_stale_runs_failed() >= 1

    with Session(test_engine) as session:
        assert session.get(Runs, run_id).status == "Failed"
