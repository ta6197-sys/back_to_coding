import os
from contextlib import contextmanager
from datetime import UTC, datetime
from pathlib import Path

from sqlalchemy import (
    Boolean,
    JSON,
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

    if path.is_file() and path.stat().st_size:
        import sqlite3
        with sqlite3.connect(path) as src:
            old=src.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall()
            backup=path.with_name(path.name+".before-study-v2.bak")
            if ("daily_tasks",) in old and ("problem_metadata",) not in old and not backup.exists():
                with sqlite3.connect(backup) as dest:src.backup(dest)
    Base.metadata.create_all(engine)
    with writing(engine) as db:
        existing = set(db.scalars(select(Problem.id)))
        db.add_all(
            Problem(id=i, title=t, concept=c, level=l)
            for i, t, c, l in CATALOG
            if i not in existing
        )
        db.flush()
        apply_workbook(db)
    return engine


@contextmanager
def writing(engine):
    with Session(engine) as session, session.begin():
        session.connection().exec_driver_sql("BEGIN IMMEDIATE")
        yield session


class Setting(Base):
    __tablename__="settings"
    name:Mapped[str]=mapped_column(primary_key=True)
    value:Mapped[dict]=mapped_column(JSON)


class Meta(Base):
    __tablename__="problem_metadata"
    problem_id:Mapped[int]=mapped_column(ForeignKey("problems.id"),primary_key=True)
    tier:Mapped[int]=mapped_column(index=True)
    tags:Mapped[list]=mapped_column(JSON)
    source:Mapped[str]
    updated:Mapped[str]=mapped_column(default=now)


class Skill(Base):
    __tablename__="problem_concepts"
    problem_id:Mapped[int]=mapped_column(ForeignKey("problems.id"),primary_key=True)
    concept:Mapped[str]=mapped_column(primary_key=True,index=True)


class PlanRating(Base):
    __tablename__="plan_rating"
    day:Mapped[str]=mapped_column(primary_key=True)
    tier:Mapped[int]
    reason:Mapped[str]


class LessonCheck(Base):
    __tablename__="concept_checks"
    concept:Mapped[str]=mapped_column(primary_key=True)
    passed:Mapped[bool]
    updated:Mapped[str]=mapped_column(default=now)


class Turn(Base):
    __tablename__="agent_conversations"
    id:Mapped[int]=mapped_column(primary_key=True)
    task_id:Mapped[int | None]=mapped_column(ForeignKey("daily_tasks.id"))
    concept:Mapped[str]
    mode:Mapped[str]
    step:Mapped[int]
    prompt:Mapped[str]
    reply:Mapped[str]
    created:Mapped[str]=mapped_column(default=now)


class Practice(Base):
    __tablename__="generated_problems"
    id:Mapped[int]=mapped_column(primary_key=True)
    concept:Mapped[str]
    kind:Mapped[str]
    title:Mapped[str]
    spec:Mapped[dict]=mapped_column(JSON)
    draft:Mapped[str]=mapped_column(default="")
    created:Mapped[str]=mapped_column(default=now)


class Grade(Base):
    __tablename__="practice_results"
    id:Mapped[int]=mapped_column(primary_key=True)
    practice_id:Mapped[int]=mapped_column(ForeignKey("generated_problems.id"))
    answer:Mapped[str]
    passed:Mapped[bool]
    revealed:Mapped[bool]
    created:Mapped[str]=mapped_column(default=now)


class Note(Base):
    __tablename__="learning_notes"
    id:Mapped[int]=mapped_column(primary_key=True)
    task_id:Mapped[int | None]=mapped_column(ForeignKey("daily_tasks.id"))
    title:Mapped[str]
    body:Mapped[str]
    created:Mapped[str]=mapped_column(default=now)


class Archive(Base):
    __tablename__="github_sync"
    id:Mapped[int]=mapped_column(primary_key=True)
    key:Mapped[str]=mapped_column(unique=True)
    payload:Mapped[dict]=mapped_column(JSON)
    state:Mapped[str]=mapped_column(default="pending")
    detail:Mapped[str]=mapped_column(default="")
    attempts:Mapped[int]=mapped_column(default=0)
    retry_at:Mapped[str]=mapped_column(default="")
    created:Mapped[str]=mapped_column(default=now)


class Imported(Base):
    __tablename__="imported_solutions"
    problem_id:Mapped[int]=mapped_column(primary_key=True)
    path:Mapped[str]
    code:Mapped[str]
    commit:Mapped[str]


class StudyClock(Base):
    __tablename__="study_activity"
    task_id:Mapped[int]=mapped_column(ForeignKey("daily_tasks.id"),primary_key=True)
    seconds:Mapped[int]=mapped_column(default=0)
    last:Mapped[str]


def setting(db,key,default):
    item=db.get(Setting,key)
    return item.value if item else default


def set_value(db,key,value):
    db.merge(Setting(name=key,value=value))


def apply_workbook(db):
    from .catalog import read
    from sqlalchemy import delete
    data=read()
    if not db.scalar(select(Meta.problem_id).limit(1)):
        for i,_,c,level in CATALOG:
            db.add(Meta(problem_id=i,tier=0,tags=[],source="CodePath 기초 목록"))
            db.add(Skill(problem_id=i,concept=c))
        db.flush()
    if not data["revision"] or setting(db,"workbook",{}).get("revision")==data["revision"]:return
    for i,title,tier,tags,skills in data["rows"]:
        p=db.get(Problem,i)
        if not p:
            p=Problem(id=i,title=title,concept=skills[0],level=tier)
            db.add(p)
            db.flush()
        else:
            p.title=title
        db.merge(Meta(problem_id=i,tier=tier,tags=tags,source="tony9402/baekjoon",updated=now()))
        db.execute(delete(Skill).where(Skill.problem_id==i))
        for c in dict.fromkeys([p.concept,*skills]):db.add(Skill(problem_id=i,concept=c))
    set_value(db,"workbook",{"revision":data["revision"],"count":len(data["rows"]),"updated":now()})
