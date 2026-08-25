/**
 * Fabric crop mode hook이 applyCrop에서 SVG와 non-SVG crop 경로를 올바르게 고르는지 검증한다.
 * crop 영역 정규화, active object 정리, ImageRequest 반환 계약을 함께 고정한다.
 *
 * 이 파일은 SVG zoom crop 좌표계 회귀(docs/svg-crop-regression-history.md) 의 caller-level
 * RED 도 함께 둔다. enterCropMode 가 만든 cropRect 의 size 가 image visible 영역
 * 대비 너무 작으면 (e.g. codiny zoom 24/32 시나리오) cropRegion 이 image detail 을
 * 잡지 못한다는 invariant 를 단위 수준에서 못 박는다.
 */

import type * as fabric from "fabric";
import { act, type RefObject, useRef } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  exportFabricCanvasRegion,
  exportFabricCanvasRegionWithSvgRaster,
} from "../../src/fabric/fabricExport";
import { useFabricCropMode } from "../../src/fabric/useFabricCropMode";
import { rasterizeSvgForOutput } from "../../src/image/svgRasterize";

// React act() warning을 끄기 위해 React 가 인지하는 act 환경 flag 를 켠다.
// 동일 패턴이 다른 hook 단위 테스트에서도 사용된다.
(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("../../src/fabric/fabricExport", () => ({
  exportFabricCanvasRegion: vi.fn((input) => {
    const region = {
      left: Math.round(input.region.left),
      top: Math.round(input.region.top),
      width: Math.max(1, Math.round(input.region.width)),
      height: Math.max(1, Math.round(input.region.height)),
    };
    return {
      height: region.height,
      mimeType: "image/png",
      value: "data:image/png;base64,crop",
      width: region.width,
    };
  }),
  exportFabricCanvasRegionWithSvgRaster: vi.fn(async (input) => {
    const region = {
      left: Math.round(input.region.left),
      top: Math.round(input.region.top),
      width: Math.max(1, Math.round(input.region.width)),
      height: Math.max(1, Math.round(input.region.height)),
    };
    const longest = Math.max(region.width, region.height);
    const multiplier =
      input.maxLength > 0 && longest > 0 ? input.maxLength / longest : 1;
    return {
      height: Math.max(1, Math.round(region.height * multiplier)),
      mimeType: "image/png",
      value: "data:image/png;base64,svg-crop",
      width: Math.max(1, Math.round(region.width * multiplier)),
    };
  }),
  normalizeExportRegion: vi.fn((region) => ({
    left: Math.round(region.left),
    top: Math.round(region.top),
    width: Math.max(1, Math.round(region.width)),
    height: Math.max(1, Math.round(region.height)),
  })),
}));

vi.mock("../../src/image/svgRasterize", () => ({
  rasterizeSvgForOutput: vi.fn(async (input) => ({
    height: input.height,
    mimeType: "image/png",
    src: "data:image/png;base64,svg-direct-crop",
    width: input.width,
  })),
}));

const mountedHooks: Array<{
  container: HTMLDivElement;
  root: ReturnType<typeof createRoot>;
}> = [];

/**
 * applyCrop이 사용하는 Fabric canvas 명령만 제공하는 fixture를 만든다.
 * export 전 active object 해제와 crop rect 제거 호출을 기록한다.
 * viewportTransform/setViewportTransform은 enterCropMode의 contain fit 계산이
 * 참조하므로 applyCrop 전용 테스트에는 영향 없이 기본값만 채워 둔다.
 */
function createFakeCanvas(
  activeObject: unknown,
  zoom = 1,
  size: { width: number; height: number } = { width: 300, height: 300 },
) {
  const canvas = {
    add: vi.fn(),
    discardActiveObject: vi.fn(),
    getActiveObject: vi.fn(() => activeObject),
    getHeight: vi.fn(() => size.height),
    getWidth: vi.fn(() => size.width),
    getZoom: vi.fn(() => zoom),
    remove: vi.fn(),
    requestRenderAll: vi.fn(),
    setActiveObject: vi.fn(),
    setViewportTransform: vi.fn(
      (transform: [number, number, number, number, number, number]) => {
        canvas.viewportTransform = [...transform] as [
          number,
          number,
          number,
          number,
          number,
          number,
        ];
      },
    ),
    viewportTransform: [zoom, 0, 0, zoom, 0, 0] as [
      number,
      number,
      number,
      number,
      number,
      number,
    ],
  };
  return canvas;
}

/**
 * crop 대상 image fixture를 만든다.
 * 테스트별로 vectorSource metadata만 덮어써 SVG 분기를 검증한다.
 * getCenterPoint는 enterCropMode의 contain fit 계산이 참조하며, originX/Y가
 * center이므로 left/top을 그대로 중심 좌표로 반환한다.
 */
function createFakeImage(overrides?: Record<string, unknown>) {
  const image = {
    angle: 0,
    data: undefined,
    flipX: false,
    flipY: false,
    getBoundingRect: vi.fn(() => ({
      height: 120,
      left: 10,
      top: 20,
      width: 160,
    })),
    height: 120,
    left: 90,
    originX: "center",
    originY: "center",
    selectable: false,
    scaleX: 1,
    scaleY: 1,
    top: 80,
    width: 160,
    ...overrides,
  } as Record<string, unknown> & { left: number; top: number };
  return {
    ...image,
    getCenterPoint: vi.fn(() => ({ x: image.left, y: image.top })),
  };
}

/**
 * applyCrop에 필요한 crop rect 좌표와 visibility 변경 표면을 제공한다.
 * 소수 좌표를 넣어 normalizeExportRegion까지 함께 통과시킨다.
 */
function createFakeCropRect(overrides?: Record<string, unknown>) {
  return {
    height: 60.2,
    left: 20.4,
    scaleX: 1,
    scaleY: 1,
    set: vi.fn(),
    setCoords: vi.fn(),
    top: 30.6,
    visible: true,
    width: 80.5,
    ...overrides,
  };
}

/**
 * SVG data URL 본문을 디코드해 transform 같은 crop 산식 결과를 직접 검사한다.
 */
function decodeSvgDataUrl(src: string): string {
  const [, payload = ""] = src.split(",", 2);
  return decodeURIComponent(payload);
}

/**
 * embedded data:image/svg+xml image 를 포함한 SVG vectorSource fixture 를 만든다.
 * crop 경로가 <image> 존재만으로 PNG fallback 하지 않는지 검증하는 데 사용한다.
 */
function createEmbeddedImageSvgVector(): string {
  const nestedSvg = [
    '<svg xmlns="http://www.w3.org/2000/svg" width="81" height="114" viewBox="0 0 81 114">',
    '<rect x="0" y="0" width="20" height="114" fill="#ff0000"/>',
    '<rect x="61" y="0" width="20" height="114" fill="#0000ff"/>',
    "</svg>",
  ].join("");
  const outerSvg = [
    '<svg xmlns="http://www.w3.org/2000/svg" width="81px" height="114px" viewBox="0 0 81 114">',
    '<g transform="matrix(-1 0 0 1 40.5 57)">',
    `<image href="data:image/svg+xml;base64,${btoa(nestedSvg)}" x="-40.5" y="-57" width="81" height="114"/>`,
    "</g>",
    "</svg>",
  ].join("");

  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(outerSvg)}`;
}

/**
 * useFabricCropMode를 렌더링하고 최신 hook API와 fake Fabric 객체를 반환한다.
 * 각 테스트는 반환된 applyCrop을 직접 호출해 export branch만 관찰한다.
 */
function renderCropMode(input?: {
  cropRect?: ReturnType<typeof createFakeCropRect>;
  // null을 명시적으로 넘기면(파라미터 생략과 구분) imageObjectRef가 비어 있는 상태를 재현한다.
  imageObject?: ReturnType<typeof createFakeImage> | null;
  canvasSize?: { width: number; height: number };
  zoom?: number;
}) {
  const imageObject =
    input && "imageObject" in input ? input.imageObject : createFakeImage();
  const cropRect = input?.cropRect ?? createFakeCropRect();
  const canvas = createFakeCanvas(cropRect, input?.zoom, input?.canvasSize);
  const callbacks = {
    syncObjectProbes: vi.fn(),
  };
  const hookApiRef: {
    current: ReturnType<typeof useFabricCropMode> | null;
  } = { current: null };

  function Harness() {
    const fabricCanvasRef = useRef(
      canvas,
    ) as unknown as RefObject<fabric.Canvas | null>;
    const imageObjectRef = useRef(
      imageObject,
    ) as unknown as RefObject<fabric.FabricImage | null>;
    const cropRectRef = useRef(
      cropRect,
    ) as unknown as RefObject<fabric.Rect | null>;

    hookApiRef.current = useFabricCropMode({
      cropAspectRatios: [],
      cropRectRef,
      fabricCanvasRef,
      imageObjectRef,
      mode: "crop",
      selectedCropAspectRatioKey: null,
      syncObjectProbes: callbacks.syncObjectProbes,
    });

    return null;
  }

  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(<Harness />);
  });
  mountedHooks.push({ container, root });

  const hookApi = hookApiRef.current;
  if (!hookApi) throw new Error("Crop mode hook did not mount.");

  return {
    callbacks,
    canvas,
    cropRect,
    hookApi,
    imageObject,
  };
}

describe("useFabricCropMode applyCrop export 분기", () => {
  afterEach(() => {
    for (const mountedHook of mountedHooks.splice(0)) {
      act(() => {
        mountedHook.root.unmount();
      });
      mountedHook.container.remove();
    }
    vi.clearAllMocks();
  });

  it("vectorSource가 없는 image는 기존 crop export만 호출한다", async () => {
    const { hookApi } = renderCropMode();

    const result = await hookApi.applyCrop();

    expect(result).toEqual({
      image: {
        format: "png",
        height: 60,
        src: "data:image/png;base64,crop",
        width: 81,
      },
    });
    expect(exportFabricCanvasRegion).toHaveBeenCalledWith(
      expect.objectContaining({
        maxLength: 0,
        mimeType: "image/png",
        region: {
          height: 60,
          left: 20,
          top: 31,
          width: 81,
        },
      }),
    );
    expect(exportFabricCanvasRegionWithSvgRaster).not.toHaveBeenCalled();
  });

  it("image 밖으로 벗어난 crop rect도 보이는 영역 그대로 PNG로 만든다", async () => {
    const cropRect = createFakeCropRect({
      height: 140.2,
      left: -15.4,
      top: 5.6,
      width: 210.5,
    });
    const { hookApi } = renderCropMode({ cropRect });

    const result = await hookApi.applyCrop();

    expect(result).toEqual({
      image: {
        format: "png",
        height: 140,
        src: "data:image/png;base64,crop",
        width: 211,
      },
    });
    expect(exportFabricCanvasRegion).toHaveBeenCalledWith(
      expect.objectContaining({
        region: {
          height: 140,
          left: -15,
          top: 6,
          width: 211,
        },
      }),
    );
  });

  it("vectorSource가 있는 image는 crop 결과 SVG를 현재 편집 이미지로 유지한다", async () => {
    const imageObject = createFakeImage({
      data: {
        vectorSource: {
          kind: "svg",
          src: "data:image/svg+xml;charset=utf-8,%3Csvg/%3E",
        },
      },
    });
    const { hookApi } = renderCropMode({ imageObject, zoom: 4.5 });

    const result = await hookApi.applyCrop();

    expect(result.image.format).toBe("svg");
    expect(result.image.width).toBe(362);
    expect(result.image.height).toBe(271);
    expect(result.image.src).toMatch(/^data:image\/svg\+xml;charset=utf-8,/);
    expect(decodeSvgDataUrl(result.image.src)).toContain(
      'transform="translate(-46.7677 -47.6671) scale(4.4969)"',
    );
    expect(result.image.vectorSource).toEqual({
      kind: "svg",
      src: result.image.src,
    });
    expect(exportFabricCanvasRegion).not.toHaveBeenCalled();
    expect(exportFabricCanvasRegionWithSvgRaster).not.toHaveBeenCalled();
    expect(rasterizeSvgForOutput).not.toHaveBeenCalled();
  });

  it("embedded image 를 포함한 SVG도 vector crop 결과를 우선 사용한다", async () => {
    const imageObject = createFakeImage({
      data: {
        vectorSource: {
          kind: "svg",
          src: createEmbeddedImageSvgVector(),
        },
      },
      height: 114,
      left: 90,
      scaleX: 1,
      scaleY: 1,
      top: 80,
      width: 81,
    });
    const { hookApi } = renderCropMode({ imageObject, zoom: 3 });

    const result = await hookApi.applyCrop();

    expect(result.image.src).toMatch(/^data:image\/svg\+xml;charset=utf-8,/);
    expect(result.image.vectorSource).toEqual({
      kind: "svg",
      src: result.image.src,
    });
    expect(decodeSvgDataUrl(result.image.src)).toContain(
      "data:image/svg+xml;base64,",
    );
    expect(exportFabricCanvasRegion).not.toHaveBeenCalled();
    expect(exportFabricCanvasRegionWithSvgRaster).not.toHaveBeenCalled();
  });

  it("작은 SVG crop 결과는 적용 직후 fit 표시 크기의 SVG로 만든다", async () => {
    const cropRect = createFakeCropRect({
      height: 32,
      left: 0,
      top: 0,
      width: 57,
    });
    const imageObject = createFakeImage({
      data: {
        vectorSource: {
          kind: "svg",
          src: "data:image/svg+xml;charset=utf-8,%3Csvg/%3E",
        },
      },
    });
    const { hookApi } = renderCropMode({
      canvasSize: { width: 600, height: 500 },
      cropRect,
      imageObject,
      zoom: 1.46,
    });

    const result = await hookApi.applyCrop();

    expect(result.image.format).toBe("svg");
    expect(result.image.width).toBe(468);
    expect(result.image.height).toBe(263);
    expect(result.image.src).toMatch(/^data:image\/svg\+xml;charset=utf-8,/);
    expect(rasterizeSvgForOutput).not.toHaveBeenCalled();
  });

  it("회전된 SVG는 안전한 raster crop 경로로 fallback한다", async () => {
    const cropRect = createFakeCropRect({
      height: 60,
      left: 0,
      top: 0,
      width: 80,
    });
    const imageObject = createFakeImage({
      angle: 90,
      data: {
        vectorSource: {
          kind: "svg",
          src: "data:image/svg+xml;charset=utf-8,%3Csvg/%3E",
        },
      },
    });
    const { canvas, hookApi } = renderCropMode({
      cropRect,
      imageObject,
      zoom: 4.5,
    });

    const result = await hookApi.applyCrop();

    expect(result.image.format).toBe("png");
    expect(result.image.src).toBe("data:image/png;base64,svg-crop");
    expect(exportFabricCanvasRegionWithSvgRaster).toHaveBeenCalledWith({
      canvas,
      imageObject,
      maxLength: 360,
      region: {
        height: 60,
        left: 0,
        top: 0,
        width: 80,
      },
      vectorSrc: "data:image/svg+xml;charset=utf-8,%3Csvg/%3E",
    });
  });
});

describe("useFabricCropMode enterCropMode 성공 여부", () => {
  afterEach(() => {
    for (const mountedHook of mountedHooks.splice(0)) {
      act(() => {
        mountedHook.root.unmount();
      });
      mountedHook.container.remove();
    }
    vi.clearAllMocks();
  });

  it("canvas와 image object가 모두 있으면 crop rect를 만들고 true를 반환한다", () => {
    const { canvas, hookApi } = renderCropMode();

    let entered: boolean | undefined;
    act(() => {
      entered = hookApi.enterCropMode();
    });

    expect(entered).toBe(true);
    expect(canvas.add).toHaveBeenCalledTimes(1);
  });

  it("image object가 없으면 crop rect를 만들지 않고 false를 반환한다", () => {
    const { canvas, hookApi } = renderCropMode({ imageObject: null });

    let entered: boolean | undefined;
    act(() => {
      entered = hookApi.enterCropMode();
    });

    expect(entered).toBe(false);
    expect(canvas.add).not.toHaveBeenCalled();
  });
});

/**
 * SVG zoom crop 좌표계 회귀(docs/svg-crop-regression-history.md) caller-level RED.
 *
 * codiny.svg(intrinsic 91×114) 를 wheel zoom 으로 maxDisplayZoom 까지 끌어올린
 * 직후 Apply crop 을 누르면 cropRegion 이 image 본체 안쪽 작은 영역(약 14×17)
 * 으로 좁혀져 detail(stroke) 을 잡지 못하는 회귀가 e2e 에서 재현된다
 * (`Received: 0`).
 *
 * TASK 2 재진단(docs/svg-crop-regression-history.md) 결과:
 * - enterCropMode 시점에 wheel zoom 으로 saturate 된 canvasZoom=32.73 과
 *   viewportTransform=[32.73, 0, 0, 32.73, -20157.22, -9495.06] 가
 *   적용되어 있고, 캔버스 DOM 은 1270×598.
 * - getInitialCropBounds 가 visible canvas 1270/32.73 ≈ 38.8 fabric px 와
 *   image 91×114 의 교집합(약 37.94×17.41)을 반환한다.
 * - getInitialCropRect 가 image aspect ratio(91/114=0.798)에 맞춰
 *   17.41 × 0.798 = 13.90 너비로 줄여 cropRect 를 만든다.
 * - applyCrop 직전에 ResizeObserver 가 fire 해 applyDisplayViewportFit 이
 *   viewportTransform 을 displayScale=4.1121 로 reset 하지만, cropRect 는
 *   13.90×17.41(fabric coord)로 그대로 남는다.
 *
 * 회귀 invariant: 사용자가 crop rect 를 손대지 않은 상태에서 만들어진
 * cropRegion 은 image bounding rect 의 80% 이상을 덮어야 한다. 그래야 image
 * 외곽 stroke 가 결과 SVG 에 포함된다. e2e snapshot 의 14×17 결과는 91×114 의
 * 약 15% × 15% 에 불과해 stroke 를 모두 놓친다.
 */
describe("SVG zoom crop 좌표계 회귀: codiny wheel zoom 직후 enterCropMode→applyCrop", () => {
  afterEach(() => {
    for (const mountedHook of mountedHooks.splice(0)) {
      act(() => {
        mountedHook.root.unmount();
      });
      mountedHook.container.remove();
    }
    vi.clearAllMocks();
  });

  it("codiny wheel zoom saturate 직후의 viewport 상태에서 enterCropMode→applyCrop 이 만든 cropRegion 은 image visible 영역의 80% 이상을 덮어야 한다", async () => {
    // 아래 입력값은 _task2_probe 진단(임시 e2e)으로 캡처한 enterCropMode 직전
    // canvas 상태 그대로다. e2e 측정 spec(svg-zoom-crop-measurement.spec.ts)
    // 의 codiny zoom 24 결과와 동일한 cropInnerBounds(13.90×17.41) 를 단위에서
    // 재현한다.
    const wheelSaturatedZoom = 32.73263157894737;
    const wheelSaturatedViewportTransform: [
      number,
      number,
      number,
      number,
      number,
      number,
    ] = [
      wheelSaturatedZoom,
      0,
      0,
      wheelSaturatedZoom,
      -20157.221052631583,
      -9495.056842105269,
    ];
    const realCanvasWidth = 1270;
    const realCanvasHeight = 598;
    const imageBoundingRect = {
      left: 589.5,
      top: 242,
      width: 91,
      height: 114,
    };

    const cropApplyInput = await runEnterAndApplyCrop({
      canvasZoom: wheelSaturatedZoom,
      canvasViewportTransform: wheelSaturatedViewportTransform,
      canvasWidth: realCanvasWidth,
      canvasHeight: realCanvasHeight,
      imageBoundingRect,
      imageNatural: { width: 91, height: 114 },
      imagePosition: { left: 635, top: 299 },
      vectorSrc: "data:image/svg+xml;charset=utf-8,%3Csvg/%3E",
    });

    // 회귀 invariant: cropRegion 너비/높이는 image visible 영역의 80% 이상.
    // e2e snapshot 의 14×17 은 91×114 대비 15% × 15% 수준이라 RED.
    // GREEN 임계로 80% 를 잡은 이유: codiny zoom 16 의 cropRegion 16×20 도
    // 18% × 18% 수준이지만 dark px 54726 이 살아남는다. 즉 단순히 stroke 가
    // 포함된다는 사실만으로는 invariant 를 강하게 잡을 수 없다. 따라서 사용자
    // 의도("image 거의 전체를 crop 한다")에 가장 가까운 기준으로 80% 를 둔다.
    // TASK 3 fix 가 도입되면 cropRegion 은 imageBoundingRect 와 거의 같은
    // 91×114 가 될 것이므로 80% 임계는 통과한다.
    expect(cropApplyInput.cropRegion.width).toBeGreaterThanOrEqual(
      imageBoundingRect.width * 0.8,
    );
    expect(cropApplyInput.cropRegion.height).toBeGreaterThanOrEqual(
      imageBoundingRect.height * 0.8,
    );
  });
});

/**
 * enterCropMode → applyCrop 까지 한 번 흘려 lastCropApplySnapshot 의 입력을
 * 그대로 반환한다. SVG zoom crop 회귀 단위 검증의 공통 진입점이다.
 * 호출자는 canvas viewport state(zoom / transform / size) 와 image bounds 를
 * 지정해 e2e 측정 스냅샷의 viewport 상태를 재현한다.
 */
async function runEnterAndApplyCrop(input: {
  canvasZoom: number;
  canvasViewportTransform: [number, number, number, number, number, number];
  canvasWidth: number;
  canvasHeight: number;
  imageBoundingRect: {
    left: number;
    top: number;
    width: number;
    height: number;
  };
  imageNatural: { width: number; height: number };
  imagePosition: { left: number; top: number };
  vectorSrc: string;
}) {
  const canvas = createReproducibleCanvas({
    zoom: input.canvasZoom,
    viewportTransform: input.canvasViewportTransform,
    width: input.canvasWidth,
    height: input.canvasHeight,
  });
  const imageObject = createReproducibleImage({
    boundingRect: input.imageBoundingRect,
    natural: input.imageNatural,
    position: input.imagePosition,
    vectorSrc: input.vectorSrc,
  });
  const callbacks = {
    syncObjectProbes: vi.fn(),
  };
  const hookApiRef: {
    current: ReturnType<typeof useFabricCropMode> | null;
  } = { current: null };

  function Harness() {
    const fabricCanvasRef = useRef(
      canvas,
    ) as unknown as RefObject<fabric.Canvas | null>;
    const imageObjectRef = useRef(
      imageObject,
    ) as unknown as RefObject<fabric.FabricImage | null>;
    const cropRectRef = useRef(null) as RefObject<fabric.Rect | null>;

    hookApiRef.current = useFabricCropMode({
      cropAspectRatios: [],
      cropRectRef,
      fabricCanvasRef,
      imageObjectRef,
      mode: "crop",
      selectedCropAspectRatioKey: null,
      syncObjectProbes: callbacks.syncObjectProbes,
    });

    return null;
  }

  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(<Harness />);
  });
  mountedHooks.push({ container, root });

  const hookApi = hookApiRef.current;
  if (!hookApi) throw new Error("Crop mode hook 이 mount 되지 않았다.");

  await act(async () => {
    hookApi.enterCropMode();
  });
  await act(async () => {
    await hookApi.applyCrop();
  });

  const snapshot = hookApiRef.current?.lastCropApplySnapshot;
  if (!snapshot) throw new Error("lastCropApplySnapshot 이 기록되지 않았다.");
  return snapshot;
}

/**
 * useFabricCropMode 가 enterCropMode 에서 사용하는 fabric.Canvas 표면만 채운 mock.
 * getVisibleCanvasRect 는 viewportTransform / getWidth / getHeight 만 참조하므로
 * 그 셋만 실제 값으로 두고 나머지는 no-op 으로 둔다. SVG crop 분기는 PNG raster
 * fallback 을 호출하지 않으므로 toDataURL 류는 필요 없다.
 */
function createReproducibleCanvas(input: {
  zoom: number;
  viewportTransform: [number, number, number, number, number, number];
  width: number;
  height: number;
}): fabric.Canvas {
  // viewportTransform 과 zoom 은 enterCropMode 안의 applyDisplayViewportFit 호출이
  // 실제 fabric.Canvas 처럼 갱신할 수 있도록 mutable 한 상태로 둔다.
  // setViewportTransform 은 transform[0]/[3] 로부터 zoom 을 동기화한다.
  const state: {
    viewportTransform: [number, number, number, number, number, number];
    zoom: number;
  } = {
    viewportTransform: [...input.viewportTransform] as [
      number,
      number,
      number,
      number,
      number,
      number,
    ],
    zoom: input.zoom,
  };
  const canvas = {
    add: vi.fn(),
    discardActiveObject: vi.fn(),
    getActiveObject: vi.fn(() => null),
    getHeight: vi.fn(() => input.height),
    getWidth: vi.fn(() => input.width),
    getZoom: vi.fn(() => state.zoom),
    remove: vi.fn(),
    requestRenderAll: vi.fn(),
    setActiveObject: vi.fn(),
    setViewportTransform: vi.fn(
      (transform: [number, number, number, number, number, number]) => {
        state.viewportTransform = [...transform] as [
          number,
          number,
          number,
          number,
          number,
          number,
        ];
        state.zoom = transform[0];
        canvas.viewportTransform = state.viewportTransform;
      },
    ),
    viewportTransform: state.viewportTransform,
  } as unknown as fabric.Canvas & {
    viewportTransform: [number, number, number, number, number, number];
  };
  return canvas;
}

/**
 * codiny 와 같은 vectorSource SVG image 를 흉내낸 mock.
 * applyCrop 안의 createCroppedSvgImageRequest 는 imageObject 의 left/top/scale,
 * originX/Y, width/height, getBoundingRect 만 참조한다. data.vectorSource 가
 * 있어야 SVG vector crop 분기를 탄다.
 */
function createReproducibleImage(input: {
  boundingRect: { left: number; top: number; width: number; height: number };
  natural: { width: number; height: number };
  position: { left: number; top: number };
  vectorSrc: string;
}): fabric.FabricImage {
  // applyDisplayViewportFit 은 imageObject.getCenterPoint() 를 사용한다.
  // originX/Y=center 이므로 left/top 이 곧 center 다.
  return {
    angle: 0,
    data: {
      vectorSource: { kind: "svg", src: input.vectorSrc },
    },
    flipX: false,
    flipY: false,
    getBoundingRect: vi.fn(() => input.boundingRect),
    getCenterPoint: vi.fn(() => ({
      x: input.position.left,
      y: input.position.top,
    })),
    height: input.natural.height,
    left: input.position.left,
    originX: "center",
    originY: "center",
    scaleX: 1,
    scaleY: 1,
    selectable: false,
    top: input.position.top,
    width: input.natural.width,
  } as unknown as fabric.FabricImage;
}
