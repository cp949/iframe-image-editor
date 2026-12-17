/**
 * crop 진입/적용/취소 세 전이의 소유권을 검증한다.
 * Fabric adapter는 명령 실행만 하고, 언제 전이할지는 이 hook의 가드가 결정해야 한다.
 */

import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createExportGuard } from "../../src/editor/exportGuard";
import { createImageWorkCoordinator } from "../../src/editor/imageWorkCoordinator";
import { useCropTransitions } from "../../src/editor/useCropTransitions";
import type { FabricEditorHandle } from "../../src/fabric/fabricTypes";
import type { ImageEditorProtocolHandle } from "../../src/protocol/useImageEditorProtocol";
import type { EditorAction } from "../../src/state/editorReducer";
import {
  createInitialEditorState,
  type EditorState,
} from "../../src/state/editorState";

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

/** ready 상태에서 이미지가 로드된 기본 EditorState를 만든다. */
function createReadyState(overrides?: Partial<EditorState>): EditorState {
  return {
    ...createInitialEditorState({ routeMode: "create" }),
    image: {
      src: "data:image/png;base64,original",
      format: "png",
      width: 200,
      height: 100,
    },
    status: "ready",
    ...overrides,
  };
}

/**
 * useCropTransitions을 실제 React callback으로 실행하는 테스트 harness를 만든다.
 * stateRef를 직접 갈아끼워 가드가 항상 최신 state를 읽는지 확인한다.
 */
function renderCropTransitions(input?: {
  applyCrop?: ReturnType<typeof vi.fn>;
  state?: EditorState;
}) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);

  const dispatch = vi.fn<(action: EditorAction) => void>();
  const sendError = vi.fn();
  const enterCropMode = vi.fn().mockReturnValue(true);
  const cancelCropMode = vi.fn();
  const applyCrop =
    input?.applyCrop ??
    vi.fn().mockResolvedValue({
      image: {
        src: "data:image/png;base64,cropped",
        format: "png",
        width: 80,
        height: 80,
      },
    });
  const fabricEditorRef: { current: FabricEditorHandle | null } = {
    current: {
      applyCrop,
      cancelCropMode,
      enterCropMode,
    } as unknown as FabricEditorHandle,
  };
  const exportGuard = createExportGuard({ dispatch });
  const protocolHandleRef: { current: ImageEditorProtocolHandle } = {
    current: { sendError } as unknown as ImageEditorProtocolHandle,
  };
  const stateRef = { current: input?.state ?? createReadyState() };
  const imageWork = createImageWorkCoordinator();

  const resultRef: {
    current: ReturnType<
      typeof import("../../src/editor/useCropTransitions").useCropTransitions
    > | null;
  } = { current: null };

  function Harness() {
    resultRef.current = useCropTransitions({
      imageWork,
      dispatch,
      exportGuard,
      protocolHandleRef,
      fabricEditorRef,
      stateRef,
    });
    return null;
  }

  act(() => {
    root.render(<Harness />);
  });

  return {
    applyCrop,
    cancelCropMode,
    container,
    dispatch,
    enterCropMode,
    exportGuard,
    imageWork,
    resultRef,
    root,
    sendError,
    stateRef,
  };
}

