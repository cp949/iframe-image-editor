import * as fabric from "fabric";
import type { Rect } from "./fabricGeometry";
import { EDITOR_ACCENT_COLOR } from "./fabricSelectionControls";

// crop 결과에서 제외될 영역을 구분하는 어두운 덮개 색.
const CROP_OUTSIDE_DIM_COLOR = "rgba(31,41,51,0.45)";
// 덮개 바깥 사각형의 반지름. 어떤 viewport 크기도 덮을 만큼 크게 둔다.
const CROP_OUTSIDE_DIM_EXTENT_PX = 10000;

// crop rect 외곽선 두께는 생성 옵션과 초기 viewport margin 계산이 함께 사용한다.
export const CROP_RECT_STROKE_WIDTH_PX = 2;

/**
 * crop handle 시각/히트 분리 계약.
 *
 * 모바일 손가락 터치는 데스크탑 mouse pointer 와 달리 정확도가 낮아
 * "보이는 핸들 크기" 그대로 hit test 를 잡으면 corner 에 손가락이 닿아도
 * 빗나가는 경우가 잦다. 동시에 시각적으로 큰 핸들을 그대로 보여주면
 * crop rect 본체와 비교해 핸들이 과해 보여 디자인 일관성을 해친다.
 *
 * 따라서 다음 계약으로 둘을 분리한다.
 *  - `CROP_HANDLE_VISUAL_SIZE_PX` : 사용자가 보는 ring/dot 의 한 변(px).
 *  - `CROP_HANDLE_HIT_SIZE_PX`    : Fabric `cornerSize` 에 들어가는 mouse hit 한 변.
 *  - `CROP_HANDLE_TOUCH_HIT_SIZE_PX` : Fabric `touchCornerSize` 에 들어가는 touch hit 한 변.
 *
 * Fabric 7.3.1 의 Control API 에서 `cornerSize` 는 mouse 이벤트의 hit detection
 * 과 default visual size 양쪽에 모두 쓰이고, `touchCornerSize` 는 `isTouchEvent`
 * 일 때만 사용되는 hit area 다. `Control.sizeX/sizeY` 로는 hit area 도 같이
 * 따라가므로 "visual 만 작게" 분리는 불가능하다. 그래서 이 분리는 실제 적용에서
 *   1. `cornerSize` 를 hit 기준(36px) 으로 키우고
 *   2. `Control.render` 에서 작은 ring(12~14px) 만 그려 시각만 줄이고
 *   3. `touchCornerSize` 를 추가로 더 키워(≥44px) 손가락 hit 을 보장
 * 하는 방식으로 구현한다.
 */
export const CROP_HANDLE_VISUAL_SIZE_PX = 12;

/**
 * mouse `cornerSize`. Material/HIG 권장 터치 타깃은 44~48px 이지만 그 값을
 * 그대로 mouse cornerSize 로 쓰면 작은 crop rect 에서 인접한 corner/edge handle
 * 의 hit area 가 서로 겹쳐 잘못된 핸들이 잡힌다. 그래서 mouse 기준에서는
 * 36px 로 한 단계 줄여 hit 영역 충돌을 피하면서도 데스크탑 정밀 포인터에
 * 충분한 여유를 둔다. 모바일 손가락 hit 보강은 `CROP_HANDLE_TOUCH_HIT_SIZE_PX`
 * 가 담당한다.
 */
export const CROP_HANDLE_HIT_SIZE_PX = 36;

/**
 * touch `touchCornerSize`. Apple HIG / Material 권장 최소 터치 타깃 44px 을
 * 하한으로 둔다. mouse hit 보다 항상 크거나 같아야 한다 — 단위 테스트가
 * 이 invariant 를 회귀로 잡는다.
 */
export const CROP_HANDLE_TOUCH_HIT_SIZE_PX = 44;

/**
 * crop handle 의 hit bounding box 를 fabric 좌표계에서 계산한다.
 * Fabric 의 corner hit detection 은 control 중심을 기준으로 한 변 길이
 * `cornerSize` 의 정사각형을 사용한다. viewport margin 계산이나
 * 단위 테스트가 같은 규칙으로 hit 영역을 추론할 수 있도록 helper 로 노출한다.
 * 입력 좌표는 정수가 아닐 수 있어 그대로 두고, 크기는 `Math.max(1, …)` 로
 * 하한만 보장해 음수/0 입력에서도 의미 있는 사각형이 나오게 한다.
 */
