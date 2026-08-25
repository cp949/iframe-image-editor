/**
 * clipboard paste helper가 browser paste event에서 이미지 파일만 추출하고,
 * 텍스트 입력 표면은 전역 paste listener가 건드리지 않도록 판별하는지 검증한다.
 */
import { describe, expect, it } from "vitest";
import {
  getImageFileFromClipboardData,
  isEditablePasteTarget,
} from "../../src/editor/clipboardPaste";

/**
 * 테스트가 직접 DataTransfer 를 만들기 어려운 happy-dom 환경에서
 * items, files 두 경로의 입력을 일관되게 만들기 위한 stub 생성기.
 * 실제 DataTransfer 의 모든 멤버를 흉내내지 않고, helper 가 사용하는
 * items/files 두 표면만 노출해 helper 동작을 격리해 검증한다.
 */
function createClipboardDataStub(input: {
  items?: ReadonlyArray<{
    kind: string;
    type: string;
    file: File | null;
  }>;
  files?: readonly File[];
}): DataTransfer {
  const items = (input.items ?? []).map((item) => ({
    kind: item.kind,
    type: item.type,
    getAsFile: () => item.file,
  }));
  const files = input.files ?? [];
  return {
    items,
    files,
  } as unknown as DataTransfer;
}

/**
 * 테스트마다 동일한 image File 인스턴스를 만들기 위한 헬퍼.
 * size 가 0 보다 크고 type 이 image/* 인 정상 파일을 만들며, name 만 인자로 받는다.
 */
function createImageFile(name: string, type = "image/png"): File {
  return new File([new Uint8Array([1, 2, 3, 4])], name, { type });
}

describe("clipboardPaste helper", () => {
  it("clipboard items에서 첫 번째 image file을 반환한다", () => {
    const expected = createImageFile("first.png");
    const data = createClipboardDataStub({
      items: [
        { kind: "string", type: "text/plain", file: null },
        { kind: "file", type: "image/png", file: expected },
        {
          kind: "file",
          type: "image/jpeg",
          file: createImageFile("second.jpg", "image/jpeg"),
        },
      ],
    });

    expect(getImageFileFromClipboardData(data)).toBe(expected);
  });

  it("clipboard items에 image가 없으면 files의 첫 image file로 fallback한다", () => {
    const fallback = createImageFile("fallback.png");
    const data = createClipboardDataStub({
      items: [{ kind: "string", type: "text/plain", file: null }],
      files: [fallback],
    });

    expect(getImageFileFromClipboardData(data)).toBe(fallback);
  });

  it("빈 image file과 non-image file은 반환하지 않는다", () => {
    // size 0 인 image entry 와 image 가 아닌 file 만 있는 paste 는
    // 새 image/loaded 로 이어져선 안 되므로 helper 가 null 을 돌려준다.
    const empty = new File([], "empty.png", { type: "image/png" });
    const text = new File(["hello"], "note.txt", { type: "text/plain" });
    const data = createClipboardDataStub({
      items: [
        { kind: "file", type: "image/png", file: empty },
        { kind: "file", type: "text/plain", file: text },
      ],
      files: [empty, text],
    });

    expect(getImageFileFromClipboardData(data)).toBeNull();
  });

  it("input textarea select button contenteditable target은 편집 가능한 paste target으로 본다", () => {
    const input = document.createElement("input");
    const textarea = document.createElement("textarea");
    const select = document.createElement("select");
    const button = document.createElement("button");
    const editable = document.createElement("div");
    editable.contentEditable = "true";

    expect(isEditablePasteTarget(input)).toBe(true);
    expect(isEditablePasteTarget(textarea)).toBe(true);
    expect(isEditablePasteTarget(select)).toBe(true);
    expect(isEditablePasteTarget(button)).toBe(true);
    expect(isEditablePasteTarget(editable)).toBe(true);
  });

  it("button과 contenteditable 내부 자식 target도 편집 가능한 paste target으로 본다", () => {
    const button = document.createElement("button");
    const buttonLabel = document.createElement("span");
    button.appendChild(buttonLabel);
    const editable = document.createElement("div");
    editable.contentEditable = "true";
    const editableChild = document.createElement("span");
    editable.appendChild(editableChild);

    expect(isEditablePasteTarget(buttonLabel)).toBe(true);
    expect(isEditablePasteTarget(editableChild)).toBe(true);
  });

  it("일반 div target과 null target은 편집 가능한 paste target이 아니다", () => {
    const div = document.createElement("div");

    expect(isEditablePasteTarget(div)).toBe(false);
    expect(isEditablePasteTarget(null)).toBe(false);
  });
});
