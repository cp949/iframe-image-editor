import { useRef, useState } from "react";
import type { FabricEditorHandle } from "../fabric/fabricTypes";
import { createNoopHandle } from "../protocol/useImageEditorProtocol";
import { EditorProvider, useEditorState } from "../state/EditorProvider";
import {
  createEditorStateSnapshot,
  type RouteMode,
  type UiMode,
} from "../state/editorState";
import { CurrentImageMetadata } from "./CurrentImageMetadata";
import styles from "./EditorShell.module.css";
import {
  EditorErrorAlert,
  EditorHeader,
  EditorToolbarFooter,
  EditorWorkspace,
} from "./EditorShellSections";
import { createImageWorkCoordinator } from "./imageWorkCoordinator";
import { useCropTransitions } from "./useCropTransitions";
import { useEditorImageDownload } from "./useEditorImageDownload";
import { useEditorImageExport } from "./useEditorImageExport";
import { useEditorImagePreparation } from "./useEditorImagePreparation";
import { useEditorProtocolBridge } from "./useEditorProtocolBridge";
import { useEditorShellInputInteractions } from "./useEditorShellInputInteractions";
import { useResetUndo } from "./useResetUndo";
import { createExportGuard } from "./exportGuard";

type EditorShellProps = {
  routeMode: RouteMode;
  title?: string;
  uiMode?: UiMode;
};

export function EditorShell({
  routeMode,
  title,
  uiMode = "standalone",
}: EditorShellProps) {
  return (
    <EditorProvider routeMode={routeMode} uiMode={uiMode}>
      <EditorWorkbench title={title} />
    </EditorProvider>
  );
}

