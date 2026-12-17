// JPEG data URL의 EXIF orientation을 읽고 필요한 경우 canvas로 픽셀을 정규화하는 helper.
//
// JPEG 포맷에만 적용한다. SVG/PNG/WebP는 입력을 그대로 통과시키고 image pipeline의
// 다른 단계가 책임진다.
// EXIF가 없거나 orientation == 1이거나 손상된 APP1 segment는 source를 그대로 반환해
// decode 단계가 같은 src로 진행하도록 한다 (parser가 임의로 invalid_image를 만들지 않는다).
// orientation 2~8만 createImageBitmap으로 디코드한 뒤 canvas로 다시 그려 EXIF가 제거된
// 새 src를 만들고, 그 과정에서 발생하는 decode/canvas 실패는 image_decode_failed
// pipeline error로 통일한다.

import { createExifOrientationDecodeError } from "./errors.ts";
import { decodeJpegDataUrlBytes, isJpegDataUrl } from "./jpegDataUrl.ts";
import { readExifOrientation, readJpegStoredSize } from "./parser.ts";
import type {
  ExifOrientationPreprocessResult,
  PreprocessJpegExifOrientationDeps,
} from "./types.ts";

export { readJpegStoredSize } from "./parser.ts";
export type {
  ExifOrientationPreprocessResult,
  ExifOrientationValue,
  PreprocessJpegExifOrientationDeps,
} from "./types.ts";

/**
 * JPEG data URL의 EXIF orientation을 적용해 visual 방향이 맞는 새 data URL을 돌려준다.
 *
 * 동작 메커니즘은 두 단계로 나뉜다.
 *  1) createImageBitmap이 EXIF를 자동 적용해 visual orientation의 픽셀을 돌려준다 (현재
 *     모든 모던 브라우저의 사실상 동작). helper는 transform 없이 bitmap dims 그대로 그린다.
 *  2) canvas.toDataURL이 EXIF metadata 없는 새 JPEG를 만들어, 이후 단계가 두 번 회전하지
 *     않도록 한다.
 *
 * - JPEG가 아닌 입력, EXIF가 없거나 orientation == 1, 손상된 APP1 segment는
 *   { src, orientation, applied: false }로 source를 그대로 통과시킨다.
 * - orientation 5~8(90도 회전 분기)에서는 stored dims와 bitmap dims를 비교해 브라우저가
 *   실제로 auto-orient를 했는지 확인한다. 만약 stored와 동일하다면(spec을 엄격히 따라
 *   옵션을 존중하는 미래 브라우저) 회전이 적용되지 않은 픽셀이 그대로 통과될 위험이 있어
 *   image_decode_failed로 fail-loud한다. 정사각형은 dim 비교가 의미 없으므로 가드를 건너뛴다.
 * - orientation 2~4는 dim swap이 없어 portable한 detection이 불가하므로 auto-orient를
 *   그대로 신뢰한다.
 * - decode 실패, canvas 2d context 획득 실패는 모두 image_decode_failed로 reject한다.
 */
