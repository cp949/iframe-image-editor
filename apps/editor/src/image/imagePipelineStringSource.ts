/**
 * image pipeline의 public 문자열 입력을 data URL 전처리 경계에 맞게 정규화한다.
 *
 * HTTP(S) URL, inline SVG XML, data URL을 같은 후속 decode 흐름으로 합류시키고,
 * 문자열 입력에서 발생한 변환 오류를 host에 노출 가능한 image pipeline error로 매핑한다.
 */

import { isInlineSvg } from "@cp949/web-image-util";
import type { ImageRequest } from "../state/editorState";
import {
  createImagePipelineError,
  type ImagePipelineError,
  isImagePipelineError,
} from "./imagePipelineError";
import {
  assertDecodedImagePixelSize,
  assertImageInputByteSize,
  MAX_IMAGE_INPUT_BYTES,
} from "./imageSizePolicy";
import {
  type ConvertedImageSourceString,
  type ConvertImageSourceStringToDataUrl,
  type ConvertImageSourceStringToDataUrlOptions,
  type FetchImageSourceStringFormat,
  type FetchSvgSourceStringToDataUrl,
  isKnownRasterPathSource,
  isSvgPathSource,
  resolveFetchableImageSourceUrl,
} from "./imageSourceUrl";

const DECODE_FAILED_MESSAGE = "Image could not be decoded.";
const IMAGE_SOURCE_TOO_LARGE_MESSAGE = `Image is too large. Choose an image up to ${
  MAX_IMAGE_INPUT_BYTES / 1024 / 1024
} MB.`;
const SVG_SOURCE_TOO_LARGE_MESSAGE =
  "SVG image is too large. Choose an SVG up to 10 MiB.";

export type NormalizedImageSourceString = {
  readonly formatHint?: ImageRequest["format"];
  readonly skipInputByteSizeCheck?: boolean;
  readonly src: string;
};

export type NormalizeImageSourceStringDeps = {
  readonly abortSignal?: AbortSignal;
  readonly convertImageSourceStringToDataUrl: ConvertImageSourceStringToDataUrl;
  readonly fetchSvgSourceStringToDataUrl: FetchSvgSourceStringToDataUrl;
  readonly fetchImageSourceStringFormat: FetchImageSourceStringFormat;
};

/**
 * public updateImage 문자열 계약을 editor 내부 image pipeline에 맞춘다.
 * data URL은 기존 정책을 유지하고, inline SVG는 벡터 보존을 위해 SVG data URL로만 감싼다.
 * HTTP(S) URL은 먼저 실제 format을 판정하고, SVG이면 본문을 SVG data URL로 감싸 sanitize 경로로 보낸다.
 * 그 밖의 HTTP(S) URL은 fetch/decode/sanitize 정책을 거쳐 PNG data URL로 정규화한다.
 *
 * @param src 정규화 대상 문자열(data URL, inline SVG XML, HTTP(S) URL, 빈 문자열)
 * @param deps abort 신호와 URL 변환/format 판정 helper
 * @returns 후속 preprocess 단계로 넘길 src와 형식 힌트, byte 재검사 생략 여부
 */
