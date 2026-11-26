import type * as fabric from "fabric";
import { type RefObject, useEffect } from "react";
import type { ImageRequest } from "../state/editorState";
import {
  centerObjectInCanvas,
  createFabricImage,
  getContainScale,
  setFabricImageMeta,
} from "./fabricImage";
import { configureImageSelectionControls } from "./fabricSelectionControls";
import { applyDisplayViewportFit } from "./fabricViewport";

type UseFabricImageLifecycleInput = {
  canvasReady: boolean;
  image: ImageRequest;
  fabricCanvasRef: RefObject<fabric.Canvas | null>;
  imageObjectRef: RefObject<fabric.FabricImage | null>;
  loadedImageKeyRef: RefObject<string | null>;
  cropRectRef: RefObject<fabric.Rect | null>;
  onImageReady(loadKey: string): void;
  onImageLoadFailed(loadKey: string): void;
  syncObjectProbes(): void;
  updateDisplayZoomRange(containScale: number): void;
};

/**
 * 이미지 요청이 바뀔 때 Fabric image 객체를 생성하고 canvas 표시 상태를 초기화한다.
 * 이전 요청의 늦은 완료는 성공/실패 callback을 호출하지 않도록 effect 취소 플래그를 유지한다.
 */
export function useFabricImageLifecycle({
  canvasReady,
  image,
  fabricCanvasRef,
  imageObjectRef,
  loadedImageKeyRef,
  cropRectRef,
  onImageReady,
  onImageLoadFailed,
  syncObjectProbes,
  updateDisplayZoomRange,
}: UseFabricImageLifecycleInput) {
  // image.vectorSource는 preprocess가 image.src와 같은 정제 SVG data URL로 만든다.
  // .svg URL 입력에는 set되지 않으므로 같은 src/loadKey를 가진 protocol 재dispatch에서
  // 객체 reference만 새로 생겨도 effect가 헛돌이로 다시 실행되지 않도록 dep에서 제외한다.
  // vectorSource는 src/loadKey에서 결정되는 metadata라 별도 dep이 불필요하다.
  useEffect(() => {
    const canvas = fabricCanvasRef.current;
    if (!canvas || !canvasReady) return;

    let cancelled = false;
    const loadKey = image.loadKey ?? image.src;

    const loadImage = async () => {
      const nextImage = await createFabricImage(image.src);
      if (cancelled) return;

      // 정제된 SVG 입력은 vectorSource를 fabric image의 표준 data 필드에 저장해
      // crop/export 직전에 정제된 SVG 원본을 다시 참조할 수 있게 한다.
      // .svg URL과 non-SVG 입력은 vectorSource가 없으므로 기록되지 않는다.
      if (image.vectorSource) {
        setFabricImageMeta(nextImage, {
          svgInitialAngle: nextImage.angle ?? 0,
          svgInitialFlipX: nextImage.flipX ?? false,
          svgInitialFlipY: nextImage.flipY ?? false,
          svgInitialScaleX: nextImage.scaleX ?? 1,
          svgInitialScaleY: nextImage.scaleY ?? nextImage.scaleX ?? 1,
          vectorSource: image.vectorSource,
        });
      }
      canvas.clear();
      const maxImageDim = Math.max(image.width, image.height);
      const displayScale = getContainScale(
        { width: maxImageDim, height: maxImageDim },
        {
          width: Math.max(1, canvas.getWidth() * 0.78),
          height: Math.max(1, canvas.getHeight() * 0.78),
        },
      );
      nextImage.set({
        scaleX: 1,
        scaleY: 1,
        objectCaching: false,
      });
      configureImageSelectionControls(nextImage);
      centerObjectInCanvas(nextImage, {
        width: canvas.getWidth(),
        height: canvas.getHeight(),
      });
      applyDisplayViewportFit(canvas, nextImage, displayScale);
      updateDisplayZoomRange(displayScale);
      canvas.add(nextImage);
      canvas.setActiveObject(nextImage);
      canvas.requestRenderAll();
      imageObjectRef.current = nextImage;
      loadedImageKeyRef.current = loadKey;
      cropRectRef.current = null;
      syncObjectProbes();
      onImageReady(loadKey);
    };

    void loadImage().catch(() => {
      if (cancelled) return;
      onImageLoadFailed(loadKey);
    });

    return () => {
      cancelled = true;
    };
    // vectorSource는 src/loadKey와 함께 바뀌므로 객체 참조만 dependency에서 제외한다.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [
    canvasReady,
    cropRectRef,
    fabricCanvasRef,
    image.height,
    image.loadKey,
    image.src,
    image.width,
    imageObjectRef,
    loadedImageKeyRef,
    onImageReady,
    onImageLoadFailed,
    syncObjectProbes,
    updateDisplayZoomRange,
  ]);
}
