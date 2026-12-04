#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
uv sync --frozen
uv run --no-sync python -m codepath.catalog || echo "문제집 다운로드가 지연되어 저장된 목록으로 시작합니다." >&2
if command -v ollama >/dev/null && ! curl --silent --fail --max-time 2 http://127.0.0.1:11434/api/tags >/dev/null; then
  mkdir -p local
  OLLAMA_HOST=127.0.0.1:11434 OLLAMA_NO_CLOUD=1 ollama serve >>local/ollama.log 2>&1 &
fi
if [[ ! -f web/dist/index.html || ! -d web/node_modules ]] || [[ -n "$(find web/src web/package.json web/package-lock.json web/index.html web/vite.config.ts web/tsconfig.json -newer web/dist/index.html -print -quit 2>/dev/null)" ]]; then
  (cd web && npm ci --no-audit --no-fund && npm run build)
fi
image=$(uv run --no-sync python -c 'from codepath.runner import IMAGE; print(IMAGE)')
if docker info >/dev/null 2>&1; then
  if ! docker image inspect "$image" >/dev/null 2>&1; then
    docker pull "$image" || echo "Docker 이미지를 준비하면 코드 실행을 사용할 수 있습니다." >&2
  fi
else
  echo "Docker를 켜면 코드 실행을 사용할 수 있습니다. 학습 앱을 시작합니다." >&2
fi
exec uv run --no-sync uvicorn codepath.app:app --host 127.0.0.1 --port "${CODEPATH_PORT:-8765}"
