/**
 * EditorShell의 입력 경계에서 paste와 비동기 Download를 처리하는 조건을 검증한다.
 * preventDefault, editable target, exporting 동기 가드와 UI rejection 소비를
 * 실제 Shell callback 표면에서 확인한다.
 */

import { act, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EditorShell } from "../../src/editor/EditorShell";
import type { useEditorImageDownload } from "../../src/editor/useEditorImageDownload";
import type { useEditorImageExport } from "../../src/editor/useEditorImageExport";
import type { useEditorImagePreparation } from "../../src/editor/useEditorImagePreparation";
import type { useEditorProtocolBridge } from "../../src/editor/useEditorProtocolBridge";
import type { EditorAction } from "../../src/state/editorReducer";

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const pasteListenerMocks = vi.hoisted(() => {
  const catchDownloadFailure = vi.fn();
  return {
    catchDownloadFailure,
    forceExportInFlight: false,
    forceLoading: false,
    loadPastedFile: vi.fn(),
    requestDownloadFromUi: vi.fn(
      () => ({ catch: catchDownloadFailure }) as unknown as Promise<void>,
    ),
  };
});

vi.mock("../../src/editor/useEditorImagePreparation", () => ({
  useEditorImagePreparation: vi.fn(
    (input: Parameters<typeof useEditorImagePreparation>[0]) => {
      useEffect(() => {
        if (!pasteListenerMocks.forceLoading) return;
        input.dispatch({ type: "image/loading" });
        // mock input 객체의 재생성은 effect 재실행 조건이 아니며 stable dispatch만 추적한다.
        // oxlint-disable-next-line react-hooks/exhaustive-deps
      }, [input.dispatch]);

      return {
        clearImage: vi.fn(),
        createCropLoadKey: vi.fn(() => "crop:test"),
        generationSeqRef: { current: 0 },
        handleFabricImageLoadFailed: vi.fn(),
        handleFabricImageReady: vi.fn(),
        imageRequestSeqRef: { current: 0 },
        invalidateEditorWork: vi.fn(),
        invalidateGeneration: vi.fn(),
        loadFile: vi.fn(),
        loadImage: vi.fn(),
        loadPastedFile: pasteListenerMocks.loadPastedFile,
        waitForImageReadyForExport: vi.fn().mockResolvedValue(true),
      } satisfies ReturnType<typeof useEditorImagePreparation>;
    },
  ),
}));

vi.mock("../../src/editor/useEditorImageExport", () => ({
  useEditorImageExport: vi.fn(
    (input: Parameters<typeof useEditorImageExport>[0]) => {
      if (pasteListenerMocks.forceExportInFlight) {
        input.exportGuard.tryBeginExport();
      }
      return {
        requestResultFromUi: vi.fn().mockResolvedValue(undefined),
      } satisfies ReturnType<typeof useEditorImageExport>;
    },
  ),
}));

vi.mock("../../src/editor/useEditorImageDownload", () => ({
  useEditorImageDownload: vi.fn(
    () =>
      ({
        requestDownloadFromUi: pasteListenerMocks.requestDownloadFromUi,
      }) satisfies ReturnType<typeof useEditorImageDownload>,
  ),
}));

vi.mock("../../src/editor/useEditorProtocolBridge", () => ({
  useEditorProtocolBridge: vi.fn(
    () =>
      ({
        runCancelEditing: vi.fn(),
      }) satisfies ReturnType<typeof useEditorProtocolBridge>,
  ),
}));

vi.mock("../../src/editor/EditorShellSections", () => ({
  EditorHeader: () => null,
  EditorToolbarFooter: () => null,
  EditorWorkspace: (props: {
    dispatch: (action: EditorAction) => void;
    isEmbedded: boolean;
    onDownloadImage: () => void;
  }) => (
    <section data-embedded={props.isEmbedded} data-testid="editor-workspace">
      <button onClick={props.onDownloadImage} type="button">
        Download
      </button>
    </section>
  ),
}));

/**
 * clipboardData.items 표면만 가진 paste 이벤트를 만든다.
 * dispatch 대상에 따라 target은 브라우저가 채우므로 이벤트만 cancelable하게 구성한다.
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
 * EditorShell을 실제 React effect까지 실행해 전역 paste listener를 등록한다.
 * 각 테스트는 반환된 root를 unmount해 window listener를 정리한다.
 */
function renderShell(): { container: HTMLDivElement; root: Root } {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(<EditorShell routeMode="create" />);
  });
  return { container, root };
}

describe("EditorShell input boundary", () => {
  let rendered: { container: HTMLDivElement; root: Root } | null = null;

  beforeEach(() => {
    pasteListenerMocks.forceExportInFlight = false;
    pasteListenerMocks.forceLoading = false;
    pasteListenerMocks.catchDownloadFailure.mockReset();
    pasteListenerMocks.loadPastedFile.mockReset();
    pasteListenerMocks.requestDownloadFromUi.mockClear();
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
    rendered = renderShell();
    const event = createImagePasteEvent();

    const wasNotCanceled = window.dispatchEvent(event);

    expect(wasNotCanceled).toBe(false);
    expect(event.defaultPrevented).toBe(true);
    expect(pasteListenerMocks.loadPastedFile).toHaveBeenCalledTimes(1);
  });

  it("편집 가능한 target의 image paste는 가로채지 않는다", () => {
    rendered = renderShell();
    const input = document.createElement("input");
    rendered.container.appendChild(input);
    const event = createImagePasteEvent();

    const wasNotCanceled = input.dispatchEvent(event);

    expect(wasNotCanceled).toBe(true);
    expect(event.defaultPrevented).toBe(false);
    expect(pasteListenerMocks.loadPastedFile).not.toHaveBeenCalled();
  });

  it("export 동기 mutex가 켜져 있으면 image paste를 가로채지 않는다", () => {
    pasteListenerMocks.forceExportInFlight = true;
    rendered = renderShell();
    const event = createImagePasteEvent();

    const wasNotCanceled = window.dispatchEvent(event);

    expect(wasNotCanceled).toBe(true);
    expect(event.defaultPrevented).toBe(false);
    expect(pasteListenerMocks.loadPastedFile).not.toHaveBeenCalled();
  });

  it("loading 상태에서는 image paste를 가로채지 않는다", async () => {
    pasteListenerMocks.forceLoading = true;
    rendered = renderShell();
    await act(async () => {});
    const event = createImagePasteEvent();

    const wasNotCanceled = window.dispatchEvent(event);

    expect(wasNotCanceled).toBe(true);
    expect(event.defaultPrevented).toBe(false);
    expect(pasteListenerMocks.loadPastedFile).not.toHaveBeenCalled();
  });

  it("Download callback이 reject되면 UI 경계에서 rejection을 소비한다", () => {
    rendered = renderShell();
    const downloadButton = rendered.container.querySelector("button");
    if (!downloadButton) throw new Error("Expected Download button.");

    act(() => {
      downloadButton.click();
    });

    expect(pasteListenerMocks.requestDownloadFromUi).toHaveBeenCalledTimes(1);
    expect(pasteListenerMocks.catchDownloadFailure).toHaveBeenCalledWith(
      expect.any(Function),
    );
  });
});
