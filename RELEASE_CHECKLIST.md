# Commercial release checklist

상용 공개 직전에 통과해야 할 검증 항목을 한 표로 모은 문서다. 각 행은 (항목 / 명령 / 대상 / 기대 결과 / 증거 / 상태 / 비고) 7 컬럼을 가진다. production hardening / CI 자동화 / 실 디바이스 / multi-version negotiation / i18n 같은 현재 미도입 항목은 마지막 "Deferred" 절(§9)에서 별도 추적한다.

이 문서는 새 verification을 도입하지 않는다. 모든 행은 이미 존재하는 명령, spec, 정책의 인용이다. 외부 문서를 인용할 때는 절 제목과 명시 anchor를 사용하고 절대 라인 번호를 쓰지 않는다. 외부 본문이 한 줄만 이동해도 카탈로그 행이 거짓이 되기 때문이다.

각 행의 "상태" 컬럼은 `green` / `green*` / `red` / `not yet measured` 중 하나로 채운다. `green*`는 1회 flaky 후 재실행에서 통과한 행이며, 같은 spec이 다시 깨질 경우 회귀 신호로 다뤄야 한다. Vite 전환 후의 정적·빌드·e2e 측정값은 이 구현 run에서 갱신한다. 0~5 외 카테고리(§6 fixture / §7 문서 / §8 origin·sandbox)는 1차 표면 인용·1:1 대조 형식이라 자동 측정 대상이 아니다. fixture 카테고리 행은 §4 / §5 e2e baseline에 spec이 포함되어 있으면 그 baseline 결과를 함께 인용한다.

<a id="pre-checks"></a>

## 0. 사전 점검

| 항목 | 명령 | 대상 | 기대 결과 | 증거 | 상태 | 비고 |
| --- | --- | --- | --- | --- | --- | --- |
| 작업 트리 클린 | `git status --short` | 루트 | 출력 0줄(추적된 변경 없음) | 터미널 출력 | green (2026-05-01) | 의도치 않은 변경이 섞이지 않았는지 한 번 더 확인 |
| Node 버전 | `node -v` | 루트 [`package.json`](package.json) `engines.node` (`^22.22.2 || ^24.15.0 || >=26.0.0`) | Node 22.22.2 이상의 22.x, 24.15.0 이상의 24.x, 또는 26 이상 | 터미널 출력 | green (2026-11-27, v24.21.0) | `package.json`의 `engines.node` 필드 인용. 하한은 `vitest@5.1.2`와 unit test가 쓰는 `jsdom@30.0.1`의 요구 범위를 함께 만족해야 한다 |
| pnpm 버전 | `pnpm -v` | 루트 [`package.json`](package.json) `packageManager` (`pnpm@10.34.5`) | `10.34.5` | 터미널 출력 | green (2026-08-26, 10.34.5) | Node 20.19.0 및 22.12.0에서 frozen install, lint, check-types, unit, build 통과. `package.json`의 `packageManager` 필드 인용 |

<a id="static-checks"></a>

## 1. 정적 검사

| 항목 | 명령 | 대상 | 기대 결과 | 증거 | 상태 | 비고 |
| --- | --- | --- | --- | --- | --- | --- |
| oxlint 검사 | `pnpm lint` (자동 수정 시 `pnpm lint:fix`) | 루트 (`oxlint`) | exit 0, no fixes applied | 터미널 출력 또는 CI log | green (2026-11-27, no warnings/errors) | 코드 변경 시 필수 |
| oxfmt format 무변경 확인 | `pnpm exec oxfmt --check .` | 루트 oxfmt formatter (check 모드) | exit 0, no fixes applied | 터미널 출력 | green (2026-11-27, all matched) | 루트 `format` script(`oxfmt .`)는 파일을 수정하므로 release 검증에는 `--check`를 사용한다. |
| TypeScript check-types | `pnpm check-types` | 루트 turbo (editor / host-test / exif-orientation: `tsc --noEmit`) | exit 0, tsc no-error | 터미널 출력 | green (2026-08-25, 3/3 successful) | 코드 변경 시 필수 |

<a id="build"></a>

## 2. 빌드