export function getCropHandleHitBounds(
  centerX: number,
  centerY: number,
  hitSizePx: number = CROP_HANDLE_HIT_SIZE_PX,
): Rect {
  const size = Math.max(1, hitSizePx);
  const half = size / 2;
  return {
    left: centerX - half,
    top: centerY - half,
    width: size,
    height: size,
  };
}

/**
 * Fabric crop mode에서 사용하는 crop rect 객체를 만든다.
 * 위치와 크기는 호출 측이 계산한 fabric 좌표계 crop 영역을 그대로 사용하고,
 * 핸들 hit target과 테스트 식별자처럼 crop rect 생성 계약에 속한 옵션만
 * 이 함수에 모아 둔다.
 */
export function createCropRect(crop: Rect): fabric.Rect {
  return new fabric.Rect({
    originX: "left",
    originY: "top",
    left: crop.left,
    top: crop.top,
    width: crop.width,
    height: crop.height,
    fill: "rgba(255,255,255,0.08)",
    stroke: EDITOR_ACCENT_COLOR,
    strokeWidth: CROP_RECT_STROKE_WIDTH_PX,
    strokeUniform: true,
    lockRotation: true,
    lockScalingFlip: true,
    transparentCorners: true,
    cornerColor: EDITOR_ACCENT_COLOR,
    borderColor: EDITOR_ACCENT_COLOR,
    cornerSize: CROP_HANDLE_HIT_SIZE_PX,
    touchCornerSize: CROP_HANDLE_TOUCH_HIT_SIZE_PX,
    data: { testId: "fabric-crop-rect" },
  });
}

/**
 * crop rect stroke를 화면 px 기준 두께로 맞춘다.
 * Fabric object stroke는 viewport zoom의 영향을 받으므로, fabric 좌표계 strokeWidth를
 * 현재 zoom의 역수로 낮춰 사용자가 보는 테두리 두께를 일정하게 유지한다.
 */
export function syncCropRectViewportStroke(
  canvas: fabric.Canvas,
  cropRect: fabric.Rect,
): void {
  const zoom = Math.max(canvas.getZoom(), 0.0001);
  const strokeWidth = CROP_RECT_STROKE_WIDTH_PX / zoom;
  if (typeof cropRect.set === "function") {
    cropRect.set({ strokeWidth });
    return;
  }
  cropRect.strokeWidth = strokeWidth;
}

/**
 * crop rect의 Fabric controls를 crop 전용 시각 규칙으로 설정한다.
 * 실제 hit area는 크게 유지하고, 보이는 handle만 작은
 * ring으로 덮어써 모바일 hit 안정성과 시각 밀도를 함께 지킨다.
 */
export function configureCropRectControls(cropRect: fabric.Rect): void {
  const renderHandleRing: fabric.Control["render"] = (
    ctx,
    left,
    top,
    styleOverride,
    fabricObject,
  ) => {
    const fill = "#ffffff";
    const stroke =
      styleOverride?.cornerStrokeColor ??
      fabricObject.cornerStrokeColor ??
      fabricObject.cornerColor ??
      EDITOR_ACCENT_COLOR;
    ctx.save();
    ctx.fillStyle = fill;
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(left, top, CROP_HANDLE_VISUAL_SIZE_PX / 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  };
  const handleControls = fabric.controlsUtils.createObjectDefaultControls();
  for (const key of ["tl", "tr", "bl", "br", "mt", "mb", "ml", "mr"] as const) {
    handleControls[key].render = renderHandleRing;
  }
  cropRect.controls = handleControls;
  cropRect.setControlVisible("mtr", false);

  // 선택 장식은 export canvas에 그려지지 않아, 덮개가 결과 이미지에 섞이지 않는다.
  const drawBorders = cropRect.drawBorders;
  cropRect.drawBorders = function drawDimmedBorders(
    ctx,
    options,
    styleOverride,
  ) {
    // 이 시점의 ctx 원점은 crop rect 중심이고 회전각이 반영돼 있다.
    const size = this._calculateCurrentDimensions();
    const extent = CROP_OUTSIDE_DIM_EXTENT_PX;
    ctx.save();
    ctx.beginPath();
    ctx.rect(-extent, -extent, extent * 2, extent * 2);
    ctx.rect(-size.x / 2, -size.y / 2, size.x, size.y);
    ctx.fillStyle = CROP_OUTSIDE_DIM_COLOR;
    ctx.fill("evenodd");
    ctx.restore();
    return drawBorders.call(this, ctx, options, styleOverride);
  };
}
