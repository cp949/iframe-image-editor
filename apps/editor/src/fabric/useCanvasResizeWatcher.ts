import { type RefObject, useEffect } from "react";
import {
  supportsResizeObserver,
  watchViaResizeObserver,
  watchViaWindowResize,
} from "../browserCompat/canvasResize";

// canvas viewport의 크기 변화를 관측하는 오케스트레이션.
// ResizeObserver 미지원 감지와 대체 경로 자체는 browserCompat/canvasResize가
// 맡고, 이 hook은 그중 어느 adapter를 쓸지 골라 React effect로 wiring한다.

export type CanvasResizeWatcherDeps = {
  // 테스트에서 ResizeObserver 미지원 환경을 흉내내기 위한 주입점.
  readonly supportsResizeObserver?: typeof supportsResizeObserver;

  readonly watchViaResizeObserver?: typeof watchViaResizeObserver;

  readonly watchViaWindowResize?: typeof watchViaWindowResize;
};

type UseCanvasResizeWatcherInput = {
  viewportRef: RefObject<HTMLDivElement | null>;
  onResize: () => void;
  deps?: CanvasResizeWatcherDeps;
};

/**
 * canvas viewport의 크기 변화를 감지해 onResize를 호출한다.
 * ResizeObserver 유무를 감지해 두 경로 중 하나로 대체하므로,
 * 호출자는 이 환경 분기를 알 필요가 없다.
 */
export function useCanvasResizeWatcher({
  viewportRef,
  onResize,
  deps,
}: UseCanvasResizeWatcherInput) {
  const detect = deps?.supportsResizeObserver ?? supportsResizeObserver;
  const watchNative = deps?.watchViaResizeObserver ?? watchViaResizeObserver;
  const watchFallback = deps?.watchViaWindowResize ?? watchViaWindowResize;

  useEffect(() => {
    const element = viewportRef.current;
    if (!element) return;

    return detect()
      ? watchNative(element, onResize)
      : watchFallback(element, onResize);
  }, [detect, onResize, viewportRef, watchFallback, watchNative]);
}
