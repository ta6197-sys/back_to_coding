import asyncio
from collections import Counter
from datetime import datetime
from typing import Literal
from fastapi import APIRouter,HTTPException,Query
from pydantic import BaseModel,Field
from sqlalchemy import func,or_,select
from sqlalchemy.orm import Session
from . import archive,catalog,coach,learning,practice
from .content import CONCEPTS
from .course import CHECKS
from .db import (Answer,Archive,DailyPlan,Draft,Grade,Imported,LessonCheck,Meta,Note,PlanRating,Practice,Problem,Run,Skill,StudyClock,Task,Turn,Verdict,apply_workbook,now,set_value,setting,writing)
from .runner import execute

class Prefs(BaseModel):
    start:int=Field(ge=5,le=12)
    ceiling:int=Field(ge=6,le=12)
    goal:int=Field(ge=1,le=100)
    github:bool
    model:str=Field(min_length=1,max_length=100,pattern=r"^[a-zA-Z0-9._:/-]+$")

class Text(BaseModel):
    text:str=Field(max_length=32000)
class Message(BaseModel):
    concept:str
    mode:Literal["개념 설명","코드 리뷰","단계별 힌트","학습 진단"]="개념 설명"
    step:int=Field(ge=1,le=5,default=1)
    question:str=Field(min_length=1,max_length=1200)
    code:str=Field(max_length=32000,default="")
    task_id:int|None=None
class CreatePractice(BaseModel):
    concept:str
    kind:str
    source:Literal["ollama","local"]="ollama"
class MakeNote(BaseModel):
    title:str=Field(min_length=1,max_length=100)
    body:str=Field(min_length=1,max_length=5000)
    task_id:int|None=None

def check_concept(c):
    if c not in CONCEPTS:raise HTTPException(422,"알 수 없는 개념입니다.")
def get(db,cls,ident):
    obj=db.get(cls,ident)
    if not obj:raise HTTPException(404,"기록을 찾을 수 없습니다.")
    return obj
def bot_context(db,c,task):
    answers={a.question_id:a for a in db.scalars(select(Answer))}
    entries=learning.records(db)
    ctx=coach.context(db,c,task)
    ctx["개념 평가"]=learning.progress(db,answers,entries)[c]
    ctx["관련 판정"]=[(p.title,v.result,v.helped) for v,_,_,p in learning.assessments(entries) if p.concept==c][:5]
    if task:
        t=get(db,Task,task);p=get(db,Problem,t.problem_id)
        ctx["문제"]=[p.id,p.title,t.reason]
    return ctx

def attempt(db,pid):
    p=get(db,Problem,pid)
    t=db.scalar(select(Task).where(Task.day==learning.today(),Task.problem_id==pid))
    if not t:
        t=Task(day=learning.today(),slot=-pid,problem_id=pid,category="extra",reason="문제 탐색 · 자유 학습")
        db.add(t);db.flush()
    return {"id":t.id,"title":p.title}

def note_row(n):
    return {"id":n.id,"title":n.title,"body":n.body,"task_id":n.task_id,"created":n.created}

def public_practice(e):
    s=e.spec
    return {"id":e.id,"title":e.title,"concept":e.concept,"kind":e.kind,"created":e.created,"draft":e.draft,
            **{k:s[k] for k in ("statement","input_rule","output_rule","starter","scalar","topic","origin","revealed")},
            "example":{"input":s["example"]["input"],"output":None if s["scalar"] else s["example"]["output"]}}

