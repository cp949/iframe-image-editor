/*
 * editor protocol 단위 테스트에서 공유하는 fixture와 mock dep 헬퍼를 제공한다.
 * protocol exporter, image loader, public router 테스트가 같은 기본 상태 계약을 사용하도록 고정한다.
 */

import { vi } from "vitest";
import type { OrchestrationDeps } from "../../src/editor/editorProtocolOrchestration";
import { createExportGuard } from "../../src/editor/exportGuard";
import { createImageWorkCoordinator } from "../../src/editor/imageWorkCoordinator";
import type { PreparedImageSource } from "../../src/image/imagePipeline";
import type { ImageEditorProtocolHandle } from "../../src/protocol/useImageEditorProtocol";
import type {
  EditorStateSnapshot,
  ImageRequest,
} from "../../src/state/editorState";

export type ExportResult = Awaited<
  ReturnType<OrchestrationDeps["exportResult"]>
>;

/*
 * pipeline adapter 성공 결과의 기본 fixture.
 * 기존 decode 100x80 mock과 동등한 의미를 유지한다.
 */
export const DEFAULT_PREPARED_IMAGE: PreparedImageSource = {
  src: "data:image/png;base64,abc",
  format: "png",
  width: 100,
  height: 80,
};

/*
 * 테스트용 기본 EditorStateSnapshot을 만든다.
 * 각 테스트는 필요한 필드만 덮어써서 특정 상태를 표현한다.
 */
export function makeSnapshot(
  overrides: Partial<EditorStateSnapshot> = {},
): EditorStateSnapshot {
  return {
    routeMode: "edit",
    uiMode: "embedded",
    mode: "edit",
    editorMode: "edit",
    hasImage: true,
    isDirty: false,
    isLoading: false,
    isExporting: false,
    canApply: true,
    canCancelCrop: false,
    canEnterCrop: true,
    errorCode: null,
    ...overrides,
  };
}

/*
 * 테스트용 mock protocol handle을 만든다.
 * notify/error 전송 여부를 각 테스트에서 검증할 수 있게 모든 메서드를 vi.fn으로 둔다.
 */
export function makeMockHandle(): ImageEditorProtocolHandle {
  return {
    isActive: true,
    sendInitialStateThenReady: vi.fn(),
    sendStateChanged: vi.fn(),
    sendImageResult: vi.fn(),
    sendError: vi.fn(),
    sendCancel: vi.fn(),
  };
}

/*
 * 테스트용 OrchestrationDeps를 만든다.
 * 기본 성공 경로를 제공하고 필요한 dep만 override해 호출 순서와 인자를 검증한다.
 */
export function makeDeps(
  overrides: Partial<OrchestrationDeps> = {},
): OrchestrationDeps & {
  dispatchCalls: Parameters<OrchestrationDeps["dispatch"]>[];
  handle: ImageEditorProtocolHandle;
} {
  const dispatchCalls: Parameters<OrchestrationDeps["dispatch"]>[] = [];
  const handle = makeMockHandle();
  const dispatch = vi.fn((action) => {
    dispatchCalls.push([action]);
  });

  return {
    prepareImageSource: vi.fn().mockResolvedValue(DEFAULT_PREPARED_IMAGE),
    exportResult: vi.fn().mockResolvedValue({
      value: "data:image/png;base64,abc",
      width: 100,
      height: 80,
      mimeType: "image/png" as const,
    }),
    dispatch,
    exportGuard: createExportGuard({ dispatch }),
    getSnapshot: vi.fn().mockReturnValue(makeSnapshot()),
    getImageMaxLength: vi.fn().mockReturnValue(0),
    imageWork: createImageWorkCoordinator(),
    protocolHandle: handle,
    dispatchCalls,
    handle,
    ...overrides,
  };
}

/*
 * 테스트용 현재 이미지 fixture를 만든다.
 * loadKey 유무처럼 테스트마다 의미 있는 차이만 override해서 사용한다.
 */
export function makeImageRequest(
  overrides: Partial<ImageRequest> = {},
): ImageRequest {
  return {
    src: "data:image/png;base64,abc",
    loadKey: "protocol:1",
    format: "png",
    width: 100,
    height: 80,
    ...overrides,
  };
}

/*
 * resolve/reject 시점을 테스트 본문에서 제어할 수 있는 promise를 만든다.
 * stale 처리와 중복 command guard처럼 순서가 핵심인 시나리오에서 사용한다.
 */
export function createDeferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((promiseResolve, promiseReject) => {
    resolve = promiseResolve;
    reject = promiseReject;
  });
  return { promise, reject, resolve };
}

/*
 * 절대 완료되지 않는 비동기 작업을 만든다.
 * 테스트 종료는 orchestration의 stale reject 경로가 책임지는 시나리오에서 사용한다.
 */
export function createNeverSettlingPromise<T>() {
  return new Promise<T>(() => {});
}