export async function preprocessJpegExifOrientationSource(
  src: string,
  deps?: PreprocessJpegExifOrientationDeps,
): Promise<ExifOrientationPreprocessResult> {
  if (!isJpegDataUrl(src)) {
    return { src, orientation: null, applied: false };
  }

  // base64 decode가 실패해도 source를 그대로 통과시켜 decode 단계에 위임한다.
  const bytes = decodeJpegDataUrlBytes(src);
  if (!bytes) {
    return { src, orientation: null, applied: false };
  }

  const orientation = readExifOrientation(bytes);
  if (orientation === null || orientation === 1) {
    return { src, orientation, applied: false };
  }

  const createImageBitmapImpl =
    deps?.createImageBitmap ?? defaultCreateImageBitmap;
  const createCanvas = deps?.createCanvas ?? defaultCreateCanvas;
  const toDataUrl = deps?.toDataUrl ?? defaultToDataUrl;

  // 같은 base64 bytes를 Blob으로 감싸 createImageBitmap에 넘긴다. 별도 fetch나
  // <img> 왕복 없이 이미 메모리에 있는 바이트를 그대로 디코드해 visual orientation을 받는다.
  // BlobPart는 ArrayBuffer 기반 view만 받으므로 SharedArrayBuffer 가능성이 섞인 generic
  // Uint8Array 시그니처를 명시적으로 ArrayBuffer-backed view로 좁힌다.
  const blob = new Blob([bytes as Uint8Array<ArrayBuffer>], {
    type: "image/jpeg",
  });
  let image: ImageBitmap;
  try {
    image = await createImageBitmapImpl(blob, { imageOrientation: "none" });
  } catch {
    throw createExifOrientationDecodeError();
  }

  // Defensive guard: orientation 5~8(90도 회전 분기)에서 stored dims와 bitmap dims가
  // 일치하면 브라우저가 EXIF auto-orient를 하지 않은 것이라 fail-loud한다. orientation
  // 2~4는 dim swap이 없어 portable하게 감지할 수 없으므로 auto-orient를 그대로 신뢰한다.
  // 정사각형은 stored와 swapped가 동일해 가드가 의미 없으므로 건너뛴다.
  if (orientation >= 5 && orientation <= 8) {
    const storedSize = readJpegStoredSize(bytes);
    if (
      storedSize !== null &&
      storedSize.width !== storedSize.height &&
      image.width === storedSize.width &&
      image.height === storedSize.height
    ) {
      image.close?.();
      throw createExifOrientationDecodeError(
        "JPEG EXIF orientation not normalized by browser. (Update editor to support strict imageOrientation handling.)",
      );
    }
  }

  // canvas 생성과 2d context 획득만 try로 감싼다. 그 이후 drawImage 단계에서 throw가
  // 나면 진짜 버그라 그대로 전파해야 한다.
  let canvas: HTMLCanvasElement;
  let context: CanvasRenderingContext2D | null;
  try {
    canvas = createCanvas(image.width, image.height);
    context = canvas.getContext("2d");
  } catch {
    image.close?.();
    throw createExifOrientationDecodeError();
  }
  if (!context) {
    image.close?.();
    throw createExifOrientationDecodeError();
  }

  // bitmap이 이미 visual orientation이라 transform 없이 (0, 0)에 그대로 그린다.
  // ImageBitmap도 CanvasImageSource 계약을 만족하므로 HTMLImageElement와 동일하게 받는다.
  try {
    context.drawImage(image, 0, 0, image.width, image.height);
  } finally {
    // ImageBitmap이 잡고 있던 GPU/메모리 리소스를 즉시 해제한다. drawImage가 끝난 시점이라
    // 더 이상 픽셀 접근이 필요 없다.
    image.close?.();
  }

  let normalizedSrc: string;
  try {
    normalizedSrc = toDataUrl(canvas);
  } catch {
    throw createExifOrientationDecodeError();
  }

  return { src: normalizedSrc, orientation, applied: true };
}

// 현재 모든 모던 브라우저는 `imageOrientation: "none"` 옵션을 무시하고 EXIF를 자동 적용해
// visual 픽셀을 돌려준다. helper는 그 결과를 그대로 신뢰하고 옵션은 의도 표현(EXIF 없는
// raw decode 요청)으로만 남긴다. 테스트는 deps로 갈아끼워 ImageBitmap shape를 흉내낸다.
const defaultCreateImageBitmap: (
  blob: Blob,
  options: ImageBitmapOptions,
) => Promise<ImageBitmap> = (blob, options) =>
  globalThis.createImageBitmap(blob, options);

function defaultCreateCanvas(width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

function defaultToDataUrl(canvas: HTMLCanvasElement): string {
  return canvas.toDataURL("image/jpeg", 0.92);
}
