# Agent Instructions

이 저장소에서 작업하는 에이전트는 이 문서를 우선 확인한다. 구현 전에는 기존 코드와 문서를 먼저 읽고, 사용자 변경사항을 되돌리지 않는다.

## 이 프로젝트

iframe으로 host 앱에 삽입하는 작고 안정적인 Image Editor.
host가 shell을 소유하고, editor iframe은 canvas, crop, image export에 집중한다.
범용 이미지 편집기가 아니다 — 도장, 스티커, 텍스트, 브러시, 필터, 레이어는 범위 밖이다.

## 문서

- 빠른 시작과 저장소 구조: `README.md`
- 아키텍처 경계와 설계 결정: `ARCHITECTURE.md`
- 현재 제공 기능과 제품 특성: `FEATURES.md`
- 외부 host 통합 절차: `INTEGRATION.md`
- fixture 추가/변경 정책: `FIXTURES.md`
- 공개 전 검증 기준: `RELEASE_CHECKLIST.md`
- 도메인 용어집: `CONTEXT.md`
- 레거시 브라우저 기술 선택 지침: `docs/browser-support/LEGACY-BROWSER-GUIDE.md`
- 브라우저 호환성 계약: `docs/browser-support/BROWSER-SUPPORT.md`

## 주석 규칙

- 소스코드 주석을 작성하거나 수정할 때는 `comment-korean` 스킬을 사용한다.
- 소스코드 주석은 한글로 작성한다.
- 구현을 그대로 읽어주는 주석보다 의도, 책임, 주의점이 드러나는 주석을 우선한다.
- 불필요한 주석을 남발하지 말고, 코드 의미를 이해한 뒤 정확한 주석만 남긴다.

## 테스트 코드 규칙

- 테스트 코드를 작성하거나 수정할 때는 `test-korean-style` 스킬을 사용한다.
- 테스트 코드 주석은 한글로 작성한다.
- 테스트 제목은 반드시 한글로 작성한다.
- 테스트 제목만 읽어도 기대 결과가 드러나야 한다.
- 모든 테스트 파일의 최상단에는 파일이 무엇을 검증하는지 설명하는 블록 주석을 둔다.
- 테스트 파일 안의 named helper function에는 목적과 사용 맥락을 설명하는 블록 주석을 둔다.

## 검증

- 문서만 변경했더라도 가능한 경우 `pnpm lint`를 실행한다.
- 코드 변경 시 관련 package의 unit test, typecheck, e2e를 변경 위험도에 맞게 실행한다.
- crop/export, iframe protocol, image pipeline 변경은 단순 DOM 확인만으로 끝내지 말고 관련 unit/e2e 검증을 추가한다.

## 완료 전 필수 검증

작업을 마무리하기 전에는 아래 명령이 모두 통과해야 한다.

```bash
pnpm lint:fix
pnpm format
pnpm check-types
```

자동 수정을 원하지 않거나 변경 여부만 확인할 때는 `pnpm lint:fix` 대신 `pnpm lint`를 실행한다. 둘 다 실행할 필요는 없다.

`pnpm format`이 작업 범위 밖 파일을 대량 변경하면 기능/문서 변경과 섞어 커밋하지 않는다. formatting-only 변경은 별도 커밋으로 분리하고, 변경량이 크면 커밋 전 사용자에게 보고한다.

## 주의사항

- 기존 사용자 변경사항을 되돌리지 않는다.
- Fabric 7.3.1에서 제거된 옵션인 `lockUniScaling`, `hasRotatingPoint`를 사용하지 않는다.
- 이 프로젝트는 범용 이미지 편집기가 아니다. 도장, 스티커, 텍스트, 브러시, 필터, 레이어 편집은 범위 밖이다.
