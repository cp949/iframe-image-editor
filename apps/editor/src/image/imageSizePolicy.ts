// 이미지 입력의 byte 크기와 decode 후 pixel 수 상한을 한 곳에서 정의한다.
// pipeline은 이 상수와 helper만 의존해 정책 변경 시 영향 범위를 좁힌다.
//
// byte 검사는 FileReader/decode 비용이 들기 전에 거절하기 위한 1차 방어선이고,
// pixel 검사는 EXIF/SVG 정규화 후 실제 decode 결과 기준으로 Fabric 메모리 상한을 보호한다.

import { estimateDataURLPayloadByteLength } from "@cp949/web-image-util";
import { createImagePipelineError } from "./imagePipelineError";

export const MAX_IMAGE_INPUT_BYTES = 20 * 1024 * 1024;
export const MAX_IMAGE_INPUT_PIXELS = 24_000_000;

// 출력 상한. host가 큰 maxLength를 넘겨도 canvas 할당이 메모리 한도를 넘지 않게 한다.
export const MAX_IMAGE_OUTPUT_LENGTH = 8192;
export const MAX_IMAGE_OUTPUT_PIXELS = MAX_IMAGE_INPUT_PIXELS;

// 사용자 메시지에 그대로 노출되는 상한 표현. 상수와 단위만 분리해 메시지가 정책과 어긋나지 않게 한다.
export const MAX_IMAGE_INPUT_MEGABYTES = 20;
export const MAX_IMAGE_INPUT_MEGAPIXELS = 24;

/**
 * data URL의 payload byte 크기를 추정한다.
 * - 계산 규칙은 web-image-util public API를 따르되 payload를 materialize하지 않는다.
 * - data URL이 아니거나 형식이 망가진 경우 null을 반환해 호출자가 byte 검사를 건너뛸 수 있게 한다.
 *
 * @param src 추정 대상 src 문자열(data URL 형식이 아닐 수 있음)
 * @returns 추정된 payload byte 길이, 또는 추정 불가 시 null
 */
export function getDataUrlPayloadByteLength(src: string): number | null {
  return estimateDataURLPayloadByteLength(src, {
    caseSensitiveScheme: false,
    invalid: "null",
  });
}

/**
 * 입력 byte가 정책 상한을 넘으면 image_too_large로 throw 한다.
 * decode/FileReader 단계 이전에 호출해 큰 입력이 더 비싼 경로로 흘러가지 않게 한다.
 *
 * @param input.bytes 측정된 입력 byte 길이
 * @throws image_too_large code의 ImagePipelineError. 상한 초과 시.
 */
export function assertImageInputByteSize(input: {
  readonly bytes: number;
}): void {
  if (input.bytes <= MAX_IMAGE_INPUT_BYTES) return;
  throw createImagePipelineError(
    "image_too_large",
    `Image is too large. Choose an image up to ${MAX_IMAGE_INPUT_MEGABYTES} MB.`,
  );
}

/**
 * decode 결과 pixel 수가 정책 상한을 넘으면 image_too_large로 throw 한다.
 * width/height가 0 이하이면 비정상 입력이지만 이 helper의 책임 범위가 아니므로 통과시킨다.
 * EXIF 정규화나 SVG sanitize로 dimension이 바뀔 수 있으므로 항상 decode 직후에 검사한다.
 *
 * @param input.width decode 결과 픽셀 너비
 * @param input.height decode 결과 픽셀 높이
 * @throws image_too_large code의 ImagePipelineError. 픽셀 곱이 상한을 넘을 때.
 */
export function assertDecodedImagePixelSize(input: {
  readonly height: number;
  readonly width: number;
}): void {
  if (input.width <= 0 || input.height <= 0) return;
  if (input.width * input.height <= MAX_IMAGE_INPUT_PIXELS) return;
  throw createImagePipelineError(
    "image_too_large",
    `Image is too large. Choose an image up to ${MAX_IMAGE_INPUT_MEGAPIXELS} megapixels.`,
  );
}
