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

## 검증 및 남은 완료 조건

```powershell
npm.cmd run test:stage1
```

Node 24의 TypeScript 변환 기능을 사용하여 npm 의존성 설치 없이도 데이터 계층을 테스트할 수 있다. 테스트 7개로 Windows Python/SQLite 실제 프로세스 통합, 중복 가져오기, 제약 위반 시 롤백, 판정 구분, v4 ID 매핑·인증 누락·429 대기, GitHub 잘린 트리, 오프라인 캐시를 검증한다. API 매핑은 mocked 응답 기반이며 live 인증 검증은 아니다.

이번 환경에서는 npm registry 연결이 EACCES로 차단되었다. Electron 빌드·앱 기동·화면 확인은 수행하지 못했으며 **1단계 전체 완료로 간주하지 않는다**. 인증된 solved.ac 실조회, 앱의 기존 Python runner 실행, 전체 타입 검사와 빌드가 남아 있다. 추가로 로컬 캐시를 이용한 offline npm 설치도 ENOTCACHED로 실패했다. 297개 TS/TSX 파일의 구문 검사와 도구 스크립트 문법 검사는 통과했다. 이 검사는 타입 검사나 Electron 실행 검증을 대신하지 않는다.

2026-12-06 조회한 `ta6197-sys/BaekjoonHub`의 main에는 README만 있었다. 현재 가져올 백준 코드가 0개인 것은 오류가 아니다. 실제 풀이가 다른 브랜치/저장소에 있다면 연결 정보를 변경해야 한다.

## 다음 순서

1. 설치 가능한 환경에서 Electron 빌드와 1단계 실제 동작 검증.
2. solved.ac 실계정 인증을 검증하고 공식 제출 결과 수동 확인 UI와 풀이 기록 연결.
3. 이후 일일 10문제 계획·학습 트리·추천 엔진을 구현한다.

참고: [Algosaurus API 코드](https://github.com/dodobow/Algosaurus/blob/master/server/api.py), [v4 전환 기록](https://github.com/dodobow/Algosaurus/blob/master/docs/api-v4.md), [공식 OpenAPI](https://backstage.solved.ac/api/v4/openapi). 공식 OpenAPI는 이번 실행 환경에서 직접 열리지 않아 실제 인증/응답 재검증이 필요하다. 외부 프로젝트 소스는 복사하지 않았다.

## Electron 통합 검증

`npm.cmd run test:electron-smoke`는 실제 Electron main/renderer/preload를 띄우고 임시 userData에서 IPC를 통한 프로필 저장과 SQLite 재조회, Python 입출력, 기존 IDE의 save-code/judge-start 실행을 확인한다. 설정 화면을 연 뒤 스크린샷과 결과 JSON을 `.cache/electron-smoke`에 저장한다. GitHub Actions에도 Windows 빌드와 이 검증을 추가했다. 아직 실제 실행 결과가 확보되지 않았으며 실행 전까지 완료로 표시하지 않는다.

현재 로컬 `.git`은 환경의 읽기 전용 보호 대상이므로 origin 변경과 로컬 브랜치 커밋을 수행할 수 없다. 원격 브랜치 반영은 GitHub 연결 도구를 사용한다. 기존 저장소 이력은 부모 커밋으로 남기고 작업 브랜치의 소스만 교체한다.
