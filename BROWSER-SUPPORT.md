# 브라우저 지원 계약

이 문서는 `apps/editor`(iframe으로 host에 삽입되는 Image Editor)의 브라우저 호환성 기준이다. `apps/host-test`(개발용 mock host 앱)와 CI 자동화는 이 계약의 대상이 아니다 — 실제 배포되는 건 `apps/editor`뿐이다.

> **상태: 목표 계약.** 이 문서는 소스와 의존성 dist에 대한 감사 결과이며, 실제 Chrome 75 바이너리에서의 동작을 증명하지 않는다. 증명 범위와 runtime gate는 9절 참고.

## 1. 지원 대상

| 대상           | 최소 지원 버전 | 근거                                                                 |
| -------------- | -------------- | --------------------------------------------------------------------- |
| Chrome Desktop | **75**         | `apps/editor/vite.config.ts`의 `build.target: "chrome75"`가 확정 목표 |

Firefox, Safari, 모바일 브라우저는 이 계약에 포함하지 않는다. `CONTEXT.md`의 `browserCompat` 모듈 항목이 밝히듯 Firefox(약 67)는 **향후 추가될 수 있는 후보**일 뿐 현재 목표가 아니다 — `src/browserCompat/`의 decode()/ResizeObserver 폴백은 그 후보를 대비한 방어 코드이며, Chrome 75에서는 실제로 발동하지 않는다(둘 다 Chrome 75가 이미 네이티브 지원).

**Firefox가 실제 목표에 추가되면 이 문서의 4절 표를 다시 계산해야 한다.** Chrome 75 단독 기준으로 "가능"인 것 중 일부(`queueMicrotask`, `BigInt`)는 Firefox 67 기준으로는 다시 "금지"로 바뀐다 — Firefox 67은 `queueMicrotask`(Firefox 69부터)와 `BigInt`(Firefox 68부터)를 아직 지원하지 않는다.

## 2. 여기서 "지원"한다는 의미

Chrome 75에서 production build(`apps/editor/dist`)가 다음을 만족해야 지원으로 판정한다.

1. `/create`, `/edit`, `/mock-parent` route가 구문 오류 없이 boot한다.
2. 이미지 decode, crop, transform, PNG/SVG export가 동작한다.
3. JPEG EXIF orientation 정규화(`@repo/exif-orientation`)가 동작한다.
4. iframe protocol(`@cp949/iframecall` 기반) handshake와 command/notification이 동작한다.

지원은 다음을 뜻하지 않는다.

- 소스나 dist 문자열 검색만으로 얻은 추정 — 실제 브라우저 실행 없이 "가능" 판정은 하지 않는다.
- 최신 Chromium/WebKit/모바일 에뮬레이션(현재 Playwright matrix) 결과의 대체 — `RELEASE_CHECKLIST.md`의 "actual Chrome 75 runtime" 항목이 별도로 `deferred` 상태다.
- Firefox, Safari, 모바일 지원.

## 3. 소스 문법과 배포 산출물 문법

`apps/editor/vite.config.ts`의 `build.target: "chrome75"`가 esbuild를 통해 production build의 문법을 자동으로 Chrome 75가 해석 가능한 형태로 하향 변환한다(optional chaining, nullish coalescing, class field 등). CSS minify target도 같은 값을 따른다. **이 문서는 문법을 다루지 않는다** — 문법은 이미 빌드 도구가 관리하는 관심사다.

`build.target`이 다루지 못하는 건 **런타임 API**다. 문법은 변환돼도 `ResizeObserver`, `Promise.allSettled` 같은 전역/내장 객체는 자동으로 생기지 않는다. 이 문서의 4~8절은 이 부분을 다룬다.

## 4. 런타임 API 기준

### 바로 사용 가능

Chrome 75가 네이티브로 지원해 가드 없이 써도 되는 API. `apps/editor/src` 실사용 기준.

