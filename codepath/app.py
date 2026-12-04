from contextlib import asynccontextmanager
from typing import Literal
from uuid import UUID

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session
from starlette.middleware.trustedhost import TrustedHostMiddleware

from . import archive, catalog, jobs, learning, study
from .course import CHECKS
from .db import Meta,PlanRating,Turn
from .content import CASES, CONCEPTS, QUESTIONS
from .db import (
    ROOT,
    Answer,
    DailyPlan,
    Draft,
    Problem,
    Run,
    Task,
    Verdict,
    database,
    now,
    writing,
)
from .runner import RunnerUnavailable, execute


class ResponseInput(BaseModel):
    answer: str = Field(default="", max_length=12_000, pattern=r"^[^\x00]*$")
    skip: bool = False


class DraftInput(BaseModel):
    revision: int = Field(ge=0)
    code: str = Field(max_length=32_000, pattern=r"^[^\x00]*$")
    stdin: str = Field(max_length=32_000)


class VersionInput(BaseModel):
    revision: int = Field(ge=1)


class VerdictInput(VersionInput):
    request_id: UUID
    result: Literal["accepted", "wrong", "timeout", "runtime"]
    helped: bool = False
    submission_no: str = Field(default="", pattern=r"^[0-9]{0,18}$")


def require_task(db, ident):
    task = db.get(Task, ident)
    if not task:
        raise HTTPException(404, "풀이를 찾을 수 없습니다.")
    return task


def draft_at(db, task_id, revision):
    draft = db.scalar(
        select(Draft).where(Draft.task_id == task_id, Draft.revision == revision)
    )
    if not draft:
        raise HTTPException(409, "저장된 코드 버전을 찾을 수 없습니다.")
    return draft


def latest_run(db, task_id):
    row = db.execute(
        select(Run, Draft.revision)
        .join(Draft)
        .where(Draft.task_id == task_id)
        .order_by(Run.id.desc())
        .limit(1)
    ).first()
    if not row:
        return None
    run, rev = row
    return {
        "status": run.status,
        "output": run.output,
        "elapsed_ms": run.elapsed_ms,
        "revision": rev,
    }


