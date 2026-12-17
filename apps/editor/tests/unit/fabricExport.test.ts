/*
 * Fabric export metadata 계산 정책과 normalizeExportRegion/getExportMultiplier 동작을 검증한다.
 * exportFabricCanvasRegion은 실제 fabric.Canvas가 필요하므로 직접 테스트하지 않고,
 * 순수 함수인 getExportMultiplier와 normalizeExportRegion만 격리 검증한다.
 *
 * exportFabricCanvasRegionWithSvgRaster는 SVG vectorSource를 출력 크기 기준 PNG로
 * raster한 뒤 fabric canvas에 swap해 region export를 수행한다. 라이브러리 의존성
 * (rasterizeSvgForOutput, createFabricImage)을 mock으로 주입해 swap 정책과 finally
 * 복원 책임을 격리 검증한다.
 */

import type * as fabric from "fabric";
import { describe, expect, it, vi } from "vitest";
import {
  exportFabricCanvasRegion,
  exportFabricCanvasRegionAsSvg,
  exportFabricCanvasRegionWithSvgRaster,
  getExportMultiplier,
  getSvgExportMultiplier,
  normalizeExportRegion,
} from "../../src/fabric/fabricExport";

describe("내보내기 배율 계산", () => {
  it("최대 길이가 0이면 multiplier는 1이다", () => {
    expect(getExportMultiplier({ width: 1200, height: 800 }, 0)).toBe(1);
  });

  it("최대 길이가 음수이면 multiplier는 1이다", () => {
    expect(getExportMultiplier({ width: 800, height: 600 }, -100)).toBe(1);
  });

  it("가장 긴 변이 maxLength를 초과하면 축소 multiplier를 반환한다", () => {
    expect(getExportMultiplier({ width: 1200, height: 800 }, 300)).toBe(0.25);
  });

  it("최대 길이보다 작은 이미지는 축소하지 않는다", () => {
    expect(getExportMultiplier({ width: 200, height: 100 }, 800)).toBe(1);
  });

  it("가장 긴 변이 maxLength와 같으면 multiplier는 1이다", () => {
    expect(getExportMultiplier({ width: 800, height: 600 }, 800)).toBe(1);
  });

  it("가로/세로 중 긴 쪽을 기준으로 multiplier를 계산한다", () => {
    // height(600)이 width(400)보다 길므로 600 기준으로 계산
    expect(getExportMultiplier({ width: 400, height: 600 }, 300)).toBe(0.5);
  });

  it("입력 크기가 800x600이고 maxLength가 400이면 출력 크기는 400x300이다", () => {
    const multiplier = getExportMultiplier({ width: 800, height: 600 }, 400);
    expect(multiplier).toBe(0.5);
    expect(Math.max(1, Math.round(800 * multiplier))).toBe(400);
    expect(Math.max(1, Math.round(600 * multiplier))).toBe(300);
  });
});

describe("SVG 내보내기 배율 계산", () => {
  it("최대 길이가 0이면 SVG multiplier는 1이다", () => {
    expect(getSvgExportMultiplier({ width: 1200, height: 800 }, 0)).toBe(1);
  });

  it("최대 길이가 음수이면 SVG multiplier는 1이다", () => {
    expect(getSvgExportMultiplier({ width: 800, height: 600 }, -100)).toBe(1);
  });

  it("가장 긴 변이 maxLength보다 작아도 SVG는 확대 multiplier를 반환한다", () => {
    expect(getSvgExportMultiplier({ width: 16, height: 16 }, 512)).toBe(32);
  });

  it("가장 긴 변이 maxLength를 초과하면 SVG도 축소 multiplier를 반환한다", () => {
    expect(getSvgExportMultiplier({ width: 2048, height: 1024 }, 512)).toBe(
      0.25,
    );
  });

  it("입력 크기가 0 이하이면 SVG multiplier는 1이다", () => {
    expect(getSvgExportMultiplier({ width: 0, height: 0 }, 512)).toBe(1);
  });
});

