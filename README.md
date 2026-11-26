# Image Editor

Fabric 기반 이미지 에디터 워크스페이스입니다. Vite iframe 앱을 중심으로 `/create`, `/edit`, `/mock-parent` 흐름을 제공하고, 실제 편집 상호작용은 Fabric canvas가 담당합니다.

이 문서는 새로 합류한 개발자가 저장소를 열고 바로 실행, 수정, 검증할 수 있도록 필요한 정보만 모았습니다.

## 기술 스택

- 패키지 매니저: `pnpm@10.34.5`
- 런타임: Node.js `^22.22.2 || ^24.15.0 || >=26.0.0`
- 모노레포: Turborepo
- 앱: Vite 8, React 19, TypeScript 7
- 에디터 캔버스: `fabric@7.4.0`
- 린트: oxlint
- 포맷: oxfmt
- 테스트: Vitest, Playwright

lint 규칙은 [`.oxlintrc.json`](.oxlintrc.json), 포맷 설정은 [`.oxfmtrc.json`](.oxfmtrc.json)에 둔다. `turbo/no-undeclared-env-vars`는 oxlint에 내장 규칙이 없어 `eslint-plugin-turbo`를 `jsPlugins`로 불러온다. ESLint 본체는 설치하지 않는다. [`pnpm-workspace.yaml`](pnpm-workspace.yaml)의 `packageExtensions`가 이 플러그인의 `eslint` peer를 optional로 낮춘다.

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

문법 변환, runtime API 감사, 선택적 polyfill과 실제 브라우저 gate를 포함한 이 프로젝트의 대응은 [BROWSER-SUPPORT.md](docs/browser-support/BROWSER-SUPPORT.md), 후속 `iframe-*` 프로젝트의 기술 선택 기준은 [LEGACY-BROWSER-GUIDE.md](docs/browser-support/LEGACY-BROWSER-GUIDE.md)를 따른다.

## 문서 안내

- [README.md](README.md): 루트 진입점, 실행, 수정, 검증의 출발점
- [ARCHITECTURE.md](ARCHITECTURE.md): iframe 경계, public contract, image pipeline 같은 설계 계약
- [FEATURES.md](FEATURES.md): 현재 제품이 제공하는 기능과 특성 요약
- [INTEGRATION.md](INTEGRATION.md): 외부 host 앱이 editor iframe을 붙이는 절차와 예제
- [FIXTURES.md](FIXTURES.md): fixture 추가 위치, 라이선스, 테스트 연결 정책
- [LEGACY-BROWSER-GUIDE.md](docs/browser-support/LEGACY-BROWSER-GUIDE.md): 후속 iframe의 최소 브라우저 결정과 기술 선택 지침
- [BROWSER-SUPPORT.md](docs/browser-support/BROWSER-SUPPORT.md): iframe-image-editor의 Chrome 75 대응, dependency 감사와 polyfill 결정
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

# oxlint 검사
pnpm lint

# oxfmt 포맷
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

이미지가 로드되면 기본 편집 모드로 들어갑니다. 이 모드에서 이미지는 Fabric active object로 선택되어 있고, 사용자는 Fabric handle로 이동, 균등 scale, 비균등 scale을 조작할 수 있습니다. 회전은 하단 바의 회전 버튼과 각도 입력으로 조작합니다.

`자르기`를 누르면 crop 모드로 전환됩니다. crop 모드에서는 이미지 위에 crop rect가 표시되고, 사용자는 rect를 이동하거나 resize할 수 있습니다. `자르기 완료`는 현재 보이는 crop 영역을 PNG로 flatten한 뒤 새 이미지로 다시 로드합니다. `자르기 취소`는 crop rect를 제거하고 기존 편집 상태로 돌아갑니다.

최종 `Done`은 crop 완료가 아니라 에디터 전체 완료입니다. iframecall 기반 host에는 `imageResult` notification으로 결과를 전달하며, payload는 data URL과 width/height/mimeType metadata를 포함합니다. SVG로 안전하게 표현할 수 있는 현재 상태는 `image/svg+xml` SVG data URL을 전달하고, 그 외 상태는 `image/png` PNG data URL을 전달합니다.

## 중요한 편집 정책

