/**
 * 이미지 파일 헤더에서 픽셀 크기를 읽어 decode 전에 pixel 상한을 검사한다.
 *
 * 작은 파일도 decode하면 수 GB를 쓸 수 있으므로 비트맵을 만들기 전에 거절한다.
 * 같은 magic byte로 raster 형식도 판정한다.
 * 크기를 읽지 못하는 형식과 손상된 헤더는 통과시키고 decode 후 검사에 맡긴다.
 */
import { readJpegStoredSize } from "@repo/exif-orientation";
import { assertDecodedImagePixelSize } from "./imageSizePolicy";

export type ImageHeaderSize = {
  readonly width: number;
  readonly height: number;
};

// 대부분의 형식은 첫 수십 byte에 크기가 있다. JPEG만 EXIF/ICC 뒤로 밀릴 수 있다.
const HEADER_PREFIX_BYTES = 64 * 1024;

/**
 * magic byte로 browser가 직접 decode할 수 있는 raster MIME을 판정한다.
 * 서버가 보낸 Content-Type은 틀릴 수 있어 쓰지 않는다.
 *
 * @param bytes 파일 앞 12 byte 이상
 * @returns PNG, JPEG, GIF, WebP, BMP의 MIME. 그 밖의 형식은 null
 */
export function sniffRasterMimeType(bytes: Uint8Array): string | null {
  const text = (start: number, end: number) =>
    String.fromCharCode(...bytes.subarray(start, end));

  if (bytes[0] === 0xff && bytes[1] === 0xd8) return "image/jpeg";
  if (bytes[0] === 0x89 && text(1, 4) === "PNG") return "image/png";
  if (text(0, 4) === "GIF8") return "image/gif";
  if (text(0, 4) === "RIFF" && text(8, 12) === "WEBP") return "image/webp";
  if (text(0, 2) === "BM") return "image/bmp";
  return null;
}

/**
 * PNG, JPEG, GIF, WebP, BMP 헤더에서 크기를 읽는다. magic byte로 형식을 판정한다.
 *
 * @param bytes 파일 앞부분
 * @returns 저장된 픽셀 크기. 알 수 없는 형식이거나 byte가 모자라면 null
 */
export function readImageHeaderSize(bytes: Uint8Array): ImageHeaderSize | null {
  if (bytes.length < 10) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const text = (start: number, end: number) =>
    String.fromCharCode(...bytes.subarray(start, end));
  // little-endian 24bit 정수. WebP VP8X의 canvas 크기에 쓴다.
  const uint24 = (offset: number) =>
    view.getUint16(offset, true) | (view.getUint8(offset + 2) << 16);

  if (bytes[0] === 0xff && bytes[1] === 0xd8) return readJpegStoredSize(bytes);

  if (bytes[0] === 0x89 && text(1, 4) === "PNG") {
    if (bytes.length < 24) return null;
    return { width: view.getUint32(16), height: view.getUint32(20) };
  }

  if (text(0, 3) === "GIF") {
    return {
      width: view.getUint16(6, true),
      height: view.getUint16(8, true),
    };
  }

  if (text(0, 4) === "RIFF" && text(8, 12) === "WEBP") {
    if (bytes.length < 30) return null;
    const chunk = text(12, 16);
    if (chunk === "VP8X") {
      return { width: uint24(24) + 1, height: uint24(27) + 1 };
    }
    if (chunk === "VP8L") {
      const bits = view.getUint32(21, true);
      return {
        width: (bits & 0x3fff) + 1,
        height: ((bits >>> 14) & 0x3fff) + 1,
      };
    }
    if (chunk === "VP8 ") {
      return {
        width: view.getUint16(26, true) & 0x3fff,
        height: view.getUint16(28, true) & 0x3fff,
      };
    }
    return null;
  }

  if (text(0, 2) === "BM") {
    if (bytes.length < 26) return null;
    // 높이가 음수면 top-down 비트맵이다.
    return {
      width: Math.abs(view.getInt32(18, true)),
      height: Math.abs(view.getInt32(22, true)),
    };
  }

  return null;
}

/**
 * data URL payload의 앞 byteLimit byte를 복원한다. 복원할 수 없으면 null을 반환한다.
 * percent-encoded payload도 다뤄 인코딩 방식으로 검사를 피하지 못하게 한다.
 */
function decodeDataUrlBytes(src: string, byteLimit: number): Uint8Array | null {
  const comma = src.indexOf(",");
  if (comma < 0 || !src.slice(0, 5).toLowerCase().startsWith("data:")) {
    return null;
  }
  const isBase64 = /;base64\s*$/i.test(src.slice(0, comma));
  const start = comma + 1;

  if (isBase64) {
    // 4문자가 3byte다. 공백이 섞일 수 있어 넉넉히 자른 뒤 4의 배수로 맞춘다.
    const limit = Math.ceil(byteLimit / 3) * 4;
    const chars = src.slice(start, start + limit * 2).replace(/\s+/g, "");
    const usable = chars.slice(0, limit);
    try {
      const binary = atob(
        usable.length < chars.length
          ? usable.slice(0, usable.length - (usable.length % 4))
          : usable,
      );
      return Uint8Array.from(binary, (c) => c.charCodeAt(0));
    } catch {
      return null;
    }
  }

  const bytes: number[] = [];
  for (let i = start; i < src.length && bytes.length < byteLimit; i += 1) {
    const escaped = src[i] === "%" ? src.slice(i + 1, i + 3) : "";
    if (/^[0-9a-f]{2}$/i.test(escaped)) {
      bytes.push(Number.parseInt(escaped, 16));
      i += 2;
    } else {
      bytes.push(src.charCodeAt(i) & 0xff);
    }
  }
  return Uint8Array.from(bytes);
}

/**
 * 앞부분으로 크기를 못 찾았고 전체를 다시 읽을 가치가 있는지 판정한다.
 * JPEG만 EXIF/ICC segment 때문에 SOF가 뒤로 밀린다.
 */
function needsFullRead(prefix: Uint8Array): boolean {
  return (
    prefix[0] === 0xff && prefix[1] === 0xd8 && !readImageHeaderSize(prefix)
  );
}

/**
 * data URL의 헤더 크기가 pixel 상한을 넘으면 image_too_large로 throw 한다.
 *
 * @param src byte 상한 검사를 통과한 raster data URL
 */
export function assertDataUrlImagePixelSize(src: string): void {
  let bytes = decodeDataUrlBytes(src, HEADER_PREFIX_BYTES);
  if (bytes && needsFullRead(bytes)) {
    bytes = decodeDataUrlBytes(src, Number.MAX_SAFE_INTEGER);
  }
  const size = bytes ? readImageHeaderSize(bytes) : null;
  if (size) assertDecodedImagePixelSize(size);
}

/**
 * fetch한 Blob의 헤더 크기가 pixel 상한을 넘으면 image_too_large로 throw 한다.
 *
 * @param blob byte 상한 검사를 통과한 원본 Blob
 */
export async function assertBlobImagePixelSize(blob: Blob): Promise<void> {
  let bytes = new Uint8Array(
    await blob.slice(0, HEADER_PREFIX_BYTES).arrayBuffer(),
  );
  if (needsFullRead(bytes)) {
    bytes = new Uint8Array(await blob.arrayBuffer());
  }
  const size = readImageHeaderSize(bytes);
  if (size) assertDecodedImagePixelSize(size);
}
