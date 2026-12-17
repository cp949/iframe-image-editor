/**
 * Fabric canvas의 public export 진입점을 제공한다.
 *
 * 일반 PNG/SVG region export는 이 파일에서 처리하고, SVG vectorSource의 late rasterize
 * 흐름은 fabricSvgRasterExport에서 구현한 뒤 기존 import surface로 re-export한다.
 */
import type * as fabric from "fabric";
import {
  assertExportDataUrl,
  type ExportRegion,
  getExportMultiplier,
  normalizeExportRegion,
} from "./fabricExportRegion";
import { withNeutralViewport } from "./fabricExportViewport";
import type { FabricExportResult, FabricSvgExportResult } from "./fabricTypes";

export type { ExportRegion, ExportSize } from "./fabricExportRegion";
export {
  getExportMultiplier,
  getObjectExportRegion,
  getSvgExportMultiplier,
  normalizeExportRegion,
} from "./fabricExportRegion";
export {
  exportFabricCanvasRegionWithSvgRaster,
  type FabricSvgExportDeps,
  type FabricSvgExportInput,
} from "./fabricSvgRasterExport";

/**
 * 지정한 canvas region을 PNG data URL로 export한다.
 *
 * @param input canvas, export 영역, 최대 출력 long-edge
 * @returns PNG data URL과 실제 출력 크기 metadata
 */
export function exportFabricCanvasRegion(input: {
  canvas: fabric.Canvas;
  region: ExportRegion;
  maxLength: number;
  mimeType?: "image/png";
}): FabricExportResult {
  const region = normalizeExportRegion(input.region);
  const multiplier = getExportMultiplier(region, input.maxLength);
  // multiplier 적용 후 실제 출력 크기를 계산한다. 최솟값 1을 보장해
  // 빈 canvas export 시 0×0 이 반환되지 않도록 한다.
  const outputWidth = Math.max(1, Math.round(region.width * multiplier));
  const outputHeight = Math.max(1, Math.round(region.height * multiplier));

  const value = withNeutralViewport(input.canvas, () =>
    input.canvas.toDataURL({
      format: "png",
      left: region.left,
      top: region.top,
      width: region.width,
      height: region.height,
      multiplier,
      enableRetinaScaling: false,
    }),
  );

  return {
    value: assertExportDataUrl(value),
    width: outputWidth,
    height: outputHeight,
    mimeType: "image/png",
  };
}

/**
 * 지정한 canvas region을 SVG data URL로 export한다.
 *
 * @param input canvas와 export 영역
 * @returns SVG data URL과 region 크기 metadata
 */
export function exportFabricCanvasRegionAsSvg(input: {
  canvas: fabric.Canvas;
  region: ExportRegion;
}): FabricSvgExportResult {
  const region = normalizeExportRegion(input.region);
  const svg = withNeutralViewport(input.canvas, () =>
    input.canvas.toSVG({
      height: String(region.height),
      viewBox: {
        height: region.height,
        width: region.width,
        x: region.left,
        y: region.top,
      },
      width: String(region.width),
    }),
  );

  return {
    value: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`,
    width: region.width,
    height: region.height,
    mimeType: "image/svg+xml",
  };
}
