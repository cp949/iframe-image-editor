/**
 * useImageEditorProtocol hook이 iframe runner 활성화 직후 실제 protocol handle을 반환하는지 검증한다.
 * embedded 환경의 초기 stateChanged와 ready postMessage 흐름을 함께 확인한다.
 */

import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ImageEditorProtocolCommands } from "../../src/protocol/useImageEditorProtocol";
import { useImageEditorProtocol } from "../../src/protocol/useImageEditorProtocol";

/**
 * 테스트 컴포넌트가 hook 반환값을 외부로 노출하기 위한 컨테이너.
 * React render/effect가 끝난 뒤 최신 protocol handle을 확인한다.
 */
function createHandleStore() {
  let latest: ReturnType<typeof useImageEditorProtocol> | null = null;
  return {
    capture(handle: ReturnType<typeof useImageEditorProtocol>) {
      latest = handle;
    },
    get current() {
      if (latest === null) throw new Error("protocol handle not captured yet");
      return latest;
    },
  };
}

/**
 * useImageEditorProtocol을 렌더링하는 최소 테스트 컴포넌트.
 * 실제 editor orchestration callback 대신 no-op command callback을 주입한다.
 */
function buildTestComponent(store: ReturnType<typeof createHandleStore>) {
  const callbacks: ImageEditorProtocolCommands = {
    updateImage: vi.fn().mockResolvedValue(undefined),
    setCropAspectRatios: vi.fn(),
    setImageMaxLength: vi.fn(),
    requestImageResult: vi.fn().mockResolvedValue({
      value: "data:image/png;base64,abc",
      width: 10,
      height: 10,
      mimeType: "image/png",
    }),
    getStateSnapshot: vi.fn().mockResolvedValue({
      mode: "edit",
      hasImage: false,
      isDirty: false,
      isLoading: false,
      canApply: false,
      canCancelCrop: false,
      errorCode: null,
    }),
    cancel: vi.fn().mockResolvedValue(undefined),
  };

  function TestComponent() {
    const handle = useImageEditorProtocol(callbacks);
    store.capture(handle);
    return null;
  }

  return TestComponent;
}

describe("Image Editor protocol hook 동작", () => {
  let container: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;
  let originalParent: Window["parent"];
  let parentPostMessage: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    originalParent = window.parent;
    parentPostMessage = vi.fn();

    Object.defineProperty(window, "parent", {
      configurable: true,
      value: { postMessage: parentPostMessage },
    });
    window.history.pushState(
      {},
      "",
      "/?parentOrigin=https%3A%2F%2Fhost.example.com",
    );
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    Object.defineProperty(window, "parent", {
      configurable: true,
      value: originalParent,
    });
    window.history.pushState({}, "", "/");
    container.remove();
    vi.restoreAllMocks();
  });

  it("embedded mount 직후 실제 handle을 반환하고 초기 stateChanged와 ready를 전송한다", () => {
    const store = createHandleStore();
    const TestComponent = buildTestComponent(store);

    act(() => {
      root.render(<TestComponent />);
    });

    expect(store.current.isActive).toBe(true);

    store.current.sendInitialStateThenReady({
      mode: "edit",
      hasImage: false,
      isDirty: false,
      isLoading: false,
      canApply: false,
      canCancelCrop: false,
      errorCode: null,
    });

    expect(parentPostMessage).toHaveBeenCalledTimes(2);
    expect(parentPostMessage).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        protocol: "iframecall",
        event: "stateChanged",
      }),
      "https://host.example.com",
      undefined,
    );
    expect(parentPostMessage).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        protocol: "iframecall",
        event: "ready",
        payload: { protocolVersion: 1 },
      }),
      "https://host.example.com",
      undefined,
    );
  });
});