| 항목 | 명령 | 대상 | 기대 결과 | 증거 | 상태 | 비고 |
| --- | --- | --- | --- | --- | --- | --- |
| 전체 build | `pnpm build` | 루트 turbo (editor + host-test `vite build`) | 두 앱 모두 빌드 성공 | `apps/editor/dist` + `apps/host-test/dist` 산출 | green (2026-08-25, 2/2 successful) | Vite 8 |
| editor build | `pnpm --filter @iframe-image-editor/editor build` | [`apps/editor`](apps/editor) (`vite build`) | 빌드 성공 | `apps/editor/dist` | green (2026-08-25, 전체 build 포함) | — |
| host-test build | `pnpm --filter @iframe-image-editor/host-test build` | [`apps/host-test`](apps/host-test) (`vite build`) | 빌드 성공 | `apps/host-test/dist` | green (2026-08-25, 전체 build 포함) | — |
| nested static output | `IFRAME_PATH=/nested/iframe-image-editor pnpm --filter @iframe-image-editor/editor build` 후 `pnpm --filter @iframe-image-editor/editor verify:static-output /nested/iframe-image-editor` | [`apps/editor/dist`](apps/editor/dist) | 세 MPA route의 base path asset 참조와 정적 output 검증 성공 | 터미널 출력 | green (2026-08-25) | verifier는 환경변수가 아니라 base path 인자를 받는다. archive route 구조는 루트 archive gate에서 확인 |

<a id="unit-test"></a>

## 3. Unit test

| 항목 | 명령 | 대상 | 기대 결과 | 증거 | 상태 | 비고 |
| --- | --- | --- | --- | --- | --- | --- |
| 전체 unit test | `pnpm test` | 루트 turbo (editor / host-test / exif-orientation 의 vitest fan-out) | vitest summary 모두 pass | 터미널 출력 | green (2026-08-25, 3/3 successful, 45 file / 529 test) | React `act(...)` 및 Turbo output 경고는 있었으나 실패 없음. 각 package `--passWithNoTests` 동작 |
| editor unit test | `pnpm --filter @iframe-image-editor/editor test` | [`apps/editor/tests/unit`](apps/editor/tests/unit) | vitest pass | 터미널 출력 | green (2026-08-25, 40 file / 470 test) | — |
| host-test unit test | `pnpm --filter @iframe-image-editor/host-test test` | [`apps/host-test/tests/unit`](apps/host-test/tests/unit) | vitest pass (`--passWithNoTests`로 0 test도 허용) | 터미널 출력 | green (2026-08-25, 4 file / 34 test) | — |
| exif-orientation unit test | `pnpm --filter @repo/exif-orientation test` | [`packages/exif-orientation/tests/unit`](packages/exif-orientation/tests/unit) | vitest pass | 터미널 출력 | green (2026-05-01, 1 file / 25 test) | — |

<a id="e2e-editor"></a>

## 4. E2E — editor

editor playwright project 4종 전체 gate는 2026-08-25 전체 E2E 재측정에서 440개를 실행해 **411 passed / 29 skipped**로 완료했다. skip은 [`apps/editor/README.md`](apps/editor/README.md) `Cross-browser CI matrix (RM-081)` 절의 기존 (a)/(b) 분류만 해당한다.

