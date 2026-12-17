import type * as fabric from "fabric";
import {
  type ForwardedRef,
  type RefObject,
  useCallback,
  useImperativeHandle,
} from "react";
import {
  exportFabricCanvasRegion,
  exportFabricCanvasRegionAsSvg,
  exportFabricCanvasRegionWithSvgRaster,
  getObjectExportRegion,
} from "./fabricExport";
import { getFabricImageMeta } from "./fabricImage";
import {
  applyImageAngle,
  applyImageScale,
  flipActiveObject,
  getImageTransformSnapshot,
  captureImageTransform,
  resetImageView,
  restoreImageTransform,
  rotateActiveObject,
} from "./fabricImageTransformCommands";
import { canExportPreferredSvg } from "./fabricPreferredExport";
import type {
  FabricEditorHandle,
  FabricExportOptions,
  FabricExportResult,
  FabricImageResult,
  FabricImageTransform,
  FabricScaleTransform,
} from "./fabricTypes";

type UseFabricEditorHandleInput = {
  ref: ForwardedRef<FabricEditorHandle>;
  fabricCanvasRef: RefObject<fabric.Canvas | null>;
  imageObjectRef: RefObject<fabric.FabricImage | null>;
  loadedImageKeyRef: RefObject<string | null>;
  cropRectRef: RefObject<fabric.Rect | null>;
  enterCropMode: FabricEditorHandle["enterCropMode"];
  cancelCropMode: FabricEditorHandle["cancelCropMode"];
  applyCrop: FabricEditorHandle["applyCrop"];
  syncObjectProbes(): void;
  updateDisplayZoomRange(containScale: number): void;
};

/**
 * export 중 보조 crop rect와 active selection을 숨기고, 완료 후 기존 canvas 상태를 복원한다.
 */
async function runWithExportCanvasState<T>(input: {
  canvas: fabric.Canvas;
  cropRect: fabric.Rect | null;
  exportAction(): Promise<T> | T;
  syncObjectProbes(): void;
}) {
  const cropRectWasVisible = input.cropRect?.visible ?? false;
  const previousActiveObject = input.canvas.getActiveObject();
  input.cropRect?.set({ visible: false });
  input.canvas.discardActiveObject();
  input.canvas.requestRenderAll();
  try {
    return await input.exportAction();
  } finally {
    input.cropRect?.set({ visible: cropRectWasVisible });
    if (previousActiveObject) {
      input.canvas.setActiveObject(previousActiveObject);
    }
    input.canvas.requestRenderAll();
    input.syncObjectProbes();
  }
}

/**
 * EditorShell 이 호출하는 Fabric 명령형 API를 조립한다.
 * React 렌더 트리와 무관한 export, reset, rotate, flip 동작을 한곳에 모은다.
 */
