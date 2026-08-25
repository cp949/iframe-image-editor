/**
 * iframe 배포 경로가 Vite public base 형식으로 정규화되는 계약을 검증한다.
 */

import { describe, expect, it } from "vitest";
import { normalizeViteBasePath } from "../../src/config/viteBasePath";

describe("Vite base path 정규화", () => {
  it.each([undefined, "", "   ", "/", "///"])(
    "%s는 root base로 정규화한다",
    (value) => {
      expect(normalizeViteBasePath(value)).toBe("/");
    },
  );

  it("앞뒤 slash와 공백을 정리해 절대 base를 만든다", () => {
    expect(normalizeViteBasePath(" aimk/iframe-image-editor ")).toBe(
      "/aimk/iframe-image-editor/",
    );
    expect(normalizeViteBasePath("/aimk/iframe-image-editor/")).toBe(
      "/aimk/iframe-image-editor/",
    );
  });
});
