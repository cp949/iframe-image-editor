// EditorShell의 화면 영역을 작게 나눈 presentational component 모음.
// 상태 전이와 Fabric 명령은 상위 Shell이 소유하고, 이 파일은 렌더링과 이벤트 전달만 맡는다.

import { Check, CircleAlert, Download, Upload } from "lucide-react";
import {
  type ChangeEventHandler,
  type DragEventHandler,
  type RefObject,
  useRef,
} from "react";
import { FabricEditorCanvas } from "../fabric/FabricEditorCanvas";
import type { FabricEditorHandle } from "../fabric/fabricTypes";
import type {
  CropAspectRatio,
  EditorError,
  EditorMode,
  EditorState,
} from "../state/editorState";
import styles from "./EditorShell.module.css";
import {
  getEditorErrorCopy,
  IMAGE_INPUT_LIMIT_SUMMARY,
} from "./editorErrorCopy";
import { Toolbar } from "./Toolbar";

type EditorHeaderProps = {
  canApply: boolean;

  /** 편집 중인 이미지의 현재 크기. 이미지가 없으면 `null`이다 */
  imageSize: { width: number; height: number } | null;
  isCropMode: boolean;
  isDirty: boolean;
  isExporting: boolean;
  isLoading: boolean;
  onCancelClick: () => void;
  onDownloadImage: () => void;
  onFileChange: ChangeEventHandler<HTMLInputElement>;
  onRequestResult: () => void;
  title?: string;
};

/**
 * standalone 모드의 상단 제목, 이미지 정보, 교체·저장·취소·완료 액션을 렌더링한다.
 * embedded 모드에서는 host가 같은 역할의 chrome을 소유하므로 이 컴포넌트를 사용하지 않는다.
 * 자르기 모드에서도 버튼은 숨기지 않고 막기만 해 헤더 배치가 흔들리지 않게 한다.
 */
export function EditorHeader({
  canApply,
  imageSize,
  isCropMode,
  isDirty,
  isExporting,
  isLoading,
  onCancelClick,
  onDownloadImage,
  onFileChange,
  onRequestResult,
  title,
}: EditorHeaderProps) {
  const replaceInputRef = useRef<HTMLInputElement>(null);

  return (
    <header className={styles.topBar}>
      <div className={styles.titleBlock}>
        <h1 className={styles.title}>{title ?? "이미지 편집"}</h1>
        {imageSize ? (
          <>
            <span className={styles.imageSize}>
              {imageSize.width} × {imageSize.height}
            </span>
            {isDirty ? <span className={styles.dirtyBadge}>수정됨</span> : null}
          </>
        ) : null}
      </div>

      <div className={styles.actions}>
        {imageSize ? (
          <>
            <input
              aria-hidden="true"
              accept="image/*"
              className={styles.fileInput}
              id="editor-replace-file-picker"
              onChange={onFileChange}
              ref={replaceInputRef}
              tabIndex={-1}
              type="file"
            />
            {/* 오류 상태에서도 교체로 빠져나올 수 있게 canApply를 보지 않는다. */}
            <button
              aria-label="다른 이미지"
              className={styles.ghostButton}
              disabled={isLoading || isExporting || isCropMode}
              onClick={() => replaceInputRef.current?.click()}
              title="다른 이미지"
              type="button"
            >
              <Upload aria-hidden="true" size={18} />
              <span className={styles.replaceLabel}>다른 이미지</span>
            </button>
            <button
              aria-label="내 컴퓨터에 저장"
              className={styles.ghostButton}
              disabled={!canApply || isCropMode}
              onClick={onDownloadImage}
              title="내 컴퓨터에 저장"
              type="button"
            >
              <Download aria-hidden="true" size={18} />
            </button>
            <span aria-hidden="true" className={styles.actionSeparator} />
          </>
        ) : null}
        {/* 자르기 바의 "취소"와 접근 이름이 겹치지 않게 구분한다. */}
        <button
          aria-label="편집 취소"
          className={styles.button}
          disabled={isCropMode}
          onClick={onCancelClick}
          type="button"
        >
          취소
        </button>
        <button
          className={styles.doneButton}
          disabled={!canApply}
          onClick={onRequestResult}
          type="button"
        >
          {isExporting ? (
            <span aria-hidden="true" className={styles.spinner} />
          ) : (
            <Check aria-hidden="true" size={18} />
          )}
          <span>{isExporting ? "저장 중" : "완료"}</span>
        </button>
      </div>
    </header>
  );
}

