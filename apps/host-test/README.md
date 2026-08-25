# @iframe-image-editor/host-test

Image Editor iframe을 host 입장에서 통합 테스트하기 위한 Vite single-page 앱이다. 실제 상용 host처럼 dialog shell, 외부 action 버튼, iframe stage를 host가 소유하고, editor는 iframe `src` URL로만 삽입된다.

## 역할

- editor iframe과 host shell의 경계를 검증할 수 있는 독립 dev 환경.
- editor 내부 module을 직접 import하지 않고, iframe URL로만 editor를 로드하는 패턴 고정.
- 후속 RM-013~RM-014가 local file flow와 host integration e2e baseline을 얹을 수 있는 최소 골격.

외부 host 통합 가이드의 단일 진입점은 [INTEGRATION.md](../../INTEGRATION.md)다. 이 문서는 host shell 내부 구현을 보여주는 live reference다.

## 로컬 실행

editor와 host-test를 각각 별도 터미널에서 실행한다.

```bash
# editor dev 서버 (포트 3310)
pnpm --filter @iframe-image-editor/editor dev

# host-test dev 서버 (포트 3320)
pnpm --filter @iframe-image-editor/host-test dev
```

브라우저에서 `http://localhost:3320` 을 열면 host shell 안에 editor iframe이 보인다.

## 환경 변수

- `VITE_EDITOR_IFRAME_URL` (선택): editor iframe `src`로 사용할 URL. 미설정 시 `http://localhost:3310/create?ui=embedded` 기본값을 사용한다.
- `.env.example`을 복사해 사용한다.

## Iframe Sandbox 설정 (RM-063)

host shell의 iframe element는 `sandbox="allow-scripts allow-same-origin"` attribute를 사용한다.

```html
<iframe
  src="https://editor.example.com/create?ui=embedded&parentOrigin=https://host.example.com"
  sandbox="allow-scripts allow-same-origin"
/>
```

각 token의 근거:

- `allow-scripts`: iframe 내부 JavaScript 실행에 필수다.
- `allow-same-origin`: 이 token이 없으면 iframe origin이 opaque `null`이 되어 editor의 `document.referrer` 기반 origin 해석과 `postMessage` 검증이 모두 실패한다. RM-063 origin 정책(`parentOrigin` query 또는 referrer fallback)과 양립하려면 반드시 포함해야 한다.

의도적으로 제외하는 token: `allow-top-navigation`, `allow-popups`, `allow-modals`, `allow-forms`, `allow-downloads`.

외부 host 개발자가 editor iframe을 삽입할 때 이 token set을 그대로 복사해 사용할 수 있다. CSP `frame-ancestors`, Permissions-Policy header, 환경별 allowlist는 후속 RM 범위다.

이 sandbox 설정은 `apps/host-test/tests/e2e/host-integration.spec.ts`에서 attribute 단언으로 회귀 보호된다.

## Controller 통합 (RM-011)

host shell은 `@cp949/iframecall/host`의 `useIframeCallController<ImageEditorCommands, ImageEditorNotifications>` hook으로 controller를 만들어 editor iframe과 통신한다. `src/useImageEditorController.ts`가 hook을 직접 호출하면서 Image Editor public protocol 타입, iframe URL origin 해석, 구독 후 iframe navigation 정책, lifecycle 상태(`status`/`terminationError`/`readyError`) 노출을 한 곳에서 책임진다. 페이지 컴포넌트는 이 wrapper가 돌려준 lifecycle 상태와 controller handle을 사용한다.

- `targetOrigin`은 `VITE_EDITOR_IFRAME_URL`의 origin에서 추출하고, 파싱이 실패하면 기본 URL의 origin으로 보수적으로 떨어진다. wildcard `*`나 빈 origin은 사용하지 않는다. 이 origin은 `iframeUrl`의 URL object에서 직접 추출되며, 잘못된 URL이면 기본 fallback URL의 origin으로 대체된다.
- public protocol 타입은 `src/imageEditorProtocol.ts`에 host 시점으로 별도 정의한다. editor 내부 모듈을 import하지 않으므로 wire shape mismatch는 typecheck 또는 런타임 에러로 드러난다.
- host UI에서 사용하는 command는 `controller.invoke("updateImage", [image])`와 `controller.invoke("requestImageResult", [])` 두 개다. 각각 "Load selected fixture" 버튼과 외부 "Apply" 버튼에 연결되어 있다.
- `Load selected fixture` 버튼이 사용하는 입력은 `src/fixtures/catalog.ts`의 fixture catalog에서 가져온다. fixture selector에서 선택한 항목을 `src/fixtures/resolveFixtureImage.ts`가 `updateImage` 인자로 쓸 이미지 source 문자열로 변환해 command에 전달한다. RM-011의 단일 demo image는 fixture catalog의 `basic-png` 항목으로 흡수되었다.
- 외부 Apply 버튼은 `stateChanged.canApply`가 true이고 `isLoading`이 false이며 host-side 입력 컨텍스트(현재 fixture 또는 local image)가 성공한 경우에만 활성화된다. host-test source는 editor 내부 모듈을 import하지 않고 wire 타입과 `stateChanged` notify 구독만으로 이 활성화 조건(`canRunCommand && hasCurrentSuccessfulInput && stateChanged.canApply===true && stateChanged.isLoading===false`)을 계산한다 (RM-060). 클릭 시 `requestImageResult` response의 width/height/mimeType/value preview/length를 image result 패널에 표시한다.
- RM-061에서 image result 패널 표시 정책을 확정했다. `image-result-meta`는 source(`response`/`notification`), width, height, mimeType, value preview, value length, received timestamp 7 항목만 텍스트로 노출한다. 패널 상단 상태 라벨은 같은 source를 사용자용 문구(`command response`/`iframe notification`)로 보여 준다. `rawValue` data URL은 `image-result-preview` `<img>`의 `src`로만 사용하고, 화면 텍스트·console·log 어디에도 본문 전체가 흘러나가지 않는다. response 경로는 직전 성공 fixture를 `image-result-fixture`로, 직전 성공 local 입력을 `image-result-local`로 함께 표시해 host가 어떤 입력의 결과인지 decode 없이 추적할 수 있다. notification 경로는 같은 mapping을 재사용하며 입력 context 슬롯이 비어 있을 수 있다. 결과 metadata는 export 결과 크기를 그대로 보고하며 입력 원본 intrinsic size와 다를 수 있다.
- editor state 패널의 `mode`/`hasImage`/`isDirty`/`isLoading`/`canApply`/`canCancelCrop`/`errorCode`는 RM-060 `stateChanged` notify의 원본 값을 그대로 표시한다. host-test는 이 7개 field 외의 editor 내부 상태를 관찰하지 않는다.
- iframe이 push하는 `imageResult` notification 결과도 같은 패널에 표시되며, `source` 값(`response`/`notification`)과 패널 상단 사용자용 라벨로 command response인지 iframe notification인지 구분한다.
- `stateChanged`와 `imageResult`은 전용 패널을 가지고, `error`와 `cancel` notification은 notification log 패널에 함께 표시된다. error notification과 command failure는 `src/formatHostError.ts`의 helper로 code/message만 추출해 보여주고, raw payload나 data URL 본문은 화면/콘솔에 흘리지 않는다.
- 외부 Cancel 버튼은 `controller.invoke("cancel", [])`로 host → iframe cancel command를 보내고, iframe이 보낸 `cancel` notification은 같은 패널의 `last-cancel` 라인에서 따로 따라간다. ready 상태와 in-flight 상태에 맞춰 활성/비활성된다.

