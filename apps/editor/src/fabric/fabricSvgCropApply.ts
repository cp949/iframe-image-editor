import type * as fabric from "fabric";
import type { ImageRequest } from "../state/editorState";
import {
  createLastCropApplySnapshot,
  type LastCropApplySnapshot,
} from "./fabricCropDebug";
import type { ExportRegion } from "./fabricExport";
import { exportFabricCanvasRegionWithSvgRaster } from "./fabricExport";
import { getFabricImageMeta } from "./fabricImage";
import {
  createCroppedSvgImageRequest,
  getSvgCropMaxLengthForViewport,
  rasterizeSvgDataUrlToPng,
} from "./fabricSvgCrop";

export type CropExportedImage = {
  value: string;
  width: number;
  height: number;
};

export type SvgCropApplyResult = {
  handled: boolean;
  croppedSvgImage: ImageRequest | null;
  exported: CropExportedImage | null;
};

/**
 * SVG vectorSource가 있는 crop은 가능한 한 SVG 편집 상태를 유지하고,
 * 표현할 수 없는 transform만 PNG raster fallback으로 보낸다.
 */
export async function applySvgCropIfPossible(input: {
  canvas: fabric.Canvas;
  cropBounds: ExportRegion;
  cropRegion: ExportRegion;
  imageObject: fabric.FabricImage;
  onSnapshot(snapshot: LastCropApplySnapshot): void;
}): Promise<SvgCropApplyResult> {
  const meta = getFabricImageMeta(input.imageObject);
  if (!meta?.vectorSource) {
    return { handled: false, croppedSvgImage: null, exported: null };
  }

  const svgCropRegion = {
    left: input.cropBounds.left,
    top: input.cropBounds.top,
    width: input.cropBounds.width,
    height: input.cropBounds.height,
  };
  const svgCropMaxLength = getSvgCropMaxLengthForViewport({
    canvasSize: {
      height: input.canvas.getHeight(),
      width: input.canvas.getWidth(),
    },
    region: svgCropRegion,
    zoom: input.canvas.getZoom(),
  });
  const outputScale =
    svgCropMaxLength / Math.max(svgCropRegion.width, svgCropRegion.height);
  input.onSnapshot(
    createLastCropApplySnapshot({
      canvas: input.canvas,
      cropBounds: input.cropBounds,
      cropRegion: svgCropRegion,
      imageObject: input.imageObject,
      outputScale,
      svgInitialAngle: meta.svgInitialAngle,
      svgInitialFlipX: meta.svgInitialFlipX,
      svgInitialFlipY: meta.svgInitialFlipY,
    }),
  );

  const svgRequest = createCroppedSvgImageRequest({
    baselineAngle: meta.svgInitialAngle,
    baselineFlipX: meta.svgInitialFlipX,
    baselineFlipY: meta.svgInitialFlipY,
    cropRegion: svgCropRegion,
    imageObject: input.imageObject,
    outputScale,
    vectorSrc: meta.vectorSource.src,
  });

  if (svgRequest?.vectorSource) {
    const rasterPng = await rasterizeSvgDataUrlToPng({
      height: svgRequest.height,
      src: svgRequest.src,
      width: svgRequest.width,
    });
    // jsdom 등 SVG raster가 안 되는 환경에서는 src가 그대로 돌아온다.
    // 그 경우 format도 svg로 유지해 src와 metadata가 일관되게 한다.
    const wasRastered = rasterPng !== svgRequest.src;
    return {
      handled: true,
      croppedSvgImage: {
        format: wasRastered ? "png" : svgRequest.format,
        height: svgRequest.height,
        src: rasterPng,
        vectorSource: svgRequest.vectorSource,
        width: svgRequest.width,
      },
      exported: null,
    };
  }

  const exported = await exportFabricCanvasRegionWithSvgRaster({
    canvas: input.canvas,
    imageObject: input.imageObject,
    vectorSrc: meta.vectorSource.src,
    region: input.cropRegion,
    maxLength: svgCropMaxLength,
  });
  return { handled: true, croppedSvgImage: null, exported };
}
