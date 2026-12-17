/**
 * HTTP(S) image source의 format 판정, fetch, timeout/abort 정책을 담당한다.
 *
 * imagePipeline은 이 모듈을 주입 가능한 dependency로 사용해 string 입력 정규화 흐름만 조합한다.
 */

import {
  blobToDataURL,
  fetchImageFormat,
  fetchImageSourceBlob as fetchImageSourceBlobFromWebImageUtil,
  processImage,
} from "@cp949/web-image-util";
import type { ImageRequest } from "../state/editorState";
import { detectImageFormat } from "./imageFormat";
import {
  assertBlobImagePixelSize,
  sniffRasterMimeType,
} from "./imageHeaderSize";
import { createImagePipelineError } from "./imagePipelineError";
import { MAX_IMAGE_INPUT_BYTES } from "./imageSizePolicy";

export type ConvertedImageSourceString = {
  readonly height?: number;
  readonly src: string;
  readonly width?: number;
};

export type ConvertImageSourceStringToDataUrlOptions = {
  readonly abortSignal?: AbortSignal;
  readonly preserveSvgPathMimeHint?: boolean;
};

export type FetchSvgSourceStringToDataUrlOptions = {
  readonly abortSignal?: AbortSignal;
};

export type FetchImageSourceStringFormatOptions = {
  readonly abortSignal?: AbortSignal;
};

export type ImageSourceStringFormat = ImageRequest["format"] | "avif";

/**
 * SVG로 판정되지 않은 HTTP(S) URL string source를 data URL로 정규화하는 helper의 계약.
 *
 * 단위 테스트는 web-image-util 호출을 우회하려고 mock으로 주입한다.
 */
export type ConvertImageSourceStringToDataUrl = (
  src: string,
  options?: ConvertImageSourceStringToDataUrlOptions,
) => Promise<ConvertedImageSourceString>;

/**
 * SVG URL string source를 SVG data URL로 정규화하는 helper의 계약.
 *
 * URL SVG도 data URL/inline SVG와 같은 sanitize + vectorSource 경로로 보내기 위해 사용한다.
 */
export type FetchSvgSourceStringToDataUrl = (
  src: string,
  options?: FetchSvgSourceStringToDataUrlOptions,
) => Promise<ConvertedImageSourceString>;

/**
 * URL 응답을 실제로 확인해 원본 이미지 format을 판정하는 helper의 계약.
 *
 * SVG URL을 PNG 정규화 경로로 보내지 않기 위해 normalize 단계에서 먼저 호출한다.
 */
export type FetchImageSourceStringFormat = (
  src: string,
  options?: FetchImageSourceStringFormatOptions,
) => Promise<ImageSourceStringFormat>;

const DECODE_FAILED_MESSAGE = "Image could not be decoded.";
const IMAGE_SOURCE_FETCH_TIMEOUT_MS = 30_000;
const IMAGE_SOURCE_FORMAT_SNIFF_BYTES = 4096;

/**
 * HTTP(S) URL string source의 실제 format을 응답 MIME과 앞부분 byte로 판정한다.
 * 판정 실패는 web-image-util 계약에 따라 unknown으로 돌아오며, 호출자는 기존 fallback을 유지한다.
 * 네트워크 작업은 URL 변환 fetch와 같은 abort/timeout 정책을 따른다.
 *
 * @param src 판정 대상 HTTP(S) URL
 * @param options 외부 abort 신호 등 호출 옵션
 * @returns SVG/raster/unknown 등 web-image-util 계약 format 값
 */
export async function defaultFetchImageSourceStringFormat(
  src: string,
  options?: FetchImageSourceStringFormatOptions,
): Promise<ImageSourceStringFormat> {
  const operationAbortSignal = createImageSourceOperationAbortSignal(
    options?.abortSignal,
  );
  try {
    const format = await fetchImageFormat(src, {
      abortSignal: operationAbortSignal.signal,
      sniffBytes: IMAGE_SOURCE_FORMAT_SNIFF_BYTES,
      fetchOptions: {
        credentials: "omit",
        mode: "cors",
      },
    });
    if (operationAbortSignal.signal.aborted) {
      throw createImagePipelineError(
        "image_decode_failed",
        DECODE_FAILED_MESSAGE,
      );
    }
    return format;
  } finally {
    operationAbortSignal.dispose();
  }
}

/**
 * SVG로 판정되지 않은 HTTP(S) URL string source를 data URL로 정규화한다.
 * PNG, JPEG, GIF, WebP, BMP는 원본 byte를 그대로 쓰고, 그 밖의 형식만 PNG로 변환한다.
 * fetch 자체는 web-image-util public API에 맡기되 scheme whitelist, byte limit, CORS,
 * abort/timeout 옵션을 editor 정책 그대로 전달한다.
 * 원본 byte 제한은 fetch 단계에서 적용하고, data URL byte 제한은 후속 pipeline
 * preprocess 단계가 기존 data URL 입력과 같은 정책으로 검사한다.
 *
 * @param src 변환 대상 HTTP(S) URL
 * @param options abort 신호와 SVG path MIME 힌트 보존 여부
 * @returns data URL과, PNG로 변환한 경우의 dimension
 */