| 항목 | 명령 | 대상 | 기대 결과 | 증거 | 상태 | 비고 |
| --- | --- | --- | --- | --- | --- | --- |
| editor full matrix | `pnpm --filter @iframe-image-editor/editor test:e2e` | 4 project, 440 scheduled | 의도된 skip 외 모두 pass | 터미널 출력 + Playwright report | green (2026-08-25, 411 passed / 29 skipped) | Chromium 110/0, WebKit 95/15, mobile 109/1, mobile-WebKit 97/13 (pass/skip). `vite-production-smoke.spec.ts`의 2 route smoke 포함 |
| editor preview smoke | `pnpm --filter @iframe-image-editor/editor test:e2e:preview` | [`apps/editor/tests/e2e/vite-production-smoke.spec.ts`](apps/editor/tests/e2e/vite-production-smoke.spec.ts) | Vite preview의 create/edit 및 mock-parent route smoke pass | 터미널 출력 | green (2026-08-25, 2 passed / 0 skipped) | production preview 실제 test 2개 |
| editor nested preview smoke | `pnpm --filter @iframe-image-editor/editor test:e2e:preview:nested` | nested base production 산출물의 create/edit/mock-parent + mock-parent iframe | route/asset 404 없음, iframe create/edit가 `/nested/iframe-image-editor` 아래 유지, protocol ready | 터미널 출력 | green (2026-08-25, 2 passed / 0 skipped) | `IFRAME_PATH=/nested/iframe-image-editor` build·preview 실제 산출물 |
| root full E2E | `pnpm test:e2e` | editor 4 project matrix 후 host-test 4 project matrix | 패키지 matrix를 동시에 실행하지 않고 둘 다 pass | 터미널 출력 + Playwright report | green (2026-08-25, editor 411 passed / 29 skipped 후 host-test 64 passed / 0 skipped) | 두 suite가 editor strict port 3310을 공유하므로 루트 script가 직렬화 |
| editor × chromium | `pnpm --filter @iframe-image-editor/editor test:e2e --project=chromium` | 21 spec ([`apps/editor/tests/e2e/`](apps/editor/tests/e2e/)) | 모든 그룹 pass(skip 0) | 터미널 출력 + Playwright report | green (2026-08-25, 110 passed / 0 skipped) | full matrix의 fresh project subtotal |
| editor × webkit | `pnpm --filter @iframe-image-editor/editor test:e2e --project=webkit` | 21 spec | 의도된 skip 외 모두 pass — `create` skip(b) 일부, `edit` skip(b) 일부, `rm063-origin-policy` skip(a) | 터미널 출력 + report | green (2026-08-25, 95 passed / 15 skipped) | full matrix의 fresh project subtotal |
| editor × mobile | `pnpm --filter @iframe-image-editor/editor test:e2e --project=mobile` | 21 spec | 의도된 skip 외 모두 pass — `create` skip(b) 일부 | 터미널 출력 + report | green (2026-08-25, 109 passed / 1 skipped) | full matrix의 fresh project subtotal |
| editor × mobile-webkit | `pnpm --filter @iframe-image-editor/editor test:e2e --project=mobile-webkit` | 21 spec | 의도된 skip 외 모두 pass — `create` skip(a,b) 일부, `rm063-origin-policy` skip(a) | 터미널 출력 + report | green (2026-08-25, 97 passed / 13 skipped) | iPhone 14 device. full matrix의 fresh project subtotal |
| SVG crop gate suite | `pnpm test:svg-crop` | [`apps/editor/tests/unit/fabricSvgCrop.test.ts`](apps/editor/tests/unit/fabricSvgCrop.test.ts), [`apps/editor/tests/unit/useFabricCropMode.test.tsx`](apps/editor/tests/unit/useFabricCropMode.test.tsx), [`apps/editor/tests/unit/useFabricImageLifecycle.test.tsx`](apps/editor/tests/unit/useFabricImageLifecycle.test.tsx), [`apps/editor/tests/e2e/svg-crop-quality.spec.ts`](apps/editor/tests/e2e/svg-crop-quality.spec.ts), [`apps/editor/tests/e2e/svg-embedded-image-crop-flip.spec.ts`](apps/editor/tests/e2e/svg-embedded-image-crop-flip.spec.ts) | SVG vector crop 품질과 embedded image SVG crop 방향 회귀 pass | 터미널 출력 + Playwright report | green (2026-05-04, 28 unit passed / 2 e2e passed) | SVG crop/export 경로 변경 시 우선 실행. 세부 배경은 [`docs/svg-crop-regression-history.md`](docs/svg-crop-regression-history.md) `우선 검증 명령` 절 |
| SVG result protocol unit suite | `pnpm --dir apps/editor exec vitest run tests/unit/protocol.test.ts tests/unit/protocolExporter.test.ts tests/unit/useFabricEditorHandle.test.tsx tests/unit/editorShellHooks.test.tsx --passWithNoTests` | editor protocol / export unit tests | SVG 가능 상태는 `image/svg+xml`, fallback 상태와 raster 입력은 `image/png` | 터미널 출력 | not yet measured | SVG 응답 정책 변경 시 우선 실행 |
| SVG crop diagnostics suite | `pnpm test:svg-crop:diagnostics` | [`apps/editor/tests/e2e/svg-zoom-crop-measurement.spec.ts`](apps/editor/tests/e2e/svg-zoom-crop-measurement.spec.ts), [`apps/editor/tests/e2e/svg-partial-crop-diagnosis.spec.ts`](apps/editor/tests/e2e/svg-partial-crop-diagnosis.spec.ts), [`docs/svg-zoom-crop-measurement.md`](docs/svg-zoom-crop-measurement.md), [`docs/svg-crop-diagnostics/`](docs/svg-crop-diagnostics/) | 측정값과 진단 dump 수집 spec pass | 터미널 출력 + docs 산출물 diff 확인 | green (2026-05-04, 2 e2e passed) | release gate가 아니라 evidence 수집용. 실행 시 `docs/svg-zoom-crop-measurement.md`와 `docs/svg-crop-diagnostics/` 산출물이 갱신될 수 있음 |

