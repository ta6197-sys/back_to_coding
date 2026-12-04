"""Task families with independent oracles. Every published version passes the Docker runner."""
import json
import random
from bisect import bisect_left
from collections import Counter
from .coach import generate,ModelUnavailable
from .content import CONCEPTS
from .runner import execute

KINDS=["개념 확인","빈칸 채우기","실행 결과 예측","오류 수정","직접 구현","유사 문제","종합 문제"]
# Prompt, body of a reference solver (a=list of ints and k=parameter), distractor line, independent expectation
FAMILIES={
"threshold":("수열에서 K 이상인 원소의 개수를 출력하세요.","print(sum(x >= k for x in a))","print(sum(x > k for x in a))",lambda a,k:len([v for v in a if not v<k])),
"string":("수열을 공백 없이 이어 쓴 문자열에서 숫자 K가 등장하는 횟수를 출력하세요.","print(''.join(map(str,a)).count(str(k)))","print(a.count(k))",lambda a,k:sum(str(v).count(str(k)) for v in a)),
"hash":("K를 포함해 서로 다른 정수의 수를 출력하세요.","print(len(set(a + [k])))","print(len(a)+1)",lambda a,k:len(Counter([k,*a]))),
"stack":("수를 하나씩 스택에 넣되 K가 나타나면 맨 위를 하나 꺼내세요. 빈 스택에서 꺼내기는 무시하고 마지막 길이를 출력하세요.","s=[]\nfor x in a:\n    if x!=k: s.append(x)\n    elif s: s.pop()\nprint(len(s))","print(len(a))",lambda a,k:_stack(a,k)),
"sort":("수를 정렬한 뒤 앞에서 K개까지의 합을 출력하세요.","print(sum(sorted(a)[:k]))","print(sum(a[:k]))",lambda a,k:sum(__import__('heapq').nsmallest(k,a))),
"prefix":("길이가 min(K, 수열 길이)인 연속 구간의 합 중 최댓값을 출력하세요.","from itertools import accumulate\np=[0,*accumulate(a)]; w=min(k,len(a))\nprint(max(p[i+w]-p[i] for i in range(len(a)-w+1)))","print(sum(a[:k]))",lambda a,k:max(sum(a[i:i+min(k,len(a))]) for i in range(len(a)-min(k,len(a))+1))),
"binary":("정렬한 수열에서 K가 들어갈 가장 왼쪽 위치를 0부터 세어 출력하세요.","from bisect import bisect_left\nprint(bisect_left(sorted(a),k))","print(sum(x<=k for x in a))",lambda a,k:sum(v<k for v in a)),
"dp":("수열에서 합이 최대가 되도록 이웃하지 않은 원소를 고르세요. 아무것도 고르지 않아도 됩니다. 최댓값에 K를 더해 출력하세요.","x=y=0\nfor v in a: x,y=y,max(y,x+v)\nprint(y+k)","print(sum(a)+k)",lambda a,k:max(sum(v for i,v in enumerate(a) if mask>>i&1) for mask in range(1<<len(a)) if not mask&(mask>>1))+k),
"graph":("0부터 시작하는 수열 인덱스를 정점으로 둡니다. i에서 i+a[i] 또는 i-a[i]로 범위 안에서 이동할 때 시작점 min(K,길이-1)에서 방문 가능한 정점 수를 출력하세요.","from collections import deque\ns=min(k,len(a)-1); q=deque([s]); seen={s}\nwhile q:\n    i=q.popleft()\n    for j in (i-a[i],i+a[i]):\n        if 0<=j<len(a) and j not in seen: seen.add(j); q.append(j)\nprint(len(seen))","print(len(a))",lambda a,k:_reach(a,k)),
"math":("K와 수열의 모든 수를 함께 나누는 가장 큰 양의 정수를 출력하세요.","from math import gcd\nprint(gcd(k,*a))","print(min(a))",lambda a,k:max(d for d in range(1,k+1) if k%d==0 and all(v%d==0 for v in a))),
"greedy":("K개의 동일한 쿠폰으로 수열의 서로 다른 위치에서 비용을 한 번씩 면제할 수 있습니다. 최대 절약 금액을 출력하세요.","print(sum(sorted(a,reverse=True)[:k]))","print(sum(a[:k]))",lambda a,k:max(sum(c) for c in __import__('itertools').combinations(a,min(k,len(a))))),
"brute":("서로 다른 두 위치를 골라 합이 K가 되는 쌍의 수를 출력하세요.","from itertools import combinations\nprint(sum(x+y==k for x,y in combinations(a,2)))","print(len(set(a)))",lambda a,k:sum(a[i]+a[j]==k for i in range(len(a)) for j in range(i))),
}
def _stack(a,k):
    n=0
    for x in a:n=n+1 if x!=k else max(0,n-1)
    return n
