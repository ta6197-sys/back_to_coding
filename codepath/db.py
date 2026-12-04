import os
from contextlib import contextmanager
from datetime import UTC, datetime
from pathlib import Path

from sqlalchemy import (
    Boolean,
    ForeignKey,
    String,
    UniqueConstraint,
    create_engine,
    event,
    select,
)
from sqlalchemy.engine import URL
from sqlalchemy.orm import DeclarativeBase, Mapped, Session, mapped_column

from .content import CATALOG

ROOT = Path(__file__).resolve().parents[1]


def now():
    return datetime.now(UTC).isoformat(timespec="milliseconds")


class Base(DeclarativeBase):
    pass


class Problem(Base):
    __tablename__ = "problems"
    id: Mapped[int] = mapped_column(primary_key=True)
    title: Mapped[str]
    concept: Mapped[str]
    level: Mapped[int]


class Answer(Base):
    __tablename__ = "diagnostic_answers"
    question_id: Mapped[int] = mapped_column(primary_key=True)
    answer: Mapped[str]
    outcome: Mapped[str]
    created: Mapped[str] = mapped_column(default=now)


class Task(Base):
    __tablename__ = "daily_tasks"
    __table_args__ = (
        UniqueConstraint("day", "problem_id"),
        UniqueConstraint("day", "slot"),
    )
    id: Mapped[int] = mapped_column(primary_key=True)
    day: Mapped[str]
    slot: Mapped[int]
    problem_id: Mapped[int] = mapped_column(ForeignKey("problems.id"))
    category: Mapped[str]
    reason: Mapped[str]
    opened: Mapped[str | None]
    revision: Mapped[int] = mapped_column(default=0)


class DailyPlan(Base):
    __tablename__ = "daily_plans"
    day: Mapped[str] = mapped_column(primary_key=True)
    goal: Mapped[int]


class Draft(Base):
    __tablename__ = "code_history"
    __table_args__ = (UniqueConstraint("task_id", "revision"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    task_id: Mapped[int] = mapped_column(ForeignKey("daily_tasks.id"))
    revision: Mapped[int]
    code: Mapped[str]
    stdin: Mapped[str]
    created: Mapped[str] = mapped_column(default=now)


class Run(Base):
    __tablename__ = "runs"
    id: Mapped[int] = mapped_column(primary_key=True)
    draft_id: Mapped[int] = mapped_column(ForeignKey("code_history.id"))
    status: Mapped[str]
    output: Mapped[str]
    elapsed_ms: Mapped[int]
    created: Mapped[str] = mapped_column(default=now)


class Verdict(Base):
    __tablename__ = "submissions"
    id: Mapped[int] = mapped_column(primary_key=True)
    draft_id: Mapped[int] = mapped_column(ForeignKey("code_history.id"))
    request_id: Mapped[str] = mapped_column(String(36), unique=True)
    result: Mapped[str]
    helped: Mapped[bool] = mapped_column(Boolean)
    submission_no: Mapped[str]
    created: Mapped[str] = mapped_column(default=now)


def database(path=None):
    path = Path(
        path or os.environ.get("CODEPATH_DB", ROOT / "local" / "codepath.sqlite3")
    ).resolve()
    path.parent.mkdir(parents=True, exist_ok=True)
    engine = create_engine(
        URL.create("sqlite", database=str(path)), connect_args={"timeout": 10}
    )

    @event.listens_for(engine, "connect")
    def configure(connection, _record):
        connection.execute("PRAGMA foreign_keys=ON")
        connection.execute("PRAGMA journal_mode=WAL")

    Base.metadata.create_all(engine)
    with writing(engine) as db:
        existing = set(db.scalars(select(Problem.id)))
        db.add_all(
            Problem(id=i, title=t, concept=c, level=l)
            for i, t, c, l in CATALOG
            if i not in existing
        )
    return engine


@contextmanager
def writing(engine):
    with Session(engine) as session, session.begin():
        session.connection().exec_driver_sql("BEGIN IMMEDIATE")
        yield session
