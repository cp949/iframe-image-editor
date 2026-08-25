/**
 * Fabric editor handle hook이 외부 명령형 API 계약을 지키는지 검증한다.
 * export 중 임시 상태 복원과 reset/rotate/flip 반환값을 고정한다.
 */

import type * as fabric from "fabric";
import { act, createRef, type RefObject, useRef } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  exportFabricCanvasRegion,
  exportFabricCanvasRegionAsSvg,
  exportFabricCanvasRegionWithSvgRaster,
} from "../../src/fabric/fabricExport";
import type { FabricEditorHandle } from "../../src/fabric/fabricTypes";
import { applyDisplayViewportFit } from "../../src/fabric/fabricViewport";
import { useFabricEditorHandle } from "../../src/fabric/useFabricEditorHandle";

vi.mock("../../src/fabric/fabricExport", () => ({
  exportFabricCanvasRegion: vi.fn(() => ({
    height: 80,
    mimeType: "image/png",
    value: "data:image/png;base64,result",
    width: 100,
  })),
  // preferred export가 SVG 분기를 탔는지 단언하기 위한 mock.
  // vectorSource가 있고 transform이 SVG-safe일 때만 호출되어야 한다.
  exportFabricCanvasRegionAsSvg: vi.fn(() => ({
    height: 80,
    mimeType: "image/svg+xml",
    value: "data:image/svg+xml;charset=utf-8,%3Csvg%2F%3E",
    width: 100,
  })),
  // RM-042: vectorSource가 없으면 호출되지 않아야 하는 SVG-aware helper.
  // 단위 테스트에서 not.toHaveBeenCalled로 negative invariant를 고정한다.
  exportFabricCanvasRegionWithSvgRaster: vi.fn(async () => ({
    height: 80,
    mimeType: "image/png",
    value: "data:image/png;base64,svg-raster",
    width: 100,
  })),
  getObjectExportRegion: vi.fn(() => ({
    height: 80,
    left: 0,
    top: 0,
    width: 100,
  })),
}));

vi.mock("../../src/fabric/fabricViewport", () => ({
  applyDisplayViewportFit: vi.fn(),
  rectFromBounds: vi.fn((bounds) => bounds),
}));

const mountedHandles: Array<{
  container: HTMLDivElement;
  root: ReturnType<typeof createRoot>;
}> = [];

/**
 * handle hook이 호출하는 canvas 명령을 기록하는 fixture를 만든다.
 * active object 교체와 render 요청 순서를 단언할 수 있게 spy로 구성한다.
 */
function createFakeCanvas(activeObject: unknown) {
  return {
    discardActiveObject: vi.fn(),
    getActiveObject: vi.fn(() => activeObject),
    getHeight: vi.fn(() => 600),
    getWidth: vi.fn(() => 800),
    requestRenderAll: vi.fn(),
    setActiveObject: vi.fn(),
  };
}

/**
 * Fabric image handle 명령이 읽고 쓰는 최소 객체 표면을 제공한다.
 * set 호출 기록으로 reset이 transform을 초기화했는지 확인한다.
 */
function createFakeImage(overrides?: Record<string, unknown>) {
  return {
    angle: 0,
    data: undefined,
    flipX: false,
    flipY: false,
    height: 80,
    getBoundingRect: vi.fn(() => ({
      height: 80,
      left: 0,
      top: 0,
      width: 100,
    })),
    getCenterPoint: vi.fn(() => ({ x: 50, y: 40 })),
    rotate: vi.fn(),
    scaleX: 1,
    scaleY: 1,
    set: vi.fn(),
    setCoords: vi.fn(),
    width: 100,
    ...overrides,
  };
}

/**
 * crop rect visibility 변경을 기록하는 fixture를 만든다.
 * export 후 visible 값이 원래대로 복원되는지 확인할 때 사용한다.
 */
function createFakeCropRect() {
  return {
    set: vi.fn(),
    visible: true,
  };
}

