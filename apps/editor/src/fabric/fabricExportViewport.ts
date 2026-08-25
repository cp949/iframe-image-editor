import type * as fabric from "fabric";

/**
 * Fabric viewport transform을 export 동안 원점 기준으로 고정하고, 호출 후 기존 viewport를 복원한다.
 */
export function withNeutralViewport<T>(
  canvas: fabric.Canvas,
  callback: () => T,
): T {
  const previousViewportTransform = canvas.viewportTransform
    ? ([...canvas.viewportTransform] as [
        number,
        number,
        number,
        number,
        number,
        number,
      ])
    : null;

  canvas.setViewportTransform([1, 0, 0, 1, 0, 0]);
  canvas.requestRenderAll();

  try {
    return callback();
  } finally {
    if (previousViewportTransform) {
      canvas.setViewportTransform(previousViewportTransform);
    }
    canvas.requestRenderAll();
  }
}
