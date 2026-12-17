import type * as fabric from "fabric";
import {
  type RefObject,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import type { CropAspectRatio, EditorMode } from "../state/editorState";
import {
  type CropNudge,
  getCropInnerBounds,
  getInitialCropBounds,
  lockCropRectAspectRatio,
  nudgeCropRect,
  recenterCropForRatio,
} from "./fabricCrop";
import {
  CROP_HANDLE_VISUAL_SIZE_PX,
  CROP_RECT_STROKE_WIDTH_PX,
  configureCropRectControls,
  createCropRect,
  syncCropRectViewportStroke,
} from "./fabricCropControls";
import type { LastCropApplySnapshot } from "./fabricCropDebug";
import {
  exportFabricCanvasRegion,
  normalizeExportRegion,
} from "./fabricExport";
import { getCropResultOverlaySize, getInitialCropRect } from "./fabricGeometry";
import { getContainScale } from "./fabricImage";
import {
  applySvgCropIfPossible,
  type CropExportedImage,
} from "./fabricSvgCropApply";
import type { CropApplyResult } from "./fabricTypes";
import { applyDisplayViewportFit, rectFromBounds } from "./fabricViewport";

type UseFabricCropModeInput = {
  fabricCanvasRef: RefObject<fabric.Canvas | null>;
  imageObjectRef: RefObject<fabric.FabricImage | null>;
  cropRectRef: RefObject<fabric.Rect | null>;
  cropAspectRatios: readonly CropAspectRatio[];
  selectedCropAspectRatioKey: string | null;
  mode: EditorMode;
  syncObjectProbes(): void;
};

// 보이는 ring 이 viewport 밖에서 잘리지 않도록 inset 한다.
// hit area(cornerSize/touchCornerSize)가 viewport 밖으로 약간 나가는 것은
// 손가락이 viewport 밖에서 잡을 수 없으므로 무관하다. 따라서 margin 은
// hit size 가 아닌 visual ring 크기 + stroke 기준으로 잡는다.
const INITIAL_CROP_VIEWPORT_MARGIN_PX =
  CROP_HANDLE_VISUAL_SIZE_PX + CROP_RECT_STROKE_WIDTH_PX;

/**
 * crop rect 생성, 비율 변경 동기화, 취소와 적용 흐름을 Fabric 객체 기준으로 관리한다.
 */
export function useFabricCropMode({
  fabricCanvasRef,
  imageObjectRef,
  cropRectRef,
  cropAspectRatios,
  selectedCropAspectRatioKey,
  mode,
  syncObjectProbes,
}: UseFabricCropModeInput) {
  const selectedCropRatioRef = useRef<number | null>(null);
  const cropRatioSignatureRef = useRef<string | null>(null);
  // SVG zoom crop 회귀 진단용 test-only 스냅샷.
  // applyCrop 안에서 createCroppedSvgImageRequest 를 호출하기 직전에만 갱신되며,
  // FabricEditorOverlays 의 hidden span 으로 직렬화돼 e2e 측정 spec 이 읽는다.
  // 일반 production 흐름은 이 값을 read 하지 않는다. React state 로 두어 갱신 시
  // hidden span 이 새 값으로 다시 그려지게 한다.
  const [lastCropApplySnapshot, setLastCropApplySnapshot] =
    useState<LastCropApplySnapshot | null>(null);

  useEffect(() => {
    const selectedRatio =
      cropAspectRatios.find((ratio) => ratio.key === selectedCropAspectRatioKey)
        ?.ratio ?? null;
    selectedCropRatioRef.current = selectedRatio;
    const cropRatioSignature = `${selectedCropAspectRatioKey ?? "free"}:${
      selectedRatio ?? "free"
    }`;
    const previousCropRatioSignature = cropRatioSignatureRef.current;
    cropRatioSignatureRef.current = cropRatioSignature;

    const canvas = fabricCanvasRef.current;
    const imageObject = imageObjectRef.current;
    const cropRect = cropRectRef.current;
    if (!canvas || !imageObject || !cropRect) return;
    if (previousCropRatioSignature === cropRatioSignature) return;

    recenterCropForRatio({
      cropRect,
      imageRect: rectFromBounds(imageObject.getBoundingRect()),
      ratio: selectedRatio,
    });
    cropRect.setCoords();
    canvas.requestRenderAll();
    syncObjectProbes();
  }, [
    cropAspectRatios,
    cropRectRef,
    fabricCanvasRef,
    imageObjectRef,
    selectedCropAspectRatioKey,
    syncObjectProbes,
  ]);

  const removeCropRect = useCallback(() => {
    const canvas = fabricCanvasRef.current;
    const cropRect = cropRectRef.current;
    if (!canvas || !cropRect) return;
    canvas.remove(cropRect);
    cropRectRef.current = null;
    if (imageObjectRef.current) canvas.setActiveObject(imageObjectRef.current);
    canvas.requestRenderAll();
  }, [cropRectRef, fabricCanvasRef, imageObjectRef]);

  const enterCropMode = useCallback(() => {
    const canvas = fabricCanvasRef.current;
    const imageObject = imageObjectRef.current;
    if (!canvas || !imageObject) return false;

    removeCropRect();
    // wheel zoom 으로 saturate 된 viewport 상태에서 enterCropMode 가 호출되면
    // visible canvas 가 image 보다 좁아 cropRect 가 image 본체 안쪽 일부만 잡는다.
    // 그 직후 crop UI 부착으로 ResizeObserver 가 fire 해 resizeCanvas 가
    // viewportTransform 을 contain fit 으로 reset 하지만, cropRect 는 좁아진
    // 좌표 그대로 남아 결과 SVG 가 image detail 을 놓친다 (codiny zoom 24/32 회귀).
    // 따라서 initial cropRect 를 만들기 직전에 같은 contain fit 을 먼저 적용해
    // 두 시점의 viewport 좌표계를 일치시킨다.
    const preCropImageBounds = imageObject.getBoundingRect();
    const displayScale = getContainScale(
      { width: preCropImageBounds.width, height: preCropImageBounds.height },
      {
        width: Math.max(1, canvas.getWidth() * 0.78),
        height: Math.max(1, canvas.getHeight() * 0.78),
      },
    );
    applyDisplayViewportFit(canvas, imageObject, displayScale);
    const imageBounds = imageObject.getBoundingRect();
    const imageRect = rectFromBounds(imageBounds);
    const selectedRatio = selectedCropRatioRef.current;
    // "Free" 기본 비율은 전체 이미지 비율을 유지하고,
    // 초기 crop rect 위치/크기 기준만 visible 교집합으로 좁힌다.
    // moving/scaling clamp는 그대로 전체 imageRect를 사용해 사용자가
    // 시작점 이후 이미지의 다른 영역까지 crop을 옮길 수 있게 한다.
    const initialRatio = selectedRatio ?? imageRect.width / imageRect.height;
    const initialCropBounds = getInitialCropBounds({
      canvas,
      imageRect,
      viewportMarginPx: INITIAL_CROP_VIEWPORT_MARGIN_PX,
    });
    const crop = getInitialCropRect({
      imageLeft: initialCropBounds.left,
      imageTop: initialCropBounds.top,
      imageWidth: initialCropBounds.width,
      imageHeight: initialCropBounds.height,
      ratio: initialRatio,
    });
    const cropRect = createCropRect(crop);
    syncCropRectViewportStroke(canvas, cropRect);
    configureCropRectControls(cropRect);
    cropRect.on("scaling", () => {
      const currentRatio = selectedCropRatioRef.current;
      const activeImageRect = rectFromBounds(imageObject.getBoundingRect());
      lockCropRectAspectRatio({
        cropRect,
        imageRect: activeImageRect,
        ratio: currentRatio,
      });
      cropRect.setCoords();
      canvas.requestRenderAll();
    });
    cropRectRef.current = cropRect;
    imageObject.selectable = false;
    canvas.add(cropRect);
    canvas.setActiveObject(cropRect);
    canvas.requestRenderAll();
    syncObjectProbes();
    return true;
  }, [
    cropRectRef,
    fabricCanvasRef,
    imageObjectRef,
    removeCropRect,
    syncObjectProbes,
  ]);

  const cancelCropMode = useCallback(() => {
    if (imageObjectRef.current) imageObjectRef.current.selectable = true;
    removeCropRect();
  }, [imageObjectRef, removeCropRect]);

  useEffect(() => {
    if (mode !== "edit" || !cropRectRef.current) return;

    // reducer 가 crop 실패나 이미지 교체 시작으로 edit 모드를 확정하면
    // Fabric 내부 crop overlay 도 같은 상태로 맞춘다.
    if (imageObjectRef.current) imageObjectRef.current.selectable = true;
    removeCropRect();
  }, [cropRectRef, imageObjectRef, mode, removeCropRect]);

  // 키보드 조작을 반영하고, 안내에 쓸 이미지 기준 위치와 크기를 돌려준다.
  const nudgeCrop = useCallback(
    (nudge: CropNudge) => {
      const canvas = fabricCanvasRef.current;
      const imageObject = imageObjectRef.current;
      const cropRect = cropRectRef.current;
      if (!canvas || !imageObject || !cropRect) return null;

      const imageRect = rectFromBounds(imageObject.getBoundingRect());
      nudgeCropRect({
        cropRect,
        imageRect,
        nudge,
        ratio: selectedCropRatioRef.current,
      });
      cropRect.setCoords();
      canvas.requestRenderAll();
      syncObjectProbes();

      const bounds = getCropInnerBounds(cropRect);
      return {
        x: Math.round(bounds.left - imageRect.left),
        y: Math.round(bounds.top - imageRect.top),
        ...getCropResultOverlaySize({
          cropInnerBounds: bounds,
          imageBounds: imageRect,
        }),
      };
    },
    [cropRectRef, fabricCanvasRef, imageObjectRef, syncObjectProbes],
  );

  const applyCrop = useCallback(async (): Promise<CropApplyResult> => {
    const canvas = fabricCanvasRef.current;
    const imageObject = imageObjectRef.current;
    const cropRect = cropRectRef.current;
    if (!canvas || !imageObject || !cropRect) {
      throw new Error("Crop cannot be applied before a crop area exists.");
    }

    const cropBounds = getCropInnerBounds(cropRect);
    const cropRegion = normalizeExportRegion(cropBounds);

    const previousActiveObject = canvas.getActiveObject();
    cropRect.set({ visible: false });
    canvas.discardActiveObject();
    canvas.requestRenderAll();
    let exported: CropExportedImage | null;
    let croppedSvgImage: CropApplyResult["image"] | null = null;
    try {
      const svgCropResult = await applySvgCropIfPossible({
        canvas,
        cropBounds,
        cropRegion,
        imageObject,
        onSnapshot: setLastCropApplySnapshot,
      });
      if (svgCropResult.handled) {
        croppedSvgImage = svgCropResult.croppedSvgImage;
        exported = svgCropResult.exported;
      } else {
        exported = exportFabricCanvasRegion({
          canvas,
          region: cropRegion,
          maxLength: 0,
          mimeType: "image/png",
        });
      }
    } catch (error) {
      cropRect.set({ visible: true });
      if (previousActiveObject) canvas.setActiveObject(previousActiveObject);
      canvas.requestRenderAll();
      syncObjectProbes();
      throw error;
    }

    imageObject.selectable = true;
    removeCropRect();

    let croppedImage: CropApplyResult["image"];
    if (croppedSvgImage) {
      croppedImage = croppedSvgImage;
    } else {
      if (!exported) throw new Error("Crop export did not produce an image.");
      croppedImage = {
        src: exported.value,
        format: "png",
        width: exported.width,
        height: exported.height,
      };
    }

    return {
      image: croppedImage,
    };
  }, [
    cropRectRef,
    fabricCanvasRef,
    imageObjectRef,
    removeCropRect,
    syncObjectProbes,
  ]);

  return {
    applyCrop,
    cancelCropMode,
    enterCropMode,
    lastCropApplySnapshot,
    nudgeCrop,
  };
}