/**
 * useFabricEditorHandle을 렌더링하고 외부 ref로 handle을 노출한다.
 * 각 테스트는 필요한 fake Fabric 객체만 바꿔 public command 결과를 관찰한다.
 */
function renderHandle(input: {
  activeObject?: unknown;
  cropRect?: ReturnType<typeof createFakeCropRect> | null;
  imageObject?: ReturnType<typeof createFakeImage> | null;
}) {
  const handleRef = createRef<FabricEditorHandle>();
  const imageObject = input.imageObject ?? createFakeImage();
  const cropRect =
    input.cropRect === undefined ? createFakeCropRect() : input.cropRect;
  const activeObject =
    "activeObject" in input ? input.activeObject : imageObject;
  const canvas = createFakeCanvas(activeObject);
  const callbacks = {
    applyCrop: vi.fn(),
    cancelCropMode: vi.fn(),
    enterCropMode: vi.fn(),
    syncObjectProbes: vi.fn(),
    updateDisplayZoomRange: vi.fn(),
  };

  function HandleHarness() {
    const fabricCanvasRef = useRef(
      canvas,
    ) as unknown as RefObject<fabric.Canvas | null>;
    const imageObjectRef = useRef(
      imageObject,
    ) as unknown as RefObject<fabric.FabricImage | null>;
    const loadedImageKeyRef = useRef("loaded-key") as unknown as RefObject<
      string | null
    >;
    const cropRectRef = useRef(
      cropRect,
    ) as unknown as RefObject<fabric.Rect | null>;

    useFabricEditorHandle({
      applyCrop: callbacks.applyCrop,
      cancelCropMode: callbacks.cancelCropMode,
      cropRectRef,
      enterCropMode: callbacks.enterCropMode,
      fabricCanvasRef,
      imageObjectRef,
      loadedImageKeyRef,
      ref: handleRef,
      syncObjectProbes: callbacks.syncObjectProbes,
      updateDisplayZoomRange: callbacks.updateDisplayZoomRange,
    });

    return null;
  }

  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(<HandleHarness />);
  });
  mountedHandles.push({ container, root });

  return {
    callbacks,
    canvas,
    cropRect,
    handleRef,
    imageObject,
  };
}