browser binary 사전 설치(WebKit 포함): `pnpm --filter @iframe-image-editor/editor exec playwright install chromium webkit`.

<a id="e2e-host-test"></a>

## 5. E2E — host-test

host-test playwright project 4종은 2026-08-25 전체 E2E 재측정에서 **64 passed / 0 skipped** (16 test × 4 project)를 기록했다. spec 그룹별 상세는 [`apps/host-test/README.md`](apps/host-test/README.md) `Cross-browser CI matrix (RM-081)` 절을 인용한다.

| 항목 | 명령 | 대상 | 기대 결과 | 증거 | 상태 | 비고 |
| --- | --- | --- | --- | --- | --- | --- |
| host-test full matrix | `pnpm --filter @iframe-image-editor/host-test test:e2e` | 4 project, 16 test × 4 | 64 passed / 0 skipped | 터미널 출력 + Playwright report | green (2026-08-25, 64 passed / 0 skipped) | Chromium, WebKit, mobile, mobile-webkit 각 16개 |
| host-test preview smoke | `pnpm --filter @iframe-image-editor/host-test test:e2e:preview` | [`apps/host-test/tests/e2e/host-integration.spec.ts`](apps/host-test/tests/e2e/host-integration.spec.ts) | Vite preview에서 host shell ready pass | 터미널 출력 | green (2026-08-25, 1 passed / 0 skipped) | production preview 실제 test 1개 |
| host-test × chromium | `pnpm --filter @iframe-image-editor/host-test test:e2e --project=chromium` | [`apps/host-test/tests/e2e/host-integration.spec.ts`](apps/host-test/tests/e2e/host-integration.spec.ts) (16 test 단일 파일) | 16 passed | 터미널 출력 + Playwright report | green (2026-08-25, 16 passed / 0 skipped) | full matrix의 fresh project subtotal |
| host-test × webkit | `pnpm --filter @iframe-image-editor/host-test test:e2e --project=webkit` | 동일 | 16 passed | 터미널 출력 + report | green (2026-08-25, 16 passed / 0 skipped) | full matrix의 fresh project subtotal |
| host-test × mobile | `pnpm --filter @iframe-image-editor/host-test test:e2e --project=mobile` | 동일 | 16 passed | 터미널 출력 + report | green (2026-08-25, 16 passed / 0 skipped) | full matrix의 fresh project subtotal |
| host-test × mobile-webkit | `pnpm --filter @iframe-image-editor/host-test test:e2e --project=mobile-webkit` | 동일 | 16 passed | 터미널 출력 + report | green (2026-08-25, 16 passed / 0 skipped) | full matrix의 fresh project subtotal |
| SVG result host integration suite | `pnpm --filter @iframe-image-editor/host-test test:e2e --project=chromium` | [`apps/host-test/tests/e2e/host-integration.spec.ts`](apps/host-test/tests/e2e/host-integration.spec.ts) | SVG fixture external Apply는 `image/svg+xml`, PNG fixture external Apply는 `image/png` | 터미널 출력 + host-test result metadata | green (2026-08-25, 4 project × SVG Apply pass) | full matrix 64/0에 포함 |

<a id="fixtures"></a>

## 6. Fixture coverage matrix

