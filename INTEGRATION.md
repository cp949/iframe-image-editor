# 외부 host 통합 가이드 (INTEGRATION)

외부 host 개발자가 Image Editor iframe을 자신의 앱에 안전하게 붙이는 절차를 설명한다.

## 1. iframe 삽입

editor iframe URL 양식은 다음과 같다.

```
{editorOrigin}/create?ui=embedded&parentOrigin={hostOrigin}
```

**`?ui=embedded` 의미**
editor가 standalone chrome 없이 canvas와 편집 overlay만 렌더하는 모드다. URL query로 최초 렌더 전에 결정하며, runtime command로 바꿀 수 없다.

**host shell 책임 경계**
입력 UI(file picker, drag-drop 등)와 외부 Apply/Cancel 버튼은 iframe **바깥** host DOM이 소유한다. iframe 통신은 `@cp949/iframecall/host` controller 한 채널만 사용한다. 세부 사례는 [apps/host-test/README.md — Embedded shell 책임 경계 (RM-020)](apps/host-test/README.md)를 참고한다.

기본 삽입 예시 (sandbox는 다음 절에서 다룬다):

> **sandbox attribute는 다음 절에서 추가한다 (필수).** 아래 코드는 sandbox 없이 시작하는 골격이며 그대로 production에 두지 않는다.

```jsx
<iframe
  src="https://editor.example.com/create?ui=embedded&parentOrigin=https://host.example.com"
  title="Image Editor"
  style={{ width: "100%", height: 540 }}
/>
```

