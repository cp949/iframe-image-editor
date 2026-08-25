/**
 * EditorShell 입력 interaction hook이 전역 paste와 파일 drag/drop 계약을 유지하는지 검증한다.
 * Shell 컴포넌트에서 분리해도 preventDefault 조건과 상태 가드가 바뀌지 않아야 한다.
 */

import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createExportGuard } from "../../src/editor/exportGuard";
import { useEditorShellInputInteractions } from "../../src/editor/useEditorShellInputInteractions";
import type { EditorAction } from "../../src/state/editorReducer";
import {
  createInitialEditorState,
  type EditorState,
} from "../../src/state/editorState";

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

/**
 * clipboardData.items 표면만 가진 paste 이벤트를 만든다.
 * hook은 File 추출 여부만 판단하므로 실제 이미지 byte 내용은 중요하지 않다.
 */
function createImagePasteEvent(): ClipboardEvent {
  const file = new File([new Uint8Array([1, 2, 3])], "pasted.png", {
    type: "image/png",
  });
  const data = {
    files: [],
    items: [
      {
        getAsFile: () => file,
        kind: "file",
        type: "image/png",
      },
    ],
  } as unknown as DataTransfer;
  const event = new ClipboardEvent("paste", {
    bubbles: true,
    cancelable: true,
  });
  Object.defineProperty(event, "clipboardData", { value: data });
  return event;
}

/**
 * hook을 실제 React effect와 callback 상태로 실행한다.
 * stateRef와 exportGuard는 테스트에서 직접 바꿔 stale closure 없이 최신 상태를 읽는지 확인한다.
 */
function renderHookHarness(input?: {
  canOperateCropShortcuts?: boolean;
  state?: Partial<EditorState>;
}) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  const dispatch = vi.fn<(action: EditorAction) => void>();
  const loadFile = vi.fn();
  const loadPastedFile = vi.fn();
  const handleApplyCrop = vi.fn();
  const handleCancelCrop = vi.fn();
  const runCancelEditing = vi.fn();
  const exportGuard = createExportGuard({ dispatch });
  const stateRef = {
    current: {
      ...createInitialEditorState({ routeMode: "create" }),
      ...input?.state,
    },
  };
  const resultRef: {
    current: ReturnType<typeof useEditorShellInputInteractions> | null;
  } = { current: null };

  function Harness() {
    resultRef.current = useEditorShellInputInteractions({
      canOperateCropShortcuts: input?.canOperateCropShortcuts ?? false,
      dispatch,
      exportGuard,
      handleApplyCrop,
      handleCancelCrop,
      loadFile,
      loadPastedFile,
      runCancelEditing,
      state: stateRef.current,
      stateRef,
    });
    return null;
  }

  act(() => {
    root.render(<Harness />);
  });

  return {
    container,
    dispatch,
    exportGuard,
    handleApplyCrop,
    handleCancelCrop,
    loadFile,
    loadPastedFile,
    resultRef,
    root,
    runCancelEditing,
    stateRef,
  };
}

describe("useEditorShellInputInteractions", () => {
  let rendered: ReturnType<typeof renderHookHarness> | null = null;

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

  it("일반 표면의 image paste는 기본 동작을 막고 loadPastedFile로 전달한다", () => {
    rendered = renderHookHarness();
    const event = createImagePasteEvent();

    const wasNotCanceled = window.dispatchEvent(event);

    expect(wasNotCanceled).toBe(false);
    expect(event.defaultPrevented).toBe(true);
    expect(rendered.loadPastedFile).toHaveBeenCalledTimes(1);
  });

  it("export 동기 mutex가 켜져 있으면 image paste를 가로채지 않는다", () => {
    rendered = renderHookHarness();
    rendered.exportGuard.tryBeginExport();
    const event = createImagePasteEvent();

    const wasNotCanceled = window.dispatchEvent(event);

    expect(wasNotCanceled).toBe(true);
    expect(event.defaultPrevented).toBe(false);
    expect(rendered.loadPastedFile).not.toHaveBeenCalled();
  });

  it("이미지를 붙여넣으면 crop 모드 여부와 무관하게 취소 handler를 호출한다", () => {
    // crop 모드 판단은 handleCancelCrop 자신의 가드가 맡으므로,
    // 여기서는 editorMode를 확인하지 않고 항상 호출해도 안전해야 한다.
    rendered = renderHookHarness();
    const event = createImagePasteEvent();

    window.dispatchEvent(event);

    expect(rendered.handleCancelCrop).toHaveBeenCalledTimes(1);
  });

  it("canOperateCropShortcuts가 false면 Enter를 눌러도 crop 적용을 요청하지 않는다", () => {
    rendered = renderHookHarness({ canOperateCropShortcuts: false });

    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));

    expect(rendered.handleApplyCrop).not.toHaveBeenCalled();
  });

  it("canOperateCropShortcuts가 true면 Enter로 crop 적용을, Escape로 crop 취소를 요청한다", () => {
    rendered = renderHookHarness({ canOperateCropShortcuts: true });

    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));

    expect(rendered.handleApplyCrop).toHaveBeenCalledTimes(1);
    expect(rendered.handleCancelCrop).toHaveBeenCalledTimes(1);
  });
});
