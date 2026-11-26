# 브라우저 지원 계약

이 문서는 [`LEGACY-BROWSER-GUIDE.md`](./LEGACY-BROWSER-GUIDE.md)의 기술 선택 지침을 `iframe-image-editor`에 적용해 결정한 내용과 현재 검증 증거를 기록한다.

Babel, esbuild와 CSS 도구의 일반적인 역할은 [`babel.md`](./references/babel.md), [`esbuild.md`](./references/esbuild.md), [`css.md`](./references/css.md)에서 설명한다. 이 프로젝트의 실제 선택과 지원 상태는 이 문서를 기준으로 판단한다.

계약 대상은 host에 삽입되어 실제 배포되는 `apps/editor`다. 개발용 mock host인 `apps/host-test`와 CI 자동화는 대상이 아니다.

> **상태: 목표 계약.** 소스와 설치된 의존성 dist의 정적 감사, unit test와 production build까지 확인했다. 실제 Chrome 75 바이너리 검증은 아직 없으므로 지원 완료를 증명하지 않는다.

## 1. 지원 대상과 성공 조건

| 대상 | 최소 지원 버전 | 프로젝트 결정 |
| --- | ---: | --- |
| Chrome Desktop | **75** | `apps/editor/vite.config.ts`의 `build.target: "chrome75"` |

Firefox, Safari와 모바일 브라우저는 지원 계약에 포함하지 않는다. `src/browserCompat/`의 image decode와 ResizeObserver fallback은 향후 지원 대상 확장 가능성에 대비한 방어 코드지만, 현재 계약을 넓히지는 않는다.

Chrome 75에서 production build(`apps/editor/dist`)가 다음을 만족해야 지원으로 판정한다.

1. `/create`, `/edit`, `/mock-parent` route가 구문 오류 없이 boot한다.
2. 이미지 decode, crop, transform과 PNG/SVG export가 동작한다.
3. JPEG EXIF orientation 정규화(`@repo/exif-orientation`)가 동작한다.
4. `@cp949/iframecall` 기반 handshake, command와 notification이 동작한다.

## 2. 프로젝트의 기술 선택

### JavaScript와 CSS 산출물

- Vite/esbuild의 production target을 `chrome75`로 설정했다.
- Babel은 사용하지 않는다. 현재 소스와 dependency 문법은 Vite build pipeline에서 변환할 수 있어 별도 AST 변환 계층이 필요하지 않다.
- 스타일은 일반 CSS와 CSS Modules로 작성한다. Tailwind CSS, Sass와 별도 Autoprefixer 설정은 사용하지 않는다.
- 세 production entry 모두 같은 Vite target과 bundle pipeline을 사용한다.

이 결정으로 확인되는 범위는 Chrome 75가 읽을 수 있는 문법으로 production build가 성공한다는 것까지다. 런타임 API 존재 여부와 실제 browser 동작은 별도 항목으로 검증한다.

### 바로 사용 가능

Chrome 75가 네이티브로 지원하며 `apps/editor` 또는 bundle되는 workspace package가 실제 사용하는 API다.

| API | Chrome 지원 시작 | 사용처 |
| --- | ---: | --- |
| `DOMParser` | 오래됨 | `fabricSvgCrop.ts`, `svgPreprocess.ts` |
| `FileReader` | 오래됨 | `clipboardPaste.ts` 등 파일 입력 경로 |
| `Blob`, `File`, `URL.createObjectURL/revokeObjectURL` | 오래됨 | 이미지 pipeline 전반 |
| `HTMLCanvasElement.getContext("2d")` | 오래됨 | canvas와 SVG 처리 경로 |
| `ClipboardEvent.clipboardData` | 오래됨 | 붙여넣기 입력 경로 |
| `HTMLImageElement.decode()` | 63 | `browserCompat/imageDecode.ts`의 native 경로 |
| `ResizeObserver` | 64 | `browserCompat/canvasResize.ts`의 native 경로 |
| `createImageBitmap()` | 50 | `@repo/exif-orientation` |
| `createImageBitmap`의 `imageOrientation: "none"` | 52 | `@repo/exif-orientation` |
| `ImageBitmap.close()` | 50 | `@repo/exif-orientation` |
| `Promise`, `Map`, `Set`, `globalThis`, `Object.fromEntries` | 오래됨 ~ 73 | 소스 전반 |

### 가드 후 사용 중