export async function defaultConvertImageSourceStringToDataUrl(
  src: string,
  options?: ConvertImageSourceStringToDataUrlOptions,
): Promise<ConvertedImageSourceString> {
  const resolvedSrc = resolveFetchableImageSourceUrl(src);
  const operationAbortSignal = createImageSourceOperationAbortSignal(
    options?.abortSignal,
  );
  try {
    const fetched = await fetchImageSourceBlobFromWebImageUtil(resolvedSrc, {
      abortSignal: operationAbortSignal.signal,
      allowedProtocols: ["http:", "https:"],
      fetchOptions: {
        credentials: "omit",
        mode: "cors",
      },
      maxBytes: MAX_IMAGE_INPUT_BYTES,
      timeoutMs: IMAGE_SOURCE_FETCH_TIMEOUT_MS,
    });
    // decode를 시작하기 전에 헤더 크기로 거절한다.
    await assertBlobImagePixelSize(fetched.blob);

    // PNG 재인코딩은 byte를 크게 늘려 20MB 안의 원본도 거절하게 만든다.
    // EXIF 방향은 data URL 입력과 같이 pipeline이 처리한다.
    const rasterMimeType = sniffRasterMimeType(
      new Uint8Array(await fetched.blob.slice(0, 12).arrayBuffer()),
    );
    if (rasterMimeType) {
      const dataUrl = await rejectWhenImageSourceOperationAborts(
        blobToDataURL(new Blob([fetched.blob], { type: rasterMimeType })),
        operationAbortSignal.signal,
      );
      return { src: dataUrl };
    }
    const blob =
      (options?.preserveSvgPathMimeHint ?? true)
        ? preserveSvgPathMimeHint(fetched.blob, resolvedSrc)
        : fetched.blob;
    const result = await rejectWhenImageSourceOperationAborts(
      processImage(blob, {
        allowedProtocols: ["http:", "https:"],
        abortSignal: operationAbortSignal.signal,
        crossOrigin: "anonymous",
        fetchTimeoutMs: IMAGE_SOURCE_FETCH_TIMEOUT_MS,
        maxSourceBytes: MAX_IMAGE_INPUT_BYTES,
      }).toDataURL({ format: "png" }),
      operationAbortSignal.signal,
    );
    return {
      height: result.height,
      src: result.dataURL,
      width: result.width,
    };
  } finally {
    operationAbortSignal.dispose();
  }
}

/**
 * HTTP(S) SVG URL을 fetch해 SVG data URL로 감싼다.
 *
 * 원본 URL을 Fabric에 직접 넘기면 crop/export 단계에서 vectorSource가 없어져
 * data URL SVG와 다른 경로를 타므로, URL 입력도 기존 SVG sanitize pipeline으로 합류시킨다.
 */
