/**
 * Fabric editor handle이 노출하는 이미지 transform 명령을 React hook 밖에서 다룬다.
 */

import type * as fabric from "fabric";
import { centerObjectInCanvas, getContainScale } from "./fabricImage";
import type {
  FabricImageTransform,
  FabricScaleTransform,
  FabricTransformSnapshot,
} from "./fabricTypes";
import { applyDisplayViewportFit, rectFromBounds } from "./fabricViewport";

const TRANSFORM_EPSILON = 0.0001;

function normalizeAngle(angle: number) {
  return ((angle % 360) + 360) % 360;
}

function isNearlyEqual(left: number, right: number) {
  return Math.abs(left - right) < TRANSFORM_EPSILON;
}

/**
 * Fabric image의 현재 transform을 toolbar가 표시할 수 있는 값으로 변환한다.
 */
export function getImageTransformSnapshot(
  imageObject: fabric.FabricImage,
): FabricTransformSnapshot {
  const naturalWidth = Math.max(1, imageObject.width ?? 1);
  const naturalHeight = Math.max(1, imageObject.height ?? 1);
  const scaleX = imageObject.scaleX ?? 1;
  const scaleY = imageObject.scaleY ?? scaleX;
  return {
    angle: normalizeAngle(imageObject.angle ?? 0),
    height: naturalHeight * scaleY,
    naturalHeight,
    naturalWidth,
    scalePercent: scaleX * 100,
    width: naturalWidth * scaleX,
  };
}

/**
 * 되돌리기에 필요한 현재 transform을 복사한다.
 */
export function captureImageTransform(
  imageObject: fabric.FabricImage,
): FabricImageTransform {
  const scaleX = imageObject.scaleX ?? 1;
  return {
    angle: imageObject.angle ?? 0,
    flipX: imageObject.flipX ?? false,
    flipY: imageObject.flipY ?? false,
    scaleX,
    scaleY: imageObject.scaleY ?? scaleX,
  };
}

/**
 * 저장한 transform을 중심을 유지한 채 다시 적용한다.
 */
export function restoreImageTransform(
  canvas: fabric.Canvas,
  imageObject: fabric.FabricImage,
  transform: FabricImageTransform,
) {
  const { angle, ...flipAndScale } = transform;
  imageObject.set(flipAndScale);
  imageObject.rotate(angle);
  imageObject.setCoords();
  canvas.requestRenderAll();
  return true;
}

/**
 * Fabric image의 scale을 toolbar 입력값 기준으로 갱신한다.
 * 값이 유효하지 않거나 실제 변경이 없으면 dirty 신호를 만들지 않도록 false를 반환한다.
 */
export function applyImageScale(
  canvas: fabric.Canvas,
  imageObject: fabric.FabricImage,
  transform: FabricScaleTransform,
) {
  if (
    !Number.isFinite(transform.width) ||
    !Number.isFinite(transform.height) ||
    !Number.isFinite(transform.scalePercent) ||
    transform.width <= 0 ||
    transform.height <= 0 ||
    transform.scalePercent <= 0
  ) {
    return false;
  }
  const naturalWidth = Math.max(1, imageObject.width ?? 1);
  const nextScale = transform.width / naturalWidth;
  const currentScaleX = imageObject.scaleX ?? 1;
  const currentScaleY = imageObject.scaleY ?? currentScaleX;
  if (
    isNearlyEqual(currentScaleX, nextScale) &&
    isNearlyEqual(currentScaleY, nextScale)
  ) {
    return false;
  }
  imageObject.set({ scaleX: nextScale, scaleY: nextScale });
  imageObject.setCoords();
  canvas.requestRenderAll();
  return true;
}

/**
 * Fabric image의 회전 각도를 정규화해 적용한다.
 * 기존 각도와 같으면 render 요청 없이 false를 반환한다.
 */
export function applyImageAngle(
  canvas: fabric.Canvas,
  imageObject: fabric.FabricImage,
  angle: number,
) {
  const nextAngle = normalizeAngle(angle);
  if (isNearlyEqual(normalizeAngle(imageObject.angle ?? 0), nextAngle)) {
    return false;
  }
  imageObject.rotate(nextAngle);
  imageObject.setCoords();
  canvas.requestRenderAll();
  return true;
}

/**
 * 이미지를 원본 transform으로 되돌리고 현재 canvas에 맞는 display zoom을 다시 계산한다.
 */
export function resetImageView(input: {
  canvas: fabric.Canvas;
  imageObject: fabric.FabricImage;
  syncObjectProbes(): void;
  updateDisplayZoomRange(containScale: number): void;
}) {
  const { canvas, imageObject } = input;
  centerObjectInCanvas(imageObject, {
    width: canvas.getWidth(),
    height: canvas.getHeight(),
  });
  imageObject.set({
    angle: 0,
    scaleX: 1,
    scaleY: 1,
    flipX: false,
    flipY: false,
  });
  imageObject.setCoords();
  const objectBounds = rectFromBounds(imageObject.getBoundingRect());
  const displayScale = getContainScale(
    { width: objectBounds.width, height: objectBounds.height },
    {
      width: Math.max(1, canvas.getWidth() * 0.78),
      height: Math.max(1, canvas.getHeight() * 0.78),
    },
  );
  applyDisplayViewportFit(canvas, imageObject, displayScale);
  input.updateDisplayZoomRange(displayScale);
  canvas.setActiveObject(imageObject);
  canvas.requestRenderAll();
  input.syncObjectProbes();
  return true;
}

/**
 * 현재 active object를 delta 각도만큼 회전한다.
 * active object가 없으면 호출자가 dirty 처리하지 않도록 false를 반환한다.
 */
export function rotateActiveObject(canvas: fabric.Canvas, deltaDeg: number) {
  const activeObject = canvas.getActiveObject();
  if (!activeObject) return false;
  activeObject.rotate(
    ((((activeObject.angle ?? 0) + deltaDeg) % 360) + 360) % 360,
  );
  activeObject.setCoords();
  canvas.requestRenderAll();
  return true;
}

/**
 * 현재 active object를 지정한 축으로 반전한다.
 * active object가 없으면 호출자가 dirty 처리하지 않도록 false를 반환한다.
 */
export function flipActiveObject(canvas: fabric.Canvas, axis: "x" | "y") {
  const activeObject = canvas.getActiveObject();
  if (!activeObject) return false;
  if (axis === "x") {
    activeObject.set("flipX", !activeObject.flipX);
  } else {
    activeObject.set("flipY", !activeObject.flipY);
  }
  activeObject.setCoords();
  canvas.requestRenderAll();
  return true;
}
