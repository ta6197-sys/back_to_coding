import hashlib
import tomllib
from collections import Counter, defaultdict
from datetime import date, datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

from sqlalchemy import select

from .content import CONCEPTS, QUESTIONS
from .db import Answer, DailyPlan, Draft, Problem, Task, Verdict, Meta, PlanRating, Imported, Run, Grade, Practice, LessonCheck, StudyClock, setting
from .catalog import tier

with Path(__file__).with_name("policy.toml").open("rb") as policy_file:
    POLICY = tomllib.load(policy_file)
ZONE = ZoneInfo(POLICY["timezone"])
QUOTAS = {
    key: POLICY["slots"][key] for key in ("review", "weak", "current", "challenge")
}
WEIGHTS = tuple(
    POLICY["weights"][key]
    for key in ("weakness", "curriculum", "difficulty", "review", "diversity")
)
if any(type(n) is not int or n < 0 for n in QUOTAS.values()) or not sum(
    QUOTAS.values()
):
    raise ValueError(
        "policy.toml의 슬롯에는 0 이상의 정수를 입력하고 한 자리 이상 배정하세요."
    )
if any(w < 0 for w in WEIGHTS) or abs(sum(WEIGHTS) - 1) > 0.00001:
    raise ValueError("추천 가중치는 음수가 될 수 없고 합계가 1이어야 합니다.")


def today():
    return datetime.now(ZONE).date().isoformat()


def records(db):
    return db.execute(
        select(Verdict, Draft, Task, Problem)
        .join(Draft, Verdict.draft_id == Draft.id)
        .join(Task, Draft.task_id == Task.id)
        .join(Problem, Task.problem_id == Problem.id)
        .order_by(Verdict.id.desc())
    ).all()


def history_item(v, draft, task, p):
    return {
        "id": v.id,
        "task_id": task.id,
        "problem_id": p.id,
        "title": p.title,
        "concept": p.concept,
        "result": v.result,
        "helped": v.helped,
        "submission_no": v.submission_no,
        "revision": draft.revision,
        "created": v.created,
        "source": "백준 결과 직접 기록",
    }


def evidence(answers, entries):
    observations = defaultdict(list)
    for q in QUESTIONS:
        answer = answers.get(q["id"])
        if answer and answer.outcome != "skipped":
            observations[q["concept"]].append(float(answer.outcome == "correct"))
    # A corrected verdict replaces the previous evaluation of the same daily attempt.
    latest = {}
    for v, draft, task, problem in entries:
        latest.setdefault(task.id, (v, problem))
    by_problem = {}
    for v, p in latest.values():
        by_problem.setdefault(p.id, (v, p))
    for v, p in by_problem.values():
        observations[p.concept].append(
            (0.45 if v.helped else 1.0) if v.result == "accepted" else 0.0
        )
    return observations, latest


def profile(db):
    return {"start":6,"ceiling":12,"goal":sum(QUOTAS.values()),"github":True,
            "model":"qwen3.5:2b",**setting(db,"preferences",{})}


def assessments(entries):
    latest={}
    for v,d,t,p in entries:
        latest.setdefault(t.id,(v,d,t,p))
    return list(latest.values())


def rating(db,entries,meta):
    prefs=profile(db)
    level=min(prefs["start"],prefs["ceiling"])
    reason=f"설정한 시작 난이도 {tier(level)}에서 출발합니다."
    seen=set()
    window=[]
    previous_day=""
    for v,_,_,p in sorted(assessments(entries),key=lambda a:a[0].id):
        n=meta.get(p.id,0)
        if not n or p.id in seen or n<level-1 or n>level+2:continue
        seen.add(p.id)
        window.append(v.result=="accepted" and not v.helped)
        if len(window)<5:continue
        wins=sum(window)
        day=datetime.fromisoformat(v.created).astimezone(ZONE).date().isoformat()
        if day!=previous_day and (wins>=4 or wins<=1):
            new=max(5,min(prefs["ceiling"],level+(1 if wins>=4 else -1)))
            if new!=level:
                reason=f"서로 다른 최근 5문제 중 독립 정답 {wins}개로 {tier(level)} → {tier(new)}."
                level=new
                previous_day=day
        window=[]
    return level,reason