| API                                              | Chrome 지원 시작 | 사용처                                                                  |
| ------------------------------------------------- | ----------------- | ------------------------------------------------------------------------ |
| `DOMParser`                                       | 오래됨             | `fabricSvgCrop.ts`, `svgPreprocess.ts` (SVG sanitize)                    |
| `FileReader`                                      | 오래됨             | `clipboardPaste.ts` 등 파일 입력 경로                                    |
| `Blob`, `File`, `URL.createObjectURL/revokeObjectURL` | 오래됨        | 이미지 pipeline 전반                                                     |
| `HTMLCanvasElement.getContext("2d")`              | 오래됨             | `fabricSvgCrop.ts`, `MockParentApp.tsx`                                  |
| `ClipboardEvent.clipboardData`                    | 오래됨             | `useEditorShellInputInteractions.ts` (붙여넣기)                          |
| `HTMLImageElement.decode()`                       | 63                 | `browserCompat/imageDecode.ts`의 native adapter                          |
| `ResizeObserver`                                  | 64                 | `browserCompat/canvasResize.ts`의 native adapter                         |
| `createImageBitmap()`                             | 50                 | `@repo/exif-orientation` (EXIF 정규화)                                   |
| `createImageBitmap` `imageOrientation: "none"` 옵션 | 52               | 같은 곳 — "none"은 "from-image"(Chrome 112)로 개명되기 전 원래 값 이름이라 더 낮은 버전부터 지원된다 |
| `ImageBitmap.close()`                             | 50                 | 같은 곳                                                                   |
| `Promise`, `Map`, `Set`, `globalThis`, `Object.fromEntries` | 오래됨 ~ 73  | 소스 전반                                                                 |
| `queueMicrotask()`                                | 71                 | 현재 미사용. Chrome 75 단독 기준으로는 가능하나, Firefox 후보 추가 시 재검토 |
| `BigInt`                                          | 67                 | 현재 미사용. 위와 동일한 조건부                                          |

### 가드 후 사용 중

Chrome 75 기준으로는 없어도 되지만, 소스가 이미 `typeof` 감지 + 대체 경로를 갖추고 있는 API. 목표에 Firefox가 추가될 걸 대비한 코드다.

| API                          | 감지/대체                                      | 위치                                    |
| ----------------------------- | ------------------------------------------------ | ------------------------------------------ |
| `HTMLImageElement.decode()`   | `supportsImageDecode` → onload/onerror 대체      | `src/browserCompat/imageDecode.ts`         |
| `ResizeObserver`              | `supportsResizeObserver` → window resize 대체    | `src/browserCompat/canvasResize.ts`        |
| `DOMParser`                   | `typeof DOMParser === "undefined"` → fail-closed | `svgPreprocess.ts`, `fabricSvgCrop.ts`     |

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

`Promise.allSettled()`는 Chrome 76부터라 **Chrome 75와 정확히 한 버전 차이**로 금지된다. `apps/editor`는 5절의 선택적 polyfill을 모든 production entry에서 먼저 로드하므로, 그 이후 실행되는 코드에서는 사용할 수 있다.

## 5. Chrome 75 대응 구조

Chrome 75 지원은 하나의 설정이나 polyfill로 끝나지 않는다. 후속 `iframe-*` 프로젝트도 아래 계층을 각각 확인해야 한다.

| 계층 | 책임 | 현재 구현 | 증명 범위 |
| --- | --- | --- | --- |
| 문법/CSS 변환 | Chrome 75가 파싱할 수 있는 production 산출물 생성 | Vite `build.target: "chrome75"` | build 성공까지만 증명 |
| 네이티브 API 감사 | target에서 바로 쓸 수 있는 API와 금지 API 구분 | 4절 표와 7절 감사 | 정적 검색과 문서 근거 |
| adapter/fallback | 미지원 API를 감지해 대체 경로 선택 | `browserCompat/imageDecode.ts`, `canvasResize.ts` | unit test로 분기와 동작 검증 |
| 선택적 polyfill | 의존성이 요구하는 표준 API만 전역에 보강 | `browserCompat/polyfills.ts` | unit test와 production build |
| 실제 runtime gate | 브라우저 엔진에서 핵심 사용자 흐름 검증 | 미보유 | 실제 Chrome 75 smoke 필요 |

