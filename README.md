# Image Editor

Fabric 기반 포토 에디터 워크스페이스입니다. Vite iframe 앱을 중심으로 `/create`, `/edit`, `/mock-parent` 흐름을 제공하고, 실제 편집 상호작용은 Fabric canvas가 담당합니다.

이 문서는 새로 합류한 개발자가 저장소를 열고 바로 실행, 수정, 검증할 수 있도록 필요한 정보만 모았습니다.

## 기술 스택

- 패키지 매니저: `pnpm@10.34.5`
- 런타임: Node.js `^20.19.0 || >=22.12.0`
- 모노레포: Turborepo
- 앱: Vite 8, React 19, TypeScript 6
- 에디터 캔버스: `fabric@7.4.0`
- 린트: ESLint 9
- 포맷: Prettier
- 테스트: Vitest, Playwright

## 워크스페이스

- `apps/editor`: 실제 Image Editor iframe 앱
- `apps/host-test`: host 통합 검증용 Vite single-page 앱
- `packages/exif-orientation`: JPEG EXIF orientation 정규화 helper
- `packages/typescript-config`: 공유 TypeScript 설정

host/iframe 간 RPC와 notification은 외부 npm 패키지 [`@cp949/iframecall`](https://www.npmjs.com/package/@cp949/iframecall)을 사용합니다.

목표 baseline: Chrome 75
production syntax/CSS target: Chrome 75
현재 자동 검증: 최신 Chromium/WebKit 및 모바일 에뮬레이션
실제 Chrome 75 지원: 미검증

문법 변환, runtime API 감사, 선택적 polyfill, 실제 브라우저 gate를 포함한 대응 구조와 후속 `iframe-*` 프로젝트 적용 기준은 [BROWSER-SUPPORT.md](BROWSER-SUPPORT.md)를 따른다.

## 문서 안내

- [README.md](README.md): 루트 진입점, 실행, 수정, 검증의 출발점
- [ARCHITECTURE.md](ARCHITECTURE.md): iframe 경계, public contract, image pipeline 같은 설계 계약
- [FEATURES.md](FEATURES.md): 현재 제품이 제공하는 기능과 특성 요약
- [INTEGRATION.md](INTEGRATION.md): 외부 host 앱이 editor iframe을 붙이는 절차와 예제
- [FIXTURES.md](FIXTURES.md): fixture 추가 위치, 라이선스, 테스트 연결 정책
- [BROWSER-SUPPORT.md](BROWSER-SUPPORT.md): Chrome 75 대응 구조, dependency 감사, polyfill 결정과 재사용 체크리스트
- [RELEASE_CHECKLIST.md](RELEASE_CHECKLIST.md): 상용 공개 직전 검증 항목과 deferred 추적

## 빠른 시작

```sh
pnpm install
pnpm --filter @iframe-image-editor/editor dev
```

pnpm 10은 dependency install lifecycle script를 기본 차단한다. 이 저장소는 패키지 파일은 설치하고 dependency의 `preinstall`/`install`/`postinstall`만 [`pnpm-workspace.yaml`](pnpm-workspace.yaml)의 `allowBuilds` exact false 항목으로 명시적으로 거부한다. 브라우저 런타임에 필요하지 않은 canvas의 native install과 core-js의 안내용 postinstall이 그 대상이다.

개발 서버는 기본적으로 `http://localhost:3310`에서 실행됩니다.

주요 화면:

- `http://localhost:3310/create`: 독립 실행형 이미지 선택 플로우
- `http://localhost:3310/edit`: parent iframe command를 받는 에디터 플로우
- `http://localhost:3310/mock-parent`: iframe protocol을 수동으로 확인하는 parent 테스트 화면

전체 워크스페이스 dev 서버를 실행할 때는 다음 명령을 사용합니다.

```sh
pnpm dev
```

## 자주 쓰는 명령

```sh
# 전체 빌드
pnpm build

# ESLint 검사
pnpm lint

# Prettier 포맷
pnpm format

# TypeScript 검사
pnpm check-types

# unit test
pnpm test

# Playwright e2e
pnpm test:e2e
```

루트 E2E는 둘 다 editor 포트 3310을 사용하므로 editor matrix 다음 host-test matrix를 직렬로 실행합니다.

앱만 좁혀서 실행할 수도 있습니다.

```sh
pnpm --filter @iframe-image-editor/editor build
pnpm --filter @iframe-image-editor/editor check-types
pnpm --filter @iframe-image-editor/editor test
pnpm --filter @iframe-image-editor/editor test:e2e
```

## iframe 정적 배포 산출물

iframe 정적 HTML 배포 산출물은 루트 스크립트로 만든다.

```sh
./iframe-build-html.sh
```

`iframe-build-html.sh`는 `iframe.env`를 읽어 `IFRAME_PATH`를 설정하고, 외부에서 넘긴 환경변수가 있으면 그 값을 우선한다.

```sh
IFRAME_PATH=/xxx-server/d_/iframe/iframe-image-editor ./iframe-build-html.sh
```

빌드가 끝나면 루트에 `iframe-image-editor.tar.gz`가 생성된다. 압축 안의 최상위 폴더는 항상 `iframe-image-editor/`이며, 그 아래에 `/create`, `/edit`, `/mock-parent` 정적 페이지가 들어간다. `iframe-image-editor.tar.gz`는 배포 산출물이므로 Git에서 무시한다.

## 에디터 사용 흐름

`/create`는 파일 선택 또는 드래그 앤 드롭으로 이미지를 로드합니다. `/edit`는 parent가 `updateImage` command를 보내면 이미지를 로드합니다.

이미지가 로드되면 기본 편집 모드로 들어갑니다. 이 모드에서 이미지는 Fabric active object로 선택되어 있고, 사용자는 Fabric handle로 이동, 회전, 균등 scale, 비균등 scale을 조작할 수 있습니다.

`Crop`을 누르면 crop 모드로 전환됩니다. crop 모드에서는 이미지 위에 crop rect가 표시되고, 사용자는 rect를 이동하거나 resize할 수 있습니다. `Apply crop`은 현재 보이는 crop 영역을 PNG로 flatten한 뒤 새 이미지로 다시 로드합니다. `Cancel crop`은 crop rect를 제거하고 기존 편집 상태로 돌아갑니다.

최종 `Done`은 crop 완료가 아니라 에디터 전체 완료입니다. iframecall 기반 host에는 `imageResult` notification으로 결과를 전달하며, payload는 data URL과 width/height/mimeType metadata를 포함합니다. SVG로 안전하게 표현할 수 있는 현재 상태는 `image/svg+xml` SVG data URL을 전달하고, 그 외 상태는 `image/png` PNG data URL을 전달합니다.

## 중요한 편집 정책

- 최종 결과는 SVG-safe vector 상태에서는 SVG data URL, 그 외 상태에서는 PNG data URL입니다.
- `Done` export는 viewport 전체가 아니라 편집된 이미지 object의 bounds만 내보냅니다.
- 초기 fit-to-canvas scale은 화면 표시용입니다. export 크기와 `setImageMaxLength` 계산에는 영향을 주지 않습니다.
- crop/export는 원본 이미지 좌표로 단순 환산하지 않습니다. 회전, flip, 비균등 scale이 반영된 현재 Fabric 렌더 결과를 rasterize합니다.
- 회전된 이미지의 crop은 transformed axis-aligned bounding box 기준입니다. 회전 corner의 투명 픽셀이 결과에 포함될 수 있습니다.
- crop 모드 중에는 최종 `Done`을 사용할 수 없습니다. 먼저 `Apply crop` 또는 `Cancel crop`으로 edit 모드로 돌아가야 합니다.
- Fabric 7에서 제거된 옵션인 `lockUniScaling`, `hasRotatingPoint`를 사용하지 않습니다.

## iframe protocol

Host와 editor iframe의 현재 public 통신은 `@cp949/iframecall`을 사용합니다. 자세한 command/notify 계약과 lifecycle 규칙은 [ARCHITECTURE.md](ARCHITECTURE.md)를, host 삽입 절차는 [INTEGRATION.md](INTEGRATION.md)를 따릅니다. Host 쪽 코드는 `@cp949/iframecall/host`의 `useIframeCallController` hook을 사용하고, iframe 쪽 코드는 `@cp949/iframecall/iframe`의 `useIframeCallRunner` hook과 `Commands` class를 사용합니다. React 환경이 아닐 때는 같은 entrypoint에서 `createIframeCallController`/`createIframeCallRunner` factory를 직접 호출할 수 있습니다. 루트 `@cp949/iframecall` import와 `/shared` subpath는 public 경로가 아닙니다.

Host가 `controller.invoke()`로 호출하는 command:

- `updateImage`: 편집할 이미지 source 문자열을 로드합니다. 입력 문자열은 data URL, SVG XML, HTTP(S) 절대 URL을 받을 수 있습니다. relative URL/path는 public contract가 아니며, cross-origin URL은 서버 CORS 정책의 영향을 받습니다.
- `setCropAspectRatios`: crop ratio 목록을 교체합니다.
- `setImageMaxLength`: 최종 export의 longest side 제한을 설정합니다.
- `requestImageResult`: 현재 편집 결과를 response value로 요청합니다.
- `cancel`: host 주도 취소를 요청합니다.

Editor iframe이 `sendNotificationToHost()`로 보내는 notification:

- `ready`: 앱 초기화·command runner 등록 완료
- `stateChanged`: editor 상태 snapshot
- `imageResult`: SVG 또는 PNG data URL 결과와 metadata
- `error`: serialized protocol error
- `cancel`: 사용자가 cancel을 선택함
- `terminated`: editor가 더 이상 command를 처리할 수 없는 상태

관련 코드는 `apps/editor/src/protocol`에 있습니다. iframecall runner 연결은 `useIframeCallRunner.ts`, Image Editor adapter는 `useImageEditorProtocol.ts`, 타입 계약과 payload mapper는 `types.ts`, `messages.ts`를 보면 됩니다.

외부 host 앱에 editor iframe을 붙이는 통합 가이드는 [INTEGRATION.md](INTEGRATION.md)를 따릅니다.

## 코드 구조

- `apps/editor/src/entries/create.tsx`: `/create` Vite MPA entry
- `apps/editor/src/entries/edit.tsx`: `/edit` Vite MPA entry
- `apps/editor/src/entries/mock-parent.tsx`: `/mock-parent` Vite MPA entry
- `apps/editor/src/editor/EditorRouteShell.tsx`: `window.location.search`에서 `?ui=embedded`를 읽는 route adapter
- `apps/editor/src/mock-parent/MockParentApp.tsx`: protocol 확인용 parent 화면
- `apps/editor/src/editor/EditorShell.tsx`: editor orchestration, 파일 로드, iframe command 처리
- `apps/editor/src/editor/Toolbar.tsx`: edit/crop toolbar
- `apps/editor/src/fabric/FabricEditorCanvas.tsx`: Fabric canvas, active object 조작, crop 적용, export
- `apps/editor/src/fabric/fabricCrop.ts`: crop rect 계산 helper
- `apps/editor/src/fabric/fabricSvgCrop.ts`: SVG vector crop helper
- `apps/editor/src/fabric/fabricSvgCropApply.ts`: SVG crop apply export/reload flow
- `apps/editor/src/fabric/fabricExport.ts`: PNG/SVG export public facade
- `apps/editor/src/fabric/fabricExportRegion.ts`: export region 정규화와 multiplier helper
- `apps/editor/src/fabric/fabricExportViewport.ts`: export 중 viewport transform 복원 helper
- `apps/editor/src/fabric/fabricSvgRasterExport.ts`: SVG vectorSource PNG fallback rasterize helper
- `apps/editor/src/fabric/fabricImage.ts`: Fabric image 생성 helper
- `apps/editor/src/state`: editor reducer와 상태 모델
- `apps/editor/tests/unit`: pure helper와 protocol unit test
- `apps/editor/tests/e2e`: create/edit/mock-parent Playwright 회귀 테스트

## 테스트 기준

작은 helper나 protocol 변경은 unit test를 먼저 봅니다.

```sh
pnpm --filter @iframe-image-editor/editor test
```

사용자 흐름, iframe protocol, Fabric interaction, PNG export 정책을 건드렸다면 e2e까지 실행합니다.

```sh
pnpm --filter @iframe-image-editor/editor test:e2e
```

특히 crop/export 관련 변경은 단순 DOM 상태만 보면 부족합니다. 기존 e2e는 deterministic image를 PNG로 decode해 width, height, 픽셀 색상까지 검증합니다. 이 정책을 유지하세요.

### SVG crop 회귀 검증

SVG crop/export 경로를 바꿀 때는 gate suite를 우선 실행합니다.

```sh
pnpm --dir apps/editor run test:svg-crop
```

측정값이나 진단 dump가 필요할 때만 diagnostics suite를 실행합니다. 이 명령은 `docs/svg-zoom-crop-measurement.md`와 `docs/svg-crop-diagnostics/` 아래 산출물을 갱신할 수 있습니다.

```sh
pnpm --dir apps/editor run test:svg-crop:diagnostics
```

특히 embedded `<image>` SVG는 Fabric parser가 로드 직후 root object의 초기 `angle`/`flipX`/`flipY`를 만들 수 있습니다. crop 로직은 이 baseline transform과 사용자 편집 transform을 구분해야 하며, `<image>`가 있다는 이유만으로 PNG fallback으로 우회하면 vector 품질 회귀가 됩니다.

문제 해결 과정과 장기 설계 메모는 [docs/svg-crop-regression-history.md](docs/svg-crop-regression-history.md)에 정리되어 있습니다.

## 개발 시 주의사항

- Fabric 관련 behavior를 바꿀 때는 viewport resize, maxLength, rotate plus crop, non-uniform scale crop을 같이 생각해야 합니다.
- `EditorShell`은 orchestration에 집중합니다. Fabric object 조작과 export 세부 동작은 `FabricEditorCanvas`와 `apps/editor/src/fabric` helper 쪽에 두는 방향을 유지합니다.
- 공개 iframe 계약을 바꿔야 한다면 `@cp949/iframecall` 버전 호환성, `types.ts`, `useImageEditorProtocol.ts`, `messages.ts`, e2e, `mock-parent`를 함께 점검하세요.
- 이전 preview plus overlay crop 경로는 제거되었습니다. 새 기능은 Fabric workflow 위에 얹어야 합니다.

## 상용 공개 준비

상용 공개 직전 검증 체크리스트는 [RELEASE_CHECKLIST.md](RELEASE_CHECKLIST.md)에서 추적합니다. 카테고리(lint / typecheck / build / unit / e2e / fixture / 문서 / origin·sandbox)별 행과 아직 도입하지 않은 Deferred 절을 한 표에서 확인합니다.

아키텍처 경계와 설계 결정은 [ARCHITECTURE.md](ARCHITECTURE.md)에 있습니다.

현재 제공 기능과 제품 특성 요약은 [FEATURES.md](FEATURES.md)에 있습니다.
