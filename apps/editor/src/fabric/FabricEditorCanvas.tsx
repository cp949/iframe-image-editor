import type * as fabric from "fabric";
import { forwardRef, useEffect, useRef } from "react";
import type {
  CropAspectRatio,
  EditorMode,
  ImageRequest,
} from "../state/editorState";
import { normalizeAngle } from "../editor/toolbarTransformMath";
import { CropKeyboardArea } from "./CropKeyboardArea";
import styles from "./FabricEditorCanvas.module.css";
import { FabricEditorOverlays } from "./FabricEditorOverlays";
import { getCropSizeOverlayPosition } from "./fabricOverlay";
import type { FabricEditorHandle } from "./fabricTypes";
import { useFabricCanvasLifecycle } from "./useFabricCanvasLifecycle";
import { useFabricCropMode } from "./useFabricCropMode";
import { useFabricEditorHandle } from "./useFabricEditorHandle";
import { useFabricImageLifecycle } from "./useFabricImageLifecycle";
import { useFabricObjectProbes } from "./useFabricObjectProbes";

type FabricEditorCanvasProps = {
  image: ImageRequest;
  cropAspectRatios: readonly CropAspectRatio[];
  selectedCropAspectRatioKey: string | null;
  mode: EditorMode;
  displayZoomSlot: HTMLElement | null;
  /** 이미지 회전각(각도 입력칸과 같은 정규화 값의 정수)이 바뀔 때의 알림 */
  onImageAngleChange(angle: number): void;
  onImageScaleChange(percent: number): void;
  onImageEdited(): void;
  onImageReady(loadKey: string): void;
  onImageLoadFailed(loadKey: string): void;
};

export const FabricEditorCanvas = forwardRef<
  FabricEditorHandle,
  FabricEditorCanvasProps
>(function FabricEditorCanvas(
  {
    image,
    cropAspectRatios,
    selectedCropAspectRatioKey,
    mode,
    displayZoomSlot,
    onImageAngleChange,
    onImageScaleChange,
    onImageEdited,
    onImageReady,
    onImageLoadFailed,
  },
  ref,
) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const canvasElementRef = useRef<HTMLCanvasElement>(null);
  const fabricCanvasRef = useRef<fabric.Canvas | null>(null);
  const imageObjectRef = useRef<fabric.FabricImage | null>(null);
  const loadedImageKeyRef = useRef<string | null>(null);
  const cropRectRef = useRef<fabric.Rect | null>(null);
  // canvas setup effect 가 매 onImageEdited 변경마다 재실행되지 않도록
  // ref 로 최신 callback 만 추적한다. dirty 신호는 항상 최신 호출자에게 간다.
  const onImageEditedRef = useRef(onImageEdited);
  const {
    activeImageOverlaySize,
    activeImageDebugProbe,
    activeImageRawProbe,
    activeImageProbe,
    cropOverlaySize,
    cropRectProbe,
    displayZoom,
    syncObjectProbes,
  } = useFabricObjectProbes({
    cropRectRef,
    fabricCanvasRef,
    imageObjectRef,
  });
  const {
    canvasReady,
    resetDisplayView,
    updateDisplayZoomRange,
    zoomDisplayByStep,
  } = useFabricCanvasLifecycle({
    canvasElementRef,
    cropRectRef,
    fabricCanvasRef,
    imageObjectRef,
    loadedImageKeyRef,
    onImageEditedRef,
    syncObjectProbes,
    viewportRef,
  });
  const {
    enterCropMode,
    cancelCropMode,
    applyCrop,
    lastCropApplySnapshot,
    nudgeCrop,
  } = useFabricCropMode({
    cropAspectRatios,
    cropRectRef,
    fabricCanvasRef,
    imageObjectRef,
    mode,
    selectedCropAspectRatioKey,
    syncObjectProbes,
  });

  useEffect(() => {
    onImageEditedRef.current = onImageEdited;
  }, [onImageEdited]);

  useFabricImageLifecycle({
    canvasReady,
    cropRectRef,
    fabricCanvasRef,
    image,
    imageObjectRef,
    loadedImageKeyRef,
    onImageLoadFailed,
    onImageReady,
    syncObjectProbes,
    updateDisplayZoomRange,
  });

  useFabricEditorHandle({
    applyCrop,
    cancelCropMode,
    cropRectRef,
    enterCropMode,
    fabricCanvasRef,
    imageObjectRef,
    loadedImageKeyRef,
    ref,
    syncObjectProbes,
    updateDisplayZoomRange,
  });

  const cropSizeOverlayPosition =
    cropRectProbe && fabricCanvasRef.current
      ? getCropSizeOverlayPosition({
          cropRect: cropRectProbe,
          viewport: {
            width: fabricCanvasRef.current.getWidth(),
            height: fabricCanvasRef.current.getHeight(),
          },
        })
      : null;
  const activeImageObject = imageObjectRef.current;
  const activeImageTransform = activeImageObject
    ? {
        angle: activeImageObject.angle ?? 0,
        flipX: activeImageObject.flipX ?? false,
        flipY: activeImageObject.flipY ?? false,
        scaleX: activeImageObject.scaleX ?? 1,
        scaleY: activeImageObject.scaleY ?? 1,
      }
    : null;

  // toolbar 회전, 슬라이더, 원래대로 중 어느 경로로 바뀌어도 하단 바 각도를 맞춘다.
  const imageAngle = Math.round(
    normalizeAngle(activeImageTransform?.angle ?? 0),
  );
  useEffect(() => {
    onImageAngleChange(imageAngle);
  }, [imageAngle, onImageAngleChange]);

  // 크기 패널, canvas 핸들 어느 쪽으로 바꿔도 하단 바 배율을 맞춘다.
  const imageScalePercent = Math.round(
    (activeImageTransform?.scaleX ?? 1) * 100,
  );
  useEffect(() => {
    onImageScaleChange(imageScalePercent);
  }, [imageScalePercent, onImageScaleChange]);

  return (
    <div className={styles.viewport} ref={viewportRef}>
      <canvas
        className={styles.canvas}
        data-testid="fabric-editor-canvas"
        ref={canvasElementRef}
      />
      {mode === "crop" && cropRectProbe ? (
        <CropKeyboardArea onNudge={nudgeCrop} rect={cropRectProbe} />
      ) : null}
      <FabricEditorOverlays
        activeImageOverlaySize={activeImageOverlaySize}
        activeImageDebugProbe={activeImageDebugProbe}
        activeImageRawProbe={activeImageRawProbe}
        activeImageProbe={activeImageProbe}
        activeImageTransform={activeImageTransform}
        cropOverlaySize={cropOverlaySize}
        cropRectProbe={cropRectProbe}
        cropSizeOverlayPosition={cropSizeOverlayPosition}
        displayZoom={displayZoom}
        displayZoomSlot={displayZoomSlot}
        lastCropApplySnapshot={lastCropApplySnapshot}
        mode={mode}
        onDisplayZoomFit={resetDisplayView}
        onDisplayZoomIn={() => zoomDisplayByStep("in")}
        onDisplayZoomOut={() => zoomDisplayByStep("out")}
      />
    </div>
  );
});
