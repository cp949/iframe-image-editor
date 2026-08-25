/*
 * JPEG EXIF orientation 전처리 helper의 파싱과 정규화 정책을 검증한다.
 *
 * 핵심 계약:
 * - readExifOrientation은 IFD0 orientation tag(SHORT, count=1, 1~8)만 받아들이고
 *   그 외 입력은 모두 null을 반환한다.
 * - preprocessJpegExifOrientationSource는 JPEG data URL만 처리하고, orientation 1 또는
 *   EXIF가 없으면 source를 그대로 통과시킨다. 손상된 APP1 segment도 source 그대로 유지해
 *   decode 단계에 판단을 위임한다.
 * - orientation 2~8 입력은 createImageBitmap으로 디코드한 뒤 canvas에 그대로 다시 그려
 *   EXIF가 제거된 새 data URL을 반환한다. 현재 모든 모던 브라우저는 createImageBitmap이
 *   EXIF를 자동 적용한 visual 픽셀을 돌려주므로 helper는 bitmap dims를 신뢰하고 transform을
 *   걸지 않는다. createImageBitmap 실패와 canvas 생성 실패는 image_decode_failed로 reject한다.
 * - orientation 5~8에서 stored dims와 bitmap dims가 같으면(브라우저가 spec을 엄격히 따라
 *   auto-orient를 하지 않은 경우) defensive guard가 image_decode_failed로 fail-loud한다.
 *   정사각형 JPEG는 dim 비교가 의미 없으므로 가드를 건너뛴다.
 */

import { describe, expect, it, vi } from "vitest";
import {
  type ExifOrientationValue,
  preprocessJpegExifOrientationSource,
} from "../../src/index.ts";
import { readExifOrientation } from "../../src/parser.ts";

type ImagePipelineError = {
  readonly code: "image_decode_failed";
  readonly message: string;
};

/**
 * EXIF orientation package가 editor pipeline과 맞춘 error shape인지 확인한다.
 * package는 editor에 의존하지 않지만, code/message 구조는 기존 매핑과 호환되어야 한다.
 */
function isImagePipelineError(error: unknown): error is ImagePipelineError {
  if (typeof error !== "object" || error === null) return false;
  const maybeError = error as { code?: unknown; message?: unknown };
  return (
    maybeError.code === "image_decode_failed" &&
    typeof maybeError.message === "string"
  );
}

/**
 * orientation tag 한 개를 담은 minimal JPEG bytes를 만든다.
 *
 * SOI(0xFFD8) → APP1(0xFFE1) + EXIF + TIFF header + IFD0(orientation 단일 entry) → EOI(0xFFD9)
 * 순으로 구성한다. 실제 JPEG image data는 포함하지 않으며, parser 단위 검증에만 사용한다.
 *
 * endian이 "big"이면 TIFF header를 MM(0x4D4D), "little"이면 II(0x4949)로 쓴다.
 * orientation을 null로 주면 IFD entry count를 0으로 두어 EXIF 없는 변형을 표현한다.
 * sofSize를 주면 EOI 직전에 SOFn segment를 끼워 size-only SOF parser가 stored dims를
 * 읽을 수 있게 한다. defensive guard 테스트에서 사용한다.
 */
