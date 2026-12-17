/*
 * image pipeline adapter의 입력 정규화, format detection, decode 성공/실패 매핑,
 * 그리고 non-image File guard 동작을 검증한다.
 * RM-044부터는 byte/pixel 상한을 넘는 입력이 image_too_large로 거절되는지도 같이 검증한다.
 *
 * 모든 테스트는 decodeImage와 fileToDataUrl을 deps로 mock 주입해
 * DOM Image.decode()와 실제 FileReader에 의존하지 않게 한다.
 * adapter의 책임 경계만 확인하고, 호출자(UI hook, protocol orchestration)의
 * dispatch/notify 흐름은 다른 테스트가 담당한다.
 */

import { ImageProcessError } from "@cp949/web-image-util";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createImagePipelineError,
  getImageFileInputError,
  type ImagePipelineError,
  isImagePipelineError,
  prepareImageSource,
} from "../../src/image/imagePipeline";
import { MAX_IMAGE_INPUT_BYTES } from "../../src/image/imageSizePolicy";

const processImageMock = vi.hoisted(() => vi.fn());
const fetchImageFormatMock = vi.hoisted(() => vi.fn(async () => "unknown"));
const fetchImageSourceBlobMock = vi.hoisted(() => vi.fn());

vi.mock("@cp949/web-image-util", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@cp949/web-image-util")>();
  return {
    ...actual,
    fetchImageFormat: fetchImageFormatMock,
    fetchImageSourceBlob: async (
      ...args: Parameters<typeof actual.fetchImageSourceBlob>
    ) => {
      fetchImageSourceBlobMock(...args);
      return actual.fetchImageSourceBlob(...args);
    },
    processImage: processImageMock,
  };
});

/*
 * decodeImage mock을 만든다.
 * 테스트마다 width/height를 다르게 주거나 reject로 디코드 실패를 흉내낸다.
 */
function makeDecodeImage(
  result: { width: number; height: number } | { reject: unknown },
) {
  return vi.fn(async (_src: string) => {
    if ("reject" in result) {
      throw result.reject;
    }
    return {
      // adapter는 image 인스턴스를 사용하지 않으므로 더미 객체로 충분하다.
      image: {} as HTMLImageElement,
      width: result.width,
      height: result.height,
    };
  });
}

/*
 * fileToDataUrl mock을 만든다.
 * 성공 시 미리 정한 data URL을, 실패 시 reject를 반환한다.
 */
function makeFileToDataUrl(result: { dataUrl: string } | { reject: unknown }) {
  return vi.fn(async (_file: File) => {
    if ("reject" in result) {
      throw result.reject;
    }
    return result.dataUrl;
  });
}

/*
 * web-image-util 기반 문자열 source 정규화 mock을 만든다.
 * HTTP(S) URL 입력이 decode 전에 data URL로 바뀌는지 확인할 때 사용한다.
 * 항상 ConvertedImageSourceString 객체를 돌려주고, width/height는 옵션이다.
 */
function makeConvertImageSourceStringToDataUrl(
  result:
    | {
        dataUrl: string;
        height?: number;
        width?: number;
      }
    | { reject: unknown },
) {
  return vi.fn(
    async (_src: string, _options?: { abortSignal?: AbortSignal }) => {
      if ("reject" in result) {
        throw result.reject;
      }
      return {
        height: result.height,
        src: result.dataUrl,
        width: result.width,
      };
    },
  );
}

/*
 * 테스트 입력용 File을 만든다.
 * jsdom 환경에서 File 생성이 가능하므로 type/name만 지정해 사용한다.
 */
function makeFile(type: string, name = "input.bin") {
  return new File([new Uint8Array([0])], name, { type });
}

/*
 * promise가 ImagePipelineError로 reject되도록 단언하고 그 error를 반환한다.
 * resolve된 경우는 테스트 의도와 다르므로 즉시 실패시킨다.
 */
async function captureRejection(
  promise: Promise<unknown>,
): Promise<ImagePipelineError> {
  let caught: unknown;
  let didThrow = false;
  try {
    await promise;
  } catch (error) {
    caught = error;
    didThrow = true;
  }
  if (!didThrow) {
    throw new Error("expected promise to reject but it resolved");
  }
  if (!isImagePipelineError(caught)) {
    throw new Error(
      `expected ImagePipelineError but got ${JSON.stringify(caught)}`,
    );
  }
  return caught;
}

/*
 * timeout/abort 검증에서 외부 작업이 끝나지 않는 상황을 만든다.
 * 테스트는 pipeline이 이 promise를 직접 기다리지 않고 자체 중단 경로로 빠지는지 확인한다.
 */
function createNeverSettlingPromise<T>(): Promise<T> {
  return new Promise<T>(() => undefined);
}