export function useFabricEditorHandle({
  ref,
  fabricCanvasRef,
  imageObjectRef,
  loadedImageKeyRef,
  cropRectRef,
  enterCropMode,
  cancelCropMode,
  applyCrop,
  syncObjectProbes,
  updateDisplayZoomRange,
}: UseFabricEditorHandleInput) {
  const exportResult = useCallback(
    async ({
      maxLength,
    }: {
      maxLength: number;
      mimeType: "image/png";
    }): Promise<FabricExportResult> => {
      const canvas = fabricCanvasRef.current;
      const imageObject = imageObjectRef.current;
      const cropRect = cropRectRef.current;
      if (!canvas) throw new Error("Canvas is not ready.");
      if (!imageObject) throw new Error("Image object is not ready.");
      return await runWithExportCanvasState({
        canvas,
        cropRect,
        syncObjectProbes,
        exportAction: async () => {
          const region = getObjectExportRegion(imageObject);
          // 정제된 SVG 입력은 출력 직전에 vectorSource를 출력 크기 기준 PNG로 raster한 뒤
          // 임시 fabric image로 swap해 export하면 16×16 같은 작은 raster 격자에
          // 묶이지 않은 결과 PNG를 만들 수 있다. .svg URL과 non-SVG는 기존 region export 그대로다.
          const meta = getFabricImageMeta(imageObject);
          if (meta?.vectorSource) {
            return await exportFabricCanvasRegionWithSvgRaster({
              canvas,
              imageObject,
              vectorSrc: meta.vectorSource.src,
              region,
              maxLength,
            });
          }
          return exportFabricCanvasRegion({
            canvas,
            region,
            maxLength,
            mimeType: "image/png",
          });
        },
      });
    },
    [cropRectRef, fabricCanvasRef, imageObjectRef, syncObjectProbes],
  );

  const exportSvgResult = useCallback(async () => {
    const canvas = fabricCanvasRef.current;
    const imageObject = imageObjectRef.current;
    const cropRect = cropRectRef.current;
    if (!canvas) throw new Error("Canvas is not ready.");
    if (!imageObject) throw new Error("Image object is not ready.");
    return await runWithExportCanvasState({
      canvas,
      cropRect,
      syncObjectProbes,
      exportAction: () =>
        exportFabricCanvasRegionAsSvg({
          canvas,
          region: getObjectExportRegion(imageObject),
        }),
    });
  }, [cropRectRef, fabricCanvasRef, imageObjectRef, syncObjectProbes]);

  const exportPreferredResult = useCallback(
    async (options: FabricExportOptions): Promise<FabricImageResult> => {
      const imageObject = imageObjectRef.current;
      if (imageObject && canExportPreferredSvg(imageObject)) {
        try {
          return await exportSvgResult();
        } catch {
          // SVG export 실패는 호스트로 export_failed를 흘리지 않고 PNG late-rasterize로 닫는다.
          return await exportResult(options);
        }
      }
      return await exportResult(options);
    },
    [exportResult, exportSvgResult, imageObjectRef],
  );

  useImperativeHandle(
    ref,
    () => ({
      enterCropMode,
      cancelCropMode,
      applyCrop,
      exportResult,
      exportSvgResult,
      exportPreferredResult,
      isImageReadyFor(loadKey: string) {
        return (
          imageObjectRef.current !== null &&
          loadedImageKeyRef.current === loadKey
        );
      },
      resetView() {
        const canvas = fabricCanvasRef.current;
        const imageObject = imageObjectRef.current;
        if (!canvas || !imageObject) return false;
        return resetImageView({
          canvas,
          imageObject,
          syncObjectProbes,
          updateDisplayZoomRange,
        });
      },
      captureImageTransform() {
        const imageObject = imageObjectRef.current;
        if (!imageObject) return null;
        return captureImageTransform(imageObject);
      },
      restoreImageTransform(transform: FabricImageTransform) {
        const canvas = fabricCanvasRef.current;
        const imageObject = imageObjectRef.current;
        if (!canvas || !imageObject) return false;
        return restoreImageTransform(canvas, imageObject, transform);
      },
      rotateActiveObject(deltaDeg: number) {
        const canvas = fabricCanvasRef.current;
        if (!canvas) return false;
        return rotateActiveObject(canvas, deltaDeg);
      },
      flipActiveObject(axis: "x" | "y") {
        const canvas = fabricCanvasRef.current;
        if (!canvas) return false;
        return flipActiveObject(canvas, axis);
      },
      getActiveImageTransform() {
        const imageObject = imageObjectRef.current;
        if (!imageObject) return null;
        return getImageTransformSnapshot(imageObject);
      },
      setActiveImageScale(transform: FabricScaleTransform) {
        const canvas = fabricCanvasRef.current;
        const imageObject = imageObjectRef.current;
        if (!canvas || !imageObject) return false;
        return applyImageScale(canvas, imageObject, transform);
      },
      setActiveImageAngle(angle: number) {
        const canvas = fabricCanvasRef.current;
        const imageObject = imageObjectRef.current;
        if (!canvas || !imageObject) return false;
        return applyImageAngle(canvas, imageObject, angle);
      },
    }),
    [
      applyCrop,
      cancelCropMode,
      enterCropMode,
      exportPreferredResult,
      exportResult,
      exportSvgResult,
      fabricCanvasRef,
      imageObjectRef,
      loadedImageKeyRef,
      syncObjectProbes,
      updateDisplayZoomRange,
    ],
  );
}
