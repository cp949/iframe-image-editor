/**
 * Fabric canvas lifecycle hook의 setup/cleanup 계약을 검증한다.
 * Fabric canvas 이벤트, ResizeObserver, native wheel listener가 정리되는지,
 * 그리고 ResizeObserver가 없는 환경에서도 마운트가 깨지지 않는지 확인한다.
 * resize 감지 자체의 대체 경로 동작은 useCanvasResizeWatcher.test.ts가 담당한다.
 */

import type * as fabric from "fabric";
import { act, type ReactNode, type RefObject, useRef } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getNextDisplayZoom } from "../../src/fabric/fabricViewport";
import { useFabricCanvasLifecycle } from "../../src/fabric/useFabricCanvasLifecycle";

const {
  FakeFabricCanvas,
  FakeFabricPoint,
  FakeResizeObserver,
  canvasInstances,
  resizeObserverInstances,
} = vi.hoisted(() => {
  /**
   * Fabric Point 생성자 호출만 만족하는 최소 fixture다.
   * wheel zoom 테스트는 좌표 계산보다 canvas 명령 호출 여부에 집중한다.
   */
  class FakeFabricPoint {
    constructor(
      public x: number,
      public y: number,
    ) {}
  }

  /**
   * hook이 등록/해제하는 Fabric event와 canvas 명령을 기록한다.
   * 실제 Fabric 렌더링 없이 lifecycle cleanup 계약만 관찰한다.
   */
  class FakeFabricCanvas {
    dispose = vi.fn(() => Promise.resolve());
    getHeight = vi.fn(() => 600);
    getWidth = vi.fn(() => 800);
    getZoom = vi.fn(() => this.zoom);
    off = vi.fn();
    on = vi.fn();
    requestRenderAll = vi.fn();
    setDimensions = vi.fn();
    viewportTransform: [number, number, number, number, number, number] = [
      1, 0, 0, 1, 0, 0,
    ];
    zoom = 1;
    zoomToPoint = vi.fn((point: FakeFabricPoint, nextZoom: number) => {
      const previousZoom = this.zoom;
      const [, , , , previousLeft, previousTop] = this.viewportTransform;
      const fabricX = (point.x - previousLeft) / previousZoom;
      const fabricY = (point.y - previousTop) / previousZoom;
      this.zoom = nextZoom;
      this.viewportTransform = [
        nextZoom,
        0,
        0,
        nextZoom,
        point.x - fabricX * nextZoom,
        point.y - fabricY * nextZoom,
      ];
    });

    constructor(
      public element: HTMLCanvasElement,
      public options?: fabric.CanvasOptions,
    ) {
      canvasInstances.push(this);
    }
  }

  /**
   * ResizeObserver 등록 대상과 정리 호출을 기록한다.
   * jsdom 환경에서 브라우저 observer 동작을 직접 구현하지 않고 계약만 고정한다.
   */
  class FakeResizeObserver {
    disconnect = vi.fn();
    observe = vi.fn();

    constructor(public callback: ResizeObserverCallback) {
      resizeObserverInstances.push(this);
    }
  }

  const canvasInstances: FakeFabricCanvas[] = [];
  const resizeObserverInstances: FakeResizeObserver[] = [];

  return {
    FakeFabricCanvas,
    FakeFabricPoint,
    FakeResizeObserver,
    canvasInstances,
    resizeObserverInstances,
  };
});

vi.mock("fabric", () => ({
  Canvas: FakeFabricCanvas,
  Point: FakeFabricPoint,
}));

vi.mock("../../src/fabric/fabricImage", () => ({
  getContainScale: vi.fn(() => 0.5),
}));

vi.mock("../../src/fabric/fabricViewport", () => ({
  applyDisplayViewportFit: vi.fn(),
  getNextDisplayZoom: vi.fn(() => 2),
  rectFromBounds: vi.fn((bounds) => bounds),
}));

type LifecycleRefs = {
  cropRectRef: RefObject<fabric.Rect | null>;
  fabricCanvasRef: RefObject<fabric.Canvas | null>;
  imageObjectRef: RefObject<fabric.FabricImage | null>;
  loadedImageKeyRef: RefObject<string | null>;
};

