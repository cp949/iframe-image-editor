/**
 * Fabric viewport의 wheel/pinch display zoom 입력을 DOM listener로 연결한다.
 * image object transform은 건드리지 않고 canvas viewport transform만 갱신한다.
 */

import type * as fabric from "fabric";
import { type RefObject, useEffect, useRef } from "react";
import {
  applyDisplayZoom,
  getPinchDisplayZoom,
  getTouchZoomPoint,
  getWheelDisplayZoom,
  getWheelZoomPoint,
  isInteractiveElementTarget,
} from "./fabricDisplayZoom";

type UseFabricDisplayZoomInteractionsInput = {
  viewportRef: RefObject<HTMLDivElement | null>;
  fabricCanvasRef: RefObject<fabric.Canvas | null>;
  imageObjectRef: RefObject<fabric.FabricImage | null>;
  cropRectRef: RefObject<fabric.Rect | null>;
  minDisplayZoomRef: RefObject<number>;
  maxDisplayZoomRef: RefObject<number>;
  syncObjectProbes(): void;
};

/**
 * viewport DOM의 wheel과 두 손가락 pinch 입력을 display zoom으로 변환한다.
 * React synthetic event 대신 native listener를 사용해 preventDefault 계약을 보장한다.
 */
export function useFabricDisplayZoomInteractions({
  viewportRef,
  fabricCanvasRef,
  imageObjectRef,
  cropRectRef,
  minDisplayZoomRef,
  maxDisplayZoomRef,
  syncObjectProbes,
}: UseFabricDisplayZoomInteractionsInput) {
  const pinchGestureRef = useRef<{
    distance: number;
    zoom: number;
  } | null>(null);

  useEffect(() => {
    const viewportElement = viewportRef.current;
    if (!viewportElement) return;

    // viewport DOM에 native wheel listener를 직접 붙여 passive: false로 등록한다.
    // React synthetic onWheel은 passive 보장이 약해 preventDefault가 무시될 수 있다.
    const handleWheel = (event: WheelEvent) => {
      const fabricCanvas = fabricCanvasRef.current;
      const imageObject = imageObjectRef.current;
      if (!fabricCanvas || !imageObject) return;
      // overlay button/input 위에서 일어난 wheel은 가로채지 않는다.
      // crop ratio overlay나 footer toolbar의 native scroll/focus를 보존한다.
      const target = event.target;
      if (isInteractiveElementTarget(target)) return;
      event.preventDefault();
      event.stopPropagation();
      const previousZoom = fabricCanvas.getZoom();
      const nextZoom = getWheelDisplayZoom({
        currentZoom: previousZoom,
        minZoom: minDisplayZoomRef.current,
        maxZoom: maxDisplayZoomRef.current,
        deltaY: event.deltaY,
      });
      applyDisplayZoom({
        canvas: fabricCanvas,
        cropRect: cropRectRef.current,
        nextZoom,
        point: getWheelZoomPoint(event, viewportElement),
      });
      fabricCanvas.requestRenderAll();
      syncObjectProbes();
    };

    const handleTouchStart = (event: TouchEvent) => {
      const fabricCanvas = fabricCanvasRef.current;
      const imageObject = imageObjectRef.current;
      if (!fabricCanvas || !imageObject) return;
      if (event.touches.length !== 2) return;
      if (isInteractiveElementTarget(event.target)) return;
      const { distance } = getTouchZoomPoint(event.touches, viewportElement);
      if (distance <= 0) return;
      event.preventDefault();
      event.stopPropagation();
      pinchGestureRef.current = {
        distance,
        zoom: fabricCanvas.getZoom(),
      };
    };

    const handleTouchMove = (event: TouchEvent) => {
      const fabricCanvas = fabricCanvasRef.current;
      const imageObject = imageObjectRef.current;
      const pinchGesture = pinchGestureRef.current;
      if (!fabricCanvas || !imageObject || !pinchGesture) return;
      if (event.touches.length !== 2) return;
      const { distance, point } = getTouchZoomPoint(
        event.touches,
        viewportElement,
      );
      if (distance <= 0) return;
      event.preventDefault();
      event.stopPropagation();
      const nextZoom = getPinchDisplayZoom({
        currentDistance: distance,
        maxZoom: maxDisplayZoomRef.current,
        minZoom: minDisplayZoomRef.current,
        startDistance: pinchGesture.distance,
        startZoom: pinchGesture.zoom,
      });
      applyDisplayZoom({
        canvas: fabricCanvas,
        cropRect: cropRectRef.current,
        nextZoom,
        point,
      });
      fabricCanvas.requestRenderAll();
      syncObjectProbes();
    };

    const handleTouchEnd = (event: TouchEvent) => {
      if (event.touches.length < 2) {
        pinchGestureRef.current = null;
      }
    };

    viewportElement.addEventListener("wheel", handleWheel, { passive: false });
    viewportElement.addEventListener("touchstart", handleTouchStart, {
      capture: true,
      passive: false,
    });
    viewportElement.addEventListener("touchmove", handleTouchMove, {
      capture: true,
      passive: false,
    });
    viewportElement.addEventListener("touchend", handleTouchEnd, {
      capture: true,
      passive: false,
    });
    viewportElement.addEventListener("touchcancel", handleTouchEnd, {
      capture: true,
      passive: false,
    });

    return () => {
      viewportElement.removeEventListener("wheel", handleWheel);
      viewportElement.removeEventListener("touchstart", handleTouchStart, {
        capture: true,
      });
      viewportElement.removeEventListener("touchmove", handleTouchMove, {
        capture: true,
      });
      viewportElement.removeEventListener("touchend", handleTouchEnd, {
        capture: true,
      });
      viewportElement.removeEventListener("touchcancel", handleTouchEnd, {
        capture: true,
      });
      pinchGestureRef.current = null;
    };
  }, [
    cropRectRef,
    fabricCanvasRef,
    imageObjectRef,
    maxDisplayZoomRef,
    minDisplayZoomRef,
    syncObjectProbes,
    viewportRef,
  ]);
}
