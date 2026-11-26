/**
 * 편집 대상 이미지의 Fabric 선택 프레임 시각 규칙.
 * 어떤 이미지 위에서도 보이도록 강조색 선과 흰 테두리를 겹치고,
 * 보이는 핸들 크기와 hit 영역을 분리한다.
 */
import * as fabric from "fabric";

// 선택 프레임, crop rect, toolbar CSS(--accent)가 공유하는 강조색. 흰 배경 대비 4.5:1 이상.
export const EDITOR_ACCENT_COLOR = "#1677d2";
const HALO_COLOR = "#ffffff";

const BORDER_WIDTH_PX = 2;
const HALO_BORDER_WIDTH_PX = 4;
const HANDLE_VISUAL_SIZE_PX = 12;
const HANDLE_HIT_SIZE_PX = 20;
const HANDLE_TOUCH_HIT_SIZE_PX = 44;
// 모서리와 변 중점의 거리는 변 길이의 절반이다. 터치 영역 두 개가 겹치지 않는 최소 변 길이.
const MIN_SIDE_FOR_MIDDLE_HANDLE_PX = HANDLE_TOUCH_HIT_SIZE_PX * 2;

const HANDLE_KEYS = ["tl", "tr", "bl", "br", "mt", "mb", "ml", "mr"] as const;

/**
 * 흰 테두리를 두른 사각 핸들을 그린다.
 * 객체 회전각을 따라가야 해 캔버스 좌표를 핸들 중심으로 옮긴 뒤 그린다.
 */
const renderSquareHandle: fabric.Control["render"] = (
  ctx,
  left,
  top,
  _styleOverride,
  fabricObject,
) => {
  const size = HANDLE_VISUAL_SIZE_PX;
  ctx.save();
  ctx.translate(left, top);
  ctx.rotate(fabric.util.degreesToRadians(fabricObject.getTotalAngle()));
  ctx.fillStyle = HALO_COLOR;
  ctx.fillRect(-size / 2 - 1, -size / 2 - 1, size + 2, size + 2);
  ctx.strokeStyle = EDITOR_ACCENT_COLOR;
  ctx.lineWidth = BORDER_WIDTH_PX;
  ctx.strokeRect(-size / 2 + 1, -size / 2 + 1, size - 2, size - 2);
  ctx.restore();
};

/**
 * 변 중점 핸들이 모서리 핸들의 터치 영역과 겹치지 않을 만큼 변이 긴지 판정한다.
 * 위아래 핸들은 화면상 너비, 좌우 핸들은 화면상 높이를 기준으로 한다.
 */
function hasRoomForMiddleHandle(
  object: Parameters<fabric.Control["getVisibility"]>[0],
  key: string,
): boolean {
  const zoom = object.canvas?.getZoom() ?? 1;
  if (key === "mt" || key === "mb") {
    return object.getScaledWidth() * zoom >= MIN_SIDE_FOR_MIDDLE_HANDLE_PX;
  }
  if (key === "ml" || key === "mr") {
    return object.getScaledHeight() * zoom >= MIN_SIDE_FOR_MIDDLE_HANDLE_PX;
  }
  return true;
}

/**
 * 이미지 객체에 선택 프레임 색, hit 영역, 핸들 모양을 적용한다.
 * 회전은 toolbar가 담당하므로 회전 핸들은 숨긴다.
 */
export function configureImageSelectionControls(
  object: fabric.FabricObject,
): void {
  const controls = fabric.controlsUtils.createObjectDefaultControls();
  for (const key of HANDLE_KEYS) {
    const control = controls[key];
    const isEnabled = control.getVisibility.bind(control);
    control.render = renderSquareHandle;
    control.getVisibility = (target, controlKey) =>
      isEnabled(target, controlKey) &&
      hasRoomForMiddleHandle(target, controlKey);
  }
  controls.mtr.visible = false;
  object.controls = controls;

  Object.assign(object, {
    borderColor: EDITOR_ACCENT_COLOR,
    borderScaleFactor: BORDER_WIDTH_PX,
    cornerColor: EDITOR_ACCENT_COLOR,
    cornerSize: HANDLE_HIT_SIZE_PX,
    touchCornerSize: HANDLE_TOUCH_HIT_SIZE_PX,
  });

  // Fabric은 테두리 색을 하나만 받는다. 흰 선을 먼저 굵게 그려 바탕 테두리를 만든다.
  const drawBorders = object.drawBorders;
  object.drawBorders = function drawHaloBorders(ctx, options, styleOverride) {
    ctx.save();
    ctx.lineWidth = HALO_BORDER_WIDTH_PX;
    drawBorders.call(this, ctx, options, {
      ...styleOverride,
      borderColor: HALO_COLOR,
    });
    ctx.lineWidth = BORDER_WIDTH_PX;
    drawBorders.call(this, ctx, options, {
      ...styleOverride,
      borderColor: EDITOR_ACCENT_COLOR,
    });
    ctx.restore();
  };
}
