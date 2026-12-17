/**
 * 자르기 영역의 키보드 조작 표면을 검증한다.
 * focus 이동, 방향키 해석, 단축키와의 공존, 변경 결과 안내를 고정한다.
 */

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CropKeyboardArea } from "../../src/fabric/CropKeyboardArea";

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let mounted: { container: HTMLDivElement; root: Root } | null = null;

/**
 * 조작 결과가 항상 같은 값인 상태로 영역을 렌더링하고, 호출 기록과 요소를 돌려준다.
 */
function renderArea() {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  const onNudge = vi.fn(() => ({ x: 3, y: 4, width: 50, height: 25 }));
  act(() => {
    root.render(
      <CropKeyboardArea
        onNudge={onNudge}
        rect={{ left: 5, top: 6, width: 70, height: 35 }}
      />,
    );
  });
  mounted = { container, root };
  const area = container.querySelector<HTMLElement>('[role="application"]');
  if (!area) throw new Error("자르기 영역이 없다");
  return { area, container, onNudge };
}

/**
 * 영역에서 키를 누르고 기본 동작 차단 여부를 확인할 수 있게 event를 돌려준다.
 */
function press(target: Element, init: KeyboardEventInit): KeyboardEvent {
  const event = new KeyboardEvent("keydown", {
    bubbles: true,
    cancelable: true,
    ...init,
  });
  act(() => {
    target.dispatchEvent(event);
  });
  return event;
}

afterEach(() => {
  const current = mounted;
  if (!current) return;
  act(() => current.root.unmount());
  current.container.remove();
  mounted = null;
});

describe("CropKeyboardArea", () => {
  it("나타나면 focus를 받고 이름과 조작 방법을 알린다", () => {
    const { area, container } = renderArea();

    expect(document.activeElement).toBe(area);
    expect(area.getAttribute("aria-label")).toBe("자르기 영역");
    const describedBy = area.getAttribute("aria-describedby") ?? "";
    expect(
      container.querySelector(`[id="${describedBy}"]`)?.textContent,
    ).toContain("방향키");
  });

  it.each([
    ["ArrowLeft", false, false, { kind: "move", dx: -1, dy: 0 }],
    ["ArrowDown", false, false, { kind: "move", dx: 0, dy: 1 }],
    ["ArrowRight", true, false, { kind: "resize", dx: 1, dy: 0 }],
    ["ArrowUp", true, true, { kind: "resize", dx: 0, dy: -10 }],
    ["ArrowRight", false, true, { kind: "move", dx: 10, dy: 0 }],
  ])(
    "%s 키(shift=%s, repeat=%s)는 %j 조작을 보낸다",
    (key, shiftKey, repeat, nudge) => {
      const { area, onNudge } = renderArea();

      const event = press(area, { key, repeat, shiftKey });

      expect(onNudge).toHaveBeenCalledWith(nudge);
      expect(event.defaultPrevented).toBe(true);
    },
  );

  it.each([
    { key: "Enter" },
    { key: "Escape" },
    { key: "ArrowLeft", altKey: true },
    { key: "ArrowLeft", ctrlKey: true },
    { key: "ArrowLeft", metaKey: true },
  ])("%j 입력은 가로채지 않는다", (init) => {
    const { area, onNudge } = renderArea();

    const event = press(area, init);

    expect(onNudge).not.toHaveBeenCalled();
    expect(event.defaultPrevented).toBe(false);
  });

  it("키로 바꾼 뒤에만 크기와 위치를 status로 알린다", () => {
    const { area, container } = renderArea();
    const status = container.querySelector('[role="status"]');
    expect(status?.textContent).toBe("");

    press(area, { key: "ArrowLeft" });

    expect(status?.textContent).toBe("너비 50, 높이 25, 왼쪽 3, 위 4");
  });
});
