/**
 * standalone 헤더와 이미지 없는 workspace의 구성을 검증한다.
 * 헤더의 정보와 버튼 활성 조건, 빈 화면·대기 화면의 안내와 오류 표시를 다룬다.
 */

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { IMAGE_INPUT_LIMIT_SUMMARY } from "../../src/editor/editorErrorCopy";
import {
  EditorHeader,
  EditorWorkspace,
} from "../../src/editor/EditorShellSections";
import {
  createInitialEditorState,
  type EditorState,
  type RouteMode,
} from "../../src/state/editorState";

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

/**
 * 이미지가 아직 없는 workspace를 렌더링한다.
 * Fabric canvas 없이 빈 화면과 대기 화면 분기만 확인한다.
 */
function renderWorkspace({
  routeMode = "create",
  isEmbedded = false,
  isDragging = false,
  state,
}: {
  routeMode?: RouteMode;
  isEmbedded?: boolean;
  isDragging?: boolean;
  state?: Partial<EditorState>;
} = {}) {
  return renderElement(
    <EditorWorkspace
      displayZoomSlot={null}
      fabricEditorRef={{ current: null }}
      hasImage={false}
      isDragging={isDragging}
      isEmbedded={isEmbedded}
      onDragEnter={vi.fn()}
      onDragLeave={vi.fn()}
      onDragOver={vi.fn()}
      onDrop={vi.fn()}
      onFabricImageLoadFailed={vi.fn()}
      onFabricImageReady={vi.fn()}
      onFileChange={vi.fn()}
      onImageAngleChange={vi.fn()}
      onImageScaleChange={vi.fn()}
      onTouchEdit={vi.fn()}
      state={{ ...createInitialEditorState({ routeMode }), ...state }}
    />,
  );
}

/**
 * 지정한 오류로 실패한 상태 조각을 만든다.
 * message는 화면에 나오면 안 되는 protocol 원문을 넣는다.
 */
function createErrorState(
  code: NonNullable<EditorState["error"]>["code"],
): Partial<EditorState> {
  return {
    status: "error",
    error: { code, message: "The edited image could not be generated." },
  };
}

afterEach(() => {
  vi.restoreAllMocks();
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

describe("이미지 없는 workspace", () => {
  it("이미지가 없으면 놓기 안내와 파일 선택과 한도를 보여준다", () => {
    const container = renderWorkspace();

    expect(container.textContent).toContain("편집할 이미지를 놓으세요");
    expect(container.textContent).toContain("파일 선택");
    expect(container.textContent).toContain(IMAGE_INPUT_LIMIT_SUMMARY);
  });

  it("끌어다 놓는 중에는 놓을 위치 안내만 보여준다", () => {
    const container = renderWorkspace({ isDragging: true });

    expect(container.textContent).toContain("여기에 놓으면 열려요");
    expect(container.textContent).not.toContain("파일 선택");
    expect(container.textContent).not.toContain(IMAGE_INPUT_LIMIT_SUMMARY);
  });

  it("Windows에서는 붙여넣기 단축키를 Ctrl+V로 안내한다", () => {
    vi.spyOn(navigator, "platform", "get").mockReturnValue("Win32");

    const container = renderWorkspace();

    expect(container.textContent).toContain("Ctrl+V");
  });

  it("Mac에서는 붙여넣기 단축키를 ⌘V로 안내한다", () => {
    vi.spyOn(navigator, "platform", "get").mockReturnValue("MacIntel");

    const container = renderWorkspace();

    expect(container.textContent).toContain("⌘V");
    expect(container.textContent).not.toContain("Ctrl+V");
  });

  it("오류가 나면 한도 대신 경고 블록을 보여준다", () => {
    const container = renderWorkspace({
      state: createErrorState("image_too_large"),
    });

    expect(container.querySelector('[role="alert"]')?.textContent).toContain(
      "이미지가 너무 커요",
    );
    expect(container.textContent).not.toContain(IMAGE_INPUT_LIMIT_SUMMARY);
  });

  it("경고 블록은 오류 메시지 원문 대신 화면 문구를 보여준다", () => {
    const container = renderWorkspace({
      state: createErrorState("export_failed"),
    });

    expect(container.textContent).toContain(
      "편집한 이미지를 만들지 못했어요",
    );
    expect(container.textContent).not.toContain("could not be generated");
  });

  it("embedded 대기 화면은 개발 용어 없이 불러오는 중만 보여준다", () => {
    const container = renderWorkspace({ isEmbedded: true });

    expect(container.querySelector('[role="status"]')?.textContent).toBe(
      "이미지를 불러오는 중",
    );
  });

  it("embedded 대기 화면은 오류가 있어도 경고 블록을 보여주지 않는다", () => {
    const container = renderWorkspace({
      isEmbedded: true,
      state: createErrorState("image_decode_failed"),
    });

    expect(container.querySelector('[role="alert"]')).toBeNull();
  });

  it("standalone edit 대기 화면은 오류가 있으면 경고 블록을 보여준다", () => {
    const container = renderWorkspace({
      routeMode: "edit",
      state: createErrorState("image_decode_failed"),
    });

    expect(container.querySelector('[role="alert"]')?.textContent).toContain(
      "이미지를 열 수 없어요",
    );
  });
});