### Lifecycle Terminated 표시 (RM-064)

Host shell은 controller lifecycle terminated 진입 시 `controller 종료` 라벨과 `formatLifecycleErrorDetail`(`src/hostShellCapabilities.ts`)이 만든 `version_mismatch / <message>` 짧은 라인을 lifecycle 패널에 표시한다. 동시에 `canRunCommand`/`canApply`/`canLoadFixture`/`canLoadLocalImage`가 모두 false가 되어 외부 Apply/load 버튼이 비활성화된다.

외부 host 통합 개발자가 같은 표시를 재현하려면 다음을 참고한다.

- `src/useImageEditorController.ts`: `useIframeCallController` hook을 호출하고 lifecycle 상태(`status`, `terminationError`, `readyError`)를 React 상태로 노출하는 단일 위치
- `src/hostShellCapabilities.ts`: `formatLifecycleErrorDetail`이 lifecycle error를 `code / message` 짧은 라인으로 변환하는 위치
- `src/hostShellTypes.ts`: lifecycle status별 한국어 라벨(`terminated: "controller 종료"`)

`version_mismatch` lifecycle terminated 표면은 `tests/unit/useHostTestShell.test.tsx`에 단위 테스트로 잠겨 있다.

## Import 경계 원칙

이 앱은 editor 내부 구현이 아니라 iframe URL과 host-side public protocol만 경계로 삼는다. 다음 import는 host app source에서 금지된다.

- `@cp949/iframecall/iframe`
- `@iframe-image-editor/editor`
- `apps/editor/...`
- editor 내부 `src/protocol/*`
- `imageEditorIframecallAdapter` 등 editor protocol adapter

iframe 통신을 추가할 때는 `@cp949/iframecall/host` entrypoint만 사용한다.

정적으로 검증하려면 다음 명령을 실행한다.

```bash
rg '@cp949/iframecall/iframe|@iframe-image-editor/editor|apps/editor|src/protocol|imageEditorIframecallAdapter' apps/host-test/app apps/host-test/src apps/host-test/tests -g '*.ts' -g '*.tsx' -g '*.js'
```

host app source와 e2e spec 기준으로 결과가 비어 있어야 한다. README의 설명 문구와 `playwright.config.ts`의 dev server command 문자열은 위 source-only 경계 검사에서 제외된다.

## Fixture catalog (RM-012)

host shell은 단일 demo image 버튼 대신 fixture selector를 통해 PNG, SVG, 큰 이미지, 깨진 이미지, EXIF JPEG를 골라 `updateImage` command에 전달한다.

fixture 추가 위치/네이밍/라이선스/테스트 연결 정책은 [FIXTURES.md](../../FIXTURES.md)를 따른다. 이 절은 현재 catalog snapshot이다.

외부 공개 자산은 [public/external/](public/external/)에 두고 같은 디렉터리 [SOURCES.md](public/external/SOURCES.md)에 라이선스를 보존한다. catalog는 `loadBundledImageAsDataUrl("/external/...")`로 same-origin fetch한다.

UI 사용법:

- `fixture` select에서 항목을 고른 다음 `Load selected fixture` 버튼을 누른다.
- 선택한 fixture 메타와 load 결과는 `last-fixture-summary` 패널에서 확인한다.
- 정상 fixture는 `stateChanged.canApply`가 true가 된 시점에 외부 Apply 버튼이 활성화된다. Apply는 `requestImageResult`로 export metadata를 받아 image result 패널에 표시한다.