describe("prepareImageSource", () => {
  beforeEach(() => {
    fetchImageFormatMock.mockResolvedValue("unknown");
  });

  afterEach(() => {
    fetchImageFormatMock.mockReset();
    fetchImageSourceBlobMock.mockReset();
    processImageMock.mockReset();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("data URL 입력은 decode 결과와 format을 PreparedImageSource로 반환한다", async () => {
    const decodeImage = makeDecodeImage({ width: 320, height: 240 });
    const fileToDataUrl = makeFileToDataUrl({ dataUrl: "unused" });

    const result = await prepareImageSource(
      {
        kind: "dataUrl",
        source: "protocol",
        src: "data:image/png;base64,AAAA",
      },
      { decodeImage, fileToDataUrl },
    );

    expect(result).toEqual({
      src: "data:image/png;base64,AAAA",
      format: "png",
      width: 320,
      height: 240,
    });
    // non-SVG 분기에서는 vectorSource가 set되지 않아야 한다 (late rasterize 대상이 아님).
    expect(result.vectorSource).toBeUndefined();
    expect(decodeImage).toHaveBeenCalledWith("data:image/png;base64,AAAA");
    expect(fileToDataUrl).not.toHaveBeenCalled();
  });

  it("SVG XML 문자열 입력은 SVG data URL로 감싼 뒤 preprocess 경로로 전달한다", async () => {
    const decodeImage = makeDecodeImage({ width: 64, height: 32 });
    const fileToDataUrl = makeFileToDataUrl({ dataUrl: "unused" });
    const preprocessSvgSource = vi.fn((src: string) => ({
      src: src.replace("raw", "safe"),
    }));

    const result = await prepareImageSource(
      {
        kind: "dataUrl",
        source: "protocol",
        src: '<?xml version="1.0"?><!-- fixture --><svg xmlns="http://www.w3.org/2000/svg" width="64" height="32"><rect width="64" height="32" fill="raw"/></svg>',
      },
      { decodeImage, fileToDataUrl, preprocessSvgSource },
    );

    expect(preprocessSvgSource).toHaveBeenCalledWith(
      expect.stringMatching(/^data:image\/svg\+xml;charset=utf-8,/),
    );
    expect(decodeImage).toHaveBeenCalledWith(
      expect.stringMatching(/^data:image\/svg\+xml;charset=utf-8,/),
    );
    expect(result).toMatchObject({
      format: "svg",
      width: 64,
      height: 32,
    });
    expect(result.vectorSource?.src).toMatch(
      /^data:image\/svg\+xml;charset=utf-8,/,
    );
  });

  it("BOM과 DOCTYPE이 붙은 SVG XML 문자열도 SVG preprocess 경로로 전달한다", async () => {
    const decodeImage = makeDecodeImage({ width: 64, height: 32 });
    const fileToDataUrl = makeFileToDataUrl({ dataUrl: "unused" });
    const preprocessSvgSource = vi.fn((src: string) => ({ src }));
    const convertImageSourceStringToDataUrl =
      makeConvertImageSourceStringToDataUrl({
        dataUrl: "data:image/png;base64,SHOULD_NOT_USE",
      });

    await prepareImageSource(
      {
        kind: "dataUrl",
        source: "protocol",
        src: '\uFEFF<!DOCTYPE svg><!-- fixture --><svg xmlns="http://www.w3.org/2000/svg" width="64" height="32"></svg>',
      },
      {
        decodeImage,
        fileToDataUrl,
        preprocessSvgSource,
        convertImageSourceStringToDataUrl,
      },
    );

    expect(convertImageSourceStringToDataUrl).not.toHaveBeenCalled();
    expect(preprocessSvgSource).toHaveBeenCalledWith(
      expect.stringMatching(/^data:image\/svg\+xml;charset=utf-8,/),
    );
  });

  it("internal subset이 있는 DOCTYPE SVG XML도 SVG preprocess 경로로 전달한다", async () => {
    const decodeImage = makeDecodeImage({ width: 64, height: 32 });
    const fileToDataUrl = makeFileToDataUrl({ dataUrl: "unused" });
    const preprocessSvgSource = vi.fn((src: string) => ({ src }));
    const convertImageSourceStringToDataUrl =
      makeConvertImageSourceStringToDataUrl({
        dataUrl: "data:image/png;base64,SHOULD_NOT_USE",
      });

    await prepareImageSource(
      {
        kind: "dataUrl",
        source: "protocol",
        src: `<!DOCTYPE svg [
          <!ENTITY label "1 > 0">
        ]><svg xmlns="http://www.w3.org/2000/svg" width="64" height="32"></svg>`,
      },
      {
        decodeImage,
        fileToDataUrl,
        preprocessSvgSource,
        convertImageSourceStringToDataUrl,
      },
    );

    expect(convertImageSourceStringToDataUrl).not.toHaveBeenCalled();
    expect(preprocessSvgSource).toHaveBeenCalledWith(
      expect.stringMatching(/^data:image\/svg\+xml;charset=utf-8,/),
    );
  });

  it("attribute 없는 self-closing <svg/>도 SVG preprocess 경로로 전달한다", async () => {
    const decodeImage = makeDecodeImage({ width: 1, height: 1 });
    const fileToDataUrl = makeFileToDataUrl({ dataUrl: "unused" });
    const preprocessSvgSource = vi.fn((src: string) => ({ src }));
    const convertImageSourceStringToDataUrl =
      makeConvertImageSourceStringToDataUrl({
        dataUrl: "data:image/png;base64,SHOULD_NOT_USE",
      });

    await prepareImageSource(
      {
        kind: "dataUrl",
        source: "protocol",
        src: "<svg/>",
      },
      {
        decodeImage,
        fileToDataUrl,
        preprocessSvgSource,
        convertImageSourceStringToDataUrl,
      },
    );

    expect(convertImageSourceStringToDataUrl).not.toHaveBeenCalled();
    expect(preprocessSvgSource).toHaveBeenCalledWith(
      expect.stringMatching(/^data:image\/svg\+xml;charset=utf-8,/),
    );
  });

  it("SVG XML 문자열의 raw byte가 입력 한도를 넘으면 image_too_large로 거부한다", async () => {
    const decodeImage = makeDecodeImage({ width: 64, height: 32 });
    const fileToDataUrl = makeFileToDataUrl({ dataUrl: "unused" });
    const preprocessSvgSource = vi.fn((src: string) => ({ src }));
    // raw XML byte가 한도를 1만큼 넘기도록 ASCII 문자로 padding 한다.
    const padding = "x".repeat(MAX_IMAGE_INPUT_BYTES + 1);
    const giant = `<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"><desc>${padding}</desc></svg>`;

    const error = await captureRejection(
      prepareImageSource(
        {
          kind: "dataUrl",
          source: "protocol",
          src: giant,
        },
        {
          decodeImage,
          fileToDataUrl,
          preprocessSvgSource,
        },
      ),
    );

    expect(error.code).toBe("image_too_large");
    expect(decodeImage).not.toHaveBeenCalled();
    expect(preprocessSvgSource).not.toHaveBeenCalled();
  });

  it("SVG XML 문자열은 percent-encoding으로 부풀어도 raw byte가 한도 안이면 통과한다", async () => {
    // 한글 다수 SVG는 encodeURIComponent 후 byte가 약 9배가 되지만, raw XML byte 정책 기준이라 통과한다.
    const decodeImage = makeDecodeImage({ width: 64, height: 32 });
    const fileToDataUrl = makeFileToDataUrl({ dataUrl: "unused" });
    const preprocessSvgSource = vi.fn((src: string) => ({ src }));
    // 한글 한 글자가 UTF-8 3byte이므로 7MB 정도 raw — 한도(20MB) 안.
    // 그러나 percent-encoding 후에는 한 글자가 9byte("%XX%XX%XX")가 되어 약 21MB가 된다.
    const koreanPadding = "가".repeat((7 * 1024 * 1024) / 3);
    const src = `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="32"><desc>${koreanPadding}</desc></svg>`;

    await prepareImageSource(
      {
        kind: "dataUrl",
        source: "protocol",
        src,
      },
      {
        decodeImage,
        fileToDataUrl,
        preprocessSvgSource,
      },
    );

    expect(preprocessSvgSource).toHaveBeenCalledWith(
      expect.stringMatching(/^data:image\/svg\+xml;charset=utf-8,/),
    );
    expect(decodeImage).toHaveBeenCalled();
  });

  it("SVG가 아닌 XML 문자열은 SVG로 오인하지 않고 image_decode_failed로 거부한다", async () => {
    const decodeImage = makeDecodeImage({ width: 320, height: 240 });
    const fileToDataUrl = makeFileToDataUrl({ dataUrl: "unused" });
    const preprocessSvgSource = vi.fn((src: string) => ({ src }));
    const convertImageSourceStringToDataUrl =
      makeConvertImageSourceStringToDataUrl({
        dataUrl: "data:image/png;base64,CONVERTED",
      });
    const src = '<?xml version="1.0"?><note><body>hello</body></note>';

    const error = await captureRejection(
      prepareImageSource(
        {
          kind: "dataUrl",
          source: "protocol",
          src,
        },
        {
          decodeImage,
          fileToDataUrl,
          preprocessSvgSource,
          convertImageSourceStringToDataUrl,
        },
      ),
    );

    expect(error.code).toBe("image_decode_failed");
    expect(convertImageSourceStringToDataUrl).not.toHaveBeenCalled();
    expect(preprocessSvgSource).not.toHaveBeenCalled();
    expect(decodeImage).not.toHaveBeenCalled();
  });

  it("HTTP(S) URL 문자열 입력은 web-image-util 정규화 결과 data URL을 decode한다", async () => {
    const src = "https://example.com/photo.png";
    const decodeImage = makeDecodeImage({ width: 320, height: 240 });
    const fileToDataUrl = makeFileToDataUrl({ dataUrl: "unused" });
    const convertImageSourceStringToDataUrl =
      makeConvertImageSourceStringToDataUrl({
        dataUrl: "data:image/png;base64,CONVERTED",
      });

    const result = await prepareImageSource(
      {
        kind: "dataUrl",
        source: "protocol",
        src,
      },
      {
        decodeImage,
        fileToDataUrl,
        convertImageSourceStringToDataUrl,
      },
    );

    expect(convertImageSourceStringToDataUrl).toHaveBeenCalledWith(src, {
      abortSignal: undefined,
    });
    expect(decodeImage).toHaveBeenCalledWith("data:image/png;base64,CONVERTED");
    expect(result).toEqual({
      src: "data:image/png;base64,CONVERTED",
      format: "png",
      width: 320,
      height: 240,
    });
  });

  it("SVG URL 문자열은 원본 URL 대신 SVG data URL로 정규화해 vectorSource를 보존한다", async () => {
    const decodeImage = makeDecodeImage({ width: 64, height: 32 });
    const fileToDataUrl = makeFileToDataUrl({ dataUrl: "unused" });
    const preprocessSvgSource = vi.fn((src: string) => ({
      src: src.replace("raw", "safe"),
    }));
    const convertImageSourceStringToDataUrl =
      makeConvertImageSourceStringToDataUrl({
        dataUrl: "data:image/png;base64,CONVERTED_SVG",
        height: 32,
        width: 64,
      });
    const fetchMock = vi.fn(async () => {
      return new Response(
        '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="32"><rect fill="raw"/></svg>',
        {
          status: 200,
          headers: {
            "content-type": "image/svg+xml",
          },
        },
      );
    });
    fetchImageFormatMock.mockResolvedValue("svg");
    vi.stubGlobal("fetch", fetchMock);

    const result = await prepareImageSource(
      {
        kind: "dataUrl",
        source: "protocol",
        src: "https://example.com/icons/logo.svg",
      },
      {
        decodeImage,
        fileToDataUrl,
        preprocessSvgSource,
        convertImageSourceStringToDataUrl,
      },
    );

    expect(convertImageSourceStringToDataUrl).not.toHaveBeenCalled();
    expect(preprocessSvgSource).toHaveBeenCalledWith(
      expect.stringMatching(/^data:image\/svg\+xml;charset=utf-8,/),
    );
    expect(decodeImage).toHaveBeenCalledWith(
      expect.stringMatching(/^data:image\/svg\+xml;charset=utf-8,/),
    );
    expect(result).toMatchObject({
      format: "svg",
      width: 64,
      height: 32,
    });
    expect(result.src).toContain("safe");
    expect(result.vectorSource).toEqual({
      kind: "svg",
      src: result.src,
    });
  });

  it("HTTP(S) URL 변환 결과 픽셀이 너무 크면 decode 전에 image_too_large로 거부한다", async () => {
    const decodeImage = makeDecodeImage({ width: 320, height: 240 });
    const fileToDataUrl = makeFileToDataUrl({ dataUrl: "unused" });
    const convertImageSourceStringToDataUrl =
      makeConvertImageSourceStringToDataUrl({
        dataUrl: "data:image/png;base64,CONVERTED",
        height: 4001,
        width: 6000,
      });

    const error = await captureRejection(
      prepareImageSource(
        {
          kind: "dataUrl",
          source: "protocol",
          src: "https://example.com/too-large.png",
        },
        {
          decodeImage,
          fileToDataUrl,
          convertImageSourceStringToDataUrl,
        },
      ),
    );

    expect(error.code).toBe("image_too_large");
    expect(convertImageSourceStringToDataUrl).toHaveBeenCalledWith(
      "https://example.com/too-large.png",
      { abortSignal: undefined },
    );
    expect(decodeImage).not.toHaveBeenCalled();
  });

  it("HTTP(S) URL 문자열 변환에는 pipeline abort signal을 함께 전달한다", async () => {
    const abortController = new AbortController();
    const decodeImage = makeDecodeImage({ width: 320, height: 240 });
    const fileToDataUrl = makeFileToDataUrl({ dataUrl: "unused" });
    const convertImageSourceStringToDataUrl =
      makeConvertImageSourceStringToDataUrl({
        dataUrl: "data:image/png;base64,CONVERTED",
      });

    await prepareImageSource(
      {
        kind: "dataUrl",
        source: "protocol",
        src: "https://example.com/images/photo.png",
        abortSignal: abortController.signal,
      },
      {
        decodeImage,
        fileToDataUrl,
        convertImageSourceStringToDataUrl,
      },
    );

    expect(convertImageSourceStringToDataUrl).toHaveBeenCalledWith(
      "https://example.com/images/photo.png",
      { abortSignal: abortController.signal },
    );
  });

  it("기본 HTTP(S) URL 변환은 URL을 그대로 fetch하고 byte 한도를 먼저 적용한다", async () => {
    const decodeImage = makeDecodeImage({ width: 320, height: 240 });
    const fileToDataUrl = makeFileToDataUrl({ dataUrl: "unused" });
    const fetchMock = vi.fn(async () => {
      return new Response(null, {
        status: 200,
        headers: {
          "content-length": String(MAX_IMAGE_INPUT_BYTES + 1),
          "content-type": "image/jpeg",
        },
      });
    });
    vi.stubGlobal("fetch", fetchMock);

    const error = await captureRejection(
      prepareImageSource(
        {
          kind: "dataUrl",
          source: "protocol",
          src: "https://cdn.example.com/images/too-large.jpg",
        },
        {
          decodeImage,
          fileToDataUrl,
        },
      ),
    );

    expect(error.code).toBe("image_too_large");
    expect(fetchMock).toHaveBeenCalledWith(
      "https://cdn.example.com/images/too-large.jpg",
      {
        credentials: "omit",
        method: "GET",
        mode: "cors",
        signal: expect.any(AbortSignal),
      },
    );
    expect(decodeImage).not.toHaveBeenCalled();
  });

  it.each(["images/photo.jpg", "/images/photo.jpg"])(
    "상대 URL 문자열 %s는 fetch 전에 image_decode_failed로 거부한다",
    async (src) => {
      const decodeImage = makeDecodeImage({ width: 320, height: 240 });
      const fileToDataUrl = makeFileToDataUrl({ dataUrl: "unused" });
      const fetchMock = vi.fn();
      vi.stubGlobal("fetch", fetchMock);

      const error = await captureRejection(
        prepareImageSource(
          {
            kind: "dataUrl",
            source: "protocol",
            src,
          },
          {
            decodeImage,
            fileToDataUrl,
          },
        ),
      );

      expect(error.code).toBe("image_decode_failed");
      expect(fetchMock).not.toHaveBeenCalled();
      expect(decodeImage).not.toHaveBeenCalled();
    },
  );

  it("형식을 알 수 없는 URL Blob은 인증 정보 없이 fetch해 PNG data URL로 변환한 뒤 decode한다", async () => {
    const decodeImage = makeDecodeImage({ width: 320, height: 240 });
    const fileToDataUrl = makeFileToDataUrl({ dataUrl: "unused" });
    const fetchMock = vi.fn(async () => {
      return new Response(new Uint8Array([1, 2, 3]), {
        status: 200,
        headers: {
          "content-type": "image/jpeg",
        },
      });
    });
    const toDataURL = vi.fn(async () => ({
      dataURL: "data:image/png;base64,CONVERTED",
      height: 240,
      width: 320,
    }));
    processImageMock.mockReturnValue({ toDataURL });
    vi.stubGlobal("fetch", fetchMock);

    const result = await prepareImageSource(
      {
        kind: "dataUrl",
        source: "protocol",
        src: "https://cdn.example.com/photo.jpg",
      },
      {
        decodeImage,
        fileToDataUrl,
      },
    );

    expect(fetchMock).toHaveBeenCalledWith(
      "https://cdn.example.com/photo.jpg",
      {
        credentials: "omit",
        method: "GET",
        mode: "cors",
        signal: expect.any(AbortSignal),
      },
    );
    expect(fetchImageSourceBlobMock).toHaveBeenCalledWith(
      "https://cdn.example.com/photo.jpg",
      expect.objectContaining({
        allowedProtocols: ["http:", "https:"],
        fetchOptions: {
          credentials: "omit",
          mode: "cors",
        },
        maxBytes: MAX_IMAGE_INPUT_BYTES,
        timeoutMs: 30_000,
      }),
    );
    expect(processImageMock).toHaveBeenCalledWith(expect.any(Blob), {
      allowedProtocols: ["http:", "https:"],
      abortSignal: expect.any(AbortSignal),
      crossOrigin: "anonymous",
      fetchTimeoutMs: 30_000,
      maxSourceBytes: MAX_IMAGE_INPUT_BYTES,
    });
    expect(processImageMock.mock.calls[0]?.[0]).toMatchObject({
      type: "image/jpeg",
    });
    expect(toDataURL).toHaveBeenCalledWith({ format: "png" });
    expect(decodeImage).toHaveBeenCalledWith("data:image/png;base64,CONVERTED");
    expect(result).toEqual({
      src: "data:image/png;base64,CONVERTED",
      format: "png",
      width: 320,
      height: 240,
    });
  });

  it.each([
    ["png", [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], "image/png"],
    ["jpeg", [0xff, 0xd8, 0xff, 0xd9], "image/jpeg"],
    ["gif", [0x47, 0x49, 0x46, 0x38, 0x39, 0x61], "image/gif"],
    [
      "webp",
      [0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50],
      "image/webp",
    ],
    ["unknown", [0x42, 0x4d, 0, 0, 0, 0, 0, 0, 0, 0], "image/bmp"],
  ])(
    "%s format으로 읽는 raster URL은 응답 MIME과 무관하게 원본 그대로 data URL로 읽는다",
    async (format, magic, mimeType) => {
      // BMP는 editor format 목록에 없어 file 입력과 같이 unknown이 된다.
      const decodeImage = makeDecodeImage({ width: 320, height: 240 });
      const bytes = new Uint8Array(magic);
      vi.stubGlobal(
        "fetch",
        vi.fn(async () => {
          return new Response(bytes, {
            status: 200,
            headers: { "content-type": "application/octet-stream" },
          });
        }),
      );
      const expectedSrc = `data:${mimeType};base64,${btoa(String.fromCharCode(...bytes))}`;

      const result = await prepareImageSource(
        {
          kind: "dataUrl",
          source: "protocol",
          src: "https://cdn.example.com/asset?id=1",
        },
        { decodeImage },
      );

      expect(processImageMock).not.toHaveBeenCalled();
      expect(result).toMatchObject({ src: expectedSrc, format });
    },
  );

  it("원본이 20MB 안인 JPEG URL은 PNG로 다시 인코딩하면 20MB를 넘어도 로드한다", async () => {
    const decodeImage = makeDecodeImage({ width: 4000, height: 3000 });
    // PNG 재인코딩이 일어나면 입력 byte 상한을 넘는 결과가 나오도록 만든다.
    processImageMock.mockReturnValue({
      toDataURL: vi.fn(async () => ({
        dataURL: `data:image/png;base64,${"A".repeat(28 * 1024 * 1024)}`,
        height: 3000,
        width: 4000,
      })),
    });
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        return new Response(new Uint8Array([0xff, 0xd8, 0xff, 0xd9]), {
          status: 200,
          headers: { "content-type": "image/jpeg" },
        });
      }),
    );

    const result = await prepareImageSource(
      {
        kind: "dataUrl",
        source: "protocol",
        src: "https://cdn.example.com/photo.jpg",
      },
      { decodeImage },
    );

    expect(result).toMatchObject({ format: "jpeg", width: 4000 });
  });

  it("포맷 판정이 unknown인 .svg 경로 URL은 확장자 fallback으로 SVG data URL 정규화를 시도한다", async () => {
    const decodeImage = makeDecodeImage({ width: 64, height: 32 });
    const fileToDataUrl = makeFileToDataUrl({ dataUrl: "unused" });
    const preprocessSvgSource = vi.fn((src: string) => ({ src }));
    const fetchMock = vi.fn(async () => {
      return new Response(
        '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="32"></svg>',
        {
          status: 200,
          headers: {
            "content-type": "image/svg+xml",
          },
        },
      );
    });
    vi.stubGlobal("fetch", fetchMock);

    const result = await prepareImageSource(
      {
        kind: "dataUrl",
        source: "protocol",
        src: "https://example.com/icons/logo.svg",
      },
      {
        decodeImage,
        fileToDataUrl,
        preprocessSvgSource,
      },
    );

    expect(fetchImageFormatMock).toHaveBeenCalledWith(
      "https://example.com/icons/logo.svg",
      expect.objectContaining({
        sniffBytes: 4096,
      }),
    );
    expect(fetchMock).toHaveBeenCalledWith(
      "https://example.com/icons/logo.svg",
      expect.objectContaining({
        credentials: "omit",
        method: "GET",
        mode: "cors",
      }),
    );
    expect(processImageMock).not.toHaveBeenCalled();
    expect(decodeImage).toHaveBeenCalledWith(
      expect.stringMatching(/^data:image\/svg\+xml;charset=utf-8,/),
    );
    expect(result).toMatchObject({
      format: "svg",
      width: 64,
      height: 32,
    });
    expect(result.vectorSource).toEqual({
      kind: "svg",
      src: result.src,
    });
  });

  it("확장자 없는 SVG URL도 포맷 판정 후 SVG data URL로 정규화한다", async () => {
    const decodeImage = makeDecodeImage({ width: 64, height: 32 });
    const fileToDataUrl = makeFileToDataUrl({ dataUrl: "unused" });
    const preprocessSvgSource = vi.fn((src: string) => ({ src }));
    const fetchMock = vi.fn(async () => {
      return new Response(
        '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="32"></svg>',
        {
          status: 200,
          headers: {
            "content-type": "image/svg+xml",
          },
        },
      );
    });
    fetchImageFormatMock.mockResolvedValue("svg");
    vi.stubGlobal("fetch", fetchMock);

    const result = await prepareImageSource(
      {
        kind: "dataUrl",
        source: "protocol",
        src: "https://example.com/asset?id=logo",
      },
      {
        decodeImage,
        fileToDataUrl,
        preprocessSvgSource,
      },
    );

    expect(fetchImageFormatMock).toHaveBeenCalledWith(
      "https://example.com/asset?id=logo",
      expect.objectContaining({
        sniffBytes: 4096,
      }),
    );
    expect(processImageMock).not.toHaveBeenCalled();
    expect(decodeImage).toHaveBeenCalledWith(
      expect.stringMatching(/^data:image\/svg\+xml;charset=utf-8,/),
    );
    expect(result).toMatchObject({
      format: "svg",
      width: 64,
      height: 32,
    });
    expect(result.vectorSource).toEqual({
      kind: "svg",
      src: result.src,
    });
  });

  it("포맷 판정이 unknown인 확장자 없는 SVG URL도 본문 확인 후 SVG data URL로 정규화한다", async () => {
    const decodeImage = makeDecodeImage({ width: 81, height: 113 });
    const fileToDataUrl = makeFileToDataUrl({ dataUrl: "unused" });
    const preprocessSvgSource = vi.fn((src: string) => ({ src }));
    const fetchMock = vi.fn(async () => {
      return new Response(
        '<svg xmlns="http://www.w3.org/2000/svg" width="81" height="113"></svg>',
        {
          status: 200,
          headers: {
            "content-type": "application/octet-stream",
          },
        },
      );
    });
    const toDataURL = vi.fn(async () => ({
      dataURL: "data:image/png;base64,CONVERTED_PNG",
      height: 113,
      width: 81,
    }));
    fetchImageFormatMock.mockResolvedValue("unknown");
    processImageMock.mockReturnValue({ toDataURL });
    vi.stubGlobal("fetch", fetchMock);

    const result = await prepareImageSource(
      {
        kind: "dataUrl",
        source: "protocol",
        src: "https://example.com/asset?id=logo",
      },
      {
        decodeImage,
        fileToDataUrl,
        preprocessSvgSource,
      },
    );

    expect(fetchImageFormatMock).toHaveBeenCalledWith(
      "https://example.com/asset?id=logo",
      expect.objectContaining({
        sniffBytes: 4096,
      }),
    );
    expect(processImageMock).not.toHaveBeenCalled();
    expect(toDataURL).not.toHaveBeenCalled();
    expect(decodeImage).toHaveBeenCalledWith(
      expect.stringMatching(/^data:image\/svg\+xml;charset=utf-8,/),
    );
    expect(result).toMatchObject({
      format: "svg",
      width: 81,
      height: 113,
    });
    expect(result.vectorSource).toEqual({
      kind: "svg",
      src: result.src,
    });
  });

  it(".svg 경로 URL도 실제 포맷이 SVG가 아니면 PNG 변환 경로로 보낸다", async () => {
    const decodeImage = makeDecodeImage({ width: 64, height: 32 });
    const fileToDataUrl = makeFileToDataUrl({ dataUrl: "unused" });
    const fetchMock = vi.fn(async () => {
      return new Response(new Uint8Array([1, 2, 3]), {
        status: 200,
        headers: {
          "content-type": "image/png",
        },
      });
    });
    const toDataURL = vi.fn(async () => ({
      dataURL: "data:image/png;base64,CONVERTED_PNG",
      height: 32,
      width: 64,
    }));
    fetchImageFormatMock.mockResolvedValue("png");
    processImageMock.mockReturnValue({ toDataURL });
    vi.stubGlobal("fetch", fetchMock);

    const result = await prepareImageSource(
      {
        kind: "dataUrl",
        source: "protocol",
        src: "https://example.com/icons/logo.svg",
      },
      {
        decodeImage,
        fileToDataUrl,
      },
    );

    expect(fetchImageFormatMock).toHaveBeenCalledWith(
      "https://example.com/icons/logo.svg",
      expect.objectContaining({
        sniffBytes: 4096,
      }),
    );
    expect(processImageMock.mock.calls[0]?.[0]).toMatchObject({
      type: "image/png",
    });
    expect(toDataURL).toHaveBeenCalledWith({ format: "png" });
    expect(result).toEqual({
      src: "data:image/png;base64,CONVERTED_PNG",
      format: "png",
      width: 64,
      height: 32,
    });
  });

  it(".svg 경로 URL의 실제 포맷이 PNG이면 MIME 없는 변환 응답도 SVG로 보정하지 않는다", async () => {
    const decodeImage = makeDecodeImage({ width: 64, height: 32 });
    const fileToDataUrl = makeFileToDataUrl({ dataUrl: "unused" });
    const fetchMock = vi.fn(async () => {
      return new Response(new Uint8Array([1, 2, 3]), {
        status: 200,
      });
    });
    const toDataURL = vi.fn(async () => ({
      dataURL: "data:image/png;base64,CONVERTED_PNG",
      height: 32,
      width: 64,
    }));
    fetchImageFormatMock.mockResolvedValue("png");
    processImageMock.mockReturnValue({ toDataURL });
    vi.stubGlobal("fetch", fetchMock);

    await prepareImageSource(
      {
        kind: "dataUrl",
        source: "protocol",
        src: "https://example.com/icons/logo.svg",
      },
      {
        decodeImage,
        fileToDataUrl,
      },
    );

    expect(processImageMock.mock.calls[0]?.[0]).toMatchObject({
      type: "",
    });
    expect(toDataURL).toHaveBeenCalledWith({ format: "png" });
  });

  it("HTTP(S)가 아닌 fetchable URL source는 fetch 전에 image_decode_failed로 거부한다", async () => {
    const decodeImage = makeDecodeImage({ width: 320, height: 240 });
    const fileToDataUrl = makeFileToDataUrl({ dataUrl: "unused" });
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const error = await captureRejection(
      prepareImageSource(
        {
          kind: "dataUrl",
          source: "protocol",
          src: "blob:https://editor.example.com/id",
        },
        {
          decodeImage,
          fileToDataUrl,
        },
      ),
    );

    expect(error.code).toBe("image_decode_failed");
    expect(fetchMock).not.toHaveBeenCalled();
    expect(decodeImage).not.toHaveBeenCalled();
  });

  it("기본 HTTP(S) URL 변환은 Content-Length가 없어도 stream 누적 byte 한도를 적용한다", async () => {
    const decodeImage = makeDecodeImage({ width: 320, height: 240 });
    const fileToDataUrl = makeFileToDataUrl({ dataUrl: "unused" });
    let didCancelStream = false;
    let didPushFirstChunk = false;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (!didPushFirstChunk) {
          didPushFirstChunk = true;
          controller.enqueue(new Uint8Array(MAX_IMAGE_INPUT_BYTES));
          return;
        }
        controller.enqueue(new Uint8Array([1]));
      },
      cancel() {
        didCancelStream = true;
      },
    });
    const fetchMock = vi.fn(async () => {
      return new Response(stream, {
        status: 200,
        headers: {
          "content-type": "image/jpeg",
        },
      });
    });
    vi.stubGlobal("fetch", fetchMock);

    const error = await captureRejection(
      prepareImageSource(
        {
          kind: "dataUrl",
          source: "protocol",
          src: "https://example.com/images/stream-too-large.jpg",
        },
        {
          decodeImage,
          fileToDataUrl,
        },
      ),
    );

    expect(error.code).toBe("image_too_large");
    expect(didCancelStream).toBe(true);
    expect(decodeImage).not.toHaveBeenCalled();
  });

  it("기본 HTTP(S) URL 변환은 fetch 실패를 direct image fallback 없이 image_decode_failed로 매핑한다", async () => {
    const abortController = new AbortController();
    const decodeImage = makeDecodeImage({ width: 320, height: 240 });
    const fileToDataUrl = makeFileToDataUrl({ dataUrl: "unused" });
    const fetchMock = vi.fn(async () => {
      throw new TypeError("CORS failed");
    });
    vi.stubGlobal("fetch", fetchMock);

    const error = await captureRejection(
      prepareImageSource(
        {
          kind: "dataUrl",
          source: "protocol",
          src: "https://cdn.example.com/photo.jpg",
          abortSignal: abortController.signal,
        },
        {
          decodeImage,
          fileToDataUrl,
        },
      ),
    );

    expect(error.code).toBe("image_decode_failed");
    expect(fetchMock).toHaveBeenCalledWith(
      "https://cdn.example.com/photo.jpg",
      {
        credentials: "omit",
        method: "GET",
        mode: "cors",
        signal: expect.any(AbortSignal),
      },
    );
    expect(decodeImage).not.toHaveBeenCalled();
  });

  it("기본 HTTP(S) URL 변환은 fetch가 멈추면 timeout 후 image_decode_failed로 거부한다", async () => {
    vi.useFakeTimers();
    const decodeImage = makeDecodeImage({ width: 320, height: 240 });
    const fileToDataUrl = makeFileToDataUrl({ dataUrl: "unused" });
    const fetchMock = vi.fn((_src: string, init?: RequestInit) => {
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener(
          "abort",
          () => {
            reject(
              new DOMException("The operation was aborted.", "AbortError"),
            );
          },
          { once: true },
        );
      });
    });
    vi.stubGlobal("fetch", fetchMock);

    const promise = captureRejection(
      prepareImageSource(
        {
          kind: "dataUrl",
          source: "protocol",
          src: "https://cdn.example.com/hangs.jpg",
        },
        {
          decodeImage,
          fileToDataUrl,
        },
      ),
    );

    await vi.advanceTimersByTimeAsync(30_000);
    const error = await promise;

    expect(error.code).toBe("image_decode_failed");
    expect(fetchMock).toHaveBeenCalledWith(
      "https://cdn.example.com/hangs.jpg",
      {
        credentials: "omit",
        method: "GET",
        mode: "cors",
        signal: expect.any(AbortSignal),
      },
    );
    expect(decodeImage).not.toHaveBeenCalled();
  });

  it("기본 HTTP(S) URL 변환은 PNG data URL 변환이 멈춰도 timeout 후 image_decode_failed로 거부한다", async () => {
    vi.useFakeTimers();
    const decodeImage = makeDecodeImage({ width: 320, height: 240 });
    const fileToDataUrl = makeFileToDataUrl({ dataUrl: "unused" });
    const fetchMock = vi.fn(async () => {
      return new Response(new Uint8Array([1, 2, 3]), {
        status: 200,
        headers: {
          "content-type": "image/jpeg",
        },
      });
    });
    const toDataURL = vi.fn(() => createNeverSettlingPromise<never>());
    processImageMock.mockReturnValue({ toDataURL });
    vi.stubGlobal("fetch", fetchMock);

    const promise = captureRejection(
      prepareImageSource(
        {
          kind: "dataUrl",
          source: "protocol",
          src: "https://cdn.example.com/hangs-after-fetch.jpg",
        },
        {
          decodeImage,
          fileToDataUrl,
        },
      ),
    );

    await vi.advanceTimersByTimeAsync(30_000);
    const error = await promise;

    expect(error.code).toBe("image_decode_failed");
    expect(processImageMock).toHaveBeenCalledWith(expect.any(Blob), {
      allowedProtocols: ["http:", "https:"],
      abortSignal: expect.any(AbortSignal),
      crossOrigin: "anonymous",
      fetchTimeoutMs: 30_000,
      maxSourceBytes: MAX_IMAGE_INPUT_BYTES,
    });
    expect(toDataURL).toHaveBeenCalledWith({ format: "png" });
    expect(decodeImage).not.toHaveBeenCalled();
  });

  it("HTTP(S) URL 변환 결과는 원본 byte를 통과해도 PNG payload byte가 크면 거부한다", async () => {
    const decodeImage = makeDecodeImage({ width: 320, height: 240 });
    const fileToDataUrl = makeFileToDataUrl({ dataUrl: "unused" });
    const convertedPayload = "A".repeat(28 * 1024 * 1024);
    const convertImageSourceStringToDataUrl =
      makeConvertImageSourceStringToDataUrl({
        dataUrl: `data:image/png;base64,${convertedPayload}`,
        height: 240,
        width: 320,
      });

    const error = await captureRejection(
      prepareImageSource(
        {
          kind: "dataUrl",
          source: "protocol",
          src: "https://example.com/images/compressed-photo.jpg",
        },
        {
          decodeImage,
          fileToDataUrl,
          convertImageSourceStringToDataUrl,
        },
      ),
    );

    expect(error.code).toBe("image_too_large");
    expect(decodeImage).not.toHaveBeenCalled();
  });

  it("HTTP(S) URL 변환 결과에 크기 metadata가 없으면 변환된 data URL을 decode한다", async () => {
    const decodeImage = makeDecodeImage({ width: 320, height: 240 });
    const fileToDataUrl = makeFileToDataUrl({ dataUrl: "unused" });
    const convertImageSourceStringToDataUrl =
      makeConvertImageSourceStringToDataUrl({
        dataUrl: "data:image/png;base64,CONVERTED",
      });

    const result = await prepareImageSource(
      {
        kind: "dataUrl",
        source: "protocol",
        src: "https://example.com/photo.png",
      },
      {
        decodeImage,
        fileToDataUrl,
        convertImageSourceStringToDataUrl,
      },
    );

    expect(result).toEqual({
      src: "data:image/png;base64,CONVERTED",
      format: "png",
      width: 320,
      height: 240,
    });
    expect(decodeImage).toHaveBeenCalledWith("data:image/png;base64,CONVERTED");
  });

  it("HTTP(S) URL 변환 중 source byte 제한 초과는 image_too_large로 매핑한다", async () => {
    const decodeImage = makeDecodeImage({ width: 320, height: 240 });
    const fileToDataUrl = makeFileToDataUrl({ dataUrl: "unused" });
    const convertImageSourceStringToDataUrl =
      makeConvertImageSourceStringToDataUrl({
        reject: {
          code: "SOURCE_BYTES_EXCEEDED",
          message: "Image source is too large.",
        },
      });

    const error = await captureRejection(
      prepareImageSource(
        {
          kind: "dataUrl",
          source: "protocol",
          src: "https://example.com/too-large.png",
        },
        {
          decodeImage,
          fileToDataUrl,
          convertImageSourceStringToDataUrl,
        },
      ),
    );

    expect(error.code).toBe("image_too_large");
    expect(error.message).toBe(
      "Image is too large. Choose an image up to 20 MB.",
    );
    expect(decodeImage).not.toHaveBeenCalled();
  });

  it("web-image-util의 source byte 제한 코드는 image_too_large로 매핑한다", async () => {
    const decodeImage = makeDecodeImage({ width: 320, height: 240 });
    const fileToDataUrl = makeFileToDataUrl({ dataUrl: "unused" });
    const convertImageSourceStringToDataUrl =
      makeConvertImageSourceStringToDataUrl({
        reject: new ImageProcessError(
          "Image source is too large.",
          "SOURCE_BYTES_EXCEEDED",
          {
            details: {
              actualBytes: MAX_IMAGE_INPUT_BYTES + 1,
              maxBytes: MAX_IMAGE_INPUT_BYTES,
            },
          },
        ),
      });

    const error = await captureRejection(
      prepareImageSource(
        {
          kind: "dataUrl",
          source: "protocol",
          src: "https://example.com/too-large.png",
        },
        {
          decodeImage,
          fileToDataUrl,
          convertImageSourceStringToDataUrl,
        },
      ),
    );

    expect(error.code).toBe("image_too_large");
    expect(decodeImage).not.toHaveBeenCalled();
  });

  it("web-image-util의 SVG byte 제한 코드는 image_too_large와 SVG 전용 메시지로 매핑한다", async () => {
    const decodeImage = makeDecodeImage({ width: 320, height: 240 });
    const fileToDataUrl = makeFileToDataUrl({ dataUrl: "unused" });
    const convertImageSourceStringToDataUrl =
      makeConvertImageSourceStringToDataUrl({
        reject: new ImageProcessError(
          "SVG input size exceeds the maximum allowed",
          "SVG_BYTES_EXCEEDED",
          {
            details: {
              actualBytes: MAX_IMAGE_INPUT_BYTES + 1,
              maxBytes: MAX_IMAGE_INPUT_BYTES,
            },
          },
        ),
      });

    const error = await captureRejection(
      prepareImageSource(
        {
          kind: "dataUrl",
          source: "protocol",
          src: "https://example.com/asset?id=too-large-svg",
        },
        {
          decodeImage,
          fileToDataUrl,
          convertImageSourceStringToDataUrl,
        },
      ),
    );

    expect(error.code).toBe("image_too_large");
    expect(error.message).toBe(
      "SVG image is too large. Choose an SVG up to 10 MiB.",
    );
    expect(decodeImage).not.toHaveBeenCalled();
  });

  it("HTTP(S) URL 변환 중 일반 source load 실패는 image_decode_failed로 매핑한다", async () => {
    const decodeImage = makeDecodeImage({ width: 320, height: 240 });
    const fileToDataUrl = makeFileToDataUrl({ dataUrl: "unused" });
    const convertImageSourceStringToDataUrl =
      makeConvertImageSourceStringToDataUrl({
        reject: new ImageProcessError(
          "Failed to load image: https://example.com/photo.png",
          "SOURCE_LOAD_FAILED",
        ),
      });

    const error = await captureRejection(
      prepareImageSource(
        {
          kind: "dataUrl",
          source: "protocol",
          src: "https://example.com/photo.png",
        },
        {
          decodeImage,
          fileToDataUrl,
          convertImageSourceStringToDataUrl,
        },
      ),
    );

    expect(error.code).toBe("image_decode_failed");
    expect(decodeImage).not.toHaveBeenCalled();
  });

  it("일반 source load 실패 메시지에 bytes와 제한 숫자가 있어도 image_decode_failed로 유지한다", async () => {
    const decodeImage = makeDecodeImage({ width: 320, height: 240 });
    const fileToDataUrl = makeFileToDataUrl({ dataUrl: "unused" });
    const convertImageSourceStringToDataUrl =
      makeConvertImageSourceStringToDataUrl({
        reject: new ImageProcessError(
          `Failed to load image: https://example.com/${MAX_IMAGE_INPUT_BYTES}-bytes.png`,
          "SOURCE_LOAD_FAILED",
        ),
      });

    const error = await captureRejection(
      prepareImageSource(
        {
          kind: "dataUrl",
          source: "protocol",
          src: `https://example.com/${MAX_IMAGE_INPUT_BYTES}-bytes.png`,
        },
        {
          decodeImage,
          fileToDataUrl,
          convertImageSourceStringToDataUrl,
        },
      ),
    );

    expect(error.code).toBe("image_decode_failed");
    expect(decodeImage).not.toHaveBeenCalled();
  });

  it("string source 변환에서 invalid_image가 throw되어도 host에는 image_decode_failed로 노출한다", async () => {
    // INTEGRATION.md에 정의된 "string source 경로에서 invalid_image는 미도달" 단언을
    // mapping 단에서 강제로 잠근다. file 입력 전용 lifecycle code가 protocol 표면으로 새 나가지 않게 한다.
    const decodeImage = makeDecodeImage({ width: 320, height: 240 });
    const fileToDataUrl = makeFileToDataUrl({ dataUrl: "unused" });
    const convertImageSourceStringToDataUrl =
      makeConvertImageSourceStringToDataUrl({
        reject: createImagePipelineError(
          "invalid_image",
          "should not be exposed",
        ),
      });

    const error = await captureRejection(
      prepareImageSource(
        {
          kind: "dataUrl",
          source: "protocol",
          src: "https://example.com/photo.png",
        },
        {
          decodeImage,
          fileToDataUrl,
          convertImageSourceStringToDataUrl,
        },
      ),
    );

    expect(error.code).toBe("image_decode_failed");
    expect(decodeImage).not.toHaveBeenCalled();
  });

  it.each(["FILE_TOO_LARGE", "DIMENSION_TOO_LARGE"])(
    "HTTP(S) URL 변환 중 %s 에러는 image_too_large로 매핑한다",
    async (code) => {
      const decodeImage = makeDecodeImage({ width: 320, height: 240 });
      const fileToDataUrl = makeFileToDataUrl({ dataUrl: "unused" });
      const convertImageSourceStringToDataUrl =
        makeConvertImageSourceStringToDataUrl({
          reject: {
            code,
            message: "source is too large",
          },
        });

      const error = await captureRejection(
        prepareImageSource(
          {
            kind: "dataUrl",
            source: "protocol",
            src: "https://example.com/too-large.png",
          },
          {
            decodeImage,
            fileToDataUrl,
            convertImageSourceStringToDataUrl,
          },
        ),
      );

      expect(error.code).toBe("image_too_large");
      expect(decodeImage).not.toHaveBeenCalled();
    },
  );

  it("빈 문자열 data URL도 clear가 아니라 decode 경로로 전달한다", async () => {
    const decodeImage = makeDecodeImage({ reject: new Error("boom") });
    const fileToDataUrl = makeFileToDataUrl({ dataUrl: "unused" });

    // 빈 문자열은 사용자 의도가 모호하므로 adapter는 자체적으로 clear로 해석하지 않고
    // decodeImage에 그대로 위임한다. 실패하면 image_decode_failed로 매핑된다.
    await expect(
      prepareImageSource(
        { kind: "dataUrl", source: "protocol", src: "" },
        { decodeImage, fileToDataUrl },
      ),
    ).rejects.toMatchObject({ code: "image_decode_failed" });

    expect(decodeImage).toHaveBeenCalledTimes(1);
    expect(decodeImage).toHaveBeenCalledWith("");
  });

  it("non-image File은 invalid_image로 거부하고 FileReader를 실행하지 않는다", async () => {
    const decodeImage = makeDecodeImage({ width: 1, height: 1 });
    const fileToDataUrl = makeFileToDataUrl({ dataUrl: "unused" });
    const file = makeFile("application/pdf", "document.pdf");

    const error = await captureRejection(
      prepareImageSource(
        { kind: "file", source: "ui", file },
        { decodeImage, fileToDataUrl },
      ),
    );

    expect(error.code).toBe("invalid_image");
    expect(error.message).toBe("Choose an image file to continue.");
    // invalid file은 FileReader 호출 비용을 들이지 않고 즉시 거부해야 한다.
    expect(fileToDataUrl).not.toHaveBeenCalled();
    expect(decodeImage).not.toHaveBeenCalled();
  });

  it("image File은 data URL 변환 후 decode 결과를 반환한다", async () => {
    const decodeImage = makeDecodeImage({ width: 100, height: 50 });
    const fileToDataUrl = makeFileToDataUrl({
      dataUrl: "data:image/jpeg;base64,ZZZ",
    });
    const file = makeFile("image/jpeg", "photo.jpg");

    const result = await prepareImageSource(
      { kind: "file", source: "ui", file },
      { decodeImage, fileToDataUrl },
    );

    expect(fileToDataUrl).toHaveBeenCalledWith(file);
    expect(decodeImage).toHaveBeenCalledWith("data:image/jpeg;base64,ZZZ");
    expect(result).toEqual({
      src: "data:image/jpeg;base64,ZZZ",
      format: "jpeg",
      width: 100,
      height: 50,
    });
    expect(result.vectorSource).toBeUndefined();
  });

  it("FileReader 실패는 image_decode_failed로 매핑한다", async () => {
    const decodeImage = makeDecodeImage({ width: 1, height: 1 });
    const fileToDataUrl = makeFileToDataUrl({
      reject: new Error("file read failed"),
    });
    const file = makeFile("image/png");

    const error = await captureRejection(
      prepareImageSource(
        { kind: "file", source: "ui", file },
        { decodeImage, fileToDataUrl },
      ),
    );

    expect(error.code).toBe("image_decode_failed");
    expect(error.message).toBe("The image could not be read.");
    // FileReader 실패 시 decode까지 진행하지 않는다.
    expect(decodeImage).not.toHaveBeenCalled();
  });

  it("decode 실패는 image_decode_failed로 매핑한다", async () => {
    const decodeImage = makeDecodeImage({ reject: new Error("decode failed") });
    const fileToDataUrl = makeFileToDataUrl({ dataUrl: "unused" });

    const error = await captureRejection(
      prepareImageSource(
        {
          kind: "dataUrl",
          source: "protocol",
          src: "data:image/png;base64,AAAA",
        },
        { decodeImage, fileToDataUrl },
      ),
    );

    expect(error.code).toBe("image_decode_failed");
    expect(error.message).toBe("Image could not be decoded.");
  });

  it("SVG data URL 입력은 preprocessSvgSource로 정제된 src를 decode한다", async () => {
    const decodeImage = makeDecodeImage({ width: 64, height: 32 });
    const fileToDataUrl = makeFileToDataUrl({ dataUrl: "unused" });
    const preprocessSvgSource = vi.fn((src: string) => ({
      src: src.replace("raw", "safe"),
    }));

    const result = await prepareImageSource(
      {
        kind: "dataUrl",
        source: "protocol",
        src: "data:image/svg+xml;charset=utf-8,raw",
      },
      { decodeImage, fileToDataUrl, preprocessSvgSource },
    );

    // SVG 입력은 preprocess 후의 src로만 decode된다.
    expect(preprocessSvgSource).toHaveBeenCalledTimes(1);
    expect(preprocessSvgSource).toHaveBeenCalledWith(
      "data:image/svg+xml;charset=utf-8,raw",
    );
    expect(decodeImage).toHaveBeenCalledWith(
      "data:image/svg+xml;charset=utf-8,safe",
    );
    // SVG 분기는 정제된 src와 동일한 vectorSource를 반환해 late rasterize에서 재사용한다.
    expect(result).toEqual({
      src: "data:image/svg+xml;charset=utf-8,safe",
      format: "svg",
      width: 64,
      height: 32,
      vectorSource: {
        kind: "svg",
        src: "data:image/svg+xml;charset=utf-8,safe",
      },
    });
  });

  it("SVG file 입력은 fileToDataUrl 후 preprocessSvgSource를 거쳐 decode된다", async () => {
    const decodeImage = makeDecodeImage({ width: 16, height: 16 });
    const fileToDataUrl = makeFileToDataUrl({
      dataUrl: "data:image/svg+xml;charset=utf-8,raw-file",
    });
    const preprocessSvgSource = vi.fn(() => ({
      src: "data:image/svg+xml;charset=utf-8,safe-file",
    }));
    const file = makeFile("image/svg+xml", "icon.svg");

    const result = await prepareImageSource(
      { kind: "file", source: "ui", file },
      { decodeImage, fileToDataUrl, preprocessSvgSource },
    );

    expect(fileToDataUrl).toHaveBeenCalledWith(file);
    expect(preprocessSvgSource).toHaveBeenCalledWith(
      "data:image/svg+xml;charset=utf-8,raw-file",
    );
    expect(decodeImage).toHaveBeenCalledWith(
      "data:image/svg+xml;charset=utf-8,safe-file",
    );
    expect(result).toEqual({
      src: "data:image/svg+xml;charset=utf-8,safe-file",
      format: "svg",
      width: 16,
      height: 16,
      vectorSource: {
        kind: "svg",
        src: "data:image/svg+xml;charset=utf-8,safe-file",
      },
    });
  });

  it("SVG preprocess가 image_decode_failed를 던지면 같은 코드로 reject하고 decode를 호출하지 않는다", async () => {
    const decodeImage = makeDecodeImage({ width: 1, height: 1 });
    const fileToDataUrl = makeFileToDataUrl({ dataUrl: "unused" });
    const preprocessSvgSource = vi.fn(() => {
      throw createImagePipelineError(
        "image_decode_failed",
        "SVG image could not be prepared.",
      );
    });

    const error = await captureRejection(
      prepareImageSource(
        {
          kind: "dataUrl",
          source: "protocol",
          src: "data:image/svg+xml;charset=utf-8,bad",
        },
        { decodeImage, fileToDataUrl, preprocessSvgSource },
      ),
    );

    expect(error.code).toBe("image_decode_failed");
    expect(error.message).toBe("SVG image could not be prepared.");
    expect(decodeImage).not.toHaveBeenCalled();
  });

  it("SVG preprocess가 일반 Error를 던져도 image_decode_failed로 매핑한다", async () => {
    const decodeImage = makeDecodeImage({ width: 1, height: 1 });
    const fileToDataUrl = makeFileToDataUrl({ dataUrl: "unused" });
    const preprocessSvgSource = vi.fn(() => {
      throw new Error("boom");
    });

    const error = await captureRejection(
      prepareImageSource(
        {
          kind: "dataUrl",
          source: "protocol",
          src: "data:image/svg+xml;charset=utf-8,bad",
        },
        { decodeImage, fileToDataUrl, preprocessSvgSource },
      ),
    );

    expect(error.code).toBe("image_decode_failed");
    expect(error.message).toBe("SVG image could not be prepared.");
    expect(decodeImage).not.toHaveBeenCalled();
  });

  it("non-SVG 입력은 preprocessSvgSource를 호출하지 않고 그대로 decode한다", async () => {
    const decodeImage = makeDecodeImage({ width: 320, height: 240 });
    const fileToDataUrl = makeFileToDataUrl({ dataUrl: "unused" });
    const preprocessSvgSource = vi.fn(() => ({ src: "should-not-run" }));

    const result = await prepareImageSource(
      {
        kind: "dataUrl",
        source: "protocol",
        src: "data:image/png;base64,AAAA",
      },
      { decodeImage, fileToDataUrl, preprocessSvgSource },
    );

    expect(preprocessSvgSource).not.toHaveBeenCalled();
    expect(decodeImage).toHaveBeenCalledWith("data:image/png;base64,AAAA");
    expect(result.format).toBe("png");
    expect(result.src).toBe("data:image/png;base64,AAAA");
    // non-SVG 입력은 late rasterize 대상이 아니므로 vectorSource를 남기지 않는다.
    expect(result.vectorSource).toBeUndefined();
  });

  it("알 수 없는 data URL media type은 format unknown으로 유지하고 decode를 시도한다", async () => {
    const decodeImage = makeDecodeImage({ width: 10, height: 20 });
    const fileToDataUrl = makeFileToDataUrl({ dataUrl: "unused" });

    const result = await prepareImageSource(
      {
        kind: "dataUrl",
        source: "protocol",
        // jpeg2000은 detectImageFormat에서 unknown으로 매핑되지만 adapter는 그대로 decode를 시도한다.
        src: "data:image/jpeg2000;base64,AAAA",
      },
      { decodeImage, fileToDataUrl },
    );

    expect(result.format).toBe("unknown");
    expect(decodeImage).toHaveBeenCalledWith("data:image/jpeg2000;base64,AAAA");
  });

  it("JPEG data URL은 preprocessJpegExifOrientationSource로 정규화된 src를 decode한다", async () => {
    const decodeImage = makeDecodeImage({ width: 200, height: 100 });
    const fileToDataUrl = makeFileToDataUrl({ dataUrl: "unused" });
    // EXIF helper는 orientation을 적용해 새로운 data URL을 돌려준다고 가정한다.
    const preprocessJpegExifOrientationSource = vi.fn(async () => ({
      // 정규화 결과의 MIME 표기에 기대지 않고 최초 JPEG 판정값을 유지해야 한다.
      src: "data:image/png;base64,rotated",
      orientation: 6 as const,
      applied: true,
    }));

    const result = await prepareImageSource(
      {
        kind: "dataUrl",
        source: "protocol",
        src: "data:image/jpeg;base64,raw",
      },
      { decodeImage, fileToDataUrl, preprocessJpegExifOrientationSource },
    );

    expect(preprocessJpegExifOrientationSource).toHaveBeenCalledTimes(1);
    expect(preprocessJpegExifOrientationSource).toHaveBeenCalledWith(
      "data:image/jpeg;base64,raw",
    );
    expect(decodeImage).toHaveBeenCalledWith("data:image/png;base64,rotated");
    expect(result).toEqual({
      src: "data:image/png;base64,rotated",
      format: "jpeg",
      width: 200,
      height: 100,
    });
    // JPEG 분기는 vectorSource를 채우지 않는다 (late rasterize 대상이 아니다).
    expect(result.vectorSource).toBeUndefined();
  });

  it("JPEG file 입력은 fileToDataUrl 후 EXIF preprocess를 거쳐 decode된다", async () => {
    const decodeImage = makeDecodeImage({ width: 80, height: 60 });
    const fileToDataUrl = makeFileToDataUrl({
      dataUrl: "data:image/jpeg;base64,from-file",
    });
    const preprocessJpegExifOrientationSource = vi.fn(async (src: string) => ({
      src: `${src}-norm`,
      orientation: 3 as const,
      applied: true,
    }));
    const file = makeFile("image/jpeg", "photo.jpg");

    const result = await prepareImageSource(
      { kind: "file", source: "ui", file },
      { decodeImage, fileToDataUrl, preprocessJpegExifOrientationSource },
    );

    expect(fileToDataUrl).toHaveBeenCalledWith(file);
    expect(preprocessJpegExifOrientationSource).toHaveBeenCalledWith(
      "data:image/jpeg;base64,from-file",
    );
    expect(decodeImage).toHaveBeenCalledWith(
      "data:image/jpeg;base64,from-file-norm",
    );
    expect(result.src).toBe("data:image/jpeg;base64,from-file-norm");
    expect(result.format).toBe("jpeg");
    expect(result.vectorSource).toBeUndefined();
  });

  it("data:image/jpg media type도 EXIF preprocess를 거쳐 decode된다", async () => {
    const decodeImage = makeDecodeImage({ width: 10, height: 10 });
    const fileToDataUrl = makeFileToDataUrl({ dataUrl: "unused" });
    const preprocessJpegExifOrientationSource = vi.fn(async (src: string) => ({
      src,
      orientation: 1 as const,
      applied: false,
    }));

    const result = await prepareImageSource(
      {
        kind: "dataUrl",
        source: "protocol",
        src: "data:image/jpg;base64,AAAA",
      },
      { decodeImage, fileToDataUrl, preprocessJpegExifOrientationSource },
    );

    expect(preprocessJpegExifOrientationSource).toHaveBeenCalledTimes(1);
    expect(decodeImage).toHaveBeenCalledWith("data:image/jpg;base64,AAAA");
    // detectImageFormat은 image/jpg를 "jpg"로 분류하므로 format이 그대로 유지되어야 한다.
    expect(result.format).toBe("jpg");
  });

  it("PNG/WebP/GIF data URL은 EXIF preprocess를 호출하지 않고 그대로 decode한다", async () => {
    const decodeImage = makeDecodeImage({ width: 10, height: 10 });
    const fileToDataUrl = makeFileToDataUrl({ dataUrl: "unused" });
    const preprocessJpegExifOrientationSource = vi.fn();

    for (const src of [
      "data:image/png;base64,AAAA",
      "data:image/webp;base64,AAAA",
      "data:image/gif;base64,AAAA",
    ]) {
      await prepareImageSource(
        { kind: "dataUrl", source: "protocol", src },
        { decodeImage, fileToDataUrl, preprocessJpegExifOrientationSource },
      );
    }

    // non-JPEG raster 입력은 EXIF helper를 거치지 않고 곧장 decode 단계로 간다.
    expect(preprocessJpegExifOrientationSource).not.toHaveBeenCalled();
    expect(decodeImage).toHaveBeenCalledTimes(3);
  });

  it("SVG 입력은 preprocessSvgSource만 호출하고 EXIF preprocess를 호출하지 않는다", async () => {
    const decodeImage = makeDecodeImage({ width: 10, height: 10 });
    const fileToDataUrl = makeFileToDataUrl({ dataUrl: "unused" });
    const preprocessSvgSource = vi.fn((src: string) => ({
      src: src.replace("raw", "safe"),
    }));
    const preprocessJpegExifOrientationSource = vi.fn();

    await prepareImageSource(
      {
        kind: "dataUrl",
        source: "protocol",
        src: "data:image/svg+xml;charset=utf-8,raw",
      },
      {
        decodeImage,
        fileToDataUrl,
        preprocessSvgSource,
        preprocessJpegExifOrientationSource,
      },
    );

    expect(preprocessSvgSource).toHaveBeenCalledTimes(1);
    // SVG 분기는 EXIF helper를 우회한다.
    expect(preprocessJpegExifOrientationSource).not.toHaveBeenCalled();
  });

  it("EXIF preprocess가 image_decode_failed를 던지면 같은 코드로 reject하고 decode를 호출하지 않는다", async () => {
    const decodeImage = makeDecodeImage({ width: 1, height: 1 });
    const fileToDataUrl = makeFileToDataUrl({ dataUrl: "unused" });
    const preprocessJpegExifOrientationSource = vi.fn(async () => {
      throw createImagePipelineError(
        "image_decode_failed",
        "JPEG EXIF orientation normalize failed.",
      );
    });

    const error = await captureRejection(
      prepareImageSource(
        {
          kind: "dataUrl",
          source: "protocol",
          src: "data:image/jpeg;base64,bad",
        },
        { decodeImage, fileToDataUrl, preprocessJpegExifOrientationSource },
      ),
    );

    expect(error.code).toBe("image_decode_failed");
    expect(error.message).toBe("JPEG EXIF orientation normalize failed.");
    expect(decodeImage).not.toHaveBeenCalled();
  });

  it("EXIF preprocess가 일반 Error를 던지면 image_decode_failed로 매핑한다", async () => {
    const decodeImage = makeDecodeImage({ width: 1, height: 1 });
    const fileToDataUrl = makeFileToDataUrl({ dataUrl: "unused" });
    const preprocessJpegExifOrientationSource = vi.fn(async () => {
      throw new Error("boom");
    });

    const error = await captureRejection(
      prepareImageSource(
        {
          kind: "dataUrl",
          source: "protocol",
          src: "data:image/jpeg;base64,bad",
        },
        { decodeImage, fileToDataUrl, preprocessJpegExifOrientationSource },
      ),
    );

    expect(error.code).toBe("image_decode_failed");
    expect(error.message).toBe("Image could not be decoded.");
    expect(decodeImage).not.toHaveBeenCalled();
  });

  it("data URL payload byte 크기가 제한을 넘으면 decode 전에 image_too_large로 거절한다", async () => {
    const decodeImage = makeDecodeImage({ width: 10, height: 10 });
    const fileToDataUrl = makeFileToDataUrl({ dataUrl: "unused" });
    // base64 payload 길이 28MB는 약 21MB로 환산되어 20MB 상한을 초과한다.
    const oversizedPayload = "A".repeat(28 * 1024 * 1024);

    const error = await captureRejection(
      prepareImageSource(
        {
          kind: "dataUrl",
          source: "protocol",
          src: `data:image/png;base64,${oversizedPayload}`,
        },
        { decodeImage, fileToDataUrl },
      ),
    );

    expect(error.code).toBe("image_too_large");
    // byte 검사가 decode 비용을 들이지 않도록 사전 차단되어야 한다.
    expect(decodeImage).not.toHaveBeenCalled();
  });

  it("percent-encoded data URL은 escape 문자열 길이가 아니라 실제 byte 수로 제한을 판단한다", async () => {
    const decodeImage = makeDecodeImage({ reject: new Error("decode failed") });
    const fileToDataUrl = makeFileToDataUrl({ dataUrl: "unused" });
    // %FF는 data URL payload에서 1byte를 뜻한다. 문자열 길이는 3배라서
    // raw length로 세면 20MB를 넘지만 실제 byte 수는 상한 이하인 경계다.
    const payload = "%FF".repeat(Math.floor(MAX_IMAGE_INPUT_BYTES / 3) + 1);

    const error = await captureRejection(
      prepareImageSource(
        {
          kind: "dataUrl",
          source: "protocol",
          src: `data:image/png,${payload}`,
        },
        { decodeImage, fileToDataUrl },
      ),
    );

    expect(error.code).toBe("image_decode_failed");
    expect(decodeImage).toHaveBeenCalledTimes(1);
  });

  it("File size가 제한을 넘으면 FileReader를 호출하지 않고 image_too_large로 거절한다", async () => {
    const decodeImage = makeDecodeImage({ width: 10, height: 10 });
    const fileToDataUrl = makeFileToDataUrl({ dataUrl: "unused" });
    // 20MB 상한을 단 1byte 넘긴 파일을 만들어 경계 직전이 아닌 직후를 확인한다.
    const oversizedFile = new File(
      [new Uint8Array(20 * 1024 * 1024 + 1)],
      "big.png",
      { type: "image/png" },
    );

    const error = await captureRejection(
      prepareImageSource(
        { kind: "file", source: "ui", file: oversizedFile },
        { decodeImage, fileToDataUrl },
      ),
    );

    expect(error.code).toBe("image_too_large");
    // FileReader/decode 단계로 진입하지 않고 즉시 거절되어야 한다.
    expect(fileToDataUrl).not.toHaveBeenCalled();
    expect(decodeImage).not.toHaveBeenCalled();
  });

  it("decode 결과 pixel 수가 제한을 넘으면 image_too_large로 거절한다", async () => {
    // 6000 * 4001 = 24,006,000 pixel로 24MP 상한을 초과한다.
    const decodeImage = makeDecodeImage({ width: 6000, height: 4001 });
    const fileToDataUrl = makeFileToDataUrl({ dataUrl: "unused" });

    const error = await captureRejection(
      prepareImageSource(
        {
          kind: "dataUrl",
          source: "protocol",
          src: "data:image/png;base64,AAAA",
        },
        { decodeImage, fileToDataUrl },
      ),
    );

    expect(error.code).toBe("image_too_large");
    // decode는 호출되었지만 결과를 PreparedImageSource로 돌려주기 전에 차단되어야 한다.
    expect(decodeImage).toHaveBeenCalledTimes(1);
  });

  it("JPEG EXIF 정규화 후 decode 결과가 pixel 제한을 넘으면 image_too_large로 거절한다", async () => {
    const decodeImage = makeDecodeImage({ width: 6000, height: 4001 });
    const fileToDataUrl = makeFileToDataUrl({ dataUrl: "unused" });
    const preprocessJpegExifOrientationSource = vi.fn(async (src: string) => ({
      src: `${src}-norm`,
      orientation: 6 as const,
      applied: true,
    }));

    const error = await captureRejection(
      prepareImageSource(
        {
          kind: "dataUrl",
          source: "protocol",
          src: "data:image/jpeg;base64,raw",
        },
        { decodeImage, fileToDataUrl, preprocessJpegExifOrientationSource },
      ),
    );

    expect(error.code).toBe("image_too_large");
    // pixel 검사는 EXIF 정규화로 swap된 dimension에도 적용되어야 한다.
    expect(preprocessJpegExifOrientationSource).toHaveBeenCalledTimes(1);
    expect(decodeImage).toHaveBeenCalledWith("data:image/jpeg;base64,raw-norm");
  });

  it("SVG preprocess 후 decode 결과가 pixel 제한을 넘으면 image_too_large로 거절한다", async () => {
    const decodeImage = makeDecodeImage({ width: 6000, height: 4001 });
    const fileToDataUrl = makeFileToDataUrl({ dataUrl: "unused" });
    const preprocessSvgSource = vi.fn((src: string) => ({
      src: src.replace("raw", "safe"),
    }));

    const error = await captureRejection(
      prepareImageSource(
        {
          kind: "dataUrl",
          source: "protocol",
          src: "data:image/svg+xml;charset=utf-8,raw",
        },
        { decodeImage, fileToDataUrl, preprocessSvgSource },
      ),
    );

    expect(error.code).toBe("image_too_large");
    // sanitize 결과 src에 대해 decode가 일어난 뒤 pixel 검사가 거절해야 한다.
    expect(preprocessSvgSource).toHaveBeenCalledTimes(1);
    expect(decodeImage).toHaveBeenCalledWith(
      "data:image/svg+xml;charset=utf-8,safe",
    );
  });

  it("SVG preprocess 결과 payload가 byte 제한을 넘으면 decode 전에 image_too_large로 거절한다", async () => {
    const decodeImage = makeDecodeImage({ width: 10, height: 10 });
    const fileToDataUrl = makeFileToDataUrl({ dataUrl: "unused" });
    const preprocessSvgSource = vi.fn(() => ({
      src: `data:image/svg+xml;charset=utf-8,${"a".repeat(MAX_IMAGE_INPUT_BYTES + 1)}`,
    }));

    const error = await captureRejection(
      prepareImageSource(
        {
          kind: "dataUrl",
          source: "protocol",
          src: "data:image/svg+xml;charset=utf-8,raw",
        },
        { decodeImage, fileToDataUrl, preprocessSvgSource },
      ),
    );

    expect(error.code).toBe("image_too_large");
    expect(preprocessSvgSource).toHaveBeenCalledTimes(1);
    expect(decodeImage).not.toHaveBeenCalled();
  });

  it("제한 이하 큰 이미지는 기존처럼 PreparedImageSource를 반환한다", async () => {
    // 6000 * 4000 = 24,000,000 pixel로 정확히 상한과 같으므로 통과해야 한다.
    const decodeImage = makeDecodeImage({ width: 6000, height: 4000 });
    const fileToDataUrl = makeFileToDataUrl({ dataUrl: "unused" });

    const result = await prepareImageSource(
      {
        kind: "dataUrl",
        source: "protocol",
        src: "data:image/png;base64,AAAA",
      },
      { decodeImage, fileToDataUrl },
    );

    expect(result).toEqual({
      src: "data:image/png;base64,AAAA",
      format: "png",
      width: 6000,
      height: 4000,
    });
  });
});

