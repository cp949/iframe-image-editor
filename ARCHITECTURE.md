# 아키텍처

## 프로젝트 목적

host 앱에 iframe으로 삽입하는 작은 Image Editor다.

**왜 iframe인가**: host 앱의 React 버전, CSS, canvas 구현, 이미지 처리 라이브러리와 충돌하지 않기 위해서다. iframe 격리가 유일한 현실적 경계다.

**host-owned shell**: dialog 제목, 설명, 외부 취소/적용 버튼, 브랜드 네이밍은 host 앱이 소유한다. iframe 내부는 canvas와 편집 overlay에 집중한다.

**범위 밖**: 레이어 편집, 텍스트/브러시/필터/스티커/도장, 벡터 편집, 서버 처리, host React tree에 직접 붙는 패키지. 이 editor는 범용 이미지 편집기가 아니다.

---

## 핵심 구조: Domain Core + Adapter

### Editor Domain Core

editor core는 내부 상태와 상태 전이를 소유한다. DOM, `postMessage`, Fabric object를 직접 알지 않는다.

- route mode: `create | edit`
- UI mode: `standalone | embedded`
- editor mode: `edit | crop`
- image document: source, format, dimensions, transform/crop/export 상태
- runtime state: `empty | loading | ready | error`, dirty, busy/exporting, canApply

### Adapter 경계

| Adapter | 책임 |
|---------|------|
| Protocol adapter | 범용 iframe RPC message ↔ internal command/event 변환 |
| Fabric adapter | canvas 렌더링, object transform, crop rect, viewport zoom, export rasterize |
| Image pipeline adapter | format 감지, SVG sanitize/compat, EXIF 정규화, 크기 제한, decode/error mapping |
| UI shell adapter | standalone chrome과 embedded workspace 표시 분리 |

`EditorShell`은 orchestration만 담당한다. protocol parsing, 이미지 전처리, Fabric object 세부 조작을 직접 키우지 않는다.

---

## `@cp949/iframecall` 패키지 경계

iframe 통신 transport는 외부 npm 패키지 `@cp949/iframecall`이 담당한다. Image Editor 전용 command 이름을 알지 않으며, host가 iframe 내부 command runner를 함수처럼 호출할 수 있는 최소 RPC/notify transport를 제공한다.

**wire format 4종**:

```
request:          { id, cmd, args }
response success: { id, ok: true, value }
response error:   { id, ok: false, error }
notify:           { event, payload }
```

`args`, `value`, `error`, `payload`는 모두 structured clone 가능한 plain data여야 한다.

Nexus 배포는 이 repo 안에서 API, error model, lifecycle, typing이 충분히 성숙한 뒤 진행한다.

---

## Public Contract

### Host → iframe commands (6종)

| Command | 설명 |
|---------|------|
| `updateImage` | 편집할 이미지 전달 |
| `setCropAspectRatios` | crop 비율 지정. 빈 목록이면 제한 해제 |
| `setImageMaxLength` | export output 최대 변 길이 설정. 0–8192 정수 |
| `requestImageResult` | host 주도 export 요청 |
| `getStateSnapshot` | 권위 초기 editor 상태 조회 |
| `cancel` | host 주도 취소 |

### Iframe → host notifies (6종)

| Notify | 설명 |
|--------|------|
| `ready` | 앱 초기화·command runner 등록 완료 |
| `stateChanged` | editor 상태 변경 |
| `imageResult` | iframe 주도 export 성공 |
| `error` | lifecycle 에러 |
| `cancel` | iframe이 cancel invalidation 완료 |
| `terminated` | editor가 더 이상 command를 처리할 수 없는 상태 |

host는 `DOMContentLoaded`만으로 editor가 통신 가능하다고 판단하지 않는다. `ready` notify(`protocolVersion: 1`) 이후 command를 허용하고, 즉시 인자 없는 `getStateSnapshot()`으로 7-field `EditorStateChangedPayload`의 권위 초기 상태를 읽는다. 그 뒤 상태 변화는 `stateChanged` notification으로 반영한다. `getStateSnapshot`은 이미지 binary나 data URL을 반환하지 않는다. `stateChanged` replay와 revision/ack는 제공하지 않으며, 이 명령이 없는 오래된 editor는 protocol failure로 처리하고 fallback하지 않는다. `terminated` 이후에는 새 request를 보내지 않는다.

`requestImageResult` 성공은 response value만 반환하고 `imageResult` notify를 중복 전송하지 않는다. `imageResult` notify는 iframe 주도 export(UI `완료`)가 성공했을 때만 보낸다.

