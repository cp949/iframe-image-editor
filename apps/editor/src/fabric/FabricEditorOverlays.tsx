import { ChevronDown, Maximize2, ZoomIn, ZoomOut } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { CropAspectRatio, EditorMode } from "../state/editorState";
import styles from "./FabricEditorCanvas.module.css";
import type { LastCropApplySnapshot } from "./fabricCropDebug";
import type { Rect, Size } from "./fabricGeometry";
import type {
  ActiveImageDebugProbe,
  ActiveImageRawProbe,
} from "./useFabricObjectProbes";

// crop ratio overlay 옵션 타입.
// 첫 항목은 항상 synthetic Free(`key === null`)이고, 그 뒤로 host configurable 비율이 온다.
type CropRatioOption = { key: string | null; label: string };

type ImageTransformProbe = {
  angle: number;
  flipX: boolean;
  flipY: boolean;
  scaleX: number;
  scaleY: number;
};

type OverlayPosition = {
  left: number;
  top: number;
};

type FabricEditorOverlaysProps = {
  activeImageProbe: Rect | null;
  activeImageDebugProbe: ActiveImageDebugProbe | null;
  activeImageRawProbe: ActiveImageRawProbe | null;
  activeImageTransform: ImageTransformProbe | null;
  cropRectProbe: Rect | null;
  mode: EditorMode;
  activeImageOverlaySize: Size | null;
  cropOverlaySize: Size | null;
  cropSizeOverlayPosition: OverlayPosition | null;
  displayZoom: number | null;
  cropAspectRatios: readonly CropAspectRatio[];
  selectedCropAspectRatioKey: string | null;
  isCropRatioOverlayDisabled: boolean;
  // SVG zoom crop 회귀 진단용 test-only 스냅샷.
  // 일반 사용자 흐름에서는 hidden span 으로만 직렬화돼 layout/accessibility 에 영향이 없으며,
  // e2e 측정 spec 이 read 한다.
  lastCropApplySnapshot: LastCropApplySnapshot | null;
  onDisplayZoomFit?: () => void;
  onDisplayZoomIn?: () => void;
  onDisplayZoomOut?: () => void;
  onSelectCropRatio(key: string | null): void;
};

/**
 * Fabric canvas 위에 얹는 테스트 probe와 편집 보조 overlay를 렌더링한다.
 */