| id | label | category | expected | source policy | notes / known limitation |
| --- | --- | --- | --- | --- | --- |
| `basic-png` | Basic PNG (8x8) | basic | load-success | dataUrl | RM-011 smoke와 동일한 8x8 단색 PNG. 정상 load 기준 fixture. |
| `transparent-png` | Transparent PNG (4x4) | transparent | load-success | dataUrl | alpha channel 픽셀이 섞인 작은 PNG. editor의 alpha 처리 smoke 입력. |
| `simple-svg` | Simple SVG (32x32) | vector | load-success | svgText | script 없는 정적 SVG. RM-041 sanitize / RM-042 late rasterize 정책 적용 후에도 정상 load fixture로 유지되며, 외부 Apply export는 `imageMaxLength` 기반 출력 크기로 PNG가 만들어진다. |
| `unsafe-svg` | Unsafe SVG (sanitize 후 load) | vector | load-success | svgText | script/event handler/foreignObject/외부 reference가 섞인 SVG. RM-041 wrapper가 위험 요소만 제거하고 load-success로 이어지며, RM-042 late rasterize도 정제된 source 기준으로 동작한다. |
| `large-generated-png` | Large generated PNG (1024x1024) | large | load-success | generated | canvas 그라데이션으로 host에서 런타임 생성한다. base64 literal을 커밋하지 않기 위한 설계이며, RM-044 정책의 20 MB byte/24 MP pixel 제한 안쪽이라 정상 large fixture로 유지된다. |
| `too-large-generated-png` | Too large generated PNG (6000x4001) | large | load-failure | generated | canvas 그라데이션 6000×4001(24,006,000 px)을 host에서 런타임 생성한다. RM-044 pixel 제한(24MP)을 한 줄만 초과하는 회귀 입력이다. RM-062에서 `last-command` 실패, `last-error`, `editor-state.errorCode=image_too_large`, external Apply disabled, `image-result-meta` 부재가 모두 같은 시점에 관찰됨을 host 단위/e2e로 잠갔다. |
| `broken-image` | Broken image (invalid PNG) | broken | load-failure | broken | 의도된 실패 입력. RM-062에서 `image_decode_failed` 단일 lifecycle code로 잠갔다. host UI에서는 `last-command` 실패와 `last-error`에 같은 코드가 함께 노출되며, raw payload/data URL 본문은 양쪽 모두에 흘리지 않는다. |
| `broken-svg` | Broken SVG (XML parse 실패) | broken | load-failure | svgText | RM-041 SVG preprocess XML parse 실패는 RM-062 정책에 따라 단일 `image_decode_failed`로 통일된다. `unsafe_svg`/`svg_preprocess_failed` 같은 세분화 code는 노출하지 않는다. |
| `exif-orientation-1-jpeg` | EXIF orientation 1 JPEG (identity) | exif | load-success | generated builder | RM-080 추가. stored 120x80, displayed 120x80. identity (no-op). |
| `exif-orientation-2-jpeg` | EXIF orientation 2 JPEG (flip horizontal) | exif | load-success | generated builder | RM-080 추가. stored 120x80, displayed 120x80. |
| `exif-orientation-3-jpeg` | EXIF orientation 3 JPEG (rotate 180°) | exif | load-success | generated builder | RM-080 추가. stored 120x80, displayed 120x80. |
| `exif-orientation-4-jpeg` | EXIF orientation 4 JPEG (flip vertical) | exif | load-success | generated builder | RM-080 추가. stored 120x80, displayed 120x80. |
| `exif-orientation-5-jpeg` | EXIF orientation 5 JPEG (transpose) | exif | load-success | generated builder | RM-080 추가. stored 120x80, displayed 80x120. swap 동작. |
| `exif-orientation-6-jpeg` | EXIF orientation 6 JPEG (정규화 후 load) | exif | load-success | generated | host-test의 `createExifOrientation6Jpeg.ts` builder가 stored 120x80 JPEG에 orientation 6 EXIF를 끼워 만든다. RM-043 EXIF 정규화로 보이는 방향(80x120)으로 load되며, 외부 Apply 결과 metadata도 정규화된 80x120을 보고한다. |
| `exif-orientation-7-jpeg` | EXIF orientation 7 JPEG (transverse) | exif | load-success | generated builder | RM-080 추가. stored 120x80, displayed 80x120. swap 동작. |
| `exif-orientation-8-jpeg` | EXIF orientation 8 JPEG (rotate 90° CCW) | exif | load-success | generated builder | RM-080 추가. stored 120x80, displayed 80x120. swap 동작. |
| `external-wmc-photo-jpeg` | External WMC CC0 photo (JPEG) | basic | load-success | bundled (public/external) | RM-080 도입. WMC CC0 사진. 라이선스: [external/SOURCES.md](public/external/SOURCES.md). |
| `external-wmc-svg` | External WMC CC0 SVG | vector | load-success | bundled (public/external) | RM-080 도입. WMC CC0 SVG. base64 SVG data URL이 svgPreprocess base64 분기 → sanitize/compat까지 정상 통과한다. 라이선스: [external/SOURCES.md](public/external/SOURCES.md). |

표의 source policy 컬럼은 `src/fixtures/types.ts`의 `FixtureSource.kind`와 1:1 매칭된다. data URL 본문은 본 README와 host UI 어디에도 노출하지 않는다. fixture가 추가/변경되면 이 표와 `FIXTURE_CATALOG`을 함께 갱신한다.

EXIF orientation JPEG fixture는 RM-043에서 실제 builder와 e2e가 연결되었다. host-test 안에서 builder를 직접 두는 이유는 위 "Import 경계 원칙"에 따라 mock-parent의 동등 builder를 import할 수 없기 때문이며, 두 builder는 stored 120x80 4분할 색 패턴 + orientation 6 APP1 segment를 동일하게 구성한다.

**RM-080**: EXIF orientation 1–8 풀세트(1–4 non-swap, 5/6/7/8 swap) + 외부 공개 fixture 첫 사례(WMC CC0 사진/SVG) 도입. `createExifOrientationJpegDataUrl(orientation)` builder 일반화로 외부 의존 0. 외부 자산은 `public/external/`에 두고 `loadBundledImageAsDataUrl("/external/...")`로 fetch하므로 webpack/Turbopack 추가 설정이 필요 없다. 라이선스 evidence는 `public/external/SOURCES.md`에 보존.

`public/external/` 추가/변경 시 SOURCES.md 항목과 FIXTURES.md 절차를 함께 갱신한다.

## Local image input (RM-013)

host shell은 fixture catalog 외에도 사용자 로컬 이미지를 file picker와 drag-and-drop으로 받아 같은 `updateImage` command 흐름에 태운다. 입력 변환은 `apps/host-test/src/localImages/`의 `readLocalImageFile(file, source)` helper가 host-side guard와 data URL 변환을 책임지고, helper의 dataUrl은 page 컴포넌트가 controller.invoke 직전 지역 변수로만 사용하고 폐기한다. editor 자체의 `updateImage`는 data URL, SVG XML, HTTP(S) 절대 URL만 public contract로 받는다. 상대 URL/path와 로컬 파일 경로는 지원하지 않으므로 host에서 data URL로 변환해 전달한다. summary(fileName/source/mimeType/byteSize/loadedAt/status/errorSummary)만 host UI state와 패널에 보관하므로 data URL 본문은 화면이나 console에 노출되지 않는다.

### File picker

- 외부 action 영역 안의 `data-testid="local-file-input"` `<input type="file" accept="image/*">`에서 파일을 선택한다.
- 정상 이미지는 `controller.invoke("updateImage", [dataUrl])`로 editor에 전달되고 `last-local-image-summary` 패널에 fileName, source, mimeType, byteSize, load 결과(`local-image-outcome`), 받은 시각이 표시된다.
- ready 전, command in-flight, terminated/failed 상태에서는 picker가 비활성된다.
- 같은 파일을 다시 선택해도 `onChange`가 다시 발생하도록 `input.value`를 매번 reset한다.
- file picker로 새 입력이 들어오면 fixture flow의 stale fixture context와 drag-drop 안내 슬롯은 자동으로 정리된다.

