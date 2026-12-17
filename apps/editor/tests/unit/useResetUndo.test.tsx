/**
 * "원래대로" 직후의 되돌리기를 실제 editor reducer로 검증한다.
 * 자르기 결과와 transform이 복원되고, 새 편집이나 시간 경과로 기회가 사라지는 계약을 고정한다.
 */

import { act, useReducer, useRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  RESET_UNDO_TIMEOUT_MS,
  useResetUndo,
} from "../../src/editor/useResetUndo";
import type { FabricEditorHandle } from "../../src/fabric/fabricTypes";
import { editorReducer } from "../../src/state/editorReducer";
import {
  createInitialEditorState,
  type EditorState,
  type ImageRequest,
} from "../../src/state/editorState";

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const cleanImage: ImageRequest = {
  format: "png",
  height: 100,
  loadKey: "ui:1",
  src: "data:image/png;base64,clean",
  width: 200,
};
const croppedImage: ImageRequest = {
  ...cleanImage,
  loadKey: "crop:2",
  src: "data:image/png;base64,cropped",
  width: 80,
};
const transform = {
  angle: 90,
  flipX: true,
  flipY: false,
  scaleX: 0.5,
  scaleY: 0.5,
};

/**
 * 편집된 ready 상태를 만든다.
 * image를 바꾸면 자르기를 적용한 상태가 된다.
 */
function createDirtyState(image: ImageRequest = cleanImage): EditorState {
  return {
    ...createInitialEditorState({ routeMode: "create" }),
    cleanImage,
    dirty: true,
    image,
    status: "ready",
  };
}

/**
 * hook을 실제 reducer와 함께 실행한다.
 * Fabric handle과 이미지 준비 함수만 mock으로 바꿔 호출 순서를 관찰한다.
 */
function renderResetUndo(initialState: EditorState) {
  const container = document.createElement("div");
  const root: Root = createRoot(container);
  const fabricHandle = {
    captureImageTransform: vi.fn(() => transform),
    resetView: vi.fn(() => true),
    restoreImageTransform: vi.fn(() => true),
  };
  const waitForImageReadyForExport = vi.fn().mockResolvedValue(true);
  const restoreImage = vi.fn((_image: ImageRequest) => "crop:3");
  const current: {
    hook: ReturnType<typeof useResetUndo> | null;
    state: EditorState;
    dispatch: (action: Parameters<typeof editorReducer>[1]) => void;
  } = { hook: null, state: initialState, dispatch: () => {} };

  function Harness() {
    const [state, dispatch] = useReducer(editorReducer, initialState);
    const stateRef = useRef(state);
    stateRef.current = state;
    const fabricEditorRef = useRef(
      fabricHandle as unknown as FabricEditorHandle,
    );
    current.state = state;
    current.dispatch = dispatch;
    current.hook = useResetUndo({
      dispatch,
      fabricEditorRef,
      restoreImage: (image) => {
        dispatch({
          type: "crop/applied",
          image: { ...image, loadKey: "crop:3" },
        });
        return restoreImage(image);
      },
      state,
      stateRef,
      waitForImageReadyForExport,
    });
    return null;
  }

  act(() => root.render(<Harness />));

  return {
    current,
    fabricHandle,
    restoreImage,
    root,
    waitForImageReadyForExport,
  };
}

describe("원래대로 되돌리기", () => {
  let rendered: ReturnType<typeof renderResetUndo>;

  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    act(() => rendered.root.unmount());
    vi.useRealTimers();
  });

  it("transform만 바꾼 상태는 이미지를 다시 읽지 않고 transform과 dirty를 복원한다", async () => {
    rendered = renderResetUndo(createDirtyState());

    act(() => rendered.current.hook?.resetImage());
    expect(rendered.current.state.dirty).toBe(false);
    expect(rendered.current.hook?.canUndoReset).toBe(true);

    await act(async () => rendered.current.hook?.undoReset());

    expect(rendered.fabricHandle.restoreImageTransform).toHaveBeenCalledWith(
      transform,
    );
    expect(rendered.restoreImage).not.toHaveBeenCalled();
    expect(rendered.current.state.dirty).toBe(true);
    expect(rendered.current.hook?.canUndoReset).toBe(false);
  });

  it("자른 상태는 자르기 결과를 되살리고 준비가 끝난 뒤 transform을 적용한다", async () => {
    rendered = renderResetUndo(createDirtyState(croppedImage));

    act(() => rendered.current.hook?.resetImage());
    expect(rendered.current.state.image).toBe(cleanImage);

    await act(async () => rendered.current.hook?.undoReset());

    expect(rendered.restoreImage).toHaveBeenCalledWith(croppedImage);
    expect(rendered.waitForImageReadyForExport).toHaveBeenCalledWith("crop:3");
    expect(rendered.fabricHandle.restoreImageTransform).toHaveBeenCalledWith(
      transform,
    );
  });

  it("되살린 이미지 준비가 실패하면 transform을 적용하지 않는다", async () => {
    rendered = renderResetUndo(createDirtyState(croppedImage));
    rendered.waitForImageReadyForExport.mockResolvedValue(false);

    act(() => rendered.current.hook?.resetImage());
    await act(async () => rendered.current.hook?.undoReset());

    expect(rendered.fabricHandle.restoreImageTransform).not.toHaveBeenCalled();
  });

  it("canvas 초기화가 실패하면 상태를 바꾸지 않고 되돌리기도 열지 않는다", () => {
    rendered = renderResetUndo(createDirtyState(croppedImage));
    rendered.fabricHandle.resetView.mockReturnValue(false);

    act(() => rendered.current.hook?.resetImage());

    expect(rendered.current.state.image).toBe(croppedImage);
    expect(rendered.current.hook?.canUndoReset).toBe(false);
  });

  it("원래대로 뒤에 새로 편집하면 되돌리기를 닫는다", () => {
    rendered = renderResetUndo(createDirtyState());

    act(() => rendered.current.hook?.resetImage());
    act(() => rendered.current.dispatch({ type: "edit/touched" }));

    expect(rendered.current.hook?.canUndoReset).toBe(false);
  });

  it("정해진 시간이 지나면 되돌리기를 닫는다", () => {
    rendered = renderResetUndo(createDirtyState());

    act(() => rendered.current.hook?.resetImage());
    act(() => vi.advanceTimersByTime(RESET_UNDO_TIMEOUT_MS));

    expect(rendered.current.hook?.canUndoReset).toBe(false);
  });
});
