# Project Capabilities

이 문서는 과거 작업 로그가 아니라 현재 Image Editor가 제공하는 기능과 특징을 짧게 정리한다. 상세 설계 결정은 [`ARCHITECTURE.md`](ARCHITECTURE.md), 외부 host 통합 절차는 [`INTEGRATION.md`](INTEGRATION.md), 공개 전 검증 항목은 [`RELEASE_CHECKLIST.md`](RELEASE_CHECKLIST.md)를 따른다.

## 제품 방향

- Host 앱에 iframe으로 삽입되는 작고 안정적인 Image Editor다.
- Host가 dialog title, 설명, 외부 Apply/Cancel 버튼, 브랜드 shell을 소유하고 editor iframe은 canvas, crop, image export에 집중한다.
- 범용 이미지 편집기가 아니다. 텍스트, 브러시, 스티커, 도장, 필터, 레이어 편집은 범위 밖이다.

## Editor App

- `/create`는 독립 실행형 파일 선택, 드래그 앤 드롭, paste 입력 흐름을 제공한다.
- `/edit`와 embedded mode는 host가 `updateImage` command로 이미지를 전달하는 iframe 통합 흐름을 제공한다.
- `?ui=embedded`는 header/file picker 같은 host-owned chrome을 렌더하지 않고, iframe 내부 canvas workspace와 crop 진입용 편집 toolbar를 보여준다.
- `/mock-parent`는 host 역할을 흉내 내며 iframe protocol, fixture 입력, export 결과를 수동으로 확인하는 개발용 화면이다.

## Editing

- Fabric canvas 위에서 이미지 이동과 균등/비균등 scale을 조작할 수 있다. 회전은 하단 바에서 조작하며 canvas 회전 핸들은 없다.
- 하단 바는 화면 배율, 자르기·회전·크기 탭, 원래대로를 담는다. 90도 회전과 반전은 회전 패널 안에 있다. standalone에서 이미지가 없으면 하단 바를 숨긴다. 폭 680px 미만은 두 줄(116px), 이상은 한 줄(63px)이며 편집과 crop 모드의 높이가 같다.
- `원래대로`를 누르면 8초 동안 `되돌리기`를 제공한다. 자르기, 회전, 반전, 크기를 직전 상태로 복원한다. 새 편집이나 새 이미지가 생기면 사라진다.
- 회전·크기 패널을 열면 focus가 패널로 이동한다. `Esc`와 `닫기`는 입력값을 적용하고 연 탭으로 focus를 돌린다.
- 화면 배율 메뉴는 바깥 누름과 `Esc`로 닫힌다. `Esc`는 focus를 배율 버튼으로 돌린다.
- 자르기 영역은 키보드로 조작한다. 방향키는 이동, `Shift`+방향키는 크기 조절이다. 한 번에 1px, 누르고 있으면 10px씩 바뀌고 이미지 밖으로 나가지 않는다.
- 화면 문구는 한국어 고정이다. protocol의 error `message`는 영어다.
- Crop mode는 이미지 위 crop rect를 제공하고, 이동/resize, 하단 바의 고정 비율 선택, 자르기 적용/취소 흐름을 지원한다.
- host가 `setCropAspectRatios`로 비율을 지정하면 그 비율만 표시하고 자유 비율을 숨긴다. 빈 목록은 제한을 해제한다. 결과 비율 보장은 host 책임이다.
- 이미지 핸들의 터치 영역은 44px이다. 화면상 변 길이가 88px보다 짧으면 해당 변의 중점 핸들을 숨긴다.
- 모바일 viewport에서도 crop handle hit target을 크게 유지해 작은 시각 요소와 실제 터치 영역을 분리한다.
- Crop apply와 최종 export는 현재 Fabric 상태를 기준으로 결과를 만든다. SVG vector source가 보존되어 있고 SVG로 표현 가능한 상태는 SVG data URL로 응답하며, 회전/복잡 transform/비벡터 입력처럼 SVG 응답이 안전하지 않은 상태는 PNG로 rasterize해 응답한다.

