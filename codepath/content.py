"""Original curriculum and a hand-curated index of BOJ links. Levels are course levels."""

from .course import LESSONS

CONCEPTS = {
    "io": (
        "입출력과 연산",
        "input()으로 읽은 값은 문자열입니다. 계산 전 필요한 값만 정수로 바꿔 보세요.",
        "value = int(input())\nprint(value * 2)",
        [],
    ),
    "branch": (
        "조건문",
        "조건을 위에서부터 검사하고 처음 참이 되는 분기에서 실행을 이어갑니다.",
        "score = 8\nif score >= 5:\n    print('pass')",
        ["io"],
    ),
    "loop": (
        "반복문",
        "같은 연산을 반복하면서 누적할 값과 매번 새로 읽을 값을 구분합니다.",
        "total = 0\nfor n in range(4):\n    total += n\nprint(total)",
        ["io"],
    ),
    "sequence": (
        "리스트와 문자열",
        "공백으로 나눈 문자열을 순회하며 원소마다 변환이나 비교를 적용합니다.",
        "words = 'red blue'.split()\nfor word in words:\n    print(len(word))",
        ["loop"],
    ),
    "sort": (
        "정렬 기준",
        "sorted()의 key 함수가 각 원소의 비교 값을 정합니다. 같은 키의 원소는 입력 순서를 유지합니다.",
        "words = ['pear', 'fig', 'kiwi']\nprint(sorted(words, key=len))",
        ["sequence"],
    ),
}

CONCEPTS.update({k:(name, text, example, deps.split()) for k,name,deps,text,example,*_ in LESSONS})

# (BOJ number, title, primary concept, CodePath difficulty 1–5)
CATALOG = [
    (2557, "Hello World", "io", 1),
    (1000, "A+B", "io", 1),
    (1001, "A-B", "io", 1),
    (10998, "A×B", "io", 1),
    (1008, "A/B", "io", 2),
    (10869, "사칙연산", "io", 2),
    (10926, "??!", "io", 1),
    (18108, "1998년생인 내가 태국에서는 2541년생?!", "io", 1),
    (10430, "나머지", "io", 2),
    (2588, "곱셈", "io", 3),
    (11382, "꼬마 정민", "io", 1),
    (10171, "고양이", "io", 2),
    (10172, "개", "io", 2),
    (3003, "킹, 퀸, 룩, 비숍, 나이트, 폰", "io", 2),
    (25314, "코딩은 체육과목 입니다", "loop", 2),
    (1330, "두 수 비교하기", "branch", 2),
    (9498, "시험 성적", "branch", 2),
    (2753, "윤년", "branch", 2),
    (14681, "사분면 고르기", "branch", 2),
    (2884, "알람 시계", "branch", 3),
    (2525, "오븐 시계", "branch", 3),
    (2480, "주사위 세개", "branch", 3),
    (2739, "구구단", "loop", 2),
    (10950, "A+B - 3", "loop", 2),
    (8393, "합", "loop", 2),
    (25304, "영수증", "loop", 3),
    (11021, "A+B - 7", "loop", 2),
    (11022, "A+B - 8", "loop", 2),
    (2438, "별 찍기 - 1", "loop", 2),
    (2439, "별 찍기 - 2", "loop", 3),
    (10952, "A+B - 5", "loop", 3),
    (10951, "A+B - 4", "loop", 3),
    (10807, "개수 세기", "sequence", 3),
    (10871, "X보다 작은 수", "sequence", 3),
    (10818, "최소, 최대", "sequence", 3),
    (2562, "최댓값", "sequence", 3),
    (10810, "공 넣기", "sequence", 4),
    (10813, "공 바꾸기", "sequence", 4),
    (5597, "과제 안 내신 분..?", "sequence", 4),
    (3052, "나머지", "sequence", 4),
    (27866, "문자와 문자열", "sequence", 3),
    (2743, "단어 길이 재기", "sequence", 3),
    (2675, "문자열 반복", "sequence", 4),
    (2750, "수 정렬하기", "sort", 4),
    (2752, "세수정렬", "sort", 3),
    (25305, "커트라인", "sort", 4),
    (11650, "좌표 정렬하기", "sort", 4),
    (10814, "나이순 정렬", "sort", 5),
    (1181, "단어 정렬", "sort", 5),
    (1427, "소트인사이드", "sort", 4),
]

QUESTIONS = [
    {
        "id": 1,
        "kind": "결과 예측",
        "concept": "io",
        "title": "문자열 연산의 결과",
        "prompt": "아래 코드를 실행하면 화면에 무엇이 출력될까요?",
        "starter": 'value = "2"\nprint(value * 3)',
        "example": "",
    },
    {
        "id": 2,
        "kind": "오류 수정",
        "concept": "io",
        "title": "입력값의 자료형",
        "prompt": "정수를 하나 입력받아 5를 더하는 코드입니다. 오류를 고쳐 보세요.",
        "starter": "n = input()\nprint(n + 5)",
        "example": "입력  7   →   출력  12",
    },
    {
        "id": 3,
        "kind": "직접 작성",
        "concept": "sequence",
        "title": "리스트에서 값 세기",
        "prompt": "공백으로 구분한 정수 한 줄을 입력받아, 그중 음수의 개수를 출력하세요.",
        "starter": "",
        "example": "입력  -2 0 4 -1   →   출력  2",
    },
]
CASES = {
    2: [("7\n", "12"), ("-8\n", "-3"), ("0\n", "5")],
    3: [("-2 0 4 -1\n", "2"), ("0 2 3\n", "0"), ("-1 -3 -7\n", "3")],
}