### Drag and drop

- 외부 action 영역 안 file picker 아래의 `data-testid="local-drop-zone"` 영역에 이미지 파일을 끌어다 놓는다.
- `dragenter`/`dragover`/`dragleave`/`drop` 모두 브라우저 기본 navigation을 막아 이미지가 새 탭으로 열리지 않게 한다.
- drop 성공/실패 모두 file picker와 같은 `last-local-image-summary` 패널과 `image-result-panel`을 공유하고, summary의 `source` 필드만 `drag-drop`으로 갱신된다.
- 다중 파일 drop은 첫 번째 파일만 처리하고, `data-testid="local-drop-note"` 슬롯에 한국어 안내를 남긴다.
- 빈 drop, non-file item, directory drop은 editor로 보내지 않고 같은 안내 슬롯에 host-visible 메시지를 표시한다.
- drag-drop으로 새 입력이 처리되면 fixture flow의 stale 결과와 같이 file picker 잔여 상태도 정리된다.

### 경계 입력 처리

- non-image MIME 또는 이미지 후보가 아닌 확장자: `readLocalImageFile`이 host-side에서 거절한다. `application/octet-stream` + image 확장자(png/jpg/jpeg/webp/gif/svg/avif) 조합은 화이트리스트로 통과한다.
- 빈 파일(byteSize 0): host-side에서 거절.
- FileReader 오류/abort/비-string 결과: host-side에서 거절.
- 위 거절은 editor로 데이터를 보내지 않고 `last-local-image-summary`와 `last-command`에 짧은 한국어 메시지로 노출된다. editor decode/sanitize 정책과 분리된 host-only guard다.

### Image pipeline 정책 진행 상황

host-test는 obvious non-image만 host-side에서 거절하고, editor로 전달된 image 후보의 decode/error mapping은 editor `apps/editor/src/image/imagePipeline.ts` adapter가 담당한다. broken image fixture는 editor pipeline을 통해 `image_decode_failed` notify와 command failure를 만들고, host-test는 그 결과를 fixture flow와 동일한 `last-command`/`editor-state.errorCode`/`last-error` 경로로 노출한다. RM-044에서 `too-large-generated-png` fixture와 `image_too_large` 거절 경로를 같은 host UI 채널로 회귀 보호하도록 추가했다.

- image decode/error mapping 경계: RM-040 완료 (`apps/editor/src/image/imagePipeline.ts`)
- SVG sanitize/compat 전처리: RM-041 완료 (`apps/editor/src/image/svgPreprocess.ts`)
- SVG late rasterize: RM-042 완료 (`apps/editor/src/image/svgRasterize.ts` + Fabric adapter `exportFabricCanvasRegionWithSvgRaster`). 정제된 SVG source는 load 이후에도 `ImageRequest.vectorSource`와 Fabric image `data`에 보존되고, crop/export 시점에 `imageMaxLength` 기반 출력 크기로 PNG가 만들어진다.
- EXIF orientation 보정: RM-043 완료 (`@repo/exif-orientation` + image pipeline JPEG/JPG 분기). JPEG/JPG 입력만 decode 전에 EXIF orientation을 정규화해 보이는 방향으로 픽셀을 다시 그리고, EXIF metadata는 canvas 재인코딩으로 strip된다. 실패 시 단일 `image_decode_failed`로 매핑된다. editor 쪽 pipeline은 package helper만 호출하며 APP1/TIFF/IFD byte parsing 세부사항은 내부 package에 격리한다.
- image size 한계: RM-044 완료 (`apps/editor/src/image/imageSizePolicy.ts`). 입력 byte 20 MB·decoded pixel 24 MP 상한을 정의하고 초과 입력은 자동 downscale 없이 단일 `image_too_large` lifecycle error로 거절한다. file 입력은 FileReader 호출 전에, data URL 입력은 base64/URL-encoded payload byte 추정으로 decode 전에 byte 검사가 끝나며, pixel 검사는 SVG sanitize와 JPEG EXIF 정규화 이후 실제 decode 결과 기준으로 수행된다. host는 `error` notify·`stateChanged.errorCode`·command response error 세 채널 모두에서 같은 code를 관찰한다. export 결과 크기 제한은 기존 `imageMaxLength` 정책이 담당한다.
- paste replace: RM-045 완료 (`apps/editor/src/editor/clipboardPaste.ts` helper + `apps/editor/src/editor/EditorShell.tsx` 전역 window paste listener). paste는 file input과 같은 image pipeline을 거쳐 SVG sanitize·EXIF orientation·size limit·decode/error mapping을 공유하고, host UI에 노출되는 거절 채널도 file input과 동일하게 `image_too_large`/`image_decode_failed`/`invalid_image`다. host-test는 별도 paste UI를 노출하지 않으므로 paste 동작 자체는 editor iframe focus 기반 browser paste event 위에서 editor e2e(`apps/editor/tests/e2e/rm045-paste-replace.spec.ts`)가 회귀를 보호한다.
- error notify와 serialized error 정책: RM-062 완료. host-test는 lifecycle/state surface(`error` notify, `stateChanged.errorCode`)와 command response error를 같은 `SerializedIframeCallError` code 체계로 관찰한다. lifecycle code는 `invalid_image`/`image_decode_failed`/`image_too_large`/`export_failed` 4종이고, response 전용 code는 `invalid_args`/`not_applicable` 2종이다. `unsupported_format`은 public code가 아니며 알 수 없는 미디어 타입은 `image_decode_failed`로 통일된다. broken/too-large fixture 실패는 `last-command` 실패, `last-error`, `editor-state.errorCode`, external Apply disabled, `image-result-meta` 부재로 host UI에서 함께 관찰되고, raw payload/data URL 본문은 어떤 표면에도 노출되지 않는다(value preview 200자 이하, panel innerText에서 stack trace/base64 본문 부재). 정상 fixture를 다시 load하면 다음 `stateChanged`에서 `editor-state.errorCode=null`, `last-error` 없음, external Apply enabled로 복구된다.