type EditorWorkspaceProps = {
  displayZoomSlot: HTMLElement | null;
  fabricEditorRef: RefObject<FabricEditorHandle | null>;
  hasImage: boolean;
  isDragging: boolean;
  isEmbedded: boolean;
  onDragEnter: DragEventHandler<HTMLElement>;
  onDragLeave: DragEventHandler<HTMLElement>;
  onDragOver: DragEventHandler<HTMLElement>;
  onDrop: DragEventHandler<HTMLElement>;
  onFabricImageLoadFailed: (loadKey: string) => void;
  onFabricImageReady: (loadKey: string) => void;
  onImageAngleChange: (angle: number) => void;
  onImageScaleChange: (percent: number) => void;
  onFileChange: ChangeEventHandler<HTMLInputElement>;
  onTouchEdit: () => void;
  state: EditorState;
};

/**
 * 편집 canvas, standalone 업로드 drop zone, embedded 대기 화면을 상태에 맞게 선택한다.
 * Fabric ref와 reducer 이벤트는 상위에서 받은 callback으로만 전달한다.
 */
export function EditorWorkspace({
  displayZoomSlot,
  fabricEditorRef,
  hasImage,
  isDragging,
  isEmbedded,
  onDragEnter,
  onDragLeave,
  onDragOver,
  onDrop,
  onFabricImageLoadFailed,
  onFabricImageReady,
  onImageAngleChange,
  onImageScaleChange,
  onFileChange,
  onTouchEdit,
  state,
}: EditorWorkspaceProps) {
  const image = state.image;
  const errorAlert =
    state.status === "error" && state.error ? (
      <EditorErrorAlert error={state.error} />
    ) : null;
  return (
    <section className={styles.workspace} data-testid="editor-workspace">
      {hasImage && image ? (
        <div className={styles.imageStage}>
          <FabricEditorCanvas
            cropAspectRatios={state.cropAspectRatios}
            displayZoomSlot={displayZoomSlot}
            image={image}
            mode={state.editorMode}
            onImageAngleChange={onImageAngleChange}
            onImageEdited={onTouchEdit}
            onImageLoadFailed={onFabricImageLoadFailed}
            onImageReady={onFabricImageReady}
            onImageScaleChange={onImageScaleChange}
            ref={fabricEditorRef}
            selectedCropAspectRatioKey={state.selectedCropAspectRatioKey}
          />
        </div>
      ) : state.routeMode === "create" && !isEmbedded ? (
        <label
          className={`${styles.dropZone} ${
            isDragging ? styles.dropZoneActive : ""
          }`}
          onDragEnter={onDragEnter}
          onDragLeave={onDragLeave}
          onDragOver={onDragOver}
          onDrop={onDrop}
        >
          <input
            aria-hidden="true"
            accept="image/*"
            className={styles.fileInput}
            id="editor-drop-file-picker"
            onChange={onFileChange}
            tabIndex={-1}
            type="file"
          />
          {/* 재단선 모서리. 놓을 수 있는 영역을 장식만으로 표시한다. */}
          <span aria-hidden="true" className={styles.dropFrame}>
            <i />
            <i />
            <i />
            <i />
          </span>
          <span className={styles.uploadStack}>
            <span className={styles.uploadTitle}>
              {isDragging ? "여기에 놓으면 열려요" : "편집할 이미지를 놓으세요"}
            </span>
            <span className={styles.uploadHint}>
              {isDragging
                ? "이미지 파일 하나를 놓으세요."
                : `파일을 끌어다 놓거나 ${getPasteShortcutLabel()}로 붙여넣으세요.`}
            </span>
            {isDragging ? null : (
              <>
                <span className={styles.selectButton}>
                  <Upload aria-hidden="true" size={18} />
                  <span>파일 선택</span>
                </span>
                {errorAlert ?? (
                  <span className={styles.uploadLimit}>
                    {IMAGE_INPUT_LIMIT_SUMMARY}
                  </span>
                )}
              </>
            )}
          </span>
        </label>
      ) : (
        // embedded mode는 host가 입력 UI(파일 선택/드롭, fixture 등)를 소유한다.
        // editor는 host가 updateImage로 이미지를 보낼 때까지 대기 안내만 노출하고,
        // 오류도 host가 error notify로 표시하므로 겹쳐 보이지 않게 경고 블록을 내지 않는다.
        // aria-live=polite로 스크린리더 사용자가 이미지 전달 시점 변화를 인지하게 한다.
        <div className={styles.waitingStage}>
          <div aria-live="polite" className={styles.waitingText} role="status">
            <span aria-hidden="true" className={styles.spinner} />
            <span>이미지를 불러오는 중</span>
          </div>
          {isEmbedded ? null : errorAlert}
        </div>
      )}
    </section>
  );
}

/**
 * 오류 code에 맞는 화면 문구를 경고 블록으로 보여준다.
 * label 안에도 놓을 수 있게 phrasing 요소만 쓴다.
 */