function buildJpegWithOrientation(
  orientation: number | null,
  endian: "big" | "little" = "big",
  sofSize?: { width: number; height: number },
): Uint8Array {
  // TIFF body: 2byte entry count + (12byte * entry) + 4byte next IFD offset.
  // orientation entry: tag(2) + type(2) + count(4) + valueOrOffset(4).
  const entryCount = orientation == null ? 0 : 1;
  const tiffBodySize = 2 + entryCount * 12 + 4;
  const tiffBody = new Uint8Array(tiffBodySize);
  const tiffView = new DataView(tiffBody.buffer);
  const isLittle = endian === "little";

  tiffView.setUint16(0, entryCount, isLittle);
  if (orientation != null) {
    tiffView.setUint16(2, 0x0112, isLittle); // tag: orientation
    tiffView.setUint16(4, 3, isLittle); // type: SHORT
    tiffView.setUint32(6, 1, isLittle); // count: 1
    // SHORT 값이 4byte 슬롯의 앞 2byte에 채워진다. 나머지는 0으로 패딩.
    tiffView.setUint16(10, orientation, isLittle);
    tiffView.setUint16(12, 0, isLittle);
    tiffView.setUint32(14, 0, isLittle); // next IFD offset = 0
  }

  // TIFF header: endian marker(2) + magic 0x002A(2) + IFD0 offset(4)
  const tiffHeader = new Uint8Array(8);
  const headerView = new DataView(tiffHeader.buffer);
  if (isLittle) {
    headerView.setUint16(0, 0x4949, true); // "II"
  } else {
    headerView.setUint16(0, 0x4d4d, false); // "MM"
  }
  headerView.setUint16(2, 0x002a, isLittle);
  headerView.setUint32(4, 8, isLittle);

  // EXIF identifier: "Exif\0\0"
  const exifId = new Uint8Array([0x45, 0x78, 0x69, 0x66, 0x00, 0x00]);

  const segmentPayload = new Uint8Array(
    exifId.length + tiffHeader.length + tiffBody.length,
  );
  segmentPayload.set(exifId, 0);
  segmentPayload.set(tiffHeader, exifId.length);
  segmentPayload.set(tiffBody, exifId.length + tiffHeader.length);

  // APP1 segment length는 length 자기 자신(2byte)을 포함한다.
  const segmentLength = segmentPayload.length + 2;
  const segmentHeader = new Uint8Array(4);
  segmentHeader[0] = 0xff;
  segmentHeader[1] = 0xe1;
  new DataView(segmentHeader.buffer).setUint16(2, segmentLength, false);

  // SOFn(0xFFC0) segment를 옵션으로 끼운다. payload = precision(1) + height(2) + width(2)
  // + components(1). length 필드(2byte)는 length 자기 자신을 포함한다(spec).
  let sofBytes: Uint8Array | null = null;
  if (sofSize) {
    const sofPayload = new Uint8Array(6);
    sofPayload[0] = 8; // precision
    new DataView(sofPayload.buffer).setUint16(1, sofSize.height, false);
    new DataView(sofPayload.buffer).setUint16(3, sofSize.width, false);
    sofPayload[5] = 3; // components (Y, Cb, Cr)

    const sofLength = sofPayload.length + 2;
    sofBytes = new Uint8Array(2 + 2 + sofPayload.length);
    sofBytes[0] = 0xff;
    sofBytes[1] = 0xc0;
    new DataView(sofBytes.buffer).setUint16(2, sofLength, false);
    sofBytes.set(sofPayload, 4);
  }

  // SOI + APP1 (+ optional SOF) + EOI
  const sofLen = sofBytes ? sofBytes.length : 0;
  const total = new Uint8Array(
    2 + segmentHeader.length + segmentPayload.length + sofLen + 2,
  );
  let cursor = 0;
  total.set([0xff, 0xd8], cursor);
  cursor += 2;
  total.set(segmentHeader, cursor);
  cursor += segmentHeader.length;
  total.set(segmentPayload, cursor);
  cursor += segmentPayload.length;
  if (sofBytes) {
    total.set(sofBytes, cursor);
    cursor += sofBytes.length;
  }
  total.set([0xff, 0xd9], cursor);
  return total;
}

/**
 * Uint8Array를 base64 JPEG data URL로 직렬화한다.
 * preprocess helper가 받는 입력 형태로 바꾸는 데만 사용한다.
 */
function jpegBytesToDataUrl(
  bytes: Uint8Array,
  mediaType = "image/jpeg",
): string {
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return `data:${mediaType};base64,${btoa(binary)}`;
}

