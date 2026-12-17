import type * as fabric from "fabric";
import { type RefObject, useCallback, useState } from "react";
import { isDiagnosticsEnabled } from "../config/diagnostics";
import { getCropInnerBounds } from "./fabricCrop";
import {
  getActiveObjectRect,
  getCropResultOverlaySize,
  getImageBoundsOverlaySize,
  type Rect,
  type Size,
} from "./fabricGeometry";
import { projectRectToViewport, rectFromBounds } from "./fabricViewport";

type UseFabricObjectProbesInput = {
  fabricCanvasRef: RefObject<fabric.Canvas | null>;
  imageObjectRef: RefObject<fabric.FabricImage | null>;
  cropRectRef: RefObject<fabric.Rect | null>;
};

export type ActiveImageDebugProbe = {
  objectType: string;
  constructorName: string;
};

// SVG zoom crop 회귀 진단용 fabric raw probe.
// 진단 e2e 가 fabric Group / clipPath / children 위치를 직접 read 해서
// "결과 SVG 는 정상이지만 fabric 으로 다시 로드된 group 의 boundingBox /
// width-height / children 위치가 어긋난다" 는 가설을 수치로 분리하기 위함이다.
// production 표시에는 영향이 없도록 hidden span 으로만 직렬화한다.
export type ActiveImageRawProbe = {
  width: number;
  height: number;
  scaleX: number;
  scaleY: number;
  left: number;
  top: number;
  originX: string;
  originY: string;
  angle: number;
  flipX: boolean;
  flipY: boolean;
  boundingRect: { left: number; top: number; width: number; height: number };
  childCount: number;
  clipPath: {
    width: number;
    height: number;
    left: number;
    top: number;
    originX: string;
    originY: string;
  } | null;
};

/**
 * Fabric 객체의 viewport probe와 size overlay 표시값을 React 상태로 동기화한다.
 */
export function useFabricObjectProbes({
  fabricCanvasRef,
  imageObjectRef,
  cropRectRef,
}: UseFabricObjectProbesInput) {
  const [activeImageProbe, setActiveImageProbe] = useState<Rect | null>(null);
  const [activeImageDebugProbe, setActiveImageDebugProbe] =
    useState<ActiveImageDebugProbe | null>(null);
  const [activeImageRawProbe, setActiveImageRawProbe] =
    useState<ActiveImageRawProbe | null>(null);
  const [cropRectProbe, setCropRectProbe] = useState<Rect | null>(null);
  // image bounds overlay 표시값.
  // viewport zoom/CSS pixel과 무관한 fabric `getBoundingRect()` 결과를
  // `getImageBoundsOverlaySize`로 정수화한 값을 그대로 보관한다. wheel zoom이나
  // viewport resize 같은 display-only 변화로는 갱신되지 않고, rotate/scale/flip
  // 같은 image object transform 변경 시에만 값이 달라진다.
  const [activeImageOverlaySize, setActiveImageOverlaySize] =
    useState<Size | null>(null);
  // crop result overlay 표시값.
  // crop apply 가 사용하는 `getCropInnerBounds → clampRectToBounds → normalizeExportRegion`
  // 체인을 그대로 따라가므로 overlay 가 보여주는 정수 크기와 실제로 잘려 나갈
  // 이미지 크기가 일치한다. cropRect 가 없는 edit 모드에서는 null 로 비워
  // 모드 전환 시 stale 한 표시가 남지 않게 한다.
  const [cropOverlaySize, setCropOverlaySize] = useState<Size | null>(null);
  const [displayZoom, setDisplayZoom] = useState<number | null>(null);

  const syncObjectProbes = useCallback(() => {
    const canvas = fabricCanvasRef.current;
    const imageObject = imageObjectRef.current;
    const cropRect = cropRectRef.current;
    if (!canvas) {
      setActiveImageProbe(null);
      setActiveImageDebugProbe(null);
      setActiveImageRawProbe(null);
      setCropRectProbe(null);
      setActiveImageOverlaySize(null);
      setCropOverlaySize(null);
      setDisplayZoom(null);
      return;
    }
    setDisplayZoom(canvas.getZoom());
    const imageBounds = imageObject ? imageObject.getBoundingRect() : null;
    // debug/raw probe는 호출마다 새 객체라 그대로 두면 after:render마다 리렌더를 만든다.
    if (isDiagnosticsEnabled()) {
      setActiveImageDebugProbe(
        imageObject
          ? {
              constructorName: imageObject.constructor.name,
              objectType: imageObject.type,
            }
          : null,
      );
      setActiveImageRawProbe(
        imageObject && imageBounds
          ? {
              width: imageObject.width ?? 0,
              height: imageObject.height ?? 0,
              scaleX: imageObject.scaleX ?? 1,
              scaleY: imageObject.scaleY ?? 1,
              left: imageObject.left ?? 0,
              top: imageObject.top ?? 0,
              originX: String(imageObject.originX ?? "left"),
              originY: String(imageObject.originY ?? "top"),
              angle: imageObject.angle ?? 0,
              flipX: !!imageObject.flipX,
              flipY: !!imageObject.flipY,
              boundingRect: {
                left: imageBounds.left,
                top: imageBounds.top,
                width: imageBounds.width,
                height: imageBounds.height,
              },
              childCount:
                (
                  imageObject as fabric.FabricImage & {
                    getObjects?: () => fabric.FabricObject[];
                  }
                ).getObjects?.().length ?? 0,
              clipPath: imageObject.clipPath
                ? {
                    width: imageObject.clipPath.width ?? 0,
                    height: imageObject.clipPath.height ?? 0,
                    left: imageObject.clipPath.left ?? 0,
                    top: imageObject.clipPath.top ?? 0,
                    originX: String(imageObject.clipPath.originX ?? "left"),
                    originY: String(imageObject.clipPath.originY ?? "top"),
                  }
                : null,
            }
          : null,
      );
    }
    setActiveImageProbe(
      imageBounds
        ? projectRectToViewport(canvas, getActiveObjectRect(imageBounds))
        : null,
    );
    setActiveImageOverlaySize(
      imageBounds
        ? getImageBoundsOverlaySize(rectFromBounds(imageBounds))
        : null,
    );
    setCropRectProbe(
      cropRect
        ? projectRectToViewport(
            canvas,
            getActiveObjectRect(cropRect.getBoundingRect()),
          )
        : null,
    );
    setCropOverlaySize(
      cropRect && imageBounds
        ? getCropResultOverlaySize({
            cropInnerBounds: getCropInnerBounds(cropRect),
            imageBounds: rectFromBounds(imageBounds),
          })
        : null,
    );
  }, [cropRectRef, fabricCanvasRef, imageObjectRef]);

  return {
    activeImageOverlaySize,
    activeImageDebugProbe,
    activeImageRawProbe,
    activeImageProbe,
    cropOverlaySize,
    cropRectProbe,
    displayZoom,
    syncObjectProbes,
  };
}
