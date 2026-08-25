// canvas viewport 크기 관측 관련 브라우저 API 감지와 대체 경로.
// 이 프로젝트의 현재 목표 baseline은 Chrome 75 단독이며, ResizeObserver는
// Chrome 64부터 있어 이 폴백은 Chrome 75에서는 실제로 발동하지 않는다. Firefox
// 지원이 이후 목표에 추가될 경우를 대비해, ResizeObserver 미지원 환경(Firefox
// 67/68 등)을 감지하는 함수와 두 adapter를 여기 담아둔다. 오케스트레이션은
// src/fabric/useCanvasResizeWatcher.ts가 맡는다.
//
// window resize 대체 경로는 window resize와 무관한 레이아웃 변경(예: 툴바
// 전환에 따른 viewport 높이 변화)을 못 잡는다는 한계가 있다 — 그런 지점은
// useFabricCropMode.ts의 enterCropMode처럼 observer 발화에 기대지 않고
// 호출부가 직접 재계산하도록 각자 고쳐져 있어야 한다.

/**
 * 이 환경이 ResizeObserver를 지원하는지 확인한다.
 * 전역 생성자 존재 여부이므로 환경 객체를 인자로 받아, 테스트가
 * globalThis를 몽키패치하지 않고도 미지원 환경을 흉내낼 수 있게 한다.
 */
export function supportsResizeObserver(
  env: { ResizeObserver?: typeof ResizeObserver } = globalThis,
): boolean {
  return typeof env.ResizeObserver === "function";
}

/**
 * ResizeObserver로 element 크기 변화를 관측한다.
 */
export function watchViaResizeObserver(
  element: Element,
  onResize: () => void,
): () => void {
  const observer = new ResizeObserver(onResize);
  observer.observe(element);
  return () => observer.disconnect();
}

/**
 * ResizeObserver 미지원 환경을 위한 대체 경로다.
 * window resize만 관측하므로 window resize와 무관한 레이아웃 변경은 놓친다.
 */
export function watchViaWindowResize(
  _element: Element,
  onResize: () => void,
): () => void {
  window.addEventListener("resize", onResize);
  return () => window.removeEventListener("resize", onResize);
}