`browserCompat/polyfills.ts`는 `core-js/modules/es.promise.all-settled`만 import한다. `/create`, `/edit`, `/mock-parent` 세 entry가 다른 애플리케이션 모듈보다 먼저 이 파일을 import하므로 Fabric 실행 전에 전역 `Promise.allSettled`가 준비된다. `core-js-pure`는 전역 `Promise`를 보강하지 않아 Fabric의 직접 호출을 해결할 수 없으므로 사용하지 않는다.

전체 `core-js`나 `core-js/es/promise/all-settled`를 가져오지 않는 이유는 Chrome 75가 이미 `Promise` 자체를 지원하기 때문이다. 필요한 module만 가져오면 기존 Promise 구현을 유지하면서 빠진 정적 메서드만 보강한다.

2026-08-26 production build 비교 결과, 이 선택적 polyfill의 번들 증가는 raw 약 **15.5 KB**, gzip 약 **5.5 KB**다. 세 entry에 각각 import하지만 Vite가 공유 chunk로 묶으므로 세 벌이 중복되지는 않는다. 이 수치는 `core-js@3.50.0`과 현재 dependency graph 기준이며 의존성 변경 시 다시 측정한다.

## 6. 의존성 경계

| 의존성                  | 책임                                                         | 이 프로젝트가 직접 검증하는 범위                     |
| ------------------------ | -------------------------------------------------------------- | ------------------------------------------------------- |
| `fabric` (7.4.0)         | canvas 렌더링, 이미지/SVG 파싱, object 직렬화                   | `apps/editor`가 실제로 호출하는 진입점과 금지 API(7절)    |
| `core-js` (3.50.0)       | Fabric이 요구하는 `Promise.allSettled` 선택적 보강              | 단일 module import와 실제 polyfill 동작                   |
| `@cp949/web-image-util`  | 이미지 fetch/변환 파이프라인                                    | 7절                                                       |
| `@cp949/iframecall`      | iframe RPC/notification. 자체 `BROWSER-SUPPORT.md`로 chrome75/firefox67 계약을 별도 관리 | 설치된 dist가 그 계약과 일치하는지만(7절) |
| `@repo/exif-orientation` | JPEG EXIF orientation 정규화 (workspace package)                | 7절                                                       |
| `react`, `react-dom`, `lucide-react` | UI 렌더링                                          | 7절                                                       |

`fabric`, `@cp949/web-image-util`, `@repo/exif-orientation`은 Vite build에 그대로 번들되므로 `build.target: "chrome75"`가 이들의 **문법**은 하향 변환하지만, 이들이 호출하는 **Web API**까지 낮춰주지 않는다. 각 의존성이 자기 dist에서 실제로 어떤 API를 부르는지는 이 프로젝트가 직접 감사해야 한다 — 의존성 쪽 문서(있다면)를 그대로 믿지 않는다.

## 7. 현재 소스 감사

2026-08-26 기준, 4절의 "직접 사용 금지" 목록(`crypto.randomUUID`, `structuredClone`, `Promise.allSettled`, `Promise.any`, `AbortSignal.timeout`, `WeakRef`, `FinalizationRegistry`)을 grep으로 대조했다.

