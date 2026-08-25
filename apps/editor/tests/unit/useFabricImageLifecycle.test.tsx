/**
 * Fabric 이미지 lifecycle hook의 stale load 방지 계약을 검증한다.
 * 늦게 끝난 이전 이미지 요청이 ready/failed callback을 호출하지 않는지 확인한다.
 */

import type * as fabric from "fabric";
import { act, type RefObject, useRef } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createFabricImage } from "../../src/fabric/fabricImage";
import { useFabricImageLifecycle } from "../../src/fabric/useFabricImageLifecycle";
import type { ImageRequest } from "../../src/state/editorState";

vi.mock("../../src/fabric/fabricImage", () => ({
  centerObjectInCanvas: vi.fn(),
  createFabricImage: vi.fn(),
  getContainScale: vi.fn(() => 0.5),
  setFabricImageMeta: vi.fn(),
}));

vi.mock("../../src/fabric/fabricViewport", () => ({
  applyDisplayViewportFit: vi.fn(),
}));

type LifecycleCallbacks = {
  onImageReady: (loadKey: string) => void;
  onImageLoadFailed: (loadKey: string) => void;
  syncObjectProbes: () => void;
  updateDisplayZoomRange: (containScale: number) => void;
};

type MockFabricImage = Awaited<ReturnType<typeof createFabricImage>>;

const FIRST_IMAGE: ImageRequest = {
  format: "png",
  height: 100,
  loadKey: "first",
  src: "data:image/png;base64,first",
  width: 200,
};

const SECOND_IMAGE: ImageRequest = {
  format: "png",
  height: 100,
  loadKey: "second",
  src: "data:image/png;base64,second",
  width: 200,
};

/**
 * Fabric canvas가 이미지 load effect에서 사용하는 최소 메서드만 제공한다.
 * 테스트는 실제 렌더링 대신 callback 순서와 stale guard만 관찰한다.
 */
function createFakeCanvas() {
  return {
    add: vi.fn(),
    clear: vi.fn(),
    getHeight: vi.fn(() => 600),
    getWidth: vi.fn(() => 800),
    requestRenderAll: vi.fn(),
    setActiveObject: vi.fn(),
  };
}

/**
 * Fabric image 객체가 load effect에서 받는 최소 메시지만 기록한다.
 * image transform 자체는 별도 geometry 테스트의 책임이다.
 */
function createFakeImage(
  overrides?: Partial<fabric.FabricImage>,
): MockFabricImage {
  return {
    angle: 0,
    flipX: false,
    flipY: false,
    set: vi.fn(),
    ...overrides,
  } as unknown as MockFabricImage;
}

/**
 * lifecycle callback spy를 한 곳에서 만들어 테스트별 기대 호출만 비교한다.
 */
function createLifecycleCallbacks(): LifecycleCallbacks {
  return {
    onImageLoadFailed: vi.fn(),
    onImageReady: vi.fn(),
    syncObjectProbes: vi.fn(),
    updateDisplayZoomRange: vi.fn(),
  };
}

/**
 * useFabricImageLifecycle을 실제 React effect로 실행하는 테스트 컴포넌트를 만든다.
 * ref 객체들은 렌더 간 유지되어 image prop 교체 시 cleanup 동작을 관찰할 수 있다.
 */
function buildLifecycleHarness(input: {
  callbacks: LifecycleCallbacks;
  canvas: ReturnType<typeof createFakeCanvas>;
}) {
  function LifecycleHarness({ image }: { image: ImageRequest }) {
    const fabricCanvasRef = useRef(
      input.canvas,
    ) as unknown as RefObject<fabric.Canvas | null>;
    const imageObjectRef = useRef(
      null,
    ) as unknown as RefObject<fabric.FabricImage | null>;
    const loadedImageKeyRef = useRef(null) as unknown as RefObject<
      string | null
    >;
    const cropRectRef = useRef(
      null,
    ) as unknown as RefObject<fabric.Rect | null>;

    useFabricImageLifecycle({
      canvasReady: true,
      cropRectRef,
      fabricCanvasRef,
      image,
      imageObjectRef,
      loadedImageKeyRef,
      onImageLoadFailed: input.callbacks.onImageLoadFailed,
      onImageReady: input.callbacks.onImageReady,
      syncObjectProbes: input.callbacks.syncObjectProbes,
      updateDisplayZoomRange: input.callbacks.updateDisplayZoomRange,
    });

    return null;
  }

  return LifecycleHarness;
}

/**
 * React root와 DOM container 준비를 숨기고 image prop 교체만 드러낸다.
 * stale load 테스트는 같은 root에서 연속 렌더링해야 cleanup 경계를 검증할 수 있다.
 */
function renderLifecycle(input: {
  callbacks: LifecycleCallbacks;
  canvas: ReturnType<typeof createFakeCanvas>;
}) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  const LifecycleHarness = buildLifecycleHarness(input);

  return {
    render(image: ImageRequest) {
      act(() => {
        root.render(<LifecycleHarness image={image} />);
      });
    },
    unmount() {
      act(() => {
        root.unmount();
      });
      container.remove();
    },
  };
}

