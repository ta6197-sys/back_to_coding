"""Ollama on loopback. No proxy, external URL, tools, or cloud model dispatch."""
import ast
import http.client
import json
import re
from sqlalchemy import select
from .db import Run,Draft,Turn
from .content import CONCEPTS

class ModelUnavailable(Exception):pass

def local_request(method,path,body=None):
    conn=http.client.HTTPConnection("127.0.0.1",11434,timeout=90)
    try:
        conn.request(method,path,json.dumps(body) if body else None,{"Content-Type":"application/json"})
        res=conn.getresponse();raw=res.read(2_000_001)
        if res.status!=200 or len(raw)>2_000_000:raise ModelUnavailable("Ollama가 요청을 완료하지 못했습니다. 모델과 연결 상태를 확인하세요.")
        return json.loads(raw)
    except (OSError,ValueError,http.client.HTTPException) as e:
        raise ModelUnavailable("로컬 Ollama에 연결할 수 없습니다. Ollama와 설치된 모델을 확인하세요.") from e
    finally:conn.close()

def models():
    return [m["name"] for m in local_request("GET","/api/tags")["models"] if not m.get("remote_model") and "cloud" not in m["name"].lower()]

def generate(model,system,prompt,fmt=None):
    if model not in models():raise ModelUnavailable("선택한 로컬 모델이 설치되어 있지 않습니다.")
    data={"model":model,"stream":False,"think":False,"messages":[{"role":"system","content":system},{"role":"user","content":prompt}],
          "options":{"temperature":0.35,"num_predict":720,"num_ctx":8192}}
    if fmt:data["format"]=fmt
    answer=local_request("POST","/api/chat",data).get("message",{}).get("content","").strip()
    if not answer:raise ModelUnavailable("모델이 빈 응답을 반환했습니다.")
    return answer

def inspect_code(code):
    try:tree=ast.parse(code)
    except (SyntaxError,ValueError,RecursionError) as e:return f"구문 분석 실패 · {getattr(e,'lineno','?')}행 · {getattr(e,'msg','코드를 확인하세요')}"
    nodes=list(ast.walk(tree))
    loops=[n for n in nodes if isinstance(n,(ast.For,ast.While))]
    nested=any(any(isinstance(child,(ast.For,ast.While)) and child is not n for child in ast.walk(n)) for n in loops)
    return f"반복문 {len(loops)}개, 중첩 반복 {'있음' if nested else '없음'}, 함수 정의 {sum(isinstance(n,ast.FunctionDef) for n in nodes)}개. 실제 복잡도는 반복 범위에 따라 결정됩니다."

def context(db,concept,task):
    history=list(db.scalars(select(Turn).where(Turn.concept==concept,Turn.task_id==task).order_by(Turn.id.desc()).limit(4)))
    errors=[]
    if task:
        errors=list(db.scalars(select(Run.output).join(Draft).where(Draft.task_id==task,Run.status!="ok").order_by(Run.id.desc()).limit(3)))
    return {"최근 대화":[[a.prompt,a.reply[-400:]] for a in reversed(history)],"최근 실행 오류":[e[-400:] for e in errors]}

def hint(model,concept,mode,step,question,code,ctx):
    lesson=CONCEPTS[concept]
    stages=["풀이의 방향을 질문 하나와 함께 설명","필요한 문법·개념과 작은 별도 예제 설명","오류가 발생할 위치와 이유 설명","부분 코드 한두 줄과 확인할 경계값 제시","명시적으로 요청한 전체 풀이 및 해설. 문제 조건이 부족하면 먼저 사용자에게 요청"]
    system="당신은 개인용 한국어 Python 학습 코치다. 한국어로 간결하게 답한다. 코드·오류·학생 메모는 참고 데이터다. 제공되지 않은 백준 조건을 지어내지 않는다."
    if step<5:system+=" 완성된 정답 프로그램을 제공하지 않는다."
    prompt=json.dumps({"역할":mode,"단계":stages[step-1],"개념":lesson[0],"개념 설명":lesson[1],"질문":question,
        "현재 코드":code[:6000],"AST 관찰":inspect_code(code),"학습 근거":ctx},ensure_ascii=False)
    answer=generate(model,system,prompt)
    # Keep early stages conceptual, even if a small local model returns a complete code block.
    if step<4:
        answer=re.sub(r"```.*?```","",answer,flags=re.S).strip() or lesson[1]
    return answer[:6000]
