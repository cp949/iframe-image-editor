/*
 * useCanvasResizeWatcher가 ResizeObserver 지원 여부에 맞는 adapter를 골라
 * 구독/해제하는지 검증한다. 각 adapter 자체의 실제 동작(observe/disconnect 연결,
 * window resize 구독/해제)은 tests/unit/browserCompat/canvasResize.test.ts가 담당한다.
 */

import { act, useRef } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  type CanvasResizeWatcherDeps,
  useCanvasResizeWatcher,
} from "../../src/fabric/useCanvasResizeWatcher";

/*
 * hook을 실제 React effect로 렌더링해 mount/unmount 계약을 관찰한다.
 * deps로 두 경로 중 하나를 강제하고, 어느 쪽이 몇 번 호출됐는지 기록한다.
 */
function renderWatcher(deps: CanvasResizeWatcherDeps) {
  const onResize = vi.fn();

  function WatcherHarness() {
    const viewportRef = useRef<HTMLDivElement>(null);
    useCanvasResizeWatcher({ deps, onResize, viewportRef });
    return <div data-testid="viewport" ref={viewportRef} />;
  }

  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(<WatcherHarness />);
  });

  return { container, onResize, root };
}

function unmountWatcher(rendered: {
  container: HTMLDivElement;
  root: ReturnType<typeof createRoot>;
}) {
  act(() => {
    rendered.root.unmount();
  });
  rendered.container.remove();
}

describe("useCanvasResizeWatcher 분기 선택", () => {
  it("지원 환경에서는 native 경로만 구독/해제한다", () => {
    const stopWatching = vi.fn();
    const watchViaResizeObserver = vi.fn(() => stopWatching);
    const watchViaWindowResize = vi.fn(() => vi.fn());
    const rendered = renderWatcher({
      supportsResizeObserver: () => true,
      watchViaResizeObserver,
      watchViaWindowResize,
    });

    expect(watchViaResizeObserver).toHaveBeenCalledTimes(1);
    expect(watchViaWindowResize).not.toHaveBeenCalled();

    unmountWatcher(rendered);

    expect(stopWatching).toHaveBeenCalledTimes(1);
  });

  it("미지원 환경에서는 대체 경로만 구독/해제한다", () => {
    const stopWatching = vi.fn();
    const watchViaResizeObserver = vi.fn(() => vi.fn());
    const watchViaWindowResize = vi.fn(() => stopWatching);
    const rendered = renderWatcher({
      supportsResizeObserver: () => false,
      watchViaResizeObserver,
      watchViaWindowResize,
    });

    expect(watchViaWindowResize).toHaveBeenCalledTimes(1);
    expect(watchViaResizeObserver).not.toHaveBeenCalled();

    unmountWatcher(rendered);

    expect(stopWatching).toHaveBeenCalledTimes(1);
  });
});

describe("useCanvasResizeWatcher 기본 동작 (happy-dom 실제 환경)", () => {
  const OriginalResizeObserver = globalThis.ResizeObserver;

  afterEach(() => {
    globalThis.ResizeObserver = OriginalResizeObserver;
  });

  it("ResizeObserver가 있는 기본 환경에서는 deps 없이도 마운트가 성공한다", () => {
    const onResize = vi.fn();

    function WatcherHarness() {
      const viewportRef = useRef<HTMLDivElement>(null);
      useCanvasResizeWatcher({ onResize, viewportRef });
      return <div ref={viewportRef} />;
    }

    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    expect(() => {
      act(() => {
        root.render(<WatcherHarness />);
      });
    }).not.toThrow();

    act(() => {
      root.unmount();
    });
    container.remove();
  });
});