describe("useFabricEditorHandle", () => {
  afterEach(() => {
    for (const mountedHandle of mountedHandles.splice(0)) {
      act(() => {
        mountedHandle.root.unmount();
      });
      mountedHandle.container.remove();
    }
    vi.clearAllMocks();
  });

  it("exportResult는 crop rect를 숨긴 뒤 원래 visible과 active object를 복원한다", async () => {
    const { callbacks, canvas, cropRect, handleRef, imageObject } =
      renderHandle({});

    const result = await handleRef.current?.exportResult({
      maxLength: 128,
      mimeType: "image/png",
    });

    expect(result).toEqual({
      height: 80,
      mimeType: "image/png",
      value: "data:image/png;base64,result",
      width: 100,
    });
    expect(cropRect?.set).toHaveBeenNthCalledWith(1, { visible: false });
    expect(cropRect?.set).toHaveBeenNthCalledWith(2, { visible: true });
    expect(canvas.discardActiveObject).toHaveBeenCalledTimes(1);
    expect(canvas.setActiveObject).toHaveBeenCalledWith(imageObject);
    expect(callbacks.syncObjectProbes).toHaveBeenCalledTimes(1);
    expect(exportFabricCanvasRegion).toHaveBeenCalledWith(
      expect.objectContaining({ maxLength: 128 }),
    );
  });

  it("exportResult 이전 active object가 없으면 crop rect를 새로 선택하지 않는다", async () => {
    const { canvas, handleRef } = renderHandle({ activeObject: null });

    await handleRef.current?.exportResult({
      maxLength: 128,
      mimeType: "image/png",
    });

    expect(canvas.setActiveObject).not.toHaveBeenCalled();
  });

  it("vectorSource가 없는 image의 exportResult는 SVG raster helper를 호출하지 않는다", async () => {
    // RM-042 TASK-03 invariant: 비-SVG 경로(meta 또는 vectorSource 부재)는 기존
    // exportFabricCanvasRegion 흐름만 사용해야 하며, SVG-aware helper는 절대
    // 호출되지 않아야 한다. `if (meta?.vectorSource)` 가드가 제거되면 본 테스트가
    // 실패해 회귀를 막는다.
    const { handleRef } = renderHandle({});

    await handleRef.current?.exportResult({
      maxLength: 256,
      mimeType: "image/png",
    });

    expect(exportFabricCanvasRegion).toHaveBeenCalledTimes(1);
    expect(exportFabricCanvasRegionWithSvgRaster).not.toHaveBeenCalled();
  });

  it("vectorSource가 있는 image의 exportResult는 SVG raster helper 결과를 반환한다", async () => {
    const imageObject = createFakeImage({
      data: {
        vectorSource: {
          kind: "svg",
          src: "data:image/svg+xml;charset=utf-8,%3Csvg/%3E",
        },
      },
    });
    const { canvas, handleRef } = renderHandle({ imageObject });

    const result = await handleRef.current?.exportResult({
      maxLength: 512,
      mimeType: "image/png",
    });

    expect(result).toEqual({
      height: 80,
      mimeType: "image/png",
      value: "data:image/png;base64,svg-raster",
      width: 100,
    });
    expect(exportFabricCanvasRegion).not.toHaveBeenCalled();
    expect(exportFabricCanvasRegionWithSvgRaster).toHaveBeenCalledWith({
      canvas,
      imageObject,
      maxLength: 512,
      region: {
        height: 80,
        left: 0,
        top: 0,
        width: 100,
      },
      vectorSrc: "data:image/svg+xml;charset=utf-8,%3Csvg/%3E",
    });
  });

  it("이미지에 vectorSource가 없으면 preferred export에서 PNG export만 사용한다", async () => {
    // SVG 가능 여부 판정이 vectorSource 부재로 false가 되는 경로.
    // SVG export helper는 호출되어선 안 되고, PNG late-rasterize도 함께 침묵해야 한다.
    const { handleRef } = renderHandle({});
    const handle = handleRef.current;
    if (!handle) throw new Error("Fabric handle expected.");

    const result = await handle.exportPreferredResult({
      maxLength: 640,
      mimeType: "image/png",
    });

    expect(result.mimeType).toBe("image/png");
    expect(exportFabricCanvasRegion).toHaveBeenCalledTimes(1);
    expect(exportFabricCanvasRegionAsSvg).not.toHaveBeenCalled();
  });

  it("이미지에 vectorSource가 있으면 preferred export에서 SVG export를 우선 사용한다", async () => {
    // SVG-safe transform(angle 0, flip 없음, 균등 scale) 상태에서 vectorSource가 있을 때
    // preferred 분기가 SVG export로 응답해야 한다.
    const imageObject = createFakeImage({
      data: {
        vectorSource: {
          kind: "svg",
          src: "data:image/svg+xml;charset=utf-8,%3Csvg/%3E",
        },
      },
    });
    const { handleRef } = renderHandle({ imageObject });
    const handle = handleRef.current;
    if (!handle) throw new Error("Fabric handle expected.");

    const result = await handle.exportPreferredResult({
      maxLength: 640,
      mimeType: "image/png",
    });

    expect(result).toEqual(
      expect.objectContaining({
        mimeType: "image/svg+xml",
        value: expect.stringMatching(/^data:image\/svg\+xml/),
      }),
    );
    expect(exportFabricCanvasRegionAsSvg).toHaveBeenCalledTimes(1);
    expect(exportFabricCanvasRegion).not.toHaveBeenCalled();
  });

  it("Fabric parser가 만든 baseline angle과 flip만 있는 이미지는 SVG export를 유지한다", async () => {
    // 사용자가 아무 편집도 하지 않은 상태라면 Fabric parser가 만든 초기 transform이
    // 0/false가 아니어도 SVG 원본을 그대로 host에 전달해야 한다.
    const imageObject = createFakeImage({
      angle: 180,
      flipY: true,
      data: {
        svgInitialAngle: 180,
        svgInitialFlipX: false,
        svgInitialFlipY: true,
        vectorSource: {
          kind: "svg",
          src: "data:image/svg+xml;charset=utf-8,%3Csvg/%3E",
        },
      },
    });
    const { handleRef } = renderHandle({ imageObject });
    const handle = handleRef.current;
    if (!handle) throw new Error("Fabric handle expected.");

    const result = await handle.exportPreferredResult({
      maxLength: 640,
      mimeType: "image/png",
    });

    expect(result).toEqual(
      expect.objectContaining({
        mimeType: "image/svg+xml",
        value: expect.stringMatching(/^data:image\/svg\+xml/),
      }),
    );
    expect(exportFabricCanvasRegionAsSvg).toHaveBeenCalledTimes(1);
    expect(exportFabricCanvasRegionWithSvgRaster).not.toHaveBeenCalled();
  });

  it("SVG export 실패 시 preferred export는 PNG로 fallback한다", async () => {
    // SVG export가 던져도 host로 export_failed가 새지 않고 같은 호출 안에서 PNG 경로로 닫혀야 한다.
    // vectorSource가 살아 있으므로 PNG fallback은 SVG raster helper를 통해 수행된다.
    vi.mocked(exportFabricCanvasRegionAsSvg).mockImplementationOnce(() => {
      throw new Error("svg export failed");
    });
    const imageObject = createFakeImage({
      data: {
        vectorSource: {
          kind: "svg",
          src: "data:image/svg+xml;charset=utf-8,%3Csvg/%3E",
        },
      },
    });
    const { handleRef } = renderHandle({ imageObject });
    const handle = handleRef.current;
    if (!handle) throw new Error("Fabric handle expected.");

    const result = await handle.exportPreferredResult({
      maxLength: 640,
      mimeType: "image/png",
    });

    expect(result.mimeType).toBe("image/png");
    expect(result.value).toMatch(/^data:image\/png/);
    expect(exportFabricCanvasRegionAsSvg).toHaveBeenCalledTimes(1);
    expect(exportFabricCanvasRegionWithSvgRaster).toHaveBeenCalledTimes(1);
  });

  it("회전된 이미지는 vectorSource가 있어도 preferred export에서 PNG로 fallback한다", async () => {
    // SVG-safe predicate에서 회전이 잡혀 SVG export가 시도조차 되지 않아야 한다.
    const imageObject = createFakeImage({
      angle: 90,
      data: {
        vectorSource: {
          kind: "svg",
          src: "data:image/svg+xml;charset=utf-8,%3Csvg/%3E",
        },
      },
    });
    const { handleRef } = renderHandle({ imageObject });
    const handle = handleRef.current;
    if (!handle) throw new Error("Fabric handle expected.");

    const result = await handle.exportPreferredResult({
      maxLength: 640,
      mimeType: "image/png",
    });

    expect(result.mimeType).toBe("image/png");
    expect(exportFabricCanvasRegionAsSvg).not.toHaveBeenCalled();
    expect(exportFabricCanvasRegionWithSvgRaster).toHaveBeenCalledTimes(1);
  });

  it("flip된 이미지는 vectorSource가 있어도 preferred export에서 PNG로 fallback한다", async () => {
    // flipX/flipY는 SVG export 결과의 시각적 동치를 담보하기 어려워 PNG로 닫는다.
    const imageObject = createFakeImage({
      flipX: true,
      data: {
        vectorSource: {
          kind: "svg",
          src: "data:image/svg+xml;charset=utf-8,%3Csvg/%3E",
        },
      },
    });
    const { handleRef } = renderHandle({ imageObject });
    const handle = handleRef.current;
    if (!handle) throw new Error("Fabric handle expected.");

    const result = await handle.exportPreferredResult({
      maxLength: 640,
      mimeType: "image/png",
    });

    expect(result.mimeType).toBe("image/png");
    expect(exportFabricCanvasRegionAsSvg).not.toHaveBeenCalled();
    expect(exportFabricCanvasRegionWithSvgRaster).toHaveBeenCalledTimes(1);
  });

  it("초기 baseline flip과 달라진 이미지는 현재 flip이 false여도 PNG로 fallback한다", async () => {
    // Fabric parser baseline이 true인 SVG는 사용자가 flip을 누르면 현재값이 false가 된다.
    // 절대 flip 값이 아니라 baseline 대비 delta를 봐야 사용자 flip을 놓치지 않는다.
    const imageObject = createFakeImage({
      flipX: false,
      data: {
        svgInitialFlipX: true,
        svgInitialFlipY: false,
        vectorSource: {
          kind: "svg",
          src: "data:image/svg+xml;charset=utf-8,%3Csvg/%3E",
        },
      },
    });
    const { handleRef } = renderHandle({ imageObject });
    const handle = handleRef.current;
    if (!handle) throw new Error("Fabric handle expected.");

    const result = await handle.exportPreferredResult({
      maxLength: 640,
      mimeType: "image/png",
    });

    expect(result.mimeType).toBe("image/png");
    expect(exportFabricCanvasRegionAsSvg).not.toHaveBeenCalled();
    expect(exportFabricCanvasRegionWithSvgRaster).toHaveBeenCalledTimes(1);
  });

  it("초기 baseline flipY와 달라진 이미지도 PNG로 fallback한다", async () => {
    const imageObject = createFakeImage({
      flipY: false,
      data: {
        svgInitialFlipX: false,
        svgInitialFlipY: true,
        vectorSource: {
          kind: "svg",
          src: "data:image/svg+xml;charset=utf-8,%3Csvg/%3E",
        },
      },
    });
    const { handleRef } = renderHandle({ imageObject });
    const handle = handleRef.current;
    if (!handle) throw new Error("Fabric handle expected.");

    const result = await handle.exportPreferredResult({
      maxLength: 640,
      mimeType: "image/png",
    });

    expect(result.mimeType).toBe("image/png");
    expect(exportFabricCanvasRegionAsSvg).not.toHaveBeenCalled();
    expect(exportFabricCanvasRegionWithSvgRaster).toHaveBeenCalledTimes(1);
  });

  it("비균등 scale 이미지는 vectorSource가 있어도 preferred export에서 PNG로 fallback한다", async () => {
    // 초기 SVG scale과 다른 비균등 scale은 사용자 편집 transform이므로 PNG late-rasterize로 닫는다.
    const imageObject = createFakeImage({
      scaleX: 1.2,
      scaleY: 0.8,
      data: {
        svgInitialScaleX: 1,
        svgInitialScaleY: 1,
        vectorSource: {
          kind: "svg",
          src: "data:image/svg+xml;charset=utf-8,%3Csvg/%3E",
        },
      },
    });
    const { handleRef } = renderHandle({ imageObject });
    const handle = handleRef.current;
    if (!handle) throw new Error("Fabric handle expected.");

    const result = await handle.exportPreferredResult({
      maxLength: 640,
      mimeType: "image/png",
    });

    expect(result.mimeType).toBe("image/png");
    expect(exportFabricCanvasRegionAsSvg).not.toHaveBeenCalled();
    expect(exportFabricCanvasRegionWithSvgRaster).toHaveBeenCalledTimes(1);
  });

  it("초기 SVG viewport 때문에 비균등 scale인 이미지는 preferred export에서 SVG를 유지한다", async () => {
    // Fabric parser가 만든 초기 scale은 편집 transform이 아니라 SVG 고유 viewport 매핑이다.
    // 사용자가 건드리지 않은 상태라면 scaleX와 scaleY가 달라도 SVG 응답을 유지해야 한다.
    const imageObject = createFakeImage({
      scaleX: 0.316,
      scaleY: 0.441,
      data: {
        svgInitialScaleX: 0.316,
        svgInitialScaleY: 0.441,
        vectorSource: {
          kind: "svg",
          src: "data:image/svg+xml;charset=utf-8,%3Csvg/%3E",
        },
      },
    });
    const { handleRef } = renderHandle({ imageObject });
    const handle = handleRef.current;
    if (!handle) throw new Error("Fabric handle expected.");

    const result = await handle.exportPreferredResult({
      maxLength: 640,
      mimeType: "image/png",
    });

    expect(result).toEqual(
      expect.objectContaining({
        mimeType: "image/svg+xml",
        value: expect.stringMatching(/^data:image\/svg\+xml/),
      }),
    );
    expect(exportFabricCanvasRegionAsSvg).toHaveBeenCalledTimes(1);
    expect(exportFabricCanvasRegionWithSvgRaster).not.toHaveBeenCalled();
  });

  it("resetView는 이미지 transform을 초기화하고 display zoom range를 갱신한다", () => {
    const { callbacks, canvas, handleRef, imageObject } = renderHandle({});

    const didReset = handleRef.current?.resetView();

    expect(didReset).toBe(true);
    expect(imageObject.set).toHaveBeenCalledWith({
      angle: 0,
      flipX: false,
      flipY: false,
      scaleX: 1,
      scaleY: 1,
    });
    expect(applyDisplayViewportFit).toHaveBeenCalled();
    expect(callbacks.updateDisplayZoomRange).toHaveBeenCalled();
    expect(canvas.setActiveObject).toHaveBeenCalledWith(imageObject);
    expect(callbacks.syncObjectProbes).toHaveBeenCalledTimes(1);
  });

  it("active object가 없으면 rotate와 flip은 false를 반환하고 dirty 경로를 열지 않는다", () => {
    const { canvas, handleRef } = renderHandle({
      activeObject: null,
    });

    expect(handleRef.current?.rotateActiveObject(90)).toBe(false);
    expect(handleRef.current?.flipActiveObject("x")).toBe(false);
    expect(canvas.requestRenderAll).not.toHaveBeenCalled();
  });

  it("정밀 transform API는 실제 값이 바뀔 때만 true를 반환한다", () => {
    const imageObject = createFakeImage({
      angle: 10,
      height: 50,
      scaleX: 1,
      scaleY: 1,
      width: 100,
    });
    const { canvas, handleRef } = renderHandle({ imageObject });

    expect(handleRef.current?.getActiveImageTransform()).toEqual({
      angle: 10,
      height: 50,
      naturalHeight: 50,
      naturalWidth: 100,
      scalePercent: 100,
      width: 100,
    });
    expect(
      handleRef.current?.setActiveImageScale({
        height: 100,
        scalePercent: 200,
        width: 200,
      }),
    ).toBe(true);
    expect(imageObject.set).toHaveBeenCalledWith({ scaleX: 2, scaleY: 2 });
    expect(handleRef.current?.setActiveImageAngle(375)).toBe(true);
    expect(imageObject.rotate).toHaveBeenCalledWith(15);

    imageObject.scaleX = 2;
    imageObject.scaleY = 2;
    imageObject.angle = 15;
    expect(
      handleRef.current?.setActiveImageScale({
        height: 100,
        scalePercent: 200,
        width: 200,
      }),
    ).toBe(false);
    expect(handleRef.current?.setActiveImageAngle(15)).toBe(false);
    expect(canvas.requestRenderAll).toHaveBeenCalledTimes(2);
  });
});