host-test는 사용자 입력을 그대로 editor pipeline에 위임하고, fixture flow와 동일한 error notification/`stateChanged.errorCode`/command failure 경로로 사용자에게 결과를 노출한다.

## E2E baseline (RM-014)

host shell의 controller lifecycle, fixture flow, local file picker, drag-drop 입력은 RM-014에서 Playwright Chromium baseline으로 자동화되었다. e2e는 `apps/host-test/tests/e2e/host-integration.spec.ts` 한 파일에 모이고, `apps/host-test/playwright.config.ts`가 editor dev 서버(3310)와 host-test dev 서버(3320)를 동시에 띄운 뒤 host shell만 navigate해 검증한다. host-test source는 editor 내부 모듈을 import하지 않고 iframe URL과 host-side public protocol만 경계로 삼는다는 원칙은 e2e source에도 그대로 적용된다.

### 실행 명령

```bash
# host-test e2e만 실행 (chromium baseline)
pnpm --filter @iframe-image-editor/host-test test:e2e --project=chromium

# workspace 전체 e2e를 editor 후 host-test 순서로 실행
pnpm test:e2e
```

두 Playwright suite가 editor strict port 3310을 공유하므로 루트 `test:e2e` script는 editor package matrix가 끝난 뒤 host-test package matrix를 실행한다.

### pnpm `--` 사용 주의

`pnpm --filter <pkg> <script> -- --project=chromium`처럼 `--`를 두 번 쓰면 pnpm이 `--`를 자식 process에 그대로 넘겨 playwright가 인자를 인식하지 못한다. `pnpm --filter @iframe-image-editor/host-test test:e2e --project=chromium`처럼 단일 `--` 없이 옵션을 그대로 붙이는 형태가 정답이다.

### 자동으로 띄우는 dev 서버

- editor dev server `http://localhost:3310` (`pnpm --filter @iframe-image-editor/editor dev`).
- host-test dev server `http://localhost:3320` (`pnpm --filter @iframe-image-editor/host-test dev`).
- dev 모드는 두 서버 모두 `reuseExistingServer: true`라 사람이 이미 띄워 둔 서버를 재사용한다. production preview smoke는 둘 다 `false`로 고정해 기존 dev 서버를 산출물 검증으로 오인하지 않는다.
- 환경 변수 `VITE_EDITOR_IFRAME_URL` 미설정 시 host shell은 `http://localhost:3310/create?ui=embedded`를 iframe `src`로 사용한다.

### Chromium baseline 범위

RM-014 baseline은 데스크톱 Chromium에서 host integration 14 test를 회귀 보호했다. 현재 host integration spec은 SVG result 검증을 포함해 16 test이며, RM-081의 `webkit`/`mobile`/`mobile-webkit`까지 포함한 cross-browser baseline은 2026-08-25에 64 passed / 0 skipped로 재측정했다(아래 "Cross-browser CI matrix (RM-081)" 절 참조). Firefox는 본 매트릭스 범위 밖이며 후속 RM에서 다룬다.

### Playwright browser 사전 설치

fresh worktree나 CI에서는 Playwright browser binary가 캐시에 없다. e2e 실행 전에 한 번 다음 명령으로 설치한다.

```bash
pnpm exec playwright install chromium webkit
```

Mobile project는 별도 binary가 아니라 desktop binary의 device emulation이므로 추가 설치가 필요 없다.

### 자동화된 검증 항목 (Chromium e2e가 회귀 보호)

- controller ready handshake: host shell이 editor iframe을 띄우고 ready notify까지 안정화되는지.
- Basic PNG fixture load → `updateImage` command 성공 → `stateChanged.canApply=true` → 외부 Apply → `requestImageResult` response의 metadata 일치. RM-061 e2e에서는 fixture context가 결과 entry와 함께 표시되고, metadata width/height가 preview decoded PNG natural size와 동일한 8x8임을 단언한다.
- SVG fixture external Apply → SVG 응답 가능 상태에서 `requestImageResult` response의 `mimeType=image/svg+xml` metadata와 SVG data URL preview를 표시한다.
- metadata `width/height/mimeType`이 decoded PNG natural size와 일치. local file picker 정상 PNG 흐름도 같은 단언으로 1x1 metadata와 decoded preview 1x1 natural size 일치를 회귀 보호한다.
- data URL 본문이 화면/log에 길게 노출되지 않는다는 보안 규약 (value preview 200자 이하, panel innerText 안의 base64 본문 100자 미만).
- Broken fixture(invalid PNG) load 시 host-visible 실패 표면 (`last-command` 실패, `last-fixture-outcome` 실패, `editor-state.errorCode`, `last-error` 4개 중 ≥1개) + 정상 fixture 재load 시 `last-error` reset.
- Local file picker 정상 PNG → `last-local-image-summary` 채워짐 → 외부 Apply → `image-result-local` 컨텍스트 + `image-result-meta` + `image-result-preview`.
- Local file picker 비이미지(`.txt`) → host-side guard 거절, editor command 실패 기록, `image-result-meta` count=0.
- Drag-drop 정상 PNG → `last-local-image-summary.source=drag-drop` + 외부 Apply 활성화.
- External Cancel 버튼이 ready 상태에서 활성화되고, 클릭 시 `cancel` command success와 `cancel` notification이 함께 관찰되며 controller status가 `ready 완료`를 유지한다 (image result panel이 새로 생기지 않음).
- RM-060 state notify dependency: 첫 진입 baseline에서 `editor-state`가 `canApply=false`/`isLoading=false`/`errorCode=null`로 표시되고 `external-apply`가 disabled로 시작하는지, broken fixture 실패 후 정상 fixture 재load가 stale 실패를 가리지 않는지, too-large fixture 실패 직후 `editor-state.errorCode=image_too_large`와 disabled Apply가 함께 유지되는지, 정상 fixture 재load 후 `editor-state.errorCode=null`/`canApply=true` notify가 도착해 `external-apply`가 다시 enabled로 회복되는지 검증한다.

### 수동 잔여 검증 (e2e baseline 범위 밖)

아래 항목은 정책 미확정 또는 spec 범위 밖이어서 자동화에서 제외했다. 회귀 점검이 필요하면 아래 `## 수동 smoke 절차`의 해당 항목을 따라 직접 확인한다.

