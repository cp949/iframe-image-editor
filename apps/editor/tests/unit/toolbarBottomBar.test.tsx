/**
 * 하단 편집 바의 구성과 상태 표시를 검증한다.
 * 도구 탭 구성과 현재 값, 회전 패널, 원래대로 버튼, 배율 자리, crop 비율 선택과 자유 비율 숨김, 입력 패널 닫기를 Toolbar 표면에서 고정한다.
 */

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Toolbar } from "../../src/editor/Toolbar";

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let rendered: { container: HTMLDivElement; root: Root } | null = null;

/**
 * 하단 바를 실제 DOM에 렌더링한다.
 * 각 테스트는 확인할 상태와 callback만 덮어쓴다.
 */
function renderToolbar(
  overrides: Partial<React.ComponentProps<typeof Toolbar>> = {},
) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  const props: React.ComponentProps<typeof Toolbar> = {
    mode: "edit",
    onApplyCrop: vi.fn(),
    onCancelCrop: vi.fn(),
    onEnterCrop: vi.fn(),
    onFlipX: vi.fn(),
    onFlipY: vi.fn(),
    onReset: vi.fn(),
    onRotateLeft: vi.fn(),
    onRotateRight: vi.fn(),
    onSelectCropRatio: vi.fn(),
    transform: {
      angle: 0,
      height: 50,
      naturalHeight: 50,
      naturalWidth: 100,
      scalePercent: 100,
      width: 100,
    },
    ...overrides,
  };
  act(() => {
    root.render(<Toolbar {...props} />);
  });
  rendered = { container, root };
  return container;
}

/**
 * accessible name(aria-label)이 일치하는 버튼을 찾는다.
 * 없으면 테스트를 즉시 실패시킨다.
 */
function getButton(container: HTMLElement, label: string) {
  const button = container.querySelector<HTMLButtonElement>(
    `button[aria-label="${label}"]`,
  );
  if (!button) throw new Error(`버튼이 없다: ${label}`);
  return button;
}

afterEach(() => {
  if (!rendered) return;
  const { container, root } = rendered;
  act(() => root.unmount());
  container.remove();
  rendered = null;
});