sandbox attribute는 다음 절 [Origin 정책](#2-origin-정책)에서 설명한다.

## 2. Origin 정책

**Origin 해석 순서**

editor는 아래 순서로 허용할 parent origin을 결정한다.

1. URL query parameter `parentOrigin` — 유효한 URL이면 그 origin을 사용한다.
2. `document.referrer` fallback — `parentOrigin` 파싱에 실패한 경우 `document.referrer`를 시도한다.

**null로 떨어지는 경우**

아래 경우는 모두 `null`로 떨어져 inbound message가 drop된다.

- `parentOrigin=null` 문자열 또는 빈 문자열
- URL 파싱 실패 (예: `javascript:alert(1)`)
- `document.referrer`가 `"null"` 문자열 (sandboxed opaque origin)
- `document.referrer`가 `"*"` 또는 유효하지 않은 URL

`*` / `null` / 빈 문자열 같은 비특정 origin은 wire 수준에서 거부한다.

**권장 sandbox token set**

```html
<iframe
  src="https://editor.example.com/create?ui=embedded&parentOrigin=https://host.example.com"
  sandbox="allow-scripts allow-same-origin"
  title="Image Editor"
/>
```

각 token의 근거:

- `allow-scripts`: iframe 내부 JavaScript 실행에 필수다.
- `allow-same-origin`: 이 token이 없으면 iframe origin이 opaque `null`이 되어 `document.referrer` 기반 origin 해석과 `postMessage` 검증이 모두 실패한다.

embedded mode의 기본 host 통합에서는 의도적으로 **제외**하는 token: `allow-top-navigation`, `allow-popups`, `allow-modals`, `allow-forms`, `allow-downloads`.

standalone `/create`를 sandboxed iframe으로 삽입하고 iframe 내부의 다운로드 버튼을 사용할 경우에는 `sandbox="allow-scripts allow-same-origin allow-downloads"`처럼 `allow-downloads`를 추가한다. 이 token이 없으면 Chromium/Safari 계열 브라우저가 iframe 내부 다운로드를 조용히 차단할 수 있다.

### 허용 origin 제한 (build 설정)

editor를 빌드할 때 `VITE_ALLOWED_PARENT_ORIGINS`로 삽입을 허용할 host origin을 제한한다.

```bash
VITE_ALLOWED_PARENT_ORIGINS=https://host.example.com,https://admin.example.com pnpm build
```

- 비우면 모든 origin을 허용한다.
- 목록 밖 origin은 `null`과 같게 처리한다. editor는 ready를 보내지 않고 inbound message를 모두 버린다.
- 설정했지만 유효한 항목이 없으면 모든 origin을 거절한다.

editor를 서빙하는 응답 header에도 `frame-ancestors`를 설정한다. `frame-ancestors`는 `<meta>` CSP로 지정할 수 없다.

```http
Content-Security-Policy: frame-ancestors https://host.example.com
```

> **참고:** CSP `frame-ancestors` 배포 설정, Permissions-Policy header, COOP/COEP는 본 문서 범위 밖이며 별도 production hardening에서 다룬다. 추적 상태는 [RELEASE_CHECKLIST.md §9](RELEASE_CHECKLIST.md#deferred) 참고.

## 3. Host controller 설정

### 3.1 Image Editor protocol type 정의 (host 시점)

`@cp949/iframecall`은 별도 공유 타입 패키지를 제공하지 않는다. host와 editor 양쪽에 같은 wire shape를 각자 정의하는 패턴을 사용한다. editor 내부 모듈(`@iframe-image-editor/editor` 등)을 host에서 직접 import하면 host shell이 editor 구현 세부사항에 결합되므로, 아래 타입을 host 코드에 직접 둔다.

```typescript
// iframe-image-editor-protocol.ts (host 패키지 내 파일)

export type ProtocolCropAspectRatio = {
  key: string;
  ratio: number;
};

export type EditorImageResult = {
  readonly value: string;
  readonly width: number;
  readonly height: number;
  readonly mimeType: "image/png" | "image/svg+xml";
};

export type EditorStateChangedPayload = {
  readonly mode: "edit" | "crop";
  readonly hasImage: boolean;
  readonly isDirty: boolean;
  readonly isLoading: boolean;
  readonly canApply: boolean;
  readonly canCancelCrop: boolean;
  readonly errorCode:
    | "invalid_image"
    | "image_decode_failed"
    | "image_too_large"
    | "export_failed"
    | null;
};

export type ImageEditorCommands = {
  updateImage(image?: string): Promise<void>;
  setCropAspectRatios(ratios: ProtocolCropAspectRatio[]): Promise<void>;
  setImageMaxLength(maxLength: number): Promise<void>;
  requestImageResult(): Promise<EditorImageResult>;
  getStateSnapshot(): Promise<EditorStateChangedPayload>;
  cancel(): Promise<void>;
};

export type ImageEditorNotifications = {
  stateChanged: EditorStateChangedPayload;
  imageResult: EditorImageResult;
  error: unknown;
  cancel: undefined;
};
```

editor 쪽 정의가 바뀌면 두 정의의 shape mismatch가 typecheck나 런타임 에러로 드러난다.

### 3.2 Controller 생성 (React hook)

```typescript
import { useIframeCallController } from "@cp949/iframecall/host";

const { iframeRef, controller, status, terminationError, readyError } =
  useIframeCallController<ImageEditorCommands, ImageEditorNotifications>({
    targetOrigin: editorOrigin, // editor iframe URL의 origin
    allowedOrigins: [editorOrigin], // 수신 허용 origin 화이트리스트
  });
```

- `targetOrigin`은 editor iframe URL에서 추출한 origin을 지정한다. 예: `new URL(iframeUrl).origin`.
- **wildcard `*` 사용 금지** — 비특정 origin을 허용하면 신뢰할 수 없는 출처의 메시지를 수신하게 된다.
- `iframeRef`를 `<iframe>` element의 `ref`로 전달해야 controller가 element를 인식한다.

```jsx
<iframe ref={iframeRef} src={iframeSrc} title="Image Editor" />
```

hook은 iframe element를 callback ref로 받으므로 옵션에 `iframe` 키가 없다 (factory와의 차이).

### 3.3 Controller 생성 (factory, React가 아닐 때)

React 환경이 아닐 때는 `createIframeCallController` factory를 직접 호출할 수 있다.

```typescript
import { createIframeCallController } from "@cp949/iframecall/host";

const controller = createIframeCallController<
  ImageEditorCommands,
  ImageEditorNotifications
>({
  iframe: iframeElement,
  targetOrigin: editorOrigin,
  allowedOrigins: [editorOrigin], // 수신 허용 origin 화이트리스트
});

// 사용을 마치면 controller.dispose("host_unmount")로 정리한다.
await controller.dispose("host_unmount");
```

factory API의 자세한 세부사항은 [@cp949/iframecall npm](https://www.npmjs.com/package/@cp949/iframecall)을 참고한다.

### 3.4 Host shell 책임 경계

- 입력 UI(file picker, drag-drop 등)와 외부 Apply/Cancel 버튼은 iframe **바깥** host DOM이 소유한다.
- iframe 통신은 `@cp949/iframecall/host` controller 한 채널만 사용한다.
- 세부 사례는 [apps/host-test/README.md — Embedded shell 책임 경계 (RM-020)](apps/host-test/README.md#embedded-shell-책임-경계-rm-020)를 참고한다.

## 4. Public command 호출

editor는 6개 public command를 노출한다.

| Command | 설명 | 주요 인자 |
|---------|------|-----------|
| `updateImage` | 편집할 이미지 전달 | `image?: string` — data URL, SVG XML, HTTP(S) 절대 URL |
| `setCropAspectRatios` | crop 비율 지정. 지정한 비율만 표시하고 자유 비율을 숨긴다. `[]`이면 기본 비율과 자유 비율로 돌아간다 | `ratios: ProtocolCropAspectRatio[]` |
| `setImageMaxLength` | export output 최대 변 길이 설정 | `maxLength: number` (픽셀, 0–8192 정수. 0은 원본 크기) |
| `requestImageResult` | host 주도 export 요청 | (없음) |
| `getStateSnapshot` | 권위 초기 editor 상태 조회 | (없음) |
| `cancel` | host 주도 취소 | (없음) |

모든 `controller.invoke()`는 Promise를 반환한다.

```typescript
// 모든 controller.invoke()는 Promise를 반환한다
await controller.ready;
const initialState = await controller.invoke("getStateSnapshot", []);
console.log(initialState.mode, initialState.canApply, initialState.isLoading);
await controller.invoke("updateImage", ["data:image/png;base64,..."]);
await controller.invoke("updateImage", ["<svg xmlns=\"http://www.w3.org/2000/svg\" ...>"]);
await controller.invoke("updateImage", ["https://example.com/photo.png"]);
await controller.invoke("setCropAspectRatios", [[{ key: "1:1", ratio: 1 }]]);
await controller.invoke("setImageMaxLength", [1024]);
const result = await controller.invoke("requestImageResult", []);
console.log(result.width, result.height, result.mimeType);
await controller.invoke("cancel", []);
```

**자르기 비율 제한**

host가 비율을 지정하면 자르기 도구에는 그 비율만 표시된다.
"자유" 비율은 숨겨지고 목록 첫 비율이 선택된다.
지정하지 않으면 "자유"와 기본 비율 5개(`3:4`, `9:16`, `1:1`, `16:9`, `4:3`)가 표시된다.

```typescript
// 정사각형만 허용한다.
await controller.invoke("setCropAspectRatios", [[{ key: "1:1", ratio: 1 }]]);

// 4:3, 16:9만 허용한다.
await controller.invoke("setCropAspectRatios", [[
  { key: "4:3", ratio: 4 / 3 },
  { key: "16:9", ratio: 16 / 9 },
]]);

// 제한을 해제한다. "자유"와 기본 비율 5개로 돌아간다.
await controller.invoke("setCropAspectRatios", [[]]);
```

- 제한은 자르기 도구의 선택지만 바꾼다.
- 결과 이미지 비율은 보장하지 않는다. 자르기 없이 적용하거나 회전·비균등 크기 조절을 하면 비율이 달라진다.
- 결과 비율이 중요하면 host가 `requestImageResult` 결과의 `width`/`height`를 확인한다.

**초기 상태 조회 순서**

host는 transport ready 뒤 `getStateSnapshot()`을 호출해 7-field `EditorStateChangedPayload`의 권위 초기 상태를 읽는다. 이후 상태 변화는 `stateChanged` notification으로 반영한다.

```typescript
await controller.ready;
const initialState = await controller.invoke("getStateSnapshot", []);

if (initialState.canApply && !initialState.isLoading) {
  const result = await controller.invoke("requestImageResult", []);
  console.log(result.width, result.height, result.mimeType);
}
```

`getStateSnapshot`은 인자를 받지 않으며 이미지 binary나 data URL을 반환하지 않는다. `stateChanged`는 replay를 제공하지 않고 revision/ack도 제공하지 않는다. 이 명령을 지원하지 않는 오래된 editor는 host가 protocol failure로 처리하며, fallback은 제공하지 않는다.

`updateImage`의 문자열 입력은 data URL, SVG XML 문자열, HTTP(S) 절대 URL을 지원한다. relative URL/path와 로컬 파일시스템 경로는 public contract가 아니다. cross-origin HTTP(S) URL은 서버 CORS 정책에 따라 실패할 수 있다. HTTP(S) URL은 응답 MIME과 앞부분 byte로 format을 판정하며, SVG로 판정되면 원본 본문을 SVG data URL로 감싸 sanitize/compat 및 vectorSource 보존 pipeline을 통과한다. PNG, JPEG, GIF, WebP, BMP는 앞부분 byte로 판정해 원본 byte를 그대로 data URL로 읽는다. 그 밖의 형식은 PNG data URL로 변환한 뒤 로드한다.

**URL 입력의 보안 책임 (host)**

HTTP(S) URL 입력은 editor iframe 컨텍스트에서 format sniff fetch와 URL 정규화 fetch가 일어난다. editor는 이 fetch에 인증 쿠키나 HTTP auth가 실리지 않도록 `credentials: "omit"`으로 요청한다. host가 임의 URL을 그대로 던지면 editor iframe의 CSP와 네트워크 접근 범위 안에서 요청 자체는 발생할 수 있다. 신뢰할 수 없는 URL을 이미지 입력으로 허용할 때는 host와 editor 배포 설정 양쪽에서 fetch 가능 범위를 좁힌다.

- editor iframe을 서빙하는 페이지에 strict CSP (`connect-src` directive로 fetchable origin 제한)을 적용한다.
- host에서 `updateImage` 인자로 넘기는 URL은 화이트리스트(스킴/origin)로 검증한 뒤 전달한다.
- 신뢰할 수 없는 입력(예: 사용자 제출 URL)은 host에서 한 번 fetch해 검증하고 data URL로 변환한 뒤 editor에 넘기는 패턴을 권장한다.

cross-origin URL의 CORS preflight 또는 응답 단계 실패는 editor에서 `image_decode_failed`로 노출된다. host는 fetch 실패와 decode 실패를 wire 단에서 구분하지 못하므로, 정확한 실패 사유 확인이 필요하면 host 단에서 미리 fetch해 본 뒤 전달한다.

**URL SVG 입력 동작**

HTTP(S) URL로 받은 SVG는 format sniff 결과에 따라 처리된다.

- **SVG로 판정된 URL**: SVG 본문을 fetch해 SVG data URL로 감싼 뒤 inline/data URL SVG와 같은 sanitize/vectorSource 경로로 로드한다. `/create` 파일 입력과 `/edit` `updateImage` URL 입력이 같은 vector crop/export 정책을 공유한다.
- **format sniff 실패 fallback**: 판정 결과가 `unknown`이어도 URL path가 `.svg`이면 SVG 본문 fetch와 sanitize/vectorSource 경로를 시도한다. 그 밖의 URL은 일반 HTTP(S) URL 정규화 경로를 탄다.

host가 이미 SVG 본문을 갖고 있다면 raw SVG XML 문자열을 inline 입력으로 넘겨도 같은 sanitize/vectorSource 경로를 탄다.

**외부 Apply 활성화 조건**

host shell의 외부 Apply 버튼은 `stateChanged.canApply === true && stateChanged.isLoading === false`이고 host-side 입력 컨텍스트가 유효할 때만 활성화한다. 실제 적용 패턴은 [apps/host-test/README.md — Controller 통합 (RM-011)](apps/host-test/README.md#controller-통합-rm-011)을 참고한다.

**`requestImageResult` 거절**

`canApply: false` 상태에서 `requestImageResult`를 호출하면 `not_applicable` response error로 즉시 거절된다. 이 거절은 lifecycle `error` notify로 승격되지 않으며, command 호출자가 반환된 Promise rejection을 직접 처리해야 한다.

**`cancel` command 방향과 의미**

`cancel` command는 host 외부 Cancel 버튼이 호출하는 **host → iframe** 방향 신호다. editor가 cancel을 처리하고 완료하면 **iframe → host** 방향으로 `cancel` notify를 보낸다. 두 채널은 방향과 의미가 다르며, host는 command를 보낸 뒤 `cancel` notify로 완료를 확인한다.

## 5. Notify 구독과 lifecycle

editor는 6개 notify를 발행한다.

| Notify | payload type | 설명 |
|--------|-------------|------|
| `ready` | `{ protocolVersion: number }` | 앱 초기화·command runner 등록 완료 |
| `stateChanged` | `EditorStateChangedPayload` | editor 상태 변경 |
| `imageResult` | `EditorImageResult` | iframe 주도 export 성공 |
| `error` | `unknown` | lifecycle 에러 |
| `cancel` | `undefined` | iframe이 cancel invalidation 완료 |
| `terminated` | (없음) | editor가 더 이상 command를 처리할 수 없는 상태 |

`stateChanged` 구독 예시:

```typescript
const unsubscribe = controller.onNotificationFromIframe("stateChanged", (payload) => {
  // payload: EditorStateChangedPayload
  console.log(payload.canApply, payload.isLoading, payload.errorCode);
});
// 구독 해제
unsubscribe();
```

**lifecycle 처리 패턴**

host는 `DOMContentLoaded`만으로 통신 가능하다고 판단하지 않는다. `ready` notify를 수신한 이후에만 command 전송을 허용한다. `terminated` notify를 받은 뒤에는 새로운 command를 보내지 않으며, 외부 Apply/Load 버튼을 비활성화한다.

**`stateChanged` payload field**

| Field | 설명 |
|-------|------|
| `mode` | 현재 editor mode (`"edit" \| "crop"`) |
| `hasImage` | 이미지 로드 여부 |
| `isDirty` | 사용자 편집 여부 |
| `isLoading` | image loading 또는 exporting 중인 host-visible busy 상태 |
| `canApply` | 현재 Apply 가능 여부 |
| `canCancelCrop` | crop 취소 가능 여부 |
| `errorCode` | 현재 lifecycle error code 또는 `null` |

`routeMode`, `uiMode`, `editorMode`, `isExporting` 같은 내부 field는 public payload로 노출하지 않는다.

**`imageResult` payload field**

| Field | 설명 |
|-------|------|
| `value` | export 결과 data URL |
| `width` | 결과 이미지 픽셀 너비 |
| `height` | 결과 이미지 픽셀 높이 |
| `mimeType` | 결과 이미지 MIME type. SVG로 안전하게 표현 가능한 상태는 `"image/svg+xml"`, 그 외는 `"image/png"` |

**`requestImageResult`와 `imageResult` notify 중복 방지**

`requestImageResult` command 성공 시 response value로만 결과를 반환한다. 이때 `imageResult` notify는 중복 전송하지 않는다. `imageResult` notify는 iframe 주도 export(UI `완료` 버튼)가 성공했을 때만 발행된다.

## 6. Error handling

editor가 외부에 노출하는 6종 error code의 의미는 §6.1, 채널 일관성은 §6.2, 입력 거절 매핑은 §6.3, host 측 처리 패턴은 §6.4에 있다. 사용자 가시 한국어 메시지 카탈로그는 [§6.5 사용자 가시 메시지 카탈로그](#65-사용자-가시-메시지-카탈로그)에서 관리한다.

### 6.1 Error code 6종

editor가 외부에 노출하는 error code는 총 6종이며, 채널에 따라 두 그룹으로 나뉜다.

| code | 채널 | 의미 | 대표 발생 시점 |
|------|------|------|---------------|
| `invalid_image` | lifecycle & state | 이미지를 canvas에 올릴 수 없는 상태 | editor 내부 file 입력이 image가 아닌 경우 |
| `image_decode_failed` | lifecycle & state | 이미지 decode 실패 | 알 수 없는 미디어 타입·손상된 파일·SVG XML parse 실패 |
| `image_too_large` | lifecycle & state | 크기 제한 초과 | 입력 byte > 20 MB, PNG 변환 결과 byte > 20 MB, 또는 decoded pixel > 24 MP |
| `export_failed` | lifecycle & state | export 도중 실패 | canvas rasterize·encode 단계 오류 |
| `invalid_args` | command response 전용 | command 인자 검증 실패 | `setCropAspectRatios`에 잘못된 shape 전달, `getStateSnapshot`에 인자 전달 |
| `not_applicable` | command response 전용 | command를 실행할 수 없는 상태 | `canApply: false`인 상태에서 `requestImageResult` 호출 |

> `unsupported_format`은 public protocol code가 아니다. 알 수 없는 미디어 타입은 decode를 시도하고 실패 시 `image_decode_failed`로 통일된다.

### 6.2 세 채널 일관성

host는 세 표면에서 error를 관찰할 수 있다.

- **`error` notify** — lifecycle error 발생 시 editor가 `error` notify를 발행한다. payload는 `unknown` 타입이며 `SerializedIframeCallError` shape(`{ code, message }`)을 따른다.
- **`stateChanged.errorCode`** — lifecycle error가 발생하면 editor state의 `errorCode` field에도 같은 code가 반영된다. host는 `stateChanged` notify를 구독해 현재 error 상태를 알 수 있다.
- **command response error** — `controller.invoke()`가 반환하는 Promise가 reject될 때 error 객체에 code가 포함된다.

lifecycle error 4종(`invalid_image`, `image_decode_failed`, `image_too_large`, `export_failed`)은 `error` notify와 `stateChanged.errorCode` 양쪽에 모두 노출된다. 반면 command response 전용 2종(`invalid_args`, `not_applicable`)은 command response error로만 끝나며, `error` notify로 승격되지 않고 `stateChanged.errorCode`도 변경하지 않는다.

### 6.3 Image pipeline 거절 매핑

모든 입력 경로(file input, drag-and-drop, clipboard paste, `updateImage` command)가 같은 pipeline을 거친다.

| 입력 종류 | 거절 사유 | 노출 code | host 측 권장 처리 |
|-----------|-----------|-----------|------------------|
| SVG (script / event handler / 외부 reference / `foreignObject` / animation 포함) | pipeline이 위험 요소를 제거 후 로드 → **실패 아님** (load 성공). XML parse 자체가 실패하면 decode 실패로 처리 | 위험 요소 제거 성공 시 없음; XML parse 실패 시 `image_decode_failed` | load 성공 후 정상 사용 가능. XML parse 실패 시 사용자에게 "이미지를 불러오지 못했습니다" 안내(§6.5 카탈로그 통합 본문) |
| JPEG / JPG (EXIF orientation 포함) | EXIF orientation을 정규화(`createImageBitmap` + canvas 재인코딩)하고 EXIF metadata를 strip. 정규화 실패는 decode 실패로 처리 | 정규화 성공 시 없음; 정규화 실패 시 `image_decode_failed` | 정규화 실패 시 사용자에게 "이미지를 불러오지 못했습니다" 안내(§6.5 카탈로그 통합 본문) |
| byte > 20 MB, PNG 변환 결과 byte > 20 MB, 또는 decoded pixel > 24 MP | 크기 제한 초과. 자동 downscale 없이 즉시 거절 | `image_too_large` | 사용자에게 "이미지가 너무 큽니다" 안내. export output 크기 제한은 `setImageMaxLength`로 별도 설정 |
| 알 수 없는 미디어 타입 | decode 시도 후 실패 | `image_decode_failed` | 사용자에게 "이미지를 불러오지 못했습니다" 안내(§6.5 카탈로그 통합 본문) |
| export 도중 오류 | canvas rasterize · encode 단계 실패 | `export_failed` | 사용자에게 "내보내기에 실패했습니다" 안내, 재시도 또는 재로드 유도 |

> 위 "host 측 권장 처리" 컬럼의 한국어 메시지는 [§6.5 사용자 가시 메시지 카탈로그](#65-사용자-가시-메시지-카탈로그)에서 정식 관리한다.

### 6.4 host 측 권장 처리 패턴

`error` notify payload는 `unknown` 타입으로 도착한다. raw payload를 그대로 화면이나 로그에 흘리면 data URL 본문이나 stack trace가 노출될 수 있으므로, 반드시 안전하게 축약해야 한다. [`apps/host-test/src/formatHostError.ts`](apps/host-test/src/formatHostError.ts)의 `summarizeErrorPayload` 함수가 이 패턴의 참고 구현이다. `summarizeErrorPayload`는 `{ code, message, ts }` 형태를 반환하며 아래 예제는 `code`/`message`만 사용한다.

```typescript
controller.onNotificationFromIframe("error", (payload) => {
  // payload는 unknown — 직접 console.log하거나 화면에 표시하지 않는다
  const { code, message } = summarizeErrorPayload(payload); // formatHostError.ts 참고
  showErrorToUser(code, message);
});
```

핵심 권고:

1. **raw payload나 stack trace를 화면/log에 그대로 흘리지 않는다.** `error` notify payload에는 내부 구현 정보가 포함될 수 있다.
2. **data URL 본문(value preview)은 200자 이하로 잘라 노출한다.** data URL을 그대로 화면에 표시하면 수 MB의 base64 문자열이 UI에 노출된다.
3. **lifecycle code별 사용자 친화적 메시지 카탈로그는 [§6.5 사용자 가시 메시지 카탈로그](#65-사용자-가시-메시지-카탈로그)에서 관리하며, 본 절은 code 자체만 다룬다.**

### 6.5 사용자 가시 메시지 카탈로그

본 카탈로그는 editor → host 사용자 가시 표면(error notify, `stateChanged.errorCode`, command failure response)에 대해 host UI에 그대로 또는 가공해 띄울 수 있는 한국어 메시지 reference를 한 곳에 모은다. 외부 host는 메시지 본문을 그대로 사용해도 되고, 자체 디자인 시스템에 맞게 재가공해도 된다. §6.3 거절 매핑 표가 host 시점 처리 정책의 reference라면, 본 카탈로그는 host UI 문구의 reference이고 wire 계약을 변경하지 않는다.

**톤 예시.**

- 좋은 예: "이미지를 불러오지 못했습니다. 다른 파일을 시도해 보세요."
- 나쁜 예: "image_decode_failed: invalid PNG header."

| 코드 | 발생 조건 | 한국어 메시지 본문 | 사용자 행동 안내 | UI 노출 권장 | 비고 |
|------|-----------|---------------------|-------------------|----------------|------|
| `invalid_image` | editor 내부 file 입력의 mime-type이 `image/*`가 아닐 때 1차 거절(reducer dispatch로 stateChanged·error notify 도달). `updateImage` string source 경로의 invalid 입력은 매핑 단(`mapImageSourceStringConversionError`)에서 항상 `image_decode_failed`로 떨어진다 | 이미지 파일이 아닙니다. | 이미지 파일을 선택해 주세요. | toast | §6.3 미수록(invalid_image 후보 없음). `updateImage`에서 현재 런타임 미도달 |
| `image_decode_failed` | 알 수 없는 미디어 타입 / 손상된 binary / SVG XML parse 실패 / EXIF 정규화 실패 등 decode 계열 실패 | 이미지를 불러오지 못했습니다. | 다른 파일이나 다른 형식을 시도해 주세요. | toast | §6.3 후보 다듬음: §6.3가 트리거별로 "이미지를 열 수 없습니다"/"지원하지 않는 형식입니다" 두 본문을 가지나 본 카탈로그는 한 본문으로 통합 |
| `image_too_large` | 입력 byte 20 MB 초과, PNG 변환 결과 byte 20 MB 초과, 또는 decoded pixel 24 MP 초과 | 이미지가 너무 큽니다. | 더 작은 이미지로 다시 시도해 주세요. | toast | §6.3 그대로 승계 |
| `export_failed` | canvas rasterize/encode 단계 실패 또는 crop apply 결과 생성 실패 | 내보내기에 실패했습니다. | 잠시 후 다시 시도해 주세요. | toast | §6.3 그대로 승계 |
| `invalid_args` | command 인자 형식/값 검증 실패(6개 command 모두 가능) | (사용자 노출 권장 안 함) | host 자체 진단 로그로 처리 | silent | §6.3 미수록(image pipeline 거절 외 표면). host 개발자 점검 대상 — 사용자에게 노출하지 않는다 |
| `not_applicable` | `updateImage` superseded 또는 `requestImageResult`가 현재 상태에서 불가 | (사용자 노출 권장 안 함) | host 진단 로그 또는 무시 | silent | §6.3 미수록(image pipeline 거절 외 표면). 정상 race condition — 사용자에게 노출하지 않는다 |
| (SVG sanitize-success) | SVG 위험 요소(script / event handler / 외부 reference / `foreignObject` / animation) 제거 후 load 성공 | (editor 표면 없음, host 자체 정책) | (editor 표면 없음, host 자체 정책) | silent | editor가 별도 notify를 발행하지 않음. host가 필요 시 자체 안내 |
| (`image_too_large` export-side downscale) | `setImageMaxLength`로 출력 상한 설정 시 export 결과를 자동 축소 | (editor 표면 없음, host 자체 정책) | (editor 표면 없음, host 자체 정책) | silent | editor가 별도 notify를 발행하지 않음. host가 필요 시 자체 inline 안내 |

| 코드 | `error` notify | `stateChanged.errorCode` | command failure response |
|------|----------------|---------------------------|---------------------------|
| `invalid_image` | ✓ | ✓ | — (`updateImage` string source 경로에서는 현재 런타임 미도달) |
| `image_decode_failed` | ✓ | ✓ | ✓ `updateImage` |
| `image_too_large` | ✓ | ✓ | ✓ `updateImage` |
| `export_failed` | ✓ | ✓ | ✓ `requestImageResult` |
| `invalid_args` | — | — | ✓ `updateImage` / `requestImageResult` / `getStateSnapshot` / `cancel` / `setCropAspectRatios` / `setImageMaxLength` |
| `not_applicable` | — | — | ✓ `updateImage`(superseded) / `requestImageResult`(현재 상태 불가) |
| (SVG sanitize-success) | — | — | — (editor 표면 없음) |
| (`image_too_large` export-side downscale) | — | — | — (editor 표면 없음) |

**`invalid_image`의 `updateImage` 미도달 단서.** 실제 source 경로는 editor 내부 file 입력(file picker / drag-drop)만 `invalid_image`를 throw하고, host의 `updateImage` string source 경로에서 invalid 입력은 매핑 단(`mapImageSourceStringConversionError`)에서 항상 `image_decode_failed`로 떨어진다. 사용자 가시 채널은 reducer dispatch를 거치는 `stateChanged.errorCode`·`error` notify다.

**host 처리 권장.** lifecycle error 4종(`invalid_image` / `image_decode_failed` / `image_too_large` / `export_failed`)은 `error` notify와 `stateChanged.errorCode`에 동시에 노출된다. host는 둘 중 한 채널만 사용자 메시지로 노출하고 다른 하나는 진단 로그로 받는 것을 권장한다(중복 노출 회피). `error` notify payload shape(`SerializedIframeCallError {code, message}`), `summarizeErrorPayload` 참고 구현, raw payload 노출 위험 등 host 측 처리 패턴은 §6.4가 1차 출처다 — 본 카탈로그는 host UI에 띄울 한국어 본문에 집중하고 §6.4 사실을 다시 적지 않는다.

**후속 항목.** i18n(영어 카탈로그), 메시지 디자인(아이콘/색/모달 vs toast 강제), 새 protocol 코드 추가 시 갱신 절차는 별도 설계에서 다룬다.

**메시지 톤 가이드.** 한국어 40자 이하, 사용자 행동 안내 한 줄 동반, 기술 용어(`image_decode_failed` 등)는 본문에 노출하지 않는다. 메시지 본문은 §6.3 후보를 1차 입력으로 승계하고, 다듬는 경우 §6.3도 함께 갱신한다(wire 계약은 무변경).

## 7. Protocol version 정책

**version 협상 단일 채널**

`ready` notify payload `{ protocolVersion: 1 }`이 현재 wire contract의 유일한 version negotiation 채널이다. iframe URL query parameter `?protocolVersion=`은 이 역할을 하지 않는다.

**strict equality 검사**

host controller는 `payload.protocolVersion === 1`(strict equality, 정수)만 통과시킨다. 아래 입력은 모두 `version_mismatch` lifecycle error로 terminate한다.

| 거절 케이스 | 예시 |
|------------|------|
| 다른 정수 | `0`, `2` 이상, 음수 |
| 소수 | `1.5` |
| string | `"1"` |
| null / undefined | `null`, `undefined` |
| field 결손 | `{}` (protocolVersion 없음) |
| non-record payload | payload가 object가 아닌 경우 |

**idempotency 가드**

terminate 이후 동일한 `ready`를 재전송해도 lifecycle이 회복되지 않는다. 이미 종료된 lifecycle에 대한 `ready` 재수신은 무시된다.

**host 시점 표시 패턴**

terminated lifecycle 진입 시 외부 Apply/Load 버튼을 비활성화한다. 구체적인 UI 패턴은 [apps/host-test/README.md — Lifecycle Terminated 표시 (RM-064)](apps/host-test/README.md#lifecycle-terminated-표시-rm-064)를 참고한다.

**향후 v2**

multi-version negotiation은 별도 설계에서 다룬다. 현재는 v1 단일 버전만 지원한다.

## 8. 최소 재현 예제

아래 예제 한 페이지를 그대로 host 앱에 붙이면 editor iframe이 ready 상태로 진입하고 외부 Apply 버튼으로 결과를 받을 수 있다. fixture selector, drag-drop, 외부 Cancel 버튼 같은 추가 표면은 [apps/host-test](apps/host-test/)를 live reference로 참고한다.

**환경 가정**: Node.js 20+, React 18 또는 19, ESM 환경.

```bash
pnpm add @cp949/iframecall
```

### 8.1 imageEditorProtocol.ts

절 3.1과 동일한 type 정의다. host 패키지 내부에 별도 파일로 두고, editor 내부 모듈은 import하지 않는다.

```typescript
// imageEditorProtocol.ts

export type ProtocolCropAspectRatio = {
  key: string;
  ratio: number;
};

export type EditorImageResult = {
  readonly value: string;
  readonly width: number;
  readonly height: number;
  readonly mimeType: "image/png" | "image/svg+xml";
};

export type EditorStateChangedPayload = {
  readonly mode: "edit" | "crop";
  readonly hasImage: boolean;
  readonly isDirty: boolean;
  readonly isLoading: boolean;
  readonly canApply: boolean;
  readonly canCancelCrop: boolean;
  readonly errorCode:
    | "invalid_image"
    | "image_decode_failed"
    | "image_too_large"
    | "export_failed"
    | null;
};

export type ImageEditorCommands = {
  updateImage(image?: string): Promise<void>;
  setCropAspectRatios(ratios: ProtocolCropAspectRatio[]): Promise<void>;
  setImageMaxLength(maxLength: number): Promise<void>;
  requestImageResult(): Promise<EditorImageResult>;
  getStateSnapshot(): Promise<EditorStateChangedPayload>;
  cancel(): Promise<void>;
};

export type ImageEditorNotifications = {
  stateChanged: EditorStateChangedPayload;
  imageResult: EditorImageResult;
  error: unknown;
  cancel: undefined;
};
```

### 8.2 HostPage.tsx

핵심 골격만 남긴 최소 예제다. fixture selector, drag-drop, image result panel 등 추가 UI는 [apps/host-test](apps/host-test/)를 참고한다.

```tsx
"use client";

import { useEffect, useState } from "react";
import { useIframeCallController } from "@cp949/iframecall/host";
import type {
  ImageEditorCommands,
  ImageEditorNotifications,
  EditorStateChangedPayload,
} from "./imageEditorProtocol";

type Props = {
  iframeUrl: string; // e.g. "https://editor.example.com/create?ui=embedded"
};

export function HostPage({ iframeUrl }: Props) {
  const editorOrigin = new URL(iframeUrl).origin;
  const parentOrigin = window.location.origin;
  const separator = iframeUrl.includes("?") ? "&" : "?";
  const iframeSrc = `${iframeUrl}${separator}parentOrigin=${encodeURIComponent(parentOrigin)}`;

  const { iframeRef, controller, status } =
    useIframeCallController<ImageEditorCommands, ImageEditorNotifications>({
      targetOrigin: editorOrigin,
      allowedOrigins: [editorOrigin],
    });

  const [editorState, setEditorState] =
    useState<EditorStateChangedPayload | null>(null);

  useEffect(() => {
    if (!controller) return;

    let active = true;
    const unsubscribe = controller.onNotificationFromIframe(
      "stateChanged",
      (payload) => {
        if (active) setEditorState(payload);
      },
    );

    void (async () => {
      await controller.ready;
      const initialState = await controller.invoke("getStateSnapshot", []);
      if (!active) return;

      setEditorState(initialState);
    })().catch((error) => {
      if (active) console.error("editor 초기 상태 조회 실패", error);
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, [controller]);

  const handleApply = async () => {
    try {
      const result = await controller.invoke("requestImageResult", []);
      console.log("result", result.width, result.height, result.mimeType);
    } catch (err) {
      console.error("requestImageResult 실패", err);
    }
  };

  const canApply =
    status === "ready" &&
    editorState?.canApply === true &&
    editorState?.isLoading === false;

  return (
    <div>
      <iframe
        ref={iframeRef}
        src={iframeSrc}
        sandbox="allow-scripts allow-same-origin"
        style={{ width: "100%", height: 540 }}
        title="Image Editor"
      />
      <button disabled={!canApply} onClick={handleApply}>
        Apply
      </button>
    </div>
  );
}
```

`stateChanged` listener는 ready/snapshot보다 먼저 등록한다. 같은 iframe source가 보낸 `postMessage`의 순서에 따라 snapshot response 이전 notification은 `initialState`를 적용하기 전에 처리되고, response 이후 notification은 등록된 listener가 이어서 반영한다.

### 8.3 사용 예

host 앱이 `HostPage`를 import해 페이지에 배치한다.

```tsx
import { HostPage } from "./HostPage";

export default function MyPage() {
  return (
    <HostPage iframeUrl="https://editor.example.com/create?ui=embedded" />
  );
}
```

### 8.4 검증 절차

1. editor dev server 또는 배포된 editor URL이 reachable한가 (`http://localhost:3310` 또는 배포 URL 응답 확인).
2. 페이지 load 후 `status`가 `"ready"`로 전이되는가 (controller lifecycle 확인).
3. `updateImage`로 작은 PNG 보내면 `stateChanged.canApply`가 `true`가 되는가.
4. 외부 Apply 버튼 클릭 후 `requestImageResult` response의 `width` / `height` / `mimeType`이 의도와 일치하는가.

## 9. 더 읽을 거리

- [README.md](README.md) — repo 진입점.
- [ARCHITECTURE.md](ARCHITECTURE.md) — domain core, adapter 경계, public contract, image pipeline.
- [apps/host-test/README.md](apps/host-test/README.md) — host 시점 통합 사례, sandbox 설정, fixture catalog, e2e baseline.
- [@cp949/iframecall README (npm)](https://www.npmjs.com/package/@cp949/iframecall) — generic API.

**후속 항목**: production allowlist / CSP `frame-ancestors` / Permissions-Policy header / multi-version negotiation / 추가 언어 메시지 카탈로그는 별도 설계와 검증이 필요하다. 추적 상태는 [RELEASE_CHECKLIST.md §9](RELEASE_CHECKLIST.md#deferred)를 참고한다.
