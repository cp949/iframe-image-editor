# Fixture 관리 정책

이 문서는 fixture 추가/변경의 단일 진입점이다. host-test catalog(`apps/host-test/src/fixtures/`), editor mock-parent builder(`apps/editor/src/mock-parent/MockParentApp.tsx`), editor e2e file-picker fixture(`apps/editor/tests/e2e/fixtures/`)가 fixture의 세 진입점이며, 새 contributor는 이 문서 하나만 읽고 fixture 추가/변경 절차를 결정할 수 있어야 한다.

## 현황 요약

RM-080 완료 시점(2026-04-29) 기준:

- host-test catalog: 18 entry. runtime 생성 또는 inline literal 16개 + 외부 공개 fixture 2개.
- repo 안에 다른 binary 이미지 fixture는 없다.
- EXIF orientation은 1–8 모두 보유한다.

## 정책 1: 추가 위치 (where)

| 위치 | 경로 | 비고 |
|------|------|------|
| host-test runtime catalog | `apps/host-test/src/fixtures/` | host shell 노출, `FIXTURE_CATALOG` 등록 |
| host-test 외부 공개 자산 | `apps/host-test/public/external/` | 정적 디렉터리. 라이선스 evidence를 같은 디렉터리 `SOURCES.md`에 보존하고 catalog는 `loadBundledImageAsDataUrl("/external/...")`로 fetch |
| editor mock-parent | `apps/editor/src/mock-parent/MockParentApp.tsx` builder, 길어지면 `apps/editor/src/mock-parent/fixtures/`로 분리 | e2e가 `data-testid` button으로 호출 |
| editor e2e file-picker fixture | `apps/editor/tests/e2e/fixtures/` | Playwright spec이 `setInputFiles`로 직접 로드. 사용자 제공 승인 회귀 fixture가 들어가는 위치 (정책 3 참조) |
| package 내부 unit fixture | 각 package `tests/unit/__fixtures__/` 또는 inline literal | binary 커밋 금지 |
| 사용자 제공 private fixture | `.gitignore`된 경로 또는 host shell 로컬 입력 | 절대 commit 금지 |

## 정책 2: 네이밍

- **catalog id**: 슬러그(kebab-case), `<카테고리>-<특징>` 패턴. 예: `basic-png`, `exif-orientation-3-jpeg`, `external-wmc-photo-jpeg`. host UI testid와 README 표 키로 함께 사용되므로 안정적이어야 한다.
- **builder 파일**: `create<설명>.ts(x)`. 예: `createLargePngDataUrl.ts`, `createExifOrientationJpeg.ts`.
- **RM-bound fixture**: 도입 RM 번호를 notes/주석에 기록한다.
- **카테고리**: `FixtureCategory` union(`basic | transparent | vector | large | broken | exif`)에서 선택. 새 카테고리 추가 시 host-test README 표와 동시에 갱신한다.
- **외부 자산 파일명**: `<source>-<short-description>-<variant>.<ext>` 패턴. 예: `wmc-signac-still-life-thumb400.jpg`, `wmc-monitor-icon.svg`. 원본 파일명을 그대로 쓰지 않는다.

## 정책 3: 라이선스 / 생성 방식

원칙: runtime 생성 또는 inline literal을 우선한다. 외부 binary는 명확한 open license가 있을 때만 허용한다.

허용되는 source kind 5종(`FixtureSource.kind`): `dataUrl`, `svgText`, `generated`, `broken`, `bundled`. 각 의미는 [`apps/host-test/src/fixtures/types.ts`](apps/host-test/src/fixtures/types.ts)의 union 주석을 따른다.

### 외부 출처 binary 도입 4단계 절차

1. 라이선스(`CC0`/`Public Domain`/`PD-self`)를 description page에서 확인한다. CC-BY/CC-BY-SA처럼 attribution 의무가 있는 라이선스는 별도 운영 정책이 정해질 때까지 도입하지 않는다.
2. 파일을 다운로드해 `apps/host-test/public/external/`(또는 적절한 분류 위치)에 슬러그 파일명으로 저장하고 SHA-256 해시를 계산한다.
3. 같은 디렉터리 `SOURCES.md`에 항목을 추가한다: 파일명, 원본 description page URL, 직접 다운로드 URL, 작가(또는 Anonymous), 라이선스, 다운로드 일자, SHA-256, 파일 크기.
4. PR description에 description page URL과 라이선스 라벨을 다시 기재해 review evidence를 남긴다.

크기 가이드: JPEG ≤ 200 KB, SVG ≤ 50 KB. WMC thumbnail variant 사용 가능.

private fixture는 절대 커밋하지 않는다.

### 사용자 제공 승인 회귀 fixture

