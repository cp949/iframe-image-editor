import {
  Check,
  Crop,
  FlipHorizontal,
  FlipVertical,
  ImageUpscale,
  RotateCcw,
  RotateCw,
  Settings2,
  X,
} from "lucide-react";
import type { FocusEvent, FormEvent, ReactNode } from "react";
import type {
  FabricScaleTransform,
  FabricTransformSnapshot,
} from "../fabric/fabricTypes";
import type { EditorMode } from "../state/editorState";
import styles from "./EditorShell.module.css";
import { getSliderValue } from "./toolbarTransformMath";
import { useToolbarTransformPopover } from "./useToolbarTransformPopover";

const TRANSFORM_DEBOUNCE_MS = 300;

type ToolbarProps = {
  disabled?: boolean;
  isBusy?: boolean;
  mode: EditorMode;
  transform?: FabricTransformSnapshot | null;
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
    // ratio 선택은 FabricEditorCanvas viewport 내부 overlay button group이 담당한다.
    // footer toolbar는 crop 동작(Cancel crop, Apply crop)만 노출한다.
    // accessible name 을 "Crop actions" 로 두어 사용자가 현재 가능한 핵심 action 묶음을
    //  region 으로 인지하게 하고, Apply/Cancel 의 시각 위계를 data-action-intent 로 공개해
    //  스타일과 별개로 e2e 가 의도(primary/secondary)를 안정적으로 잡을 수 있게 한다.
    return (
      <section
        aria-label="Crop actions"
        className={`${styles.toolbarSurface} ${styles.cropActions}`}
        data-mode="crop"
      >
        <button
          className={`${styles.button} ${styles.cropCancelButton}`}
          data-action-intent="secondary"
          disabled={controlsDisabled}
          onClick={onCancelCrop}
          type="button"
        >
          <X aria-hidden="true" size={18} />
          <span>Cancel crop</span>
        </button>
        <button
          className={`${styles.doneButton} ${styles.cropApplyButton}`}
          data-action-intent="primary"
          disabled={controlsDisabled}
          onClick={onApplyCrop}
          type="button"
        >
          <Check aria-hidden="true" size={18} />
          <span>Apply crop</span>
        </button>
      </section>
    );
  }

  return (
    <section aria-label="Editor tools" className={styles.toolbarSurface}>
      <div className={styles.toolbarCenterGroups} data-toolbar-zone="center">
        <fieldset className={styles.toolGroup} data-tool-group="scale">
          <legend className={styles.toolLegend}>Scale</legend>
          <span className={styles.popoverAnchor} ref={scaleAnchorRef}>
            <button
              aria-expanded={openPopover === "scale"}
              aria-label="Scale"
              aria-pressed={openPopover === "scale"}
              className={`${styles.iconButton} ${
                openPopover === "scale" ? styles.activeIconButton : ""
              }`}
              disabled={controlsDisabled}
              onClick={() => openTransformPopover("scale")}
              title="Scale"
              type="button"
            >
              <ImageUpscale aria-hidden="true" size={18} />
            </button>
            {openPopover === "scale" && sizeDraft ? (
              <TransformPopover>
                <div className={styles.scaleGrid}>
                  <div
                    className={styles.scaleSizeRow}
                    data-testid="scale-size-row"
                  >
                    <UnitInput
                      ariaLabel="Width in pixels"
                      onInput={(event) => updateScaleDraft("width", event)}
                      onFocus={selectInputValue}
                      unit="px"
                      value={sizeDraft.width}
                    />
                    <span className={styles.multiplySign}>×</span>
                    <UnitInput
                      ariaLabel="Height in pixels"
                      onInput={(event) => updateScaleDraft("height", event)}
                      onFocus={selectInputValue}
                      unit="px"
                      value={sizeDraft.height}
                    />
                  </div>
                  <UnitInput
                    ariaLabel="Scale percent"
                    onInput={(event) => updateScaleDraft("percent", event)}
                    onFocus={selectInputValue}
                    unit="%"
                    value={sizeDraft.scalePercent}
                  />
                </div>
              </TransformPopover>
            ) : null}
          </span>
        </fieldset>

        <fieldset className={styles.toolGroup} data-tool-group="rotate">
          <legend className={styles.toolLegend}>Rotate</legend>
          <button
            aria-label="Rotate left"
            className={styles.iconButton}
            disabled={controlsDisabled}
            onClick={onRotateLeft}
            title="Rotate left"
            type="button"
          >
            <RotateCcw aria-hidden="true" size={18} />
          </button>
          <span className={styles.popoverAnchor} ref={rotateAnchorRef}>
            <button
              aria-expanded={openPopover === "rotate"}
              aria-label="Rotate"
              aria-pressed={openPopover === "rotate"}
              className={`${styles.iconButton} ${
                openPopover === "rotate" ? styles.activeIconButton : ""
              }`}
              disabled={controlsDisabled}
              onClick={() => openTransformPopover("rotate")}
              title="Rotate"
              type="button"
            >
              <Settings2 aria-hidden="true" size={18} />
            </button>
            {openPopover === "rotate" && currentTransform ? (
              <TransformPopover>
                <div className={styles.rotateGrid}>
                  <input
                    aria-label="Rotation angle slider"
                    className={styles.angleSlider}
                    max={180}
                    min={-180}
                    onInput={previewAngle}
                    step={1}
                    type="range"
                    value={getSliderValue(angleDraft, currentTransform.angle)}
                  />
                  <UnitInput
                    ariaLabel="Rotation angle"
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
            aria-label="Rotate right"
            className={styles.iconButton}
            disabled={controlsDisabled}
            onClick={onRotateRight}
            title="Rotate right"
            type="button"
          >
            <RotateCw aria-hidden="true" size={18} />
          </button>
        </fieldset>

        <fieldset className={styles.toolGroup} data-tool-group="flip">
          <legend className={styles.toolLegend}>Flip</legend>
          <button
            aria-label="Flip horizontally"
            className={styles.iconButton}
            disabled={controlsDisabled}
            onClick={onFlipX}
            title="Flip horizontally"
            type="button"
          >
            <FlipHorizontal aria-hidden="true" size={18} />
          </button>
          <button
            aria-label="Flip vertically"
            className={styles.iconButton}
            disabled={controlsDisabled}
            onClick={onFlipY}
            title="Flip vertically"
            type="button"
          >
            <FlipVertical aria-hidden="true" size={18} />
          </button>
        </fieldset>

        <fieldset className={styles.toolGroup} data-tool-group="crop">
          <legend className={styles.toolLegend}>Crop</legend>
          <button
            aria-label="Crop"
            className={styles.iconButton}
            disabled={controlsDisabled}
            onClick={onEnterCrop}
            title="Crop"
            type="button"
          >
            <Crop aria-hidden="true" size={18} />
          </button>
        </fieldset>
      </div>
    </section>
  );
}

function TransformPopover({ children }: { children: ReactNode }) {
  return (
    <div className={styles.transformPopover} role="dialog">
      {children}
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