- SVG load/result 동작: SVG fixture load와 SVG-safe external Apply result는 host-test e2e가 보호한다. 복잡한 SVG crop 품질은 editor sanitize/vector crop pipeline 기준으로 별도 확인한다.
- Large fixture stress (1024x1024)의 `editor-state.isLoading→hasImage` 전이 관찰.
- EXIF orientation JPEG의 host UI 표면(metadata 80×120 정규화)은 RM-043 editor e2e(`apps/editor/tests/e2e/rm043-exif-orientation.spec.ts`)가 정규화 동작 자체를 회귀 보호하고, host-test에서는 수동 smoke로만 추가 점검한다.
- Drag-drop 다중 파일/non-file/directory/empty drop 안내.
- 큰 이미지(MB 단위)의 정상 위임.

## 수동 smoke 절차

정상 fixture load + Apply, broken fixture, local picker(정상/비이미지), drag-drop(정상)은 RM-014 e2e가 회귀 보호한다. 아래 수동 smoke 절차는 e2e가 다루지 않는 항목(SVG/large/EXIF/drop 경계 입력/큰 파일)을 중심으로 남겨 둔다. 각 절차는 `pnpm --filter @iframe-image-editor/editor dev`와 `pnpm --filter @iframe-image-editor/host-test dev`를 모두 띄운 상태에서 진행한다.

1. 정상 PNG load + export
   - selector에서 `Basic PNG (8x8)` 또는 `Transparent PNG (4x4)`를 선택한다.
   - `Load selected fixture`를 누르고 `last-fixture-summary` 패널이 `성공 · Apply로 export metadata 확인 가능`으로 갱신되는지 확인한다.
   - iframe 안에서 rotate/crop/scale 도구로 편집을 수행한다.
   - iframe 내부 canvas에서 wheel/trackpad scroll로 표시 배율을 키워본 뒤 외부 Apply 결과 PNG width/height가 zoom 전과 같은지 확인한다 (RM-024 wheel zoom은 viewport display transform이라 export 크기를 바꾸지 않는다).
   - 편집 화면에서 image size overlay가 우측 상단에 보이고, Crop 모드로 들어가면 crop 결과 크기 overlay가 crop rect 상단 근처에 붙어 보이는지 확인한다. 위쪽 공간이 부족하면 rect 안쪽 상단으로 내려올 수 있으며, wheel zoom으로 표시 배율을 바꿔도 두 overlay 값은 유지되어야 한다 (RM-025 size overlay 계약, edit/export 좌표계 기준).
   - 같은 zoom 상태에서 iframe 안의 Crop 버튼을 직접 눌러 crop 모드로 들어간 직후 crop rect와 control point가 iframe viewport 안에 보이는지 눈으로 확인한다 (RM-024A initial visibility 계약). host-test 자동화는 host → iframe public protocol 에 crop 진입 command 가 없어 이 진입 직후 상태를 검증할 수 없으므로, 이 단계는 사용자 수동 확인으로만 보호되고 editor 내부 e2e (`apps/editor/tests/e2e/create.spec.ts`) 가 회귀 보호한다.
   - 같은 crop 모드에서 브라우저 devtools 의 device toolbar 또는 좁은 창으로 모바일 viewport 를 흉내 낸 뒤, corner / edge handle 을 손가락 또는 mouse drag 로 잡아 resize 가 시작되는지 확인한다. 보이는 ring 은 작아도 hit 영역(36px mouse / 44px touch)이 분리되어 있어 ring 밖 살짝 떨어진 지점에서도 잡힌다 (RM-026 hit/visual 분리). host-test app 은 editor 내부 module 을 import 하지 않으므로 이 항목도 RM-026 자동 회귀는 editor 내부 e2e (`apps/editor/tests/e2e/create.spec.ts`) 가 담당하고 host-test 는 수동 smoke 로만 보강한다.
   - 외부 Apply 버튼이 활성화되면 누른다.
   - image result 패널에 width/height/mimeType/value preview/length가 채워지고 작은 preview `<img>`가 표시되는지 확인한다.
2. SVG load
   - selector에서 `Simple SVG (32x32)`를 선택한다.
   - Load 후 `last-fixture-summary`가 `load-success` 라벨로 채워지는지 확인한다. RM-041 sanitize/compat 적용 후에도 정상 fixture로 유지된다.
   - selector에서 `Unsafe SVG (sanitize 후 load)`를 선택해 Load한다. script/event/외부 reference가 wrapper에서 제거된 뒤 동일하게 `load-success`가 되어야 한다.
   - selector에서 `Broken SVG (XML parse 실패)`를 선택해 Load한다. `last-command`가 실패로 표시되고, `editor-state.errorCode` 또는 `last-error`에 `image_decode_failed`가 남는지 확인한다.
   - SVG-safe external Apply 결과는 host-test e2e가 `mimeType=image/svg+xml` metadata와 SVG data URL preview로 회귀 보호한다. PNG fallback 품질 확인은 mock-parent `command-set-max-length-512` + `command-update-tiny-svg` + Apply 시 `imageMaxLength` 기반 long-edge 512 PNG가 만들어지는 RM-042 e2e(`apps/editor/tests/e2e/rm042-svg-late-rasterize.spec.ts`)가 담당한다.
3. Large fixture stress (정상 large + RM-044 초과 large)
   - 정상 large fixture: selector에서 `Large generated PNG (1024x1024)`를 선택해 Load한 뒤 `editor state` 패널에서 `isLoading` → `hasImage` 전이를 확인한다. 외부 Apply 결과 metadata와 preview가 정상으로 표시되어야 한다 (RM-044 byte/pixel 상한 안쪽 입력).
   - RM-044 초과 large fixture: selector에서 `Too large generated PNG (6000x4001)`를 선택해 Load한다. `image-result-meta`가 새로 생기지 않고, `last-command` / `last-fixture-outcome` / `editor-state.errorCode` / `last-error` 중 적어도 하나에 `image_too_large` 코드 문자열이 보이는지 확인한다. RM-044 정책상 자동 downscale은 일어나지 않는다.
   - 복구 확인: 그 상태에서 `Basic PNG (8x8)` 같은 정상 fixture를 다시 Load하면 다음 `stateChanged`에서 `editor-state.errorCode`가 reset되고 외부 Apply가 다시 활성화되는지 확인한다.