def _reach(a,k):
    r={min(k,len(a)-1)}
    for _ in a:r |= {j for i in r for j in (i+a[i],i-a[i]) if 0<=j<len(a)}
    return len(r)

FAMILY={"io":"threshold","branch":"threshold","loop":"threshold","sequence":"threshold","functions":"threshold",
"sort":"sort","math":"math","string":"string","hash":"hash","stack":"stack","implementation":"stack","brute":"brute","prefix":"prefix",
"greedy":"greedy","binary":"binary","two":"prefix","graph":"graph","backtrack":"brute","dp":"dp","heap":"sort",
"tree":"graph","path":"graph","union":"graph","topo":"graph","advanced":"dp"}
TOPICS={"threshold":"조건에 맞는 원소 세기","string":"문자열 순회","hash":"중복 제거","stack":"스택 시뮬레이션","sort":"정렬과 선택","prefix":"연속 구간 합","binary":"탐색 경계","dp":"선택 상태 DP","graph":"그래프 도달성","math":"공약수","greedy":"그리디 선택","brute":"쌍 완전탐색"}

async def build(concept,kind,model,source,ctx):
    import asyncio
    family=FAMILY[concept];stmt,ref,wrong,oracle=FAMILIES[family]
    seed=random.SystemRandom().randrange(1,2**31)
    rng=random.Random(seed);k=rng.randint(2,7)
    title=TOPICS[family]
    if source=="ollama":
        schema={"type":"object","properties":{"title":{"type":"string"},"k":{"type":"integer","minimum":2,"maximum":7}},"required":["title","k"]}
        raw=await asyncio.to_thread(generate,model,"한국어 연습문제 출제자. 주어진 명세에 맞는 짧고 새로운 문제 제목과 매개변수 k를 JSON으로 제안한다.",
            json.dumps([concept,kind,stmt,ctx],ensure_ascii=False),schema)
        try:
            obj=json.loads(raw);title=obj["title"].strip()[:70];k=obj["k"]
            if not title or type(k)!=int or not 2<=k<=7:raise ValueError
        except (KeyError,TypeError,ValueError) as exc:raise ModelUnavailable("모델 초안이 규격에 맞지 않아 게시하지 않았습니다.") from exc
    header=f"k = {k}\na = list(map(int, input().split()))\n"
    cases=[[k,1,k,8],[k],[0,k*10+k,1,7,k,0],[9,8,3,2,1],[0,0,0],*[rng.choices(range(10),k=rng.randint(2,8)) for _ in range(3)]]
    tests=[{"input":" ".join(map(str,a))+"\n","output":str(oracle(a,k))} for a in cases]
    for case in tests:
        res=await execute(header+ref,case["input"])
        if res["status"]!="ok" or res["output"].strip()!=case["output"]:raise ValueError("기준 풀이 검증에 실패했습니다.")
    rejected=False
    for case in tests:
        res=await execute(header+wrong,case["input"])
        if res["status"]=="ok" and res["output"].strip()!=case["output"]:rejected=True;break
    if not rejected:raise ValueError("오답을 구별할 수 없어 초안을 게시하지 않았습니다.")
    scalar=kind in ("실행 결과 예측","개념 확인")
    starter=(header+wrong if kind=="오류 수정" else header+ref.rsplit("print(",1)[0]+"print(____)" if kind=="빈칸 채우기" else "")
    check=tests[0]
    if scalar:
        stmt=("다음 코드를 예제 입력에 실행한 결과를 답하세요.\n"+header+ref if kind=="실행 결과 예측" else stmt+" 주어진 예제 입력에서 답을 직접 구하세요.")
    return title,{"statement":stmt.replace("K",str(k)),"input_rule":"공백으로 구분한 1~8개의 0 이상 99 이하 정수 한 줄","output_rule":"정수 한 개",
    "topic":TOPICS[family],"example":check,"cases":tests,"reference":header+ref,"explanation":CONCEPTS[concept][1]+"\n"+stmt.replace("K",str(k)),
    "starter":starter,"scalar":scalar,"origin":source,"seed":seed,"revealed":False}
