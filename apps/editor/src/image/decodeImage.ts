// 이미지 src를 HTMLImageElement로 디코드하는 유일한 관문.
// decode() 미지원 감지와 대체 경로 자체는 browserCompat/imageDecode가 맡고,
// 이 파일은 그중 어느 adapter를 쓸지 고르고 결과를 조립하는 오케스트레이션만 한다.

import {
  decodeViaLoadEvent,
  decodeViaNativeApi,
  supportsImageDecode,
} from "../browserCompat/imageDecode";

export type DecodedImage = {
  image: HTMLImageElement;
  width: number;
  height: number;
};

export type DecodeImageDeps = {
  // 테스트에서 decode() 미지원 환경을 흉내내기 위한 주입점.
  readonly supportsImageDecode?: typeof supportsImageDecode;

  readonly decodeViaNativeApi?: typeof decodeViaNativeApi;

  readonly decodeViaLoadEvent?: typeof decodeViaLoadEvent;
};

/**
 * 이미지를 디코드해 엘리먼트와 크기를 함께 반환한다.
 * decode()를 우선 시도하고, 이 환경에 없으면 onload/onerror 경로로 대체한다.
 * @param src 디코드할 이미지 src
 * @param deps 브라우저 환경을 대체 주입하기 위한 선택적 의존성. 테스트 전용.
 * @returns 디코드된 image 엘리먼트와 width/height
 */
export async function decodeImage(
  src: string,
  deps: DecodeImageDeps = {},
): Promise<DecodedImage> {
  const detect = deps.supportsImageDecode ?? supportsImageDecode;
  const decodeNative = deps.decodeViaNativeApi ?? decodeViaNativeApi;
  const decodeViaLoad = deps.decodeViaLoadEvent ?? decodeViaLoadEvent;

  const image = new Image();
  image.decoding = "async";

  if (detect(image)) {
    await decodeNative(image, src);
  } else {
    await decodeViaLoad(image, src);
  }

  return {
    image,
    width: image.naturalWidth,
    height: image.naturalHeight,
  };
}
