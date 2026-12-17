// 이미지 source normalization, file/data URL 변환, format detection, browser decode를
// 한 경계 안에서 조합하는 image pipeline adapter.
// UI 파일 입력, drag-drop, iframecall updateImage가
// 모두 이 module을 거쳐 같은 결과 타입과 error code 체계를 사용하도록 한다.
//
// inline/data URL/HTTP(S) URL SVG 입력은 svgPreprocess로 정제된 SVG data URL로 바뀐 뒤 decode된다.
// imageSizePolicy는 byte/pixel 상한 초과를 image_too_large로 거절한다.
// unsupported_format은 아직 public surface에 노출하지 않고 error helper만 확장 지점으로 둔다.

import { preprocessJpegExifOrientationSource as defaultPreprocessJpegExifOrientationSource } from "@repo/exif-orientation";
import type { ImageRequest, ImageVectorSource } from "../state/editorState";
import { decodeImage as defaultDecodeImage } from "./decodeImage";
import { fileToDataUrl as defaultFileToDataUrl } from "./imageFormat";
import { assertDataUrlImagePixelSize } from "./imageHeaderSize";
import {
  createImagePipelineError,
  type ImagePipelineError,
  isImagePipelineError,
} from "./imagePipelineError";
import { normalizeImageSourceString } from "./imagePipelineStringSource";
import {
  assertDecodedImagePixelSize,
  assertImageInputByteSize,
  getDataUrlPayloadByteLength,
} from "./imageSizePolicy";
import {
  classifyImageSource,
  type ConvertImageSourceStringToDataUrl,
  defaultConvertImageSourceStringToDataUrl,
  defaultFetchImageSourceStringFormat,
  defaultFetchSvgSourceStringToDataUrl,
  type FetchImageSourceStringFormat,
  type FetchSvgSourceStringToDataUrl,
} from "./imageSourceUrl";
import { preprocessSvgSource as defaultPreprocessSvgSource } from "./svgPreprocess";

export type {
  ImagePipelineError,
  ImagePipelineErrorCode,
} from "./imagePipelineError";
// imagePipelineError 모듈을 외부에서도 같은 import surface로 쓸 수 있도록 re-export 한다.
// 기존 호출자가 imagePipeline에서 error helper를 import하는 경로를 유지한다.
export {
  createImagePipelineError,
  isImagePipelineError,
} from "./imagePipelineError";

/**
 * pipeline 호출 경로를 구분하는 라벨.
 *
 * 현재는 분기에 사용되지 않는 placeholder이며, 추후 telemetry나 source-aware
 * 정책 분기를 도입할 때 input 표면을 깨지 않도록 미리 정의한다.
 */
export type ImagePipelineSource = "ui" | "protocol";

/**
 * pipeline이 받아들이는 이미지 입력 형태.
 *
 * clear는 adapter 밖에서 처리하므로 여기서는 "decode 시도가 필요한 입력"만 표현한다.
 * dataUrl kind는 기존 이름을 유지하지만, 실제로는 data URL, inline SVG XML,
 * HTTP(S) 절대 URL을 모두 받을 수 있다.
 */
export type ImagePipelineInput =
  | {
      readonly abortSignal?: AbortSignal;
      readonly kind: "dataUrl";
      readonly source: ImagePipelineSource;
      readonly src: string;
    }
  | {
      readonly file: File;
      readonly kind: "file";
      readonly source: "ui";
    };

/**
 * pipeline 성공 결과. ImageRequest 생성에 바로 쓸 수 있는 plain data로 정의한다.
 *
 * loadKey는 호출자(UI hook, protocol orchestration)가 부여하므로 여기서는 다루지 않는다.
 * vectorSource는 정제된 SVG data URL 분기에서만 채워지고, PNG 출력 직전 rasterize
 * 단계가 사용한다.
 */
export type PreparedImageSource = {
  readonly format: ImageRequest["format"];
  readonly height: number;
  readonly src: string;
  readonly width: number;
  readonly vectorSource?: ImageVectorSource;
};

