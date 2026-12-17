import type * as fabric from "fabric";
import { rasterizeSvgForOutput } from "../image/svgRasterize";
import {
  assertExportDataUrl,
  type ExportRegion,
  getSvgExportMultiplier,
  normalizeExportRegion,
} from "./fabricExportRegion";
import { withNeutralViewport } from "./fabricExportViewport";
import { createFabricImage, getFabricImageMeta } from "./fabricImage";
import type { FabricExportResult } from "./fabricTypes";

// SVG 원본을 출력 직전에 PNG로 raster화한 뒤 fabric canvas에 임시로 swap해
// 기존 region export 경로(회전/flip/scale 보존)를 그대로 재사용하기 위한 의존성.
// 단위 테스트는 라이브러리/Fabric 호출을 mock으로 주입해 swap 정책만 격리 검증한다.
export type FabricSvgExportDeps = {
  readonly rasterizeSvgForOutput?: typeof rasterizeSvgForOutput;
  readonly createFabricImage?: typeof createFabricImage;
};

export type FabricSvgExportInput = {
  canvas: fabric.Canvas;
  imageObject: fabric.FabricImage;
  vectorSrc: string;
  region: ExportRegion;
  maxLength: number;
};

function getSvgSurrogateFlip(input: {
  readonly current: boolean | undefined;
  readonly baseline: boolean | undefined;
}) {
  const current = input.current ?? false;
  if (input.baseline === undefined) return current;
  return current !== input.baseline;
}

function normalizeAngle(angle: number) {
  return ((angle % 360) + 360) % 360;
}

function getSvgSurrogateAngle(input: {
  readonly current: number | undefined;
  readonly baseline: number | undefined;
}) {
  const current = normalizeAngle(input.current ?? 0);
  const baseline = normalizeAngle(input.baseline ?? 0);
  return normalizeAngle(current - baseline);
}

/**
 * SVG vectorSource가 있는 image를 출력 크기 기준 PNG로 raster한 뒤 fabric canvas의
 * 임시 image로 swap해 region export를 수행한다. 회전/flip은 SVG load 시점 baseline
 * 이후의 사용자 delta만 적용하고, 새 image의 scale은 element 픽셀 크기 차이만큼
 * 보정해 화면상 bounding rect가 동일하게 유지되도록 한다.
 *
 * 호출 후 finally에서 임시 image를 canvas에서 제거하고 원본의 visible/selectable
 * 속성을 복원한다. canvas active object 와 viewportTransform 같은 그 외 상태는
 * 호출자(useFabricEditorHandle, useFabricCropMode)가 자기 finally에서 복원한다.
 */