- 최종 결과는 SVG-safe vector 상태에서는 SVG data URL, 그 외 상태에서는 PNG data URL입니다.
- `Done` export는 viewport 전체가 아니라 편집된 이미지 object의 bounds만 내보냅니다.
- 초기 fit-to-canvas scale은 화면 표시용입니다. export 크기와 `setImageMaxLength` 계산에는 영향을 주지 않습니다.
- crop/export는 원본 이미지 좌표로 단순 환산하지 않습니다. 회전, flip, 비균등 scale이 반영된 현재 Fabric 렌더 결과를 rasterize합니다.
- 회전된 이미지의 crop은 transformed axis-aligned bounding box 기준입니다. 회전 corner의 투명 픽셀이 결과에 포함될 수 있습니다.
- crop 모드 중에는 최종 `Done`을 사용할 수 없습니다. 먼저 `자르기 완료` 또는 `자르기 취소`로 edit 모드로 돌아가야 합니다.
- Fabric 7에서 제거된 옵션인 `lockUniScaling`, `hasRotatingPoint`를 사용하지 않습니다.

## Host 앱에서 사용

Host는 입력 UI와 외부 Apply/Cancel 버튼을 소유하고, `@cp949/iframecall/host` controller를 통해 editor iframe과 통신합니다.

```sh
pnpm add @cp949/iframecall
```

React host에서는 editor origin을 송수신 허용 대상으로 고정하고 callback ref를 iframe에 연결합니다. `ImageEditorCommands`와 `ImageEditorNotifications` 타입은 [통합 가이드](INTEGRATION.md#31-image-editor-protocol-type-정의-host-시점)의 wire shape대로 host에 정의합니다.

```tsx
import { useIframeCallController } from "@cp949/iframecall/host";

const iframeUrl = "https://editor.example.com/create?ui=embedded";
const editorOrigin = new URL(iframeUrl).origin;
const iframeSrc = `${iframeUrl}&parentOrigin=${encodeURIComponent(window.location.origin)}`;

const { iframeRef, controller, status } =
  useIframeCallController<ImageEditorCommands, ImageEditorNotifications>({
    targetOrigin: editorOrigin,
    allowedOrigins: [editorOrigin],
  });

<iframe
  ref={iframeRef}
  src={iframeSrc}
  sandbox="allow-scripts allow-same-origin"
  title="Image Editor"
/>;
```

Host command는 기존 `updateImage`, `setCropAspectRatios`, `setImageMaxLength`, `requestImageResult`, `cancel`과 `getStateSnapshot`을 포함해 6개다. transport ready 직후에는 `getStateSnapshot`을 호출해 7-field `EditorStateChangedPayload`의 권위 초기 상태를 읽고, 그 뒤 상태 변화는 `stateChanged` notification으로 반영한다. `getStateSnapshot`은 인자를 받지 않으며 이미지 binary나 data URL을 반환하지 않는다.

`stateChanged`는 replay를 제공하지 않고 revision/ack도 없다. `getStateSnapshot`을 지원하지 않는 오래된 editor는 protocol failure로 처리하며, 다른 조회 경로로 fallback하지 않는다.

```ts
await controller.ready;
const initialState = await controller.invoke("getStateSnapshot", []);

if (initialState.canApply && !initialState.isLoading) {
  const result = await controller.invoke("requestImageResult", []);
  console.log(result.width, result.height, result.mimeType);
}

const imageSource = "https://example.com/photo.png";
await controller.invoke("updateImage", [imageSource]);
```

`result`에는 SVG 또는 PNG data URL과 `width`, `height`, `mimeType`이 들어 있습니다. wildcard origin은 사용하지 않습니다. 전체 protocol type, notification, error 처리, React가 아닌 host의 factory 사용법은 [INTEGRATION.md](INTEGRATION.md)를 따릅니다.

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

## 상용 공개 준비

상용 공개 직전 검증 체크리스트는 [RELEASE_CHECKLIST.md](RELEASE_CHECKLIST.md)에서 추적합니다. 카테고리(lint / typecheck / build / unit / e2e / fixture / 문서 / origin·sandbox)별 행과 아직 도입하지 않은 Deferred 절을 한 표에서 확인합니다.

아키텍처 경계와 설계 결정은 [ARCHITECTURE.md](ARCHITECTURE.md)에 있습니다.

현재 제공 기능과 제품 특성 요약은 [FEATURES.md](FEATURES.md)에 있습니다.
