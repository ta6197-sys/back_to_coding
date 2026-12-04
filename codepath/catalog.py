"""Read a pinned MIT workbook locally. Only retain course-relevant facts."""
import json
import os
import re
from pathlib import Path
from tempfile import NamedTemporaryFile
from urllib.request import Request, urlopen
from .course import classify

ROOT=Path(__file__).resolve().parents[1]
REPO="tony9402/baekjoon"
SEED="ec9b4da23631ee5bca618281691a82904d0c1b35"
def path():
    return Path(os.getenv("CODEPATH_CATALOG",ROOT/"local"/"workbook.json"))

def fetch(url,limit):
    with urlopen(Request(url,headers={"User-Agent":"CodePath-local-study"}),timeout=15) as res:
        data=res.read(limit+1)
    if len(data)>limit: raise ValueError("문제집 응답 크기를 초과했습니다.")
    return json.loads(data)

def project(raw):
    rows=[]
    for key,p in raw.items():
        if not p["isSolvable"] or not 1<=p["level"]<=30: continue
        number=int(key)
        if number!=p["problemId"] or not isinstance(p["titleKo"],str): raise ValueError("문제 식별자 오류")
        tags=[t["key"] for t in p["tags"]]
        rows.append([number,p["titleKo"],p["level"],tags,classify(tags)])
    if not rows: raise ValueError("빈 문제집입니다.")
    return sorted(rows)

def save(rows,ref):
    target=path()
    target.parent.mkdir(parents=True,exist_ok=True)
    with NamedTemporaryFile("w",dir=target.parent,delete=False,encoding="utf-8") as out:
        json.dump({"revision":ref,"rows":rows},out,ensure_ascii=False,separators=(",",":"))
        tmp=Path(out.name)
    os.replace(tmp,target)

def refresh(latest=True):
    ref=fetch(f"https://api.github.com/repos/{REPO}/commits/main",256_000)["sha"] if latest else SEED
    if not re.fullmatch("[a-f0-9]{40}",ref):raise ValueError("커밋 식별자 오류")
    if path().is_file() and read()["revision"]==ref:return ref
    rows=project(fetch(f"https://raw.githubusercontent.com/{REPO}/{ref}/scripts/database.json",16_000_000))
    save(rows,ref)
    return ref

def read():
    return json.loads(path().read_text()) if path().is_file() else {"revision":None,"rows":[]}

def tier(n):
    if not n:return "미확인"
    return f"{('Bronze','Silver','Gold','Platinum','Diamond','Ruby')[(n-1)//5]} {('V','IV','III','II','I')[(n-1)%5]}"

if __name__=="__main__":
    if not path().exists(): refresh(False)