### `stateChanged` payload (7 field)

| Field | 설명 |
|-------|------|
| `mode` | 현재 editor mode |
| `hasImage` | 이미지 로드 여부 |
| `isDirty` | 사용자 편집 여부 |
| `isLoading` | image loading 또는 exporting 중인 host-visible busy 상태 |
| `canApply` | 현재 Apply 가능 여부 |
| `canCancelCrop` | crop 취소 가능 여부 |
| `errorCode` | 현재 lifecycle error code 또는 null |

`routeMode`, `uiMode`, `editorMode`, `isExporting` 같은 내부 field는 public payload로 노출하지 않는다.

### `imageResult` payload (4 field)

| Field | 설명 |
|-------|------|
| `value` | export 결과 data URL |
| `width` | 결과 이미지 픽셀 너비 |
| `height` | 결과 이미지 픽셀 높이 |
| `mimeType` | 결과 이미지 MIME type. SVG로 안전하게 표현 가능한 상태는 `image/svg+xml`, 그 외는 `image/png` |

### Error code 체계

**lifecycle/state surface (4종)**: `invalid_image`, `image_decode_failed`, `image_too_large`, `export_failed`

이 4종만 `error` notify와 `stateChanged.errorCode` 양쪽에 노출된다.

**command response 전용 (2종)**: `invalid_args`, `not_applicable`

- `invalid_args`: args validation 실패 시 response error로만 끝난다. lifecycle `error` notify나 editor state error를 만들지 않는다.
- `not_applicable`: `requestImageResult`가 `canApply: false` 상태(empty/loading/exporting/crop/error)에서 호출될 때 response error로만 반환한다. `imageResult` notify나 lifecycle `error` notify로 승격하지 않는다.

`unsupported_format`은 public protocol code가 아니다. 알 수 없는 미디어 타입은 decode를 시도하고 실패 시 `image_decode_failed`로 통일한다.

외부 host 시점 통합 절차와 최소 예제는 [INTEGRATION.md](INTEGRATION.md)를 따른다.

---

## Origin & Sandbox 정책

### Origin 해석 순서

1. URL query parameter `parentOrigin` — 유효한 URL이면 그 origin 사용
2. `document.referrer` fallback

build 설정 `VITE_ALLOWED_PARENT_ORIGINS`가 있으면 해석한 origin이 목록에 있어야 한다.

아래 경우는 모두 `null`로 떨어진다:
- 허용 목록 밖 origin
- `parentOrigin=null` 문자열 또는 빈 문자열
- URL 파싱 실패 (`javascript:alert(1)` 등)
- `document.referrer`가 `"null"` 문자열(sandboxed opaque origin)
- `document.referrer`가 `"*"` 또는 유효하지 않은 URL

origin 해석이 `null`로 떨어지면 runner는 `allowedOrigins: []`로 생성되어 inbound message가 모두 drop된다. `*`/`null`/빈 문자열 같은 비특정 origin은 wire 수준에서 거부한다.

### 작업 무효화

`updateImage`, export, download, crop 적용은 `imageWorkCoordinator` 하나로 최신 여부를 판정한다.

- 새 load와 `cancel`은 진행 중인 작업을 모두 stale로 만든다.
- stale 작업의 성공과 실패는 버린다.
- 대체된 host command는 `not_applicable`로 끝난다.

### 권장 sandbox

```html
<iframe
  src="https://editor.example.com/create?ui=embedded&parentOrigin=https://host.example.com"
  sandbox="allow-scripts allow-same-origin"
/>
```

- `allow-scripts`: iframe 내부 JavaScript 실행 필수
- `allow-same-origin`: `document.referrer` 접근과 `postMessage` origin 검증에서 실제 origin 유지. 이 token이 없으면 iframe origin이 opaque `null`이 되어 origin 정책과 양립 불가능

embedded mode의 기본 host 통합에서는 의도적으로 제외하는 token: `allow-top-navigation`, `allow-popups`, `allow-modals`, `allow-forms`, `allow-downloads`

standalone `/create`를 sandboxed iframe으로 삽입하면서 iframe 내부 다운로드 버튼을 사용할 경우에는 브라우저가 다운로드를 허용하도록 `allow-downloads`를 추가해야 한다.

---

## Protocol Versioning

`ready` notify payload `{ protocolVersion: 1 }`이 version negotiation의 단일 channel이다.

- iframe URL query parameter(`?protocolVersion=`)는 이 역할을 하지 않는다
- wire envelope `version` field는 wire contract schema version이며 protocol version과 다른 layer다

