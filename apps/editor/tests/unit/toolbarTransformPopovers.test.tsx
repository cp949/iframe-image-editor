/**
 * edit toolbar의 정밀 scale/rotate popover UI와 입력 적용 타이밍을 검증한다.
 * 단위 suffix, focus 선택, debounce, slider preview 계약을 Toolbar 표면에서 고정한다.
 */

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Toolbar } from "../../src/editor/Toolbar";
import type { FabricTransformSnapshot } from "../../src/fabric/fabricTypes";

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const transform: FabricTransformSnapshot = {
  angle: 15,
  height: 50,
  naturalHeight: 50,
  naturalWidth: 100,
  scalePercent: 100,
  width: 100,
};

/**
 * Toolbar를 실제 DOM에 렌더링하고 popover callback 호출을 관찰한다.
 * 테스트별로 필요한 transform callback만 덮어써서 입력 동작을 검증한다.
 */
function renderToolbar(
  overrides: Partial<React.ComponentProps<typeof Toolbar>> = {},
) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  const props = {
    mode: "edit" as const,
    onApplyCrop: vi.fn(),
    onApplyScale: vi.fn(),
    onApplyAngle: vi.fn(),
    onCancelCrop: vi.fn(),
    onEnterCrop: vi.fn(),
    onFlipX: vi.fn(),
    onFlipY: vi.fn(),
    onReset: vi.fn(),
    onSelectCropRatio: vi.fn(),
    onPreviewAngle: vi.fn(),
    onRotateLeft: vi.fn(),
    onRotateRight: vi.fn(),
    transform,
    ...overrides,
  };

  act(() => {
    root.render(<Toolbar {...props} />);
  });

  return { container, props, root };
}

describe("Toolbar transform popovers", () => {
  let rendered: { container: HTMLDivElement; root: Root } | null = null;

  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.runOnlyPendingTimers();
    vi.useRealTimers();
    if (rendered) {
      act(() => {
        rendered?.root.unmount();
      });
      rendered.container.remove();
      rendered = null;
    }
  });

  it("edit toolbar는 scale, rotate, flip, crop 그룹을 한 줄 중앙 영역에 렌더링한다", () => {
    rendered = renderToolbar();

    const groups = Array.from(
      rendered.container.querySelectorAll<HTMLElement>("[data-tool-group]"),
    ).map((group) => group.dataset.toolGroup);

    expect(groups).toEqual(["scale", "rotate", "flip", "crop"]);
    expect(
      rendered.container
        .querySelector<HTMLElement>("[data-toolbar-zone='center']")
        ?.querySelectorAll("[data-tool-group]"),
    ).toHaveLength(4);
    expect(
      rendered.container.querySelector<HTMLElement>(
        "[data-toolbar-zone='reset']",
      ),
    ).toBe(null);
  });

  it("scale popover는 너비와 높이를 같은 행에 두고 내부 단위 suffix를 표시한다", () => {
    rendered = renderToolbar();

    act(() => {
      rendered?.container
        .querySelector<HTMLButtonElement>('[aria-label="크기"]')
        ?.click();
    });

    expect(
      rendered.container.querySelector("[data-testid='scale-size-row']"),
    ).toBeTruthy();
    expect(
      rendered.container.querySelectorAll("[data-unit='px']"),
    ).toHaveLength(2);
    expect(rendered.container.querySelectorAll("[data-unit='%']")).toHaveLength(
      1,
    );
    expect(
      rendered.container.querySelector("[data-testid='ratio-toggle']"),
    ).toBe(null);
    expect(rendered.container.textContent).not.toContain("auto");
  });

  it("scale input은 focus 때 숫자 전체를 선택하고 debounce 뒤 aspect ratio를 유지해 적용한다", () => {
    const onApplyScale = vi.fn();
    rendered = renderToolbar({ onApplyScale });
    act(() => {
      rendered?.container
        .querySelector<HTMLButtonElement>('[aria-label="크기"]')
        ?.click();
    });
    const widthInput = rendered.container.querySelector<HTMLInputElement>(
      '[aria-label="너비(px)"]',
    );
    expect(widthInput).not.toBeNull();
    if (!widthInput) return;
    const selectSpy = vi.spyOn(widthInput, "select");

    act(() => {
      widthInput.focus();
      widthInput.value = "200";
      widthInput.dispatchEvent(new Event("input", { bubbles: true }));
    });

    expect(selectSpy).toHaveBeenCalledTimes(1);
    expect(onApplyScale).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(250);
    });
    expect(onApplyScale).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(50);
    });
    expect(onApplyScale).toHaveBeenCalledWith({
      height: 100,
      scalePercent: 200,
      width: 200,
    });
  });

  it("rotate slider는 조작 즉시 preview를 호출한다", () => {
    const onApplyAngle = vi.fn();
    const onPreviewAngle = vi.fn();
    rendered = renderToolbar({ onApplyAngle, onPreviewAngle });
    act(() => {
      rendered?.container
        .querySelector<HTMLButtonElement>('[aria-label="각도 조절"]')
        ?.click();
    });
    const slider = rendered.container.querySelector<HTMLInputElement>(
      '[aria-label="회전 각도 슬라이더"]',
    );
    expect(slider).not.toBeNull();
    if (!slider) return;

    act(() => {
      slider.value = "45";
      slider.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(onPreviewAngle).toHaveBeenCalledWith(45);
    expect(onApplyAngle).not.toHaveBeenCalled();
  });

  it("rotate angle input은 debounce 뒤 정규화된 각도를 적용한다", () => {
    const onApplyAngle = vi.fn();
    rendered = renderToolbar({ onApplyAngle });
    act(() => {
      rendered?.container
        .querySelector<HTMLButtonElement>('[aria-label="각도 조절"]')
        ?.click();
    });

    const angleInput = rendered.container.querySelector<HTMLInputElement>(
      '[aria-label="회전 각도"]',
    );
    expect(angleInput).not.toBeNull();
    if (!angleInput) return;
    act(() => {
      angleInput.value = "370";
      angleInput.dispatchEvent(new Event("input", { bubbles: true }));
    });
    act(() => {
      vi.advanceTimersByTime(300);
    });
    expect(onApplyAngle).toHaveBeenCalledWith(10);
  });

  it("popover가 열린 상태에서 바깥을 누르면 popover를 닫는다", () => {
    rendered = renderToolbar();
    act(() => {
      rendered?.container
        .querySelector<HTMLButtonElement>('[aria-label="크기"]')
        ?.click();
    });
    expect(rendered.container.querySelector('[role="dialog"]')).toBeTruthy();

    act(() => {
      document.body.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    });

    expect(rendered.container.querySelector('[role="dialog"]')).toBeNull();
  });

  it("scale과 rotate popover가 열리면 해당 버튼을 pressed 상태로 표시한다", () => {
    rendered = renderToolbar();
    const scaleButton = rendered.container.querySelector<HTMLButtonElement>(
      '[aria-label="크기"]',
    );
    const rotateButton = rendered.container.querySelector<HTMLButtonElement>(
      '[aria-label="각도 조절"]',
    );

    act(() => {
      scaleButton?.click();
    });
    expect(scaleButton?.getAttribute("aria-pressed")).toBe("true");
    expect(rotateButton?.getAttribute("aria-pressed")).toBe("false");

    act(() => {
      rotateButton?.click();
    });
    expect(scaleButton?.getAttribute("aria-pressed")).toBe("false");
    expect(rotateButton?.getAttribute("aria-pressed")).toBe("true");
  });
});
