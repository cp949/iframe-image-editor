/**
 * editor 화면에 보여줄 오류 문구와 빈 화면 한도 문구를 검증한다.
 * 화면 문구는 protocol message 원문과 분리되어 오류 code로만 정해져야 한다.
 */

import { describe, expect, it } from "vitest";
import {
  getEditorErrorCopy,
  IMAGE_INPUT_LIMIT_SUMMARY,
} from "../../src/editor/editorErrorCopy";

describe("getEditorErrorCopy", () => {
  it("이미지가 너무 크면 한도를 담은 안내를 돌려준다", () => {
    expect(getEditorErrorCopy("image_too_large")).toEqual({
      title: "이미지가 너무 커요",
      body: "20MB, 2,400만 화소 이하 이미지를 선택하세요.",
    });
  });

  it("이미지 파일이 아니면 선택할 형식을 안내한다", () => {
    expect(getEditorErrorCopy("invalid_image")).toEqual({
      title: "이미지 파일이 아니에요",
      body: "JPG, PNG, SVG 같은 이미지 파일을 선택하세요.",
    });
  });

  it("이미지를 읽지 못하면 다른 파일을 고르게 안내한다", () => {
    expect(getEditorErrorCopy("image_decode_failed")).toEqual({
      title: "이미지를 열 수 없어요",
      body: "파일이 손상되었거나 지원하지 않는 형식이에요. 다른 파일을 선택하세요.",
    });
  });

  it("내보내기에 실패하면 다른 이미지 선택이나 취소를 안내한다", () => {
    expect(getEditorErrorCopy("export_failed")).toEqual({
      title: "편집한 이미지를 만들지 못했어요",
      body: "다른 이미지를 선택하거나 취소하세요.",
    });
  });
});

describe("IMAGE_INPUT_LIMIT_SUMMARY", () => {
  it("빈 화면 한도 문구는 크기 정책 상수에서 만든다", () => {
    expect(IMAGE_INPUT_LIMIT_SUMMARY).toBe(
      "JPG, PNG, SVG 등 이미지 파일. 최대 20MB, 2,400만 화소",
    );
  });
});
