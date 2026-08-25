/**
 * SVG crop 적용 orchestration이 vector crop 우선 경로와 PNG fallback 경로를
 * 올바르게 고르는지 검증한다.
 */

import type * as fabric from "fabric";
import { afterEach, describe, expect, it, vi } from "vitest";
import { exportFabricCanvasRegionWithSvgRaster } from "../../src/fabric/fabricExport";
import { applySvgCropIfPossible } from "../../src/fabric/fabricSvgCropApply";

vi.mock("../../src/fabric/fabricExport", () => ({
  exportFabricCanvasRegionWithSvgRaster: vi.fn(async (input) => ({
    height: input.region.height,
    mimeType: "image/png",
    value: "data:image/png;base64,svg-crop",
    width: input.region.width,
  })),
}));

/**
 * applySvgCropIfPossible이 참조하는 Fabric canvas 표면만 제공한다.
 */
function createFakeCanvas(
  zoom = 1,
  size: { width: number; height: number } = { width: 300, height: 300 },
) {
  return {
    getHeight: vi.fn(() => size.height),
    getWidth: vi.fn(() => size.width),
    getZoom: vi.fn(() => zoom),
    viewportTransform: [zoom, 0, 0, zoom, 0, 0],
  } as unknown as fabric.Canvas;
}

/**
 * SVG crop 분기에 필요한 Fabric image metadata와 transform 값을 만든다.
 */
function createFakeImage(overrides?: Record<string, unknown>) {
  return {
    angle: 0,
    data: {
      vectorSource: {
        kind: "svg",
        src: "data:image/svg+xml;charset=utf-8,%3Csvg/%3E",
      },
    },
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
    scaleX: 1,
    scaleY: 1,
    top: 80,
    width: 160,
    ...overrides,
  } as unknown as fabric.FabricImage;
}

describe("applySvgCropIfPossible", () => {
  afterEach(() => {
    vi.clearAllMocks();
    vi.unstubAllGlobals();
  });

  it("vectorSource가 없으면 SVG crop을 처리하지 않는다", async () => {
    const result = await applySvgCropIfPossible({
      canvas: createFakeCanvas(),
      cropBounds: { left: 20.4, top: 30.6, width: 80.5, height: 60.2 },
      cropRegion: { left: 20, top: 31, width: 81, height: 60 },
      imageObject: createFakeImage({ data: undefined }),
      onSnapshot: vi.fn(),
    });

    expect(result).toEqual({
      handled: false,
      croppedSvgImage: null,
      exported: null,
    });
    expect(exportFabricCanvasRegionWithSvgRaster).not.toHaveBeenCalled();
  });

  it("표현 가능한 SVG crop은 vectorSource를 유지한 ImageRequest로 반환한다", async () => {
    vi.stubGlobal("Image", undefined);
    const imageObject = createFakeImage();
    const onSnapshot = vi.fn();

    const result = await applySvgCropIfPossible({
      canvas: createFakeCanvas(4.5),
      cropBounds: { left: 20.4, top: 30.6, width: 80.5, height: 60.2 },
      cropRegion: { left: 20, top: 31, width: 81, height: 60 },
      imageObject,
      onSnapshot,
    });

    expect(result.handled).toBe(true);
    expect(result.exported).toBeNull();
    expect(result.croppedSvgImage?.format).toBe("svg");
    expect(result.croppedSvgImage?.src).toMatch(
      /^data:image\/svg\+xml;charset=utf-8,/,
    );
    expect(result.croppedSvgImage?.vectorSource).toEqual({
      kind: "svg",
      src: result.croppedSvgImage?.src,
    });
    expect(onSnapshot).toHaveBeenCalledTimes(1);
    expect(exportFabricCanvasRegionWithSvgRaster).not.toHaveBeenCalled();
  });

  it("회전된 SVG crop은 PNG raster fallback 결과로 반환한다", async () => {
    const canvas = createFakeCanvas(4.5);
    const imageObject = createFakeImage({ angle: 90 });

    const result = await applySvgCropIfPossible({
      canvas,
      cropBounds: { left: 0, top: 0, width: 80, height: 60 },
      cropRegion: { left: 0, top: 0, width: 80, height: 60 },
      imageObject,
      onSnapshot: vi.fn(),
    });

    expect(result).toEqual({
      handled: true,
      croppedSvgImage: null,
      exported: {
        height: 60,
        mimeType: "image/png",
        value: "data:image/png;base64,svg-crop",
        width: 80,
      },
    });
    expect(exportFabricCanvasRegionWithSvgRaster).toHaveBeenCalledWith({
      canvas,
      imageObject,
      maxLength: 360,
      region: { left: 0, top: 0, width: 80, height: 60 },
      vectorSrc: "data:image/svg+xml;charset=utf-8,%3Csvg/%3E",
    });
  });
});
