import type * as fabric from "fabric";
import type { ExportRegion } from "./fabricExport";

/**
 * SVG zoom crop 회귀 진단을 위한 test-only debug 표면 타입.
 *
 * `useFabricCropMode.applyCrop` 가 `createCroppedSvgImageRequest` 를 호출하기 직전에
 * 입력값을 plain object 스냅샷으로 기록한다. e2e 측정 spec 이 hidden DOM 노드를 통해
 * 같은 객체를 읽어 수치 단위로 root cause 를 분리한다.
 *
 * 이 타입과 표면은 회귀 진단용으로 의도적으로 보존한다. 일반 production 흐름에서는
 * snapshot 을 read 하는 코드가 없으며 hidden span 만 추가되므로 layout, accessibility
 * tree, host integration, public protocol 에 영향이 없다.
 */
export type LastCropApplySnapshot = {
  imageObject: {
    left: number;
    top: number;
    angle: number;
    scaleX: number;
    scaleY: number;
    originX: string;
    originY: string;
    flipX: boolean;
    flipY: boolean;
    width: number;
    height: number;
  };
  svgInitialAngle?: number;
  svgInitialFlipX?: boolean;
  svgInitialFlipY?: boolean;
  imageBoundingRect: {
    left: number;
    top: number;
    width: number;
    height: number;
  };
  cropInnerBounds: {
    left: number;
    top: number;
    width: number;
    height: number;
  };
  cropRegion: {
    left: number;
    top: number;
    width: number;
    height: number;
  };
  canvasZoom: number;
  viewportTransform: [number, number, number, number, number, number];
  outputScale: number;
  recordedAt: string;
};

/**
 * SVG crop helper에 전달되는 입력값을 e2e 진단용 plain snapshot으로 고정한다.
 * Fabric 객체와 viewport 배열을 그대로 노출하지 않고, 회귀 분석에 필요한 수치만 복사한다.
 */
export function createLastCropApplySnapshot(input: {
  canvas: fabric.Canvas;
  cropBounds: ExportRegion;
  cropRegion: ExportRegion;
  imageObject: fabric.FabricImage;
  outputScale: number;
  svgInitialAngle?: number;
  svgInitialFlipX?: boolean;
  svgInitialFlipY?: boolean;
}): LastCropApplySnapshot {
  const imageBoundingRectRaw = input.imageObject.getBoundingRect();
  const viewportTransformRaw = input.canvas.viewportTransform ?? [
    input.canvas.getZoom(),
    0,
    0,
    input.canvas.getZoom(),
    0,
    0,
  ];

  return {
    imageObject: {
      left: input.imageObject.left ?? 0,
      top: input.imageObject.top ?? 0,
      angle: input.imageObject.angle ?? 0,
      scaleX: input.imageObject.scaleX ?? 1,
      scaleY: input.imageObject.scaleY ?? 1,
      originX: String(input.imageObject.originX ?? "left"),
      originY: String(input.imageObject.originY ?? "top"),
      flipX: input.imageObject.flipX ?? false,
      flipY: input.imageObject.flipY ?? false,
      width: input.imageObject.width ?? 0,
      height: input.imageObject.height ?? 0,
    },
    svgInitialAngle: input.svgInitialAngle,
    svgInitialFlipX: input.svgInitialFlipX,
    svgInitialFlipY: input.svgInitialFlipY,
    imageBoundingRect: {
      left: imageBoundingRectRaw.left,
      top: imageBoundingRectRaw.top,
      width: imageBoundingRectRaw.width,
      height: imageBoundingRectRaw.height,
    },
    cropInnerBounds: {
      left: input.cropBounds.left,
      top: input.cropBounds.top,
      width: input.cropBounds.width,
      height: input.cropBounds.height,
    },
    cropRegion: {
      left: input.cropRegion.left,
      top: input.cropRegion.top,
      width: input.cropRegion.width,
      height: input.cropRegion.height,
    },
    canvasZoom: input.canvas.getZoom(),
    viewportTransform: [
      viewportTransformRaw[0],
      viewportTransformRaw[1],
      viewportTransformRaw[2],
      viewportTransformRaw[3],
      viewportTransformRaw[4],
      viewportTransformRaw[5],
    ],
    outputScale: input.outputScale,
    recordedAt: new Date().toISOString(),
  };
}
