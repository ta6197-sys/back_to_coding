import hashlib
import tomllib
from collections import Counter, defaultdict
from datetime import date, datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

from sqlalchemy import select

from .content import CONCEPTS, QUESTIONS
from .db import Answer, DailyPlan, Draft, Problem, Task, Verdict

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


def make_plan(db, day):
    if db.get(DailyPlan, day):
        return
    answers = {a.question_id: a for a in db.scalars(select(Answer))}
    if len(answers) != len(QUESTIONS):
        return
    db.add(DailyPlan(day=day, goal=sum(QUOTAS.values())))
    if db.scalar(select(Task.id).where(Task.day == day).limit(1)):
        return
    observed, latest = evidence(answers, records(db))
    scores = {k: sum(v) / len(v) for k, v in observed.items() if v}
    ready = {k for k, s in scores.items() if s >= 0.6}
    if answers[3].outcome == "correct":
        ready.update(["io", "loop"])
    # Reachability allows placement into the assessed sequence without inventing mastery.
    available = [k for k, (_, _, _, deps) in CONCEPTS.items() if set(deps) <= ready]
    weak = {k for k in available if k in scores and scores[k] < 0.6}
    focus = next((k for k in available if k not in ready), available[-1])
    target = {"io": 1, "branch": 2, "loop": 2, "sequence": 3, "sort": 4}[focus]
    solved = {p.id for v, p in latest.values() if v.result == "accepted"}
    last_seen, due = set(), set()
    recent = []
    for v, p in latest.values():
        if p.id in last_seen:
            continue
        last_seen.add(p.id)
        if len(recent) < 5:
            recent.append((v, p))
        completed = datetime.fromisoformat(v.created).astimezone(ZONE).date()
        gap = POLICY["review"][
            "independent_days"
            if v.result == "accepted" and not v.helped
            else "assisted_days"
        ]
        if completed + timedelta(days=gap) <= date.fromisoformat(day):
            due.add(p.id)
    quotas = QUOTAS.copy()
    if len(recent) == 5:
        independent = sum(v.result == "accepted" and not v.helped for v, _ in recent)
        if independent >= 4:
            target = min(5, target + 1)
        elif independent <= 1 and quotas["challenge"] > 0:
            target = max(1, target - 1)
            quotas["weak"] += 1
            quotas["challenge"] -= 1
    pool = [p for p in db.scalars(select(Problem)) if p.concept in available]
    used, counts = set(), Counter()
    last_offered = {}
    for pid, when in db.execute(
        select(Task.problem_id, Task.day).where(Task.day < day).order_by(Task.day)
    ):
        last_offered[pid] = when
    slot = 0
    for category, count in quotas.items():
        for _ in range(count):
            candidates = [
                p
                for p in pool
                if p.id not in used and (p.id not in solved or category == "review")
            ]
            if category == "review":
                eligible = [p for p in candidates if p.id in due]
            elif category == "weak":
                eligible = [p for p in candidates if p.concept in weak]
            elif category == "challenge":
                eligible = [p for p in candidates if p.level == target + 1]
            else:
                eligible = [p for p in candidates if p.concept == focus]
            actual = category
            if not eligible:
                actual = "current"
                candidates = [p for p in candidates if p.id not in solved]
                eligible = [p for p in candidates if p.concept == focus] or candidates
            if not eligible:
                continue

            def rank(p, desired_level=target + (actual == "challenge")):
                factors = [
                    1 - scores[p.concept] if p.concept in scores else None,
                    float(p.concept == focus),
                    1 / (1 + abs(p.level - desired_level)),
                    float(p.id in due),
                    1 / (1 + counts[p.concept]),
                ]
                weight = sum(w for w, f in zip(WEIGHTS, factors) if f is not None)
                value = (
                    sum(w * f for w, f in zip(WEIGHTS, factors) if f is not None)
                    / weight
                    if weight
                    else 0
                )
                tie = hashlib.sha256(f"{day}/{p.id}".encode()).digest()
                return (-value, last_offered.get(p.id, ""), tie)

            pick = min(eligible, key=rank)
            name = CONCEPTS[pick.concept][0]
            reasons = {
                "weak": f"진단·풀이에서 다시 확인할 {name} 문제예요.",
                "review": f"복습일이 된 {name} 문제예요.",
                "current": f"지금 연습할 {name} 개념에 맞아요.",
                "challenge": f"{name}에서 목표보다 한 단계 높은 문제예요.",
            }
            slot += 1
            db.add(
                Task(
                    day=day,
                    slot=slot,
                    problem_id=pick.id,
                    category=actual,
                    reason=reasons[actual],
                )
            )
            used.add(pick.id)
            counts[pick.concept] += 1