type ImageFileInputError = ImagePipelineError & {
  readonly code: "invalid_image";
};

/**
 * 테스트 주입용 dependency 묶음.
 *
 * 실제 코드는 기본 implementation을 그대로 쓰고, 단위 테스트는 mock으로 주입해
 * DOM Image.decode(), FileReader, SVG sanitize/compat 라이브러리, EXIF orientation
 * canvas 정규화에 대한 의존을 끊는다.
 * abortSignal은 input 단(`ImagePipelineInput.abortSignal`)에만 두어 deps 표면을 좁힌다.
 */
export type ImagePipelineDeps = {
  readonly convertImageSourceStringToDataUrl?: ConvertImageSourceStringToDataUrl;
  readonly decodeImage?: typeof defaultDecodeImage;
  readonly fetchImageSourceStringFormat?: FetchImageSourceStringFormat;
  readonly fetchSvgSourceStringToDataUrl?: FetchSvgSourceStringToDataUrl;
  readonly fileToDataUrl?: typeof defaultFileToDataUrl;
  readonly preprocessJpegExifOrientationSource?: typeof defaultPreprocessJpegExifOrientationSource;
  readonly preprocessSvgSource?: typeof defaultPreprocessSvgSource;
};

// 사용자에게 노출할 기본 메시지.
// 호출자는 필요하면 catch 시 더 구체적인 메시지로 다시 매핑한다.
const INVALID_IMAGE_MESSAGE = "Choose an image file to continue.";
const FILE_READ_FAILED_MESSAGE = "The image could not be read.";
const DECODE_FAILED_MESSAGE = "Image could not be decoded.";
const SVG_PREPARE_FAILED_MESSAGE = "SVG image could not be prepared.";

/**
 * File 입력이 pipeline에서 즉시 거절될 조건을 확인한다.
 * UI hook은 loading 상태를 만들기 전에 이 helper로 같은 file guard 정책을 재사용한다.
 *
 * @param file 검증 대상 File
 * @returns 거절해야 할 경우 invalid_image 오류, 통과 시 null
 */
export function getImageFileInputError(file: File): ImageFileInputError | null {
  if (!file.type.startsWith("image/")) {
    return createImagePipelineError("invalid_image", INVALID_IMAGE_MESSAGE);
  }
  return null;
}

/**
 * 이미지 입력을 정규화해 PreparedImageSource로 반환한다.
 * - dataUrl 입력은 data URL, inline SVG XML, HTTP(S) URL을 단일 PreparedImageSource로 정규화한다.
 * - SVG로 판정된 URL은 SVG data URL로 감싸 기존 vectorSource 보존 경로로 합류시킨다.
 * - 빈 문자열도 clear가 아니라 decode 시도 경로로 보낸다.
 * - file 입력은 file.type이 image/* 가 아니면 FileReader를 호출하지 않고 invalid_image로 거부한다.
 * - inline/data URL SVG 입력은 sanitize/compat 정책으로 src를 정제한 뒤 decode한다.
 * - JPEG/JPG 입력은 EXIF orientation을 canvas로 정규화한 새 src를 decode한다.
 * - decode/FileReader/SVG·EXIF preprocess 실패는 모두 image_decode_failed로 매핑한다.
 *
 * byte/pixel 상한 초과는 image_too_large로 거절한다.
 * unsupported_format은 아직 public surface에 올리지 않고 확장 지점만 남겨 둔다.
 *
 * @param input 정규화 대상 이미지 입력(file 또는 dataUrl/문자열)
 * @param deps 단위 테스트 주입용 dependency. 생략 시 기본 implementation을 사용한다.
 * @returns decode가 끝난 PreparedImageSource(원본 src, format, 픽셀 크기, 필요 시 vectorSource)
 */
