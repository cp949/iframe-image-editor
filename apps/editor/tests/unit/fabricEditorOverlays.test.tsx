/**
 * Fabric canvas overlay가 edit 모드 보조 정보를 올바르게 렌더링하는지 검증한다.
 * 이미지 크기와 viewport zoom 표시 위치 계약을 컴포넌트 표면에서 고정한다.
 */

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FabricEditorOverlays } from "../../src/fabric/FabricEditorOverlays";

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

/**
 * FabricEditorOverlays를 실제 DOM에 렌더링한다.
 * 배율 조절 UI는 하단 바가 제공하는 자리에 그려지므로, 그 자리 역할의 DOM도 함께 만든다.
 */
function renderOverlays(input?: {
  mode?: "crop" | "edit";
  onDisplayZoomFit?: () => void;
  onDisplayZoomIn?: () => void;
  onDisplayZoomOut?: () => void;
}) {
  const container = document.createElement("div");
  const canvasArea = document.createElement("div");
  const zoomSlot = document.createElement("div");
  container.append(canvasArea, zoomSlot);
  document.body.appendChild(container);
  const root = createRoot(canvasArea);
  // 같은 인스턴스를 유지한 채 mode만 바꿔야 열린 메뉴 상태가 남는 상황을 만들 수 있다.
  const renderMode = (mode: "crop" | "edit") => {
    root.render(
      <FabricEditorOverlays
        activeImageDebugProbe={null}
        activeImageRawProbe={null}
        activeImageOverlaySize={{ height: 335, width: 558 }}
        activeImageProbe={null}
        activeImageTransform={null}
        cropOverlaySize={null}
        cropRectProbe={null}
        cropSizeOverlayPosition={null}
        displayZoom={0.42}
        displayZoomSlot={zoomSlot}
        lastCropApplySnapshot={null}
        mode={mode}
        onDisplayZoomFit={input?.onDisplayZoomFit}
        onDisplayZoomIn={input?.onDisplayZoomIn}
        onDisplayZoomOut={input?.onDisplayZoomOut}
      />,
    );
  };
  act(() => renderMode(input?.mode ?? "edit"));
  return { canvasArea, container, renderMode, root, zoomSlot };
}

/**
 * 배율 chip을 눌러 조절 메뉴를 연 뒤 chip을 돌려준다.
 */
function openZoomMenu(container: HTMLElement): HTMLButtonElement {
  const zoomButton = container.querySelector<HTMLButtonElement>(
    '[data-testid="fabric-display-zoom-button"]',
  );
  if (!zoomButton) throw new Error("화면 배율 버튼이 없다");
  act(() => {
    zoomButton.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
  return zoomButton;
}

/**
 * 지정한 요소에서 Escape를 누른다. 다른 단축키가 이어서 처리할 수 있는지 보도록 event를 돌려준다.
 */
function pressEscape(target: Element): KeyboardEvent {
  const event = new KeyboardEvent("keydown", {
    bubbles: true,
    cancelable: true,
    key: "Escape",
  });
  act(() => {
    target.dispatchEvent(event);
  });
  return event;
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

  it("edit 모드에서 zoom 비율은 하단 바 자리에, 이미지 크기는 canvas 위에 표시한다", () => {
    const view = renderOverlays();
    rendered = view;

    const zoomButton = rendered.container.querySelector(
      '[data-testid="fabric-display-zoom-button"]',
    );
    expect(zoomButton?.textContent).toBe("42%");
    expect(
      zoomButton?.querySelector('[data-testid="fabric-display-zoom-chevron"]'),
    ).not.toBeNull();
    expect(view.zoomSlot.contains(zoomButton)).toBe(true);
    expect(
      view.canvasArea.querySelector('[data-testid="fabric-image-size-overlay"]')
        ?.textContent,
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
    expect(controls?.getAttribute("data-placement")).toBe("above");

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

  it("zoom 조절 메뉴에서 Escape를 누르면 메뉴를 닫고 배율 버튼에 focus를 돌려준다", () => {
    rendered = renderOverlays({ onDisplayZoomIn: vi.fn() });
    const zoomButton = openZoomMenu(rendered.container);
    const zoomInButton = rendered.container.querySelector<HTMLButtonElement>(
      '[data-testid="fabric-display-zoom-in"]',
    );
    zoomInButton?.focus();

    const event = pressEscape(zoomInButton ?? document.body);

    expect(
      rendered.container.querySelector(
        '[data-testid="fabric-display-zoom-controls"]',
      ),
    ).toBeNull();
    expect(document.activeElement).toBe(zoomButton);
    expect(event.defaultPrevented).toBe(true);
  });

  it("메뉴를 연 채 crop 모드에 들어가면 Escape를 가로채지 않는다", () => {
    const view = renderOverlays();
    rendered = view;
    openZoomMenu(view.container);
    act(() => view.renderMode("crop"));

    const event = pressEscape(document.body);

    expect(event.defaultPrevented).toBe(false);
  });
});
