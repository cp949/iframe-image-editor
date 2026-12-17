#!/usr/bin/env bash

set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SCRIPT_NAME="$(basename "${BASH_SOURCE[0]}")"

# 배포할 프로젝트 설정
PROJECT_NAME="iframe-image-editor"
APP_DIR="$ROOT_DIR/apps/editor"

OUT_DIR="$APP_DIR/dist"
ARCHIVE_PATH="$ROOT_DIR/${PROJECT_NAME}.tar.gz"
ENV_FILE="$ROOT_DIR/iframe.env"

load_env_file() {
  local env_file="$1"

  [ -f "$env_file" ] || return 0

  while IFS='=' read -r key value; do
    case "$key" in
      "" | \#*) continue ;;
      IFRAME_PATH)
        if [ -z "${IFRAME_PATH:-}" ]; then
          IFRAME_PATH="$value"
        fi
        ;;
      VITE_ALLOWED_PARENT_ORIGINS)
        if [ -z "${VITE_ALLOWED_PARENT_ORIGINS:-}" ]; then
          export VITE_ALLOWED_PARENT_ORIGINS="$value"
        fi
        ;;
    esac
  done < "$env_file"
}

load_env_file "$ENV_FILE"

if [ -z "${IFRAME_PATH:-}" ]; then
  echo "IFRAME_PATH is required."
  echo "Example: IFRAME_PATH=/upload/path ./$SCRIPT_NAME"
  exit 1
fi

export IFRAME_PATH

if ! command -v pnpm >/dev/null 2>&1; then
  echo "pnpm is required."
  exit 1
fi

if [ ! -d "$APP_DIR" ]; then
  echo "Editor app directory not found: $APP_DIR"
  exit 1
fi

# node_modules가 없는 상태에서도 스크립트 동작
pnpm install

pnpm --dir "$APP_DIR" build

pnpm --dir "$APP_DIR" verify:static-output "$IFRAME_PATH"

if [ ! -d "$OUT_DIR" ]; then
  echo "Static output directory not found: $OUT_DIR"
  exit 1
fi

STAGING_DIR="$(mktemp -d "$ROOT_DIR/.iframe-build.XXXXXX")"
trap 'rm -rf "$STAGING_DIR"' EXIT

mkdir -p "$STAGING_DIR/$PROJECT_NAME"
cp -R "$OUT_DIR/." "$STAGING_DIR/$PROJECT_NAME/"

# 모든 정적 산출물을 staging에 복사한 뒤에만 이전 archive를 교체한다.
rm -f "$ARCHIVE_PATH"
tar -czf "$ARCHIVE_PATH" -C "$STAGING_DIR" "$PROJECT_NAME"

echo "Created $ARCHIVE_PATH"
