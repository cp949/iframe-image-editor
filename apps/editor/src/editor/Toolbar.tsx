import {
  Check,
  Crop,
  FlipHorizontal,
  FlipVertical,
  ImageUpscale,
  RotateCcw,
  RotateCw,
  X,
} from "lucide-react";
import type { FocusEvent, FormEvent, ReactNode } from "react";
import type {
  FabricScaleTransform,
  FabricTransformSnapshot,
} from "../fabric/fabricTypes";
import type { CropAspectRatio, EditorMode } from "../state/editorState";
import styles from "./EditorShell.module.css";
import { getSliderValue } from "./toolbarTransformMath";
import { useToolbarTransformPopover } from "./useToolbarTransformPopover";

const TRANSFORM_DEBOUNCE_MS = 300;
const NO_CROP_ASPECT_RATIOS: readonly CropAspectRatio[] = [];

type ToolbarProps = {
  disabled?: boolean;
  isBusy?: boolean;
  mode: EditorMode;
  transform?: FabricTransformSnapshot | null;
  /** 각도 버튼에 표시할 현재 회전각(도) */
  angle?: number;

  /** 되돌릴 변경이 있는지 여부 */
  canReset?: boolean;

  /** 표시할 crop 비율. "자유"가 허용되면 그 뒤에 이어진다 */
  cropAspectRatios?: readonly CropAspectRatio[];

  /** "자유" 비율 표시 여부. host가 비율을 지정하면 `false`다 */
  cropAllowFree?: boolean;

  /** 선택된 crop 비율 key. `null`은 자유 비율 */
  selectedCropAspectRatioKey?: string | null;

  /** 화면 배율 UI를 넣을 DOM 자리의 생성과 제거 알림 */
  onZoomSlotChange?: (node: HTMLElement | null) => void;
  onReset(): void;
  onSelectCropRatio(key: string | null): void;
  onReadTransform?: () => FabricTransformSnapshot | null;
  onApplyScale?: (transform: FabricScaleTransform) => void;
  onApplyAngle?: (angle: number) => void;
  onPreviewAngle?: (angle: number) => void;
  onRotateLeft(): void;
  onRotateRight(): void;
  onFlipX(): void;
  onFlipY(): void;
  onEnterCrop(): void;
  onApplyCrop(): void;
  onCancelCrop(): void;
};