export async function prepareImageSource(
  input: ImagePipelineInput,
  deps?: ImagePipelineDeps,
): Promise<PreparedImageSource> {
  const decodeImage = deps?.decodeImage ?? defaultDecodeImage;
  const convertImageSourceStringToDataUrl =
    deps?.convertImageSourceStringToDataUrl ??
    defaultConvertImageSourceStringToDataUrl;
  const fetchSvgSourceStringToDataUrl =
    deps?.fetchSvgSourceStringToDataUrl ?? defaultFetchSvgSourceStringToDataUrl;
  const fileToDataUrl = deps?.fileToDataUrl ?? defaultFileToDataUrl;
  const fetchImageSourceStringFormat =
    deps?.fetchImageSourceStringFormat ?? defaultFetchImageSourceStringFormat;
  const preprocessSvgSource =
    deps?.preprocessSvgSource ?? defaultPreprocessSvgSource;
  const preprocessJpegExifOrientationSource =
    deps?.preprocessJpegExifOrientationSource ??
    defaultPreprocessJpegExifOrientationSource;

  if (input.kind === "dataUrl") {
    const normalized = await normalizeImageSourceString(input.src, {
      abortSignal: input.abortSignal,
      convertImageSourceStringToDataUrl,
      fetchSvgSourceStringToDataUrl,
      fetchImageSourceStringFormat,
    });
    return preprocessAndDecode(normalized.src, {
      decodeImage,
      formatHint: normalized.formatHint,
      preprocessJpegExifOrientationSource,
      preprocessSvgSource,
      skipInputByteSizeCheck: normalized.skipInputByteSizeCheck,
    });
  }

  const fileInputError = getImageFileInputError(input.file);
  if (fileInputError) throw fileInputError;

  // FileReader는 입력 크기에 비례해 메모리/시간을 소비하므로 byte 검사는 그 이전에 수행한다.
  assertImageInputByteSize({ bytes: input.file.size });

  let src: string;
  try {
    src = await fileToDataUrl(input.file);
  } catch {
    // FileReader 단계 실패는 디코드 단계 실패와 코드를 통일하되 메시지로 구분한다.
    throw createImagePipelineError(
      "image_decode_failed",
      FILE_READ_FAILED_MESSAGE,
    );
  }

  return preprocessAndDecode(src, {
    decodeImage,
    preprocessJpegExifOrientationSource,
    preprocessSvgSource,
  });
}

function isDataUrl(src: string): boolean {
  return src.toLowerCase().startsWith("data:");
}

/**
 * format별 전처리 분기를 한 곳에 모은다.
 * - data URL SVG는 sanitize/compat 정책으로 src를 정제하고 vectorSource를 함께 남긴다.
 * - SVG URL도 normalize 단계에서 data URL로 감싸져 같은 vectorSource 경로를 탄다.
 * - JPEG/JPG는 EXIF orientation을 canvas로 정규화한 새 src를 사용한다.
 * - 그 외 raster 입력은 기존 decode 경로를 그대로 쓴다.
 *
 * preprocess 단계의 ImagePipelineError는 그대로 전달하고, 알 수 없는 예외는
 * image_decode_failed로 통일해 host가 분기하기 쉽도록 한다.
 *
 * @param src 정규화된 이미지 src(data URL 또는 SVG 보존 URL 등)
 * @param deps decode/JPEG 보정/SVG 정제 helper와 형식 힌트, byte 재검사 생략 여부
 * @returns decode가 끝난 PreparedImageSource
 */