describe("useCropTransitions", () => {
  let rendered: ReturnType<typeof renderCropTransitions> | null = null;

  beforeEach(() => {
    rendered = null;
  });

  afterEach(() => {
    if (rendered) {
      act(() => {
        rendered?.root.unmount();
      });
      rendered.container.remove();
      rendered = null;
    }
  });

  it("edit 모드에서 진입을 요청하면 Fabric 진입 명령과 crop/entered를 함께 보낸다", () => {
    rendered = renderCropTransitions({ state: createReadyState() });

    act(() => {
      rendered?.resultRef.current?.handleEnterCrop();
    });

    expect(rendered.enterCropMode).toHaveBeenCalledTimes(1);
    expect(rendered.dispatch).toHaveBeenCalledWith({ type: "crop/entered" });
  });

  it("이미 crop 모드면 진입 요청을 무시한다", () => {
    rendered = renderCropTransitions({
      state: createReadyState({ editorMode: "crop" }),
    });

    act(() => {
      rendered?.resultRef.current?.handleEnterCrop();
    });

    expect(rendered.enterCropMode).not.toHaveBeenCalled();
    expect(rendered.dispatch).not.toHaveBeenCalled();
  });

  it("내보내기 진행 중에는 진입 요청을 무시한다", () => {
    rendered = renderCropTransitions({
      state: createReadyState(),
    });
    rendered.stateRef.current = {
      ...rendered.stateRef.current,
      operation: "exporting",
    };

    act(() => {
      rendered?.resultRef.current?.handleEnterCrop();
    });

    expect(rendered.enterCropMode).not.toHaveBeenCalled();
    expect(rendered.dispatch).not.toHaveBeenCalled();
  });

  it("Fabric 진입 명령이 실패하면 crop/entered를 dispatch하지 않는다", () => {
    // canvas/image ref가 일시적으로 비어 enterCropMode가 false를 반환하는 경우를 재현한다.
    rendered = renderCropTransitions({ state: createReadyState() });
    rendered.enterCropMode.mockReturnValue(false);

    act(() => {
      rendered?.resultRef.current?.handleEnterCrop();
    });

    expect(rendered.enterCropMode).toHaveBeenCalledTimes(1);
    expect(rendered.dispatch).not.toHaveBeenCalled();
  });

  it("crop 적용에 성공하면 결과 이미지에 loadKey를 붙여 crop/applied를 dispatch한다", async () => {
    rendered = renderCropTransitions({
      state: createReadyState({ editorMode: "crop" }),
    });

    await act(async () => {
      await rendered?.resultRef.current?.handleApplyCrop();
    });

    expect(rendered.applyCrop).toHaveBeenCalledTimes(1);
    expect(rendered.dispatch).toHaveBeenCalledWith({
      type: "crop/applied",
      image: {
        src: "data:image/png;base64,cropped",
        format: "png",
        width: 80,
        height: 80,
        loadKey: "crop:1",
      },
    });
  });

  it("crop 적용이 진행 중일 때 재호출하면 두 번째 호출은 무시된다", async () => {
    const deferredApplyCrop = vi.fn();
    let resolveApply!: (value: {
      image: { src: string; format: "png"; width: number; height: number };
    }) => void;
    deferredApplyCrop.mockReturnValue(
      new Promise((resolve) => {
        resolveApply = resolve;
      }),
    );
    rendered = renderCropTransitions({
      applyCrop: deferredApplyCrop,
      state: createReadyState({ editorMode: "crop" }),
    });

    let firstCall: Promise<void> | undefined;
    act(() => {
      firstCall = rendered?.resultRef.current?.handleApplyCrop();
      // 첫 호출이 아직 대기 중인 상태에서 곧바로 재호출한다.
      void rendered?.resultRef.current?.handleApplyCrop();
    });

    expect(deferredApplyCrop).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolveApply({
        image: {
          src: "data:image/png;base64,cropped",
          format: "png",
          width: 80,
          height: 80,
        },
      });
      await firstCall;
    });
  });

  it("crop 적용을 기다리는 사이 새 작업이 시작되면 결과를 버린다", async () => {
    let resolveApply: (value: unknown) => void = () => {};
    const applyCrop = vi.fn(
      () =>
        new Promise((resolve) => {
          resolveApply = resolve;
        }),
    );
    rendered = renderCropTransitions({
      applyCrop,
      state: createReadyState({ editorMode: "crop" }),
    });

    await act(async () => {
      const pending = rendered?.resultRef.current?.handleApplyCrop();
      rendered?.imageWork.invalidate();
      resolveApply({
        image: {
          src: "data:image/png;base64,cropped",
          format: "png",
          width: 80,
          height: 80,
        },
      });
      await pending;
    });

    expect(rendered.dispatch).not.toHaveBeenCalled();
    expect(rendered.sendError).not.toHaveBeenCalled();
  });

  it("crop 모드가 아닐 때 적용을 요청하면 아무 일도 하지 않는다", async () => {
    rendered = renderCropTransitions({ state: createReadyState() });

    await act(async () => {
      await rendered?.resultRef.current?.handleApplyCrop();
    });

    expect(rendered.applyCrop).not.toHaveBeenCalled();
    expect(rendered.dispatch).not.toHaveBeenCalled();
  });

  it("crop 적용이 실패하면 crop/failed를 dispatch하고 host에 export_failed를 알린다", async () => {
    const failingApplyCrop = vi.fn().mockRejectedValue(new Error("boom"));
    rendered = renderCropTransitions({
      applyCrop: failingApplyCrop,
      state: createReadyState({ editorMode: "crop" }),
    });

    await act(async () => {
      await rendered?.resultRef.current?.handleApplyCrop();
    });

    expect(rendered.dispatch).toHaveBeenCalledWith({
      type: "crop/failed",
      message: "The edited image could not be generated.",
    });
    expect(rendered.sendError).toHaveBeenCalledWith({
      code: "export_failed",
      message: "The edited image could not be generated.",
    });
  });

  it("crop 모드일 때 취소를 요청하면 Fabric 취소 명령과 crop/canceled를 함께 보낸다", () => {
    rendered = renderCropTransitions({
      state: createReadyState({ editorMode: "crop" }),
    });

    act(() => {
      rendered?.resultRef.current?.handleCancelCrop();
    });

    expect(rendered.cancelCropMode).toHaveBeenCalledTimes(1);
    expect(rendered.dispatch).toHaveBeenCalledWith({ type: "crop/canceled" });
  });

  it("crop 모드가 아닐 때 취소를 요청해도 아무 일도 하지 않는다", () => {
    // paste 등 다른 진입점이 상태를 매번 확인하지 않고 호출해도 안전해야 한다.
    rendered = renderCropTransitions({ state: createReadyState() });

    act(() => {
      rendered?.resultRef.current?.handleCancelCrop();
    });

    expect(rendered.cancelCropMode).not.toHaveBeenCalled();
    expect(rendered.dispatch).not.toHaveBeenCalled();
  });

  it("crop 적용이 진행 중일 때 취소를 요청하면 무시한다", async () => {
    // apply가 아직 in flight인 동안 cancel이 끼어들면, apply가 뒤늦게 resolve될 때
    // crop/applied가 취소를 덮어써 사용자가 취소한 이미지가 되살아난다.
    const deferredApplyCrop = vi.fn();
    let resolveApply!: (value: {
      image: { src: string; format: "png"; width: number; height: number };
    }) => void;
    deferredApplyCrop.mockReturnValue(
      new Promise((resolve) => {
        resolveApply = resolve;
      }),
    );
    rendered = renderCropTransitions({
      applyCrop: deferredApplyCrop,
      state: createReadyState({ editorMode: "crop" }),
    });

    let applyCall: Promise<void> | undefined;
    act(() => {
      applyCall = rendered?.resultRef.current?.handleApplyCrop();
    });

    act(() => {
      rendered?.resultRef.current?.handleCancelCrop();
    });

    expect(rendered.cancelCropMode).not.toHaveBeenCalled();
    expect(rendered.dispatch).not.toHaveBeenCalledWith({
      type: "crop/canceled",
    });

    await act(async () => {
      resolveApply({
        image: {
          src: "data:image/png;base64,cropped",
          format: "png",
          width: 80,
          height: 80,
        },
      });
      await applyCall;
    });
  });
});
