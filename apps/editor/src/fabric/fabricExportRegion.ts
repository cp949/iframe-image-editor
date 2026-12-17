/**
 * Fabric export가 공통으로 사용하는 영역 정규화와 출력 배율 정책을 모은다.
 */
import type * as fabric from "fabric";
import { MAX_IMAGE_OUTPUT_PIXELS } from "../image/imageSizePolicy";

export type ExportSize = {
  width: number;
  height: number;
};

export type ExportRegion = {
  left: number;
  top: number;
  width: number;
  height: number;
};

/**
 * raster 이미지 export에서 최대 long-edge를 넘지 않는 축소 multiplier를 계산한다.
 *
 * @param size export 대상 영역 크기
 * @param maxLength 허용할 최대 long-edge. 0 이하이면 원본 크기를 유지한다.
 * @returns 출력 크기에 곱할 multiplier
 */
export function getExportMultiplier(
  size: ExportSize,
  maxLength: number,
): number {
  if (maxLength <= 0) return 1;
  const longest = Math.max(size.width, size.height);
  if (longest <= maxLength) return 1;
  return maxLength / longest;
}

/**
 * SVG late rasterize 전용 multiplier 계산.
 * raster 이미지와 달리 SVG는 출력 시점에 vector를 직접 raster화하므로
 * region이 maxLength보다 작아도 upscale을 허용해 출력 long-edge가 maxLength에 도달한다.
 * 다만 확대는 출력 픽셀이 MAX_IMAGE_OUTPUT_PIXELS를 넘지 않는 배율까지만 허용한다.
 * maxLength가 0 이하이면 region 크기를 그대로 사용한다.
 *
 * @param size export 대상 영역 크기
 * @param maxLength 목표 long-edge. 0 이하이면 원본 크기를 유지한다.
 * @returns 출력 크기에 곱할 multiplier
 */
export function getSvgExportMultiplier(
  size: ExportSize,
  maxLength: number,
): number {
  if (maxLength <= 0) return 1;
  const longest = Math.max(size.width, size.height);
  if (longest <= 0) return 1;
  const multiplier = maxLength / longest;
  if (multiplier <= 1) return multiplier;
  const budget = Math.sqrt(
    MAX_IMAGE_OUTPUT_PIXELS / (size.width * size.height),
  );
  return Math.max(1, Math.min(multiplier, budget));
}

/**
 * canvas.toDataURL 결과를 확인한다.
 * 브라우저는 한도를 넘는 canvas에서 예외 없이 "data:,"를 돌려주므로 성공으로 넘기지 않는다.
 */
export function assertExportDataUrl(value: string): string {
  if (value === "data:,") {
    throw new Error("Canvas export produced an empty image.");
  }
  return value;
}

/**
 * Fabric bounding rect를 export API에 넘길 정수 영역으로 정규화한다.
 *
 * @param region Fabric이 계산한 export 대상 영역
 * @returns 좌표는 반올림하고 width/height는 최소 1을 보장한 영역
 */
export function normalizeExportRegion(region: ExportRegion): ExportRegion {
  return {
    left: Math.round(region.left),
    top: Math.round(region.top),
    width: Math.max(1, Math.round(region.width)),
    height: Math.max(1, Math.round(region.height)),
  };
}

/**
 * Fabric object의 bounding rect를 export 영역 정책에 맞춰 정규화한다.
 *
 * @param object export 대상 Fabric object
 * @returns object bounding rect 기반 export 영역
 */
export function getObjectExportRegion(
  object: fabric.FabricObject,
): ExportRegion {
  return normalizeExportRegion(object.getBoundingRect());
}
