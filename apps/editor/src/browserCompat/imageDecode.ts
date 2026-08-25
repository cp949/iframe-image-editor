// 이미지 decode 관련 브라우저 API 감지와 대체 경로.
// 이 프로젝트의 현재 목표 baseline은 Chrome 75 단독이며, decode()는 Chrome
// 63부터 있어 이 폴백은 Chrome 75에서는 실제로 발동하지 않는다. Firefox 지원이
// 이후 목표에 추가될 경우를 대비해, decode() 미지원 환경(Firefox 67/68 등)을
// 감지하는 함수와 두 adapter를 여기 담아둔다. 오케스트레이션(어느 adapter를
// 쓸지 고르고 결과를 조립하는 일)은 src/image/decodeImage.ts가 맡는다.

/**
 * 이 환경의 이미지 엘리먼트가 decode()를 지원하는지 확인한다.
 * 미지원 환경은 메서드 자체가 없으므로 typeof 검사만으로 충분하다.
 * decode 유무만 보는 최소 타입을 받아 테스트에서 평범한 객체로 검증할 수 있다.
 */
export function supportsImageDecode(
  image: Pick<HTMLImageElement, "decode">,
): boolean {
  return typeof image.decode === "function";
}

/**
 * decode() API로 이미지를 디코드한다.
 * src를 먼저 대입한 뒤 decode()를 호출하는 표준 순서를 따른다.
 */
export async function decodeViaNativeApi(
  image: HTMLImageElement,
  src: string,
): Promise<void> {
  image.src = src;
  await image.decode();
}

/**
 * decode() 미지원 환경을 위한 대체 경로다.
 * 캐시된 이미지가 src 대입과 동시에 load를 쏘는 경우를 놓치지 않도록
 * 리스너를 src 대입보다 먼저 건다.
 */
export function decodeViaLoadEvent(
  image: HTMLImageElement,
  src: string,
): Promise<void> {
  return new Promise((resolve, reject) => {
    image.onload = () => resolve();
    image.onerror = () => reject(new Error(`이미지 로드 실패: ${src}`));
    image.src = src;
  });
}