export function FabricEditorOverlays({
  activeImageProbe,
  activeImageDebugProbe,
  activeImageRawProbe,
  activeImageTransform,
  cropRectProbe,
  mode,
  activeImageOverlaySize,
  cropOverlaySize,
  cropSizeOverlayPosition,
  displayZoom,
  cropAspectRatios,
  selectedCropAspectRatioKey,
  isCropRatioOverlayDisabled,
  lastCropApplySnapshot,
  onDisplayZoomFit,
  onDisplayZoomIn,
  onDisplayZoomOut,
  onSelectCropRatio,
}: FabricEditorOverlaysProps) {
  const [isDisplayZoomControlsOpen, setIsDisplayZoomControlsOpen] =
    useState(false);
  const displayZoomOverlayRef = useRef<HTMLSpanElement>(null);
  // overlay 옵션 목록.
  // 첫 항목은 synthetic Free(`key === null`), 이어서 host configurable 비율이 들어온다.
  // 이 배열은 mode === "crop"일 때만 사용된다.
  const cropRatioOptions: readonly CropRatioOption[] = [
    { key: null, label: "Free" },
    ...cropAspectRatios.map((ratio) => ({ key: ratio.key, label: ratio.key })),
  ];

  useEffect(() => {
    if (!isDisplayZoomControlsOpen) return;

    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (displayZoomOverlayRef.current?.contains(target)) return;
      setIsDisplayZoomControlsOpen(false);
    };

    document.addEventListener("pointerdown", handlePointerDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
    };
  }, [isDisplayZoomControlsOpen]);

  return (
    <>
      {activeImageProbe ? (
        <span
          className={styles.probe}
          data-angle={Math.round(activeImageTransform?.angle ?? 0).toString()}
          data-flip-x={String(activeImageTransform?.flipX ?? false)}
          data-flip-y={String(activeImageTransform?.flipY ?? false)}
          data-object-constructor={
            activeImageDebugProbe?.constructorName ?? "unknown"
          }
          data-object-type={activeImageDebugProbe?.objectType ?? "unknown"}
          data-scale-x={(activeImageTransform?.scaleX ?? 1).toFixed(3)}
          data-scale-y={(activeImageTransform?.scaleY ?? 1).toFixed(3)}
          data-testid="fabric-active-image"
          style={{
            height: activeImageProbe.height,
            left: activeImageProbe.left,
            top: activeImageProbe.top,
            width: activeImageProbe.width,
          }}
        />
      ) : null}
      {cropRectProbe ? (
        <span
          className={styles.probe}
          data-testid="fabric-crop-rect"
          style={{
            height: cropRectProbe.height,
            left: cropRectProbe.left,
            top: cropRectProbe.top,
            width: cropRectProbe.width,
          }}
        />
      ) : null}
      {/* SVG zoom crop 회귀 진단 전용 hidden 표면.
          applyCrop 직전 스냅샷을 JSON 으로 직렬화해 e2e 측정 spec 이 textContent 로 read 한다.
          `.mode` 클래스는 1px×1px + opacity 0 + overflow hidden 이라 layout/visual 에
          영향이 없으며, accessibility tree 노출도 최소화한다. host integration / public
          protocol 에도 영향이 없다. */}
      <span
        aria-hidden="true"
        className={styles.mode}
        data-testid="fabric-last-crop-apply-snapshot"
      >
        {lastCropApplySnapshot ? JSON.stringify(lastCropApplySnapshot) : ""}
      </span>
      {/* SVG zoom crop 회귀 진단 전용 fabric raw probe.
          fabric Group / clipPath / children 위치를 e2e 측정 spec 이 직접 read
          해서 group bbox 어긋남 가설을 수치로 분리한다. layout/accessibility/
          public protocol 에는 영향 없는 hidden span. */}
      <span
        aria-hidden="true"
        className={styles.mode}
        data-testid="fabric-active-image-raw-probe"
      >
        {activeImageRawProbe ? JSON.stringify(activeImageRawProbe) : ""}
      </span>
      <span className={styles.mode} data-testid="fabric-mode">
        {mode}
      </span>
      {mode === "edit" && displayZoom ? (
        // display zoom controls.
        // viewport 좌상단 chip은 표시 배율을 보여주면서 모바일 사용자가
        // wheel 없이도 viewport zoom을 조절할 수 있는 진입점이 된다.
        <span className={styles.displayZoomOverlay} ref={displayZoomOverlayRef}>
          <button
            aria-expanded={isDisplayZoomControlsOpen}
            aria-label="Display zoom"
            className={styles.displayZoomButton}
            data-testid="fabric-display-zoom-button"
            onClick={() => setIsDisplayZoomControlsOpen((isOpen) => !isOpen)}
            type="button"
          >
            {Math.round(displayZoom * 100)}%
            <ChevronDown
              aria-hidden="true"
              className={styles.displayZoomChevron}
              data-testid="fabric-display-zoom-chevron"
              size={14}
            />
          </button>
          {isDisplayZoomControlsOpen ? (
            <span
              className={styles.displayZoomControls}
              data-placement="below"
              data-testid="fabric-display-zoom-controls"
            >
              <button
                aria-label="Zoom in"
                className={styles.displayZoomControlButton}
                data-testid="fabric-display-zoom-in"
                disabled={!onDisplayZoomIn}
                onClick={onDisplayZoomIn}
                title="Zoom in"
                type="button"
              >
                <ZoomIn aria-hidden="true" size={16} />
              </button>
              <button
                aria-label="Zoom out"
                className={styles.displayZoomControlButton}
                data-testid="fabric-display-zoom-out"
                disabled={!onDisplayZoomOut}
                onClick={onDisplayZoomOut}
                title="Zoom out"
                type="button"
              >
                <ZoomOut aria-hidden="true" size={16} />
              </button>
              <button
                aria-label="Fit display zoom"
                className={styles.displayZoomControlButton}
                data-testid="fabric-display-zoom-fit"
                disabled={!onDisplayZoomFit}
                onClick={onDisplayZoomFit}
                title="Fit display zoom"
                type="button"
              >
                <Maximize2 aria-hidden="true" size={16} />
              </button>
            </span>
          ) : null}
        </span>
      ) : null}
      {mode === "edit" && activeImageOverlaySize ? (
        // image size overlay.
        // viewport 우상단에 떠 있는 비간섭 텍스트 panel. edit 모드에서만 렌더되며
        // 표시값은 fabric 좌표계 bounds 정수화 결과라 wheel zoom/viewport resize
        // 로는 변하지 않는다. `pointer-events: none`으로 canvas/toolbar 조작을
        // 가로채지 않는다.
        <span
          className={styles.imageSizeOverlay}
          data-testid="fabric-image-size-overlay"
        >
          {activeImageOverlaySize.width} × {activeImageOverlaySize.height}
        </span>
      ) : null}
      {mode === "crop" && cropOverlaySize && cropSizeOverlayPosition ? (
        // crop result overlay.
        // crop 모드에서만 crop rect 상단 근처에 따라붙는 비간섭 텍스트 chip.
        // 표시값은 apply 경로(`getCropInnerBounds → clampRectToBounds →
        // normalizeExportRegion`)와 같은 helper 를 호출해 산출하므로 사용자가
        // Apply crop 후 받게 될 metadata width/height 와 정확히 일치한다.
        // rect 위쪽 공간이 부족하면 rect 안쪽 상단으로 내려와 viewport 밖으로
        // 잘리지 않으며, `pointer-events: none`으로 control 조작을 방해하지 않는다.
        <span
          className={styles.cropSizeOverlay}
          data-testid="fabric-crop-size-overlay"
          style={{
            left: cropSizeOverlayPosition.left,
            top: cropSizeOverlayPosition.top,
          }}
        >
          {cropOverlaySize.width} × {cropOverlaySize.height}
        </span>
      ) : null}
      {mode === "crop" ? (
        // ratio overlay.
        // <fieldset>은 implicit role="group"을 가지므로 crop ratio 묶음을 의미적으로 전달한다.
        // 시각적 border/legend는 CSS에서 제거하고, accessible name은 aria-label로 노출한다.
        <fieldset
          aria-label="Crop ratio"
          className={styles.cropRatioOverlay}
          data-placement="toolbar-popover"
          data-testid="crop-ratio-overlay"
        >
          {cropRatioOptions.map((option) => {
            const isSelected = selectedCropAspectRatioKey === option.key;
            return (
              <button
                aria-pressed={isSelected}
                className={styles.cropRatioButton}
                data-testid={`crop-ratio-option-${option.label}`}
                disabled={isCropRatioOverlayDisabled}
                key={option.label}
                onClick={() => onSelectCropRatio(option.key)}
                type="button"
              >
                {option.label}
              </button>
            );
          })}
        </fieldset>
      ) : null}
    </>
  );
}