본 §6은 [`FIXTURES.md`](FIXTURES.md) `명시적 비범위` 절의 `fixture coverage matrix(RM-084)` 위임을 본 RM에서 **해제**한다. 즉 fixture coverage matrix 자체가 본 표다. catalog 진입점은 두 곳 — host-test runtime catalog([`apps/host-test/src/fixtures/`](apps/host-test/src/fixtures/), 18 entry)와 editor mock-parent builder([`apps/editor/src/mock-parent/MockParentApp.tsx`](apps/editor/src/mock-parent/MockParentApp.tsx)). 외부 binary는 [`apps/host-test/public/external/`](apps/host-test/public/external/)에 SOURCES.md와 함께만 둔다. 카테고리 union은 `basic | transparent | vector | large | broken | exif`이다 ([`FIXTURES.md`](FIXTURES.md) `정책 2: 네이밍`).

| 항목 | 명령 | 대상 | 기대 결과 | 증거 | 상태 | 비고 |
| --- | --- | --- | --- | --- | --- | --- |
| `basic` 카테고리 | host-test catalog load smoke (e2e §5) | [`apps/host-test/src/fixtures/`](apps/host-test/src/fixtures/) + [`apps/editor/src/mock-parent/MockParentApp.tsx`](apps/editor/src/mock-parent/MockParentApp.tsx) | basic PNG / JPEG fixture catalog 등록 + load smoke pass | host-test e2e report | verified (2026-05-01) — §5 baseline 포함 | RM-014 baseline. [`FIXTURES.md`](FIXTURES.md) `정책 2: 네이밍`의 카테고리 union |
| `transparent` 카테고리 | host-test catalog load smoke (e2e §5) | 동일 위치 | 투명 PNG fixture catalog 등록 + load smoke pass | host-test e2e report | verified (2026-05-01) — §5 baseline 포함 | — |
| `vector` 카테고리 | RM-041 / RM-042 spec — `pnpm --filter @iframe-image-editor/editor test:e2e tests/e2e/rm041-svg-sanitize.spec.ts tests/e2e/rm042-svg-late-rasterize.spec.ts` | [`apps/editor/tests/e2e/rm041-svg-sanitize.spec.ts`](apps/editor/tests/e2e/rm041-svg-sanitize.spec.ts), [`apps/editor/tests/e2e/rm042-svg-late-rasterize.spec.ts`](apps/editor/tests/e2e/rm042-svg-late-rasterize.spec.ts) | SVG fixture(svgText kind) sanitize / late-rasterize 회귀 pass | spec report | verified (2026-05-01) — §4 baseline 포함 | SVG script / animation / foreignObject 보존 안 함 ([`ARCHITECTURE.md`](ARCHITECTURE.md) `Image Pipeline` 절) |
| `large` 카테고리 | RM-044 spec — `pnpm --filter @iframe-image-editor/editor test:e2e tests/e2e/rm044-image-size-limit.spec.ts` | [`apps/editor/tests/e2e/rm044-image-size-limit.spec.ts`](apps/editor/tests/e2e/rm044-image-size-limit.spec.ts) | large fixture(20 MB / 24 MP 초과) → `image_too_large` lifecycle error 회귀 pass | spec report | verified (2026-05-01) — §4 baseline 포함 | 자동 downscale 없이 reject ([`ARCHITECTURE.md`](ARCHITECTURE.md) `Image Pipeline` 절) |
| `broken` 카테고리 | host-integration `broken fixture 실패` + RM-062 복구 (e2e §5) | [`apps/host-test/tests/e2e/host-integration.spec.ts`](apps/host-test/tests/e2e/host-integration.spec.ts) | broken kind fixture(parser 실패 의도적) → `editor-state.errorCode` / `last-error` / `last-fixture-outcome` 4개 표면 OR 회귀 + 정상 fixture 재load 시 reset | host-test e2e report | verified (2026-05-01) — §5 baseline 포함 | RM-014 / RM-062 |
| `exif` 카테고리 | RM-043 spec — `pnpm --filter @iframe-image-editor/editor test:e2e tests/e2e/rm043-exif-orientation.spec.ts` | [`apps/editor/tests/e2e/rm043-exif-orientation.spec.ts`](apps/editor/tests/e2e/rm043-exif-orientation.spec.ts) | EXIF orientation 1~8 (8 entry) 모두 정규화 회귀 pass | spec report | verified (2026-05-01) — §4 baseline 포함 | orientation 1~4 non-swap, 5~8 swap |
| 외부 공개 자산 — catalog smoke | host-test catalog load smoke (e2e §5) | [`apps/host-test/public/external/`](apps/host-test/public/external/) | `external-wmc-photo-jpeg` + `external-wmc-svg` 2 entry catalog 등록 + load smoke pass | catalog id 매칭 | verified (2026-05-01) — §5 baseline 포함 | CC0 only. `SOURCES.md`는 외부 자산과 같은 디렉터리에 보존 ([`FIXTURES.md`](FIXTURES.md) `정책 1: 추가 위치` 표) |
| 외부 공개 자산 — SHA-256 무결성 | `(cd apps/host-test/public/external && awk '/^## /{f=$2} /^- SHA-256:/{print $3"  "f}' SOURCES.md \| shasum -a 256 -c)` | [`apps/host-test/public/external/SOURCES.md`](apps/host-test/public/external/SOURCES.md) + 같은 디렉터리 binary | 모든 entry `: OK`로 출력, exit 0 | 터미널 출력 | green (2026-05-01, `wmc-signac-still-life-thumb400.jpg: OK` / `wmc-monitor-icon.svg: OK`) | release 직전 매번 재계산해 SOURCES.md 기록과 대조한다. SOURCES.md가 함께 변조되는 경우는 PR diff와 라이선스 라벨 review로 잡는다 ([`FIXTURES.md`](FIXTURES.md) `외부 출처 binary 도입 4단계 절차`) |
| license 도입 4단계 | (신규 외부 binary 추가 시) 라이선스 확인 → SHA-256 → SOURCES.md → PR 라벨 | [`FIXTURES.md`](FIXTURES.md) `외부 출처 binary 도입 4단계 절차` | 4단계 모두 완료 + SOURCES.md 새 entry + PR description에 description page URL과 라이선스 라벨 | SOURCES.md diff + PR description | N/A — 본 RM 신규 외부 binary 추가 없음 | CC0 / Public Domain / PD-self만 허용. 크기 가이드 JPEG ≤ 200 KB / SVG ≤ 50 KB |