describe("SVG 내보내기 확대 상한", () => {
  it("확대 결과가 24MP를 넘지 않게 multiplier를 낮춘다", () => {
    const multiplier = getSvgExportMultiplier(
      { width: 100, height: 100 },
      8192,
    );
    expect(100 * multiplier * (100 * multiplier)).toBeLessThanOrEqual(
      24_000_001,
    );
    expect(multiplier).toBeGreaterThan(48);
  });

  it("이미 24MP를 넘는 영역은 확대하지 않고 원본 크기를 유지한다", () => {
    expect(getSvgExportMultiplier({ width: 7000, height: 7000 }, 8192)).toBe(1);
  });

  it("축소 배율은 확대 상한의 영향을 받지 않는다", () => {
    expect(getSvgExportMultiplier({ width: 16000, height: 8000 }, 8000)).toBe(
      0.5,
    );
  });
});

describe("빈 export 결과 거절", () => {
  it('canvas가 "data:,"를 돌려주면 region export가 실패한다', () => {
    const { canvas } = createFakeFabricCanvas();
    canvas.toDataURL.mockReturnValue("data:,");

    expect(() =>
      exportFabricCanvasRegion({
        canvas: canvas as unknown as fabric.Canvas,
        region: { left: 0, top: 0, width: 10, height: 10 },
        maxLength: 0,
      }),
    ).toThrow("empty image");
  });

  it('canvas가 "data:,"를 돌려주면 SVG raster export가 실패하고 원본을 복원한다', async () => {
    const { canvas } = createFakeFabricCanvas();
    canvas.toDataURL.mockReturnValue("data:,");
    const original = createFakeFabricImage({ visible: true });

    await expect(
      exportFabricCanvasRegionWithSvgRaster(
        {
          canvas: canvas as unknown as fabric.Canvas,
          imageObject: original,
          vectorSrc: "data:image/svg+xml,...",
          region: { left: 0, top: 0, width: 10, height: 10 },
          maxLength: 0,
        },
        {
          rasterizeSvgForOutput: vi.fn(async (input) => ({
            src: "data:image/png;base64,raster",
            width: input.width,
            height: input.height,
            mimeType: "image/png" as const,
          })),
          createFabricImage: vi.fn(async () => createFakeFabricImage()),
        },
      ),
    ).rejects.toThrow("empty image");
    expect(original.visible).toBe(true);
  });
});

describe("내보내기 영역 정규화", () => {
  it("소수점 좌표를 정수로 반올림한다", () => {
    expect(
      normalizeExportRegion({
        left: 10.4,
        top: 20.6,
        width: 199.5,
        height: 100.2,
      }),
    ).toEqual({ left: 10, top: 21, width: 200, height: 100 });
  });

  it("너비와 높이의 최솟값은 1이다", () => {
    expect(
      normalizeExportRegion({ left: 0, top: 0, width: 0.3, height: 0.1 }),
    ).toEqual({ left: 0, top: 0, width: 1, height: 1 });
  });

  it("정수 좌표는 그대로 유지한다", () => {
    expect(
      normalizeExportRegion({ left: 10, top: 20, width: 300, height: 200 }),
    ).toEqual({ left: 10, top: 20, width: 300, height: 200 });
  });

  it("좌표 left와 top은 최솟값 보정 없이 반올림만 적용한다", () => {
    // left/top이 음수여도 그대로 반올림한다 (-1.4→-1, -1.6→-2)
    expect(
      normalizeExportRegion({ left: -1.4, top: -1.6, width: 100, height: 50 }),
    ).toEqual({ left: -1, top: -2, width: 100, height: 50 });
  });
});

describe("내보내기 metadata 계산 정책", () => {
  it("배율 적용 후 출력 크기는 Math.round이고 최솟값은 1이다", () => {
    // multiplier 0.5 적용 시 800→400, 600→300
    const region = { left: 0, top: 0, width: 800, height: 600 };
    const normalized = normalizeExportRegion(region);
    const multiplier = getExportMultiplier(normalized, 400);
    const outputWidth = Math.max(1, Math.round(normalized.width * multiplier));
    const outputHeight = Math.max(
      1,
      Math.round(normalized.height * multiplier),
    );
    expect(outputWidth).toBe(400);
    expect(outputHeight).toBe(300);
  });

  it("최대 길이가 0이면 width와 height는 region 크기와 같다", () => {
    const region = { left: 0, top: 0, width: 640, height: 480 };
    const normalized = normalizeExportRegion(region);
    const multiplier = getExportMultiplier(normalized, 0);
    const outputWidth = Math.max(1, Math.round(normalized.width * multiplier));
    const outputHeight = Math.max(
      1,
      Math.round(normalized.height * multiplier),
    );
    expect(outputWidth).toBe(640);
    expect(outputHeight).toBe(480);
  });
});