def create_app(path=None):
    @asynccontextmanager
    async def lifespan(app):
        app.state.engine = database(path)
        scheduler=jobs.start(app.state.engine) if path is None and __import__("os").environ.get("CODEPATH_JOBS","1")=="1" else None
        try:
            yield
        finally:
            if scheduler:scheduler.shutdown(wait=True)
            app.state.engine.dispose()

    app = FastAPI(title="CodePath", version="0.2.0", lifespan=lifespan)
    app.add_middleware(
        TrustedHostMiddleware, allowed_hosts=["localhost", "127.0.0.1", "[::1]"]
    )

    @app.middleware("http")
    async def local_origin(req: Request, call_next):
        if req.method not in {"GET", "HEAD", "OPTIONS"}:
            origin = req.headers.get("origin")
            if origin and origin != f"{req.url.scheme}://{req.headers.get('host')}":
                return JSONResponse(
                    {"detail": "허용되지 않은 요청 출처입니다."}, status_code=403
                )
            if req.headers.get("sec-fetch-site") == "cross-site":
                return JSONResponse(
                    {"detail": "로컬 학습 화면에서 요청해 주세요."}, status_code=403
                )
        return await call_next(req)

    @app.exception_handler(RunnerUnavailable)
    async def no_runner(req, exc):
        return JSONResponse(
            {
                "detail": "Docker 연결과 실행 이미지를 확인한 뒤 다시 시도하세요. 작성한 코드는 보관됩니다."
            },
            status_code=503,
        )

    @app.get("/api/workspace")
    def workspace():
        with Session(app.state.engine) as db:
            answers = {a.question_id: a for a in db.scalars(select(Answer))}
            entries = learning.records(db)
            latest={t.id:(v,p) for v,_,t,p in learning.assessments(entries)}
            progress=learning.progress(db,answers,entries)
            meta=dict(db.execute(select(Meta.problem_id,Meta.tier)).all())
            target, reason=learning.rating(db,entries,meta)
            day = learning.today()
            plan = db.get(DailyPlan, day)
            tasks = [
                {
                    "id": t.id,
                    "slot": t.slot,
                    "problem_id": p.id,
                    "title": p.title,
                    "concept": p.concept,
                    "level": p.level,
                    "rank":catalog.tier(meta.get(p.id)),
                    "category": t.category,
                    "reason": t.reason,
                    "status": latest[t.id][0].result
                    if t.id in latest
                    else ("started" if t.opened else "new"),
                }
                for t, p in db.execute(
                    select(Task, Problem)
                    .join(Problem)
                    .where(Task.day == day,Task.slot>0)
                    .order_by(Task.slot)
                )
            ]
            concepts = [
                {
                    "id": k,
                    "title": v[0],
                    "lesson": v[1],
                    "example": v[2],
                    "prerequisites": v[3],
                    **progress[k], "check":CHECKS[k][0],
                }
                for k, v in CONCEPTS.items()
            ]
            return {
                "day": day,
                "questions": [
                    dict(
                        **q,
                        outcome=answers[q["id"]].outcome
                        if q["id"] in answers
                        else None,
                    )
                    for q in QUESTIONS
                ],
                "tasks": tasks,
                "concepts": concepts,
                "planned": bool(plan),
                "target_rank":catalog.tier(target),"adjustment":reason,
                "plan_rank":catalog.tier(db.get(PlanRating,day).tier) if db.get(PlanRating,day) else None,
                "timezone": learning.ZONE.key,
                "goal": plan.goal if plan else learning.profile(db)["goal"],
                "history": [learning.history_item(*entry) for entry in entries],
            }

    @app.post("/api/diagnostics/{question}")
    async def assess(question: int, body: ResponseInput):
        if question not in range(1, len(QUESTIONS) + 1):
            raise HTTPException(404, "진단 문항을 찾을 수 없습니다.")
        if not body.skip and not body.answer.strip():
            raise HTTPException(422, "답을 입력하거나 건너뛰기를 선택하세요.")

        def prior(db):
            saved = db.get(Answer, question)
            if saved and (
                saved.answer != body.answer or (saved.outcome == "skipped") != body.skip
            ):
                raise HTTPException(409, "이미 제출한 진단 문항입니다.")
            return saved

        with Session(app.state.engine) as db:
            saved = prior(db)
            if saved:
                return {"outcome": saved.outcome}
            if question > 1 and not db.get(Answer, question - 1):
                raise HTTPException(409, "이전 문항을 먼저 완료하세요.")
        outcome = "skipped"
        if not body.skip:
            if question == 1:
                passed = body.answer.strip() == "222"
            else:
                passed = True
                for stdin, expected in CASES[question]:
                    result = await execute(body.answer, stdin)
                    if result["status"] != "ok" or result["output"].strip() != expected:
                        passed = False
                        break
            outcome = "correct" if passed else "incorrect"
        with writing(app.state.engine) as db:
            saved = prior(db)
            if not saved:
                db.add(
                    Answer(question_id=question, answer=body.answer, outcome=outcome)
                )
        return {"outcome": outcome}

    @app.post("/api/daily-plans")
    def plan():
        with writing(app.state.engine) as db:
            if len(list(db.scalars(select(Answer.question_id)))) != len(QUESTIONS):
                raise HTTPException(409, "진단을 먼저 마쳐 주세요.")
            day = learning.today()
            learning.make_plan(db, day)
            return {"day": day}

    @app.post("/api/tasks/{ident}/open")
    def open_task(ident: int):
        with writing(app.state.engine) as db:
            t = require_task(db, ident)
            if not t.opened:
                t.opened = now()
            p = db.get(Problem, t.problem_id)
            draft = draft_at(db, t.id, t.revision) if t.revision else None
            items = [
                learning.history_item(*entry)
                for entry in learning.records(db)
                if entry[2].id == ident
            ]
            return {
                "id": t.id,
                "problem_id": p.id,
                "title": p.title,
                "concept": p.concept,
                "level": p.level,
                "day": t.day,
                "reason": t.reason,
                "revision": t.revision,
                "code": draft.code if draft else "",
                "stdin": draft.stdin if draft else "",
                "run": latest_run(db, t.id),
                "history": items,
            }

    @app.put("/api/tasks/{ident}/draft")
    def save(ident: int, body: DraftInput):
        with writing(app.state.engine) as db:
            t = require_task(db, ident)
            if t.revision:
                current = draft_at(db, ident, t.revision)
                if current.code == body.code and current.stdin == body.stdin:
                    return {"revision": t.revision}
            if t.revision != body.revision:
                raise HTTPException(
                    409,
                    "다른 탭에서 수정한 버전이 있습니다. 현재 코드를 복사한 후 다시 여세요.",
                )
            t.revision += 1
            db.add(
                Draft(
                    task_id=t.id, revision=t.revision, code=body.code, stdin=body.stdin
                )
            )
            return {"revision": t.revision}

    @app.post("/api/tasks/{ident}/runs")
    async def run_code(ident: int, body: VersionInput):
        with Session(app.state.engine) as db:
            d = draft_at(db, ident, body.revision)
            key, code, stdin = d.id, d.code, d.stdin
        result = await execute(code, stdin)
        with writing(app.state.engine) as db:
            db.add(Run(draft_id=key, **result))
        return dict(**result, revision=body.revision)

    @app.post("/api/tasks/{ident}/verdicts")
    def verdict(ident: int, body: VerdictInput):
        with writing(app.state.engine) as db:
            d = draft_at(db, ident, body.revision)
            if not d.code.strip():
                raise HTTPException(422, "제출한 코드를 입력해 주세요.")
            key = str(body.request_id)
            data = {
                "draft_id": d.id,
                "result": body.result,
                "helped": body.helped,
                "submission_no": body.submission_no,
            }
            saved = db.scalar(select(Verdict).where(Verdict.request_id == key))
            if saved and saved.helped and db.scalar(select(Turn.id).where(Turn.task_id==ident,Turn.created<=saved.created).limit(1)):data["helped"]=True
            if saved and any(getattr(saved, k) != v for k, v in data.items()):
                raise HTTPException(409, "이 요청 번호가 다른 판정에 사용됐습니다.")
            if not saved:
                saved = Verdict(request_id=key, **data)
                if db.scalar(select(Turn.id).where(Turn.task_id==ident).limit(1)):saved.helped=True
                db.add(saved)
                db.flush()
                archive.enqueue_verdict(db,saved)
            return {"id": saved.id}

    @app.get("/api/submissions/{ident}")
    def submission(ident: int):
        with Session(app.state.engine) as db:
            v = db.get(Verdict, ident)
            if not v:
                raise HTTPException(404, "기록을 찾을 수 없습니다.")
            d = db.get(Draft, v.draft_id)
            return {"code": d.code, "stdin": d.stdin, "revision": d.revision}

    app.include_router(study.router(app))
    dist = ROOT / "web" / "dist"
    if dist.is_dir():
        app.mount("/", StaticFiles(directory=dist, html=True), name="web")
    return app


app = create_app()
