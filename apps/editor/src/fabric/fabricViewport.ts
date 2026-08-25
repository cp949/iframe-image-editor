import * as fabric from "fabric";
import type { Rect } from "./fabricGeometry";

/**
 * Fabric `getBoundingRect()` 계열 결과를 내부 Rect 타입으로 정규화한다.
 * 호출 측은 Fabric 객체별 반환 타입 차이를 신경 쓰지 않고 geometry helper에
 * 같은 형태의 값을 넘길 수 있다.
 */
export function rectFromBounds(bounds: {
  left: number;
  top: number;
  width: number;
  height: number;
}): Rect {
  return {
    left: bounds.left,
    top: bounds.top,
    width: bounds.width,
    height: bounds.height,
  };
}

/**
 * wheel zoom 다음 배율을 순수 계산으로 산출한다.
 * `Math.exp(-deltaY * 0.001)` 곡선은 wheel/trackpad 양쪽에서 자연스러운
 * 곱셈 가속을 만들고, 결과는 [minZoom, maxZoom] 사이로 clamp 된다.
 */
export function getNextDisplayZoom(input: {
  currentZoom: number;
  minZoom: number;
  maxZoom: number;
  deltaY: number;
}): number {
  const factor = Math.exp(-input.deltaY * 0.001);
  const next = input.currentZoom * factor;
  return Math.min(Math.max(next, input.minZoom), input.maxZoom);
}

/**
 * Fabric viewport transform을 객체 중심 기준 contain fit 배율로 맞춘다.
 * 이미지 객체 자체의 scale/angle/flip은 건드리지 않고 display transform만
 * 바꾸므로 export 크기와 dirty 상태가 흔들리지 않는다.
 */
export function applyDisplayViewportFit(
  canvas: fabric.Canvas,
  object: fabric.FabricObject,
  displayScale: number,
) {
  const center = object.getCenterPoint();
  canvas.setViewportTransform([
    displayScale,
    0,
    0,
    displayScale,
    canvas.getWidth() / 2 - center.x * displayScale,
    canvas.getHeight() / 2 - center.y * displayScale,
  ]);
}

/**
 * canvas.viewportTransform 의 역행렬을 적용해 viewport 네 모서리를
 * Fabric canvas 좌표계로 되돌린 bounding rect를 반환한다.
 * initial crop rect를 visible 영역 안에서 만들기 위한 입력으로 쓰인다.
 */
export function getVisibleCanvasRect(canvas: fabric.Canvas): Rect {
  const transform = canvas.viewportTransform ?? [1, 0, 0, 1, 0, 0];
  const inverse = fabric.util.invertTransform(transform);
  const width = canvas.getWidth();
  const height = canvas.getHeight();
  const corners = [
    new fabric.Point(0, 0),
    new fabric.Point(width, 0),
    new fabric.Point(width, height),
    new fabric.Point(0, height),
  ].map((corner) => fabric.util.transformPoint(corner, inverse));
  const left = Math.min(...corners.map((point) => point.x));
  const top = Math.min(...corners.map((point) => point.y));
  const right = Math.max(...corners.map((point) => point.x));
  const bottom = Math.max(...corners.map((point) => point.y));
  return {
    left,
    top,
    width: right - left,
    height: bottom - top,
  };
}

/**
 * fabric 좌표계 rect를 현재 viewport/CSS pixel 좌표계 rect로 투영한다.
 * 테스트 probe와 React overlay는 DOM 좌표로 렌더되므로 Fabric transform을
 * 적용한 bounding rect가 필요하다.
 */
export function projectRectToViewport(canvas: fabric.Canvas, rect: Rect): Rect {
  const transform = canvas.viewportTransform ?? [1, 0, 0, 1, 0, 0];
  const points = [
    new fabric.Point(rect.left, rect.top),
    new fabric.Point(rect.left + rect.width, rect.top),
    new fabric.Point(rect.left + rect.width, rect.top + rect.height),
    new fabric.Point(rect.left, rect.top + rect.height),
  ].map((point) => fabric.util.transformPoint(point, transform));
  const left = Math.min(...points.map((point) => point.x));
  const top = Math.min(...points.map((point) => point.y));
  const right = Math.max(...points.map((point) => point.x));
  const bottom = Math.max(...points.map((point) => point.y));

  return {
    left,
    top,
    width: right - left,
    height: bottom - top,
  };
}