describe("현재 SVG 상태 내보내기", () => {
  it("현재 canvas 상태를 SVG data URL로 직렬화하고 object 영역을 viewBox로 지정한다", () => {
    const { canvas } = createFakeFabricCanvas();
    canvas.toSVG = vi.fn(() => '<svg width="120" height="80"></svg>');

    const result = exportFabricCanvasRegionAsSvg({
      canvas: canvas as unknown as fabric.Canvas,
      region: { left: 10.4, top: 20.6, width: 119.5, height: 80.2 },
    });

    expect(canvas.toSVG).toHaveBeenCalledWith({
      height: "80",
      viewBox: { height: 80, width: 120, x: 10, y: 21 },
      width: "120",
    });
    expect(result).toEqual({
      height: 80,
      mimeType: "image/svg+xml",
      value:
        "data:image/svg+xml;charset=utf-8,%3Csvg%20width%3D%22120%22%20height%3D%2280%22%3E%3C%2Fsvg%3E",
      width: 120,
    });
    expect(canvas.setViewportTransform).toHaveBeenNthCalledWith(
      1,
      [1, 0, 0, 1, 0, 0],
    );
  });
});

/**
 * fabric.FabricImage swap 경로가 호출하는 최소 표면을 흉내내는 fake image factory.
 * 실제 fabric 객체 없이 set 호출 인자만 기록해 transform 복사 정책을 검증한다.
 */
function createFakeFabricImage(
  overrides?: Partial<fabric.FabricImage> & { data?: unknown },
) {
  const image = {
    // intrinsic size (SVG viewBox)와 image scale을 분리해 surrogate scale 보정 정책을
    // 단위 테스트에서 정확히 검증할 수 있게 한다. 기본값은 fabric scale 1, intrinsic 그대로.
    width: 16,
    height: 16,
    left: 100,
    top: 80,
    angle: 0,
    flipX: false,
    flipY: false,
    scaleX: 1,
    scaleY: 1,
    originX: "center" as const,
    originY: "center" as const,
    visible: true,
    selectable: true,
    setCoords: vi.fn(),
    set: vi.fn((updates: Record<string, unknown>) => {
      Object.assign(image, updates);
    }),
    ...overrides,
  };
  return image as unknown as fabric.FabricImage & {
    set: ReturnType<typeof vi.fn>;
  };
}

/**
 * fabric.Canvas의 add/remove/requestRenderAll/toDataURL 호출을 기록하는 fake canvas.
 * exportFabricCanvasRegion 내부의 viewportTransform/toDataURL 흐름을 그대로 통과시킨다.
 */
function createFakeFabricCanvas() {
  const events: string[] = [];
  const canvas = {
    viewportTransform: [1, 0, 0, 1, 0, 0] as [
      number,
      number,
      number,
      number,
      number,
      number,
    ],
    setViewportTransform: vi.fn(function (
      this: { viewportTransform: number[] },
      transform: [number, number, number, number, number, number],
    ) {
      this.viewportTransform = transform;
    }),
    add: vi.fn((_object: unknown) => {
      events.push("add");
    }),
    remove: vi.fn((_object: unknown) => {
      events.push("remove");
    }),
    requestRenderAll: vi.fn(),
    toDataURL: vi.fn(() => "data:image/png;base64,fake-export"),
    toSVG: vi.fn(() => "<svg></svg>"),
  };
  return { canvas, events };
}

