const ORIENTATION_FAILED_MESSAGE = "JPEG EXIF orientation normalize failed.";

type ExifOrientationDecodeError = {
  readonly code: "image_decode_failed";
  readonly message: string;
};

export function createExifOrientationDecodeError(
  message = ORIENTATION_FAILED_MESSAGE,
): ExifOrientationDecodeError {
  return {
    code: "image_decode_failed",
    message,
  };
}