def error_kind(output,status):
    if status=="timeout":return "시간 초과"
    if status=="output_limit":return "출력 한도"
    for code,tag in [("TypeError","자료형"),("ValueError","값 변환"),("IndexError","인덱스"),("KeyError","키 조회"),("AttributeError","자료형·메서드"),("SyntaxError","문법"),("IndentationError","들여쓰기"),("RecursionError","재귀 깊이"),("ZeroDivisionError","0으로 나누기"),("NameError","변수 이름")]:
        if code in output:return tag
    return "실행 오류"


def progress(db,answers,entries):
    import ast
    weights={"independent":35,"correct":25,"quiz":15,"quality":10,"time":10,"review":5}
    values=defaultdict(lambda:defaultdict(list))
    distinct=defaultdict(set)
    independent=defaultdict(set)
    for q in QUESTIONS:
        a=answers.get(q["id"])
        if a and a.outcome!="skipped":values[q["concept"]]["quiz"].append(a.outcome=="correct")
    for c in db.scalars(select(LessonCheck)):values[c.concept]["quiz"].append(c.passed)
    grades=set()
    for g,e in db.execute(select(Grade,Practice).join(Practice).order_by(Grade.id.desc())):
        if e.id in grades:continue
        grades.add(e.id)
        values[e.concept]["quiz"].append(float(g.passed)*(0.45 if g.revealed else 1))
    durations=dict(db.execute(select(StudyClock.task_id,StudyClock.seconds)).all())
    samples=defaultdict(list)
    for _,_,t,p in assessments(entries):
        if durations.get(t.id,0)>=30:samples[p.concept].append(durations[t.id])
    latest_problem=set()
    for v,d,t,p in assessments(entries):
        if p.id in latest_problem:continue
        latest_problem.add(p.id)
        c=p.concept
        distinct[c].add(p.id)
        passed=v.result=="accepted"
        if passed and not v.helped:independent[c].add(p.id)
        vals=values[c]
        vals["independent"].append(float(passed and not v.helped))
        vals["correct"].append(passed)
        if t.category=="review":vals["review"].append(passed and not v.helped)
        try:
            tree=ast.parse(d.code)
            if any(isinstance(n,(ast.For,ast.While,ast.If,ast.Call)) for n in ast.walk(tree)):
                vals["quality"].append(float(not any(isinstance(n,ast.ExceptHandler) and n.type is None for n in ast.walk(tree))))
        except (SyntaxError,ValueError,RecursionError):vals["quality"].append(0)
        if durations.get(t.id,0)>=30 and len(samples[c])>=3:
            from statistics import median
            vals["time"].append(min(1,median(samples[c])/durations[t.id]))
    result={}
    for c in CONCEPTS:
        factors={k:round(sum(v)/len(v),3) for k,v in values[c].items() if v}
        score=round(100*sum(weights[k]*v for k,v in factors.items())/sum(weights[k] for k in factors)) if factors else None
        result[c]={"score":score,"observations":len(distinct[c])+len(values[c]["quiz"]),"independent":len(independent[c]),
                   "mastered":score is not None and score>=80 and len(independent[c])>=2,"factors":factors}
    return result


def review_dates(entries):
    schedule={}
    streak=Counter()
    for v,_,_,p in reversed(assessments(entries)):
        success=v.result=="accepted" and not v.helped
        streak[p.id]=streak[p.id]+1 if success else 0
        gaps=[POLICY["review"]["assisted_days"],POLICY["review"]["independent_days"],7,14,30]
        until=datetime.fromisoformat(v.created).astimezone(ZONE).date()+timedelta(days=gaps[min(streak[p.id],4)])
        schedule[p.id]=(until.isoformat(),p,v)
    return schedule