## Host Integration

- Host와 iframe은 `@cp949/iframecall`을 통해 typed command/notification으로 통신한다.
- Host command는 `updateImage`, `setCropAspectRatios`, `setImageMaxLength`, `requestImageResult`, `getStateSnapshot`, `cancel` 6개를 제공한다.
- Iframe notification은 `ready`, `stateChanged`, `imageResult`, `error`, `cancel`, `terminated` lifecycle을 host가 관찰할 수 있게 한다.
- Host는 `ready`(`protocolVersion: 1`) 뒤 인자 없는 `getStateSnapshot`으로 7-field 권위 초기 상태를 읽고, 이후 `stateChanged` notification으로 상태를 반영한다. snapshot은 이미지 binary나 data URL을 반환하지 않는다.
- `stateChanged` replay와 revision/ack는 제공하지 않는다. `getStateSnapshot`을 지원하지 않는 오래된 editor는 protocol failure로 처리하며 fallback은 없다.

## Image Pipeline

- File input, drag-and-drop, clipboard paste, host `updateImage`가 같은 image pipeline을 공유한다.
- Inline SVG XML, SVG data URL, SVG로 판정된 HTTP(S) URL은 sanitize/compat 처리를 거친 뒤 정제된 vector source를 유지한다. SVG-safe export는 vector source를 SVG data URL로 응답하고, crop 화면 표시나 PNG fallback이 필요한 export는 목표 크기 기준 PNG로 rasterize한다. SVG URL은 응답 MIME과 앞부분 byte로 format을 판정한 뒤 SVG data URL로 감싸 같은 vector crop 경로를 사용한다.
- JPEG/JPG는 decode 전에 EXIF orientation을 정규화해 휴대폰 사진 방향 문제를 줄인다.
- 입력 byte 크기와 decoded pixel 수 상한을 적용하며, 초과 입력은 자동 downscale 없이 `image_too_large`로 거절한다.
- 실패는 host가 처리하기 쉬운 public error code로 정리한다.

## Test Host And Fixtures

- `apps/host-test`는 실제 host처럼 iframe stage, 외부 Apply/Cancel, fixture selector, local file picker, drag-and-drop을 소유한다.
- Fixture catalog는 PNG, 투명 PNG, SVG, unsafe/broken SVG, 큰 이미지, broken image, EXIF orientation 1-8, 외부 공개 CC0 자산을 포함한다.
- 외부 binary fixture는 `apps/host-test/public/external/`에 두고 같은 디렉터리의 `SOURCES.md`에 출처, 라이선스, SHA-256을 기록한다.

## Verification

- Unit test는 reducer, protocol mapping, image pipeline, Fabric helper의 관찰 가능한 계약을 검증한다.
- Playwright e2e는 create/edit/embedded/host integration, SVG 처리, EXIF 정규화, image size limit, paste replace, origin policy를 검증한다.
- Editor와 host-test 모두 Chromium, WebKit, mobile, mobile WebKit project를 가진다. 일부 WebKit/headless pointer-event 한계는 각 앱의 README에 있는 skip category로 문서화되어 있다.
- 상용 공개 직전에는 [`RELEASE_CHECKLIST.md`](RELEASE_CHECKLIST.md)의 lint, typecheck, build, unit, e2e, fixture, docs, origin/sandbox 항목을 확인한다.

## Deferred

- Production hardening: CSP `frame-ancestors`, Permissions-Policy, COOP/COEP, 다중 host allowlist.
- CI 자동화: GitHub Actions, Playwright sharding, browser cache 전략, matrix runner.
- 실 디바이스 검증: BrowserStack, Sauce Labs, 실제 iOS/Android.
- Protocol versioning 확장: multi-version negotiation, v2 이상 compatibility window.
- i18n 인프라: 한국어 외 사용자 메시지 카탈로그.
- Firefox matrix: editor와 host-test의 Playwright Firefox project.
