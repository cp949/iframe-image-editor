/**
 * Fabric display zoom helper의 순수 계산과 crop rect 보정 계약을 검증한다.
 * React hook 밖으로 분리된 viewport zoom 로직이 기존 canvas 동작을 유지하는지 확인한다.
 */

import type * as fabric from "fabric";
import { describe, expect, it, vi } from "vitest";
import {
  applyDisplayZoom,
  getPinchDisplayZoom,
  getStepDisplayZoom,
  isInteractiveElementTarget,
} from "../../src/fabric/fabricDisplayZoom";

/**
 * display zoom 적용 경로에 필요한 Fabric canvas 동작만 제공한다.
 * zoomToPoint는 실제 Fabric처럼 기준점 아래의 fabric 좌표가 유지되도록 transform을 갱신한다.
 */
function createCanvasFixture() {
  type ViewportTransform = [number, number, number, number, number, number];
  const canvas = {
    getZoom: vi.fn(() => canvas.zoom),
    viewportTransform: [1, 0, 0, 1, 0, 0] as ViewportTransform,
    zoom: 1,
    zoomToPoint: vi.fn((point: { x: number; y: number }, nextZoom: number) => {
      const previousZoom = canvas.zoom;
      const [, , , , previousLeft, previousTop] = canvas.viewportTransform;
      const fabricX = (point.x - previousLeft) / previousZoom;
      const fabricY = (point.y - previousTop) / previousZoom;
      canvas.zoom = nextZoom;
      canvas.viewportTransform = [
        nextZoom,
        0,
        0,
        nextZoom,
        point.x - fabricX * nextZoom,
        point.y - fabricY * nextZoom,
      ] as ViewportTransform;
    }),
  };
  return canvas as unknown as fabric.Canvas;
}

/**
 * crop rect resize와 stroke sync가 요구하는 최소 Fabric Rect fixture를 만든다.
 */
function createCropRectFixture() {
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
  };
  return cropRect as unknown as fabric.Rect;
}

describe("fabricDisplayZoom", () => {
  it("button step zoom은 방향별 배율을 적용하고 zoom range 안으로 제한한다", () => {
    expect(
      getStepDisplayZoom({
        currentZoom: 2,
        direction: "in",
        maxZoom: 10,
        minZoom: 0.1,
      }),
    ).toBe(2.4);
    expect(
      getStepDisplayZoom({
        currentZoom: 2,
        direction: "out",
        maxZoom: 10,
        minZoom: 1.8,
      }),
    ).toBe(1.8);
  });

  it("pinch zoom은 시작 거리 대비 현재 거리 비율을 zoom range 안에서 적용한다", () => {
    expect(
      getPinchDisplayZoom({
        currentDistance: 150,
        maxZoom: 4,
        minZoom: 0.1,
        startDistance: 100,
        startZoom: 2,
      }),
    ).toBe(3);
    expect(
      getPinchDisplayZoom({
        currentDistance: 500,
        maxZoom: 4,
        minZoom: 0.1,
        startDistance: 100,
        startZoom: 2,
      }),
    ).toBe(4);
  });

  it("interactive target은 viewport zoom listener가 가로채지 않도록 식별한다", () => {
    const wrapper = document.createElement("div");
    wrapper.innerHTML = '<label><button type="button">ratio</button></label>';
    const button = wrapper.querySelector("button");

    expect(isInteractiveElementTarget(button)).toBe(true);
    expect(isInteractiveElementTarget(wrapper)).toBe(false);
  });

  it("display zoom 적용 후 crop rect는 화면 기준 위치와 크기를 유지한다", () => {
    const canvas = createCanvasFixture();
    const cropRect = createCropRectFixture();

    applyDisplayZoom({
      canvas,
      cropRect,
      nextZoom: 2,
      point: { x: 20, y: 20 } as fabric.Point,
    });

    expect(canvas.zoomToPoint).toHaveBeenCalledWith({ x: 20, y: 20 }, 2);
    expect(cropRect.width).toBe(100);
    expect(cropRect.height).toBe(50);
    expect(cropRect.left).toBe(30);
    expect(cropRect.top).toBe(25);
    expect(cropRect.setCoords).toHaveBeenCalled();
  });
});