export function Toolbar({
  disabled = false,
  isBusy = false,
  mode,
  transform = null,
  angle = 0,
  canReset = false,
  cropAspectRatios = NO_CROP_ASPECT_RATIOS,
  cropAllowFree = true,
  selectedCropAspectRatioKey = null,
  onZoomSlotChange,
  onReset,
  onSelectCropRatio,
  onReadTransform,
  onApplyScale,
  onApplyAngle,
  onPreviewAngle,
  onRotateLeft,
  onRotateRight,
  onFlipX,
  onFlipY,
  onEnterCrop,
  onApplyCrop,
  onCancelCrop,
}: ToolbarProps) {
  const controlsDisabled = disabled || isBusy;
  const {
    angleDraft,
    currentTransform,
    openPopover,
    openTransformPopover,
    previewAngle,
    rotateAnchorRef,
    scaleAnchorRef,
    selectInputValue,
    sizeDraft,
    updateAngleDraft,
    updateScaleDraft,
  } = useToolbarTransformPopover({
    debounceMs: TRANSFORM_DEBOUNCE_MS,
    onApplyAngle,
    onApplyScale,
    onPreviewAngle,
    onReadTransform,
    transform,
  });

  if (mode === "crop") {
    // 비율 선택과 crop 적용/취소를 하단 바 한곳에 모아 canvas를 가리지 않는다.
    // 자유가 허용되면 synthetic 자유(`key === null`)를 맨 앞에 두고, 그 뒤로 비율 목록이 온다.
    // testId는 표시 문구와 무관하게 유지하려고 자유 항목에 `Free`를 쓴다.
    const cropRatioOptions = [
      ...(cropAllowFree ? [{ key: null, label: "자유", testId: "Free" }] : []),
      ...cropAspectRatios.map(({ key }) => ({ key, label: key, testId: key })),
    ];
    return (
      <section
        aria-label="자르기 작업"
        className={`${styles.toolbarSurface} ${styles.cropSurface}`}
        data-mode="crop"
      >
        <div
          aria-label="자르기 비율"
          className={styles.cropRatios}
          data-testid="crop-ratio-overlay"
          role="group"
        >
          {cropRatioOptions.map((option) => (
            <button
              aria-pressed={selectedCropAspectRatioKey === option.key}
              className={styles.cropRatioButton}
              data-testid={`crop-ratio-option-${option.testId}`}
              disabled={controlsDisabled}
              key={option.testId}
              onClick={() => onSelectCropRatio(option.key)}
              type="button"
            >
              {option.label}
            </button>
          ))}
        </div>
        {/* data-action-intent는 스타일과 무관하게 e2e가 primary/secondary를 구분하게 한다. */}
        <div className={styles.cropActions}>
          <button
            className={`${styles.button} ${styles.cropCancelButton}`}
            data-action-intent="secondary"
            disabled={controlsDisabled}
            onClick={onCancelCrop}
            type="button"
          >
            <X aria-hidden="true" size={18} />
            <span>자르기 취소</span>
          </button>
          <button
            className={styles.doneButton}
            data-action-intent="primary"
            disabled={controlsDisabled}
            onClick={onApplyCrop}
            type="button"
          >
            <Check aria-hidden="true" size={18} />
            <span>자르기 완료</span>
          </button>
        </div>
      </section>
    );
  }

  return (
    <section aria-label="편집 도구" className={styles.toolbarSurface}>
      {/* 화면 배율 상태는 canvas가 소유해, 여기에는 portal 대상만 둔다. */}
      <div
        className={styles.zoomSlot}
        data-toolbar-zone="zoom"
        ref={onZoomSlotChange}
      />
      <div className={styles.toolbarCenterGroups} data-toolbar-zone="center">
        {/* Chrome 75는 fieldset을 flex로 배치하지 못해 role="group"을 쓴다. */}
        <div
          aria-label="크기 도구"
          className={styles.toolGroup}
          data-tool-group="scale"
          role="group"
        >
          <span className={styles.popoverAnchor} ref={scaleAnchorRef}>
            <button
              aria-expanded={openPopover === "scale"}
              aria-label="크기"
              aria-pressed={openPopover === "scale"}
              className={`${styles.toolButton} ${styles.textToolButton} ${
                openPopover === "scale" ? styles.activeToolButton : ""
              }`}
              disabled={controlsDisabled}
              onClick={() => openTransformPopover("scale")}
              title="크기"
              type="button"
            >
              <ImageUpscale aria-hidden="true" size={18} />
              <span>크기</span>
            </button>
            {openPopover === "scale" && sizeDraft ? (
              <TransformPopover onClose={() => openTransformPopover("scale")}>
                <div className={styles.scaleGrid}>
                  <div
                    className={styles.scaleSizeRow}
                    data-testid="scale-size-row"
                  >
                    <UnitInput
                      ariaLabel="너비(px)"
                      onInput={(event) => updateScaleDraft("width", event)}
                      onFocus={selectInputValue}
                      unit="px"
                      value={sizeDraft.width}
                    />
                    <span className={styles.multiplySign}>×</span>
                    <UnitInput
                      ariaLabel="높이(px)"
                      onInput={(event) => updateScaleDraft("height", event)}
                      onFocus={selectInputValue}
                      unit="px"
                      value={sizeDraft.height}
                    />
                  </div>
                  <UnitInput
                    ariaLabel="비율(%)"
                    onInput={(event) => updateScaleDraft("percent", event)}
                    onFocus={selectInputValue}
                    unit="%"
                    value={sizeDraft.scalePercent}
                  />
                </div>
              </TransformPopover>
            ) : null}
          </span>
        </div>

        <div
          aria-label="회전 도구"
          className={styles.toolGroup}
          data-tool-group="rotate"
          role="group"
        >
          <button
            aria-label="왼쪽으로 회전"
            className={styles.toolButton}
            disabled={controlsDisabled}
            onClick={onRotateLeft}
            title="왼쪽으로 회전"
            type="button"
          >
            <RotateCcw aria-hidden="true" size={18} />
            <span className={styles.toolCaption}>왼쪽</span>
          </button>
          <span className={styles.popoverAnchor} ref={rotateAnchorRef}>
            <button
              aria-expanded={openPopover === "rotate"}
              aria-label="각도 조절"
              aria-pressed={openPopover === "rotate"}
              className={`${styles.toolButton} ${
                openPopover === "rotate" ? styles.activeToolButton : ""
              }`}
              disabled={controlsDisabled}
              onClick={() => openTransformPopover("rotate")}
              title="각도 조절"
              type="button"
            >
              <span className={styles.angleValue}>{angle}°</span>
              <span className={styles.toolCaption}>각도</span>
            </button>
            {openPopover === "rotate" && currentTransform ? (
              <TransformPopover onClose={() => openTransformPopover("rotate")}>
                <div className={styles.rotateGrid}>
                  <input
                    aria-label="회전 각도 슬라이더"
                    className={styles.angleSlider}
                    max={180}
                    min={-180}
                    onInput={previewAngle}
                    step={1}
                    type="range"
                    value={getSliderValue(angleDraft, currentTransform.angle)}
                  />
                  <UnitInput
                    ariaLabel="회전 각도"
                    inputType="text"
                    onInput={updateAngleDraft}
                    onFocus={selectInputValue}
                    unit="°"
                    value={angleDraft}
                  />
                </div>
              </TransformPopover>
            ) : null}
          </span>
          <button
            aria-label="오른쪽으로 회전"
            className={styles.toolButton}
            disabled={controlsDisabled}
            onClick={onRotateRight}
            title="오른쪽으로 회전"
            type="button"
          >
            <RotateCw aria-hidden="true" size={18} />
            <span className={styles.toolCaption}>오른쪽</span>
          </button>
        </div>

        <div
          aria-label="반전 도구"
          className={styles.toolGroup}
          data-tool-group="flip"
          role="group"
        >
          <button
            aria-label="좌우 반전"
            className={styles.toolButton}
            disabled={controlsDisabled}
            onClick={onFlipX}
            title="좌우 반전"
            type="button"
          >
            <FlipHorizontal aria-hidden="true" size={18} />
            <span className={styles.toolCaption}>좌우</span>
          </button>
          <button
            aria-label="상하 반전"
            className={styles.toolButton}
            disabled={controlsDisabled}
            onClick={onFlipY}
            title="상하 반전"
            type="button"
          >
            <FlipVertical aria-hidden="true" size={18} />
            <span className={styles.toolCaption}>상하</span>
          </button>
        </div>

        <div
          aria-label="자르기 도구"
          className={styles.toolGroup}
          data-tool-group="crop"
          role="group"
        >
          <button
            aria-label="자르기"
            className={`${styles.toolButton} ${styles.textToolButton}`}
            disabled={controlsDisabled}
            onClick={onEnterCrop}
            title="자르기"
            type="button"
          >
            <Crop aria-hidden="true" size={18} />
            <span>자르기</span>
          </button>
        </div>
      </div>
      <button
        aria-label="원래대로"
        className={styles.resetButton}
        disabled={controlsDisabled || !canReset}
        onClick={onReset}
        type="button"
      >
        원래대로
      </button>
    </section>
  );
}

/**
 * scale/rotate 입력 패널. 좁은 화면에서는 하단 바 윗줄을 대신하므로 닫기 버튼을 노출한다.
 */
function TransformPopover({
  children,
  onClose,
}: {
  children: ReactNode;
  onClose(): void;
}) {
  return (
    <div className={styles.transformPopover} role="dialog">
      {children}
      <button
        aria-label="닫기"
        className={styles.popoverCloseButton}
        onClick={onClose}
        type="button"
      >
        닫기
      </button>
    </div>
  );
}

function UnitInput({
  ariaLabel,
  inputType = "number",
  onInput,
  onFocus,
  unit,
  value,
}: {
  ariaLabel: string;
  inputType?: "number" | "text";
  onInput: (event: FormEvent<HTMLInputElement>) => void;
  onFocus: (event: FocusEvent<HTMLInputElement>) => void;
  unit: string;
  value: number | string;
}) {
  return (
    <label className={styles.unitInputWrap}>
      <input
        aria-label={ariaLabel}
        className={styles.transformInput}
        onChange={onInput}
        onInput={onInput}
        onFocus={onFocus}
        type={inputType}
        value={value}
      />
      <span className={styles.unitSuffix} data-unit={unit}>
        {unit}
      </span>
    </label>
  );
}
