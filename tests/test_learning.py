from concurrent.futures import ThreadPoolExecutor
from datetime import date, timedelta
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient

from codepath import catalog, learning
from codepath.app import create_app
from codepath.runner import RunnerUnavailable


def client_at(path):
    return TestClient(create_app(path), base_url="http://127.0.0.1")


def skip_diagnosis(client):
    for i in (1, 2, 3):
        assert (
            client.post(f"/api/diagnostics/{i}", json={"skip": True}).status_code == 200
        )


def state(client):
    return client.get("/api/workspace").json()


@pytest.fixture
def ranked_workbook(tmp_path, monkeypatch):
    monkeypatch.setenv("CODEPATH_CATALOG", str(tmp_path / "workbook.json"))
    rows = []
    concepts = ["io", "branch", "loop", "sort"]
    for level in (5, 6, 7, 8):
        for index in range(20):
            pid = 900000 + level * 100 + index
            rows.append([pid, f"연습 {pid}", level, [], [concepts[index % 4]]])
    catalog.save(rows, "test-workbook")


def test_daily_plan_and_restart(tmp_path, monkeypatch):
    path = tmp_path / "study.db"
    with client_at(path) as client:
        assert client.post("/api/daily-plans").status_code == 409
        skip_diagnosis(client)
        with ThreadPoolExecutor(4) as ex:
            assert all(
                r.status_code == 200
                for r in ex.map(lambda _: client.post("/api/daily-plans"), range(4))
            )
        tasks = state(client)["tasks"]
        assert len(tasks) == len({t["problem_id"] for t in tasks}) == 10
        base = "/api/tasks/" + str(tasks[0]["id"])
        opened = client.post(base + "/open").json()
        assert opened["revision"] == 0
        body = {"revision": 0, "code": "print(1)", "stdin": "first"}
        assert client.put(base + "/draft", json=body).json() == {"revision": 1}
        assert client.put(base + "/draft", json=body).json() == {"revision": 1}
        assert (
            client.put(base + "/draft", json=dict(body, code="late")).status_code == 409
        )
        data = {
            "revision": 1,
            "result": "accepted",
            "helped": True,
            "request_id": str(uuid4()),
        }
        ident = client.post(base + "/verdicts", json=data).json()["id"]
        assert client.post(base + "/verdicts", json=data).json()["id"] == ident
        assert (
            client.post(base + "/verdicts", json=dict(data, helped=False)).status_code
            == 409
        )
        assert (
            client.put(
                base + "/draft", json=dict(body, revision=1, code="print(2)")
            ).status_code
            == 200
        )
    with client_at(path) as client:
        s = state(client)
        assert [t["problem_id"] for t in tasks] == [t["problem_id"] for t in s["tasks"]]
        assert len(s["history"]) == 1 and s["history"][0]["helped"]
        assert s["tasks"][0]["status"] == "accepted"
        assert client.post(base + "/open").json()["code"] == "print(2)"
        assert client.get(f"/api/submissions/{ident}").json()["code"] == "print(1)"
        monkeypatch.setattr(
            learning,
            "today",
            lambda: (date.fromisoformat(s["day"]) + timedelta(days=1)).isoformat(),
        )
        client.post("/api/daily-plans")
        tomorrow = state(client)["tasks"]
        assert len({t["problem_id"] for t in tomorrow}) == 10
        assert any(
            t["problem_id"] == tasks[0]["problem_id"] and t["category"] == "review"
            for t in tomorrow
        )


