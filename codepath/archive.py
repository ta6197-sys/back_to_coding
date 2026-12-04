"""Durable exports and read-only import of the user's separate solutions repository."""
import fcntl
import os
import re
import subprocess
from contextlib import contextmanager
from datetime import UTC, datetime, timedelta
from pathlib import Path
from sqlalchemy import select
from sqlalchemy.orm import Session
from .db import Archive, Draft, Imported, Meta, Problem, ROOT, Task, Verdict, now, set_value, writing
from .catalog import tier

REMOTE="https://github.com/ta6197-sys/BaekjoonHub.git"

def queue(db,key,files):
    if not db.scalar(select(Archive.id).where(Archive.key==key)):
        db.add(Archive(key=key,payload=files))

def enqueue_verdict(db,v):
    if v.result!="accepted":return
    d=db.get(Draft,v.draft_id);t=db.get(Task,d.task_id);p=db.get(Problem,t.problem_id);m=db.get(Meta,p.id)
    folder=tier(m.tier).split()[0] if m and m.tier else "Unrated"
    title=re.sub(r'[^ㄱ-힣\w +.()-]','_',p.title)[:70]
    queue(db,f"boj-{v.id}",{"problem_id":p.id,"files":{f"백준/{folder}/{p.id}.{title}/solution.py":d.code}})

def git(repo,*args):
    env={**os.environ,"GIT_TERMINAL_PROMPT":"0"}
    p=subprocess.run(["git","-c","core.hooksPath=/dev/null",*args],cwd=repo,env=env,
                     capture_output=True,timeout=45)
    if p.returncode:raise RuntimeError("Git 작업 실패 · 인증, 네트워크 또는 원격 변경을 확인하세요.")
    return p.stdout

def root():
    return Path(os.environ.get("CODEPATH_ARCHIVE_DIR", ROOT/"local"/"archive")).resolve()

@contextmanager
def exclusive(folder):
    folder.mkdir(parents=True,exist_ok=True)
    with (folder/"worker.lock").open("a") as stream:
        fcntl.flock(stream,fcntl.LOCK_EX|fcntl.LOCK_NB)
        try:yield
        finally:fcntl.flock(stream,fcntl.LOCK_UN)

def worktree(remote):
    home=root(); repo=home/"BaekjoonHub"
    if not (repo/".git").is_dir():
        git(home,"clone","--single-branch","--branch","main","--",remote,str(repo))
    if git(repo,"remote","get-url","origin").decode().strip()!=remote:
        raise RuntimeError("풀이 저장소 주소가 달라 동기화를 중단했습니다.")
    git(repo,"fetch","origin","main")
    # Only fast-forward. A conflicting edit stays in the dedicated checkout for review.
    git(repo,"merge","--ff-only","origin/main")
    return repo

def paths(repo):
    result={}
    for raw in git(repo,"ls-files","-z","--","백준").decode().split("\0"):
        file=Path(raw)
        if file.suffix!=".py" or not raw:continue
        match=re.match(r"^(\d+)(?:\D|$)",file.parent.name)
        if match and not (repo/file).is_symlink():result.setdefault(int(match[1]),raw)
    return result

def safe_file(repo,name):
    path=repo/name
    if path.is_symlink() or not path.resolve().is_relative_to(repo.resolve()):raise ValueError("허용되지 않은 저장 경로")
    return path

def import_repo(engine,repo,index):
    head=git(repo,"rev-parse","origin/main").decode().strip()
    with writing(engine) as db:
        for pid,name in index.items():
            old=db.get(Imported,pid)
            if old and old.commit==head:continue
            f=safe_file(repo,name)
            if f.is_file() and f.stat().st_size<=256000:
                db.merge(Imported(problem_id=pid,path=name,code=f.read_text(errors="replace"),commit=head))
        set_value(db,"github-import",{"commit":head,"count":len(index),"updated":now()})

def process(engine, *, remote=REMOTE, refresh=False):
    try:
        with exclusive(root()):
            with Session(engine) as db:
                rows=list(db.scalars(select(Archive).where(Archive.state.in_(["pending","retry"])).order_by(Archive.id)))
                jobs=[(j.id,j.payload,j.key) for j in rows if j.retry_at<=now()][:25]
            if not jobs and not refresh:return
            try:
                repo=worktree(remote)
                index=paths(repo)
                if refresh:import_repo(engine,repo,index)
                for ident,payload,key in jobs:
                    files=[]
                    for name,body in payload["files"].items():
                        rel=index.get(payload.get("problem_id"),name)
                        f=safe_file(repo,rel);f.parent.mkdir(parents=True,exist_ok=True)
                        f.write_text(body,encoding="utf-8");files.append(rel)
                    git(repo,"add","--",*files)
                    if git(repo,"diff","--cached","--name-only"):
                        git(repo,"-c","user.name=CodePath","-c","user.email=codepath@localhost","commit","-m",f"Save {key}","--",*files)
                    git(repo,"push","origin","HEAD:main")
                    sha=git(repo,"rev-parse","HEAD").decode().strip()
                    if payload.get("problem_id"):index[payload["problem_id"]]=files[0]
                    with writing(engine) as db:
                        j=db.get(Archive,ident);j.state="saved";j.detail=sha;j.attempts+=1
            except (OSError,ValueError,RuntimeError,subprocess.TimeoutExpired) as exc:
                with writing(engine) as db:
                    for ident,_,_ in jobs:
                        j=db.get(Archive,ident)
                        if j.state=="saved":continue
                        j.state="retry";j.detail=str(exc)[:240];j.attempts+=1
                        j.retry_at=(datetime.now(UTC)+timedelta(seconds=min(3600,30*2**min(j.attempts,7)))).isoformat(timespec="milliseconds")
                    set_value(db,"github-error",{"message":str(exc)[:240],"at":now()})
                if refresh:raise RuntimeError(str(exc)) from exc
    except BlockingIOError:return
