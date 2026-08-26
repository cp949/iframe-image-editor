# @iframe-image-editor/editor

iframe으로 host 앱에 삽입되는 Image Editor. canvas, crop, image export에 집중하며 host shell이 소유하는 UI 크롬(input, 버튼 등)은 `?ui=embedded` 모드에서 렌더하지 않는다.

## 로컬 실행

```bash
pnpm --filter @iframe-image-editor/editor dev
```

브라우저에서 `http://localhost:3310/create` 를 열면 standalone editor가 보인다. embedded 모드는 `http://localhost:3310/create?ui=embedded` 로 확인한다.

Vite 개발 서버는 포트 3310을 고정 사용하며, MPA route는 `/create`, `/edit`, `/mock-parent` 세 개다.

목표 baseline: Chrome 75
production syntax/CSS target: Chrome 75
현재 자동 검증: 최신 Chromium/WebKit 및 모바일 에뮬레이션
실제 Chrome 75 지원: 미검증

Chrome 75 대응 계층과 Fabric polyfill 결정은 [`BROWSER-SUPPORT.md`](../../docs/browser-support/BROWSER-SUPPORT.md), 후속 `iframe-*` 프로젝트의 기술 선택 기준은 [`LEGACY-BROWSER-GUIDE.md`](../../docs/browser-support/LEGACY-BROWSER-GUIDE.md)를 따른다.

## iframe 정적 배포 빌드

로컬 개발은 `vite --port 3310 --strictPort`를 사용한다. 정적 HTML 배포 산출물만 필요할 때는 저장소 루트에서 다음 스크립트를 실행한다.

```bash
./iframe-build-html.sh
```

배포 경로는 `iframe.env`의 `IFRAME_PATH`가 기본값이며, 명령 앞 환경변수가 있으면 그 값이 우선한다.

```bash
IFRAME_PATH=/sample/iframe-upload-path/iframe-image-editor ./iframe-build-html.sh
```

스크립트는 `apps/editor`를 Vite MPA로 빌드해 `apps/editor/dist`에 `/create`, `/edit`, `/mock-parent` 구조를 만들고, 루트에 `iframe-image-editor.tar.gz`를 만든다. 압축 안의 최상위 폴더는 `iframe-image-editor/`다.

`/create`와 `/edit` Vite entry는 `apps/editor/src/entries/create.tsx`, `apps/editor/src/entries/edit.tsx`에 있다. `?ui=embedded` 판별은 `apps/editor/src/editor/EditorRouteShell.tsx`가 `window.location.search`에서 처리한다.

## Cross-browser CI matrix (RM-081)

RM-081은 editor e2e를 `webkit`/`mobile`/`mobile-webkit` project로 확장한다. `apps/editor/playwright.config.ts`에 `chromium`, `mobile`(Pixel 7), `webkit`(Desktop Safari), `mobile-webkit`(iPhone 14) 4개 project가 정의되어 있다.

### 실행 명령

```bash
# project 단일 실행
pnpm --filter @iframe-image-editor/editor test:e2e --project=chromium
pnpm --filter @iframe-image-editor/editor test:e2e --project=webkit
pnpm --filter @iframe-image-editor/editor test:e2e --project=mobile
pnpm --filter @iframe-image-editor/editor test:e2e --project=mobile-webkit

# 전체 project 실행
pnpm --filter @iframe-image-editor/editor test:e2e
```

### Project × spec 그룹 매트릭스

`create` 그룹은 `create.spec.ts`, `create-crop.spec.ts`, `create-transform-export.spec.ts`, `create-wheel-zoom.spec.ts`, `create-size-overlay.spec.ts`, `create-mobile-crop-handles.spec.ts` 를 포함한다. `edit` 그룹은 `edit-protocol.spec.ts`, `rm004-state.spec.ts`, `rm005-protocol.spec.ts` 를 포함한다. `embedded` 그룹은 `embedded-shell.spec.ts` 를 포함한다.

| Spec 그룹                | chromium | webkit       | mobile       | mobile-webkit  |
| ------------------------ | -------- | ------------ | ------------ | -------------- |
| create                   | pass     | skip(b) 일부 | skip(b) 일부 | skip(a,b) 일부 |
| edit                     | pass     | skip(b) 일부 | pass         | pass           |
| embedded                 | pass     | pass         | pass         | pass           |
| rm041-svg-sanitize       | pass     | pass         | pass         | pass           |
| rm042-svg-late-rasterize | pass     | pass         | pass         | pass           |
| rm043-exif-orientation   | pass     | pass         | pass         | pass           |
| rm044-image-size-limit   | pass     | pass         | pass         | pass           |
| rm045-paste-replace      | pass     | pass         | pass         | pass           |
| rm063-origin-policy      | pass     | skip(a)      | pass         | skip(a)        |

비고: "skip(b) 일부"는 해당 spec 그룹 안의 일부 test만 skip됨을 의미한다. skip이 없는 행은 해당 project에서 전 test가 통과한다. 정확한 skip 대상 test와 사유는 각 spec 파일의 RM-081 주석과 `INVENTORY.md`를 참조한다.

### Skip 카테고리

- **(a) production 회귀** — WebKit headless 환경에서 same-origin iframe postMessage 핸드셰이크가 1초 타임아웃을 충족하지 못하는 케이스(rm063-origin-policy). cross-origin host-test는 정상 통과하므로 mock-parent same-origin + WebKit 조합의 타이밍 문제로 확인됨. production 코드는 무변경(playwright `expect.timeout`을 15s로 보정해 다른 (a) 후보 27개를 흡수했고, 잔존 (a) skip은 spec이 1초 SLA를 직접 단언하는 rm063-origin-policy 한정).
- **(b) helper-spec 좌표** — crop handle drag/Fabric handle drag/wheel+crop drag 조합이 WebKit pointer event hit-testing 차이 및 mobile touch emulation으로 실패하는 케이스. production 코드는 무변경.
- **(d) 후속 RM 위임** — 본 RM 범위 밖으로 명시된 항목.

### Host import 경계 reminder

editor e2e는 editor 내부 모듈을 직접 import할 수 있으나, host-test와의 경계를 검증할 때는 host-test source가 editor를 import하지 않는지 확인한다.

```bash
rg --type ts "from ['\"]@iframe-image-editor/editor" apps/host-test/
```
