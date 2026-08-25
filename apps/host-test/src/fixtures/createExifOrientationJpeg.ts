// orientation 1–8 EXIF가 들어 있는 JPEG data URL을 host-test에서 만든다.
//
// 같은 fixture는 mock-parent도 사용하지만, host-test 앱은 import 경계 때문에
// editor app source를 끌어오지 못한다. 이 모듈은 그 builder의 host-test 측 동등물이며,
// canvas로 stored 좌표계의 색 패턴을 그린 뒤 toDataURL("image/jpeg")로 받은 base64 본문에
// SOI(0xFFD8) 직후 APP1 EXIF orientation segment를 직접 끼워 넣는다.
//
// 실행 환경:
// - browser-only. SSR/Node 환경에서는 document/canvas/atob/btoa가 없으므로 즉시 거절한다.
// - generated source kind 안에서 await로 호출돼 catalog import 시점이 아닌 fixture 로드 시점에만 실행된다.
//
// 보안 노트:
// - 결과 data URL 본문은 호출자(resolveFixtureImage → controller.invoke("updateImage", ...))가
//   바로 controller에 넘기고 폐기한다. catalog 메모리에는 raw payload가 남지 않는다.

// stored 좌표계 기준 fixture 크기. swap orientation(5/6/7/8)이 적용되면 display는
// 80×120이 되고, non-swap orientation(1/2/3/4)은 display도 120×80을 유지한다.
const STORED_WIDTH = 120;
const STORED_HEIGHT = 80;

// JPEG 압축 품질. 0.92는 mock-parent 동등 builder와 같은 값으로 두어 재인코딩 후에도
// 위치 식별용 색 영역(빨강/파랑/검정)이 corner sampling으로 안전하게 잡히도록 한다.
const JPEG_QUALITY = 0.92;

// orientation 값을 받아 최소 APP1 EXIF segment byte 배열을 만든다.
// little-endian TIFF, IFD0에 orientation tag 한 개만 가진다.
//
// Layout (모두 LE 기준):
//   FF E1                               APP1 marker
//   00 22                               segment length (length field 포함, marker 제외)
//   45 78 69 66 00 00                   "Exif\0\0" identifier (6)
//   49 49 2A 00 08 00 00 00             TIFF header (LE, magic, IFD0 offset = 8)
//   01 00                               IFD0 entry count
//   12 01 03 00 01 00 00 00 ?? 00 00 00 orientation entry (tag 0x0112, type SHORT, count 1, value = orientation)
//   00 00 00 00                         next IFD offset = 0
function buildOrientationApp1Segment(
  orientation: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8,
): Uint8Array {
  return new Uint8Array([
    0xff,
    0xe1,
    0x00,
    0x22,
    0x45,
    0x78,
    0x69,
    0x66,
    0x00,
    0x00,
    0x49,
    0x49,
    0x2a,
    0x00,
    0x08,
    0x00,
    0x00,
    0x00,
    0x01,
    0x00,
    0x12,
    0x01,
    0x03,
    0x00,
    0x01,
    0x00,
    0x00,
    0x00,
    orientation,
    0x00,
    0x00,
    0x00,
    0x00,
    0x00,
    0x00,
    0x00,
  ]);
}

// stored 좌표계로 4분할 색 패턴(좌상 빨강, 우상 파랑, 좌하 검정, 흰색 배경)을 그린 JPEG에
// 지정한 orientation EXIF가 들어간 APP1 segment를 SOI 직후에 끼워 넣어 data URL로 돌려준다.
//
// orientation 5/6/7/8은 swap 동작으로 display 좌표계가 80×120이 되고,
// orientation 1/2/3/4는 non-swap 동작으로 display 좌표계가 120×80을 유지한다.
// editor pipeline은 createImageBitmap + canvas 재인코딩으로 픽셀을 정규화하고 EXIF metadata를 제거한다.
//
// 실패 시(SSR, canvas 미지원, base64 변환 오류 등)는 host-test 흐름과 일관되게 throw한다.
// resolveFixtureImage가 generated source의 build()를 await하므로 throw가 그대로
// load-failure 경로로 노출되지 않고 catch 단계에서 host-visible 오류로 표면화된다.
export async function createExifOrientationJpegDataUrl(
  orientation: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8,
): Promise<string> {
  if (typeof window === "undefined" || typeof document === "undefined") {
    throw new Error(
      "createExifOrientationJpegDataUrl은 브라우저 환경에서만 호출할 수 있다.",
    );
  }

  const canvas = document.createElement("canvas");
  canvas.width = STORED_WIDTH;
  canvas.height = STORED_HEIGHT;
  const context = canvas.getContext("2d");
  if (!context) {
    throw new Error("canvas 2d context를 얻지 못했다.");
  }

  // 흰색 배경 위에 6칸 grid 중 일부만 채워, e2e/수동 smoke가 corner sampling으로
  // 정규화 후 색 위치를 식별할 수 있게 한다. 명도 차가 큰 색만 사용해 JPEG 압축 후에도
  // 위치 판별이 흔들리지 않도록 한다.
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, STORED_WIDTH, STORED_HEIGHT);
  const cellWidth = STORED_WIDTH / 3;
  const cellHeight = STORED_HEIGHT / 2;
  context.fillStyle = "#ef4444";
  context.fillRect(0, 0, cellWidth, cellHeight);
  context.fillStyle = "#2563eb";
  context.fillRect(cellWidth * 2, 0, cellWidth, cellHeight);
  context.fillStyle = "#000000";
  context.fillRect(0, cellHeight, cellWidth, cellHeight);

  const baseDataUrl = canvas.toDataURL("image/jpeg", JPEG_QUALITY);
  const commaIndex = baseDataUrl.indexOf(",");
  if (commaIndex < 0) {
    throw new Error("canvas.toDataURL이 data URL 형식을 반환하지 않았다.");
  }
  const header = baseDataUrl.slice(0, commaIndex);
  const body = baseDataUrl.slice(commaIndex + 1);

  let baseBytes: Uint8Array;
  try {
    const binary = atob(body);
    baseBytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      baseBytes[i] = binary.charCodeAt(i);
    }
  } catch (cause) {
    throw new Error("JPEG base64 본문을 byte로 디코드하지 못했다.", { cause });
  }

  // SOI 검증. canvas.toDataURL("image/jpeg")는 항상 0xFFD8로 시작하지만 방어적으로 점검한다.
  if (baseBytes.length < 2 || baseBytes[0] !== 0xff || baseBytes[1] !== 0xd8) {
    throw new Error("JPEG SOI marker가 base64 본문에서 확인되지 않았다.");
  }

  const exifSegment = buildOrientationApp1Segment(orientation);
  const merged = new Uint8Array(baseBytes.length + exifSegment.length);
  merged[0] = 0xff;
  merged[1] = 0xd8;
  merged.set(exifSegment, 2);
  merged.set(baseBytes.subarray(2), 2 + exifSegment.length);

  let mergedBinary = "";
  for (let i = 0; i < merged.length; i += 1) {
    mergedBinary += String.fromCharCode(merged[i] ?? 0);
  }
  return `${header},${btoa(mergedBinary)}`;
}
