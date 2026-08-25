/**
 * Fabric canvas overlay가 edit 모드 보조 정보를 올바르게 렌더링하는지 검증한다.
 * 이미지 크기와 viewport zoom 표시 위치 계약을 컴포넌트 표면에서 고정한다.
 */

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FabricEditorOverlays } from "../../src/fabric/FabricEditorOverlays";
import type { CropAspectRatio } from "../../src/state/editorState";

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

/**
 * FabricEditorOverlays를 실제 DOM에 렌더링한다.
 * 테스트는 props를 최소 surface로 고정해 overlay 텍스트만 검증한다.
 */
function renderOverlays(input?: {
  cropAspectRatios?: readonly CropAspectRatio[];
  isCropRatioOverlayDisabled?: boolean;
  mode?: "crop" | "edit";
  onDisplayZoomFit?: () => void;
  onDisplayZoomIn?: () => void;
  onDisplayZoomOut?: () => void;
  onSelectCropRatio?: (key: string | null) => void;
  selectedCropAspectRatioKey?: string | null;
}) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(
      <FabricEditorOverlays
        activeImageDebugProbe={null}
        activeImageRawProbe={null}
        activeImageOverlaySize={{ height: 335, width: 558 }}
        activeImageProbe={null}
        activeImageTransform={null}
        cropAspectRatios={input?.cropAspectRatios ?? []}
        cropOverlaySize={null}
        cropRectProbe={null}
        cropSizeOverlayPosition={null}
        displayZoom={0.42}
        isCropRatioOverlayDisabled={input?.isCropRatioOverlayDisabled ?? false}
        lastCropApplySnapshot={null}
        mode={input?.mode ?? "edit"}
        onDisplayZoomFit={input?.onDisplayZoomFit}
        onDisplayZoomIn={input?.onDisplayZoomIn}
        onDisplayZoomOut={input?.onDisplayZoomOut}
        onSelectCropRatio={input?.onSelectCropRatio ?? (() => undefined)}
        selectedCropAspectRatioKey={input?.selectedCropAspectRatioKey ?? null}
      />,
    );
  });
  return { container, root };
}

describe("FabricEditorOverlays", () => {
  let rendered: { container: HTMLDivElement; root: Root } | null = null;

  afterEach(() => {
    if (rendered) {
      act(() => {
        rendered?.root.unmount();
      });
      rendered.container.remove();
      rendered = null;
    }
  });

  it("edit 모드에서 좌측 상단에는 zoom 비율을, 우측 상단에는 이미지 크기를 표시한다", () => {
    rendered = renderOverlays();

    const zoomButton = rendered.container.querySelector(
      '[data-testid="fabric-display-zoom-button"]',
    );
    expect(zoomButton?.textContent).toBe("42%");
    expect(
      zoomButton?.querySelector('[data-testid="fabric-display-zoom-chevron"]'),
    ).not.toBeNull();
    expect(
      rendered.container.querySelector(
        '[data-testid="fabric-image-size-overlay"]',
      )?.textContent,
    ).toBe("558 × 335");
  });

  it("zoom 비율 버튼을 누르면 표시 배율 조절 메뉴가 열리고 각 명령을 호출한다", () => {
    const onDisplayZoomFit = vi.fn();
    const onDisplayZoomIn = vi.fn();
    const onDisplayZoomOut = vi.fn();
    rendered = renderOverlays({
      onDisplayZoomFit,
      onDisplayZoomIn,
      onDisplayZoomOut,
    });

    const zoomButton = rendered.container.querySelector<HTMLButtonElement>(
      '[data-testid="fabric-display-zoom-button"]',
    );
    expect(zoomButton).not.toBeNull();
    act(() => {
      zoomButton?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });

    const controls = rendered.container.querySelector(
      '[data-testid="fabric-display-zoom-controls"]',
    );
    expect(controls).not.toBeNull();
    expect(controls?.getAttribute("data-placement")).toBe("below");

    const zoomInButton = rendered.container.querySelector<HTMLButtonElement>(
      '[data-testid="fabric-display-zoom-in"]',
    );
    const zoomOutButton = rendered.container.querySelector<HTMLButtonElement>(
      '[data-testid="fabric-display-zoom-out"]',
    );
    const zoomFitButton = rendered.container.querySelector<HTMLButtonElement>(
      '[data-testid="fabric-display-zoom-fit"]',
    );

    act(() => {
      zoomInButton?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      zoomOutButton?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      zoomFitButton?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });

    expect(onDisplayZoomIn).toHaveBeenCalledTimes(1);
    expect(onDisplayZoomOut).toHaveBeenCalledTimes(1);
    expect(onDisplayZoomFit).toHaveBeenCalledTimes(1);
  });

  it("zoom 조절 메뉴가 열린 뒤 바닥을 누르면 메뉴를 닫는다", () => {
    rendered = renderOverlays();

    const zoomButton = rendered.container.querySelector<HTMLButtonElement>(
      '[data-testid="fabric-display-zoom-button"]',
    );
    act(() => {
      zoomButton?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    expect(
      rendered.container.querySelector(
        '[data-testid="fabric-display-zoom-controls"]',
      ),
    ).not.toBeNull();

    act(() => {
      document.body.dispatchEvent(
        new PointerEvent("pointerdown", { bubbles: true }),
      );
    });

    expect(
      rendered.container.querySelector(
        '[data-testid="fabric-display-zoom-controls"]',
      ),
    ).toBeNull();
  });

  it("crop 모드 ratio overlay는 toolbar popover 배치 계약과 선택 상태를 유지한다", () => {
    const onSelectCropRatio = vi.fn();
    rendered = renderOverlays({
      cropAspectRatios: [
        { key: "1:1", ratio: 1 },
        { key: "16:9", ratio: 16 / 9 },
      ],
      mode: "crop",
      onSelectCropRatio,
      selectedCropAspectRatioKey: "16:9",
    });

    const overlay = rendered.container.querySelector(
      '[data-testid="crop-ratio-overlay"]',
    );
    expect(overlay?.getAttribute("aria-label")).toBe("Crop ratio");
    expect(overlay?.getAttribute("data-placement")).toBe("toolbar-popover");

    const freeButton = rendered.container.querySelector<HTMLButtonElement>(
      '[data-testid="crop-ratio-option-Free"]',
    );
    const squareButton = rendered.container.querySelector<HTMLButtonElement>(
      '[data-testid="crop-ratio-option-1:1"]',
    );
    const wideButton = rendered.container.querySelector<HTMLButtonElement>(
      '[data-testid="crop-ratio-option-16:9"]',
    );

    expect(freeButton?.getAttribute("aria-pressed")).toBe("false");
    expect(squareButton?.getAttribute("aria-pressed")).toBe("false");
    expect(wideButton?.getAttribute("aria-pressed")).toBe("true");

    act(() => {
      squareButton?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });

    expect(onSelectCropRatio).toHaveBeenCalledWith("1:1");
  });

  it("crop 모드 ratio overlay가 비활성화되면 모든 비율 버튼을 누를 수 없다", () => {
    rendered = renderOverlays({
      cropAspectRatios: [
        { key: "3:4", ratio: 3 / 4 },
        { key: "4:3", ratio: 4 / 3 },
      ],
      isCropRatioOverlayDisabled: true,
      mode: "crop",
    });

    const buttons = rendered.container.querySelectorAll<HTMLButtonElement>(
      '[data-testid^="crop-ratio-option-"]',
    );

    expect(buttons).toHaveLength(3);
    for (const button of buttons) {
      expect(button.disabled).toBe(true);
    }
  });
});
