/**
 * editor route query가 UI mode와 제목 입력으로 변환되는 계약을 검증한다.
 */

import { describe, expect, it } from "vitest";
import { parseEditorRouteQuery } from "../../src/editor/editorRouteQuery";

describe("parseEditorRouteQuery", () => {
  it("ui=embedded이면 embedded mode를 선택한다", () => {
    expect(parseEditorRouteQuery("?ui=embedded")).toEqual({
      title: undefined,
      uiMode: "embedded",
    });
  });

  it("ui가 없거나 다른 값이면 standalone mode를 선택한다", () => {
    expect(parseEditorRouteQuery("?ui=compact").uiMode).toBe("standalone");
    expect(parseEditorRouteQuery("").uiMode).toBe("standalone");
  });

  it("title은 공백을 제거하고 빈 값이면 노출하지 않는다", () => {
    expect(parseEditorRouteQuery("?title=%20Image%20Editor%20").title).toBe(
      "Image Editor",
    );
    expect(parseEditorRouteQuery("?title=%20%20").title).toBeUndefined();
  });
});
