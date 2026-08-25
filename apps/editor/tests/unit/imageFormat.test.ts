/*
 * data URL 헤더에서 editor가 보존해야 하는 이미지 format 계약과 File 변환 adapter를 검증한다.
 */
import { describe, expect, it, vi } from "vitest";

const blobToDataURLMock = vi.hoisted(() =>
  vi.fn(async () => "data:image/png;base64,from-library"),
);

vi.mock("@cp949/web-image-util", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@cp949/web-image-util")>();
  return {
    ...actual,
    blobToDataURL: blobToDataURLMock,
  };
});

import { detectImageFormat, fileToDataUrl } from "../../src/image/imageFormat";

describe("detectImageFormat", () => {
  it("주요 data URL 이미지 format을 판정한다", () => {
    expect(detectImageFormat("data:image/png;base64,a")).toBe("png");
    expect(detectImageFormat("data:image/jpeg;base64,a")).toBe("jpeg");
    expect(detectImageFormat("data:image/svg+xml;base64,a")).toBe("svg");
    expect(detectImageFormat("data:image/webp;base64,a")).toBe("webp");
    expect(detectImageFormat("data:image/gif;base64,a")).toBe("gif");
  });

  it("image/jpg MIME은 jpeg로 정규화하지 않고 jpg로 보존한다", () => {
    expect(detectImageFormat("data:image/jpg;base64,a")).toBe("jpg");
  });

  it("editor state가 아직 지원하지 않는 avif는 unknown으로 좁힌다", () => {
    expect(detectImageFormat("data:image/avif;base64,a")).toBe("unknown");
  });

  it("data URL이 아닌 입력은 unknown을 반환한다", () => {
    expect(detectImageFormat("https://example.com/image")).toBe("unknown");
  });

  it("지원 포맷처럼 보이는 미등록 media type은 unknown을 반환한다", () => {
    expect(detectImageFormat("data:image/jpeg2000;base64,a")).toBe("unknown");
    expect(detectImageFormat("data:image/pngfoo;base64,a")).toBe("unknown");
  });
});

describe("fileToDataUrl", () => {
  it("File 입력을 web-image-util의 Blob 변환 API에 위임한다", async () => {
    const file = new File(["image"], "image.png", { type: "image/png" });

    await expect(fileToDataUrl(file)).resolves.toBe(
      "data:image/png;base64,from-library",
    );

    expect(blobToDataURLMock).toHaveBeenCalledWith(file);
  });
});
