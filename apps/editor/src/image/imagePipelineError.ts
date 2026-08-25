// image pipeline에서 사용하는 실패 코드와 plain object error helper를 모은 파일.
// imagePipeline.ts와 svgPreprocess.ts가 모두 이 파일을 import해
// 모듈 간 순환 import 없이 동일한 error 모양을 공유한다.

// pipeline이 발생시킬 수 있는 실패 코드.
// image_too_large는 imageSizePolicy가 사용하고, unsupported_format은 아직 public surface에 노출하지 않는다.
export type ImagePipelineErrorCode =
  | "invalid_image"
  | "image_decode_failed"
  | "unsupported_format"
  | "image_too_large";

// pipeline 실패는 JS Error 인스턴스 대신 이 plain object로 throw한다.
// protocol boundary로 그대로 넘겨도 안전한 형태를 유지하기 위함이다.
export type ImagePipelineError = {
  readonly code: ImagePipelineErrorCode;
  readonly message: string;
};

// brand로 식별 가능한 ImagePipelineError 변형.
// createImagePipelineError가 만든 객체는 항상 이 brand를 가진다.
const IMAGE_PIPELINE_ERROR_BRAND = Symbol.for(
  "@iframe-image-editor/editor/imagePipelineError",
);

type BrandedImagePipelineError = ImagePipelineError & {
  readonly [IMAGE_PIPELINE_ERROR_BRAND]: true;
};

/**
 * pipeline 실패 plain object를 만든다.
 * code/message를 받은 그대로 보존하되, isImagePipelineError가 식별할 수 있도록 brand를 붙인다.
 */
export function createImagePipelineError<TCode extends ImagePipelineErrorCode>(
  code: TCode,
  message: string,
): ImagePipelineError & { readonly code: TCode } {
  const error: BrandedImagePipelineError & { readonly code: TCode } = {
    code,
    message,
    [IMAGE_PIPELINE_ERROR_BRAND]: true,
  };
  return error;
}

/**
 * 알 수 없는 throw 값이 pipeline error인지 좁힌다.
 * 호출자(catch 블록)가 일반 Error와 pipeline error를 구분해 다르게 매핑할 수 있게 한다.
 */
export function isImagePipelineError(
  error: unknown,
): error is ImagePipelineError {
  if (typeof error !== "object" || error === null) return false;
  if ((error as Record<PropertyKey, unknown>)[IMAGE_PIPELINE_ERROR_BRAND])
    return true;
  // brand가 없는 경우에도 shape이 ImagePipelineError와 호환되면 받아들인다.
  // 외부 코드가 createImagePipelineError 없이 만든 객체를 catch 분기에서 사용할 수 있도록 한다.
  const candidate = error as { code?: unknown; message?: unknown };
  return (
    typeof candidate.code === "string" &&
    typeof candidate.message === "string" &&
    isImagePipelineErrorCode(candidate.code)
  );
}

function isImagePipelineErrorCode(
  value: string,
): value is ImagePipelineErrorCode {
  return (
    value === "invalid_image" ||
    value === "image_decode_failed" ||
    value === "unsupported_format" ||
    value === "image_too_large"
  );
}
