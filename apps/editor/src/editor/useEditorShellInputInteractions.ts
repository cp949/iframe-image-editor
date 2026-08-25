/**
 * EditorShell의 전역 입력 listener와 파일 입력 callback을 한곳에서 관리한다.
 * Shell 컴포넌트는 상태 wiring과 렌더링 조립에 집중하고, 이 hook은 paste/drag/keyboard 입력 조건을 보존한다.
 */

import {
  type ChangeEvent,
  type DragEvent,
  type RefObject,
  useCallback,
  useEffect,
  useState,
} from "react";
import type { EditorAction } from "../state/editorReducer";
import type { EditorState } from "../state/editorState";
import {
  getImageFileFromClipboardData,
  isEditablePasteTarget,
} from "./clipboardPaste";
import type { ExportGuard } from "./exportGuard";

type UseEditorShellInputInteractionsInput = {
  // Enter/Escape crop 단축키를 지금 받아도 되는지 판단하는 단일 출처.
  // useCropTransitions의 handleApplyCrop/handleCancelCrop 가드와 별개로,
  // 리스너를 아예 붙일지 말지만 결정한다.
  canOperateCropShortcuts: boolean;
  dispatch: (action: EditorAction) => void;
  exportGuard: Pick<ExportGuard, "isInFlight">;
  handleApplyCrop: () => Promise<void> | void;
  handleCancelCrop: () => void;
  loadFile: (file: File | null) => Promise<void>;
  loadPastedFile: (file: File) => Promise<void>;
  runCancelEditing: () => void;
  state: EditorState;
  stateRef: RefObject<EditorState>;
};

/**
 * Shell 표면에서 들어오는 keyboard, paste, file, drag/drop 입력을 editor command로 변환한다.
 * 반환된 callback은 JSX에 직접 연결하고, 전역 listener는 hook lifecycle에서 등록/정리한다.
 */
export function useEditorShellInputInteractions({
  canOperateCropShortcuts,
  dispatch,
  exportGuard,
  handleApplyCrop,
  handleCancelCrop,
  loadFile,
  loadPastedFile,
  runCancelEditing,
  state,
  stateRef,
}: UseEditorShellInputInteractionsInput) {
  const [isDragging, setIsDragging] = useState(false);

  // crop 모드에서 Enter/Escape 를 crop apply/cancel 단축키로 연결한다.
  // input/select/textarea/button/contenteditable 등 편집 가능 포커스 위에서는 가로채지 않는다.
  useEffect(() => {
    if (!canOperateCropShortcuts) return;

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (isEditableShortcutTarget(event.target)) return;
      if (event.key === "Enter") {
        event.preventDefault();
        void handleApplyCrop();
        return;
      }
      if (event.key === "Escape") {
        event.preventDefault();
        handleCancelCrop();
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [canOperateCropShortcuts, handleApplyCrop, handleCancelCrop]);

  // 전역 paste 이벤트로 클립보드 이미지를 새 입력으로 받아들인다.
  // 이미지 file이 잡힌 경우만 preventDefault를 호출해 host의 다른 paste 동작을 보존한다.
  useEffect(() => {
    const onPaste = (event: ClipboardEvent) => {
      if (event.defaultPrevented) return;
      if (isEditablePasteTarget(event.target)) return;
      const currentState = stateRef.current;
      if (currentState.status === "loading") return;
      if (currentState.operation === "exporting") return;
      if (exportGuard.isInFlight()) return;

      const file = getImageFileFromClipboardData(event.clipboardData);
      if (!file) return;

      event.preventDefault();
      // crop 모드 중 교체 붙여넣기가 들어오면 crop을 취소하고 새 이미지를 받는다.
      // handleCancelCrop 자체가 crop 모드 여부를 가드하므로 여기서 다시 확인하지 않는다.
      handleCancelCrop();
      void loadPastedFile(file);
    };

    window.addEventListener("paste", onPaste);
    return () => {
      window.removeEventListener("paste", onPaste);
    };
  }, [exportGuard, handleCancelCrop, loadPastedFile, stateRef]);

  const handleFileChange = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      void loadFile(event.currentTarget.files?.[0] ?? null);
      event.currentTarget.value = "";
    },
    [loadFile],
  );

  const handleDrop = useCallback(
    (event: DragEvent<HTMLElement>) => {
      event.preventDefault();
      setIsDragging(false);
      if (state.routeMode === "create") {
        void loadFile(event.dataTransfer.files[0] ?? null);
      }
    },
    [loadFile, state.routeMode],
  );

  const handleDragEnter = useCallback((event: DragEvent<HTMLElement>) => {
    event.preventDefault();
    setIsDragging(true);
  }, []);

  const handleDragLeave = useCallback((event: DragEvent<HTMLElement>) => {
    event.preventDefault();
    setIsDragging(false);
  }, []);

  const handleDragOver = useCallback((event: DragEvent<HTMLElement>) => {
    event.preventDefault();
  }, []);

  const handleCancelClick = useCallback(() => {
    runCancelEditing();
  }, [runCancelEditing]);

  const touchEdit = useCallback(() => {
    dispatch({ type: "edit/touched" });
  }, [dispatch]);

  return {
    handleCancelClick,
    handleDragEnter,
    handleDragLeave,
    handleDragOver,
    handleDrop,
    handleFileChange,
    isDragging,
    touchEdit,
  };
}

function isEditableShortcutTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  return (
    tag === "INPUT" ||
    tag === "SELECT" ||
    tag === "TEXTAREA" ||
    tag === "BUTTON"
  );
}
