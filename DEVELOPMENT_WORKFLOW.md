# 개발 작업 매뉴얼

이 저장소의 모든 변경은 **작업 브랜치 생성 → 구현 → 검증 → 커밋 → 작업 브랜치 푸시 → main 병합 → main 푸시 → 최종 확인** 순서로 진행한다. main에서 직접 수정·커밋하지 않는다. 현재 진행 상황과 검사 결과를 사용자에게 공유하며, 이미 승인한 범위의 통상적인 작업은 반복 확인하지 않는다.

## 1. 시작과 브랜치 이름

먼저 `AGENTS.md`와 이 문서를 읽고 작업 폴더·현재 브랜치·미커밋 변경을 확인한다. 기존 변경을 reset/clean으로 지우지 않는다. 다른 작업의 변경이 있으면 보존하고 별도 worktree 또는 분리된 브랜치에서 진행한다.

```powershell
git status --short
git branch --show-current
git remote -v
git fetch origin
git switch main
git merge --ff-only origin/main
git switch -c feature/mastery-evidence-scoring
```

각 단계가 실패하면 다음 명령으로 넘어가지 말고 원인을 해결한다. 자동 실행 스크립트에서는 외부 명령의 `$LASTEXITCODE`를 검사한다.

브랜치는 `<종류>/<대상>-<작업>` 형식을 쓰며 영문 소문자·숫자·하이픈만 사용한다. 한 브랜치에는 하나의 관련 작업 묶음을 담는다.

| 종류 | 용도 | 예시 |
|---|---|---|
| `feature/` | 기능·개발 단계 구현 | `feature/stage-3-personalization` |
| `fix/` | 동작 오류 수정 | `fix/review-duplicate-submission` |
| `docs/` | 문서·개발 절차 | `docs/development-workflow` |
| `refactor/` | 동작을 유지하는 구조 개선 | `refactor/learning-ipc-handlers` |
| `test/` | 테스트만 추가·수정 | `test/mastery-replay-regression` |
| `chore/` | 의존성·빌드·도구 관리 | `chore/windows-build-config` |

이미 같은 이름의 브랜치가 있으면 내용을 확인하고, 다른 작업이면 구체적인 이름이나 순번을 붙인다. 이름을 재사용하면서 다른 작업을 덮어쓰지 않는다.

## 2. 구현과 검증

- 사용자 요청과 개발 단계를 기준으로 범위를 정한다. 결정이 필요한 실제 쟁점은 질문하고, 독립적으로 할 수 있는 작업은 계속 진행한다.
- 기존 학습 데이터·실패 코드·GitHub 이력을 보존한다. DB 변경에는 마이그레이션과 기존 데이터 보존 검사를 포함한다.
- 변경에 맞는 테스트와 타입 검사·빌드를 수행한다. 코드 변경은 관련 회귀 검사와 Electron 통합 검사를 포함한다. 화면을 바꾸면 실제 렌더링도 확인한다.
- **문서만 바뀐 경우**에는 내용·명령 예시·참조 경로·`git diff --check`를 확인하며, 실행 코드가 바뀌지 않았다면 전체 앱 테스트를 반복하지 않아도 된다. 저장소 보호 규칙의 필수 검사가 있다면 그 규칙을 우선한다.
- 실패·미실행·실계정 미검증을 통과로 적지 않는다. 임시 DB와 로컬 Git 원격 저장소로 검사할 수 있는 작업은 실제 사용자 저장소에 가짜 데이터를 올리지 않는다.

```powershell
npm.cmd exec tsc -- --noEmit --skipLibCheck
npm.cmd run test:stage1
npm.cmd run test:stage2
# 이후 단계의 test:stageN 스크립트가 있으면 함께 실행
npm.cmd run build
npm.cmd exec jest -- --runInBand --watchAll=false
npm.cmd run test:electron-smoke
git diff --check
```

작업에 필요한 검사가 통과한 뒤에는 새 변경이나 미해결 문제가 없는 한 같은 검사를 불필요하게 반복하지 않는다.

## 3. 커밋 메시지

