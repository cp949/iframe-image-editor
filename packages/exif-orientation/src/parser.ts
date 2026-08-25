import type { ExifOrientationValue } from "./types.ts";

// JPEG marker 상수.
const SOI_MARKER = 0xffd8;
const APP1_MARKER = 0xffe1;
const SOS_MARKER = 0xffda; // Start of Scan: 이후는 image data라 metadata 탐색을 멈춘다.

// EXIF identifier "Exif\0\0" (6 byte).
const EXIF_IDENTIFIER = [0x45, 0x78, 0x69, 0x66, 0x00, 0x00] as const;
const EXIF_TAG_ORIENTATION = 0x0112;
const EXIF_TYPE_SHORT = 3;

// SOFn(Start Of Frame) marker 범위. 0xFFC0~0xFFCF에서 0xFFC4(DHT), 0xFFC8(JPG), 0xFFCC(DAC)는
// SOF가 아니므로 size-only 파서에서 명시적으로 걸러낸다.
const SOF_MARKER_MIN = 0xffc0;
const SOF_MARKER_MAX = 0xffcf;
const NON_SOF_MARKERS = new Set([0xffc4, 0xffc8, 0xffcc]);

/**
 * JPEG bytes에서 IFD0의 orientation tag 값을 읽는다.
 * APP1 segment, EXIF identifier, TIFF endian, IFD0 tag 어느 단계라도 spec에 어긋나면 null을 반환한다.
 * SHORT type, count == 1, 값 1~8만 받아들이고 그 외는 모두 null로 처리한다.
 */
export function readExifOrientation(
  bytes: Uint8Array,
): ExifOrientationValue | null {
  // SOI 검증: 첫 두 byte가 0xFFD8가 아니면 JPEG가 아니다.
  if (bytes.length < 4) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint16(0) !== SOI_MARKER) return null;

  // SOI 이후를 segment 단위로 훑는다. APP1만 보면 되므로 SOS를 만나면 즉시 중단한다.
  let offset = 2;
  while (offset + 4 <= bytes.length) {
    const marker = view.getUint16(offset);
    // marker는 항상 0xFF로 시작해야 한다. 정렬이 깨지면 손상으로 간주.
    if ((marker & 0xff00) !== 0xff00) return null;
    if (marker === SOS_MARKER) return null;

    const segmentLength = view.getUint16(offset + 2);
    if (segmentLength < 2) return null;

    const segmentStart = offset + 2;
    const segmentEnd = segmentStart + segmentLength;
    if (segmentEnd > bytes.length) return null;

    if (marker === APP1_MARKER) {
      const orientation = readOrientationFromApp1(
        view,
        segmentStart + 2,
        segmentEnd,
      );
      if (orientation !== null) return orientation;
    }

    offset = segmentEnd;
  }
  return null;
}

/**
 * JPEG bytes에서 SOFn segment의 stored width/height만 읽는 minimal parser.
 *
 * size-only SOF parser for defensive guard. 픽셀 데이터에는 손대지 않고 SOFn 헤더의
 * 8byte (precision 1 + height 2 + width 2 + components 1)만 본다. SOF segment를 만나지
 * 못하거나 segment가 spec에 어긋나면 null을 돌려준다.
 *
 * 이 정보는 createImageBitmap이 정말로 EXIF auto-orient를 적용했는지 확인하는 용도로만 쓰며
 * 실제 디코드/렌더링에는 영향을 주지 않는다.
 */
export function readJpegStoredSize(
  bytes: Uint8Array,
): { readonly width: number; readonly height: number } | null {
  if (bytes.length < 4) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint16(0) !== SOI_MARKER) return null;

  let offset = 2;
  while (offset + 4 <= bytes.length) {
    const marker = view.getUint16(offset);
    if ((marker & 0xff00) !== 0xff00) return null;
    if (marker === SOS_MARKER) return null;

    const segmentLength = view.getUint16(offset + 2);
    if (segmentLength < 2) return null;
    const segmentStart = offset + 2;
    const segmentEnd = segmentStart + segmentLength;
    if (segmentEnd > bytes.length) return null;

    if (
      marker >= SOF_MARKER_MIN &&
      marker <= SOF_MARKER_MAX &&
      !NON_SOF_MARKERS.has(marker)
    ) {
      // SOFn payload: precision(1) + height(2) + width(2) + components(1) ...
      // segmentStart는 length 필드(2byte)의 시작이므로, payload는 +2 offset에서 시작한다.
      const payloadStart = segmentStart + 2;
      if (segmentEnd - payloadStart < 6) return null;
      const height = view.getUint16(payloadStart + 1);
      const width = view.getUint16(payloadStart + 3);
      return { width, height };
    }

    offset = segmentEnd;
  }
  return null;
}

/**
 * APP1 segment 내부의 EXIF TIFF block에서 orientation을 읽는다.
 * 식별자/endian/IFD entry 중 어느 하나라도 spec에 안 맞으면 null을 반환해
 * 호출자가 다음 segment를 계속 탐색하거나 source를 그대로 통과시킬 수 있게 한다.
 */
function readOrientationFromApp1(
  view: DataView,
  payloadStart: number,
  payloadEnd: number,
): ExifOrientationValue | null {
  // EXIF identifier 6 byte 검증.
  if (payloadEnd - payloadStart < EXIF_IDENTIFIER.length + 8) return null;
  for (let i = 0; i < EXIF_IDENTIFIER.length; i += 1) {
    if (view.getUint8(payloadStart + i) !== EXIF_IDENTIFIER[i]) return null;
  }

  const tiffStart = payloadStart + EXIF_IDENTIFIER.length;
  const endianMarker = view.getUint16(tiffStart);
  let littleEndian: boolean;
  if (endianMarker === 0x4949) {
    littleEndian = true; // "II"
  } else if (endianMarker === 0x4d4d) {
    littleEndian = false; // "MM"
  } else {
    return null;
  }

  // TIFF magic 0x002A.
  if (view.getUint16(tiffStart + 2, littleEndian) !== 0x002a) return null;

  const ifd0Offset = view.getUint32(tiffStart + 4, littleEndian);
  const ifd0Start = tiffStart + ifd0Offset;
  if (ifd0Start + 2 > payloadEnd) return null;

  const entryCount = view.getUint16(ifd0Start, littleEndian);
  // 한 entry = 12 byte (tag 2 + type 2 + count 4 + value/offset 4).
  if (ifd0Start + 2 + entryCount * 12 > payloadEnd) return null;

  for (let i = 0; i < entryCount; i += 1) {
    const entryOffset = ifd0Start + 2 + i * 12;
    const tag = view.getUint16(entryOffset, littleEndian);
    if (tag !== EXIF_TAG_ORIENTATION) continue;

    const type = view.getUint16(entryOffset + 2, littleEndian);
    const count = view.getUint32(entryOffset + 4, littleEndian);
    if (type !== EXIF_TYPE_SHORT || count !== 1) return null;

    // SHORT 값은 4byte slot의 앞 2byte에 저장된다.
    const value = view.getUint16(entryOffset + 8, littleEndian);
    if (value < 1 || value > 8) return null;
    return value as ExifOrientationValue;
  }
  return null;
}