외부 라이선스 절차(외부 출처 binary 4단계)와 분리된 별도 범주다. 사용자가 직접 회귀 재현용으로
제공하고 commit을 명시 승인한 fixture만 해당한다.

조건:

- private fixture가 아니다 (사용자가 commit을 명시적으로 승인했다).
- provenance를 `docs/` 아래 회귀 기록 또는 동급 작업 노트에 남긴다 — 누가
  언제 어떤 회귀 재현 목적으로 제공했는지.
- 회귀 목적과 파일 위치를 본 문서 또는 spec 상단 블록 주석으로 문서화한다.
- 외부 공개 자산 `SOURCES.md` 절차와 구분한다 — 외부 라이선스/SHA-256 evidence가 아니라
  사용자 승인 evidence가 보존 대상이다.

위치는 정책 1의 editor e2e file-picker fixture(`apps/editor/tests/e2e/fixtures/`)다.

## 정책 4: 테스트 연결 방식

- **host-test e2e**: catalog id로 select → `Load selected fixture` button → `last-fixture-summary` / `editor-state` / `last-error` / `image-result-meta` 관찰. RM-014/060/061/062 패턴.
- **editor e2e (mock-parent)**: mock-parent `data-testid` button 클릭 → `controller.invoke("updateImage", ...)`. host-iframe 통합 표면을 회귀 보호한다.
- **editor e2e (file-picker)**: `tests/e2e/fixtures/` 파일을 `setInputFiles`로 `#editor-drop-file-picker` 등 input에 로드. mock-parent와 달리 host RPC 경로를 거치지 않고 사용자 입력 경로(file input/drag-drop)를 회귀 보호한다.
- **editor/package unit**: inline literal 또는 helper builder 직접 import.
- 신규 catalog entry는 host-test load smoke로 회귀 보호하고, dimension/metadata 단언이 필요해지는 시점에 별도 RM에서 spec을 추가한다.

## 추가 fixture 체크리스트

새 fixture를 추가하기 전 아래 항목을 확인한다:

- [ ] id가 슬러그 패턴이고 host UI testid와 충돌하지 않는다 (host-test catalog entry에 한함).
- [ ] notes에 도입 RM 번호와 회귀 의도가 1–2줄로 적혀 있다.
- [ ] source kind가 5종 중 하나이고 builder는 sync/async 시그니처가 일관된다 (host-test catalog entry에 한함).
- [ ] 외부 자산이면 SOURCES.md에 항목이 추가되었고 라이선스가 CC0 또는 PD다.
- [ ] host-test README 표가 함께 갱신되었다 (host-test catalog entry 추가 시에만 적용).
- [ ] editor e2e file-picker fixture라면 `RESULT.md` provenance, 회귀 목적, 파일 위치가 문서화되어 있다.
- [ ] `pnpm lint:fix && pnpm format && pnpm check-types`가 통과한다.

## 첫 적용 사례 (RM-080)

### EXIF orientation 1–8

`createExifOrientationJpegDataUrl(orientation)` runtime builder 일반화. host-test catalog에 orientation 1–8 모두 등록(8 entry, 외부 의존 0). orientation 1–4는 non-swap(displayed 120x80), 5–8은 swap(displayed 80x120).

### 외부 공개 fixture

`apps/host-test/public/external/`에 Wikimedia Commons CC0 사진 1(`wmc-signac-still-life-thumb400.jpg`) + CC0 SVG 1(`wmc-monitor-icon.svg`) + `SOURCES.md`(출처/라이선스/SHA-256 보존). catalog에 `external-wmc-photo-jpeg`/`external-wmc-svg` 두 entry를 모두 `bundled` kind로 등록하고 `loadBundledImageAsDataUrl("/external/...")`이 same-origin fetch로 data URL을 만든다.

## 명시적 비범위

아래 항목은 본 RM(RM-080) 범위 밖이며 후속 RM에서 다룬다:

- WebKit/모바일 회귀 보강(RM-081)
- fixture coverage matrix는 [RELEASE_CHECKLIST.md §6](RELEASE_CHECKLIST.md#fixtures)에 정리되어 있다(RM-084에서 위임 해제).
- private fixture e2e 자동 연결 mechanism
- CC-BY/CC-BY-SA fixture의 attribution 운영 정책
- ICC color profile, WebP/AVIF 등 새 포맷 fixture (editor pipeline이 현재 다루지 않음)

## Notes

- `apps/editor/tests/e2e/fixtures/codiny.svg`는 사용자 제공 승인 회귀 fixture다. SVG zoom crop
  좌표계 회귀(zoom 24+에서 raster detail이 0으로 떨어지는 현상)를 재현하기 위해 사용자가
  직접 제공한 작은 SVG(intrinsic 91×114, viewBox 91×114)다. 작업 provenance는
  `docs/svg-crop-regression-history.md`에 보존한다.
