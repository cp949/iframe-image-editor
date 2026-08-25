/**
 * SVG preferred export를 유지할 수 있는 Fabric image transform 조건을 판정한다.
 */

import type * as fabric from "fabric";
import { getFabricImageMeta } from "./fabricImage";

const TRANSFORM_EPSILON = 0.0001;

function normalizeAngle(angle: number) {
  return ((angle % 360) + 360) % 360;
}

function isNearlyEqual(left: number, right: number) {
  return Math.abs(left - right) < TRANSFORM_EPSILON;
}

function hasSvgFlipDelta(input: {
  readonly current: boolean | undefined;
  readonly baseline: boolean | undefined;
}) {
  const current = input.current ?? false;
  if (input.baseline === undefined) return current;
  return current !== input.baseline;
}

function hasSvgAngleDelta(input: {
  readonly current: number | undefined;
  readonly baseline: number | undefined;
}) {
  const current = normalizeAngle(input.current ?? 0);
  const baseline = normalizeAngle(input.baseline ?? 0);
  return !isNearlyEqual(current, baseline);
}

/**
 * 현재 Fabric image를 SVG preferred export로 응답해도 되는지 판단한다.
 * vectorSource가 살아 있고 baseline 이후 회전/flip/편집 scale이 없을 때만 true를 반환한다.
 */
export function canExportPreferredSvg(imageObject: fabric.FabricImage) {
  const meta = getFabricImageMeta(imageObject);
  if (!meta?.vectorSource) return false;
  const scaleX = imageObject.scaleX ?? 1;
  const scaleY = imageObject.scaleY ?? scaleX;
  const initialScaleX = meta.svgInitialScaleX;
  const initialScaleY = meta.svgInitialScaleY ?? initialScaleX;
  const hasUserAngle = hasSvgAngleDelta({
    current: imageObject.angle,
    baseline: meta.svgInitialAngle,
  });
  const hasUserFlip =
    hasSvgFlipDelta({
      current: imageObject.flipX,
      baseline: meta.svgInitialFlipX,
    }) ||
    hasSvgFlipDelta({
      current: imageObject.flipY,
      baseline: meta.svgInitialFlipY,
    });
  const isInitialScale =
    typeof initialScaleX === "number" &&
    typeof initialScaleY === "number" &&
    isNearlyEqual(scaleX, initialScaleX) &&
    isNearlyEqual(scaleY, initialScaleY);
  return (
    !hasUserAngle &&
    !hasUserFlip &&
    (isNearlyEqual(scaleX, scaleY) || isInitialScale)
  );
}
