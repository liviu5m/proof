import asyncio

import pytest
from sqlmodel import Session, SQLModel, create_engine

from src.models import Datasets, ProofUserRole, Results, Runs, Users
from src.routes.runs import get_run


@pytest.fixture
def session():
    engine = create_engine("sqlite://", connect_args={"check_same_thread": False})
    SQLModel.metadata.create_all(engine)
    with Session(engine) as s:
        yield s
        SQLModel.metadata.drop_all(engine)


def _seed(session, n=5):
    user = Users(id=1, name="u", email="u@example.com", role=ProofUserRole.MEMBER)
    session.add(user)
    session.add(
        Datasets(id=1, name="QA", source_path="1/a.csv", item_count=n, hash="h", user_id=1)
    )
    session.add(
        Runs(
            id=1,
            dataset_id=1,
            model="m",
            system_prompt="p",
            judge_model="j",
            total=n,
        )
    )
    session.add_all(
        [
            Results(run_id=1, idx=i, question=f"q{i}", response="r", score=3.0)
            for i in range(n)
        ]
    )
    session.commit()
    return user


def test_get_run_returns_all_results_by_default(session):
    user = _seed(session)

    payload = asyncio.run(get_run(run_id=1, session=session, user=user, _=user))

    assert [r["idx"] for r in payload["results"]] == [0, 1, 2, 3, 4]
    assert payload["results_total"] == 5
    assert payload["limit"] is None
    assert payload["offset"] == 0


def test_get_run_windows_results_with_limit_and_offset(session):
    user = _seed(session)

    payload = asyncio.run(
        get_run(run_id=1, session=session, limit=2, offset=1, user=user, _=user)
    )

    assert [r["idx"] for r in payload["results"]] == [1, 2]
    assert payload["results_total"] == 5
    assert payload["limit"] == 2
    assert payload["offset"] == 1


def test_get_run_clamps_limit_and_offset(session):
    user = _seed(session)

    payload = asyncio.run(
        get_run(run_id=1, session=session, limit=9999, offset=-4, user=user, _=user)
    )

    assert payload["limit"] == 500
    assert payload["offset"] == 0