/**
 * crop rect zoom 보정 경로에서 필요한 Fabric Rect 동작만 제공한다.
 * 실제 렌더링 대신 좌표와 크기 변화만 관찰하면 충분하다.
 */
function createCropRectFixture(input = {}) {
  const cropRect = {
    height: 100,
    left: 40,
    scaleX: 1,
    scaleY: 1,
    set: vi.fn((next: Record<string, number>) => {
      Object.assign(cropRect, next);
    }),
    setCoords: vi.fn(),
    top: 30,
    width: 200,
    ...input,
  };
  return cropRect as unknown as fabric.Rect;
}

/**
 * lifecycle hook에 필요한 외부 ref를 만든다.
 * 테스트는 unmount 후 이 ref들이 null로 정리되는지 함께 확인한다.
 */
function createLifecycleRefs(): LifecycleRefs {
  return {
    cropRectRef: {
      current: createCropRectFixture(),
    } as RefObject<fabric.Rect | null>,
    fabricCanvasRef: {
      current: null,
    } as RefObject<fabric.Canvas | null>,
    imageObjectRef: {
      current: {
        getBoundingRect: vi.fn(() => ({
          height: 80,
          left: 0,
          top: 0,
          width: 100,
        })),
      } as unknown as fabric.FabricImage,
    } as RefObject<fabric.FabricImage | null>,
    loadedImageKeyRef: {
      current: "loaded-key",
    } as RefObject<string | null>,
  };
}

/**
 * hook을 실제 React effect로 실행한다.
 * viewport와 canvas DOM ref는 렌더링된 요소에서 채우고 Fabric ref는 외부에서 관찰한다.
 */
function renderLifecycle(input: {
  children?: ReactNode;
  onImageEdited?: () => void;
  refs?: LifecycleRefs;
  syncObjectProbes?: () => void;
}) {
  const refs = input.refs ?? createLifecycleRefs();
  const onImageEdited = input.onImageEdited ?? vi.fn();
  const syncObjectProbes = input.syncObjectProbes ?? vi.fn();

  function LifecycleHarness() {
    const viewportRef = useRef<HTMLDivElement>(null);
    const canvasElementRef = useRef<HTMLCanvasElement>(null);
    const onImageEditedRef = useRef(onImageEdited);

    useFabricCanvasLifecycle({
      canvasElementRef,
      cropRectRef: refs.cropRectRef,
      fabricCanvasRef: refs.fabricCanvasRef,
      imageObjectRef: refs.imageObjectRef,
      loadedImageKeyRef: refs.loadedImageKeyRef,
      onImageEditedRef,
      syncObjectProbes,
      viewportRef,
    });

    return (
      <div data-testid="viewport" ref={viewportRef}>
        <canvas data-testid="canvas" ref={canvasElementRef} />
        {input.children}
      </div>
    );
  }

  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(<LifecycleHarness />);
  });

  return {
    container,
    refs,
    root,
    syncObjectProbes,
  };
}

/**
 * React root와 DOM container를 같은 순서로 정리한다.
 * lifecycle cleanup 단언 전에 unmount side effect를 확실히 발생시킬 때 사용한다.
 */
function unmountLifecycle(rendered: {
  container: HTMLDivElement;
  root: ReturnType<typeof createRoot>;
}) {
  act(() => {
    rendered.root.unmount();
  });
  rendered.container.remove();
}

/**
 * jsdom/happy-dom에 실제 Touch 생성자가 없어도 lifecycle의 native touch
 * listener가 읽는 최소 필드만 가진 cancelable 이벤트를 만든다.
 */
function createTouchEvent(
  type: "touchstart" | "touchmove" | "touchend" | "touchcancel",
  touches: Array<{ clientX: number; clientY: number; identifier: number }>,
) {
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(event, "touches", { value: touches });
  Object.defineProperty(event, "changedTouches", { value: touches });
  return event;
}

