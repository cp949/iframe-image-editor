import { normalizeExportRegion } from "./fabricExport";

export type Rect = {
  left: number;
  top: number;
  width: number;
  height: number;
};

export type Size = {
  width: number;
  height: number;
};

/**
 * 이미지 bounds와 선택 비율에 맞는 초기 crop rect를 가운데에 만든다.
 */
export function getInitialCropRect(input: {
  imageLeft: number;
  imageTop: number;
  imageWidth: number;
  imageHeight: number;
  ratio: number;
}): Rect {
  const imageRatio = input.imageWidth / input.imageHeight;
  if (imageRatio > input.ratio) {
    const width = input.imageHeight * input.ratio;
    return {
      left: input.imageLeft + (input.imageWidth - width) / 2,
      top: input.imageTop,
      width,
      height: input.imageHeight,
    };
  }

  const height = input.imageWidth / input.ratio;
  return {
    left: input.imageLeft,
    top: input.imageTop + (input.imageHeight - height) / 2,
    width: input.imageWidth,
    height,
  };
}

/**
 * active image overlay 의 표시 크기 계약.
 * Fabric `getBoundingRect()` 결과(또는 같은 형태의 Rect)를 받아
 * `normalizeExportRegion` 과 동일한 정수화 규칙(`Math.max(1, Math.round(...))`)
 * 을 적용한 `{ width, height }` 만 반환한다. 입력은 viewport transform 과
 * 무관한 fabric 좌표계 bounds 이며, 호출 측이 display zoom/CSS pixel 값을
 * 흘려넣는 것을 막기 위해 `Rect` 만 받는다.
 */
export function getImageBoundsOverlaySize(bounds: Rect): Size {
  const region = normalizeExportRegion(bounds);
  return { width: region.width, height: region.height };
}

/**
 * crop result overlay 의 표시 크기 계약.
 * crop apply 와 export 가 사용하는 `clampRectToBounds → normalizeExportRegion`
 * 순서를 그대로 따라가서, overlay 가 보여주는 정수 크기와 실제로 잘려 나갈
 * 이미지 크기가 어긋나지 않도록 한다. 호출 측은 fabric 좌표계의 cropInnerBounds
 * 와 imageBounds 를 그대로 넘기면 된다.
 */
export function getCropResultOverlaySize(input: {
  cropInnerBounds: Rect;
  imageBounds: Rect;
}): Size {
  const region = normalizeExportRegion(
    clampRectToBounds(input.cropInnerBounds, input.imageBounds),
  );
  return { width: region.width, height: region.height };
}

/**
 * rect를 지정한 bounds 안으로 줄이거나 되돌린다.
 * 완전히 바깥으로 나간 rect도 최소 크기를 유지한 채 bounds 내부로 보정한다.
 */
export function clampRectToBounds(rect: Rect, bounds: Rect): Rect {
  const clampedHorizontal = clampAxis(
    rect.left,
    rect.width,
    bounds.left,
    bounds.width,
  );
  const clampedVertical = clampAxis(
    rect.top,
    rect.height,
    bounds.top,
    bounds.height,
  );

  return {
    left: clampedHorizontal.start,
    top: clampedVertical.start,
    width: clampedHorizontal.size,
    height: clampedVertical.size,
  };
}

/**
 * resize 입력을 imageRect 내부 crop rect로 변환한다.
 * 고정 비율이면 width 기준으로 ratio를 유지하고, 자유 비율이면 양 축을 독립적으로 제한한다.
 */
export function getScaledCropRect(input: {
  current: Rect;
  imageRect: Rect;
  nextWidth: number;
  nextHeight: number;
  ratio: number | null;
}): Rect {
  const width = Math.max(1, input.nextWidth);
  const height =
    input.ratio == null ? Math.max(1, input.nextHeight) : width / input.ratio;
  const maxWidth =
    input.imageRect.left + input.imageRect.width - input.current.left;
  const maxHeight =
    input.imageRect.top + input.imageRect.height - input.current.top;

  if (input.ratio == null) {
    return {
      left: input.current.left,
      top: input.current.top,
      width: Math.min(width, maxWidth),
      height: Math.min(height, maxHeight),
    };
  }

  const constrainedWidth = Math.min(width, maxWidth, maxHeight * input.ratio);
  return {
    left: input.current.left,
    top: input.current.top,
    width: constrainedWidth,
    height: constrainedWidth / input.ratio,
  };
}

/**
 * Fabric 계열 bounds 객체를 내부 Rect 형태로 맞춘다.
 */
export function getActiveObjectRect(bounds: {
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
 * 두 rect의 기하학적 교집합을 반환한다.
 * 너비 또는 높이가 1px 미만이면 의미 있는 영역이 없다고 보고 `null`을 반환해
 * 호출 측에서 fallback 분기를 명확히 둘 수 있게 한다.
 */
export function intersectRects(a: Rect, b: Rect): Rect | null {
  const left = Math.max(a.left, b.left);
  const top = Math.max(a.top, b.top);
  const right = Math.min(a.left + a.width, b.left + b.width);
  const bottom = Math.min(a.top + a.height, b.top + b.height);
  const width = right - left;
  const height = bottom - top;
  if (width < 1 || height < 1) return null;
  return { left, top, width, height };
}

/**
 * rect를 inset 만큼 사면에서 줄인다.
 * 너비와 높이는 음수가 되지 않도록 0으로 묶는다.
 */
export function insetRect(rect: Rect, inset: number): Rect {
  const width = Math.max(0, rect.width - inset * 2);
  const height = Math.max(0, rect.height - inset * 2);
  return {
    left: rect.left + inset,
    top: rect.top + inset,
    width,
    height,
  };
}

function clampAxis(
  start: number,
  size: number,
  boundsStart: number,
  boundsSize: number,
): { start: number; size: number } {
  const normalizedSize = Math.min(Math.max(1, size), Math.max(1, boundsSize));
  const end = start + normalizedSize;
  const boundsEnd = boundsStart + boundsSize;

  if (end <= boundsStart) {
    return { start: boundsStart, size: normalizedSize };
  }

  if (start >= boundsEnd) {
    return {
      start: boundsEnd - normalizedSize,
      size: normalizedSize,
    };
  }

  const nextStart = Math.max(boundsStart, start);
  const nextEnd = Math.min(end, boundsEnd);
  return {
    start: nextStart,
    size: Math.max(1, nextEnd - nextStart),
  };
}
