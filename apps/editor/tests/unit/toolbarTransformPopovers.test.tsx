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

  it("편집 도구 탭은 가운데 영역에 모이고 원래대로는 밖에 둔다", () => {
    rendered = renderToolbar();

    const center = rendered.container.querySelector<HTMLElement>(
      "[data-toolbar-zone='center']",
    );

    expect(center?.querySelectorAll("button")).toHaveLength(3);
    expect(center?.querySelector('[aria-label="원래대로"]')).toBeNull();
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
        .querySelector<HTMLButtonElement>('[aria-label="회전"]')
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
        .querySelector<HTMLButtonElement>('[aria-label="회전"]')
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
      '[aria-label="회전"]',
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

  /**
   * 회전 패널을 연 toolbar를 준비한다.
   * angle만 바꿔 다시 렌더링해 canvas 각도가 밖에서 바뀐 상황을 만든다.
   */
  function openRotatePanel() {
    const onApplyAngle = vi.fn();
    rendered = renderToolbar({ angle: 15, onApplyAngle });
    const { container, root, props } = rendered as ReturnType<
      typeof renderToolbar
    >;
    act(() => {
      container
        .querySelector<HTMLButtonElement>('[aria-label="회전"]')
        ?.click();
    });
    const find = (label: string) => {
      const element = container.querySelector<HTMLInputElement>(
        `[aria-label="${label}"]`,
      );
      if (!element) throw new Error(`입력이 없다: ${label}`);
      return element;
    };
    return {
      input: find("회전 각도"),
      slider: find("회전 각도 슬라이더"),
      onApplyAngle,
      changeAngle: (angle: number) => {
        act(() => {
          root.render(<Toolbar {...props} angle={angle} />);
        });
      },
    };
  }

  /**
   * React가 감지하도록 값을 native setter로 바꾸고 input 이벤트를 보낸다.
   */
  function typeValue(element: HTMLInputElement, value: string) {
    act(() => {
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
      )?.set?.call(element, value);
      element.dispatchEvent(new Event("input", { bubbles: true }));
    });
  }

  it("회전 패널이 열린 채 각도가 바뀌면 입력값을 새 각도로 맞춘다", () => {
    const { input, slider, changeAngle } = openRotatePanel();

    changeAngle(105);

    expect(input.value).toBe("105");
    expect(slider.value).toBe("105");
  });

  it("각도를 입력하고 바로 각도가 바뀌면 대기 중인 입력 적용을 버린다", () => {
    const { input, onApplyAngle, changeAngle } = openRotatePanel();
    typeValue(input, "45");

    changeAngle(105);
    act(() => {
      vi.advanceTimersByTime(300);
    });

    expect(onApplyAngle).not.toHaveBeenCalled();
    expect(input.value).toBe("105");
  });

  it("slider를 끄는 중에는 같은 각도가 돌아와도 입력값을 되돌리지 않는다", () => {
    const { input, slider, changeAngle } = openRotatePanel();
    typeValue(slider, "-45");

    changeAngle(315);

    expect(input.value).toBe("-45");
  });

  it("각도를 입력한 뒤 slider를 움직이면 닫을 때 이전 입력값을 다시 적용하지 않는다", () => {
    const { input, slider, onApplyAngle } = openRotatePanel();
    typeValue(input, "45");
    act(() => {
      vi.advanceTimersByTime(300);
    });
    typeValue(slider, "10");
    onApplyAngle.mockClear();

    act(() => {
      document.body.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    });

    expect(onApplyAngle).not.toHaveBeenCalled();
  });

  /**
   * 탭 버튼을 눌러 패널을 열고 탭 버튼과 패널을 다시 읽는 함수를 돌려준다.
   * focus 이동을 확인하는 테스트가 함께 쓴다.
   */
  function openPanel(name: "회전" | "크기") {
    rendered = renderToolbar();
    const { container, props } = rendered as ReturnType<typeof renderToolbar>;
    const trigger = container.querySelector<HTMLButtonElement>(
      `[aria-label="${name}"]`,
    );
    act(() => {
      trigger?.focus();
      trigger?.click();
    });
    return {
      props,
      trigger,
      dialog: () => container.querySelector<HTMLElement>('[role="dialog"]'),
    };
  }

  /**
   * 현재 focus 위치에서 Escape keydown을 보낸다.
   */
  function pressEscape() {
    act(() => {
      document.activeElement?.dispatchEvent(
        new KeyboardEvent("keydown", {
          bubbles: true,
          cancelable: true,
          key: "Escape",
        }),
      );
    });
  }

  it.each([
    ["회전", "회전 설정"],
    ["크기", "크기 설정"],
  ] as const)(
    "%s 패널을 열면 이름 있는 패널로 focus를 옮긴다",
    (name, label) => {
      const { dialog } = openPanel(name);

      expect(dialog()?.getAttribute("aria-label")).toBe(label);
      expect(document.activeElement).toBe(dialog());
    },
  );

  it("Escape를 누르면 입력 중이던 값을 적용하고 패널을 닫은 뒤 탭 버튼으로 돌아간다", () => {
    const { props, trigger, dialog } = openPanel("회전");
    const input = dialog()?.querySelector<HTMLInputElement>(
      '[aria-label="회전 각도"]',
    );
    act(() => input?.focus());
    typeValue(input as HTMLInputElement, "45");

    pressEscape();

    expect(dialog()).toBeNull();
    expect(props.onApplyAngle).toHaveBeenCalledWith(45);
    expect(document.activeElement).toBe(trigger);
  });

  it("닫기 버튼을 누르면 탭 버튼으로 focus가 돌아간다", () => {
    const { trigger, dialog } = openPanel("크기");

    act(() => {
      dialog()
        ?.querySelector<HTMLButtonElement>('[aria-label="닫기"]')
        ?.click();
    });

    expect(dialog()).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it("바깥을 눌러 닫으면 focus를 탭 버튼으로 빼앗지 않는다", () => {
    const { trigger, dialog } = openPanel("회전");

    act(() => {
      document.body.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    });

    expect(dialog()).toBeNull();
    expect(document.activeElement).not.toBe(trigger);
  });

  it("키보드로 자르기에 들어가면 패널을 닫아 돌아왔을 때 다시 열리지 않는다", () => {
    const { props, dialog } = openPanel("회전");
    const { container, root } = rendered as ReturnType<typeof renderToolbar>;

    // 키보드 활성화는 pointerdown 없이 click만 보낸다.
    act(() => {
      container
        .querySelector<HTMLButtonElement>('[aria-label="자르기"]')
        ?.click();
    });
    act(() => root.render(<Toolbar {...props} mode="crop" />));
    act(() => root.render(<Toolbar {...props} mode="edit" />));

    expect(dialog()).toBeNull();
    expect(props.onEnterCrop).toHaveBeenCalledTimes(1);
  });
});
