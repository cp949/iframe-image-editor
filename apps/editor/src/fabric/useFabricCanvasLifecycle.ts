import * as fabric from "fabric";
import {
  type RefObject,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  applyDisplayZoom,
  fitObjectToDisplayViewport,
  getStepDisplayZoom,
} from "./fabricDisplayZoom";
import { useCanvasResizeWatcher } from "./useCanvasResizeWatcher";
import { useFabricDisplayZoomInteractions } from "./useFabricDisplayZoomInteractions";

type UseFabricCanvasLifecycleInput = {
  viewportRef: RefObject<HTMLDivElement | null>;
  canvasElementRef: RefObject<HTMLCanvasElement | null>;
  fabricCanvasRef: RefObject<fabric.Canvas | null>;
  imageObjectRef: RefObject<fabric.FabricImage | null>;
  loadedImageKeyRef: RefObject<string | null>;
  cropRectRef: RefObject<fabric.Rect | null>;
  onImageEditedRef: RefObject<() => void>;
  syncObjectProbes(): void;
};

/**
 * Fabric canvas 생성부터 viewport resize, wheel zoom, 정리 순서까지 관리한다.
 * 호출자는 이미지 로드와 imperative 동작에서 같은 resize/zoom range 콜백을 재사용한다.
 */
export function useFabricCanvasLifecycle({
  viewportRef,
  canvasElementRef,
  fabricCanvasRef,
  imageObjectRef,
  loadedImageKeyRef,
  cropRectRef,
  onImageEditedRef,
  syncObjectProbes,
}: UseFabricCanvasLifecycleInput) {
  const minDisplayZoomRef = useRef(1);
  const maxDisplayZoomRef = useRef(8);
  const [canvasReady, setCanvasReady] = useState(false);

  // contain fit 변경 시 wheel zoom 상한을 같이 갱신한다.
  // min은 사용자가 이미지 전체 맥락을 더 넓게 볼 수 있도록 낮은 고정값을 사용하고,
  // max는 너무 큰 배율로 들어가 픽셀 격자 깨짐과 panning loss를 방지한다.
  const updateDisplayZoomRange = useCallback((containScale: number) => {
    minDisplayZoomRef.current = 0.1;
    maxDisplayZoomRef.current = Math.max(containScale * 8, 8);
  }, []);

  const resetDisplayView = useCallback(() => {
    const canvas = fabricCanvasRef.current;
    const imageObject = imageObjectRef.current;
    if (!canvas || !imageObject) return false;
    const displayScale = fitObjectToDisplayViewport({
      canvas,
      cropRect: cropRectRef.current,
      imageObject,
    });
    updateDisplayZoomRange(displayScale);
    canvas.requestRenderAll();
    syncObjectProbes();
    return true;
  }, [
    cropRectRef,
    fabricCanvasRef,
    imageObjectRef,
    syncObjectProbes,
    updateDisplayZoomRange,
  ]);

  const zoomDisplayByStep = useCallback(
    (direction: "in" | "out") => {
      const canvas = fabricCanvasRef.current;
      const imageObject = imageObjectRef.current;
      if (!canvas || !imageObject) return false;
      const previousZoom = canvas.getZoom();
      const nextZoom = getStepDisplayZoom({
        currentZoom: previousZoom,
        direction,
        maxZoom: maxDisplayZoomRef.current,
        minZoom: minDisplayZoomRef.current,
      });
      applyDisplayZoom({
        canvas,
        cropRect: cropRectRef.current,
        nextZoom,
        point: new fabric.Point(canvas.getWidth() / 2, canvas.getHeight() / 2),
      });
      canvas.requestRenderAll();
      syncObjectProbes();
      return true;
    },
    [cropRectRef, fabricCanvasRef, imageObjectRef, syncObjectProbes],
  );

  const resizeCanvas = useCallback(() => {
    const viewport = viewportRef.current;
    const canvas = fabricCanvasRef.current;
    if (!viewport || !canvas) return;

    canvas.setDimensions({
      width: viewport.clientWidth,
      height: viewport.clientHeight,
    });
    const imageObject = imageObjectRef.current;
    if (imageObject) {
      const displayScale = fitObjectToDisplayViewport({
        canvas,
        cropRect: cropRectRef.current,
        imageObject,
      });
      updateDisplayZoomRange(displayScale);
    }
    canvas.requestRenderAll();
  }, [
    cropRectRef,
    fabricCanvasRef,
    imageObjectRef,
    updateDisplayZoomRange,
    viewportRef,
  ]);

  useFabricDisplayZoomInteractions({
    cropRectRef,
    fabricCanvasRef,
    imageObjectRef,
    maxDisplayZoomRef,
    minDisplayZoomRef,
    syncObjectProbes,
    viewportRef,
  });

  useEffect(() => {
    const element = canvasElementRef.current;
    if (!element) return;

    const canvas = new fabric.Canvas(element, {
      preserveObjectStacking: true,
      selection: false,
      uniformScaling: true,
    });
    // moving/scaling/rotating 은 probe 동기화만 하고, 사용자가 핸들에서
    // 손을 뗀 object:modified 시점에만 dirty 를 확정한다.
    const handleObjectModified = (event: fabric.ModifiedEvent) => {
      if (event.target === imageObjectRef.current) {
        onImageEditedRef.current();
      }
    };
    canvas.on("after:render", syncObjectProbes);
    canvas.on("object:moving", syncObjectProbes);
    canvas.on("object:scaling", syncObjectProbes);
    canvas.on("object:rotating", syncObjectProbes);
    canvas.on("object:modified", handleObjectModified);
    fabricCanvasRef.current = canvas;
    setCanvasReady(true);
    resizeCanvas();

    return () => {
      canvas.off("after:render", syncObjectProbes);
      canvas.off("object:moving", syncObjectProbes);
      canvas.off("object:scaling", syncObjectProbes);
      canvas.off("object:rotating", syncObjectProbes);
      canvas.off("object:modified", handleObjectModified);
      void canvas.dispose().catch(() => undefined);
      fabricCanvasRef.current = null;
      imageObjectRef.current = null;
      loadedImageKeyRef.current = null;
      cropRectRef.current = null;
    };
  }, [
    canvasElementRef,
    cropRectRef,
    fabricCanvasRef,
    imageObjectRef,
    loadedImageKeyRef,
    onImageEditedRef,
    resizeCanvas,
    syncObjectProbes,
  ]);

  // 뒤에 둬서 unmount 시 이 watcher의 cleanup이 위 canvas dispose보다 먼저 실행되게 한다.
  useCanvasResizeWatcher({ onResize: resizeCanvas, viewportRef });

  return {
    canvasReady,
    resetDisplayView,
    resizeCanvas,
    updateDisplayZoomRange,
    zoomDisplayByStep,
  };
}