export async function defaultFetchSvgSourceStringToDataUrl(
  src: string,
  options?: FetchSvgSourceStringToDataUrlOptions,
): Promise<ConvertedImageSourceString> {
  const resolvedSrc = resolveFetchableImageSourceUrl(src);
  const operationAbortSignal = createImageSourceOperationAbortSignal(
    options?.abortSignal,
  );
  try {
    const fetched = await fetchImageSourceBlobFromWebImageUtil(resolvedSrc, {
      abortSignal: operationAbortSignal.signal,
      allowedProtocols: ["http:", "https:"],
      fetchOptions: {
        credentials: "omit",
        mode: "cors",
      },
      maxBytes: MAX_IMAGE_INPUT_BYTES,
      timeoutMs: IMAGE_SOURCE_FETCH_TIMEOUT_MS,
    });
    const svgText = await rejectWhenImageSourceOperationAborts(
      fetched.blob.text(),
      operationAbortSignal.signal,
    );
    return {
      src: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgText)}`,
    };
  } finally {
    operationAbortSignal.dispose();
  }
}

/**
 * 외부 fetch에 사용할 수 있는 http/https URL인지 확인한 뒤 정규화된 href를 반환한다.
 * URL 파싱 실패나 허용되지 않은 scheme은 image_decode_failed로 거절한다.
 *
 * @param src 검증 대상 URL 문자열
 * @returns URL 객체로 재구성된 정규화 href
 */
export function resolveFetchableImageSourceUrl(src: string): string {
  let resolved: URL;
  try {
    resolved = new URL(src);
  } catch {
    throw createImagePipelineError(
      "image_decode_failed",
      DECODE_FAILED_MESSAGE,
    );
  }
  if (resolved.protocol !== "http:" && resolved.protocol !== "https:") {
    throw createImagePipelineError(
      "image_decode_failed",
      DECODE_FAILED_MESSAGE,
    );
  }
  return resolved.href;
}

/**
 * 응답 Blob의 MIME이 비어 있더라도 URL path가 .svg면 SVG로 취급되도록 type을 보정한다.
 * 잘못된 MIME 추정으로 SVG가 raster 변환 경로에 들어가는 것을 막는 안전망이다.
 *
 * @param blob 원본 응답 Blob
 * @param src 응답을 받은 원본 URL 문자열
 * @returns SVG로 보정된 새 Blob 또는 보정이 불필요한 경우 원본 Blob
 */
function preserveSvgPathMimeHint(blob: Blob, src: string): Blob {
  const mediaType = getBlobMediaType(blob);
  if (mediaType === "image/svg+xml") {
    return new Blob([blob], {
      type: "image/svg+xml",
    });
  }
  if (!isSvgPathSource(src) || !canTreatBlobAsSvgPathSource(blob)) return blob;
  return new Blob([blob], {
    type: "image/svg+xml",
  });
}

/**
 * URL path만으로 SVG임이 분명한 입력인지 확인한다.
 *
 * @param src 판정 대상 URL 문자열
 * @returns URL pathname이 .svg로 끝나면 true
 */
export function isSvgPathSource(src: string): boolean {
  try {
    return new URL(src).pathname.toLowerCase().endsWith(".svg");
  } catch {
    return false;
  }
}

/**
 * URL path의 SVG 힌트와 data URL MIME을 ImageRequest format 판정에 반영한다.
 *
 * @param src 판정 대상 문자열(data URL, http(s) URL, inline SVG 등)
 * @returns ImageRequest에 사용할 format 식별자
 */
export function classifyImageSource(src: string): ImageRequest["format"] {
  if (isSvgPathSource(src)) return "svg";
  return detectImageFormat(src);
}

/**
 * URL path만으로 raster임이 분명한 입력은 unknown SVG probe에서 제외한다.
 * 기존 PNG/JPEG 변환 경로의 fetch 횟수와 timeout/byte-limit 의미를 유지하기 위한 guard다.
 */
export function isKnownRasterPathSource(src: string): boolean {
  try {
    return /\.(?:png|jpe?g|webp|gif|avif)$/i.test(new URL(src).pathname);
  } catch {
    return false;
  }
}

/**
 * 외부 abortSignal과 timeout을 결합한 단일 AbortSignal을 만든다.
 *
 * 호출자가 dispose를 호출하면 timeout 등록과 외부 abort listener를 모두 정리해
 * 메모리 누수와 다중 abort를 막는다.
 *
 * @param abortSignal 외부에서 전달된 취소 신호. 없으면 timeout만으로 동작한다.
 * @returns 결합된 AbortSignal과 자원 정리용 dispose 함수
 */
function createImageSourceOperationAbortSignal(abortSignal?: AbortSignal): {
  readonly dispose: () => void;
  readonly signal: AbortSignal;
} {
  const abortController = new AbortController();
  const timeoutId = globalThis.setTimeout(() => {
    abortController.abort();
  }, IMAGE_SOURCE_FETCH_TIMEOUT_MS);

  const abort = () => {
    abortController.abort();
  };

  if (abortSignal?.aborted) {
    abort();
  } else {
    abortSignal?.addEventListener("abort", abort, { once: true });
  }

  return {
    dispose: () => {
      globalThis.clearTimeout(timeoutId);
      abortSignal?.removeEventListener("abort", abort);
    },
    signal: abortController.signal,
  };
}

/**
 * 진행 중인 promise가 abort 신호를 받으면 image_decode_failed로 reject 한다.
 *
 * promise 자체는 취소할 수 없는 경우가 있으므로, abort 시점에 호출자에게 즉시 실패를
 * 전달하기 위해 별도 wrapper를 둔다.
 *
 * @param promise 감시 대상 promise
 * @param abortSignal 취소 여부를 감시할 AbortSignal
 * @returns abort 시 image_decode_failed로 reject 되거나, 원래 결과를 그대로 전달하는 promise
 */
function rejectWhenImageSourceOperationAborts<T>(
  promise: Promise<T>,
  abortSignal: AbortSignal,
): Promise<T> {
  if (abortSignal.aborted) {
    return Promise.reject(
      createImagePipelineError("image_decode_failed", DECODE_FAILED_MESSAGE),
    );
  }

  return new Promise<T>((resolve, reject) => {
    const abort = () => {
      reject(
        createImagePipelineError("image_decode_failed", DECODE_FAILED_MESSAGE),
      );
    };

    abortSignal.addEventListener("abort", abort, { once: true });
    promise.then(
      (value) => {
        abortSignal.removeEventListener("abort", abort);
        resolve(value);
      },
      (error: unknown) => {
        abortSignal.removeEventListener("abort", abort);
        reject(error);
      },
    );
  });
}

function canTreatBlobAsSvgPathSource(blob: Blob): boolean {
  const mediaType = getBlobMediaType(blob);
  return (
    mediaType === "" ||
    mediaType === "image/svg+xml" ||
    mediaType === "text/plain" ||
    mediaType === "application/octet-stream"
  );
}

function getBlobMediaType(blob: Blob): string {
  return blob.type.split(";")[0]?.trim().toLowerCase() ?? "";
}