/**
 * canvas/context mock 묶음과 호출 기록을 만든다.
 *
 * preprocess helper가 호출하는 transform 메서드(translate/scale/rotate)와 drawImage,
 * canvas resize(width/height 할당)를 모두 기록해 테스트가 호출 순서까지 단언할 수 있게 한다.
 * toDataUrl은 deps로 별도 주입하므로 여기서는 기본 placeholder만 둔다.
 */
function makeCanvasMock() {
  const operations: Array<{ method: string; args: number[] }> = [];
  const canvas: {
    width: number;
    height: number;
    getContext: ReturnType<typeof vi.fn>;
  } = {
    width: 0,
    height: 0,
    getContext: vi.fn(),
  };
  const context = {
    translate: vi.fn((x: number, y: number) => {
      operations.push({ method: "translate", args: [x, y] });
    }),
    scale: vi.fn((x: number, y: number) => {
      operations.push({ method: "scale", args: [x, y] });
    }),
    rotate: vi.fn((angle: number) => {
      operations.push({ method: "rotate", args: [angle] });
    }),
    drawImage: vi.fn(() => {
      operations.push({ method: "drawImage", args: [] });
    }),
  };
  canvas.getContext.mockReturnValue(context);
  return { canvas, context, operations };
}

/**
 * createImageBitmap 호출에 대응할 mock ImageBitmap을 만든다.
 *
 * helper는 width/height와 close()만 호출하므로 그 두 표면만 흉내낸다. close가 호출됐는지
 * 확인이 필요하면 spy를 통해 검증할 수 있도록 vi.fn으로 둔다.
 */
function makeImageBitmapMock(width: number, height: number) {
  const close = vi.fn();
  const bitmap = {
    width,
    height,
    close,
  };
  return bitmap as unknown as ImageBitmap;
}

/**
 * promise가 image_decode_failed pipeline error로 reject되도록 단언하고 그 error를 반환한다.
 */
async function expectImageDecodeFailed(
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
    throw new Error(
      "preprocessJpegExifOrientationSource가 reject할 것을 기대했다.",
    );
  }
  if (!isImagePipelineError(caught)) {
    throw new Error(
      `ImagePipelineError를 기대했지만 다른 형태가 throw되었다: ${JSON.stringify(caught)}`,
    );
  }
  expect(caught.code).toBe("image_decode_failed");
  return caught;
}

describe("readExifOrientation", () => {
  it("big-endian TIFF에서 orientation 6을 읽어낸다", () => {
    const bytes = buildJpegWithOrientation(6, "big");
    expect(readExifOrientation(bytes)).toBe(6);
  });

  it("little-endian TIFF에서 orientation 8을 읽어낸다", () => {
    const bytes = buildJpegWithOrientation(8, "little");
    expect(readExifOrientation(bytes)).toBe(8);
  });

  it("EXIF segment가 없으면 null을 반환한다", () => {
    // SOI + EOI만 있는 최소 JPEG.
    const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
    expect(readExifOrientation(bytes)).toBeNull();
  });

  it("orientation entry가 없는 IFD0이면 null을 반환한다", () => {
    const bytes = buildJpegWithOrientation(null);
    expect(readExifOrientation(bytes)).toBeNull();
  });

  it("orientation 값이 1~8 범위를 벗어나면 null을 반환한다", () => {
    const bytes = buildJpegWithOrientation(9);
    expect(readExifOrientation(bytes)).toBeNull();
  });

  it("APP1 segment가 SOI 없이 시작하면 null을 반환한다", () => {
    const bytes = new Uint8Array([0x00, 0x00, 0xff, 0xe1, 0x00, 0x08]);
    expect(readExifOrientation(bytes)).toBeNull();
  });

  it("APP1 segment 길이가 잘려 있어도 throw 없이 null을 반환한다", () => {
    // length가 실제 남은 바이트보다 큰 손상된 segment.
    const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 0xff, 0xff]);
    expect(readExifOrientation(bytes)).toBeNull();
  });
});

