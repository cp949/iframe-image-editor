/*
 * 문자열 image source를 URL path와 data URL MIME에 따라 분류하는 계약을 검증한다.
 */

import { describe, expect, it } from "vitest";
import { classifyImageSource } from "../../src/image/imageSourceUrl";

describe("classifyImageSource", () => {
  it("query와 hash가 붙은 대소문자 혼합 SVG URL도 svg로 분류한다", () => {
    expect(
      classifyImageSource("https://cdn.example.com/image.SvG?v=1#preview"),
    ).toBe("svg");
  });

  it("SVG path가 아닌 data URL은 MIME format으로 분류한다", () => {
    expect(classifyImageSource("data:image/jpeg;base64,AAAA")).toBe("jpeg");
    expect(classifyImageSource("data:image/png;base64,AAAA")).toBe("png");
  });

  it("URL path와 지원 MIME으로 판정할 수 없는 입력은 unknown을 반환한다", () => {
    expect(classifyImageSource("https://cdn.example.com/image")).toBe(
      "unknown",
    );
  });
});