async function preprocessAndDecode(
  src: string,
  deps: {
    decodeImage: typeof defaultDecodeImage;
    formatHint?: ImageRequest["format"];
    preprocessJpegExifOrientationSource: typeof defaultPreprocessJpegExifOrientationSource;
    preprocessSvgSource: typeof defaultPreprocessSvgSource;
    skipInputByteSizeCheck?: boolean;
  },
): Promise<PreparedImageSource> {
  // data URL이면 sanitize/EXIF/decode 비용을 들이기 전에 raw payload byte를 1차로 차단한다.
  // SVG raw 입력이 매우 큰 경우도 여기서 걸러진다.
  const byteLength = deps.skipInputByteSizeCheck
    ? null
    : getDataUrlPayloadByteLength(src);
  if (typeof byteLength === "number") {
    assertImageInputByteSize({ bytes: byteLength });
  }

  const format = deps.formatHint ?? classifyImageSource(src);

  // EXIF 정규화와 decode가 비트맵을 할당하기 전에 헤더 크기로 먼저 거절한다.
  if (format !== "svg") assertDataUrlImagePixelSize(src);

  if (format === "svg" && isDataUrl(src)) {
    let preprocessedSrc: string;
    try {
      preprocessedSrc = deps.preprocessSvgSource(src).src;
    } catch (error) {
      if (isImagePipelineError(error)) throw error;
      throw createImagePipelineError(
        "image_decode_failed",
        SVG_PREPARE_FAILED_MESSAGE,
      );
    }

    // sanitize 결과도 export/rasterize 경로에서 다시 쓰이므로 입력 byte 정책을 동일하게 적용한다.
    const preprocessedByteLength = getDataUrlPayloadByteLength(preprocessedSrc);
    if (typeof preprocessedByteLength === "number") {
      assertImageInputByteSize({ bytes: preprocessedByteLength });
    }

    // 정제된 SVG는 export 직전 PNG rasterize에 다시 쓰이므로 vectorSource로 보존한다.
    // src와 vectorSource.src는 동일한 정제 결과를 가리켜 단일 진실원을 유지한다.
    const decoded = await decodeAndDescribe(preprocessedSrc, deps.decodeImage);
    return {
      ...decoded,
      vectorSource: { kind: "svg", src: preprocessedSrc },
    };
  }

  if (format === "jpeg" || format === "jpg") {
    // EXIF helper는 orientation 1이거나 EXIF가 없으면 src를 그대로 돌려주므로
    // 이 분기는 항상 안전하게 호출할 수 있다. 정규화가 적용되면 decode 대상은
    // 원본이 아닌 visual 방향이 맞춰진 새 data URL이 된다.
    let normalizedSrc: string;
    try {
      const result = await deps.preprocessJpegExifOrientationSource(src);
      normalizedSrc = result.src;
    } catch (error) {
      if (isImagePipelineError(error)) throw error;
      throw createImagePipelineError(
        "image_decode_failed",
        DECODE_FAILED_MESSAGE,
      );
    }
    return decodeAndDescribe(normalizedSrc, deps.decodeImage, format);
  }

  return decodeAndDescribe(src, deps.decodeImage, deps.formatHint);
}

/**
 * 주어진 src를 decode하고 format 판정 결과와 합쳐 PreparedImageSource를 만든다.
 * decode 실패는 image_decode_failed로 변환해 호출자가 동일한 분기에서 처리하도록 한다.
 *
 * @param src decode 대상 이미지 src
 * @param decodeImage browser decode helper. 테스트는 mock으로 주입한다.
 * @param formatHint 사전에 결정된 format(예: SVG로 보존된 URL). 미지정 시 src로 다시 판정한다.
 * @returns decode 결과 dimension과 src/format을 묶은 PreparedImageSource
 */
async function decodeAndDescribe(
  src: string,
  decodeImage: typeof defaultDecodeImage,
  formatHint?: ImageRequest["format"],
): Promise<PreparedImageSource> {
  let decoded: Awaited<ReturnType<typeof defaultDecodeImage>>;
  try {
    decoded = await decodeImage(src);
  } catch {
    throw createImagePipelineError(
      "image_decode_failed",
      DECODE_FAILED_MESSAGE,
    );
  }
  // EXIF/SVG 정규화 결과로 dimension이 바뀔 수 있으므로 pixel 검사는 항상 decode 직후 결과 기준으로 수행한다.
  // try-catch 밖에서 호출해 image_too_large가 image_decode_failed로 감싸지지 않도록 한다.
  assertDecodedImagePixelSize({ width: decoded.width, height: decoded.height });
  return {
    src,
    format: formatHint ?? classifyImageSource(src),
    width: decoded.width,
    height: decoded.height,
  };
}