| 대상                                  | 결과                                                                                                   |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `apps/editor/src`                      | 금지 API 0건.                                                                                                     |
| `apps/host-test/src`                   | `readLocalImageFile.ts`에 `crypto.randomUUID()` 있음. `typeof crypto.randomUUID === "function"` 가드 + fallback 있음. host-test는 이 계약 대상이 아니므로(1절) 참고용. |
| `@cp949/web-image-util@4.0.0` dist     | `AbortSignal.timeout()` 사용(`fetch-guards.internal.ts`). `typeof AbortSignal.timeout === "function"` 가드 + `setTimeout`/`AbortController` fallback으로 안전. |
| `@cp949/iframecall@0.2.1` dist         | 금지 API 0건 — 이 패키지의 `BROWSER-SUPPORT.md`가 주장하는 chrome75/firefox67 target과 일치.                     |
| `fabric@7.4.0` dist                    | `Promise.allSettled()` 사용, 가드 없음. 모든 editor entry가 먼저 선택적 polyfill을 로드하므로 안전. 8절 참고.          |
| `core-js@3.50.0` 선택 module          | native `Promise.allSettled()`이 없거나 적합성 검사에 실패할 때 표준 메서드를 전역에 보강. `polyfills.test.ts`에서 실제 결과 검증. |
| `react@19.2.8`, `react-dom@19.2.8`, `lucide-react@1.34.0` dist | 금지 API 0건.                                                                                     |
| `@repo/exif-orientation` src           | `createImageBitmap(blob, { imageOrientation: "none" })` 사용. `"none"`은 Chrome 52부터 지원되는 원래 값 이름이라(4절) Chrome 75에서 안전. |

한계: grep은 문자열 검색이라 동적 접근(`globalThis["Promise"]["allSettled"]` 같은 우회)이나 minify로 이름이 바뀐 경우를 놓칠 수 있다. 실제 브라우저 실행 없이는 API가 실제로 올바르게 동작하는지도 증명하지 못한다.

## 8. Fabric 호환성 결정

**`fabric@7.4.0`의 `enlivenObjects`가 `Promise.allSettled()`를 가드 없이 쓴다 — Chrome 75엔 없다(Chrome 76부터).**

이 경로는 `Canvas.loadFromJSON()`, `Group.fromObject()`, `FabricImage.fromObject()`(JSON 역직렬화 경로)를 호출할 때만 실행된다. `apps/editor`는 현재 이 세 API를 어디서도 호출하지 않는다 — 이미지 로드는 `FabricImage.fromURL()`(안전, `Promise.all`만 사용), SVG 파싱은 `fabric.loadSVGFromString()` → `ElementsParser`(안전, `Promise.all`만 사용) 경로만 쓴다.

현재 호출 경로가 우연히 안전하다는 사실에 의존하지 않고 5절의 `core-js` module로 `Promise.allSettled`를 보강한다. 따라서 향후 JSON 역직렬화 경로가 추가돼도 같은 런타임 격차가 다시 나타나지 않는다.

Fabric dist를 직접 patch하지 않은 이유는 다음과 같다.

- 문제는 Fabric 고유 동작이 아니라 target에 없는 표준 런타임 API다. target 환경을 보강하는 쪽이 책임 위치와 맞는다.
- patch를 유지하면 Fabric 업그레이드마다 patch 적용 여부와 upstream 충돌을 별도로 검증해야 한다.
- Fabric 한 경로만 고치면 다른 의존성이 같은 표준 API를 사용할 때 해결을 반복해야 한다. entry polyfill은 앱 전체에서 한 번 적용된다.
- 직접 polyfill을 구현하기보다 표준 동작과 엔진별 feature detection을 관리하는 `core-js`의 최소 module을 사용한다.

대가는 전역 `Promise`에 대한 의도적인 변경과 gzip 약 5.5 KB다. 이 변경은 `browserCompat/polyfills.ts` 한 곳에 집중하며, entry import와 `polyfills.test.ts`가 적용 계약을 고정한다.

다음 변경에서는 Fabric 경로와 별개로 dependency audit를 다시 수행한다.

- canvas 상태를 JSON으로 저장했다가 복원하는 기능("undo", "세션 복구" 등)
- `fabric.Group`이나 `fabric.FabricImage`를 `fromObject()`로 복제/재구성하는 코드
- fabric의 다른 버전으로 업그레이드 — `enlivenObjects` 구현이 바뀌었는지 다시 grep 필요

