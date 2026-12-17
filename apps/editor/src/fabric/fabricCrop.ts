import type * as fabric from "fabric";
import { insetRect, intersectRects, type Rect } from "./fabricGeometry";
import { getVisibleCanvasRect } from "./fabricViewport";

// initial crop rect 가시성 보정.
// 너비 또는 높이가 이 값보다 작은 visible 교집합은 fallback 처리해
// 사용자가 잡을 수 없는 극도로 가는 crop rect가 만들어지는 상황을 막는다.
const MIN_VISIBLE_CROP_BOUNDS_PX = 16;

// viewport-safe margin을 지정하지 않은 호출은 기존 stroke 수준의 최소 여백만 둔다.
const DEFAULT_VISIBLE_CROP_BOUNDS_MARGIN_PX = 2;

type ViewportTransform = [number, number, number, number, number, number];

/**
 * crop rect 의 scaleX/scaleY 를 풀어서 fabric 좌표계 bounds 로 환산한다.
 * apply 경로(`applyCrop`)와 size overlay 경로가 같은 helper 를 호출하도록
 * 모듈 레벨에서 export 한다. width/height 는 scale 적용 후 최소 1px 을 보장해
 * 사용자가 잡을 수 없을 만큼 얇은 rect 가 만들어지지 않게 한다.
 */
export function getCropInnerBounds(cropRect: fabric.Rect): Rect {
  return {
    left: cropRect.left ?? 0,
    top: cropRect.top ?? 0,
    width: Math.max(1, (cropRect.width ?? 0) * (cropRect.scaleX ?? 1)),
    height: Math.max(1, (cropRect.height ?? 0) * (cropRect.scaleY ?? 1)),
  };
}

/**
 * viewport zoom 변경 후에도 crop rect가 같은 화면 위치와 CSS pixel 크기로
 * 보이도록 fabric 좌표계 bounds를 다시 계산한다.
 */
export function resizeCropRectForViewportZoom(input: {
  cropRect: fabric.Rect;
  previousZoom: number;
  nextZoom: number;
  previousViewportTransform?: ViewportTransform;
  nextViewportTransform?: ViewportTransform;
}) {
  const previousZoom = Math.max(input.previousZoom, 0.0001);
  const nextZoom = Math.max(input.nextZoom, 0.0001);
  const previousViewportTransform = input.previousViewportTransform ?? [
    previousZoom,
    0,
    0,
    previousZoom,
    0,
    0,
  ];
  const nextViewportTransform = input.nextViewportTransform ?? [
    nextZoom,
    0,
    0,
    nextZoom,
    0,
    0,
  ];
  const current = getCropInnerBounds(input.cropRect);
  const previousViewportBounds = projectRectWithTransform(
    current,
    previousViewportTransform,
  );
  const nextTopLeft = invertPointWithTransform(
    previousViewportBounds.left,
    previousViewportBounds.top,
    nextViewportTransform,
  );
  const nextWidth = Math.max(1, previousViewportBounds.width / nextZoom);
  const nextHeight = Math.max(1, previousViewportBounds.height / nextZoom);

  input.cropRect.set({
    left: nextTopLeft.x,
    top: nextTopLeft.y,
    width: nextWidth,
    height: nextHeight,
    scaleX: 1,
    scaleY: 1,
  });
  input.cropRect.setCoords();
}

function projectRectWithTransform(
  rect: Rect,
  transform: ViewportTransform,
): Rect {
  const points = [
    transformPoint(rect.left, rect.top, transform),
    transformPoint(rect.left + rect.width, rect.top, transform),
    transformPoint(rect.left + rect.width, rect.top + rect.height, transform),
    transformPoint(rect.left, rect.top + rect.height, transform),
  ];
  const left = Math.min(...points.map((point) => point.x));
  const top = Math.min(...points.map((point) => point.y));
  const right = Math.max(...points.map((point) => point.x));
  const bottom = Math.max(...points.map((point) => point.y));
  return { left, top, width: right - left, height: bottom - top };
}

function transformPoint(
  x: number,
  y: number,
  transform: ViewportTransform,
): { x: number; y: number } {
  const [a, b, c, d, e, f] = transform;
  return {
    x: a * x + c * y + e,
    y: b * x + d * y + f,
  };
}

function invertPointWithTransform(
  x: number,
  y: number,
  transform: ViewportTransform,
): { x: number; y: number } {
  const [a, b, c, d, e, f] = transform;
  const determinant = a * d - b * c;
  if (Math.abs(determinant) < 0.0001) return { x, y };
  return {
    x: (d * (x - e) - c * (y - f)) / determinant,
    y: (-b * (x - e) + a * (y - f)) / determinant,
  };
}

/**
 * initial crop rect 기준 영역을 계산한다.
 * 현재 viewport와 active image 영역의 교집합을 우선하되, 교집합이 없거나
 * 너무 작으면 사용자가 잡을 수 없는 crop rect를 막기 위해 전체 image rect로
 * fallback한다. moving/scaling clamp는 호출 측에서 별도로 image rect 전체를
 * 사용해야 한다.
 */