> **fixture coverage 기준**: 본 §6 표 자체가 [`FIXTURES.md`](FIXTURES.md) `명시적 비범위` 절의 fixture coverage matrix 역할을 한다.

<a id="docs"></a>

## 7. 문서 정합성

본 §7은 검증 대상 문서의 갱신/모순 점검을 추적한다. 점검 항목 없는 문서(AGENTS.md / CLAUDE.md)는 본 표에 두지 않는다.

| 항목 | 명령 | 대상 | 기대 결과 | 증거 | 상태 | 비고 |
| --- | --- | --- | --- | --- | --- | --- |
| [`README.md`](README.md) `상용 공개 준비` 절 | 수동 점검 — legacy 작업 폴더와 삭제 예정 로드맵 문서 안내가 없는지 확인 | [`README.md`](README.md) `상용 공개 준비` 절 | dead link와 작업 폴더 안내 제거 + RELEASE_CHECKLIST.md / ARCHITECTURE.md / FEATURES.md 안내 유지 | grep 결과 + diff | verified (2026-05-01) | 현재 onboarding 문서 기준 |
| [`ARCHITECTURE.md`](ARCHITECTURE.md) 본문 무변경 + §8 일치 | 수동 1:1 대조 — `Origin & Sandbox 정책` / `Image Pipeline` / `Public Contract` / `Protocol Versioning` 절 vs 카탈로그 §0~§8 | [`ARCHITECTURE.md`](ARCHITECTURE.md) 4 절 | 본문이 §8과 1:1 일치, 모순 없음, 본문 무변경 | 1:1 대조 노트 | verified (2026-05-01) | wire 계약 보호 — ARCHITECTURE.md 본문은 본 RM에서 변경하지 않는다 |
| [`INTEGRATION.md`](INTEGRATION.md) 더 읽을 거리 | 수동 점검 — §9가 작업 번호나 로드맵 문서 의존 없이 RELEASE_CHECKLIST.md deferred 항목을 안내 | [`INTEGRATION.md`](INTEGRATION.md) §9 후속 항목 안내 | 후속 항목 추적 링크가 RELEASE_CHECKLIST.md `#deferred`를 가리킴 | diff | verified (2026-05-01) | 외부 host 개발자용 끝맺음 |
| [`FIXTURES.md`](FIXTURES.md) coverage matrix 안내 | 수동 점검 — `명시적 비범위` 절의 fixture coverage matrix 항목 표현 | [`FIXTURES.md`](FIXTURES.md) `명시적 비범위` 절 | fixture coverage matrix가 RELEASE_CHECKLIST.md §6에 정리되어 있음을 안내 | diff | verified (2026-05-01) | fixture 정책 문서와 checklist 연결 |
| [`FEATURES.md`](FEATURES.md) 제품 기능 요약 | 수동 점검 — 과거 작업 완료 기록 대신 현재 기능과 특징 중심으로 정리 | [`FEATURES.md`](FEATURES.md) 전체 | editor, host integration, image pipeline, fixture, verification, deferred 항목을 한두 줄 단위로 설명 | diff + grep | verified (2026-05-01) | 새 git history용 요약 문서 |
| [`apps/editor/README.md`](apps/editor/README.md) RM-081 표 일치 | 수동 1:1 대조 — `Cross-browser CI matrix (RM-081)` 절 vs 카탈로그 §4 | [`apps/editor/README.md`](apps/editor/README.md) `Cross-browser CI matrix (RM-081)` 절 | project 4종 이름 + skip 카테고리 (a) / (b) 표현이 §4와 1:1 일치 | 1:1 대조 노트 | verified (2026-05-01) | 본문 무변경 |
| [`apps/host-test/README.md`](apps/host-test/README.md) RM-081 표 + sandbox 절 일치 | 수동 1:1 대조 — `Cross-browser CI matrix (RM-081)` 절 vs §5 + `Iframe Sandbox 설정 (RM-063)` 절 vs §8 | [`apps/host-test/README.md`](apps/host-test/README.md) `Cross-browser CI matrix (RM-081)` / `Iframe Sandbox 설정 (RM-063)` 2 절 | project 4종 이름 + 현재 16 test 명단이 §5와 1:1 일치, sandbox 절이 §8과 모순 없음 | 1:1 대조 노트 | not yet measured | SVG result test 추가 후 재측정 필요 |