host controller는 `payload.protocolVersion === 1`(strict equality, 정수)만 통과시킨다. 아래 입력은 모두 `version_mismatch` lifecycle error로 terminate한다:

- `0`, `2` 이상, 음수, 소수(`1.5`)
- string `"1"`, `null`, `undefined`
- `protocolVersion` field 결손(`{}`)
- payload가 record가 아닌 경우

향후 v2 도입은 host와 editor가 같은 release window에서 함께 승격하는 single-version compatibility 가정으로 출발한다. multi-version negotiation은 후속 RM에서 다룬다.

---

## Image Pipeline

모든 입력 경로(file input, drag-and-drop, clipboard paste, `updateImage` command)가 같은 pipeline을 거친다.

**SVG**: inline SVG XML, SVG data URL, SVG로 판정된 HTTP(S) URL은 `sanitizeSvg` + `enhanceBrowserCompatibility`로 정제 → 정제된 SVG source를 pipeline 경계 안에서 보존 → crop/export처럼 픽셀 결과가 필요한 시점에만 출력 목표 크기 기준으로 rasterize. HTTP(S) URL은 `@cp949/web-image-util`의 `fetchImageFormat`으로 응답 MIME과 앞부분 byte를 확인한다. SVG로 판정된 URL은 원본 본문을 SVG data URL로 감싸 같은 `vectorSource` 보존 경로로 합류시킨다. SVG script, event handler, 외부 리소스, `foreignObject`, animation 제거는 inline/data URL/SVG URL sanitize 경로에서 보장한다.

SVG crop은 가능한 한 vectorSource를 유지한다. Fabric SVG parser가 load 직후 root object에 만든 초기 `angle`/`flipX`/`flipY`는 원본 SVG 해석의 baseline으로 저장하고, crop 시 현재 transform과 baseline의 delta만 사용자 편집 transform으로 본다. embedded `<image>`가 있는 SVG도 이 정책을 따른다. `<image>` 존재만으로 PNG fallback하면 crop 후 확대 품질이 떨어지므로 회피책으로 사용하지 않는다.

**JPEG/JPG**: decode 직전 EXIF orientation 정규화 (`createImageBitmap` + canvas 재인코딩, EXIF metadata strip). SVG/PNG/WebP는 정규화 대상이 아니다.

**크기 제한**: 최대 입력 20 MB / 최대 decoded pixel 24 MP. 초과 입력은 자동 downscale 없이 `image_too_large` lifecycle error로 reject한다. export output size는 `setImageMaxLength` 정책이 별도로 담당한다.

이미지 로드 직후는 clean 상태이며, 사용자 편집 이후 dirty가 된다.

---

## Fixture policy

이 repo는 runtime 생성 또는 inline literal을 우선하고, 외부 binary는 명확한 open license가 있을 때만 [`apps/host-test/public/external/`](apps/host-test/public/external/)에 둔다.

fixture의 세 진입점:

- host-test catalog([`apps/host-test/src/fixtures/`](apps/host-test/src/fixtures/)) — host shell이 노출하는 fixture, host-test e2e가 catalog id로 select.
- editor mock-parent builder([`apps/editor/src/mock-parent/MockParentApp.tsx`](apps/editor/src/mock-parent/MockParentApp.tsx)) — host-iframe RPC 회귀 보호용. editor e2e가 `data-testid` button으로 호출 → `controller.invoke("updateImage", ...)`.
- editor e2e file-picker fixture([`apps/editor/tests/e2e/fixtures/`](apps/editor/tests/e2e/fixtures/)) — host RPC를 거치지 않는 사용자 입력 경로(file input/drag-drop) 회귀 보호용. Playwright spec이 `setInputFiles`로 직접 로드하며, 사용자 제공 승인 회귀 fixture(`codiny.svg` 등)가 들어간다. host-test catalog/external 라이선스 절차와 분리된 별도 범주다.

추가 위치/네이밍/라이선스/테스트 연결 정책은 [`FIXTURES.md`](FIXTURES.md)를 따른다.

---

## UI Shell

`ui=standalone | embedded` — URL query로 최초 렌더 전에 결정한다. runtime command가 아니며, header와 host-owned chrome 유무로 인한 layout shift를 피하기 위해서다.

- `standalone`: header, file picker, `취소`/`완료`, footer toolbar 등 standalone chrome 허용. 개발과 수동 테스트용
- `embedded`: host-owned shell 전제. iframe 내부는 canvas, 편집 overlay, crop 진입용 편집 toolbar만 렌더한다. header, file picker, 최종 `완료`/`취소` 같은 host 중복 shell은 렌더하지 않음