export function getInitialCropBounds(input: {
  canvas: fabric.Canvas;
  imageRect: Rect;
  viewportMarginPx?: number;
}): Rect {
  const zoom = Math.max(input.canvas.getZoom(), 0.0001);
  const marginPx =
    input.viewportMarginPx ?? DEFAULT_VISIBLE_CROP_BOUNDS_MARGIN_PX;
  const visible = insetRect(
    getVisibleCanvasRect(input.canvas),
    Math.max(0, marginPx) / zoom,
  );
  const intersection = intersectRects(visible, input.imageRect);
  if (
    !intersection ||
    intersection.width < MIN_VISIBLE_CROP_BOUNDS_PX ||
    intersection.height < MIN_VISIBLE_CROP_BOUNDS_PX
  ) {
    return input.imageRect;
  }
  return intersection;
}

/**
 * crop rect scale을 실제 width/height로 확정하고 선택 비율만 유지한다.
 */
export function lockCropRectAspectRatio(input: {
  cropRect: fabric.Rect;
  imageRect: Rect;
  ratio: number | null;
}) {
  const nextWidth = Math.max(
    1,
    (input.cropRect.width ?? 1) * (input.cropRect.scaleX ?? 1),
  );
  const nextHeight =
    input.ratio == null
      ? Math.max(1, (input.cropRect.height ?? 1) * (input.cropRect.scaleY ?? 1))
      : Math.max(1, nextWidth / input.ratio);

  input.cropRect.set({
    left: input.cropRect.left ?? 0,
    top: input.cropRect.top ?? 0,
    width: nextWidth,
    height: nextHeight,
    scaleX: 1,
    scaleY: 1,
  });
}

/**
 * 선택된 crop ratio에 맞춰 현재 crop rect를 이미지 경계 안에서 다시 맞춘다.
 * ratio overlay 변경 시 사용자가 보고 있던 crop 중심을 최대한 유지하면서,
 * 새 비율이 이미지 bounds 밖으로 나가지 않도록 보정한다.
 */
export function recenterCropForRatio(input: {
  cropRect: fabric.Rect;
  imageRect: Rect;
  ratio: number | null;
}) {
  const effectiveBounds = input.imageRect;
  const current = {
    width: Math.max(
      1,
      (input.cropRect.width ?? 1) * (input.cropRect.scaleX ?? 1),
    ),
    height: Math.max(
      1,
      (input.cropRect.height ?? 1) * (input.cropRect.scaleY ?? 1),
    ),
    left: input.cropRect.left ?? 0,
    top: input.cropRect.top ?? 0,
  };
  const centerX = current.left + current.width / 2;
  const centerY = current.top + current.height / 2;

  let targetWidth: number;
  let targetHeight: number;
  if (input.ratio == null) {
    targetWidth = Math.min(current.width, effectiveBounds.width);
    targetHeight = Math.min(current.height, effectiveBounds.height);
  } else {
    const bestFitWidth = Math.min(
      effectiveBounds.width,
      effectiveBounds.height * input.ratio,
    );
    targetWidth = Math.max(1, bestFitWidth);
    targetHeight = Math.max(1, targetWidth / input.ratio);
  }

  const newLeft = clampValue(
    centerX - targetWidth / 2,
    effectiveBounds.left,
    effectiveBounds.left + effectiveBounds.width - targetWidth,
  );
  const newTop = clampValue(
    centerY - targetHeight / 2,
    effectiveBounds.top,
    effectiveBounds.top + effectiveBounds.height - targetHeight,
  );

  input.cropRect.set({
    left: newLeft,
    top: newTop,
    width: targetWidth,
    height: targetHeight,
    scaleX: 1,
    scaleY: 1,
  });
}

/** 키보드 조작 한 번의 변화량. 단위는 fabric 좌표(결과 이미지 px) */
export type CropNudge = {
  /** 위치 이동 또는 크기 조절 */
  kind: "move" | "resize";

  /** 가로 변화량. 오른쪽이 양수 */
  dx: number;

  /** 세로 변화량. 아래쪽이 양수 */
  dy: number;
};

/**
 * crop rect를 이미지 안에서 이동하거나 크기를 바꾼다.
 * 크기 조절은 왼쪽 위 모서리를 고정하며, 고정 비율이면 바뀐 축에 다른 축을 맞춘다.
 * 마우스로 이미지 밖까지 끌어 둔 영역은 먼저 안으로 들인다.
 */
export function nudgeCropRect(input: {
  cropRect: fabric.Rect;
  imageRect: Rect;
  ratio: number | null;
  nudge: CropNudge;
}) {
  const { imageRect, nudge, ratio } = input;
  const current = getCropInnerBounds(input.cropRect);
  const right = imageRect.left + imageRect.width;
  const bottom = imageRect.top + imageRect.height;

  let width = Math.min(current.width, imageRect.width);
  let height = Math.min(current.height, imageRect.height);
  let left = clampValue(current.left, imageRect.left, right - width);
  let top = clampValue(current.top, imageRect.top, bottom - height);

  if (nudge.kind === "move") {
    left = clampValue(left + nudge.dx, imageRect.left, right - width);
    top = clampValue(top + nudge.dy, imageRect.top, bottom - height);
  } else if (ratio == null) {
    width = clampValue(width + nudge.dx, 1, right - left);
    height = clampValue(height + nudge.dy, 1, bottom - top);
  } else {
    const wanted =
      nudge.dx !== 0 ? width + nudge.dx : (height + nudge.dy) * ratio;
    width = clampValue(
      wanted,
      Math.max(1, ratio),
      Math.min(right - left, (bottom - top) * ratio),
    );
    height = width / ratio;
  }

  input.cropRect.set({ left, top, width, height, scaleX: 1, scaleY: 1 });
}

function clampValue(value: number, min: number, max: number) {
  return Math.min(Math.max(value, min), Math.max(min, max));
}