<a id="origin-sandbox"></a>

## 8. Origin / Sandbox 정책

본 §8은 [`ARCHITECTURE.md`](ARCHITECTURE.md) `Origin & Sandbox 정책` 절과 [`INTEGRATION.md`](INTEGRATION.md) §2 `Origin 정책`을 1:1로 인용한다. 두 문서가 모순될 시 wire 계약 변경이 필요한 사안이므로 별도 설계 변경으로 다룬다.

| 항목 | 명령 | 대상 | 기대 결과 | 증거 | 상태 | 비고 |
| --- | --- | --- | --- | --- | --- | --- |
| origin 해석 순서 | 수동 점검 — 두 문서 1:1 대조 | [`INTEGRATION.md`](INTEGRATION.md) §2 `Origin 해석 순서` / [`ARCHITECTURE.md`](ARCHITECTURE.md) `Origin 해석 순서` 절 | "1. URL query `parentOrigin` → 2. `document.referrer` fallback" 두 문서 일치 | 1:1 대조 노트 | verified (2026-05-01) | wire 계약 변경 금지 |
| `null`로 떨어지는 입력 | 수동 점검 — 두 문서 1:1 대조 | [`INTEGRATION.md`](INTEGRATION.md) §2 `null로 떨어지는 경우` / [`ARCHITECTURE.md`](ARCHITECTURE.md) `Origin & Sandbox 정책` 절 안의 null 4 카테고리 | 4 카테고리 (`parentOrigin` null/빈, URL parse 실패, referrer `"null"`, referrer `"*"`/유효하지 않은 URL) 두 문서 일치 | 1:1 대조 노트 | verified (2026-05-01) | `null`로 떨어지면 inbound message 모두 drop |
| 권장 sandbox token | 수동 점검 — 두 문서 1:1 대조 | [`INTEGRATION.md`](INTEGRATION.md) §2 `권장 sandbox token set` / [`ARCHITECTURE.md`](ARCHITECTURE.md) `권장 sandbox` 절 | `allow-scripts allow-same-origin` 두 token 두 문서 일치 | 1:1 대조 노트 | verified (2026-05-01) | `allow-same-origin` 빠지면 origin 정책과 양립 불가능 |
| 의도적 제외 token | 수동 점검 — 두 문서 1:1 대조 | [`INTEGRATION.md`](INTEGRATION.md) §2 `의도적 제외 token` 행 / [`ARCHITECTURE.md`](ARCHITECTURE.md) `권장 sandbox` 절 끝 의도적 제외 token 행 | 5 token (`allow-top-navigation` / `allow-popups` / `allow-modals` / `allow-forms` / `allow-downloads`) 두 문서 일치 | 1:1 대조 노트 | verified (2026-05-01) | 추가 token 도입은 본 RM 범위 밖 |
| origin policy e2e 회귀 | `pnpm --filter @iframe-image-editor/editor test:e2e tests/e2e/rm063-origin-policy.spec.ts` | [`apps/editor/tests/e2e/rm063-origin-policy.spec.ts`](apps/editor/tests/e2e/rm063-origin-policy.spec.ts) | chromium / mobile pass, webkit / mobile-webkit skip(a) | 터미널 출력 + report | verified (2026-05-01) — §4 baseline 포함 | RM-063. WebKit headless same-origin handshake 1초 SLA — [`apps/editor/README.md`](apps/editor/README.md) `Skip 카테고리` 절 (a) |