function EditorWorkbench({ title }: { title?: string }) {
  const { state, dispatch } = useEditorState();
  const fabricEditorRef = useRef<FabricEditorHandle>(null);
  const exportGuardRef = useRef(createExportGuard({ dispatch }));
  // load, export, crop이 "아직 최신 작업인가"를 판정하는 단일 출처다.
  const [imageWork] = useState(createImageWorkCoordinator);
  // canvas와 하단 바는 형제라, 바에 표시할 canvas 상태와 배율 UI 자리를 여기서 잇는다.
  const [imageAngle, setImageAngle] = useState(0);
  const [imageScalePercent, setImageScalePercent] = useState(100);
  const [displayZoomSlot, setDisplayZoomSlot] = useState<HTMLElement | null>(
    null,
  );

  const snapshot = createEditorStateSnapshot(state);
  const hasImage = snapshot.hasImage;
  const canApply = snapshot.canApply;
  const isExporting = snapshot.isExporting;
  // embedded mode는 host가 shell chrome(title/Apply/Cancel/file 입력)을 소유한다.
  // standalone과 분기되는 모든 렌더 결정(헤더/푸터 부재, host 입력 대기 workspace)을
  // 단일 boolean으로 묶어 아래 JSX 분기와 의도가 일치하게 한다.
  const isEmbedded = state.uiMode === "embedded";

  // snapshot ref — orchestration callbacks가 동기로 최신 snapshot을 읽는 데 사용한다
  const snapshotRef = useRef(snapshot);
  snapshotRef.current = snapshot;
  const stateRef = useRef(state);
  stateRef.current = state;

  // protocol handle ref — orchestration 및 async callback에서 최신 handle을 참조한다.
  // 선언을 orchestration 생성보다 먼저 두어 deps 객체 초기값으로 사용한다.
  const protocolHandleRef = useRef(createNoopHandle());

  const {
    handleFabricImageLoadFailed,
    handleFabricImageReady,
    invalidateEditorWork,
    loadFile,
    loadPastedFile,
    restoreImage,
    waitForImageReadyForExport,
  } = useEditorImagePreparation({
    dispatch,
    exportGuard: exportGuardRef.current,
    fabricEditorRef,
    imageWork,
    protocolHandleRef,
    stateRef,
  });

  const { requestResultFromUi } = useEditorImageExport({
    canApply,
    exportGuard: exportGuardRef.current,
    fabricEditorRef,
    imageWork,
    isExporting,
    protocolHandleRef,
    state,
  });
  const { requestDownloadFromUi } = useEditorImageDownload({
    canApply,
    exportGuard: exportGuardRef.current,
    fabricEditorRef,
    imageWork,
    isExporting,
    state,
  });

  const { runCancelEditing } = useEditorProtocolBridge({
    dispatch,
    exportGuard: exportGuardRef.current,
    fabricEditorRef,
    imageWork,
    invalidateEditorWork,
    protocolHandleRef,
    snapshot,
    snapshotRef,
    state,
    stateRef,
    waitForImageReadyForExport,
  });

  const { handleApplyCrop, handleCancelCrop, handleEnterCrop } =
    useCropTransitions({
      imageWork,
      dispatch,
      exportGuard: exportGuardRef.current,
      fabricEditorRef,
      protocolHandleRef,
      stateRef,
    });

  const { canUndoReset, resetImage, undoReset } = useResetUndo({
    dispatch,
    fabricEditorRef,
    restoreImage,
    state,
    stateRef,
    waitForImageReadyForExport,
  });

  const {
    handleCancelClick,
    handleDragEnter,
    handleDragLeave,
    handleDragOver,
    handleDrop,
    handleFileChange,
    isDragging,
    touchEdit,
  } = useEditorShellInputInteractions({
    canOperateCropShortcuts: snapshot.canCancelCrop,
    dispatch,
    exportGuard: exportGuardRef.current,
    handleApplyCrop,
    handleCancelCrop,
    loadFile,
    loadPastedFile,
    runCancelEditing,
    state,
    stateRef,
  });

  return (
    <main
      className={styles.shell}
      data-dirty={snapshot.isDirty ? "true" : "false"}
      data-route={state.routeMode}
      data-ui={state.uiMode}
    >
      {!isEmbedded ? (
        <EditorHeader
          canApply={canApply}
          imageSize={
            state.image
              ? { width: state.image.width, height: state.image.height }
              : null
          }
          isCropMode={state.editorMode === "crop"}
          isDirty={snapshot.isDirty}
          isExporting={isExporting}
          isLoading={snapshot.isLoading}
          onCancelClick={handleCancelClick}
          onDownloadImage={() => {
            void requestDownloadFromUi().catch(() => undefined);
          }}
          onFileChange={handleFileChange}
          onRequestResult={() => void requestResultFromUi()}
          title={title}
        />
      ) : null}

      <EditorWorkspace
        displayZoomSlot={displayZoomSlot}
        fabricEditorRef={fabricEditorRef}
        hasImage={hasImage}
        isDragging={isDragging}
        isEmbedded={isEmbedded}
        onDragEnter={handleDragEnter}
        onDragLeave={handleDragLeave}
        onDragOver={handleDragOver}
        onDrop={handleDrop}
        onFabricImageLoadFailed={handleFabricImageLoadFailed}
        onFabricImageReady={handleFabricImageReady}
        onImageAngleChange={setImageAngle}
        onImageScaleChange={setImageScalePercent}
        onFileChange={handleFileChange}
        onTouchEdit={touchEdit}
        state={state}
      />

      {state.status === "error" && hasImage && state.error ? (
        <div className={styles.errorBar}>
          <EditorErrorAlert error={state.error} />
        </div>
      ) : null}

      <CurrentImageMetadata image={state.image} />

      {/* standalone 빈 화면에서는 쓸 수 없는 도구를 내보이지 않는다.
          embedded는 host 안에서 layout이 밀리지 않게 처음부터 자리를 잡는다. */}
      {isEmbedded || hasImage ? (
        <EditorToolbarFooter
          angle={hasImage ? imageAngle : 0}
          scalePercent={hasImage ? imageScalePercent : 100}
          canReset={snapshot.isDirty}
          canUndoReset={canUndoReset}
          onUndoReset={() => void undoReset()}
          cropAllowFree={state.cropAllowFree}
          cropAspectRatios={state.cropAspectRatios}
          onResetImage={resetImage}
          onSelectCropRatio={(key) =>
            dispatch({ type: "cropRatio/select", key })
          }
          onZoomSlotChange={setDisplayZoomSlot}
          selectedCropAspectRatioKey={state.selectedCropAspectRatioKey}
          disabled={!hasImage || state.status !== "ready"}
          fabricEditorRef={fabricEditorRef}
          isExporting={isExporting}
          mode={state.editorMode}
          onApplyCrop={() => void handleApplyCrop()}
          onCancelCrop={handleCancelCrop}
          onEnterCrop={handleEnterCrop}
          onTouchEdit={touchEdit}
        />
      ) : null}
    </main>
  );
}