| API | 감지와 대체 동작 | 위치 |
| --- | --- | --- |
| `HTMLImageElement.decode()` | `supportsImageDecode` → `onload`/`onerror` fallback | `src/browserCompat/imageDecode.ts` |
| `ResizeObserver` | `supportsResizeObserver` → window resize fallback | `src/browserCompat/canvasResize.ts` |
| `DOMParser` | `typeof DOMParser === "undefined"` → fail-closed | `svgPreprocess.ts`, `fabricSvgCrop.ts` |

### 직접 사용 금지

Chrome 75가 아직 지원하지 않는 API. 가드나 검증된 polyfill 없이 실행 경로에서 쓰지 않는다.

| 금지 API                 | Chrome 지원 시작 | 대안                                             |
| ------------------------- | ----------------- | -------------------------------------------------- |
| `crypto.randomUUID()`     | 92                 | `crypto.getRandomValues` 기반 ID 또는 명시적 fallback |
| `structuredClone()`       | 98                 | 명시적 직렬화 또는 `postMessage`의 structured clone |
| `Promise.allSettled()`    | **76**             | `core-js`의 해당 모듈을 entry에서 먼저 로드         |
| `Promise.any()`           | 85                 | `Promise.all`/`Promise.race` 조합                   |
| `AbortSignal.timeout()`   | 103 (partial), 124(완전) | `setTimeout` + `AbortController`             |
| `WeakRef`, `FinalizationRegistry` | 84         | 명시적 소유권과 dispose 기반 수명 관리              |

`Promise.allSettled()`는 Chrome 76부터라 **Chrome 75와 정확히 한 버전 차이**로 금지된다. `apps/editor`는 3절의 선택적 polyfill을 모든 production entry에서 먼저 로드하므로, 그 이후 실행되는 코드에서는 사용할 수 있다.

## 3. 선택적 polyfill 결정

`browserCompat/polyfills.ts`는 `core-js/modules/es.promise.all-settled`만 import한다. `/create`, `/edit`, `/mock-parent` entry가 다른 application module보다 먼저 이 파일을 import하므로 Fabric 실행 전에 전역 `Promise.allSettled`이 준비된다.

이 프로젝트가 선택한 방식은 다음과 같다.

- `core-js-pure`는 선택하지 않았다. Fabric이 전역 `Promise.allSettled()`을 직접 호출하므로 pure 함수만으로는 해당 호출을 보강하지 못한다.
- 전체 `core-js`를 가져오지 않는다. Chrome 75가 `Promise` 자체를 지원하므로 누락된 정적 method만 보강한다.
- 직접 polyfill을 구현하지 않는다. 표준 동작과 native 적합성 검사를 `core-js`에 맡긴다.
- 전역 변경은 `browserCompat/polyfills.ts` 한 곳에 집중한다.

`apps/editor/tests/unit/browserCompat/polyfills.test.ts`는 `Promise.allSettled`이 없는 환경을 만든 뒤 polyfill이 fulfilled/rejected 표준 결과를 생성하는지 검증한다.

2026-11-27 production build 비교에서 polyfill의 bundle 증가는 raw 약 **15.5 KB**, gzip 약 **5.4 KB**였다. 세 entry의 import는 Vite shared chunk로 묶여 중복되지 않았다. 이 수치는 `core-js@3.51.0`과 당시 dependency graph 기준이므로 관련 upgrade 뒤 다시 측정한다.

## 4. 의존성 감사 결과

2026-08-27 당시 설치된 version과 `직접 사용 금지` 목록을 다시 대조했다. 2026-11-27에는 version을 올린 `core-js`, `@cp949/web-image-util`, `@cp949/iframecall`, `lucide-react`만 다시 확인했다.

| 대상 | 프로젝트 판정 |
| --- | --- |
| `apps/editor/src` | 금지 API 직접 사용 0건 |
| `fabric@7.4.0` | `Promise.allSettled()`을 가드 없이 사용. 3절의 entry polyfill로 보강 |
| `core-js@3.51.0` | 선택 module이 전역 `Promise.allSettled()`을 조건부 보강 |
| `@cp949/web-image-util@5.1.3` | timeout은 `setTimeout`/`AbortController`로 구현. `AbortSignal.any()`는 feature detection 뒤 사용하고 `AbortController` fallback 제공 |
| `@cp949/iframecall@0.3.2` | 금지 API 직접 사용 0건 |
| `@repo/exif-orientation` | `createImageBitmap(blob, { imageOrientation: "none" })` 사용. Chrome 75에서 지원되는 값 |
| `react@19.3.1`, `react-dom@19.3.1`, `lucide-react@1.81.0` | 금지 API 직접 사용 0건 |
| `apps/host-test/src` | `crypto.randomUUID()`을 가드와 fallback 뒤 사용. 계약 대상이 아니므로 참고만 유지 |