export async function normalizeImageSourceString(
  src: string,
  deps: NormalizeImageSourceStringDeps,
): Promise<NormalizedImageSourceString> {
  if (src === "") return { src };
  if (isDataUrl(src)) return { src };
  if (isInlineSvg(src)) {
    // raw XML byte를 입력 한도의 정책 기준으로 본다.
    // data URL로 감싸면 percent-encoding 때문에 byte가 부풀어 사용자 한도가 줄어들 수 있으므로,
    // 후속 preprocessAndDecode가 같은 입력을 다시 검사하지 않게 skipInputByteSizeCheck도 set한다.
    assertImageInputByteSize({
      bytes: new TextEncoder().encode(src).byteLength,
    });
    return {
      skipInputByteSizeCheck: true,
      src: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(src)}`,
    };
  }

  try {
    const fetchableUrl = resolveFetchableImageSourceUrl(src);
    const sourceFormat = await deps.fetchImageSourceStringFormat(fetchableUrl, {
      abortSignal: deps.abortSignal,
    });
    if (sourceFormat === "svg") {
      const convertedSvg = await deps.fetchSvgSourceStringToDataUrl(
        fetchableUrl,
        {
          abortSignal: deps.abortSignal,
        },
      );
      return {
        formatHint: "svg",
        skipInputByteSizeCheck: true,
        src: convertedSvg.src,
      };
    }
    if (sourceFormat === "unknown" && isSvgPathSource(fetchableUrl)) {
      const convertedSvg = await deps.fetchSvgSourceStringToDataUrl(
        fetchableUrl,
        {
          abortSignal: deps.abortSignal,
        },
      );
      return {
        formatHint: "svg",
        skipInputByteSizeCheck: true,
        src: convertedSvg.src,
      };
    }
    if (sourceFormat === "unknown" && !isKnownRasterPathSource(fetchableUrl)) {
      const convertedSvg = await tryFetchUnknownSvgSourceStringToDataUrl(
        fetchableUrl,
        {
          abortSignal: deps.abortSignal,
          fetchSvgSourceStringToDataUrl: deps.fetchSvgSourceStringToDataUrl,
        },
      );
      if (convertedSvg) {
        return {
          formatHint: "svg",
          skipInputByteSizeCheck: true,
          src: convertedSvg.src,
        };
      }
    }
    // format sniff가 실제 non-SVG를 확인한 경우에는 `.svg` path fallback이
    // Blob MIME을 SVG로 되돌리지 않게 한다.
    const conversionOptions: ConvertImageSourceStringToDataUrlOptions =
      sourceFormat === "unknown"
        ? { abortSignal: deps.abortSignal }
        : {
            abortSignal: deps.abortSignal,
            preserveSvgPathMimeHint: false,
          };
    const converted = await deps.convertImageSourceStringToDataUrl(
      fetchableUrl,
      conversionOptions,
    );

    if (
      typeof converted.width === "number" &&
      typeof converted.height === "number"
    ) {
      assertDecodedImagePixelSize({
        width: converted.width,
        height: converted.height,
      });
    }
    return {
      src: converted.src,
    };
  } catch (error) {
    throw mapImageSourceStringConversionError(error);
  }
}

function isDataUrl(src: string): boolean {
  return src.toLowerCase().startsWith("data:");
}

/**
 * format sniff가 unknown인 URL에서 SVG 본문을 한 번 더 확인한다.
 * 확장자 없는 CDN URL이 SVG를 application/octet-stream 등으로 내려도 vectorSource를 보존하기 위한 fallback이다.
 */
async function tryFetchUnknownSvgSourceStringToDataUrl(
  src: string,
  deps: {
    abortSignal?: AbortSignal;
    fetchSvgSourceStringToDataUrl: FetchSvgSourceStringToDataUrl;
  },
): Promise<ConvertedImageSourceString | null> {
  try {
    const convertedSvg = await deps.fetchSvgSourceStringToDataUrl(src, {
      abortSignal: deps.abortSignal,
    });
    return isSvgDataUrlWithSvgBody(convertedSvg.src) ? convertedSvg : null;
  } catch {
    return null;
  }
}

/**
 * SVG data URL payload가 실제 inline SVG XML인지 확인한다.
 * fetch helper는 text를 data URL로 감쌀 뿐이므로, unknown URL probe에서는 본문 검증을 별도로 둔다.
 */
function isSvgDataUrlWithSvgBody(src: string): boolean {
  const text = decodeSvgDataUrlBody(src);
  return text !== null && isInlineSvg(text);
}

/**
 * SVG data URL payload를 문자열로 복원한다.
 * percent-encoded/base64 양쪽을 지원해 URL probe와 테스트 fixture가 같은 경로를 탄다.
 */
function decodeSvgDataUrlBody(src: string): string | null {
  const commaIndex = src.indexOf(",");
  if (commaIndex < 0) return null;
  const header = src.slice(0, commaIndex).toLowerCase();
  const payload = src.slice(commaIndex + 1);
  if (!header.startsWith("data:image/svg+xml")) return null;
  try {
    if (header.includes(";base64")) return atob(payload);
    return decodeURIComponent(payload);
  } catch {
    return null;
  }
}

/**
 * string source 변환 단계에서 발생한 임의의 예외를 image pipeline error로 매핑한다.
 *
 * file 입력 전용 코드(invalid_image)와 byte 초과 신호를 별도로 분리해 host 노출 정책을 지킨다.
 *
 * @param error 변환 단계에서 catch된 임의의 값
 * @returns image_too_large 또는 image_decode_failed로 정규화된 ImagePipelineError
 */
function mapImageSourceStringConversionError(
  error: unknown,
): ImagePipelineError {
  if (isImagePipelineError(error)) {
    // invalid_image는 file 입력 전용 lifecycle code다.
    // string source 경로에서는 host에 노출하지 않고 image_decode_failed로 떨어뜨려
    // INTEGRATION.md의 "string source 경로에서 invalid_image는 미도달" 단언을 보장한다.
    if (error.code === "invalid_image") {
      return createImagePipelineError(
        "image_decode_failed",
        DECODE_FAILED_MESSAGE,
      );
    }
    return error;
  }
  const sourceTooLargeMessage = getImageSourceTooLargeMessage(error);
  if (sourceTooLargeMessage) {
    return createImagePipelineError("image_too_large", sourceTooLargeMessage);
  }

  return createImagePipelineError("image_decode_failed", DECODE_FAILED_MESSAGE);
}

/**
 * web-image-util 예외에서 byte/dimension 초과 신호를 사용자 메시지로 변환한다.
 *
 * 안정적인 code(FILE_TOO_LARGE, DIMENSION_TOO_LARGE, SOURCE_BYTES_EXCEEDED,
 * SVG_BYTES_EXCEEDED)는 바로 image_too_large 메시지로 매핑한다.
 * 초과 신호가 아니면 null을 반환해 호출자가 기본 매핑을 이어가도록 한다.
 *
 * @param error 변환 단계 helper에서 throw된 값
 * @returns 사용자에게 노출할 too-large 메시지 또는 매칭되지 않을 때 null
 */
function getImageSourceTooLargeMessage(error: unknown): string | null {
  if (typeof error !== "object" || error === null) return null;
  const candidate = error as { code?: unknown };
  if (
    candidate.code === "FILE_TOO_LARGE" ||
    candidate.code === "DIMENSION_TOO_LARGE"
  ) {
    return IMAGE_SOURCE_TOO_LARGE_MESSAGE;
  }
  if (candidate.code === "SOURCE_BYTES_EXCEEDED") {
    return IMAGE_SOURCE_TOO_LARGE_MESSAGE;
  }
  if (candidate.code === "SVG_BYTES_EXCEEDED") {
    return SVG_SOURCE_TOO_LARGE_MESSAGE;
  }
  return null;
}