export function EditorErrorAlert({ error }: { error: EditorError }) {
  const { title, body } = getEditorErrorCopy(error.code);

  return (
    <span
      className={styles.errorAlert}
      data-testid="editor-error-alert"
      role="alert"
    >
      <CircleAlert aria-hidden="true" size={18} />
      <span className={styles.errorAlertText}>
        <strong>{title}</strong>
        <span>{body}</span>
      </span>
    </span>
  );
}

/**
 * 붙여넣기 안내에 쓸 단축키 표기. Mac은 Command 키를 쓴다.
 */
function getPasteShortcutLabel() {
  return navigator.platform.indexOf("Mac") === -1 ? "Ctrl+V" : "⌘V";
}

type EditorToolbarFooterProps = {
  angle: number;
  scalePercent: number;
  canReset: boolean;
  canUndoReset: boolean;
  onUndoReset: () => void;
  cropAspectRatios: readonly CropAspectRatio[];
  cropAllowFree: boolean;
  selectedCropAspectRatioKey: string | null;
  onResetImage: () => void;
  onSelectCropRatio: (key: string | null) => void;
  onZoomSlotChange: (node: HTMLElement | null) => void;
  disabled: boolean;
  fabricEditorRef: RefObject<FabricEditorHandle | null>;
  isExporting: boolean;
  mode: EditorMode;
  onApplyCrop: () => void;
  onCancelCrop: () => void;
  onEnterCrop: () => void;
  onTouchEdit: () => void;
};

/**
 * 하단 canvas 편집 toolbar를 렌더링하고 Fabric 명령형 API 호출을 상위 callback으로 연결한다.
 * Done/Cancel 같은 host 중복 액션은 포함하지 않아 standalone과 embedded에서 함께 사용한다.
 * crop 진입만은 예외로, 언제 전이할지를 도메인이 가드하도록 onEnterCrop을 그대로 전달한다.
 */
export function EditorToolbarFooter({
  angle,
  scalePercent,
  canReset,
  canUndoReset,
  onUndoReset,
  cropAspectRatios,
  cropAllowFree,
  selectedCropAspectRatioKey,
  onResetImage,
  onSelectCropRatio,
  onZoomSlotChange,
  disabled,
  fabricEditorRef,
  isExporting,
  mode,
  onApplyCrop,
  onCancelCrop,
  onEnterCrop,
  onTouchEdit,
}: EditorToolbarFooterProps) {
  return (
    <footer className={styles.toolbarWrap}>
      {/* 내용이 생길 때 screen reader가 읽도록 영역은 항상 둔다. */}
      <div className={styles.resetUndoRegion} role="status">
        {canUndoReset ? (
          <div className={styles.resetUndoToast}>
            <span>처음 상태로 돌렸어요</span>
            <button
              className={styles.resetUndoButton}
              onClick={onUndoReset}
              type="button"
            >
              되돌리기
            </button>
          </div>
        ) : null}
      </div>
      <Toolbar
        angle={angle}
        scalePercent={scalePercent}
        canReset={canReset}
        cropAllowFree={cropAllowFree}
        cropAspectRatios={cropAspectRatios}
        disabled={disabled}
        isBusy={isExporting}
        mode={mode}
        onApplyAngle={(angle) => {
          if (fabricEditorRef.current?.setActiveImageAngle(angle)) {
            onTouchEdit();
          }
        }}
        onApplyCrop={onApplyCrop}
        onApplyScale={(transform) => {
          if (fabricEditorRef.current?.setActiveImageScale(transform)) {
            onTouchEdit();
          }
        }}
        onCancelCrop={onCancelCrop}
        onEnterCrop={onEnterCrop}
        onFlipX={() => {
          if (fabricEditorRef.current?.flipActiveObject("x")) {
            onTouchEdit();
          }
        }}
        onFlipY={() => {
          if (fabricEditorRef.current?.flipActiveObject("y")) {
            onTouchEdit();
          }
        }}
        onPreviewAngle={(angle) => {
          if (fabricEditorRef.current?.setActiveImageAngle(angle)) {
            onTouchEdit();
          }
        }}
        onReadTransform={() =>
          fabricEditorRef.current?.getActiveImageTransform() ?? null
        }
        onRotateLeft={() => {
          if (fabricEditorRef.current?.rotateActiveObject(-90)) {
            onTouchEdit();
          }
        }}
        onReset={onResetImage}
        onSelectCropRatio={onSelectCropRatio}
        onZoomSlotChange={onZoomSlotChange}
        selectedCropAspectRatioKey={selectedCropAspectRatioKey}
        onRotateRight={() => {
          if (fabricEditorRef.current?.rotateActiveObject(90)) {
            onTouchEdit();
          }
        }}
      />
    </footer>
  );
}
