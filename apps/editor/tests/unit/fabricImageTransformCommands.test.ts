/**
 * Fabric 이미지 transform 명령 helper가 handle 밖에서도 동일한 계약을 지키는지 검증한다.
 * reset, rotate, flip, 정밀 scale/angle 적용의 반환값과 Fabric 호출을 고정한다.
 */

import type * as fabric from "fabric";
import { describe, expect, it, vi } from "vitest";
import {
  applyImageAngle,
  applyImageScale,
  captureImageTransform,
  flipActiveObject,
  getImageTransformSnapshot,
  resetImageView,
  restoreImageTransform,
  rotateActiveObject,
} from "../../src/fabric/fabricImageTransformCommands";
import { applyDisplayViewportFit } from "../../src/fabric/fabricViewport";

vi.mock("../../src/fabric/fabricViewport", () => ({
  applyDisplayViewportFit: vi.fn(),
  rectFromBounds: vi.fn((bounds) => bounds),
}));

/**
 * transform helper가 호출하는 canvas API만 기록하는 fixture를 만든다.
 * active object 유무에 따라 dirty 반환값이 달라지는 경로를 검증할 때 사용한다.
 */
function createFakeCanvas(activeObject: unknown) {
  return {
    getActiveObject: vi.fn(() => activeObject),
    getHeight: vi.fn(() => 600),
    getWidth: vi.fn(() => 800),
    requestRenderAll: vi.fn(),
    setActiveObject: vi.fn(),
  };
}

/**
 * Fabric image transform 명령이 읽고 쓰는 최소 객체 표면을 제공한다.
 * set/rotate 호출 기록으로 실제 변경이 있었는지 단언한다.
 */
function createFakeImage(overrides?: Record<string, unknown>) {
  return {
    angle: 0,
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

describe("fabricImageTransformCommands", () => {
  it("resetImageView는 이미지 transform을 초기화하고 display zoom range를 갱신한다", () => {
    const imageObject = createFakeImage();
    const canvas = createFakeCanvas(imageObject);
    const syncObjectProbes = vi.fn();
    const updateDisplayZoomRange = vi.fn();

    const didReset = resetImageView({
      canvas: canvas as unknown as fabric.Canvas,
      imageObject: imageObject as unknown as fabric.FabricImage,
      syncObjectProbes,
      updateDisplayZoomRange,
    });

    expect(didReset).toBe(true);
    expect(imageObject.set).toHaveBeenCalledWith({
      angle: 0,
      flipX: false,
      flipY: false,
      scaleX: 1,
      scaleY: 1,
    });
    expect(applyDisplayViewportFit).toHaveBeenCalled();
    expect(updateDisplayZoomRange).toHaveBeenCalled();
    expect(canvas.setActiveObject).toHaveBeenCalledWith(imageObject);
    expect(syncObjectProbes).toHaveBeenCalledTimes(1);
  });

  it("active object가 없으면 rotate와 flip은 false를 반환하고 render를 요청하지 않는다", () => {
    const canvas = createFakeCanvas(null);

    expect(rotateActiveObject(canvas as unknown as fabric.Canvas, 90)).toBe(
      false,
    );
    expect(flipActiveObject(canvas as unknown as fabric.Canvas, "x")).toBe(
      false,
    );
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
    const canvas = createFakeCanvas(imageObject);

    const fabricImage = imageObject as unknown as fabric.FabricImage;
    const fabricCanvas = canvas as unknown as fabric.Canvas;

    expect(getImageTransformSnapshot(fabricImage)).toEqual({
      angle: 10,
      height: 50,
      naturalHeight: 50,
      naturalWidth: 100,
      scalePercent: 100,
      width: 100,
    });
    expect(
      applyImageScale(fabricCanvas, fabricImage, {
        height: 100,
        scalePercent: 200,
        width: 200,
      }),
    ).toBe(true);
    expect(imageObject.set).toHaveBeenCalledWith({ scaleX: 2, scaleY: 2 });
    expect(applyImageAngle(fabricCanvas, fabricImage, 375)).toBe(true);
    expect(imageObject.rotate).toHaveBeenCalledWith(15);

    imageObject.scaleX = 2;
    imageObject.scaleY = 2;
    imageObject.angle = 15;
    expect(
      applyImageScale(fabricCanvas, fabricImage, {
        height: 100,
        scalePercent: 200,
        width: 200,
      }),
    ).toBe(false);
    expect(applyImageAngle(fabricCanvas, fabricImage, 15)).toBe(false);
    expect(canvas.requestRenderAll).toHaveBeenCalledTimes(2);
  });

  it("저장해 둔 회전, 반전, 배율을 다시 적용한다", () => {
    const canvas = createFakeCanvas(null);
    const source = createFakeImage({
      angle: 90,
      flipX: true,
      scaleX: 0.5,
      scaleY: 0.5,
    });
    const target = createFakeImage();
    const snapshot = captureImageTransform(
      source as unknown as fabric.FabricImage,
    );

    restoreImageTransform(
      canvas as unknown as fabric.Canvas,
      target as unknown as fabric.FabricImage,
      snapshot,
    );

    expect(target.set).toHaveBeenCalledWith({
      flipX: true,
      flipY: false,
      scaleX: 0.5,
      scaleY: 0.5,
    });
    expect(target.rotate).toHaveBeenCalledWith(90);
    expect(canvas.requestRenderAll).toHaveBeenCalled();
  });
});