모든 새 커밋은 `<type>(<scope>): <summary>` 형식을 사용한다. 기존 커밋 이력은 이 형식에 맞추려고 재작성하지 않는다.

| type | 내용 |
|---|---|
| `feat` | 사용자 기능 추가 |
| `fix` | 버그 수정 |
| `docs` | 문서 변경 |
| `refactor` | 동작 변경 없는 구조 개선 |
| `test` | 테스트만 변경 |
| `chore` | 빌드·설정·의존성·작업 도구 |

scope는 변경의 중심 모듈을 나타낸다. 예: `personalization`, `mastery`, `recommendation`, `review`, `curriculum`, `runner`, `database`, `github`, `ui`, `workflow`. 여러 모듈을 연결하는 단계 구현은 전체 기능을 나타내는 scope를 사용한다.

summary는 영문 소문자로 시작하는 구체적인 동작 설명으로 쓰고 마침표를 붙이지 않는다. 헤더 전체는 가급적 72자 이내로 유지한다. `update`, `fix bug`, `작업 완료`처럼 결과를 알 수 없는 메시지는 쓰지 않는다. 본문은 한국어로 작성해도 되며 변경 이유·검증·남은 제한을 필요한 만큼 적는다.

```text
feat(personalization): add evidence-based mastery and review scheduling
fix(review): prevent duplicate completion from the same attempt
docs(workflow): standardize branches commits and merges
```

커밋 전 diff를 확인하고 관련 경로만 명시적으로 스테이징한다. 다른 사람의 변경·인증 정보·학습 DB·캐시·실행 산출물을 함께 넣지 않는다. Git 작성자 설정을 임의로 다른 사람의 정보로 바꾸지 않는다.

```powershell
git diff --stat
git diff --check
git add src/core/personalization tests/stage3.test.cjs
git diff --cached --stat
git commit -m "feat(personalization): add evidence-based mastery scoring"
git push --set-upstream origin feature/mastery-evidence-scoring
```

## 4. 푸시와 main 병합

반드시 작업 브랜치에 먼저 커밋하고 해당 브랜치를 원격에 푸시한다. 코드 변경은 해당 커밋의 CI 결과를 확인한 뒤 승인된 대상인 main으로 병합한다. 사용자나 저장소가 PR 승인을 요구하면 그 절차를 따른다. 별도 요구가 없고 병합 권한이 이미 승인되어 있으면 반복 승인 질문 없이 진행한다.

main 병합은 fast-forward를 기본으로 하여 검증한 커밋을 그대로 반영한다.

```powershell
git fetch origin
git switch main
git merge --ff-only origin/main
git merge --ff-only feature/mastery-evidence-scoring
git push origin main
git status --short
git log -1 --oneline
git ls-remote origin refs/heads/main
```

- main이 먼저 변경되어 fast-forward가 불가능하면 **작업 브랜치에서** 최신 `origin/main`을 병합하고 충돌을 해결한다. 새 diff에 필요한 검사를 다시 수행하고 작업 브랜치에 커밋·푸시한 뒤 main 병합을 재시도한다.
- main에서 충돌 해결용 직접 커밋을 만들지 않는다. 공유한 커밋의 강제 푸시나 이력 재작성은 명시적인 허용 없이 수행하지 않는다.
- 작업 브랜치 푸시만 성공했는데 main 반영까지 끝났다고 보고하지 않는다. 로컬 HEAD와 원격 main의 SHA를 확인한다.
- 작업 브랜치는 기본적으로 남겨 검토·추적에 사용한다. 다른 변경이나 브랜치를 임의로 지우지 않는다.

## 5. 완료 보고

변경된 동작, 브랜치·커밋·main 반영 여부, 검사 결과, 실행본이나 문서 위치, 실제로 남은 제한을 간결하게 보고한다. 아직 진행 중인 개발 단계가 있으면 완료한 작업과 구분해 알린다.

이 문서는 앞으로의 모든 작업에 적용한다. 사용자의 최신 지시와 `AGENTS.md`가 우선하며, 절차가 바뀌면 별도 문서 브랜치에서 이 문서를 함께 갱신한다.
