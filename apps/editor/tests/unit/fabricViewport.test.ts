/**
 * Fabric viewport helper들의 순수 계산과 transform 적용 계약을 검증한다.
 */
import * as fabric from "fabric";
import { describe, expect, it } from "vitest";
import {
  applyDisplayViewportFit,
  getNextDisplayZoom,
  projectRectToViewport,
  rectFromBounds,
} from "../../src/fabric/fabricViewport";

describe("fabric viewport helpers", () => {
  it("rectFromBounds는 Fabric bounds를 내부 Rect 형태로 복사한다", () => {
    expect(
      rectFromBounds({ left: 10, top: 20, width: 300, height: 200 }),
    ).toEqual({
      left: 10,
      top: 20,
      width: 300,
      height: 200,
    });
  });

  it("getNextDisplayZoom은 wheel delta에 따라 확대/축소하고 범위 안으로 제한한다", () => {
    expect(
      getNextDisplayZoom({
        currentZoom: 2,
        minZoom: 1,
        maxZoom: 8,
        deltaY: -120,
      }),
    ).toBeGreaterThan(2);

    expect(
      getNextDisplayZoom({
        currentZoom: 2,
        minZoom: 1,
        maxZoom: 8,
        deltaY: 120,
      }),
    ).toBeLessThan(2);

    expect(
      getNextDisplayZoom({
        currentZoom: 8,
        minZoom: 1,
        maxZoom: 8,
        deltaY: -1000,
      }),
    ).toBe(8);
  });

  it("applyDisplayViewportFit은 객체 중심을 canvas 중앙에 두는 viewport transform을 적용한다", () => {
    const object = new fabric.Rect({
      left: 10,
      top: 20,
      width: 100,
      height: 60,
      originX: "left",
      originY: "top",
    });
    let viewportTransform: number[] | null = null;
    const canvas = {
      getWidth: () => 300,
      getHeight: () => 200,
      setViewportTransform: (transform: number[]) => {
        viewportTransform = transform;
      },
    } as unknown as fabric.Canvas;

    applyDisplayViewportFit(canvas, object, 2);

    expect(viewportTransform).toEqual([2, 0, 0, 2, 29, -1]);
  });

  it("projectRectToViewport는 viewport transform이 적용된 bounds를 반환한다", () => {
    const canvas = {
      viewportTransform: [2, 0, 0, 2, 10, 20],
    } as unknown as fabric.Canvas;

    expect(
      projectRectToViewport(canvas, {
        left: 5,
        top: 10,
        width: 20,
        height: 30,
      }),
    ).toEqual({
      left: 20,
      top: 40,
      width: 40,
      height: 60,
    });
  });
});
