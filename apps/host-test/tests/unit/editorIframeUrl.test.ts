/**
 * host-test가 환경변수와 기본 editor iframe URL 중 하나를 선택하는 계약을 검증한다.
 */

import { describe, expect, it } from "vitest";
import {
  DEFAULT_EDITOR_IFRAME_URL,
  resolveEditorIframeUrl,
} from "../../src/config/editorIframeUrl";

describe("resolveEditorIframeUrl", () => {
  it("환경변수가 없으면 local editor 기본 URL을 사용한다", () => {
    expect(resolveEditorIframeUrl(undefined)).toBe(DEFAULT_EDITOR_IFRAME_URL);
  });

  it("환경변수가 있으면 값의 유효성 판단 없이 controller에 전달한다", () => {
    expect(resolveEditorIframeUrl("https://editor.example/create")).toBe(
      "https://editor.example/create",
    );
    expect(resolveEditorIframeUrl("")).toBe("");
  });
});
