# 프로젝트 용어집

코드에서 자명하지 않은 도메인 용어를 기록한다. 아키텍처 리뷰(`/improve-codebase-architecture`)와 이후 논의가 이 문서를 참조한다.

## browserCompat 모듈

`apps/editor/src/browserCompat/`. 이 프로젝트의 현재 목표 baseline은 **Chrome 75 단독**이다(`vite.config.ts`의 `build.target: "chrome75"` 참고). Firefox는 확정 목표가 아니라 향후 추가될 수 있는 후보이며, 이 모듈은 그 경우를 대비한 방어 코드다.

`apps/editor/src/browserCompat/`는 특정 런타임 API의 존재 여부를 감지해 대체 경로로 전환하거나, production entry가 target에 없는 표준 API를 선택적으로 보강하는 코드만 모아둔 위치다. decode()와 ResizeObserver adapter는 Chrome 75에서 실제로 발동하지 않으며 향후 Firefox 목표를 대비한다. `polyfills.ts`는 Chrome 75에 없는 `Promise.allSettled()`를 Fabric보다 먼저 보강한다.

각 관심사는 독립된 파일로 존재하며 공유 추상화를 두지 않는다 — 감지 대상마다 API 모양이 다르기 때문이다(하나는 1회성 Promise, 하나는 구독/해제).

- `imageDecode.ts` — `HTMLImageElement.decode()` 미지원(Firefox 67/68 등) 시 `onload`/`onerror` 기반 경로로 대체. Chrome 75는 Chrome 63부터 decode()를 지원해 이 폴백을 타지 않는다.
- `canvasResize.ts` — `ResizeObserver` 미지원(Firefox 67/68 등) 시 `window` resize 이벤트로 대체. Chrome 75는 Chrome 64부터 ResizeObserver를 지원해 이 폴백을 타지 않는다.
- `polyfills.ts` — 모든 editor production entry가 가장 먼저 import하는 runtime bootstrap. `core-js/modules/es.promise.all-settled`만 로드해 Fabric의 Chrome 75 격차를 보강한다.

adapter 파일은 감지 함수(`supportsX`)와 adapter 함수만 담는다. 어느 adapter를 쓸지 고르고 결과를 조립하는 오케스트레이션은 이 모듈을 호출하는 도메인 쪽(`src/image/decodeImage.ts`, `src/fabric/useCanvasResizeWatcher.ts`)이 맡는다. `polyfills.ts`는 호출 interface가 없는 side-effect entry이며 production entry에서만 import한다. browserCompat 자체는 이미지나 canvas 도메인 지식을 갖지 않는다.

새 감지/adapter를 추가할 때도 이 원칙을 따른다: 독립된 파일로 이 디렉터리에 두고, 호출하는 도메인 모듈은 각자의 도메인 위치에 남긴다.

## crop 전이 소유권 (`useCropTransitions`)

`apps/editor/src/editor/useCropTransitions.ts`. crop 진입(`enter`)/적용(`apply`)/취소(`cancel`) 세 전이의 가드·mutex·dispatch를 이 hook 하나가 소유한다.

Fabric adapter(`fabric/useFabricCropMode.ts`의 `enterCropMode`/`applyCrop`/`cancelCropMode`)는 명령을 실행할 뿐, 언제 전이할지는 스스로 결정하거나 domain에 통보하지 않는다 — 세 메서드 모두 side effect만 실행하고 반환한다. "지금 전이해도 되는가"와 "전이했다"는 사실은 오직 `useCropTransitions`의 handler(`handleEnterCrop`/`handleApplyCrop`/`handleCancelCrop`)를 통해서만 reducer에 반영된다.

버튼 클릭, Enter/Escape 키보드 단축키(`editor/useEditorShellInputInteractions.ts`), crop 중 이미지 교체 붙여넣기 등 어떤 입력 경로로 들어오든 반드시 이 세 handler를 거친다 — 호출자가 자기 쪽에서 `editorMode`를 먼저 확인하지 않는다. 새 crop 진입점을 추가할 때도 이 원칙을 따른다: Fabric을 직접 호출하지 말고 `useCropTransitions`의 handler를 통해서만 전이를 요청한다.
