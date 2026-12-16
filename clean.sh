#!/usr/bin/env bash

# 저장소의 설치 의존성, Turbo 캐시, 빌드 산출물을 정리한다.
set -euo pipefail
shopt -s nullglob

# 다른 저장소에 복사할 때는 이 목록을 워크스페이스와 빌드 설정에 맞춘다.
# 경로는 저장소 루트 기준이다. 워크스페이스 상위 경로의 바로 아래만 탐색한다.
workspace_parents=(apps packages)
build_directories=(apps/editor/dist apps/host-test/dist)
build_files=(iframe-image-editor.tar.gz)

if [[ $# -gt 1 || ( $# -eq 1 && "$1" != --dry-run ) ]]; then
  printf '사용법: %s [--dry-run]\n' "${0##*/}" >&2
  exit 2
fi

CDPATH= cd -- "$(dirname -- "${BASH_SOURCE[0]}")"
mode="${1:-}"

is_local_path() {
  local path="$1"
  [[ -n "$path" && "$path" != /* && "/$path/" != */../* && "/$path/" != */./* ]] || return 1

  while [[ "$path" == */* ]]; do
    [[ ! -L "$path" ]] || return 1
    path="${path%/*}"
  done
  [[ ! -L "$path" ]]
}

remove_output() {
  local path="$1"
  if [[ "$mode" == --dry-run ]]; then
    printf '[dry-run] %s\n' "$path"
  else
    rm -rf -- "$path"
    printf '삭제: %s\n' "$path"
  fi
}

directories=(node_modules .turbo "${build_directories[@]}")
for parent in "${workspace_parents[@]}"; do
  is_local_path "$parent" || continue
  for workspace in "$parent"/*; do
    [[ ! -L "$workspace" && -f "$workspace/package.json" ]] || continue
    directories+=("$workspace/node_modules" "$workspace/.turbo")
  done
done

for path in "${directories[@]}"; do
  if is_local_path "$path" && [[ -d "$path" ]]; then
    remove_output "$path"
  fi
done

for path in "${build_files[@]}"; do
  if is_local_path "$path" && [[ -f "$path" ]]; then
    remove_output "$path"
  fi
done