describe("preprocessJpegExifOrientationSource", () => {
  it("orientation 1 JPEG는 source를 그대로 반환하고 canvas를 호출하지 않는다", async () => {
    const src = jpegBytesToDataUrl(buildJpegWithOrientation(1));
    const createImageBitmap = vi.fn();
    const createCanvas = vi.fn();
    const toDataUrl = vi.fn();

    const result = await preprocessJpegExifOrientationSource(src, {
      createImageBitmap,
      createCanvas,
      toDataUrl,
    });

    expect(result).toEqual({ src, orientation: 1, applied: false });
    expect(createImageBitmap).not.toHaveBeenCalled();
    expect(createCanvas).not.toHaveBeenCalled();
    expect(toDataUrl).not.toHaveBeenCalled();
  });

  it("EXIF segment가 없으면 source를 그대로 반환한다", async () => {
    const src = jpegBytesToDataUrl(new Uint8Array([0xff, 0xd8, 0xff, 0xd9]));
    const createCanvas = vi.fn();

    const result = await preprocessJpegExifOrientationSource(src, {
      createCanvas,
    });

    expect(result.src).toBe(src);
    expect(result.applied).toBe(false);
    expect(result.orientation).toBeNull();
    expect(createCanvas).not.toHaveBeenCalled();
  });

  it("JPEG가 아닌 data URL은 source를 그대로 반환한다", async () => {
    const src = "data:image/png;base64,AAAA";
    const createCanvas = vi.fn();

    const result = await preprocessJpegExifOrientationSource(src, {
      createCanvas,
    });

    expect(result).toEqual({ src, orientation: null, applied: false });
    expect(createCanvas).not.toHaveBeenCalled();
  });

  it("data:image/jpg media type도 JPEG로 처리한다", async () => {
    const src = jpegBytesToDataUrl(buildJpegWithOrientation(1), "image/jpg");

    const result = await preprocessJpegExifOrientationSource(src);

    expect(result).toEqual({ src, orientation: 1, applied: false });
  });

  it("손상된 APP1 segment는 source를 그대로 반환해 decode 단계에 위임한다", async () => {
    // SOI + APP1 marker만 있고 length 필드가 잘린 손상된 입력.
    const src = jpegBytesToDataUrl(new Uint8Array([0xff, 0xd8, 0xff, 0xe1]));
    const createCanvas = vi.fn();

    const result = await preprocessJpegExifOrientationSource(src, {
      createCanvas,
    });

    expect(result.src).toBe(src);
    expect(result.applied).toBe(false);
    expect(createCanvas).not.toHaveBeenCalled();
  });

  it("orientation 6은 createImageBitmap이 돌려준 visual dims로 canvas를 만들고 transform 없이 재인코딩한다", async () => {
    const src = jpegBytesToDataUrl(buildJpegWithOrientation(6));
    const { canvas, operations } = makeCanvasMock();
    // Chromium은 createImageBitmap에서 EXIF orientation 6을 자동 적용해 swap된 dims(100×200)를 돌려준다.
    const bitmap = makeImageBitmapMock(100, 200);
    const createImageBitmap = vi.fn(async () => bitmap);
    const createCanvas = vi.fn(() => canvas as unknown as HTMLCanvasElement);
    const toDataUrl = vi.fn(() => "data:image/jpeg;base64,NORMALIZED");

    const result = await preprocessJpegExifOrientationSource(src, {
      createImageBitmap,
      createCanvas,
      toDataUrl,
    });

    // helper는 의도를 명시하기 위해 imageOrientation: "none"을 항상 넘긴다 (Chromium은 무시한다).
    expect(createImageBitmap).toHaveBeenCalledWith(expect.any(Blob), {
      imageOrientation: "none",
    });
    // bitmap dims 그대로 canvas 사이즈가 정해지고 transform 없이 drawImage만 호출된다.
    expect(createCanvas).toHaveBeenCalledWith(100, 200);
    expect(operations).toEqual([{ method: "drawImage", args: [] }]);
    expect(result).toEqual({
      src: "data:image/jpeg;base64,NORMALIZED",
      orientation: 6,
      applied: true,
    });
  });

  it("orientation 8도 bitmap dims 그대로 재인코딩한다", async () => {
    const src = jpegBytesToDataUrl(buildJpegWithOrientation(8));
    const { canvas, operations } = makeCanvasMock();
    // orientation 8(90° CCW)도 Chromium이 자동 적용한 swap된 dims를 돌려준다.
    const bitmap = makeImageBitmapMock(100, 200);
    const createCanvas = vi.fn(() => canvas as unknown as HTMLCanvasElement);
    const toDataUrl = vi.fn(() => "data:image/jpeg;base64,ROTATED");

    const result = await preprocessJpegExifOrientationSource(src, {
      createImageBitmap: async () => bitmap,
      createCanvas,
      toDataUrl,
    });

    expect(createCanvas).toHaveBeenCalledWith(100, 200);
    expect(operations).toEqual([{ method: "drawImage", args: [] }]);
    expect(result.applied).toBe(true);
    expect(result.orientation).toBe(8);
    expect(result.src).toBe("data:image/jpeg;base64,ROTATED");
  });

  it("정규화 후 ImageBitmap.close가 호출돼 GPU 리소스를 해제한다", async () => {
    const src = jpegBytesToDataUrl(buildJpegWithOrientation(6));
    const { canvas } = makeCanvasMock();
    const bitmap = makeImageBitmapMock(100, 200);

    await preprocessJpegExifOrientationSource(src, {
      createImageBitmap: async () => bitmap,
      createCanvas: () => canvas as unknown as HTMLCanvasElement,
      toDataUrl: () => "data:image/jpeg;base64,X",
    });

    expect(bitmap.close).toHaveBeenCalledTimes(1);
  });

  /*
   * Chromium은 createImageBitmap이 EXIF를 자동 적용한 visual bitmap을 돌려주므로,
   * 모든 orientation 분기에서 helper는 transform 없이 bitmap dims 그대로 재인코딩한다.
   * 호출자가 어떤 orientation을 받든 같은 호출 형태가 유지되는지 it.each로 고정한다.
   */
  it.each<[ExifOrientationValue, [number, number]]>([
    [2, [200, 100]],
    [3, [200, 100]],
    [4, [200, 100]],
    [5, [100, 200]],
    [7, [100, 200]],
  ])(
    "orientation %i는 transform 없이 bitmap dims로 재인코딩한다",
    async (orientation, [bitmapWidth, bitmapHeight]) => {
      const src = jpegBytesToDataUrl(buildJpegWithOrientation(orientation));
      const { canvas, operations } = makeCanvasMock();
      const createCanvas = vi.fn(() => canvas as unknown as HTMLCanvasElement);

      await preprocessJpegExifOrientationSource(src, {
        // bitmap dims는 Chromium이 EXIF를 적용한 visual orientation 결과를 흉내낸다.
        createImageBitmap: async () =>
          makeImageBitmapMock(bitmapWidth, bitmapHeight),
        createCanvas,
        toDataUrl: () => "data:image/jpeg;base64,X",
      });

      expect(createCanvas).toHaveBeenCalledWith(bitmapWidth, bitmapHeight);
      expect(operations).toEqual([{ method: "drawImage", args: [] }]);
    },
  );

  it("이미지 decode 실패는 image_decode_failed로 reject한다", async () => {
    const src = jpegBytesToDataUrl(buildJpegWithOrientation(6));
    const { canvas } = makeCanvasMock();

    await expectImageDecodeFailed(
      preprocessJpegExifOrientationSource(src, {
        createImageBitmap: async () => {
          throw new Error("decode failed");
        },
        createCanvas: () => canvas as unknown as HTMLCanvasElement,
        toDataUrl: () => "unused",
      }),
    );
  });

  it("canvas 2d context를 얻지 못하면 image_decode_failed로 reject한다", async () => {
    const src = jpegBytesToDataUrl(buildJpegWithOrientation(6));
    const bitmap = makeImageBitmapMock(200, 100);
    const brokenCanvas = {
      width: 0,
      height: 0,
      // getContext가 null을 돌려주는 환경(예: OffscreenCanvas 미지원).
      getContext: vi.fn(() => null),
    } as unknown as HTMLCanvasElement;

    await expectImageDecodeFailed(
      preprocessJpegExifOrientationSource(src, {
        createImageBitmap: async () => bitmap,
        createCanvas: () => brokenCanvas,
        toDataUrl: () => "unused",
      }),
    );

    expect(bitmap.close).toHaveBeenCalledTimes(1);
  });

  it("orientation 6 fixture에서 bitmap dims가 stored dims와 같으면(브라우저가 auto-orient를 하지 않으면) image_decode_failed로 reject한다", async () => {
    // stored dims: 200×100 (가로 방향). orientation 6은 visual로 100×200(세로)이 되어야 한다.
    const src = jpegBytesToDataUrl(
      buildJpegWithOrientation(6, "big", { width: 200, height: 100 }),
    );
    // 가상의 strict-spec 브라우저: imageOrientation: "none"을 그대로 따라 stored dims를 돌려준다.
    const bitmap = makeImageBitmapMock(200, 100);
    const createCanvas = vi.fn();
    const toDataUrl = vi.fn();

    const error = await expectImageDecodeFailed(
      preprocessJpegExifOrientationSource(src, {
        createImageBitmap: async () => bitmap,
        createCanvas: createCanvas as unknown as (
          width: number,
          height: number,
        ) => HTMLCanvasElement,
        toDataUrl: toDataUrl as unknown as (
          canvas: HTMLCanvasElement,
        ) => string,
      }),
    );

    expect(error.message).toContain("not normalized by browser");
    // fail-loud 시 canvas와 toDataUrl은 호출되지 않아야 하고, ImageBitmap은 close된다.
    expect(createCanvas).not.toHaveBeenCalled();
    expect(toDataUrl).not.toHaveBeenCalled();
    expect(bitmap.close).toHaveBeenCalledTimes(1);
  });

  it("orientation 6 fixture에서 bitmap dims가 swapped면 정상 통과한다", async () => {
    // stored dims: 200×100. orientation 6 적용 후 visual은 100×200으로 swap되어야 한다.
    const src = jpegBytesToDataUrl(
      buildJpegWithOrientation(6, "big", { width: 200, height: 100 }),
    );
    const { canvas } = makeCanvasMock();
    const bitmap = makeImageBitmapMock(100, 200);
    const createCanvas = vi.fn(() => canvas as unknown as HTMLCanvasElement);

    const result = await preprocessJpegExifOrientationSource(src, {
      createImageBitmap: async () => bitmap,
      createCanvas,
      toDataUrl: () => "data:image/jpeg;base64,OK",
    });

    expect(createCanvas).toHaveBeenCalledWith(100, 200);
    expect(result.applied).toBe(true);
    expect(result.orientation).toBe(6);
    expect(result.src).toBe("data:image/jpeg;base64,OK");
  });

  it("정사각형 JPEG는 bitmap dim 비교 없이 자연스럽게 통과한다", async () => {
    // stored dims가 200×200(정사각형)이면 orientation 5~8이 와도 swap해도 동일하므로
    // dim 비교가 의미 없다. helper는 가드를 건너뛰고 그대로 재인코딩한다.
    const src = jpegBytesToDataUrl(
      buildJpegWithOrientation(6, "big", { width: 200, height: 200 }),
    );
    const { canvas } = makeCanvasMock();
    const bitmap = makeImageBitmapMock(200, 200);
    const createCanvas = vi.fn(() => canvas as unknown as HTMLCanvasElement);

    const result = await preprocessJpegExifOrientationSource(src, {
      createImageBitmap: async () => bitmap,
      createCanvas,
      toDataUrl: () => "data:image/jpeg;base64,SQUARE",
    });

    expect(createCanvas).toHaveBeenCalledWith(200, 200);
    expect(result.applied).toBe(true);
    expect(result.orientation).toBe(6);
    expect(result.src).toBe("data:image/jpeg;base64,SQUARE");
  });
});
