/**
 * 이미지 헤더에서 읽은 크기로 decode 전에 pixel 상한을 검사하는지 검증한다.
 * 작은 파일이 큰 canvas를 만드는 입력을 decode 비용 없이 거절해야 한다.
 */

import { fetchImageSourceBlob, processImage } from "@cp949/web-image-util";
import { describe, expect, it, vi } from "vitest";
import {
  assertDataUrlImagePixelSize,
  readImageHeaderSize,
} from "../../src/image/imageHeaderSize";
import { prepareImageSource } from "../../src/image/imagePipeline";
import { defaultConvertImageSourceStringToDataUrl } from "../../src/image/imageSourceUrl";

vi.mock("@cp949/web-image-util", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@cp949/web-image-util")>()),
  fetchImageSourceBlob: vi.fn(),
  processImage: vi.fn(),
}));

/**
 * big-endian 정수를 byte 배열로 만든다. PNG와 JPEG 헤더 조립에 쓴다.
 */
function be(value: number, length: number): number[] {
  return Array.from(
    { length },
    (_, i) => (value >>> (8 * (length - 1 - i))) & 0xff,
  );
}

/**
 * little-endian 정수를 byte 배열로 만든다. GIF, WebP, BMP 헤더 조립에 쓴다.
 */
function le(value: number, length: number): number[] {
  return be(value, length).reverse();
}

/**
 * ASCII 문자열을 byte 배열로 만든다. 파일 식별자에 쓴다.
 */
function ascii(text: string): number[] {
  return Array.from(text, (c) => c.charCodeAt(0));
}

/**
 * 크기 판정에 필요한 IHDR까지만 가진 PNG를 만든다.
 */
function pngHeader(width: number, height: number): number[] {
  return [
    0x89,
    ...ascii("PNG\r\n\x1a\n"),
    ...be(13, 4),
    ...ascii("IHDR"),
    ...be(width, 4),
    ...be(height, 4),
    8,
    6,
    0,
    0,
    0,
  ];
}

/**
 * SOF 앞에 paddingLength 크기의 APP segment를 둔 JPEG를 만든다.
 */
function jpegHeader(
  width: number,
  height: number,
  paddingLength = 0,
): number[] {
  const padding: number[] = [];
  for (let left = paddingLength; left > 0; left -= 60_000) {
    const size = Math.min(left, 60_000);
    padding.push(0xff, 0xe2, ...be(size + 2, 2), ...new Array(size).fill(0));
  }
  return [
    0xff,
    0xd8,
    ...padding,
    0xff,
    0xc0,
    ...be(11, 2),
    8,
    ...be(height, 2),
    ...be(width, 2),
    1,
    1,
    0x11,
    0,
  ];
}

/**
 * byte 배열을 base64 data URL로 감싼다.
 */
function dataUrl(mime: string, bytes: number[]): string {
  return `data:${mime};base64,${Buffer.from(bytes).toString("base64")}`;
}

describe("헤더 크기 읽기", () => {
  it.each([
    ["PNG", pngHeader(300, 200)],
    ["JPEG", jpegHeader(300, 200)],
    ["GIF", [...ascii("GIF89a"), ...le(300, 2), ...le(200, 2), 0, 0, 0]],
    [
      "WebP VP8X",
      [
        ...ascii("RIFF"),
        ...le(30, 4),
        ...ascii("WEBPVP8X"),
        ...le(10, 4),
        0,
        0,
        0,
        0,
        ...le(299, 3),
        ...le(199, 3),
      ],
    ],
    [
      "WebP VP8L",
      [
        ...ascii("RIFF"),
        ...le(30, 4),
        ...ascii("WEBPVP8L"),
        ...le(10, 4),
        0x2f,
        ...le((299 | (199 << 14)) >>> 0, 4),
        0,
        0,
        0,
        0,
        0,
      ],
    ],
    [
      "WebP VP8",
      [
        ...ascii("RIFF"),
        ...le(30, 4),
        ...ascii("WEBPVP8 "),
        ...le(10, 4),
        0,
        0,
        0,
        0x9d,
        0x01,
        0x2a,
        ...le(300, 2),
        ...le(200, 2),
      ],
    ],
    [
      "BMP",
      [
        ...ascii("BM"),
        ...le(0, 4),
        ...le(0, 4),
        ...le(54, 4),
        ...le(40, 4),
        ...le(300, 4),
        ...le(0x1_0000_0000 - 200, 4),
      ],
    ],
  ])("%s 헤더에서 width와 height를 읽는다", (_name, bytes) => {
    expect(readImageHeaderSize(new Uint8Array(bytes))).toEqual({
      width: 300,
      height: 200,
    });
  });

  it("알 수 없는 형식이면 null을 반환한다", () => {
    expect(readImageHeaderSize(new Uint8Array([1, 2, 3, 4]))).toBeNull();
  });
});

describe("data URL pixel 상한", () => {
  it.each([
    ["base64 PNG", dataUrl("image/png", pngHeader(30_000, 30_000))],
    [
      "percent-encoded PNG",
      `data:image/png,${pngHeader(30_000, 30_000)
        .map((b) => `%${b.toString(16).padStart(2, "0")}`)
        .join("")}`,
    ],
    [
      "SOF가 64KB 뒤에 있는 JPEG",
      dataUrl("image/jpeg", jpegHeader(30_000, 30_000, 100_000)),
    ],
    ["MIME이 틀린 PNG", dataUrl("image/jpeg", pngHeader(30_000, 30_000))],
  ])("%s가 24MP를 넘으면 image_too_large로 거절한다", (_name, src) => {
    expect(() => assertDataUrlImagePixelSize(src)).toThrowError(
      expect.objectContaining({ code: "image_too_large" }),
    );
  });

  it("상한 안의 이미지와 읽을 수 없는 입력은 통과시킨다", () => {
    expect(() =>
      assertDataUrlImagePixelSize(dataUrl("image/png", pngHeader(6000, 4000))),
    ).not.toThrow();
    expect(() =>
      assertDataUrlImagePixelSize("data:image/png;base64,%%%"),
    ).not.toThrow();
  });
});

describe("pipeline의 decode 전 거절", () => {
  it.each(["image/png", "image/jpeg"])(
    "%s data URL이 크면 decode와 EXIF 정규화를 호출하지 않는다",
    async (mime) => {
      const bytes =
        mime === "image/png"
          ? pngHeader(30_000, 30_000)
          : jpegHeader(30_000, 30_000);
      const decodeImage = vi.fn();
      const preprocessJpegExifOrientationSource = vi.fn();

      await expect(
        prepareImageSource(
          { kind: "dataUrl", source: "protocol", src: dataUrl(mime, bytes) },
          { decodeImage, preprocessJpegExifOrientationSource },
        ),
      ).rejects.toMatchObject({ code: "image_too_large" });
      expect(decodeImage).not.toHaveBeenCalled();
      expect(preprocessJpegExifOrientationSource).not.toHaveBeenCalled();
    },
  );

  it("URL 이미지가 크면 PNG 재인코딩을 시작하지 않는다", async () => {
    vi.mocked(fetchImageSourceBlob).mockResolvedValue({
      blob: new Blob([new Uint8Array(pngHeader(30_000, 30_000))], {
        type: "image/png",
      }),
    } as Awaited<ReturnType<typeof fetchImageSourceBlob>>);

    await expect(
      defaultConvertImageSourceStringToDataUrl(
        "https://cdn.example.com/huge.png",
      ),
    ).rejects.toMatchObject({ code: "image_too_large" });
    expect(processImage).not.toHaveBeenCalled();
  });
});