describe("useFabricCanvasLifecycle", () => {
  const OriginalResizeObserver = globalThis.ResizeObserver;

  beforeEach(() => {
    globalThis.ResizeObserver =
      FakeResizeObserver as unknown as typeof ResizeObserver;
  });

  afterEach(() => {
    globalThis.ResizeObserver = OriginalResizeObserver;
    canvasInstances.splice(0);
    resizeObserverInstances.splice(0);
    vi.restoreAllMocks();
  });

  it("마운트 시 Fabric event와 wheel listener를 등록하고 unmount 시 모두 해제한다", () => {
    const addEventListenerSpy = vi.spyOn(
      HTMLElement.prototype,
      "addEventListener",
    );
    const removeEventListenerSpy = vi.spyOn(
      HTMLElement.prototype,
      "removeEventListener",
    );
    const refs = createLifecycleRefs();

    const rendered = renderLifecycle({ refs });
    const canvas = canvasInstances[0];
    const observer = resizeObserverInstances[0];

    expect(canvas?.on).toHaveBeenCalledWith(
      "after:render",
      expect.any(Function),
    );
    expect(canvas?.on).toHaveBeenCalledWith(
      "object:modified",
      expect.any(Function),
    );
    expect(observer?.observe).toHaveBeenCalledTimes(1);
    expect(addEventListenerSpy).toHaveBeenCalledWith(
      "wheel",
      expect.any(Function),
      { passive: false },
    );

    unmountLifecycle(rendered);

    expect(observer?.disconnect).toHaveBeenCalledTimes(1);
    expect(removeEventListenerSpy).toHaveBeenCalledWith(
      "wheel",
      expect.any(Function),
    );
    expect(canvas?.off).toHaveBeenCalledWith(
      "after:render",
      expect.any(Function),
    );
    expect(canvas?.off).toHaveBeenCalledWith(
      "object:modified",
      expect.any(Function),
    );
    expect(canvas?.dispose).toHaveBeenCalledTimes(1);
    expect(refs.fabricCanvasRef.current).toBeNull();
    expect(refs.imageObjectRef.current).toBeNull();
    expect(refs.loadedImageKeyRef.current).toBeNull();
    expect(refs.cropRectRef.current).toBeNull();
  });

  it("ResizeObserver가 없는 환경(Firefox 67/68 등)에서도 마운트/unmount가 실패하지 않는다", () => {
    globalThis.ResizeObserver = undefined as unknown as typeof ResizeObserver;
    const refs = createLifecycleRefs();

    let rendered: ReturnType<typeof renderLifecycle> | undefined;
    expect(() => {
      rendered = renderLifecycle({ refs });
    }).not.toThrow();
    expect(refs.fabricCanvasRef.current).not.toBeNull();

    expect(() => {
      if (rendered) unmountLifecycle(rendered);
    }).not.toThrow();
  });

  it("이미지 모서리 control 드래그는 기본으로 비율을 유지하도록 Fabric canvas를 생성한다", () => {
    const rendered = renderLifecycle({});
    const canvas = canvasInstances[0];

    expect(canvas?.options).toEqual(
      expect.objectContaining({
        uniformScaling: true,
      }),
    );

    unmountLifecycle(rendered);
  });

  it("overlay control 위 wheel은 canvas zoom으로 가로채지 않는다", () => {
    const syncObjectProbes = vi.fn();
    const rendered = renderLifecycle({
      children: <button type="button">ratio</button>,
      syncObjectProbes,
    });
    const canvas = canvasInstances[0];
    const button = rendered.container.querySelector("button");
    canvas?.zoomToPoint.mockClear();
    canvas?.requestRenderAll.mockClear();

    const wheelEvent = new WheelEvent("wheel", {
      bubbles: true,
      cancelable: true,
      clientX: 20,
      clientY: 20,
      deltaY: -100,
    });
    act(() => {
      button?.dispatchEvent(wheelEvent);
    });

    expect(wheelEvent.defaultPrevented).toBe(false);
    expect(canvas?.zoomToPoint).not.toHaveBeenCalled();
    expect(canvas?.requestRenderAll).not.toHaveBeenCalled();
    expect(syncObjectProbes).not.toHaveBeenCalled();

    unmountLifecycle(rendered);
  });

  it("두 손가락 pinch는 image transform과 dirty 없이 viewport zoom만 변경한다", () => {
    const onImageEdited = vi.fn();
    const syncObjectProbes = vi.fn();
    const refs = createLifecycleRefs();
    const rendered = renderLifecycle({
      onImageEdited,
      refs,
      syncObjectProbes,
    });
    const viewport = rendered.container.querySelector<HTMLElement>(
      '[data-testid="viewport"]',
    );
    const canvas = canvasInstances[0];
    expect(viewport).not.toBeNull();
    Object.defineProperty(viewport, "getBoundingClientRect", {
      value: () => ({
        bottom: 600,
        height: 600,
        left: 0,
        right: 800,
        top: 0,
        width: 800,
      }),
    });

    viewport?.dispatchEvent(
      createTouchEvent("touchstart", [
        { clientX: 100, clientY: 100, identifier: 1 },
        { clientX: 200, clientY: 100, identifier: 2 },
      ]),
    );
    const didBubble = viewport?.dispatchEvent(
      createTouchEvent("touchmove", [
        { clientX: 75, clientY: 100, identifier: 1 },
        { clientX: 225, clientY: 100, identifier: 2 },
      ]),
    );

    expect(didBubble).toBe(false);
    expect(canvas?.zoomToPoint).toHaveBeenCalledWith(
      expect.objectContaining({ x: 150, y: 100 }),
      1.5,
    );
    expect(canvas?.requestRenderAll).toHaveBeenCalled();
    expect(syncObjectProbes).toHaveBeenCalled();
    expect(onImageEdited).not.toHaveBeenCalled();

    unmountLifecycle(rendered);
  });

  it("wheel zoom out은 contain fit 아래로도 0.1까지 축소할 수 있다", () => {
    const rendered = renderLifecycle({});
    const canvas = canvasInstances[0];
    canvas?.zoomToPoint.mockClear();

    const viewport = rendered.container.querySelector<HTMLDivElement>(
      '[data-testid="viewport"]',
    );
    Object.defineProperty(viewport, "getBoundingClientRect", {
      value: () => ({
        bottom: 600,
        height: 600,
        left: 0,
        right: 800,
        top: 0,
        width: 800,
      }),
    });
    const wheelEvent = new WheelEvent("wheel", {
      bubbles: true,
      cancelable: true,
      clientX: 20,
      clientY: 20,
      deltaY: 120,
    });
    act(() => {
      viewport?.dispatchEvent(wheelEvent);
    });

    expect(getNextDisplayZoom).toHaveBeenCalledWith(
      expect.objectContaining({
        minZoom: 0.1,
      }),
    );
    expect(canvas?.zoomToPoint).toHaveBeenCalled();

    unmountLifecycle(rendered);
  });

  it("wheel zoom 후 crop rect는 화면 기준 위치와 크기를 유지한다", () => {
    const cropRect = createCropRectFixture();
    const refs = createLifecycleRefs();
    refs.cropRectRef.current = cropRect;
    const rendered = renderLifecycle({ refs });
    const canvas = canvasInstances[0];
    canvas?.zoomToPoint.mockClear();
    canvas?.requestRenderAll.mockClear();

    const viewport = rendered.container.querySelector<HTMLDivElement>(
      '[data-testid="viewport"]',
    );
    const wheelEvent = new WheelEvent("wheel", {
      bubbles: true,
      cancelable: true,
      clientX: 20,
      clientY: 20,
      deltaY: -120,
    });
    Object.defineProperty(wheelEvent, "clientX", { value: 20 });
    Object.defineProperty(wheelEvent, "clientY", { value: 20 });
    act(() => {
      viewport?.dispatchEvent(wheelEvent);
    });

    expect(cropRect.width).toBe(100);
    expect(cropRect.height).toBe(50);
    expect(cropRect.left).toBe(30);
    expect(cropRect.top).toBe(25);
    expect(cropRect.setCoords).toHaveBeenCalled();

    unmountLifecycle(rendered);
  });
});