def make_plan(db,day):
    if db.get(DailyPlan,day):return
    answers={a.question_id:a for a in db.scalars(select(Answer))}
    if len(answers)!=len(QUESTIONS):return
    entries=records(db)
    meta=dict(db.execute(select(Meta.problem_id,Meta.tier)).all())
    target,reason=rating(db,entries,meta)
    prefs=profile(db)
    goal=prefs["goal"]
    db.add_all([DailyPlan(day=day,goal=goal),PlanRating(day=day,tier=target,reason=reason)])
    existing={t.problem_id:t for t in db.scalars(select(Task).where(Task.day==day))}
    if any(t.slot>0 for t in existing.values()):return
    scores=progress(db,answers,entries)
    schedule=review_dates(entries)
    solved={p.id for v,_,_,p in assessments(entries) if v.result=="accepted"}|set(db.scalars(select(Imported.problem_id)))
    due={i for i,(d,_,_) in schedule.items() if d<=day}
    due_concepts={schedule[i][1].concept for i in due}
    errors=Counter(p.concept for r,d,t,p in db.execute(select(Run,Draft,Task,Problem).join(Draft,Run.draft_id==Draft.id).join(Task,Draft.task_id==Task.id).join(Problem,Task.problem_id==Problem.id).where(Run.status!="ok").order_by(Run.id.desc()).limit(40)))
    weak={c for c,m in scores.items() if m["score"] is not None and m["score"]<60}|{c for c,n in errors.items() if n>=2}
    pool=list(db.scalars(select(Problem)))
    # Never suggest unranked starter problems as if they had a workbook tier.
    ranked=[p for p in pool if max(1,target-2)<=meta.get(p.id,0)<=min(prefs["ceiling"],target+1)]
    candidates=ranked or [p for p in pool if p.concept=="io"]
    mastered={c for c,m in scores.items() if m["mastered"]}
    prior=dict(db.execute(select(Task.problem_id,Task.day).where(Task.day<day,Task.slot>0).order_by(Task.day)).all())
    counts=Counter()
    used=set()
    quotas=QUOTAS.copy()
    recent=assessments(entries)[:5]
    if len(recent)==5 and sum(v.result=="accepted" and not v.helped for v,*_ in recent)<=1 and quotas["challenge"]:
        quotas["challenge"]-=1;quotas["weak"]+=1
    total=sum(quotas.values())
    slots={k:n*goal//total for k,n in quotas.items()}
    for k in sorted(slots,key=lambda k:-(quotas[k]*goal%total))[:goal-sum(slots.values())]:slots[k]+=1
    for cat,n in slots.items():
        for slot_in_type in range(n):
            unsolved=[p for p in candidates if p.id not in solved|used]
            group=cat
            if cat=="review":
                exact=[p for p in pool if p.id in due-used and meta.get(p.id,0)<=prefs["ceiling"]]
                similar=[p for p in unsolved if p.concept in due_concepts]
                eligible=(similar or exact) if slot_in_type%2 else (exact or similar)
            elif cat=="weak":eligible=[p for p in unsolved if p.concept in weak]
            elif cat=="challenge":eligible=[p for p in unsolved if meta.get(p.id)==target+1]
            else:eligible=unsolved
            if not eligible:group="current";eligible=unsolved
            if not eligible:continue
            desired=min(prefs["ceiling"],target+int(group=="challenge"))
            def key(p,desired=desired):
                observed=scores[p.concept]["score"]
                factors=[(1-observed/100) if observed is not None else None,
                         1 if p.concept not in mastered and all(x in mastered or x in ("io","branch","loop","sequence","sort") for x in CONCEPTS[p.concept][3]) else 0.4,
                         1/(1+abs(meta.get(p.id,0)-desired)),float(p.id in due),1/(1+counts[p.concept])]
                score=sum(w*f for w,f in zip(WEIGHTS,factors) if f is not None)/(sum(w for w,f in zip(WEIGHTS,factors) if f is not None) or 1)
                return (abs(meta.get(p.id,0)-desired),prior.get(p.id,""),-score,hashlib.sha256(f"{day}/{p.id}".encode()).digest())
            p=min(eligible,key=key)
            explain={"weak":"취약 개념 확인","current":"현재 수준 연습","challenge":"한 단계 높은 도전","review":"복습일 도래" if p.id in due else "같은 개념을 새 문제로 복습"}[group]
            desc=f"{explain} · {CONCEPTS[p.concept][0]} · {tier(meta.get(p.id))}"
            used.add(p.id);counts[p.concept]+=1
            if p.id in existing:
                t=existing[p.id];t.slot=len(used);t.category=group;t.reason=desc
            else:db.add(Task(day=day,slot=len(used),problem_id=p.id,category=group,reason=desc))
