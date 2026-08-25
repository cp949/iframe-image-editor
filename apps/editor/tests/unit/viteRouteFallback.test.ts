/**
 * Vite 개발 서버의 slash 없는 editor route가 base 경로 안에서도 index HTML로 향하도록 검증한다.
 */

import { describe, expect, it } from "vitest";
import { rewriteEditorRouteRequest } from "../../src/config/viteRouteFallback";

describe("Vite editor route fallback", () => {
  it.each([
    ["루트 create", "/", "/create?ui=embedded", "/create/?ui=embedded"],
    [
      "중첩 create",
      "/nested/iframe-image-editor/",
      "/nested/iframe-image-editor/create?ui=embedded",
      "/nested/iframe-image-editor/create/?ui=embedded",
    ],
    [
      "중첩 edit",
      "/nested/iframe-image-editor/",
      "/nested/iframe-image-editor/edit",
      "/nested/iframe-image-editor/edit/",
    ],
    [
      "중첩 mock-parent",
      "/nested/iframe-image-editor/",
      "/nested/iframe-image-editor/mock-parent",
      "/nested/iframe-image-editor/mock-parent/",
    ],
  ])(
    "%s는 base 안의 slash 없는 route를 index 경로로 고친다",
    (_name, basePath, requestUrl, expected) => {
      expect(rewriteEditorRouteRequest(requestUrl, basePath)).toBe(expected);
    },
  );

  it.each([
    ["루트의 무관한 경로", "/", "/settings?tab=editor"],
    [
      "중첩 base의 무관한 경로",
      "/nested/iframe-image-editor/",
      "/nested/iframe-image-editor/settings?tab=editor",
    ],
    ["루트의 이미 slash가 있는 route", "/", "/create/?ui=embedded"],
    [
      "중첩 base의 이미 slash가 있는 route",
      "/nested/iframe-image-editor/",
      "/nested/iframe-image-editor/create/?ui=embedded",
    ],
    [
      "protocol-relative 형태로 시작하는 요청 경로",
      "/",
      "//x/create?ui=embedded",
    ],
  ])("%s는 다시 고치지 않는다", (_name, basePath, requestUrl) => {
    expect(rewriteEditorRouteRequest(requestUrl, basePath)).toBeUndefined();
  });
});
