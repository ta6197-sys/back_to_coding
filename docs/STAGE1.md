# My Coding Lab — 1단계 작업 기록

## 기반과 경계

- BOJ-IDE MIT 소스: `junghyunbak/boj-ide@0c9b318ce16c85f30b6e6d2b84afc778e7352c81`.
- 개발 대상: `ta6197-sys/back_to_coding`, 작업 브랜치 `feature/stage-1-foundation`.
- 기존 MIT LICENSE와 저작권은 유지한다. 기존 원본의 에디터·WebView·실행 모듈을 사용한다.
- 원본 개발자 대상 자동 업데이트와 기본 Sentry 전송을 비활성화했다.
- 개인 학습 데이터는 앱 userData 하위 `my-coding-lab/learning.sqlite`에 저장한다.

## 실행

Node 24, Python 3.10 이상과 Git을 설치한다. `source-assets.json`은 원본 바이너리 자산 묶음이며 npm preinstall이 체크섬을 검증한 뒤 로컬 파일로 복원한다. 별도 다운로드는 없다. PowerShell에서는 `npm.cmd`를 사용한다.

```powershell
npm.cmd ci
$env:CODING_LAB_PYTHON = 'python'
$env:SOLVED_AC_CLIENT_ID = '본인의 solved.ac 앱 ID'
$env:SOLVED_AC_CLIENT_SECRET = '본인의 solved.ac 앱 Secret'
npm.cmd start
```

앱 하단 `My Coding Lab · 초기 설정`에서 프로필 저장 → Python 실행 확인 → GitHub 풀이 이력 가져오기 → 문제 조회 순으로 진행한다. 기존 IDE에서 Python 실행 명령 설정도 별도로 맞춘다.

환경변수 대신 앱의 학습 설정 화면에서 인증 정보를 입력할 수도 있다. 입력한 Secret은 메인 프로세스에서 Electron safeStorage로 암호화하며 설정 조회 응답으로 반환하지 않는다. 환경변수 인증은 메인 프로세스에서만 읽는다. 현재 공개 GitHub 저장소의 읽기만 지원하며 private 저장소 인증과 코드 push는 후속 단계다.

## 구현

- SQLite v1: 프로필, 문제 캐시, 가져온 정답 코드의 경로·blob SHA, 풀이 코드 스냅샷 및 판정 분리.
- 저장소 이력은 백준 디렉터리와 코드 확장자로 식별한다. 재실행·재가져오기에 중복 생성하지 않는다. 잘린 트리는 전체 요청을 실패시킨다.
- 가져온 이력은 미풀이 제외 근거이며, 독립 풀이 여부·풀이 시간·숙련도를 추측하지 않는다.
- SQLite는 초기 단계에 Python 표준 라이브러리 adapter를 별도 프로세스로 호출한다. 학습 로직과 IPC는 TypeScript에 둔다. HTTP 서버와 native Electron ABI 의존성이 없다.
- SQLite adapter는 임의 SQL을 받지 않고 정해진 명령만 수행한다. DB는 외래키와 CHECK 제약을 적용한다.
- Windows Python 입출력을 UTF-8로 고정한다. 로컬 테스트 통과는 공식 AC로 변환하지 않는다.
- solved.ac v4 `/problems`와 문제 상세의 `ojLinks`를 사용한다. solved.ac ID와 BOJ ID를 구분한다. 응답 429 대기와 타임아웃을 처리한다. 검색 결과 최대 10개를 캐시한다.
- 기존 문제 검색·제목 조회·랜덤 문제도 로컬 IPC와 v4 client/문제 캐시를 공유한다. 원본 웹 서버를 향하던 제목 조회를 제거했다. 일일 추천과 AI 원격 호출은 후속 구현까지 비활성화했다. API 실패 시 저장된 일반 검색 결과를 제공하며 캐시 여부를 표시한다.
- 사용자 코드의 메모리·파일 접근 격리는 기존 runner에서 보장되지 않는다. Python 확인 버튼은 고정된 A+B 코드만 실행한다.

## 검증 결과와 외부 계정 설정

```powershell
npm.cmd run test:stage1
```

Node 24의 TypeScript 변환 기능을 사용하여 npm 의존성 설치 없이도 데이터 계층을 테스트할 수 있다. 테스트 7개로 Windows Python/SQLite 실제 프로세스 통합, 중복 가져오기, 제약 위반 시 롤백, 판정 구분, v4 ID 매핑·인증 누락·429 대기, GitHub 잘린 트리, 오프라인 캐시를 검증한다. API 매핑은 mocked 응답 기반이며 live 인증 검증은 아니다.