describe("getImageFileInputError", () => {
  it("non-image File이면 invalid_image error를 반환한다", () => {
    const error = getImageFileInputError(makeFile("text/plain", "note.txt"));

    expect(error).toMatchObject({
      code: "invalid_image",
      message: "Choose an image file to continue.",
    });
  });

  it("image File이면 null을 반환한다", () => {
    expect(getImageFileInputError(makeFile("image/png", "photo.png"))).toBe(
      null,
    );
  });
});

describe("createImagePipelineError / isImagePipelineError", () => {
  it("createImagePipelineError가 만든 객체는 isImagePipelineError로 식별된다", () => {
    const error = createImagePipelineError("invalid_image", "msg");

    expect(isImagePipelineError(error)).toBe(true);
    expect(error).toMatchObject({ code: "invalid_image", message: "msg" });
  });

  it("코드와 메시지 shape이 맞으면 외부 객체도 ImagePipelineError로 인정한다", () => {
    expect(
      isImagePipelineError({ code: "image_decode_failed", message: "x" }),
    ).toBe(true);
  });

  it("ImagePipelineError가 아닌 값은 false로 판정한다", () => {
    expect(isImagePipelineError(null)).toBe(false);
    expect(isImagePipelineError(new Error("nope"))).toBe(false);
    expect(isImagePipelineError({ code: "other", message: "x" })).toBe(false);
  });
});

