import type { EditorStateSnapshot } from "../state/editorState";
import type { EditorImageResult, EditorStateChangedPayload } from "./types";

// isExporting 중에도 host 관점에서는 로딩 중으로 보여야 하므로
// isLoading과 isExporting을 합산해 단일 isLoading 필드로 노출한다.
export function createStateChangedPayload(
  snapshot: EditorStateSnapshot,
): EditorStateChangedPayload {
  return {
    mode: snapshot.mode,
    hasImage: snapshot.hasImage,
    isDirty: snapshot.isDirty,
    isLoading: snapshot.isLoading || snapshot.isExporting,
    canApply: snapshot.canApply,
    canCancelCrop: snapshot.canCancelCrop,
    errorCode: snapshot.errorCode,
  };
}

// mimeType은 호출부에서 SVG/PNG 선택 정책을 반영해 넘긴다.
// 인자를 생략하면 기존 호출부와의 호환을 위해 PNG로 둔다.
export function createImageResultPayload(
  value: string,
  width: number,
  height: number,
  mimeType: EditorImageResult["mimeType"] = "image/png",
): EditorImageResult {
  return { value, width, height, mimeType };
}