def test_diagnostic_and_unavailable_runner(tmp_path, monkeypatch):
    async def offline(*args):
        raise RunnerUnavailable

    monkeypatch.setattr("codepath.app.execute", offline)
    with client_at(tmp_path / "study.db") as client:
        assert client.post("/api/diagnostics/3", json={"skip": True}).status_code == 409
        assert (
            client.post("/api/diagnostics/1", json={"answer": "222"}).json()["outcome"]
            == "correct"
        )
        assert (
            client.post("/api/diagnostics/2", json={"answer": "print(12)"}).status_code
            == 503
        )
        assert state(client)["questions"][1]["outcome"] is None
        assert client.post("/api/diagnostics/2", json={"skip": True}).status_code == 200
        assert client.post("/api/diagnostics/3", json={"skip": True}).status_code == 200
        client.post("/api/daily-plans")
        base = "/api/tasks/" + str(state(client)["tasks"][0]["id"])
        client.put(
            base + "/draft", json={"revision": 0, "code": "print(1)", "stdin": ""}
        )
        assert client.post(base + "/runs", json={"revision": 1}).status_code == 503
        assert client.post(base + "/open").json()["code"] == "print(1)"
        assert (
            client.post(
                "/api/daily-plans", headers={"Origin": "https://external.example"}
            ).status_code
            == 403
        )
        assert (
            client.get(
                "/api/workspace", headers={"Host": "external.example"}
            ).status_code
            == 400
        )


def test_personalized_slots_and_frozen_goal(tmp_path, monkeypatch, ranked_workbook):
    async def valid_fix(code, stdin):
        return {"status": "ok", "output": str(int(stdin) + 5)}

    monkeypatch.setattr("codepath.app.execute", valid_fix)
    with client_at(tmp_path / "beginner.db") as beginner:
        beginner.post("/api/diagnostics/1", json={"answer": "6"})
        beginner.post("/api/diagnostics/2", json={"skip": True})
        beginner.post("/api/diagnostics/3", json={"skip": True})
        beginner.post("/api/daily-plans")
        tasks = state(beginner)["tasks"]
        assert len(tasks) == 10
        weak = [t for t in tasks if t["category"] == "weak"]
        assert len(weak) == 3 and all(t["concept"] == "io" for t in weak)
        assert sum(t["rank"] == "Silver V" for t in tasks) == 8
        assert sum(t["rank"] == "Silver IV" for t in tasks) == 2
    with client_at(tmp_path / "advanced.db") as advanced:
        advanced.post("/api/diagnostics/1", json={"answer": "222"})
        advanced.post("/api/diagnostics/2", json={"answer": "print(int(input())+5)"})
        advanced.post("/api/diagnostics/3", json={"skip": True})
        advanced.post("/api/daily-plans")
        first = state(advanced)
        assert first["target_rank"] == first["plan_rank"] == "Silver V"
        assert not any(t["category"] == "weak" for t in first["tasks"])
        monkeypatch.setitem(learning.QUOTAS, "current", 1)
        advanced.post("/api/daily-plans")
        assert state(advanced)["goal"] == 10
        day = date.fromisoformat(first["day"]) + timedelta(days=1)
        monkeypatch.setattr(learning, "today", lambda: day.isoformat())
        advanced.post("/api/daily-plans")
        assert len(state(advanced)["tasks"]) == 8


@pytest.mark.parametrize(
    "result,helped,expected",
    [("accepted", False, "Silver IV"), ("wrong", False, "Bronze I"),
     ("accepted", True, "Bronze I")],
)
def test_next_plan_adapts_to_distinct_attempts(
    tmp_path, monkeypatch, ranked_workbook, result, helped, expected
):
    with client_at(tmp_path / "adaptive.db") as client:
        skip_diagnosis(client)
        client.post("/api/daily-plans").raise_for_status()
        first = state(client)
        for task in first["tasks"][:5]:
            base = f"/api/tasks/{task['id']}"
            draft = {"revision": 0, "code": "print(1)", "stdin": ""}
            client.put(base + "/draft", json=draft).raise_for_status()
            client.post(base + "/verdicts", json={
                "revision": 1, "request_id": str(uuid4()),
                "result": result, "helped": helped
            }).raise_for_status()
        assert state(client)["plan_rank"] == "Silver V"
        assert state(client)["target_rank"] == expected
        tomorrow = date.fromisoformat(first["day"]) + timedelta(days=1)
        monkeypatch.setattr(learning, "today", lambda: tomorrow.isoformat())
        client.post("/api/daily-plans").raise_for_status()
        assert state(client)["plan_rank"] == expected
