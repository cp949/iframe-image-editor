import { ChevronDown, Maximize2, ZoomIn, ZoomOut } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { isDiagnosticsEnabled } from "../config/diagnostics";
import type { EditorMode } from "../state/editorState";
import styles from "./FabricEditorCanvas.module.css";
import type { LastCropApplySnapshot } from "./fabricCropDebug";
import type { Rect, Size } from "./fabricGeometry";
import type {
  ActiveImageDebugProbe,
  ActiveImageRawProbe,
} from "./useFabricObjectProbes";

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
  // 하단 바가 제공하는 화면 배율 UI 자리. 바가 그려지기 전에는 null이다.
  displayZoomSlot: HTMLElement | null;
  // SVG zoom crop 회귀 진단용 test-only 스냅샷.
  // 일반 사용자 흐름에서는 hidden span 으로만 직렬화돼 layout/accessibility 에 영향이 없으며,
  // e2e 측정 spec 이 read 한다.
  lastCropApplySnapshot: LastCropApplySnapshot | null;
  onDisplayZoomFit?: () => void;
  onDisplayZoomIn?: () => void;
  onDisplayZoomOut?: () => void;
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
  displayZoomSlot,
  lastCropApplySnapshot,
  onDisplayZoomFit,
  onDisplayZoomIn,
  onDisplayZoomOut,
}: FabricEditorOverlaysProps) {
  const [isDisplayZoomControlsOpen, setIsDisplayZoomControlsOpen] =
    useState(false);
  const displayZoomOverlayRef = useRef<HTMLSpanElement>(null);
  const displayZoomButtonRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    // crop 모드에서는 메뉴가 안 보이므로 Escape를 자르기 취소에 남긴다.
    if (!isDisplayZoomControlsOpen || mode !== "edit") return;

    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (displayZoomOverlayRef.current?.contains(target)) return;
      setIsDisplayZoomControlsOpen(false);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      event.preventDefault();
      setIsDisplayZoomControlsOpen(false);
      // 메뉴 안에서 닫으면 focus가 문서 처음으로 떨어지므로 연 버튼에 돌려준다.
      displayZoomButtonRef.current?.focus();
    };

    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [isDisplayZoomControlsOpen, mode]);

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
          e2e 측정 spec이 applyCrop 직전 스냅샷과 fabric raw probe를 textContent로 읽는다.
          production 빌드에서는 만들지 않는다. */}
      {isDiagnosticsEnabled() ? (
        <>
          <span
            aria-hidden="true"
            className={styles.mode}
            data-testid="fabric-last-crop-apply-snapshot"
          >
            {lastCropApplySnapshot ? JSON.stringify(lastCropApplySnapshot) : ""}
          </span>
          <span
            aria-hidden="true"
            className={styles.mode}
            data-testid="fabric-active-image-raw-probe"
          >
            {activeImageRawProbe ? JSON.stringify(activeImageRawProbe) : ""}
          </span>
        </>
      ) : null}
      <span
        aria-hidden="true"
        className={styles.mode}
        data-testid="fabric-mode"
      >
        {mode}
      </span>
      {mode === "edit" && displayZoom && displayZoomSlot
        ? createPortal(
            // display zoom controls.
            // 하단 바의 chip은 표시 배율을 보여주면서 모바일 사용자가
            // wheel 없이도 viewport zoom을 조절할 수 있는 진입점이 된다.
            <span
              className={styles.displayZoomOverlay}
              ref={displayZoomOverlayRef}
            >
              <button
                aria-expanded={isDisplayZoomControlsOpen}
                aria-label="화면 배율"
                className={styles.displayZoomButton}
                data-testid="fabric-display-zoom-button"
                ref={displayZoomButtonRef}
                onClick={() =>
                  setIsDisplayZoomControlsOpen((isOpen) => !isOpen)
                }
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
                  data-placement="above"
                  data-testid="fabric-display-zoom-controls"
                >
                  <button
                    aria-label="확대"
                    className={styles.displayZoomControlButton}
                    data-testid="fabric-display-zoom-in"
                    disabled={!onDisplayZoomIn}
                    onClick={onDisplayZoomIn}
                    title="확대"
                    type="button"
                  >
                    <ZoomIn aria-hidden="true" size={16} />
                  </button>
                  <button
                    aria-label="축소"
                    className={styles.displayZoomControlButton}
                    data-testid="fabric-display-zoom-out"
                    disabled={!onDisplayZoomOut}
                    onClick={onDisplayZoomOut}
                    title="축소"
                    type="button"
                  >
                    <ZoomOut aria-hidden="true" size={16} />
                  </button>
                  <button
                    aria-label="화면에 맞춤"
                    className={styles.displayZoomControlButton}
                    data-testid="fabric-display-zoom-fit"
                    disabled={!onDisplayZoomFit}
                    onClick={onDisplayZoomFit}
                    title="화면에 맞춤"
                    type="button"
                  >
                    <Maximize2 aria-hidden="true" size={16} />
                  </button>
                </span>
              ) : null}
            </span>,
            displayZoomSlot,
          )
        : null}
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
    </>
  );
}