describe("하단 편집 바", () => {
  it("편집 모드 하단 바는 자르기, 회전, 크기 탭 세 개만 보여준다", () => {
    const container = renderToolbar();

    const tools = container.querySelectorAll(
      '[role="toolbar"][aria-label="편집 도구"] button',
    );
    expect(
      Array.from(tools, (button) => button.getAttribute("aria-label")),
    ).toEqual(["자르기", "회전", "크기"]);
  });

  it("회전 탭과 크기 탭은 현재 값을 함께 보여준다", () => {
    const container = renderToolbar({ angle: -90, scalePercent: 150 });

    expect(getButton(container, "회전").textContent).toBe("회전-90°");
    expect(getButton(container, "크기").textContent).toBe("크기150%");
  });

  it("회전 탭을 누르기 전에는 90도 회전과 반전 버튼이 없다", () => {
    const container = renderToolbar();

    for (const label of [
      "왼쪽으로 회전",
      "오른쪽으로 회전",
      "좌우 반전",
      "상하 반전",
    ]) {
      expect(container.querySelector(`[aria-label="${label}"]`)).toBeNull();
    }
  });

  it("회전 패널은 90도 회전, 반전 버튼과 각도 입력을 함께 보여준다", () => {
    const container = renderToolbar();

    act(() => getButton(container, "회전").click());

    const panel = container.querySelector('[role="dialog"]');
    for (const label of [
      "왼쪽으로 회전",
      "오른쪽으로 회전",
      "좌우 반전",
      "상하 반전",
      "회전 각도 슬라이더",
      "회전 각도",
    ]) {
      expect(panel?.querySelector(`[aria-label="${label}"]`)).not.toBeNull();
    }
  });

  it("회전 패널 안에서 90도 회전을 눌러도 패널이 닫히지 않는다", () => {
    const onRotateRight = vi.fn();
    const container = renderToolbar({ onRotateRight });
    act(() => getButton(container, "회전").click());

    const rotateRight = getButton(container, "오른쪽으로 회전");
    act(() => {
      rotateRight.dispatchEvent(new Event("pointerdown", { bubbles: true }));
      rotateRight.click();
    });

    expect(onRotateRight).toHaveBeenCalledTimes(1);
    expect(container.querySelector('[role="dialog"]')).not.toBeNull();
  });

  it("변경이 없으면 원래대로 버튼을 누를 수 없다", () => {
    const container = renderToolbar({ canReset: false });

    expect(getButton(container, "원래대로").disabled).toBe(true);
  });

  it("변경이 있으면 원래대로 버튼이 초기화를 요청한다", () => {
    const onReset = vi.fn();
    const container = renderToolbar({ canReset: true, onReset });

    act(() => getButton(container, "원래대로").click());

    expect(onReset).toHaveBeenCalledTimes(1);
  });

  it("편집 모드에서는 화면 배율을 넣을 자리를 알려준다", () => {
    const onZoomSlotChange = vi.fn();
    const container = renderToolbar({ onZoomSlotChange });

    expect(onZoomSlotChange).toHaveBeenLastCalledWith(
      container.querySelector("[data-toolbar-zone='zoom']"),
    );
  });

  it("자르기 모드는 비율 선택과 취소, 자르기 적용을 한 영역에 둔다", () => {
    const container = renderToolbar({
      mode: "crop",
      cropAspectRatios: [
        { key: "1:1", ratio: 1 },
        { key: "16:9", ratio: 16 / 9 },
      ],
      selectedCropAspectRatioKey: "16:9",
    });

    const bar = container.querySelector('[aria-label="자르기 작업"]');
    const ratios = bar?.querySelector('[aria-label="자르기 비율"]');
    expect(ratios?.textContent).toBe("자유1:116:9");
    expect(
      ratios
        ?.querySelector('[data-testid="crop-ratio-option-16:9"]')
        ?.getAttribute("aria-pressed"),
    ).toBe("true");
    expect(
      ratios
        ?.querySelector('[data-testid="crop-ratio-option-Free"]')
        ?.getAttribute("aria-pressed"),
    ).toBe("false");
    expect(
      Array.from(
        bar?.querySelectorAll("[data-action-intent]") ?? [],
        (button) => button.textContent,
      ),
    ).toEqual(["취소", "자르기 적용"]);
  });

  it("비율 버튼을 누르면 선택한 비율 key를 전달하고 자유는 null을 전달한다", () => {
    const onSelectCropRatio = vi.fn();
    const container = renderToolbar({
      mode: "crop",
      cropAspectRatios: [{ key: "1:1", ratio: 1 }],
      onSelectCropRatio,
    });

    act(() => {
      container
        .querySelector<HTMLButtonElement>(
          '[data-testid="crop-ratio-option-1:1"]',
        )
        ?.click();
      container
        .querySelector<HTMLButtonElement>(
          '[data-testid="crop-ratio-option-Free"]',
        )
        ?.click();
    });

    expect(onSelectCropRatio.mock.calls).toEqual([["1:1"], [null]]);
  });

  it("자유 비율이 막히면 지정한 비율만 표시한다", () => {
    const container = renderToolbar({
      mode: "crop",
      cropAllowFree: false,
      cropAspectRatios: [
        { key: "4:3", ratio: 4 / 3 },
        { key: "16:9", ratio: 16 / 9 },
      ],
      selectedCropAspectRatioKey: "4:3",
    });

    const ratios = container.querySelector('[aria-label="자르기 비율"]');
    expect(ratios?.textContent).toBe("4:316:9");
    expect(
      container.querySelector('[data-testid="crop-ratio-option-Free"]'),
    ).toBeNull();
  });

  it("비율 하나만 지정하면 그 비율 버튼 하나가 눌린 상태로 표시된다", () => {
    const container = renderToolbar({
      mode: "crop",
      cropAllowFree: false,
      cropAspectRatios: [{ key: "1:1", ratio: 1 }],
      selectedCropAspectRatioKey: "1:1",
    });

    const buttons = container.querySelectorAll(
      '[data-testid^="crop-ratio-option-"]',
    );
    expect(buttons).toHaveLength(1);
    expect(buttons[0]?.getAttribute("aria-pressed")).toBe("true");
  });

  it("처리 중이면 모든 비율 버튼을 누를 수 없다", () => {
    const container = renderToolbar({
      mode: "crop",
      cropAspectRatios: [{ key: "4:3", ratio: 4 / 3 }],
      isBusy: true,
    });

    const buttons = container.querySelectorAll<HTMLButtonElement>(
      '[data-testid^="crop-ratio-option-"]',
    );
    expect(Array.from(buttons, (button) => button.disabled)).toEqual([
      true,
      true,
    ]);
  });

  it("입력 패널의 닫기 버튼을 누르면 패널이 닫힌다", () => {
    const container = renderToolbar();
    act(() => getButton(container, "회전").click());

    act(() => getButton(container, "닫기").click());

    expect(container.querySelector('[role="dialog"]')).toBeNull();
  });
});
