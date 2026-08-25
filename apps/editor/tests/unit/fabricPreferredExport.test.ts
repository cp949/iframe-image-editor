/**
 * Fabric preferred export가 SVG 원본을 유지할 수 있는 transform 조건을 검증한다.
 * vectorSource, baseline angle/flip/scale 대비 사용자 편집 여부를 고정한다.
 */

import type * as fabric from "fabric";
import { describe, expect, it } from "vitest";
import { canExportPreferredSvg } from "../../src/fabric/fabricPreferredExport";

/**
 * preferred export 판정이 읽는 Fabric image 표면만 제공한다.
 * data metadata와 transform 값을 조합해 SVG-safe 여부를 확인한다.
 */
function createFakeImage(overrides?: Record<string, unknown>) {
  return {
    angle: 0,
    data: undefined,
    flipX: false,
    flipY: false,
    scaleX: 1,
    scaleY: 1,
    ...overrides,
  };
}

describe("fabricPreferredExport", () => {
  it("vectorSource가 없으면 SVG preferred export를 사용하지 않는다", () => {
    expect(
      canExportPreferredSvg(createFakeImage() as unknown as fabric.FabricImage),
    ).toBe(false);
  });

  it("baseline 이후 transform 변화가 없으면 SVG preferred export를 사용할 수 있다", () => {
    expect(
      canExportPreferredSvg(
        createFakeImage({
          angle: 180,
          flipY: true,
          data: {
            svgInitialAngle: 180,
            svgInitialFlipX: false,
            svgInitialFlipY: true,
            svgInitialScaleX: 0.316,
            svgInitialScaleY: 0.441,
            vectorSource: {
              kind: "svg",
              src: "data:image/svg+xml;charset=utf-8,%3Csvg/%3E",
            },
          },
          scaleX: 0.316,
          scaleY: 0.441,
        }) as unknown as fabric.FabricImage,
      ),
    ).toBe(true);
  });

  it("baseline 이후 회전이나 flip 변화가 있으면 SVG preferred export를 사용하지 않는다", () => {
    const vectorSource = {
      kind: "svg",
      src: "data:image/svg+xml;charset=utf-8,%3Csvg/%3E",
    };

    expect(
      canExportPreferredSvg(
        createFakeImage({
          angle: 90,
          data: { vectorSource },
        }) as unknown as fabric.FabricImage,
      ),
    ).toBe(false);
    expect(
      canExportPreferredSvg(
        createFakeImage({
          data: {
            svgInitialFlipX: true,
            vectorSource,
          },
          flipX: false,
        }) as unknown as fabric.FabricImage,
      ),
    ).toBe(false);
  });

  it("사용자 비균등 scale은 PNG fallback 대상이지만 초기 SVG scale은 허용한다", () => {
    const vectorSource = {
      kind: "svg",
      src: "data:image/svg+xml;charset=utf-8,%3Csvg/%3E",
    };

    expect(
      canExportPreferredSvg(
        createFakeImage({
          data: {
            svgInitialScaleX: 1,
            svgInitialScaleY: 1,
            vectorSource,
          },
          scaleX: 1.2,
          scaleY: 0.8,
        }) as unknown as fabric.FabricImage,
      ),
    ).toBe(false);
    expect(
      canExportPreferredSvg(
        createFakeImage({
          data: {
            svgInitialScaleX: 0.316,
            svgInitialScaleY: 0.441,
            vectorSource,
          },
          scaleX: 0.316,
          scaleY: 0.441,
        }) as unknown as fabric.FabricImage,
      ),
    ).toBe(true);
  });
});
