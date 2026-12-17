/**
 * "원래대로"와 그 직후의 되돌리기를 담당한다.
 * 확인창 없이 초기화하는 대신 잠시 복구할 수 있게 한다.
 */
import { type RefObject, useCallback, useEffect, useState } from "react";
import type {
  FabricEditorHandle,
  FabricImageTransform,
} from "../fabric/fabricTypes";
import type { EditorAction } from "../state/editorReducer";
import type { EditorState, ImageRequest } from "../state/editorState";

/** 되돌리기를 열어 두는 시간 */
export const RESET_UNDO_TIMEOUT_MS = 8000;

type ResetUndoEntry = {
  /** 초기화 직전 이미지. 자르기를 적용했다면 그 결과다. */
  image: ImageRequest;

  /** 초기화 직후 이미지. 이 이미지가 바뀌면 되돌릴 수 없다. */
  resetImage: ImageRequest;

  /** 초기화 직전의 회전, 반전, 배율 */
  transform: FabricImageTransform;
};

type UseResetUndoInput = {
  dispatch: (action: EditorAction) => void;
  fabricEditorRef: RefObject<FabricEditorHandle | null>;
  restoreImage: (image: ImageRequest) => string;
  state: EditorState;
  stateRef: RefObject<EditorState>;
  waitForImageReadyForExport: (loadKey: string) => Promise<boolean>;
};

/**
 * 초기화 직전 상태를 보관하고 되돌리기 가능 여부와 두 명령을 반환한다.
 */
export function useResetUndo({
  dispatch,
  fabricEditorRef,
  restoreImage,
  state,
  stateRef,
  waitForImageReadyForExport,
}: UseResetUndoInput) {
  const [entry, setEntry] = useState<ResetUndoEntry | null>(null);

  useEffect(() => {
    if (!entry) return;
    const timer = window.setTimeout(
      () => setEntry(null),
      RESET_UNDO_TIMEOUT_MS,
    );
    return () => window.clearTimeout(timer);
  }, [entry]);

  // 초기화 뒤 새 편집이나 다른 작업이 생기면 되돌리기가 그 작업을 덮어쓰므로 닫는다.
  const canUndoReset =
    entry !== null &&
    state.image === entry.resetImage &&
    !state.dirty &&
    state.editorMode === "edit" &&
    state.status === "ready" &&
    state.operation === "idle";

  const resetImage = useCallback(() => {
    const fabricEditor = fabricEditorRef.current;
    const { image, cleanImage } = stateRef.current;
    const transform = fabricEditor?.captureImageTransform();
    if (!fabricEditor?.resetView()) return;
    dispatch({ type: "image/reset" });
    setEntry(
      image && cleanImage && transform
        ? { image, resetImage: cleanImage, transform }
        : null,
    );
  }, [dispatch, fabricEditorRef, stateRef]);

  const undoReset = useCallback(async () => {
    if (!entry) return;
    setEntry(null);

    // 자르지 않았다면 canvas의 이미지가 그대로라 transform만 되돌린다.
    if (entry.image === entry.resetImage) {
      if (fabricEditorRef.current?.restoreImageTransform(entry.transform)) {
        dispatch({ type: "edit/touched" });
      }
      return;
    }

    // 자르기 결과는 Fabric이 다시 읽은 뒤에야 transform을 적용할 수 있다.
    const loadKey = restoreImage(entry.image);
    if (await waitForImageReadyForExport(loadKey)) {
      fabricEditorRef.current?.restoreImageTransform(entry.transform);
    }
  }, [
    dispatch,
    entry,
    fabricEditorRef,
    restoreImage,
    waitForImageReadyForExport,
  ]);

  return { canUndoReset, resetImage, undoReset };
}