4. Broken fixture error flow
   - selector에서 `Broken image (invalid PNG)`를 선택한다.
   - Load 후 다음 중 하나가 host UI에 남는지 확인한다.
     - `last-command` 라인이 `실패` 상태로 표시되고 `last-fixture-summary`가 `의도된 실패 입력`을 노출한다.
     - 또는 `editor state` 패널의 `errorCode`가 채워지고 `notification log`의 `last error`가 갱신된다.
5. EXIF orientation load/export 확인
   - selector에서 `EXIF orientation 6 JPEG (정규화 후 load)`를 선택한다.
   - `Load selected fixture`를 누르고 `last-fixture-summary`가 `성공 · Apply로 export metadata 확인 가능`으로 갱신되는지 확인한다.
   - iframe 안의 image 표시가 stored 120x80이 아니라 정규화된 80x120 방향으로 세로로 보이는지 확인한다. RM-043 EXIF 정규화가 적용되지 않으면 이미지가 누운 방향으로 들어온다.
   - 외부 Apply 버튼이 활성화되면 누른 뒤, `image-result-meta`의 width/height가 80x120으로 채워지고 작은 preview에서 빨강이 우상, 파랑이 우하, 검정이 좌상에 보이는지 확인한다.
6. Local file picker 정상 PNG/JPEG load
   - 로컬 PNG/JPEG 파일을 `local-file-input`에서 선택한다.
   - `last-local-image-summary` 패널의 fileName/source(`file-picker`)/mimeType/byteSize/load 결과(`local-image-outcome`)/received 시각이 채워지는지 확인한다.
   - iframe 안에서 편집 후 외부 Apply를 눌러 `image-result-panel`에 width/height/mimeType/value preview/length가 표시되는지 확인한다.
   - 같은 파일을 두 번째로 선택해도 `onChange`가 다시 발생해 load가 반복되는지 확인한다.
7. Local SVG load (RM-041/RM-042 정책 한정)
   - 로컬 SVG 파일을 picker로 선택한다.
   - host-side guard는 통과하고 editor로 위임되며, editor sanitize/late-rasterize pipeline을 거친 뒤 결과 표면이 정상 PNG/JPEG 흐름과 같은 방식으로 갱신되는지 확인한다.
8. Drag and drop 정상 흐름
   - 이미지 파일을 `local-drop-zone`에 dragover하면 시각 강조가 적용되는지 확인한다.
   - drop 후 `last-local-image-summary`의 source가 `drag-drop`으로 갱신되고, 그 외 흐름은 file picker와 동일한지 확인한다.
   - drop 후 file picker로 다른 이미지를 선택했을 때 이전 drop 안내(`local-drop-note`)가 자동으로 사라지는지 확인한다.
9. Drag-drop 경계 입력
   - 이미지 파일 여러 개를 동시에 drop했을 때 첫 번째 파일만 처리되고 `local-drop-note`에 안내가 남는지 확인한다.
   - 텍스트만 drag한 경우와 directory drop의 경우, editor로 데이터가 가지 않고 같은 슬롯에 안내가 표시되는지 확인한다.
10. Non-image / 깨진 파일 거절
    - `.txt`, `.pdf` 같은 non-image 파일을 picker와 drop zone에 각각 넣었을 때 `last-command`가 실패로 남고 editor로 데이터가 가지 않는지 확인한다.
    - 0-byte 빈 파일을 picker/drop에 넣었을 때 같은 거절이 발생하는지 확인한다.
    - 큰 이미지(예: 수 MB 이상의 PNG/JPEG)를 picker/drop에 넣어 host-side guard는 통과하고 editor로 위임되는 것을 확인한다. RM-044 정책상 입력 byte 20 MB 또는 decoded pixel 24 MP를 넘으면 editor가 `image_too_large`로 거절해 `last-command`/`editor-state.errorCode`/`last-error`에 코드가 노출된다.
11. External Cancel command + notify
    - host shell이 ready 상태(controller-status `ready 완료`)에 진입할 때까지 기다린다.
    - 외부 Cancel 버튼을 누른다.
    - `last-command` 라인이 `마지막 command: cancel / 성공`으로 갱신되는지 확인한다.
    - notification log 패널의 `last-cancel` 라인이 `없음`에서 timestamp 값으로 바뀌는지 확인한다.
    - controller status가 그대로 `ready 완료`로 유지되는지 확인한다 (cancel은 terminated를 일으키지 않는다).

## Cross-browser CI matrix (RM-081)

RM-081은 host-test e2e를 `webkit`/`mobile`/`mobile-webkit` project로 확장한다. `apps/host-test/playwright.config.ts`에 `chromium`, `webkit`, `mobile`, `mobile-webkit` 4개 project가 정의되어 있다.

### 실행 명령

```bash
# project 단일 실행
pnpm --filter @iframe-image-editor/host-test test:e2e --project=chromium
pnpm --filter @iframe-image-editor/host-test test:e2e --project=webkit
pnpm --filter @iframe-image-editor/host-test test:e2e --project=mobile
pnpm --filter @iframe-image-editor/host-test test:e2e --project=mobile-webkit

# 전체 project 실행
pnpm --filter @iframe-image-editor/host-test test:e2e
```

### Project × test 매트릭스

| 테스트 | chromium | webkit | mobile | mobile-webkit |
|--------|----------|--------|--------|---------------|
| ready handshake | pass | pass | pass | pass |
| sandbox attribute (RM-063) | pass | pass | pass | pass |
| RM-060 초기 상태 | pass | pass | pass | pass |
| RM-020 embedded shell | pass | pass | pass | pass |
| wheel zoom | pass | pass | pass | pass |
| PNG fixture + Apply | pass | pass | pass | pass |
| SVG fixture + Apply result | pass | pass | pass | pass |
| broken fixture 실패 | pass | pass | pass | pass |
| RM-062 broken fixture 복구 | pass | pass | pass | pass |
| too-large fixture | pass | pass | pass | pass |
| file picker 정상 PNG | pass | pass | pass | pass |
| file picker 비이미지 거절 | pass | pass | pass | pass |
| Cancel 버튼 | pass | pass | pass | pass |
| Cancel 후 ready 유지 | pass | pass | pass | pass |
| drag-drop | pass | pass | pass | pass |

### Skip 카테고리

