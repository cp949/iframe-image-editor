import * as fabric from "fabric";
import { resizeCropRectForViewportZoom } from "./fabricCrop";
import { syncCropRectViewportStroke } from "./fabricCropControls";
import { getContainScale } from "./fabricImage";
import {
  applyDisplayViewportFit,
  getNextDisplayZoom,
  rectFromBounds,
} from "./fabricViewport";

export type ViewportTransform = [
  number,
  number,
  number,
  number,
  number,
  number,
];

export const DISPLAY_ZOOM_STEP_FACTOR = 1.2;

/**
 * toolbar, overlay처럼 자체 입력 동작을 가진 DOM target인지 판단한다.
 * viewport zoom listener는 이 표면 위 이벤트를 가로채지 않는다.
 */
export function isInteractiveElementTarget(target: EventTarget | null) {
  if (!(target instanceof Element)) return false;
  return Boolean(
    target.closest('button, input, select, textarea, [contenteditable="true"]'),
  );
}

/**
 * Fabric canvas의 현재 viewport transform을 6개 숫자 tuple로 복사한다.
 * transform이 아직 없으면 현재 zoom을 기준으로 한 단위 transform을 사용한다.
 */
export function cloneViewportTransform(
  canvas: fabric.Canvas,
  fallbackZoom: number,
): ViewportTransform {
  return [
    ...(canvas.viewportTransform ?? [fallbackZoom, 0, 0, fallbackZoom, 0, 0]),
  ] as ViewportTransform;
}

/**
 * 두 손가락 gesture의 거리와 중점을 Fabric zoom 입력으로 사용할 값으로 변환한다.
 */
export function getTouchZoomPoint(
  touches: TouchList,
  viewportElement: HTMLElement,
) {
  const first = touches[0];
  const second = touches[1];
  const rect = viewportElement.getBoundingClientRect();
  if (!first || !second) {
    return {
      distance: 0,
      point: new fabric.Point(0, 0),
    };
  }
  return {
    distance: Math.hypot(
      first.clientX - second.clientX,
      first.clientY - second.clientY,
    ),
    point: new fabric.Point(
      (first.clientX + second.clientX) / 2 - rect.left,
      (first.clientY + second.clientY) / 2 - rect.top,
    ),
  };
}

/**
 * mouse wheel 이벤트 좌표를 viewport 내부 Fabric zoom 기준점으로 바꾼다.
 */
export function getWheelZoomPoint(
  event: WheelEvent,
  viewportElement: HTMLElement,
) {
  const rect = viewportElement.getBoundingClientRect();
  return new fabric.Point(event.clientX - rect.left, event.clientY - rect.top);
}

/**
 * toolbar의 +/- 버튼이 사용할 다음 display zoom을 계산한다.
 */
export function getStepDisplayZoom(input: {
  currentZoom: number;
  direction: "in" | "out";
  minZoom: number;
  maxZoom: number;
}) {
  const factor =
    input.direction === "in"
      ? DISPLAY_ZOOM_STEP_FACTOR
      : 1 / DISPLAY_ZOOM_STEP_FACTOR;
  return Math.min(
    Math.max(input.currentZoom * factor, input.minZoom),
    input.maxZoom,
  );
}

/**
 * wheel delta가 만들 다음 display zoom을 계산한다.
 */
export function getWheelDisplayZoom(input: {
  currentZoom: number;
  deltaY: number;
  minZoom: number;
  maxZoom: number;
}) {
  return getNextDisplayZoom(input);
}

/**
 * pinch 시작 거리와 현재 거리의 비율로 다음 display zoom을 계산한다.
 */
export function getPinchDisplayZoom(input: {
  startDistance: number;
  startZoom: number;
  currentDistance: number;
  minZoom: number;
  maxZoom: number;
}) {
  if (input.startDistance <= 0 || input.currentDistance <= 0) {
    return input.startZoom;
  }
  return Math.min(
    Math.max(
      input.startZoom * (input.currentDistance / input.startDistance),
      input.minZoom,
    ),
    input.maxZoom,
  );
}

/**
 * display zoom 변화에 맞춰 canvas viewport와 crop rect의 화면 기준 크기를 함께 갱신한다.
 */
export function applyDisplayZoom(input: {
  canvas: fabric.Canvas;
  cropRect: fabric.Rect | null;
  nextZoom: number;
  point: fabric.Point;
}) {
  const previousZoom = input.canvas.getZoom();
  const previousViewportTransform = cloneViewportTransform(
    input.canvas,
    previousZoom,
  );
  input.canvas.zoomToPoint(input.point, input.nextZoom);
  const nextViewportTransform = cloneViewportTransform(
    input.canvas,
    input.nextZoom,
  );
  if (input.cropRect) {
    resizeCropRectForViewportZoom({
      cropRect: input.cropRect,
      nextViewportTransform,
      previousZoom,
      previousViewportTransform,
      nextZoom: input.nextZoom,
    });
    syncCropRectViewportStroke(input.canvas, input.cropRect);
  }
}

/**
 * image object를 canvas viewport 안에 contain fit으로 맞추고 crop stroke도 동기화한다.
 * 반환한 display scale은 zoom range 갱신에 사용한다.
 */
export function fitObjectToDisplayViewport(input: {
  canvas: fabric.Canvas;
  cropRect: fabric.Rect | null;
  imageObject: fabric.FabricImage;
}) {
  const objectBounds = rectFromBounds(input.imageObject.getBoundingRect());
  const displayScale = getContainScale(
    { width: objectBounds.width, height: objectBounds.height },
    {
      width: Math.max(1, input.canvas.getWidth() * 0.78),
      height: Math.max(1, input.canvas.getHeight() * 0.78),
    },
  );
  applyDisplayViewportFit(input.canvas, input.imageObject, displayScale);
  if (input.cropRect) {
    syncCropRectViewportStroke(input.canvas, input.cropRect);
  }
  return displayScale;
}