/**
 * 테스트에서 명시적으로 resolve/reject 시점을 제어할 수 있는 promise를 만든다.
 */
function createDeferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((promiseResolve, promiseReject) => {
    resolve = promiseResolve;
    reject = promiseReject;
  });
  return { promise, reject, resolve };
}

/**
 * React effect 내부의 await 이후 microtask를 비워 callback 호출 결과를 안정화한다.
 */
async function flushEffects() {
  await act(async () => {
    await Promise.resolve();
  });
}

describe("useFabricImageLifecycle", () => {
  let cleanup: (() => void) | undefined;

  afterEach(() => {
    cleanup?.();
    cleanup = undefined;
    vi.clearAllMocks();
  });

  it("이전 이미지 로드가 늦게 성공해도 ready callback을 호출하지 않는다", async () => {
    const callbacks = createLifecycleCallbacks();
    const canvas = createFakeCanvas();
    const firstLoad = createDeferred<MockFabricImage>();
    const secondImage = createFakeImage();
    vi.mocked(createFabricImage)
      .mockReturnValueOnce(firstLoad.promise)
      .mockResolvedValueOnce(secondImage);
    const harness = renderLifecycle({ callbacks, canvas });
    cleanup = harness.unmount;

    harness.render(FIRST_IMAGE);
    harness.render(SECOND_IMAGE);
    await flushEffects();

    expect(callbacks.onImageReady).toHaveBeenCalledWith("second");
    expect(callbacks.onImageReady).not.toHaveBeenCalledWith("first");
    expect(canvas.clear).toHaveBeenCalledTimes(1);

    firstLoad.resolve(createFakeImage());
    await flushEffects();

    expect(callbacks.onImageReady).toHaveBeenCalledTimes(1);
    expect(callbacks.onImageLoadFailed).not.toHaveBeenCalled();
    expect(canvas.clear).toHaveBeenCalledTimes(1);
  });

  it("이전 이미지 로드가 늦게 실패해도 failed callback을 호출하지 않는다", async () => {
    const callbacks = createLifecycleCallbacks();
    const canvas = createFakeCanvas();
    const firstLoad = createDeferred<MockFabricImage>();
    vi.mocked(createFabricImage)
      .mockReturnValueOnce(firstLoad.promise)
      .mockResolvedValueOnce(createFakeImage());
    const harness = renderLifecycle({ callbacks, canvas });
    cleanup = harness.unmount;

    harness.render(FIRST_IMAGE);
    harness.render(SECOND_IMAGE);
    await flushEffects();

    firstLoad.reject(new Error("stale failure"));
    await flushEffects();

    expect(callbacks.onImageReady).toHaveBeenCalledTimes(1);
    expect(callbacks.onImageReady).toHaveBeenCalledWith("second");
    expect(callbacks.onImageLoadFailed).not.toHaveBeenCalled();
  });

  it("로드한 이미지는 viewport zoom에서 cache bitmap을 확대하지 않도록 object cache를 끈다", async () => {
    const callbacks = createLifecycleCallbacks();
    const canvas = createFakeCanvas();
    const image = createFakeImage();
    vi.mocked(createFabricImage).mockResolvedValueOnce(image);
    const harness = renderLifecycle({ callbacks, canvas });
    cleanup = harness.unmount;

    harness.render(FIRST_IMAGE);
    await flushEffects();

    expect(image.set).toHaveBeenCalledWith(
      expect.objectContaining({
        objectCaching: false,
      }),
    );
  });

  it("SVG vectorSource가 있으면 Fabric parser가 만든 초기 angle과 flip을 metadata로 보존한다", async () => {
    const callbacks = createLifecycleCallbacks();
    const canvas = createFakeCanvas();
    const image = createFakeImage({
      angle: 180,
      flipX: false,
      flipY: true,
    });
    vi.mocked(createFabricImage).mockResolvedValueOnce(image);
    const harness = renderLifecycle({ callbacks, canvas });
    cleanup = harness.unmount;

    harness.render({
      ...FIRST_IMAGE,
      format: "svg",
      src: "data:image/svg+xml;charset=utf-8,%3Csvg%2F%3E",
      vectorSource: {
        kind: "svg",
        src: "data:image/svg+xml;charset=utf-8,%3Csvg%2F%3E",
      },
    });
    await flushEffects();

    const { setFabricImageMeta } = await import("../../src/fabric/fabricImage");
    expect(setFabricImageMeta).toHaveBeenCalledWith(image, {
      svgInitialAngle: 180,
      svgInitialFlipX: false,
      svgInitialFlipY: true,
      svgInitialScaleX: 1,
      svgInitialScaleY: 1,
      vectorSource: {
        kind: "svg",
        src: "data:image/svg+xml;charset=utf-8,%3Csvg%2F%3E",
      },
    });
  });
});
