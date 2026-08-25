import type {
  FabricScaleTransform,
  FabricTransformSnapshot,
} from "../fabric/fabricTypes";

export type ScaleDraftSource = "width" | "height" | "percent";

/**
 * toolbar 입력에 표시할 숫자를 소수 둘째 자리까지 반올림한다.
 */
export function roundDisplayNumber(value: number) {
  return Math.round(value * 100) / 100;
}

/**
 * Fabric object 각도를 0 이상 360 미만 범위로 맞춘다.
 */
export function normalizeAngle(angle: number) {
  return ((angle % 360) + 360) % 360;
}

/**
 * rotate slider가 기대하는 -180 이상 180 이하 값으로 입력 각도를 변환한다.
 */
export function getSliderValue(value: string, fallback: number) {
  const angle = Number(value);
  if (!Number.isFinite(angle)) return normalizeSliderAngle(fallback);
  return normalizeSliderAngle(angle);
}

/**
 * 입력 source에 맞춰 aspect ratio를 유지하는 scale draft를 만든다.
 */
export function createScaleDraft(
  source: ScaleDraftSource,
  value: string,
  transform: FabricTransformSnapshot | null,
): FabricScaleTransform | null {
  if (!transform) return null;
  const numericValue = Number(value);
  if (!Number.isFinite(numericValue) || numericValue <= 0) return null;

  const nextScale =
    source === "width"
      ? numericValue / transform.naturalWidth
      : source === "height"
        ? numericValue / transform.naturalHeight
        : numericValue / 100;

  return {
    height: roundDisplayNumber(transform.naturalHeight * nextScale),
    scalePercent: roundDisplayNumber(nextScale * 100),
    width: roundDisplayNumber(transform.naturalWidth * nextScale),
  };
}

/**
 * 화면 표시용 scale draft가 현재 transform과 같은지 비교한다.
 */
export function isSameScaleDraft(
  draft: FabricScaleTransform,
  transform: FabricTransformSnapshot | null,
) {
  if (!transform) return false;
  return (
    draft.width === transform.width &&
    draft.height === transform.height &&
    draft.scalePercent === transform.scalePercent
  );
}

function normalizeSliderAngle(angle: number) {
  const normalized = normalizeAngle(angle);
  return normalized > 180 ? normalized - 360 : normalized;
}