export async function exportFabricCanvasRegionWithSvgRaster(
  input: FabricSvgExportInput,
  deps?: FabricSvgExportDeps,
): Promise<FabricExportResult> {
  const rasterize = deps?.rasterizeSvgForOutput ?? rasterizeSvgForOutput;
  const createImage = deps?.createFabricImage ?? createFabricImage;

  const region = normalizeExportRegion(input.region);
  // SVG는 region이 작아도 출력 long-edge가 maxLength에 도달해야 하므로 upscale을 허용한다.
  // 그렇지 않으면 16×16 같은 작은 intrinsic size SVG가 큰 imageMaxLength export에서도
  // 16×16 raster에 묶여 vector 디테일을 잃는다.
  const multiplier = getSvgExportMultiplier(region, input.maxLength);
  const finalWidth = Math.max(1, Math.round(region.width * multiplier));
  const finalHeight = Math.max(1, Math.round(region.height * multiplier));

  // raster 픽셀 grid는 원본 SVG의 unrotated display 비율을 따라 만든다.
  // 회전/flip은 fabric의 surrogate transform에서 적용하므로 raster 단계에서 stretching
  // 하지 않는다. raster 크기 = displayed unrotated × multiplier 이므로 fabric multiplier
  // 적용 후 surrogate raster의 1픽셀이 결과 PNG의 1픽셀과 일치한다.
  const original = input.imageObject;
  const meta = getFabricImageMeta(original);
  const originalScaleX = original.scaleX ?? 1;
  const originalScaleY = original.scaleY ?? 1;
  const naturalWidth = original.width || 1;
  const naturalHeight = original.height || 1;
  const displayedUnrotatedWidth = naturalWidth * originalScaleX;
  const displayedUnrotatedHeight = naturalHeight * originalScaleY;
  const rasterWidth = Math.max(
    1,
    Math.round(displayedUnrotatedWidth * multiplier),
  );
  const rasterHeight = Math.max(
    1,
    Math.round(displayedUnrotatedHeight * multiplier),
  );

  const rasterized = await rasterize({
    src: input.vectorSrc,
    width: rasterWidth,
    height: rasterHeight,
  });

  const originalVisible = original.visible ?? true;
  const originalSelectable = original.selectable;

  const surrogate = await createImage(rasterized.src);
  // 원본 image의 transform과 위치 정보를 그대로 복사해 동일한 bounding rect를 만든다.
  // surrogate의 element 크기(rasterWidth × rasterHeight)는 원본 element 크기와 다르므로
  // scale은 element 픽셀 차이만큼 보정해 unrotated display 크기를 원본과 같게 유지한다.
  // 이 보정은 회전/flip을 모두 surrogate에 그대로 복사한 뒤에도 axis-aligned bounding
  // rect가 원본과 일치하게 만든다.
  const surrogateScaleX = displayedUnrotatedWidth / rasterWidth;
  const surrogateScaleY = displayedUnrotatedHeight / rasterHeight;
  const surrogateAngle = getSvgSurrogateAngle({
    current: original.angle,
    baseline: meta?.svgInitialAngle,
  });
  const surrogateFlipX = getSvgSurrogateFlip({
    current: original.flipX,
    baseline: meta?.svgInitialFlipX,
  });
  const surrogateFlipY = getSvgSurrogateFlip({
    current: original.flipY,
    baseline: meta?.svgInitialFlipY,
  });
  surrogate.set({
    originX: original.originX,
    originY: original.originY,
    left: original.left,
    top: original.top,
    // SVG 원본 자체를 먼저 rasterize하므로 Fabric parser가 만든 초기 transform은
    // 다시 적용하지 않는다. baseline 이후 사용자가 만든 delta만 surrogate에 남긴다.
    angle: surrogateAngle,
    flipX: surrogateFlipX,
    flipY: surrogateFlipY,
    scaleX: surrogateScaleX,
    scaleY: surrogateScaleY,
    selectable: false,
    evented: false,
  });
  surrogate.setCoords();

  let shouldRemoveSurrogate = false;
  let primaryError: unknown;
  let cleanupError: unknown;
  let exportResult: FabricExportResult | undefined;
  try {
    // 원본은 잠시 숨겨 export 결과에서 두 번 그려지지 않게 한다.
    // add/render/export 중 어디에서 실패하더라도 finally에서 원본 상태를 복원한다.
    original.set({ visible: false });
    shouldRemoveSurrogate = true;
    input.canvas.add(surrogate);
    input.canvas.requestRenderAll();

    // fabric.toDataURL을 같은 multiplier로 직접 호출해 출력 픽셀이 finalWidth × finalHeight
    // 가 되게 한다. exportFabricCanvasRegion은 getExportMultiplier 정책상 upscale을
    // 허용하지 않아 그대로 재사용할 수 없다.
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
    exportResult = {
      value: assertExportDataUrl(value),
      width: finalWidth,
      height: finalHeight,
      mimeType: "image/png",
    };
  } catch (error) {
    primaryError = error;
  }

  try {
    if (shouldRemoveSurrogate) input.canvas.remove(surrogate);
  } catch (error) {
    cleanupError = error;
  }

  original.set({
    visible: originalVisible,
    selectable: originalSelectable,
  });
  original.setCoords();
  input.canvas.requestRenderAll();

  if (primaryError) throw primaryError;
  if (cleanupError) throw cleanupError;
  if (!exportResult)
    throw new Error("Fabric SVG export did not produce result.");
  return exportResult;
}
