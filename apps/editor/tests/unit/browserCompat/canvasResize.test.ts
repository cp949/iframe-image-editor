/*
 * browserCompat/canvasResize의 브라우저 API 감지와 두 adapter의 실제 동작을 검증한다.
 * ResizeObserver 지원 여부 판단, native adapter의 observe/disconnect 연결,
 * 대체 adapter의 window resize 구독/해제를 확인한다.
 * 이 adapter를 어느 시점에 선택하는지(오케스트레이션)는
 * useCanvasResizeWatcher.test.tsx가 담당한다.
 */

import { afterEach, describe, expect, it, vi } from "vitest";
import {
  supportsResizeObserver,
  watchViaResizeObserver,
  watchViaWindowResize,
} from "../../../src/browserCompat/canvasResize";

describe("supportsResizeObserver", () => {
  it("ResizeObserver가 함수면 지원한다고 판단한다", () => {
    expect(
      supportsResizeObserver({
        ResizeObserver: class {} as unknown as typeof ResizeObserver,
      }),
    ).toBe(true);
  });

  it("ResizeObserver가 없으면(Firefox 67/68 등) 미지원으로 판단한다", () => {
    expect(supportsResizeObserver({})).toBe(false);
  });
});

describe("watchViaResizeObserver", () => {
  const OriginalResizeObserver = globalThis.ResizeObserver;

  afterEach(() => {
    globalThis.ResizeObserver = OriginalResizeObserver;
  });

  it("element를 observe하고, 반환한 함수는 disconnect한다", () => {
    const observe = vi.fn();
    const disconnect = vi.fn();

    class FakeResizeObserver {
      constructor(public callback: ResizeObserverCallback) {}
      observe = observe;
      disconnect = disconnect;
    }
    globalThis.ResizeObserver =
      FakeResizeObserver as unknown as typeof ResizeObserver;

    const element = document.createElement("div");
    const onResize = vi.fn();

    const stopWatching = watchViaResizeObserver(element, onResize);
    expect(observe).toHaveBeenCalledWith(element);

    stopWatching();
    expect(disconnect).toHaveBeenCalledTimes(1);
  });
});

describe("watchViaWindowResize", () => {
  it("window resize 이벤트가 오면 onResize를 호출하고, 해제 후에는 반응하지 않는다", () => {
    const element = document.createElement("div");
    const onResize = vi.fn();

    const stopWatching = watchViaWindowResize(element, onResize);
    window.dispatchEvent(new Event("resize"));
    expect(onResize).toHaveBeenCalledTimes(1);

    stopWatching();
    window.dispatchEvent(new Event("resize"));
    expect(onResize).toHaveBeenCalledTimes(1);
  });
});
