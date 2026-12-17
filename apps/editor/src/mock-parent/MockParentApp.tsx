import { createIframeCallController } from "@cp949/iframecall/host";
import {
  type CSSProperties,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type {
  EditorImageResult,
  ImageEditorCommands,
  ImageEditorNotifications,
} from "../protocol/types";

const TEST_IMAGE_DATA_URL = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180"><rect width="320" height="180" fill="#ffffff"/><rect x="0" y="0" width="160" height="180" fill="#ef4444"/><rect x="160" y="0" width="160" height="180" fill="#2563eb"/><rect x="120" y="60" width="80" height="60" fill="#111827"/></svg>',
)}`;

// SVG preprocess wrapper가 sanitize 후에도 root가 <svg>가 아닌 broken XML을
// editor pipeline에서 image_decode_failed로 거부하는지 e2e에서 확인할 때 사용한다.
// open tag만 있고 닫히지 않은 SVG라 DOMParser가 parser error를 만든다.
const BROKEN_SVG_DATA_URL = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(
  "<svg><rect>",
)}`;

// 작은 intrinsic size(16×16)에 고대비 대각선과 작은 색 셀을 가진 SVG fixture.
// 큰 imageMaxLength로 export할 때 초기 raster 해상도(16×16)에 픽셀 품질이
// 묶이는지 e2e가 관찰할 수 있도록 vector 디테일이 raster 격자보다 작은
// 단위로 분포한다.
const TINY_DETAILED_SVG_DATA_URL = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 16 16">' +
    '<rect width="16" height="16" fill="#ffffff"/>' +
    '<path d="M0 0 L16 16 M16 0 L0 16" stroke="#000000" stroke-width="0.5"/>' +
    '<rect x="3" y="3" width="2" height="2" fill="#ef4444"/>' +
    '<rect x="11" y="11" width="2" height="2" fill="#2563eb"/>' +
    "</svg>",
)}`;

const HIGH_DETAIL_SVG_LINES = Array.from(
  { length: 40 },
  (_, index) =>
    `<path d="M${2 + index * 4} 0 V160" stroke="#000000" stroke-width="0.35"/>`,
).join("");

// 작은 표시 크기에 많은 얇은 선을 담은 SVG fixture.
// SVG가 목표 크기로 vector rasterize되지 않고 작은 intrinsic bitmap으로 먼저
// 굳으면 선이 회색으로 퍼지거나 사라져 crop preview 품질 회귀를 드러낸다.
const HIGH_DETAIL_SVG_DATA_URL = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 160 160"><rect width="160" height="160" fill="#ffffff"/>${HIGH_DETAIL_SVG_LINES}<rect x="20" y="20" width="20" height="20" fill="#ef4444"/><rect x="120" y="120" width="20" height="20" fill="#2563eb"/></svg>`,
)}`;

// EXIF orientation 6이 들어 있는 JPEG fixture를 client 측에서 만든다.
// pixel 패턴은 stored 좌표계(120 wide × 80 tall) 기준으로 좌상 빨강, 우상 파랑,
// 좌하 검정을 가진다. orientation 6 (시계 방향 90° 회전)이 적용되면 display는
// 80 wide × 120 tall이 되고 빨강은 우상, 파랑은 우하, 검정은 좌상으로 옮겨간다.
// e2e는 이 변환이 실제로 일어났는지 metadata 크기와 픽셀 위치로 확인한다.
const EXIF_FIXTURE_STORED_WIDTH = 120;
const EXIF_FIXTURE_STORED_HEIGHT = 80;

// pixel 상한(24MP)을 명확히 초과하는 PNG fixture 크기.
// 6000 × 4001 = 24,006,000 pixels로 24MP 경계에서 6000 pixel만 벗어나
// imageSizePolicy의 assertDecodedImagePixelSize가 image_too_large로 거절하는지를
// e2e가 그대로 관찰할 수 있게 한다. base64 본문은 매우 길지만 useMemo로 한 번만
// 만들고 controller.invoke로만 흘려 보낸다.
const TOO_LARGE_PNG_WIDTH = 6000;
const TOO_LARGE_PNG_HEIGHT = 4001;

// pixel 상한(24MP) 경계 바로 아래에 정확히 닿는 PNG fixture 크기.
// 6000 × 4000 = 24,000,000 pixels로 assertDecodedImagePixelSize의 `<=` 비교가
// 통과해야 하는 경계 값이다. 같은 그리기 기법으로 행 한 줄만 줄여서 위쪽
// fixture(6000×4001)와 성공/실패 경계를 한 화면에서 비교하기 쉽게 한다.
const MAX_EDGE_PNG_WIDTH = 6000;
const MAX_EDGE_PNG_HEIGHT = 4000;

/**
 * SOI 직후에 orientation = 6 EXIF가 들어간 APP1 segment를 삽입한 JPEG data URL을 만든다.
 *
 * 기본 JPEG는 client canvas.toDataURL("image/jpeg")로 생성하고, base64 본문을 byte로
 * 풀어 SOI(0xFFD8) 다음에 직접 작성한 APP1 EXIF segment를 끼운다. base64 literal을
 * 소스에 박지 않으므로 fixture 패턴이 바뀌어도 코드 변경 한 곳에서 유지된다.
 *
 * host-test에도 동등 builder가 있다 (apps/host-test/src/fixtures/createExifOrientation6Jpeg.ts).
 * 두 builder는 같은 fixture 경계를 공유하므로 stored 크기(120×80), JPEG quality(0.92),
 * 색 셀 layout(흰 배경 위 좌상 빨강·우상 파랑·좌하 검정), EXIF orientation 6 segment
 * bytes를 함께 변경해야 의미가 어긋나지 않는다. 실패 처리만 비대칭이다 — 이 쪽은 editor
 * flow가 빈 payload를 안전히 흡수하므로 ""를 반환하고, host-test 쪽은 resolveFixtureImage가
 * throw를 host-visible 오류로 표면화하므로 throw로 동작한다.
 */
function createExifOrientation6JpegDataUrl(): string {
  if (typeof document === "undefined") return "";
  const width = EXIF_FIXTURE_STORED_WIDTH;
  const height = EXIF_FIXTURE_STORED_HEIGHT;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) return "";
  // 명도 차가 큰 색만 사용해 JPEG 압축 후에도 위치 식별이 쉽게 한다.
  // 흰색 배경 위에 4분할 중 일부만 채워, e2e가 정확한 corner를 짚을 수 있게 한다.
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, width, height);
  const cellWidth = width / 3;
  const cellHeight = height / 2;
  context.fillStyle = "#ef4444";
  context.fillRect(0, 0, cellWidth, cellHeight);
  context.fillStyle = "#2563eb";
  context.fillRect(cellWidth * 2, 0, cellWidth, cellHeight);
  context.fillStyle = "#000000";
  context.fillRect(0, cellHeight, cellWidth, cellHeight);

  const baseDataUrl = canvas.toDataURL("image/jpeg", 0.92);
  const commaIndex = baseDataUrl.indexOf(",");
  if (commaIndex < 0) return "";
  const header = baseDataUrl.slice(0, commaIndex);
  const body = baseDataUrl.slice(commaIndex + 1);
  let baseBytes: Uint8Array;
  try {
    const binary = atob(body);
    baseBytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      baseBytes[i] = binary.charCodeAt(i);
    }
  } catch {
    return "";
  }
  // SOI 검증. canvas.toDataURL이 항상 0xFFD8로 시작하지만 방어적으로 확인한다.
  if (baseBytes.length < 2 || baseBytes[0] !== 0xff || baseBytes[1] !== 0xd8) {
    return "";
  }

  const exifSegment = buildOrientation6App1Segment();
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

/**
 * orientation 6만 담은 최소 APP1 EXIF segment byte 배열을 만든다.
 * little-endian TIFF, IFD0에 orientation tag 한 개만 가진다.
 *
 * Layout (모두 LE 기준):
 *   FF E1                               APP1 marker
 *   00 22                               segment length (length field 포함, marker 제외)
 *   45 78 69 66 00 00                   "Exif\0\0" identifier (6)
 *   49 49 2A 00 08 00 00 00             TIFF header (LE, magic, IFD0 offset = 8)
 *   01 00                               IFD0 entry count
 *   12 01 03 00 01 00 00 00 06 00 00 00 orientation entry (tag 0x0112, type SHORT, count 1, value 6)
 *   00 00 00 00                         next IFD offset = 0
 */
function buildOrientation6App1Segment(): Uint8Array {
  return new Uint8Array([
    0xff, 0xe1, 0x00, 0x22, 0x45, 0x78, 0x69, 0x66, 0x00, 0x00, 0x49, 0x49,
    0x2a, 0x00, 0x08, 0x00, 0x00, 0x00, 0x01, 0x00, 0x12, 0x01, 0x03, 0x00,
    0x01, 0x00, 0x00, 0x00, 0x06, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
  ]);
}

/**
 * 임의 크기의 PNG data URL을 client에서 그려 만든다.
 *
 * 6000×4001(24MP 초과)과 6000×4000(24MP 경계) 두 fixture가 동일한 그리기 절차를
 * 공유하도록 width/height를 인자로 받는 한 helper로 합쳐 둔다. 단색은 PNG 압축이
 * 너무 작아져 byte 기준 검증이 흐려지므로 대각 그라데이션을 칠해 bytes를 적당히
 * 키우면서도 디코드 후 pixel 수가 결정 요인으로 남게 한다.
 *
 * SSR/Node 환경에서 호출되면 document/canvas API가 없으므로 빈 문자열을 돌려 받아
 * 동일 입력 helper들과 동일한 실패 흡수 패턴을 따른다. 결과 base64는 매우 길어
 * UI/log에 직접 노출되지 않도록 호출자가 controller.invoke로만 흘려 보낸다.
 */
function createSolidPngDataUrl(width: number, height: number): string {
  if (typeof document === "undefined") return "";
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) return "";
  // 대각 그라데이션. 단색을 피해 PNG 압축이 byte 상한보다 한참 작아지지 않도록 한다.
  const gradient = context.createLinearGradient(0, 0, width, height);
  gradient.addColorStop(0, "#0f766e");
  gradient.addColorStop(1, "#082f49");
  context.fillStyle = gradient;
  context.fillRect(0, 0, width, height);
  return canvas.toDataURL("image/png");
}

type Mode = "create" | "edit";
type LogEntry = {
  readonly id: string;
  readonly text: string;
};

/**
 * iframe protocol을 수동으로 확인하는 Vite mock-parent 화면이다.
 */
export function MockParentApp() {
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const controllerRef = useRef<ReturnType<
    typeof createIframeCallController<
      ImageEditorCommands,
      ImageEditorNotifications
    >
  > | null>(null);
  const logIdRef = useRef(0);
  const [mode, setMode] = useState<Mode>("create");
  const [iframeSrc, setIframeSrc] = useState<string | undefined>();
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [latestResult, setLatestResult] = useState<EditorImageResult | null>(
    null,
  );
  const [protocolStatus, setProtocolStatus] = useState("mounting");

  // controller 준비 전 command 호출을 막아 iframecall queue 의존을 UI에 노출하지 않는다.
  const isProtocolReady = protocolStatus === "ready";

  const nextIframeSrc = useMemo(() => {
    if (typeof window === "undefined") return undefined;
    const parentOrigin = window.location.origin;
    const iframeUrl = new URL(
      `${import.meta.env.BASE_URL}${mode}`,
      parentOrigin,
    );
    iframeUrl.searchParams.set("iframeToken", "_standalone");
    iframeUrl.searchParams.set("parentOrigin", parentOrigin);
    return iframeUrl.toString();
  }, [mode]);

  // orientation 6 EXIF JPEG fixture는 client에서만 만들 수 있다.
  // mount 후 한 번만 빌드해 두고 button click마다 재사용하도록 useMemo로 캐시한다.
  // SSR 단계에서 호출되지 않도록 useMemo 내부에서 typeof window를 다시 점검한다.
  const exifOrientationJpegDataUrl = useMemo(() => {
    if (typeof window === "undefined") return "";
    return createExifOrientation6JpegDataUrl();
  }, []);

  // 24MP를 초과하는 PNG fixture도 mount 시 한 번만 빌드해 캐시한다.
  // 6000×4001 canvas의 toDataURL은 비싸므로 button click 마다 재생성하지 않는다.
  // SSR에서는 빈 문자열을 돌려 받아 button click이 그대로 controller.invoke("updateImage", [""])로
  // 흐르지 않도록 callback 쪽에서 추가 guard를 두지 않아도 mock-parent flow는 안전하다 —
  // ready 진입 후에만 button이 보이고, ready 시점은 client mount 이후이기 때문이다.
  const tooLargePngDataUrl = useMemo(() => {
    if (typeof window === "undefined") return "";
    return createSolidPngDataUrl(TOO_LARGE_PNG_WIDTH, TOO_LARGE_PNG_HEIGHT);
  }, []);

  // 24MP 경계에 정확히 닿는 PNG fixture(6000×4000). 성공 경로 e2e가
  // assertDecodedImagePixelSize의 `<=` 비교 경계에서 그대로 통과하는지 보기 위한
  // 입구다. 6000×4001과 동일한 그리기 절차를 공유하면서 행 한 줄만 줄여 두므로
  // mount 시 두 번째 6000×4000 canvas가 한 번 더 그려진다 — 비싸지만 useMemo로
  // 묶어 button click마다 재실행되지 않게 막는다.
  const maxEdgePngDataUrl = useMemo(() => {
    if (typeof window === "undefined") return "";
    return createSolidPngDataUrl(MAX_EDGE_PNG_WIDTH, MAX_EDGE_PNG_HEIGHT);
  }, []);

  const appendLog = useCallback((text: string) => {
    logIdRef.current += 1;
    const id = `${logIdRef.current}-${performance.now()}-${Math.random()}`;
    setLogs((current) => [...current, { id, text }]);
  }, []);

  useEffect(() => {
    const iframe = iframeRef.current;
    if (!iframe || !nextIframeSrc) return;

    let active = true;
    setIframeSrc(undefined);
    setProtocolStatus("mounting");

    const controller = createIframeCallController<
      ImageEditorCommands,
      ImageEditorNotifications
    >({
      iframe,
      targetOrigin: window.location.origin,
      readyPolicy: "queue",
    });
    controllerRef.current = controller;

    const unsubscribeState = controller.onNotificationFromIframe(
      "stateChanged",
      (payload) => {
        appendLog(`stateChanged ${JSON.stringify(payload)}`);
      },
    );
    const unsubscribeImageResult = controller.onNotificationFromIframe(
      "imageResult",
      (payload) => {
        setLatestResult(payload);
        appendLog(formatImageResult("imageResult", payload));
      },
    );
    const unsubscribeError = controller.onNotificationFromIframe(
      "error",
      (payload) => {
        appendLog(`error ${JSON.stringify(payload)}`);
      },
    );
    const unsubscribeCancel = controller.onNotificationFromIframe(
      "cancel",
      () => {
        appendLog("cancel");
      },
    );

    controller.ready
      .then(() => {
        if (!active) return;
        setProtocolStatus("ready");
        appendLog("ready");
      })
      .catch((error: unknown) => {
        if (!active) return;
        setProtocolStatus("terminated");
        appendLog(`ready rejected ${JSON.stringify(error)}`);
      });

    controller.terminated.then((error) => {
      if (!active) return;
      setProtocolStatus("terminated");
      appendLog(`terminated ${JSON.stringify(error)}`);
    });

    setIframeSrc(nextIframeSrc);

    return () => {
      active = false;
      unsubscribeState();
      unsubscribeImageResult();
      unsubscribeError();
      unsubscribeCancel();
      if (controllerRef.current === controller) {
        controllerRef.current = null;
      }
      void controller.dispose("mock_parent_unmount");
    };
  }, [appendLog, nextIframeSrc]);

  const selectMode = useCallback(
    (nextMode: Mode) => {
      // 새 iframe lifecycle이 effect를 시작하기 전에도 command UI를 즉시 잠근다.
      if (nextMode !== mode) {
        setProtocolStatus("mounting");
      }
      setMode(nextMode);
      setLogs([]);
      setLatestResult(null);
    },
    [mode],
  );

  const callUpdateImage = useCallback(async () => {
    try {
      await controllerRef.current?.invoke("updateImage", [TEST_IMAGE_DATA_URL]);
      appendLog("invoke updateImage ok");
    } catch (error) {
      appendLog(`invoke updateImage error ${JSON.stringify(error)}`);
    }
  }, [appendLog]);

  const callUpdateInvalidImage = useCallback(async () => {
    try {
      await controllerRef.current?.invoke("updateImage", ["not-an-image"]);
      appendLog("invoke updateInvalidImage ok");
    } catch (error) {
      appendLog(`invoke updateInvalidImage error ${JSON.stringify(error)}`);
    }
  }, [appendLog]);

  // broken SVG가 sanitize/compat 단계에서 거절되어 host에서 image_decode_failed로 보이는지 검증할 때 사용한다.
  const callUpdateBrokenSvgImage = useCallback(async () => {
    try {
      await controllerRef.current?.invoke("updateImage", [BROKEN_SVG_DATA_URL]);
      appendLog("invoke updateBrokenSvgImage ok");
    } catch (error) {
      appendLog(`invoke updateBrokenSvgImage error ${JSON.stringify(error)}`);
    }
  }, [appendLog]);

  // 작은 intrinsic size SVG가 큰 maxLength로 export될 때 raster 품질이
  // 초기 natural size에 묶이지 않는지 e2e가 관찰할 입구로 사용한다.
  const callUpdateTinyDetailedSvg = useCallback(async () => {
    try {
      await controllerRef.current?.invoke("updateImage", [
        TINY_DETAILED_SVG_DATA_URL,
      ]);
      appendLog("invoke updateTinyDetailedSvg ok");
    } catch (error) {
      appendLog(`invoke updateTinyDetailedSvg error ${JSON.stringify(error)}`);
    }
  }, [appendLog]);

  // 고주파 얇은 선 SVG가 crop 적용 후에도 목표 출력 크기에서 선명하게
  // rasterize되는지 e2e가 관찰할 입구로 사용한다.
  const callUpdateHighDetailSvg = useCallback(async () => {
    try {
      await controllerRef.current?.invoke("updateImage", [
        HIGH_DETAIL_SVG_DATA_URL,
      ]);
      appendLog("invoke updateHighDetailSvg ok");
    } catch (error) {
      appendLog(`invoke updateHighDetailSvg error ${JSON.stringify(error)}`);
    }
  }, [appendLog]);

  // EXIF orientation 6 JPEG fixture를 editor pipeline으로 보낸다.
  // pipeline의 preprocessJpegExifOrientation이 width/height를 swap하고 픽셀을
  // 정규화하는지 e2e가 관찰할 진입점이다. visible UI에 base64 본문을 노출하지 않도록
  // log에는 ok/error 짧은 문자열만 남긴다.
  const callUpdateExifOrientation = useCallback(async () => {
    try {
      await controllerRef.current?.invoke("updateImage", [
        exifOrientationJpegDataUrl,
      ]);
      appendLog("invoke updateExifOrientation ok");
    } catch (error) {
      appendLog(`invoke updateExifOrientation error ${JSON.stringify(error)}`);
    }
  }, [appendLog, exifOrientationJpegDataUrl]);

  // 24MP를 초과하는 PNG fixture를 editor pipeline으로 보낸다.
  // pipeline의 assertDecodedImagePixelSize가 image_too_large로 거절해
  // command failure / error notify / stateChanged.errorCode 세 표면에 모두
  // 동일 코드가 노출되는지를 e2e가 검증할 진입점이다. catch에 들어오는
  // error 객체는 orchestration이 만든 { code, message, command } shape이므로
  // JSON.stringify로 직렬화해도 base64 본문은 포함되지 않는다.
  const callUpdateTooLargePng = useCallback(async () => {
    try {
      await controllerRef.current?.invoke("updateImage", [tooLargePngDataUrl]);
      appendLog("invoke updateTooLargePng ok");
    } catch (error) {
      appendLog(`invoke updateTooLargePng error ${JSON.stringify(error)}`);
    }
  }, [appendLog, tooLargePngDataUrl]);

  // 24MP 경계 바로 아래(6000×4000) PNG를 editor pipeline으로 보낸다.
  // 같은 정책의 성공 경로 e2e가 ready → requestImageResult 흐름을 그대로 통과하는지
  // 보기 위한 진입점이다. base64 본문은 길지만 log에는 ok/error 짧은 문자열만 남긴다.
  const callUpdateMaxEdgePng = useCallback(async () => {
    try {
      await controllerRef.current?.invoke("updateImage", [maxEdgePngDataUrl]);
      appendLog("invoke updateMaxEdgePng ok");
    } catch (error) {
      appendLog(`invoke updateMaxEdgePng error ${JSON.stringify(error)}`);
    }
  }, [appendLog, maxEdgePngDataUrl]);

  const callSetCropAspectRatios = useCallback(async () => {
    try {
      // e2e가 overlay button label과 selected aria-pressed를 키 그대로 검증한다.
      // setCropAspectRatios 후 첫 번째 비율(`3:4`)이 선택되어 active crop rect가 세로형으로 보정된다.
      await controllerRef.current?.invoke("setCropAspectRatios", [
        [
          { key: "3:4", ratio: 3 / 4 },
          { key: "9:16", ratio: 9 / 16 },
          { key: "1:1", ratio: 1 },
          { key: "16:9", ratio: 16 / 9 },
          { key: "4:3", ratio: 4 / 3 },
          { key: "21:9", ratio: 21 / 9 },
          { key: "Panorama 2.39:1", ratio: 2.39 },
          { key: "Very wide custom crop", ratio: 3 },
        ],
      ]);
      appendLog("invoke setCropAspectRatios ok");
    } catch (error) {
      appendLog(`invoke setCropAspectRatios error ${JSON.stringify(error)}`);
    }
  }, [appendLog]);

  const callSetSquareCropAspectRatio = useCallback(async () => {
    try {
      // 비율을 지정하면 그 비율만 남고 "자유"가 사라지는지 e2e가 확인한다.
      await controllerRef.current?.invoke("setCropAspectRatios", [
        [{ key: "1:1", ratio: 1 }],
      ]);
      appendLog("invoke setCropAspectRatios 1:1 ok");
    } catch (error) {
      appendLog(
        `invoke setCropAspectRatios 1:1 error ${JSON.stringify(error)}`,
      );
    }
  }, [appendLog]);

  const callResetCropAspectRatios = useCallback(async () => {
    try {
      // 빈 목록은 제한 해제다. 기본 비율과 "자유"가 돌아와야 한다.
      await controllerRef.current?.invoke("setCropAspectRatios", [[]]);
      appendLog("invoke setCropAspectRatios [] ok");
    } catch (error) {
      appendLog(`invoke setCropAspectRatios [] error ${JSON.stringify(error)}`);
    }
  }, [appendLog]);

  const callSetImageMaxLength = useCallback(async () => {
    try {
      await controllerRef.current?.invoke("setImageMaxLength", [128]);
      appendLog("invoke setImageMaxLength ok");
    } catch (error) {
      appendLog(`invoke setImageMaxLength error ${JSON.stringify(error)}`);
    }
  }, [appendLog]);

  // 작은 intrinsic size SVG를 큰 long-edge로 export할 때 어떤 raster
  // 품질이 나오는지 측정하기 위한 별도 max length 입구. 기본 128 button과
  // 분리해 기존 e2e가 깨지지 않도록 한다.
  const callSetImageMaxLength512 = useCallback(async () => {
    try {
      await controllerRef.current?.invoke("setImageMaxLength", [512]);
      appendLog("invoke setImageMaxLength512 ok");
    } catch (error) {
      appendLog(`invoke setImageMaxLength512 error ${JSON.stringify(error)}`);
    }
  }, [appendLog]);

  const callRequestImageResult = useCallback(async () => {
    try {
      const result = await controllerRef.current?.invoke(
        "requestImageResult",
        [],
      );
      if (!result) return;
      setLatestResult(result);
      appendLog(formatImageResult("requestImageResult", result));
    } catch (error) {
      appendLog(`invoke requestImageResult error ${JSON.stringify(error)}`);
    }
  }, [appendLog]);

  // 현재 editor 상태만 JSON으로 기록해 host가 response 값을 직접 확인할 수 있게 한다.
  const callGetStateSnapshot = useCallback(async () => {
    try {
      const snapshot = await controllerRef.current?.invoke(
        "getStateSnapshot",
        [],
      );
      if (!snapshot) return;
      appendLog(`getStateSnapshot ${JSON.stringify(snapshot)}`);
    } catch (error) {
      appendLog(`invoke getStateSnapshot error ${JSON.stringify(error)}`);
    }
  }, [appendLog]);

  const callCancel = useCallback(async () => {
    try {
      await controllerRef.current?.invoke("cancel", []);
      appendLog("invoke cancel ok");
    } catch (error) {
      appendLog(`invoke cancel error ${JSON.stringify(error)}`);
    }
  }, [appendLog]);

  return (
    <main style={styles.page}>
      <section style={styles.controls} aria-label="Mock parent controls">
        <div style={styles.modeRow}>
          <button
            aria-pressed={mode === "create"}
            data-testid="mode-create"
            onClick={() => selectMode("create")}
            style={mode === "create" ? styles.activeButton : styles.button}
            type="button"
          >
            Create
          </button>
          <button
            aria-pressed={mode === "edit"}
            data-testid="mode-edit"
            onClick={() => selectMode("edit")}
            style={mode === "edit" ? styles.activeButton : styles.button}
            type="button"
          >
            Edit
          </button>
          <span data-testid="active-mode" style={styles.activeMode}>
            {mode === "create" ? "Create" : "Edit"}
          </span>
          <span data-testid="protocol-status" style={styles.activeMode}>
            {protocolStatus}
          </span>
        </div>

        <div style={styles.commandRow}>
          <button
            data-testid="command-update-image"
            onClick={() => void callUpdateImage()}
            style={styles.button}
            type="button"
          >
            updateImage
          </button>
          <button
            data-testid="command-update-invalid-image"
            onClick={() => void callUpdateInvalidImage()}
            style={styles.button}
            type="button"
          >
            updateInvalidImage
          </button>
          <button
            data-testid="command-update-broken-svg"
            onClick={() => void callUpdateBrokenSvgImage()}
            style={styles.button}
            type="button"
          >
            updateBrokenSvg
          </button>
          <button
            data-testid="command-update-tiny-svg"
            onClick={() => void callUpdateTinyDetailedSvg()}
            style={styles.button}
            type="button"
          >
            updateTinyDetailedSvg
          </button>
          <button
            data-testid="command-update-high-detail-svg"
            onClick={() => void callUpdateHighDetailSvg()}
            style={styles.button}
            type="button"
          >
            updateHighDetailSvg
          </button>
          <button
            data-testid="command-update-exif-orientation"
            onClick={() => void callUpdateExifOrientation()}
            style={styles.button}
            type="button"
          >
            updateExifOrientation
          </button>
          <button
            data-testid="command-update-too-large-png"
            onClick={() => void callUpdateTooLargePng()}
            style={styles.button}
            type="button"
          >
            updateTooLargePng
          </button>
          <button
            data-testid="command-update-max-edge-png"
            onClick={() => void callUpdateMaxEdgePng()}
            style={styles.button}
            type="button"
          >
            updateMaxEdgePng
          </button>
          <button
            data-testid="command-set-ratios"
            onClick={() => void callSetCropAspectRatios()}
            style={styles.button}
            type="button"
          >
            setCropAspectRatios
          </button>
          <button
            data-testid="command-set-square-ratio"
            onClick={() => void callSetSquareCropAspectRatio()}
            style={styles.button}
            type="button"
          >
            setCropAspectRatios 1:1
          </button>
          <button
            data-testid="command-reset-ratios"
            onClick={() => void callResetCropAspectRatios()}
            style={styles.button}
            type="button"
          >
            setCropAspectRatios []
          </button>
          <button
            data-testid="command-set-max-length"
            onClick={() => void callSetImageMaxLength()}
            style={styles.button}
            type="button"
          >
            setImageMaxLength
          </button>
          <button
            data-testid="command-set-max-length-512"
            onClick={() => void callSetImageMaxLength512()}
            style={styles.button}
            type="button"
          >
            setImageMaxLength512
          </button>
          <button
            data-testid="command-get-state-snapshot"
            disabled={!isProtocolReady}
            onClick={() => void callGetStateSnapshot()}
            style={styles.button}
            type="button"
          >
            Get state snapshot
          </button>
          <button
            data-testid="command-request-result"
            onClick={() => void callRequestImageResult()}
            style={styles.button}
            type="button"
          >
            requestImageResult
          </button>
          <button
            data-testid="command-cancel"
            onClick={() => void callCancel()}
            style={styles.button}
            type="button"
          >
            cancel
          </button>
        </div>
      </section>

      <section style={styles.shell}>
        <iframe
          data-testid="editor-frame"
          key={mode}
          ref={iframeRef}
          src={iframeSrc}
          style={styles.iframe}
          title="Image Editor iframe"
        />
        <aside style={styles.logPanel} aria-label="Iframe notifications">
          <h2 style={styles.logTitle}>Notifies</h2>
          <ol data-testid="notify-log" style={styles.logList}>
            {logs.map((log) => (
              <li key={log.id} style={styles.logItem}>
                {log.text}
              </li>
            ))}
          </ol>
          <output data-testid="latest-image-result" hidden>
            {latestResult?.value ?? ""}
          </output>
          <output data-testid="latest-image-result-metadata" hidden>
            {latestResult
              ? JSON.stringify({
                  width: latestResult.width,
                  height: latestResult.height,
                  mimeType: latestResult.mimeType,
                })
              : ""}
          </output>
        </aside>
      </section>
    </main>
  );
}

function formatImageResult(source: string, result: EditorImageResult) {
  return `${source} ${result.value.slice(0, 36)} ${result.width}x${result.height} ${result.mimeType}`;
}

const styles = {
  page: {
    background: "#f5f7f8",
    color: "#1f2933",
    display: "grid",
    gap: 12,
    minHeight: "100vh",
    padding: 12,
  },
  controls: {
    alignItems: "center",
    background: "#ffffff",
    border: "1px solid #d8dde2",
    display: "flex",
    flexWrap: "wrap",
    gap: 10,
    justifyContent: "space-between",
    padding: 10,
  },
  modeRow: {
    alignItems: "center",
    display: "flex",
    flexWrap: "wrap",
    gap: 8,
  },
  commandRow: {
    display: "flex",
    flexWrap: "wrap",
    gap: 8,
  },
  button: {
    background: "#ffffff",
    border: "1px solid #b7c0c8",
    color: "#1f2933",
    cursor: "pointer",
    font: "inherit",
    fontWeight: 700,
    minHeight: 36,
    padding: "0 11px",
  },
  activeButton: {
    background: "#0f766e",
    border: "1px solid #0f766e",
    color: "#ffffff",
    cursor: "pointer",
    font: "inherit",
    fontWeight: 700,
    minHeight: 36,
    padding: "0 11px",
  },
  activeMode: {
    color: "#66717d",
    fontSize: 14,
    fontWeight: 700,
  },
  shell: {
    display: "grid",
    gap: 12,
    gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 360px), 1fr))",
    minHeight: 0,
  },
  iframe: {
    background: "#ffffff",
    border: "1px solid #d8dde2",
    height: "calc(100vh - 88px)",
    minHeight: 560,
    width: "100%",
  },
  logPanel: {
    background: "#ffffff",
    border: "1px solid #d8dde2",
    minHeight: 180,
    padding: 10,
  },
  logTitle: {
    fontSize: 16,
    lineHeight: 1.2,
    margin: "0 0 8px",
  },
  logList: {
    display: "grid",
    gap: 6,
    margin: 0,
    paddingInlineStart: 20,
  },
  logItem: {
    fontFamily:
      'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace',
    fontSize: 12,
    overflowWrap: "anywhere",
  },
} satisfies Record<string, CSSProperties>;