// ─── RM-062: unsupported_format 정책 잠금 ────────────────────────────────

describe("RM-062: unsupported_format 내부 후보 코드 정책", () => {
  it("현재 prepareImageSource는 알 수 없는 image-ish data URL을 unsupported_format이 아니라 decode 시도 후 image_decode_failed로 매핑한다", async () => {
    // detectImageFormat이 모르는 미디어 타입(jpeg2000 등)은 별도 거절 분기가 없고
    // decodeImage로 위임된다. 따라서 decode 실패 시 image_decode_failed가 나오고
    // unsupported_format은 발생하지 않는다. 후속 RM에서 unsupported_format 분기를
    // 켜더라도 public protocol으로는 image_decode_failed로 통일된다는 정책을
    // editorProtocolOrchestration.test.ts가 함께 잠근다.
    const decodeImage = makeDecodeImage({ reject: new Error("decode failed") });
    const fileToDataUrl = makeFileToDataUrl({ dataUrl: "unused" });

    const error = await captureRejection(
      prepareImageSource(
        {
          kind: "dataUrl",
          source: "protocol",
          src: "data:image/heic;base64,AAAA",
        },
        { decodeImage, fileToDataUrl },
      ),
    );

    expect(error.code).toBe("image_decode_failed");
    // unsupported_format은 현재 흐름에서 절대 발생하지 않는다.
    expect(error.code).not.toBe("unsupported_format");
  });

  it("createImagePipelineError는 unsupported_format을 internal helper로 만들 수 있다", () => {
    // type system 단언: ImagePipelineErrorCode union이 unsupported_format을 유지해
    // 후속 RM에서 분기를 활성화할 때 helper 변경 없이 throw 가능해야 한다.
    // 이 단언이 깨지면 ImagePipelineErrorCode 정의나 createImagePipelineError
    // signature 변경이 RM-062 정책과 어긋났다는 신호다.
    const error = createImagePipelineError(
      "unsupported_format",
      "Unsupported image format.",
    );
    expect(error.code).toBe("unsupported_format");
    expect(isImagePipelineError(error)).toBe(true);
  });
});
