"""Skills, prerequisites and original short lessons for the Silver-to-Gold course."""
# id, label, prerequisites, learning target, worked example, check, expected answer, source tags
LESSONS = [
("functions","함수와 반환","io","입력, 반환값, 화면 출력을 구분하고 중복되는 계산을 함수로 분리하세요.","def twice(x):\n    return x * 2\nprint(twice(4))","twice(4)의 반환값은?","8",""),
("math","수학과 정수론","loop","약수를 짝으로 세면 제곱근까지만 순회해도 됩니다. 완전제곱수의 중복을 확인하세요.","from math import gcd\nprint(gcd(18, 12))","18과 12의 최대공약수는?","6","math number_theory primality_test sieve euclidean combinatorics"),
("string","문자열과 파싱","sequence","분리한 토큰을 순회하면서 필요한 부분만 변환합니다. 공백과 빈 문자열을 따로 생각하세요.","text = '7:30'\nhour, minute = map(int, text.split(':'))","hour에 저장된 정수는?","7","string parsing regex"),
("hash","딕셔너리와 집합","sequence","중복 제거에는 집합을, 출현 횟수에는 딕셔너리를 사용합니다. 없는 키의 초깃값을 정하세요.","from collections import Counter\ncounts = Counter('banana')\nprint(counts['a'])","a의 출현 횟수는?","3","hash_set set tree_set"),
("stack","스택·큐·덱","sequence","최근에 넣은 항목을 꺼낼지, 먼저 넣은 항목을 꺼낼지 정하세요. 양 끝에서 연산하면 deque가 편리합니다.","from collections import deque\nq = deque([3, 5]); q.append(7)\nprint(q.popleft())","위 큐에서 처음 꺼내는 값은?","3","stack queue deque linked_list data_structures"),
("implementation","구현과 시뮬레이션","sequence","상태와 한 번의 행동을 분리하세요. 이동이 동시에 일어나는 경우 이전 상태를 읽고 다음 상태에 씁니다.","moves = [1, -1, 1]\nposition = 0\nfor step in moves:\n    position += step","마지막 위치는?","1","simulation implementation"),
("brute","완전탐색과 재귀","loop","후보 수와 후보 하나의 검사 비용을 곱해 보세요. 제한 안이라면 모든 경우를 빠짐없이 검사할 수 있습니다.","from itertools import combinations\nprint(list(combinations([1, 2, 3], 2)))","서로 다른 두 수를 고르는 경우의 수는?","3","bruteforcing recursion bitmask"),
("prefix","누적합","sequence","prefix[i]를 앞의 i개 원소 합으로 두면 [l,r) 합은 prefix[r] - prefix[l]입니다.","from itertools import accumulate\np = [0, *accumulate([3, 1, 4])]\nprint(p[3] - p[1])","인덱스 1부터 끝까지 합은?","5","prefix_sum"),
("greedy","그리디","sort","무엇을 가장 먼저 선택할지 정한 뒤, 그 선택으로 바꿔도 최적해를 잃지 않는 이유를 설명해 보세요.","jobs = [(1, 5), (2, 3), (3, 4)]\nprint(sorted(jobs, key=lambda job: job[1])[0])","가장 먼저 끝나는 구간의 종료 시각은?","3","greedy"),
("binary","이분 탐색","sort","정렬된 범위에서 답이 될 수 있는 경계를 유지하세요. 같은 값이 여러 개일 때 왼쪽 경계와 오른쪽 경계가 다릅니다.","from bisect import bisect_left\nprint(bisect_left([1, 3, 3, 6], 3))","3의 가장 왼쪽 인덱스는?","1","binary_search parametric_search"),
("two","투 포인터·슬라이딩 윈도","sequence","한쪽 경계를 움직였을 때 어떤 성질이 유지되는지 확인하세요. 양수 연속합은 오른쪽을 늘리면 감소하지 않습니다.","a = [4, 2, 7]\ns = sum(a[:2])\ns += a[2] - a[0]","이동 후 두 칸의 합은?","9","two_pointer sliding_window"),
("graph","그래프·BFS·DFS","stack","정점과 간선을 인접 리스트로 나타내세요. 가중치가 같은 최단 거리는 BFS로, 방문 가능한 범위는 BFS 또는 DFS로 구합니다.","from collections import deque\ng = [[1, 2], [0], [0]]\nq = deque([0]); seen = {0}\nwhile q:\n    for v in g[q.popleft()]:\n        if v not in seen:\n            seen.add(v); q.append(v)","방문한 정점 수는?","3","bfs dfs graphs graph_traversal grid_graph flood_fill bipartite_graph"),
("backtrack","백트래킹","brute","현재 선택으로 답을 완성할 수 없는 시점에서 탐색을 중단하세요. 재귀 호출 뒤에는 다음 후보를 위해 상태를 복구합니다.","path = [1]\npath.append(2)\npath.pop()","복구된 경로의 길이는?","1","backtracking"),
("dp","동적 계획법","sequence","상태의 의미와 기저값을 적고 의존하는 작은 상태부터 계산하세요. 같은 부분문제는 한 번만 계산합니다.","ways = [1, 1]\nfor n in range(2, 5):\n    ways.append(ways[-1] + ways[-2])","ways[4]의 값은?","5","dp knapsack lis lcs"),
("heap","힙과 우선순위 큐","stack","매번 전체를 정렬하는 대신 최솟값만 유지할 때 힙을 씁니다. Python heapq의 루트는 최솟값입니다.","import heapq\nh = [5, 1, 3]; heapq.heapify(h)\nprint(heapq.heappop(h))","먼저 나온 값은?","1","priority_queue"),
("tree","트리와 부모 관계","graph","루트를 정하면 각 노드의 부모와 깊이를 기록할 수 있습니다. 트리의 두 정점 사이에는 단순 경로가 하나입니다.","parent = [-1, 0, 0, 1]\nv = 3; depth = 0\nwhile parent[v] != -1:\n    depth += 1; v = parent[v]","정점 3의 깊이는?","2","trees tree_diameter"),
("path","가중 최단 경로","graph heap","비음수 가중치에서는 가장 짧은 후보부터 확정합니다. 힙에서 꺼낸 거리가 이미 기록한 거리보다 길면 건너뜁니다.","dist = [0, 5, 10]\ncandidate = dist[1] + 2\ndist[2] = min(dist[2], candidate)","갱신된 dist[2]는?","7","dijkstra shortest_path floyd_warshall bellman_ford 0_1_bfs"),
("union","유니온 파인드와 MST","graph sort","두 정점의 대표가 다른 경우에만 집합을 합칩니다. 간선을 비용순으로 검사하면 크루스칼 알고리즘이 됩니다.","parent = [0, 0, 2]\nparent[2] = parent[0]\nprint(parent[2])","연결 후 정점 2의 대표는?","0","mst disjoint_set"),
("topo","위상 정렬","graph","진입 차수가 0인 정점을 처리하고 후속 정점의 진입 차수를 줄입니다. 모든 정점을 처리하기 전 큐가 비면 순환을 점검하세요.","edges = [(0, 1), (0, 2)]\ndegree = [0, 0, 0]\nfor _, v in edges:\n    degree[v] += 1","정점 2의 진입 차수는?","1","dag topological_sorting"),
("advanced","분할 정복과 심화 DP","brute dp","문제를 작은 구간으로 나누고 결합 비용을 따져 보세요. 트리에서는 자식의 값을 먼저 계산하는 후위 순회가 유용합니다.","a = [3, 1, 5, 2]\nm = len(a) // 2\nprint(max(max(a[:m]), max(a[m:])))","두 부분의 최댓값을 합친 결과는?","5","divide_and_conquer dp_tree segment_tree trie"),
]

FOUNDATION_CHECKS = {
"io":("int('3') + 2는?","5"),"branch":("3 > 2의 Python 불리언 값은?","True"),
"loop":("sum(range(4))는?","6"),"sequence":("len('ab cd'.split())는?","2"),
"sort":("sorted([3, 1, 2])[0]은?","1"),
}
CHECKS = {**FOUNDATION_CHECKS, **{k:(q,a) for k,_,_,_,_,q,a,_ in LESSONS}}
PRIORITY = ["path","union","topo","advanced","tree","backtrack","binary","two","prefix","dp","graph","heap","greedy","hash","stack","string","brute","math","sort","implementation"]
TAG_MAP = {k:set(tags.split()) for k,*_,tags in LESSONS}
TAG_MAP["sort"]={"sorting","coordinate_compression"}

def classify(tags):
    found=[key for key in PRIORITY if TAG_MAP[key] & set(tags)]
    return found or ["implementation"]
