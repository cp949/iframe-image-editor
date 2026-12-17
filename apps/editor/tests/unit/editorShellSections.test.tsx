/**
 * standalone 헤더의 구성과 버튼 활성 조건을 검증한다.
 * 제목, 이미지 크기, 수정됨 표시, 교체·저장·취소·완료 버튼을 다룬다.
 */

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { EditorHeader } from "../../src/editor/EditorShellSections";

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let rendered: { container: HTMLDivElement; root: Root } | null = null;

/**
 * 검증할 요소를 실제 DOM에 렌더링한다.
 * 렌더 결과는 테스트가 끝나면 afterEach가 정리한다.
 */
function renderElement(element: React.ReactElement) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(element);
  });
  rendered = { container, root };
  return container;
}

/**
 * 이미지가 준비된 편집 상태의 헤더를 렌더링한다.
 * 각 테스트는 확인할 상태만 덮어쓴다.
 */
function renderHeader(
  overrides: Partial<React.ComponentProps<typeof EditorHeader>> = {},
) {
  return renderElement(
    <EditorHeader
      canApply
      imageSize={{ width: 500, height: 340 }}
      isCropMode={false}
      isDirty={false}
      isExporting={false}
      isLoading={false}
      onCancelClick={vi.fn()}
      onDownloadImage={vi.fn()}
      onFileChange={vi.fn()}
      onRequestResult={vi.fn()}
      {...overrides}
    />,
  );
}

/**
 * aria-label 또는 보이는 글자가 이름과 일치하는 버튼을 찾는다.
 * 없으면 null을 돌려줘 부재 검증에도 쓴다.
 */
function findButton(container: HTMLElement, name: string) {
  return (
    Array.from(container.querySelectorAll("button")).find(
      (button) =>
        (button.getAttribute("aria-label") ?? button.textContent) === name,
    ) ?? null
  );
}

afterEach(() => {
  if (!rendered) return;
  const { container, root } = rendered;
  act(() => root.unmount());
  container.remove();
  rendered = null;
});

describe("standalone 헤더", () => {
  it("제목이 없으면 이미지 편집을 제목으로 보여준다", () => {
    const container = renderHeader();

    expect(container.querySelector("h1")?.textContent).toBe("이미지 편집");
  });

  it("이미지가 있으면 크기와 수정됨 표시를 보여준다", () => {
    const container = renderHeader({ isDirty: true });

    expect(container.textContent).toContain("500 × 340");
    expect(container.textContent).toContain("수정됨");
  });

  it("이미지가 없으면 다른 이미지와 저장 버튼을 숨기고 완료를 막는다", () => {
    const container = renderHeader({ imageSize: null, canApply: false });

    expect(findButton(container, "다른 이미지")).toBeNull();
    expect(findButton(container, "내 컴퓨터에 저장")).toBeNull();
    expect(findButton(container, "완료")?.disabled).toBe(true);
  });

  it("오류 상태에서도 다른 이미지는 누를 수 있고 완료와 저장은 막힌다", () => {
    const container = renderHeader({ canApply: false });

    expect(findButton(container, "다른 이미지")?.disabled).toBe(false);
    expect(findButton(container, "내 컴퓨터에 저장")?.disabled).toBe(true);
    expect(findButton(container, "완료")?.disabled).toBe(true);
  });

  it("불러오는 중에는 다른 이미지를 막는다", () => {
    const container = renderHeader({ canApply: false, isLoading: true });

    expect(findButton(container, "다른 이미지")?.disabled).toBe(true);
  });

  it("자르기 모드에서는 헤더 버튼을 숨기지 않고 모두 막는다", () => {
    const container = renderHeader({ canApply: false, isCropMode: true });

    for (const name of [
      "다른 이미지",
      "내 컴퓨터에 저장",
      "편집 취소",
      "완료",
    ]) {
      expect(findButton(container, name)?.disabled).toBe(true);
    }
  });

  it("내보내는 중이면 완료 버튼이 저장 중으로 바뀌고 교체와 저장을 막는다", () => {
    const container = renderHeader({ canApply: false, isExporting: true });

    expect(findButton(container, "저장 중")?.disabled).toBe(true);
    expect(findButton(container, "다른 이미지")?.disabled).toBe(true);
    expect(findButton(container, "내 컴퓨터에 저장")?.disabled).toBe(true);
  });

  it("헤더 취소는 취소로 보이고 접근 이름은 편집 취소다", () => {
    const container = renderHeader();

    expect(findButton(container, "편집 취소")?.textContent).toBe("취소");
  });

  it("교체용 파일 입력은 기존 id를 유지한다", () => {
    const container = renderHeader();

    expect(
      container.querySelector("#editor-replace-file-picker"),
    ).not.toBeNull();
  });
});