Vite가 bundle에 포함된 dependency 문법을 `chrome75` target으로 변환하더라도 dependency가 호출하는 런타임 API나 Web API를 만들지는 않는다. 위 표는 package의 지원 주장만 인용한 것이 아니라 현재 설치된 dist와 workspace source를 확인한 결과다.

정적 문자열 검색은 동적 property 접근, minified 이름과 실제 실행 동작을 완전히 검증하지 못한다. 금지 API 0건은 실제 Chrome 75 동작의 증명이 아니다.

## 5. Fabric 호환성 결정

`fabric@7.4.0`의 `enlivenObjects`는 `Promise.allSettled()`을 가드 없이 사용한다. 이 API는 Chrome 76부터 지원된다.

현재 `apps/editor`는 `Canvas.loadFromJSON()`, `Group.fromObject()`, `FabricImage.fromObject()`을 호출하지 않는다. 이미지는 `FabricImage.fromURL()`로 로드하고 SVG는 `loadSVGFromString()`으로 파싱한다. 현재 실행 경로만 보면 `enlivenObjects`에 들어가지 않지만, 호출 경로의 우연한 안전성에 의존하지 않고 entry polyfill을 적용했다.

Fabric dist patch 대신 application polyfill을 선택한 이유는 다음과 같다.

- 문제는 Fabric 고유 기능이 아니라 target에 없는 ECMAScript 표준 API다.
- Fabric patch는 upgrade마다 적용 여부와 upstream 충돌을 관리해야 한다.
- 다른 dependency가 같은 API를 사용해도 entry polyfill을 재사용할 수 있다.
- 향후 JSON 역직렬화 경로를 추가해도 같은 런타임 격차가 발생하지 않는다.

대가는 전역 `Promise` 변경과 gzip 약 5.4 KB다.

다음 변경에서는 Fabric 호출 경로와 dist를 다시 감사한다.

- canvas 상태를 JSON으로 저장하거나 복원하는 기능
- `Group.fromObject()` 또는 `FabricImage.fromObject()`을 이용한 복제와 재구성
- Fabric version upgrade

## 6. 검증 증거와 남은 한계

### 보유한 증거

- `apps/editor/vite.config.ts`: `build.target: "chrome75"`
- `apps/editor/src/browserCompat/polyfills.ts`: 선택적 `Promise.allSettled` polyfill
- 모든 production entry: application module보다 먼저 polyfill import
- `polyfills.test.ts`: native API가 없는 환경의 표준 결과 검증
- image decode와 ResizeObserver adapter/fallback unit test
- source와 설치된 dependency dist의 금지 API 정적 감사
- production build 성공

### 실제 Chrome 75 runtime — 미보유

`RELEASE_CHECKLIST.md`의 `actual Chrome 75 runtime` 항목은 `deferred` 상태다. 실제 Chrome 75 바이너리에서 create/edit/mock-parent, crop/export, EXIF 정규화와 host iframe protocol을 실행하는 절차가 아직 없다.

최신 Playwright Chromium/WebKit 결과, lint, typecheck와 production build는 이 gate의 대체 증거가 아니다. 현재 상태는 **정적 감사와 build까지 확인, 실제 Chrome 75 runtime은 미검증**이다.

## 7. 재검토 조건

다음 변경에서는 이 문서의 프로젝트 판정을 다시 계산한다.

- 최소 browser 변경 또는 Firefox/Safari/mobile 추가
- 새 ECMAScript API, Web API나 최신 CSS 기능 도입
- production entry 또는 polyfill import 순서 변경
- `fabric`, `core-js`, `@cp949/web-image-util`, `@cp949/iframecall`, `@repo/exif-orientation` upgrade
- canvas JSON 직렬화/역직렬화 또는 Fabric `fromObject()` 경로 추가
- 스타일링 기술이나 build pipeline 변경

재검토에서는 source와 dependency dist 감사, 선택적 polyfill test, production build, bundle 크기와 실제 최소 browser smoke를 함께 갱신한다. 판단 절차와 기술 대안은 [`LEGACY-BROWSER-GUIDE.md`](./LEGACY-BROWSER-GUIDE.md)를 따른다.