host-integration spec에는 RM-081 시점에 의도적 skip이 0개였으며, 이후 SVG result 검증이 추가되어 현재 16 test이다. 2026-08-25 전체 매트릭스는 16 test × 4 project = 64 passed / 0 skipped였다. 향후 cross-browser 회귀 발견 시 spec에 `test.skip()`을 추가하고 본 표의 셀을 갱신한다. 카테고리 라벨은 editor README와 일관성을 위해 정의를 남겨두지만 host-test 입장에서는 currently empty이다.

- **(a) production 회귀** — 실제 browser/runtime 차이로 인한 코드 수정이 필요한 케이스. (현재 host-test 해당 없음)
- **(b) helper-spec 좌표** — Playwright helper나 test 작성 방식의 한계. (현재 host-test 해당 없음)
- **(c) device emulation 한계** — OS 수준 동작을 emulation으로 재현 불가한 케이스. (현재 host-test 해당 없음)
- **(d) 후속 RM 위임** — 본 RM 범위 밖으로 명시된 항목. (현재 host-test 해당 없음)

### Host shell import 경계 reminder

host-test source는 editor 내부 모듈을 import해서는 안 된다. e2e 코드 추가 시 아래 명령으로 경계 위반 여부를 검사한다.

```bash
rg --type ts "from ['\"]@iframe-image-editor/editor" apps/host-test/
```

## Embedded shell 책임 경계 (RM-020)

host shell은 RM-020 이후 iframe 내부의 입력 chrome을 중복 구현하지 않는다. 기본 iframe URL은 `http://localhost:3310/create?ui=embedded`이고, editor는 `?ui=embedded`를 받으면 다음 DOM을 렌더하지 않는다.

- top `header`(title, status, Cancel/Done, Select/Clear 등 standalone 액션 묶음)
- create 전용 `#editor-replace-file-picker`와 dropzone `#editor-drop-file-picker`

대신 iframe 내부는 `main[data-ui="embedded"][data-route="create"]`로 시작해 host가 `updateImage`를 보낼 때까지 한국어 안내(`host가 이미지를 보낼 때까지 기다리는 중`)를 노출한다. bottom `footer` toolbar와 `Crop` 진입은 embedded에서도 남으며, 이미지가 들어오면 같은 main 안의 `FabricEditorCanvas`와 crop/rotate 등 편집 도구를 사용할 수 있다. `current-image-metadata` hidden output, `stateChanged`/`ready`/`requestImageResult` 등 protocol 동작은 standalone과 동일하게 유지된다.

host shell 책임 경계는 다음과 같이 정리된다.

- 입력 UI(local file picker, drag-drop zone, fixture selector)와 외부 Apply/Cancel 버튼은 iframe **바깥** host DOM이 소유한다. RM-020 이후 iframe 내부에 입력 UI가 더 이상 없으므로 host의 `local-file-input`/`local-drop-zone`/`external-apply`/`external-cancel`이 단일 채널이다.
- iframe 통신은 `@cp949/iframecall/host` controller 한 채널만 쓴다. host는 `updateImage`로 이미지를 보내고 `requestImageResult`로 결과를 받는다.
- iframe URL은 `?ui=embedded` 쿼리만 다를 뿐 wire contract(command 이름, notification payload, error code)는 standalone과 같다.
- standalone editor가 필요할 때(예: editor 단독 수동 smoke)는 `http://localhost:3310/create` 또는 `http://localhost:3310/edit`로 직접 접근한다. host-test는 이 경로를 iframe `src`로 사용하지 않는다.

E2E는 `apps/host-test/tests/e2e/host-integration.spec.ts`의 RM-020 케이스가 iframe frame locator로 위 DOM 부재 계약을 검증한다.

## 후속 RM 확장 지점

- RM-011: 외부 Apply는 `controller.invoke("requestImageResult", [])`에 연결되었고 `stateChanged`/`imageResult`/`error`/`cancel` notification이 host UI 패널에 표시된다 (완료).
- RM-012: fixture selector와 PNG/SVG/large/broken/EXIF 후보 catalog가 host shell에 통합되어 load/export/error flow를 fixture 단위로 재현할 수 있다 (완료).
- RM-013: local file picker와 drag and drop 흐름이 host shell에 추가되었고 같은 `updateImage` command 흐름을 공유한다 (완료).
- RM-014: host integration Playwright Chromium baseline이 ready handshake, fixture flow, broken fixture 실패, local file picker(정상/비이미지), drag-drop 정상 흐름을 회귀 보호한다 (완료). 모바일/WebKit CI matrix는 RM-081에서 완료(위 "Cross-browser CI matrix (RM-081)" 절 참조). Firefox CI matrix는 후속 RM에서 다룬다.
- RM-021: 외부 Apply 버튼은 `controller.invoke("requestImageResult", [])`만으로 결과를 받고, 외부 Cancel 버튼은 `controller.invoke("cancel", [])` command와 iframe → host `cancel` notification으로 관찰된다 (완료).
- RM-022: crop ratio 선택 UI는 footer toolbar `<select>`가 아니라 iframe 내부 `FabricEditorCanvas` viewport overlay button group이다. host-test는 ratio overlay에 직접 접근하지 않고, 필요하면 기존 `controller.invoke("setCropAspectRatios", [...])`로 ratio 목록만 바꾼다. overlay는 host shell chrome이 아니라 iframe 안의 canvas tool로 취급한다 (완료).
- RM-023: standalone editor 의 crop action affordance(`Crop actions` region, `Apply crop` primary / `Cancel crop` secondary)와 Enter/Escape 단축키는 iframe 내부 standalone shell 책임이다. embedded host 는 이 표면을 다시 만들지 않는다. crop 모드 중에는 `stateChanged.canApply=false`, `canCancelCrop=true` 가 도착하므로 host 외부 Apply 버튼은 그대로 disabled 로 유지되고, `controller.invoke("requestImageResult", [])` 는 `not_applicable` 로 reject 되어 final export 채널이 되지 않는다. host-test 는 현재 crop 진입 command 를 노출하지 않으므로 crop 중 외부 Apply 정책 자동 검증은 editor 단의 `apps/editor/tests/e2e/rm005-protocol.spec.ts` 회귀와 `apps/editor/tests/unit/editorProtocolOrchestration.test.ts` 단위 계약으로 보장하고, host-test 측 자동 검증은 추후 host crop entry command 가 도입될 때 추가한다 (완료).