def router(app):
    r=APIRouter(prefix="/api")
    def engine():return app.state.engine

    @r.get("/library")
    def library(q:str=Query("",max_length=100),concept:str="",band:str="target",level:int=Query(0,ge=0,le=30),status:str="",page:int=Query(1,ge=1)):
        with Session(engine()) as db:
            done=set(db.scalars(select(Task.problem_id).join(Draft,Draft.task_id==Task.id).join(Verdict,Verdict.draft_id==Draft.id).where(Verdict.result=="accepted")))|set(db.scalars(select(Imported.problem_id)))
            query=select(Problem,Meta).join(Meta)
            if level:query=query.where(Meta.tier==level)
            elif band=="silver":query=query.where(Meta.tier.between(6,10))
            elif band=="gold":query=query.where(Meta.tier.between(11,12))
            elif band=="target":query=query.where(Meta.tier.between(6,12))
            elif band=="bronze":query=query.where(Meta.tier.between(1,5))
            if concept:query=query.where(Problem.id.in_(select(Skill.problem_id).where(Skill.concept==concept)))
            if q.strip():query=query.where(or_(Problem.title.contains(q.strip(),autoescape=True),Problem.id== (int(q) if q.isascii() and q.isdigit() and len(q)<12 else -1),Meta.tags.cast(__import__("sqlalchemy").String).contains(q.strip(),autoescape=True)))
            if status=="solved":query=query.where(Problem.id.in_(done))
            if status=="new":query=query.where(~Problem.id.in_(done))
            total=db.scalar(select(func.count()).select_from(query.subquery()))
            rows=list(db.execute(query.order_by(Meta.tier,Problem.id).offset((page-1)*30).limit(30)))
            skills={}
            for pid,c in db.execute(select(Skill.problem_id,Skill.concept).where(Skill.problem_id.in_([p.id for p,_ in rows]))):skills.setdefault(pid,[]).append(c)
            return {"total":total,"page":page,"size":30,"items":[{"id":p.id,"title":p.title,"concept":p.concept,"concepts":skills.get(p.id,[]),"tier":m.tier,
                "rank":catalog.tier(m.tier),"tags":m.tags,"solved":p.id in done} for p,m in rows]}

    @r.post("/library/{pid}/start")
    def start(pid:int):
        with writing(engine()) as db:return attempt(db,pid)

    @r.post("/library/refresh")
    async def sync_catalog():
        try:
            await asyncio.to_thread(catalog.refresh)
            with writing(engine()) as db:apply_workbook(db);return setting(db,"workbook",{})
        except (OSError,ValueError,KeyError,TypeError) as e:raise HTTPException(503,"문제집 갱신 실패 · 기존 목록으로 학습할 수 있습니다.") from e

    @r.get("/settings")
    def settings():
        with Session(engine()) as db:return {"preferences":learning.profile(db),"workbook":setting(db,"workbook",{}),
            "total":db.scalar(select(func.count()).select_from(Problem)),"distribution":dict(db.execute(select(Meta.tier,func.count()).group_by(Meta.tier)).all())}

    @r.put("/settings")
    def update_settings(body:Prefs):
        if body.start>body.ceiling:raise HTTPException(422,"시작 단계가 목표보다 높습니다.")
        with writing(engine()) as db:set_value(db,"preferences",body.model_dump())
        return {"ok":True}

    @r.get("/ollama")
    def model_status():
        try:return {"models":coach.models(),"online":True}
        except coach.ModelUnavailable:return {"models":[],"online":False}

    @r.post("/concepts/{c}/check")
    def lesson_check(c:str,body:Text):
        check_concept(c)
        ok=body.text.strip().casefold()==CHECKS[c][1].casefold()
        with writing(engine()) as db:db.merge(LessonCheck(concept=c,passed=ok,updated=now()))
        return {"passed":ok}

    @r.post("/tasks/{ident}/activity")
    def activity(ident:int):
        with writing(engine()) as db:
            get(db,Task,ident);row=db.get(StudyClock,ident);stamp=now()
            if row:
                delta=int((datetime.fromisoformat(stamp)-datetime.fromisoformat(row.last)).total_seconds())
                if 0<=delta<=45:row.seconds+=delta
                row.last=stamp
            else:db.add(StudyClock(task_id=ident,seconds=0,last=stamp))
        return {"ok":True}

    @r.get("/insights")
    def insights():
        with Session(engine()) as db:
            entries=learning.records(db);meta=dict(db.execute(select(Meta.problem_id,Meta.tier)).all())
            target,reason=learning.rating(db,entries,meta)
            dates=learning.review_dates(entries);day=learning.today()
            plan=db.get(PlanRating,day)
            errors=Counter();examples=[];trend={}
            for run,d,t,p in db.execute(select(Run,Draft,Task,Problem).join(Draft,Run.draft_id==Draft.id).join(Task,Draft.task_id==Task.id).join(Problem,Task.problem_id==Problem.id).where(Run.status!="ok").order_by(Run.id.desc())):
                kind=learning.error_kind(run.output,run.status);errors[(kind,p.concept)]+=1
                if len(examples)<60:examples.append({"label":kind,"title":p.title,"task":t.id,"output":run.output[-900:],"created":run.created,"revision":d.revision})
            for v,d,t,p in learning.assessments(entries):
                stamp=datetime.fromisoformat(v.created).astimezone(learning.ZONE).date().isoformat()
                bucket=trend.setdefault(stamp,[0,0,0]);bucket[0]+=1;bucket[1]+=v.result=="accepted";bucket[2]+=v.result=="accepted" and not v.helped
                if v.result!="accepted":
                    errors[(v.result,p.concept)]+=1
                    if len(examples)<120:examples.append({"label":v.result,"title":p.title,"task":t.id,"output":"","created":v.created,"revision":d.revision})
            return {"rank":catalog.tier(target),"level":target,"reason":reason,"today_rank":catalog.tier(plan.tier) if plan else None,
              "errors":[{"label":k,"concept":c,"count":v} for (k,c),v in errors.most_common()],
              "examples":sorted(examples,key=lambda x:x["created"],reverse=True),"trend":sorted(trend.items())[-60:],
              "seconds":db.scalar(select(func.sum(StudyClock.seconds))) or 0,"runs":db.scalar(select(func.count()).select_from(Run)),
              "reviews":[{"due":d,"overdue":d<=day,"id":pid,"title":p.title,"concept":p.concept,"rank":catalog.tier(meta.get(pid,0))} for pid,(d,p,_) in sorted(dates.items(),key=lambda x:x[1][0])],
              "notes":[note_row(n) for n in db.scalars(select(Note).order_by(Note.id.desc()))]}

    @r.post("/notes")
    def save_note(body:MakeNote):
        with writing(engine()) as db:
            if body.task_id:get(db,Task,body.task_id)
            n=Note(**body.model_dump());db.add(n);db.flush()
            archive.queue(db,f"note-{n.id}",{"files":{f"Learning_Notes/CodePath/{n.id}.md":f"# {n.title}\n\n{n.body}\n"}})
            return note_row(n)

    @r.get("/tutor")
    def turns(concept:str,task_id:int|None=None):
        with Session(engine()) as db:
            return [{"id":a.id,"prompt":a.prompt,"reply":a.reply,"step":a.step,"mode":a.mode} for a in reversed(list(db.scalars(select(Turn).where(Turn.concept==concept,Turn.task_id==task_id).order_by(Turn.id.desc()).limit(20))))]

    @r.post("/tutor")
    async def ask(body:Message):
        check_concept(body.concept)
        with Session(engine()) as db:
            model=learning.profile(db)["model"];ctx=bot_context(db,body.concept,body.task_id)
        try:reply=await asyncio.to_thread(coach.hint,model,body.concept,body.mode,body.step,body.question,body.code,ctx)
        except coach.ModelUnavailable as e:raise HTTPException(503,str(e)) from e
        with writing(engine()) as db:
            a=Turn(concept=body.concept,task_id=body.task_id,mode=body.mode,step=body.step,prompt=body.question,reply=reply);db.add(a)
        return {"reply":reply}

    @r.get("/practice")
    def exercises():
        with Session(engine()) as db:return {"kinds":practice.KINDS,"items":[{"id":e.id,"title":e.title,"kind":e.kind,"concept":e.concept} for e in db.scalars(select(Practice).order_by(Practice.id.desc()))]}

    @r.post("/practice")
    async def create(body:CreatePractice):
        check_concept(body.concept)
        if body.kind not in practice.KINDS:raise HTTPException(422,"지원하지 않는 문항 유형")
        with Session(engine()) as db:ctx=bot_context(db,body.concept,None);model=learning.profile(db)["model"]
        try:title,spec=await practice.build(body.concept,body.kind,model,body.source,ctx)
        except coach.ModelUnavailable as e:raise HTTPException(503,str(e)) from e
        except ValueError as e:raise HTTPException(422,str(e)) from e
        with writing(engine()) as db:
            e=Practice(concept=body.concept,kind=body.kind,title=title,spec=spec,draft=spec["starter"]);db.add(e);db.flush()
            folder=f"AI_Practice/CodePath/{e.id}"
            archive.queue(db,f"practice-{e.id}",{"files":{folder+"/README.md":f"# {title}\n\n{spec['statement']}\n\n{spec['input_rule']}\n\n{spec['output_rule']}\n",folder+"/reference.py":spec["reference"]}})
            return public_practice(e)

    @r.get("/practice/{ident}")
    def fetch_practice(ident:int):
        with Session(engine()) as db:
            e=get(db,Practice,ident)
            return {**public_practice(e),"grades":[{"passed":g.passed,"created":g.created,"revealed":g.revealed} for g in db.scalars(select(Grade).where(Grade.practice_id==ident).order_by(Grade.id.desc()))]}

    @r.put("/practice/{ident}/draft")
    def practice_draft(ident:int,body:Text):
        with writing(engine()) as db:get(db,Practice,ident).draft=body.text
        return {"ok":True}

    @r.post("/practice/{ident}/grade")
    async def grade(ident:int,body:Text):
        with writing(engine()) as db:
            e=get(db,Practice,ident);spec=e.spec;e.draft=body.text
        if spec["scalar"]:passed=body.text.strip()==spec["example"]["output"]
        else:
            passed=True
            for case in spec["cases"]:
                run=await execute(body.text,case["input"])
                if run["status"]!="ok" or run["output"].strip()!=case["output"]:passed=False;break
        with writing(engine()) as db:
            e=get(db,Practice,ident)
            db.add(Grade(practice_id=ident,answer=body.text,passed=passed,revealed=e.spec["revealed"]))
            if passed and not spec["scalar"]:archive.queue(db,f"practice-solution-{ident}-{__import__('hashlib').sha256(body.text.encode()).hexdigest()[:16]}",{"files":{f"AI_Practice/CodePath/{ident}/solution.py":body.text}})
        return {"passed":passed}

    @r.post("/practice/{ident}/solution")
    def solution(ident:int):
        with writing(engine()) as db:
            e=get(db,Practice,ident);e.spec={**e.spec,"revealed":True}
            return {"code":e.spec["reference"],"explanation":e.spec["explanation"],"answer":e.spec["example"]["output"]}

    @r.get("/archive")
    def archives():
        with Session(engine()) as db:return {"enabled":learning.profile(db)["github"],"import":setting(db,"github-import",{}),"error":setting(db,"github-error",{}),
            "jobs":[{"id":j.id,"key":j.key,"state":j.state,"detail":j.detail,"attempts":j.attempts} for j in db.scalars(select(Archive).order_by(Archive.id.desc()).limit(100))],
            "imports":[{"id":i.problem_id,"path":i.path} for i in db.scalars(select(Imported).order_by(Imported.problem_id))]}

    @r.get("/archive/imported/{pid}")
    def imported(pid:int):
        with Session(engine()) as db:
            i=get(db,Imported,pid);return {"path":i.path,"code":i.code}

    @r.post("/archive/sync")
    async def synchronize():
        with writing(engine()) as db:
            if not learning.profile(db)["github"]:raise HTTPException(409,"설정에서 GitHub 저장을 켜 주세요.")
            for j in db.scalars(select(Archive).where(Archive.state=="retry")):j.retry_at=""
        try:await asyncio.to_thread(archive.process,engine(),refresh=True)
        except RuntimeError as e:raise HTTPException(503,str(e)) from e
        return {"ok":True}
    return r
