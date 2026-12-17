// EditorShell의 화면 영역을 작게 나눈 presentational component 모음.
// 상태 전이와 Fabric 명령은 상위 Shell이 소유하고, 이 파일은 렌더링과 이벤트 전달만 맡는다.

import { Check, Download, Upload } from "lucide-react";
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
  EditorMode,
  EditorState,
} from "../state/editorState";
import styles from "./EditorShell.module.css";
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
            {isDirty ? (
              <span className={styles.dirtyBadge}>수정됨</span>
            ) : null}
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
  onFileChange,
  onTouchEdit,
  state,
}: EditorWorkspaceProps) {
  const image = state.image;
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
          <span className={styles.uploadStack}>
            <span className={styles.uploadIcon}>
              <Upload aria-hidden="true" size={24} />
            </span>
            <span className={styles.uploadTitle}>Select an image</span>
            <span className={styles.uploadHint}>
              Drop a file here or choose one from your device.
            </span>
            {state.status === "error" && state.error ? (
              <span className={styles.errorMessage}>{state.error.message}</span>
            ) : null}
          </span>
        </label>
      ) : isEmbedded ? (
        // embedded mode는 host가 입력 UI(파일 선택/드롭, fixture 등)를 소유하므로
        // editor는 host가 updateImage로 이미지를 보낼 때까지 같은 한국어 대기 안내만 노출한다.
        // create/edit 모두 동일한 waiting workspace를 사용해 host shell 시점에서 일관된 표면을 유지한다.
        // standalone과 같은 h2+p 시각 위계를 두어 빈 카드처럼 보이지 않게 하고,
        // aria-live=polite로 스크린리더 사용자가 host의 이미지 전달 시점 변화를 인지할 수 있게 한다.
        <div className={styles.waitingStage}>
          <div aria-live="polite" className={styles.waitingText} role="status">
            <h2>이미지 준비 중</h2>
            <p>host가 이미지를 보낼 때까지 기다리는 중</p>
          </div>
        </div>
      ) : (
        <div className={styles.waitingStage}>
          <div className={styles.waitingText}>
            <h2>Waiting for image</h2>
            <p>The parent page can load an image into this editor.</p>
          </div>
        </div>
      )}
    </section>
  );
}

type EditorToolbarFooterProps = {
  angle: number;
  canReset: boolean;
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
  canReset,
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
      <Toolbar
        angle={angle}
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
        onReset={() => {
          if (fabricEditorRef.current?.resetView()) {
            onResetImage();
          }
        }}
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