로컬 도구 환경은 npm 외부 접속과 `.git` 변경이 차단되어 있어 GitHub Windows runner에서 실제 설치·타입 검사·빌드·Electron 실행을 검증했다. 코드 검증 커밋 `632a339a579a7c4b58ae95b46d4f9a3999341d18`의 [Windows 검증 결과](https://github.com/ta6197-sys/back_to_coding/actions/runs/47548393032)는 성공했다.

- 데이터 계층 테스트 7개 통과.
- 전체 TypeScript 타입 검사 통과.
- main/preload/worker 및 renderer 프로덕션 빌드 통과.
- 실제 Electron에서 설정 화면 렌더링, preload, IPC, SQLite 프로필 저장·재조회 통과.
- Python A+B 실행 및 기존 IDE 채점기 실행 통과. 디스크에 이전 코드를 저장한 뒤 현재 에디터 스냅샷으로 실행하는 회귀 검사도 통과.
- Windows x64 실행 폴더 패키징 성공.
- 로컬에서는 추가로 297개 TS/TSX 구문 검사 및 핵심 모듈 4개의 strict 타입 검사 통과.

solved.ac의 실제 사용자 앱 키를 이용한 인증·실조회는 수행하지 않았다. 인증 헤더, v4 응답 매핑, BOJ ID 분리와 오류 처리는 fixture 기반으로 검증했다. 본인의 앱 키를 학습 설정에서 등록하면 실조회할 수 있다. 키 없이도 백준 번호를 직접 열어 문제 풀이를 진행할 수 있다.

2026-12-06 조회한 `ta6197-sys/BaekjoonHub`의 main에는 README만 있었다. 현재 가져올 백준 코드가 0개인 것은 오류가 아니다. 실제 풀이가 다른 브랜치/저장소에 있다면 연결 정보를 변경해야 한다.

## 다음 순서

1. 최초 실행 시 본인의 백준 ID·풀이 저장소·solved.ac 앱 키를 설정한다.
2. 2단계에서 공식 제출 결과 수동 확인 UI와 실제 풀이 기록 연결을 구현한다.
3. 일일 10문제 계획·학습 트리·추천 엔진을 구현한다.

참고: [Algosaurus API 코드](https://github.com/dodobow/Algosaurus/blob/master/server/api.py), [v4 전환 기록](https://github.com/dodobow/Algosaurus/blob/master/docs/api-v4.md), [공식 OpenAPI](https://backstage.solved.ac/api/v4/openapi). 공식 OpenAPI는 이번 실행 환경에서 직접 열리지 않아 실제 인증/응답 재검증이 필요하다. 외부 프로젝트 소스는 복사하지 않았다.

## Electron 통합 검증

`npm.cmd run test:electron-smoke`는 실제 Electron main/renderer/preload를 띄우고 임시 userData에서 IPC를 통한 프로필 저장과 SQLite 재조회, Python 입출력, 기존 IDE의 save-code/judge-start 실행을 확인한다. 설정 화면을 연 뒤 스크린샷과 결과 JSON을 `.cache/electron-smoke`에 저장한다. GitHub Actions에도 Windows 빌드와 이 검증을 추가했다. 위 Windows 검증에서 실제 실행이 성공했으며 스크린샷·결과 JSON을 Actions의 `electron-smoke` artifact로 보존했다. 추가 회귀 검사에는 기존 Jest 테스트와 암호화 인증 정보 저장 검사도 포함한다.

현재 로컬 `.git`은 환경의 읽기 전용 보호 대상이므로 origin 변경과 로컬 브랜치 커밋을 수행할 수 없다. 원격 브랜치 반영은 GitHub 연결 도구를 사용한다. 기존 저장소 이력은 부모 커밋으로 남기고 작업 브랜치의 소스만 교체한다.

## Windows 실행본

[Windows 실행 폴더 다운로드](https://github.com/ta6197-sys/back_to_coding/actions/runs/47548393032/artifacts/15944975473)

ZIP 전체를 풀고 `My Coding Lab.exe`를 실행한다. exe만 다른 위치로 옮기지 않는다. Node/npm이나 별도 서버는 실행본 사용에 필요하지 않다. Python은 PC에 설치되어 있어야 한다. 화면 하단 `My Coding Lab · 학습 설정`에서 프로필 저장 → Python 확인 → GitHub 이력 가져오기 순서로 시작한다. GitHub artifact 다운로드는 GitHub 로그인이 필요할 수 있다.

## 설치 재현성

최신 npm이 Electron 설치 스크립트를 생략하지 않도록 `allowScripts`에서 잠긴 `electron@31.7.7`만 명시적으로 허용한다. 근거: [npm 설치 스크립트 정책](https://docs.npmjs.com/cli/commands/npm-install-scripts/).