## 9. 검증 절차와 증명 범위

### 9.1 소스와 polyfill 계약 검사

4절 "직접 사용 금지" 목록을 `apps/editor/src`와 번들되는 의존성 dist에 대조한다(7절 방식). 새 의존성을 추가하거나 fabric/web-image-util을 업그레이드하면 다시 수행한다.

`apps/editor/tests/unit/browserCompat/polyfills.test.ts`는 `Promise.allSettled`이 없는 환경을 만든 뒤 `browserCompat/polyfills.ts`가 실제 표준 결과를 만드는지 검증한다. 이 테스트는 실제 Chrome 75 실행을 대신하지 않지만, polyfill 구현 누락이나 잘못된 `core-js` module 선택을 탐지한다.

한계: 문자열 검색이므로 동적 접근과 난독화된 이름을 못 잡는다. API가 실제로 올바르게 동작하는지도 증명하지 못한다.

### 9.2 production target build

`apps/editor`의 `pnpm build`가 `target: "chrome75"`로 성공하는지 확인한다(이미 CI/로컬에서 항상 수행됨). 이건 문법 변환 성공만 증명하며, 런타임 API 존재나 실제 브라우저 동작을 증명하지 않는다.

### 9.3 실제 브라우저 smoke — 미보유

`RELEASE_CHECKLIST.md`의 "actual Chrome 75 runtime" 항목이 이 gate다. 현재 상태는 `deferred`다 — 실제 Chrome 75 바이너리로 create/edit/mock-parent와 host iframe smoke를 수행하는 절차가 아직 없다. 최신 Playwright Chromium/WebKit/모바일 자동화 결과는 이 gate의 대체 증거가 아니다.

## 10. 후속 iframe 프로젝트 적용 체크리스트

이 저장소의 구현을 다른 `iframe-*` 프로젝트가 참조할 때 dependency 목록만 복사하지 않는다. 다음 순서로 해당 앱의 계약을 다시 계산한다.

1. 최소 브라우저와 실제 배포 entry를 먼저 고정한다.
2. production build target을 설정하고, 문법 변환과 런타임 API 보강을 분리해 판단한다.
3. 앱 소스뿐 아니라 production bundle에 포함되는 dependency dist도 금지 API와 대조한다.
4. target에 없는 API마다 native 사용, adapter/fallback, 선택적 polyfill, 기능 제거 중 하나를 명시적으로 선택한다.
5. polyfill은 모든 production entry보다 먼저 실행되는 단일 `browserCompat` 진입점에 모으고 필요한 module만 import한다.
6. unit test는 feature가 없는 환경에서 fallback/polyfill의 실제 결과를 검증한다.
7. 최신 브라우저 CI와 별도로 최소 버전 실제 바이너리 smoke를 release gate로 둔다.
8. dependency 업그레이드 시 API 감사와 번들 크기 측정을 다시 수행한다.

## 11. 유지보수 규칙

- 새 Web API를 도입하는 변경은 caniuse/MDN BCD로 Chrome 버전을 확인하고, 4절 표에 판정과 근거를 함께 추가한다.
- 목표 baseline을 올리거나(Firefox 추가 등) 내리는 건 이 문서와 `CONTEXT.md`의 `browserCompat` 항목, `RELEASE_CHECKLIST.md`를 함께 갱신하는 breaking 변경으로 취급한다.
- `fabric`, `core-js`, `@cp949/web-image-util`, `@repo/exif-orientation`을 업그레이드하면 7절 감사와 선택적 polyfill 번들 크기 측정을 다시 수행한다.
- "빌드 성공", "typecheck 성공", "최신 브라우저 성공"을 Chrome 75 지원 완료로 표현하지 않는다.
- 이 문서의 판정과 실제 코드 상태가 어긋나면 코드 상태를 숨기지 말고 알려진 격차와 영향을 별도 절로 기록한다.
