import {
  blobToDataURL,
  detectImageStringSourceInfo,
} from "@cp949/web-image-util";
import type { ImageRequest } from "../state/editorState";

export function detectImageFormat(src: string): ImageRequest["format"] {
  if (!src.toLowerCase().startsWith("data:")) return "unknown";

  const info = detectImageStringSourceInfo(src);
  const mimeType = info.mimeType?.toLowerCase();

  if (mimeType === "image/jpg") return "jpg";
  if (info.format === "avif") return "unknown";
  return info.format;
}

export function fileToDataUrl(file: File): Promise<string> {
  return blobToDataURL(file);
}
