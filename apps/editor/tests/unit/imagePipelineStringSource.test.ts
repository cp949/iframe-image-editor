/*
 * image pipeline의 문자열 source 정규화 helper가 inline SVG와 변환 오류를
 * PreparedImageSource 전처리 경계에 맞게 변환하는지 검증한다.
 */

import { describe, expect, it, vi } from "vitest";
import { createImagePipelineError } from "../../src/image/imagePipelineError";
import { normalizeImageSourceString } from "../../src/image/imagePipelineStringSource";

describe("normalizeImageSourceString", () => {
  it("inline SVG 문자열은 SVG data URL로 감싸고 후속 byte 재검사를 생략한다", async () => {
    const result = await normalizeImageSourceString("<svg/>", {
      convertImageSourceStringToDataUrl: vi.fn(),
      fetchImageSourceStringFormat: vi.fn(),
      fetchSvgSourceStringToDataUrl: vi.fn(),
    });

    expect(result).toEqual({
      skipInputByteSizeCheck: true,
      src: "data:image/svg+xml;charset=utf-8,%3Csvg%2F%3E",
    });
  });

  it("string source 변환의 invalid_image는 image_decode_failed로 매핑한다", async () => {
    const error = createImagePipelineError(
      "invalid_image",
      "not for string source",
    );

    await expect(
      normalizeImageSourceString("https://example.test/photo.png", {
        convertImageSourceStringToDataUrl: vi.fn(async () => {
          throw error;
        }),
        fetchImageSourceStringFormat: vi.fn(async () => "png" as const),
        fetchSvgSourceStringToDataUrl: vi.fn(),
      }),
    ).rejects.toMatchObject({
      code: "image_decode_failed",
      message: "Image could not be decoded.",
    });
  });
});
