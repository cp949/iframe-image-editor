import type { Rect, Size } from "./fabricGeometry";

const CROP_SIZE_OVERLAY_OFFSET_PX = 8;
const CROP_SIZE_OVERLAY_EDGE_MARGIN_PX = 12;
const CROP_SIZE_OVERLAY_ESTIMATED_WIDTH_PX = 112;

/**
 * crop size overlay를 crop rect 상단 중앙 근처에 배치한다.
 * 위쪽 여백이 부족하면 rect 내부 상단으로 fallback하고, 좌우는 viewport 안쪽에
 * 머물도록 보수적으로 클램프한다.
 */
export function getCropSizeOverlayPosition(input: {
  cropRect: Rect;
  viewport: Size;
}): { left: number; top: number } {
  const minCenterX =
    CROP_SIZE_OVERLAY_EDGE_MARGIN_PX + CROP_SIZE_OVERLAY_ESTIMATED_WIDTH_PX / 2;
  const maxCenterX =
    input.viewport.width -
    CROP_SIZE_OVERLAY_EDGE_MARGIN_PX -
    CROP_SIZE_OVERLAY_ESTIMATED_WIDTH_PX / 2;
  const centerX = input.cropRect.left + input.cropRect.width / 2;
  const left = clamp(centerX, minCenterX, maxCenterX);
  const top =
    input.cropRect.top >= CROP_SIZE_OVERLAY_OFFSET_PX * 4
      ? input.cropRect.top - CROP_SIZE_OVERLAY_OFFSET_PX * 3
      : input.cropRect.top + CROP_SIZE_OVERLAY_OFFSET_PX;

  return {
    left,
    top: Math.min(
      Math.max(CROP_SIZE_OVERLAY_EDGE_MARGIN_PX, top),
      Math.max(CROP_SIZE_OVERLAY_EDGE_MARGIN_PX, input.viewport.height - 32),
    ),
  };
}

function clamp(value: number, min: number, max: number) {
  return Math.min(Math.max(value, min), Math.max(min, max));
}
