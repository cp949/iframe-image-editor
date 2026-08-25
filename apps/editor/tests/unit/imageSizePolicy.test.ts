/*
 * imageSizePolicy의 입력 byte 계산과 image_too_large 매핑을 검증한다.
 * Data URL payload 크기 추정은 web-image-util public API와 같은 계약을 따라야 한다.
 */

import { describe, expect, it } from "vitest";
import { getDataUrlPayloadByteLength } from "../../src/image/imageSizePolicy";

describe("getDataUrlPayloadByteLength", () => {
  it("base64 payload의 공백은 byte 길이 계산에서 제외한다", () => {
    expect(getDataUrlPayloadByteLength("data:image/png;base64,AAAA  ")).toBe(3);
  });
});
