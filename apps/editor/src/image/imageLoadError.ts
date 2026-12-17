/**
 * image pipeline 실패를 reducer와 host에 노출할 code/message로 바꾼다.
 * UI file 입력과 host updateImage의 매핑 차이를 한곳에서 비교할 수 있게 모은다.
 */
import type { EditorErrorCode } from "../state/editorState";
import { isImagePipelineError } from "./imagePipelineError";

export type ImageLoadError = {
  readonly code: Exclude<EditorErrorCode, "export_failed">;
  readonly message: string;
};

/**
 * pipeline의 invalid_image와 image_too_large는 adapter 메시지를 그대로 전달하고,
 * 나머지는 경로별 decode 실패 메시지로 통일한다.
 */
function mapUiLoadError(
  error: unknown,
  decodeFailedMessage: string,
): ImageLoadError {
  if (
    isImagePipelineError(error) &&
    (error.code === "invalid_image" || error.code === "image_too_large")
  ) {
    return { code: error.code, message: error.message };
  }
  return { code: "image_decode_failed", message: decodeFailedMessage };
}

/** UI 문자열 load 실패를 매핑한다. */
export function mapStringLoadError(error: unknown): ImageLoadError {
  return mapUiLoadError(error, "Choose a valid image file and try again.");
}

/** UI file load와 paste 실패를 매핑한다. */
export function mapFileLoadError(error: unknown): ImageLoadError {
  return mapUiLoadError(error, "The image could not be read.");
}

/**
 * host updateImage 실패를 매핑한다.
 * invalid_image는 file 입력 전용 code라 문자열 경로에서는 decode 실패로 바꾼다.
 */
export function mapUpdateImageError(error: unknown): ImageLoadError {
  if (
    isImagePipelineError(error) &&
    (error.code === "image_decode_failed" || error.code === "image_too_large")
  ) {
    return { code: error.code, message: error.message };
  }
  return {
    code: "image_decode_failed",
    message: "Image could not be decoded.",
  };
}
