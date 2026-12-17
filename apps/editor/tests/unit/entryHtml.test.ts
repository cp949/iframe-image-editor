/**
 * editor route HTML의 문서 언어를 검증한다.
 * 화면 문구가 한국어이므로 screen reader가 같은 언어로 읽어야 한다.
 */

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

describe("editor entry HTML", () => {
  it.each(["create", "edit"])("%s route의 문서 언어는 ko다", (route) => {
    const html = readFileSync(
      resolve(__dirname, "../..", route, "index.html"),
      "utf-8",
    );
    expect(html).toContain('<html lang="ko">');
  });
});