describe("SVG vectorSource late rasterize export", () => {
  it("rasterize 결과를 출력 픽셀 크기로 강제하고 fabric region export로 통과시킨다", async () => {
    const { canvas } = createFakeFabricCanvas();
    const original = createFakeFabricImage();
    const surrogate = createFakeFabricImage({ width: 0, height: 0 });
    const rasterizeSvgForOutput = vi.fn(async (input) => ({
      src: "data:image/png;base64,raster",
      width: input.width,
      height: input.height,
      mimeType: "image/png" as const,
    }));
    const createFabricImage = vi.fn(async () => surrogate);

    const result = await exportFabricCanvasRegionWithSvgRaster(
      {
        canvas: canvas as unknown as fabric.Canvas,
        imageObject: original,
        vectorSrc: "data:image/svg+xml,...",
        region: { left: 0, top: 0, width: 16, height: 16 },
        maxLength: 512,
      },
      {
        rasterizeSvgForOutput,
        createFabricImage,
      },
    );

    // SVG는 작은 region이라도 출력 long-edge=maxLength까지 upscale한다.
    // multiplier = 512 / 16 = 32 → output 512×512
    expect(rasterizeSvgForOutput).toHaveBeenCalledWith({
      src: "data:image/svg+xml,...",
      width: 512,
      height: 512,
    });
    expect(createFabricImage).toHaveBeenCalledWith(
      "data:image/png;base64,raster",
    );
    // multiplier 적용 후 출력 크기는 raster 크기와 같아야 한다.
    expect(result.width).toBe(512);
    expect(result.height).toBe(512);
    expect(result.mimeType).toBe("image/png");
  });

  it("비정수 multiplier에서도 raster 크기와 export metadata를 같은 반올림 정책으로 계산한다", async () => {
    const { canvas } = createFakeFabricCanvas();
    const original = createFakeFabricImage({ width: 333, height: 250 });
    const surrogate = createFakeFabricImage();
    const rasterizeSvgForOutput = vi.fn(async (input) => ({
      src: "data:image/png;base64,raster",
      width: input.width,
      height: input.height,
      mimeType: "image/png" as const,
    }));

    const result = await exportFabricCanvasRegionWithSvgRaster(
      {
        canvas: canvas as unknown as fabric.Canvas,
        imageObject: original,
        vectorSrc: "data:image/svg+xml,...",
        region: { left: 0, top: 0, width: 333, height: 250 },
        maxLength: 512,
      },
      {
        rasterizeSvgForOutput,
        createFabricImage: vi.fn(async () => surrogate),
      },
    );

    const multiplier = 512 / 333;
    expect(rasterizeSvgForOutput).toHaveBeenCalledWith({
      src: "data:image/svg+xml,...",
      width: 512,
      height: 384,
    });
    expect(canvas.toDataURL).toHaveBeenCalledWith(
      expect.objectContaining({
        width: 333,
        height: 250,
        multiplier,
      }),
    );
    expect(result.width).toBe(512);
    expect(result.height).toBe(384);
  });

  it("maxLength 0(crop apply)일 때 raster 크기를 원본 unrotated display 크기와 같게 잡는다", async () => {
    const { canvas } = createFakeFabricCanvas();
    // intrinsic 240×180 SVG, fabric scale 1 → unrotated displayed 240×180.
    // region(전체 bounding rect)도 같으므로 multiplier=1, raster=240×180.
    const original = createFakeFabricImage({ width: 240, height: 180 });
    const surrogate = createFakeFabricImage();
    const rasterizeSvgForOutput = vi.fn(async (input) => ({
      src: "data:image/png;base64,raster",
      width: input.width,
      height: input.height,
      mimeType: "image/png" as const,
    }));

    const result = await exportFabricCanvasRegionWithSvgRaster(
      {
        canvas: canvas as unknown as fabric.Canvas,
        imageObject: original,
        vectorSrc: "data:image/svg+xml,...",
        region: { left: 0, top: 0, width: 240, height: 180 },
        maxLength: 0,
      },
      {
        rasterizeSvgForOutput,
        createFabricImage: vi.fn(async () => surrogate),
      },
    );

    expect(rasterizeSvgForOutput).toHaveBeenCalledWith({
      src: "data:image/svg+xml,...",
      width: 240,
      height: 180,
    });
    expect(result.width).toBe(240);
    expect(result.height).toBe(180);
  });

  it("회전된 image의 raster는 unrotated 비율을 유지하고 surrogate 크기는 finalSize와 다를 수 있다", async () => {
    // 회전된 320×180 SVG: bounding rect는 180×320로 회전된 모양이지만 raster는
    // unrotated 비율(320×180)을 유지해야 한다. fabric의 surrogate에서 angle을 적용해
    // 회전된 결과 PNG가 만들어진다.
    const { canvas } = createFakeFabricCanvas();
    const original = createFakeFabricImage({
      width: 320,
      height: 180,
      angle: 90,
    });
    const surrogate = createFakeFabricImage();
    const rasterizeSvgForOutput = vi.fn(async (input) => ({
      src: "data:image/png;base64,raster",
      width: input.width,
      height: input.height,
      mimeType: "image/png" as const,
    }));

    await exportFabricCanvasRegionWithSvgRaster(
      {
        canvas: canvas as unknown as fabric.Canvas,
        imageObject: original,
        vectorSrc: "data:image/svg+xml,...",
        region: { left: 0, top: 0, width: 180, height: 320 },
        maxLength: 0,
      },
      {
        rasterizeSvgForOutput,
        createFabricImage: vi.fn(async () => surrogate),
      },
    );

    // raster는 unrotated 비율(320×180)이어야 하고 회전된 region 크기(180×320)가 아니다.
    expect(rasterizeSvgForOutput).toHaveBeenCalledWith({
      src: "data:image/svg+xml,...",
      width: 320,
      height: 180,
    });
  });

  it("임시 image swap 후 finally에서 원본 visible과 selectable을 복원하고 surrogate를 제거한다", async () => {
    const { canvas, events } = createFakeFabricCanvas();
    const original = createFakeFabricImage({ visible: true, selectable: true });
    const surrogate = createFakeFabricImage();

    await exportFabricCanvasRegionWithSvgRaster(
      {
        canvas: canvas as unknown as fabric.Canvas,
        imageObject: original,
        vectorSrc: "data:image/svg+xml,...",
        region: { left: 0, top: 0, width: 100, height: 80 },
        maxLength: 0,
      },
      {
        rasterizeSvgForOutput: vi.fn(async (input) => ({
          src: "data:image/png;base64,raster",
          width: input.width,
          height: input.height,
          mimeType: "image/png" as const,
        })),
        createFabricImage: vi.fn(async () => surrogate),
      },
    );

    // 원본은 export 동안 visible=false로 잠시 숨고 finally에서 다시 true로 복원된다.
    expect(original.visible).toBe(true);
    expect(original.selectable).toBe(true);
    expect(canvas.add).toHaveBeenCalledTimes(1);
    expect(canvas.remove).toHaveBeenCalledTimes(1);
    expect(events).toEqual(["add", "remove"]);
  });

  it("baseline 없는 원본 transform은 surrogate에 그대로 복사한다", async () => {
    const { canvas } = createFakeFabricCanvas();
    const original = createFakeFabricImage({
      angle: 90,
      flipX: true,
      flipY: false,
    });
    const surrogate = createFakeFabricImage();

    await exportFabricCanvasRegionWithSvgRaster(
      {
        canvas: canvas as unknown as fabric.Canvas,
        imageObject: original,
        vectorSrc: "data:image/svg+xml,...",
        region: { left: 0, top: 0, width: 100, height: 80 },
        maxLength: 0,
      },
      {
        rasterizeSvgForOutput: vi.fn(async (input) => ({
          src: "data:image/png;base64,raster",
          width: input.width,
          height: input.height,
          mimeType: "image/png" as const,
        })),
        createFabricImage: vi.fn(async () => surrogate),
      },
    );

    const setCalls = (surrogate.set as ReturnType<typeof vi.fn>).mock.calls.map(
      (call) => call[0],
    );
    expect(setCalls[0]).toMatchObject({
      angle: 90,
      flipX: true,
      flipY: false,
    });
  });

  it("SVG parser가 만든 baseline flip은 PNG fallback에서 다시 적용하지 않는다", async () => {
    const { canvas } = createFakeFabricCanvas();
    const original = createFakeFabricImage({
      flipX: true,
      data: {
        svgInitialFlipX: true,
        svgInitialFlipY: false,
        vectorSource: {
          kind: "svg",
          src: "data:image/svg+xml,...",
        },
      },
    });
    const surrogate = createFakeFabricImage();

    await exportFabricCanvasRegionWithSvgRaster(
      {
        canvas: canvas as unknown as fabric.Canvas,
        imageObject: original,
        vectorSrc: "data:image/svg+xml,...",
        region: { left: 0, top: 0, width: 100, height: 80 },
        maxLength: 0,
      },
      {
        rasterizeSvgForOutput: vi.fn(async (input) => ({
          src: "data:image/png;base64,raster",
          width: input.width,
          height: input.height,
          mimeType: "image/png" as const,
        })),
        createFabricImage: vi.fn(async () => surrogate),
      },
    );

    const setCalls = (surrogate.set as ReturnType<typeof vi.fn>).mock.calls.map(
      (call) => call[0],
    );
    expect(setCalls[0]).toMatchObject({
      flipX: false,
      flipY: false,
    });
  });

  it("baseline 이후 사용자가 적용한 flip은 PNG fallback surrogate에 반영한다", async () => {
    const { canvas } = createFakeFabricCanvas();
    const original = createFakeFabricImage({
      flipX: false,
      data: {
        svgInitialFlipX: true,
        svgInitialFlipY: false,
        vectorSource: {
          kind: "svg",
          src: "data:image/svg+xml,...",
        },
      },
    });
    const surrogate = createFakeFabricImage();

    await exportFabricCanvasRegionWithSvgRaster(
      {
        canvas: canvas as unknown as fabric.Canvas,
        imageObject: original,
        vectorSrc: "data:image/svg+xml,...",
        region: { left: 0, top: 0, width: 100, height: 80 },
        maxLength: 0,
      },
      {
        rasterizeSvgForOutput: vi.fn(async (input) => ({
          src: "data:image/png;base64,raster",
          width: input.width,
          height: input.height,
          mimeType: "image/png" as const,
        })),
        createFabricImage: vi.fn(async () => surrogate),
      },
    );

    const setCalls = (surrogate.set as ReturnType<typeof vi.fn>).mock.calls.map(
      (call) => call[0],
    );
    expect(setCalls[0]).toMatchObject({
      flipX: true,
      flipY: false,
    });
  });

  it("baseline angle 위에서 사용자가 적용한 flip은 displayed 축 그대로 surrogate에 반영한다", async () => {
    const { canvas } = createFakeFabricCanvas();
    const original = createFakeFabricImage({
      angle: 180,
      flipX: true,
      flipY: true,
      data: {
        svgInitialAngle: 180,
        svgInitialFlipX: false,
        svgInitialFlipY: true,
        vectorSource: {
          kind: "svg",
          src: "data:image/svg+xml,...",
        },
      },
    });
    const surrogate = createFakeFabricImage();

    await exportFabricCanvasRegionWithSvgRaster(
      {
        canvas: canvas as unknown as fabric.Canvas,
        imageObject: original,
        vectorSrc: "data:image/svg+xml,...",
        region: { left: 0, top: 0, width: 100, height: 80 },
        maxLength: 0,
      },
      {
        rasterizeSvgForOutput: vi.fn(async (input) => ({
          src: "data:image/png;base64,raster",
          width: input.width,
          height: input.height,
          mimeType: "image/png" as const,
        })),
        createFabricImage: vi.fn(async () => surrogate),
      },
    );

    const setCalls = (surrogate.set as ReturnType<typeof vi.fn>).mock.calls.map(
      (call) => call[0],
    );
    expect(setCalls[0]).toMatchObject({
      angle: 0,
      flipX: true,
      flipY: false,
    });
  });

  it("rasterize 실패는 그대로 throw하고 surrogate를 canvas에 추가하지 않는다", async () => {
    const { canvas } = createFakeFabricCanvas();
    const original = createFakeFabricImage();
    const rasterizeSvgForOutput = vi.fn(async () => {
      throw new Error("SVG could not be rasterized for export.");
    });
    const createFabricImage = vi.fn();

    await expect(
      exportFabricCanvasRegionWithSvgRaster(
        {
          canvas: canvas as unknown as fabric.Canvas,
          imageObject: original,
          vectorSrc: "data:image/svg+xml,...",
          region: { left: 0, top: 0, width: 100, height: 80 },
          maxLength: 0,
        },
        {
          rasterizeSvgForOutput,
          createFabricImage,
        },
      ),
    ).rejects.toThrow("SVG could not be rasterized for export.");

    expect(createFabricImage).not.toHaveBeenCalled();
    expect(canvas.add).not.toHaveBeenCalled();
    expect(canvas.remove).not.toHaveBeenCalled();
  });

  it("surrogate 추가 도중 실패해도 원본을 복원하고 surrogate 제거를 시도한다", async () => {
    const { canvas, events } = createFakeFabricCanvas();
    const original = createFakeFabricImage({ visible: true, selectable: true });
    const surrogate = createFakeFabricImage();
    canvas.add = vi.fn(() => {
      events.push("add");
      throw new Error("canvas add failed");
    });
    canvas.remove = vi.fn(() => {
      events.push("remove");
    });

    await expect(
      exportFabricCanvasRegionWithSvgRaster(
        {
          canvas: canvas as unknown as fabric.Canvas,
          imageObject: original,
          vectorSrc: "data:image/svg+xml,...",
          region: { left: 0, top: 0, width: 100, height: 80 },
          maxLength: 0,
        },
        {
          rasterizeSvgForOutput: vi.fn(async (input) => ({
            src: "data:image/png;base64,raster",
            width: input.width,
            height: input.height,
            mimeType: "image/png" as const,
          })),
          createFabricImage: vi.fn(async () => surrogate),
        },
      ),
    ).rejects.toThrow("canvas add failed");

    expect(original.visible).toBe(true);
    expect(original.selectable).toBe(true);
    expect(canvas.remove).toHaveBeenCalledWith(surrogate);
    expect(events).toEqual(["add", "remove"]);
  });

  it("surrogate 추가 실패 후 제거도 실패하면 추가 실패 원인을 유지한다", async () => {
    const { canvas } = createFakeFabricCanvas();
    const original = createFakeFabricImage({ visible: true, selectable: true });
    const surrogate = createFakeFabricImage();
    canvas.add = vi.fn(() => {
      throw new Error("canvas add failed");
    });
    canvas.remove = vi.fn(() => {
      throw new Error("canvas remove failed");
    });

    await expect(
      exportFabricCanvasRegionWithSvgRaster(
        {
          canvas: canvas as unknown as fabric.Canvas,
          imageObject: original,
          vectorSrc: "data:image/svg+xml,...",
          region: { left: 0, top: 0, width: 100, height: 80 },
          maxLength: 0,
        },
        {
          rasterizeSvgForOutput: vi.fn(async (input) => ({
            src: "data:image/png;base64,raster",
            width: input.width,
            height: input.height,
            mimeType: "image/png" as const,
          })),
          createFabricImage: vi.fn(async () => surrogate),
        },
      ),
    ).rejects.toThrow("canvas add failed");

    expect(original.visible).toBe(true);
    expect(original.selectable).toBe(true);
  });

  it("surrogate 제거 실패 시에도 원본 visible과 selectable을 복원한다", async () => {
    const { canvas } = createFakeFabricCanvas();
    const original = createFakeFabricImage({ visible: true, selectable: true });
    const surrogate = createFakeFabricImage();
    canvas.remove = vi.fn(() => {
      throw new Error("canvas remove failed");
    });

    await expect(
      exportFabricCanvasRegionWithSvgRaster(
        {
          canvas: canvas as unknown as fabric.Canvas,
          imageObject: original,
          vectorSrc: "data:image/svg+xml,...",
          region: { left: 0, top: 0, width: 100, height: 80 },
          maxLength: 0,
        },
        {
          rasterizeSvgForOutput: vi.fn(async (input) => ({
            src: "data:image/png;base64,raster",
            width: input.width,
            height: input.height,
            mimeType: "image/png" as const,
          })),
          createFabricImage: vi.fn(async () => surrogate),
        },
      ),
    ).rejects.toThrow("canvas remove failed");

    expect(original.visible).toBe(true);
    expect(original.selectable).toBe(true);
    expect(original.setCoords).toHaveBeenCalled();
    expect(canvas.requestRenderAll).toHaveBeenCalled();
  });
});