<a id="deferred"></a>

## 9. Deferred

현재 구현하지 않으나 상용 공개 전 추적해야 하는 항목이다. 실제 도입 시에는 카탈로그 §1~§8의 구체 검증 행으로 승격한다.

상태 라벨 규칙: `deferred`는 아직 설계 또는 구현을 시작하지 않은 항목이고, `not yet wired`는 필요성이 확인되었지만 자동화 또는 운영 연결이 남은 항목이다.

| 항목 | 명령 | 대상 | 기대 결과 | 증거 | 상태 | 비고 |
| --- | --- | --- | --- | --- | --- | --- |
| actual Chrome 75 runtime | 실제 Chrome 75 환경에서 create/edit/mock-parent 및 host iframe smoke 수행 | Vite production build (`target: "chrome75"`) | 실제 Chrome 75에서 편집·protocol·export 흐름 확인 | 브라우저 버전/OS가 포함된 수동 검증 기록 | deferred | Chrome 75는 production syntax/CSS target일 뿐, 최신 Playwright Chromium/WebKit/mobile automation으로 대체할 수 없음 |
| production hardening | 별도 설계 후 도입 | CSP `frame-ancestors` / Permissions-Policy header / COOP / COEP / runtime origin allowlist (build-time allowlist는 `VITE_ALLOWED_PARENT_ORIGINS`로 도입) | 정책 확정 후 §8로 promotion | 설계 문서 + 검증 결과 | deferred | [`INTEGRATION.md`](INTEGRATION.md) §2 footnote / §9 후속 항목 안내와 같은 범위 |
| CI 자동화 | 부분 도입 | `.github/workflows/ci.yml` (PR은 chromium, 예약·수동 실행은 4 project) | 첫 green run 확인 후 §1–§5로 promotion | CI run log | not yet measured | GitHub에서 실행한 기록은 아직 없음. Playwright sharding과 browser cache는 미도입 |
| 실 디바이스 검증 | 별도 작업에서 도입 | BrowserStack / Sauce Labs / 실 iOS / Android | 정책 확정 후 §4 / §5로 promotion | 디바이스 테스트 리포트 | deferred | Playwright mobile emulation과 별개의 검증 |
| multi-version negotiation | 별도 설계 후 도입 | URL-level version 협상 / protocol v2 도입 / multi-version compatibility window | wire 계약 갱신 시 §7 / §8 갱신 | protocol 설계 문서 + 호환성 테스트 | deferred | [`ARCHITECTURE.md`](ARCHITECTURE.md) `Protocol Versioning` 절과 [`INTEGRATION.md`](INTEGRATION.md) §9 후속 항목 안내도 같은 범위 |
| i18n 인프라 | 별도 작업에서 도입 | 영어 등 추가 언어 메시지 카탈로그 (현재 한국어 단일) | INTEGRATION.md §6.5 카탈로그 다국어화 | message catalog diff + 테스트 | deferred | 현재 사용자 가시 메시지는 한국어 기준 |
| Firefox CI matrix | 별도 작업에서 도입 | playwright `firefox` project (editor + host-test) 추가 | §4 / §5에 firefox 행 추가 | Firefox e2e report | deferred | 현재 matrix는 Chromium, WebKit, mobile, mobile WebKit 기준 |
