// editor image pipeline에서 SVG data URL을 정제된 SVG data URL로 바꾸는 wrapper.
//
// @cp949/web-image-util의 SVG decode, sanitize, browser compatibility 유틸을 얇게 감싸
// editor가 SVG를 DOM 문서가 아니라 안전한 image source로만 다루도록 한다.
// SVG 입력은 여기서 PNG로 rasterize하지 않고 정제된 SVG data URL을 그대로 유지한다.
// 실제 rasterize는 crop/export가 출력 크기를 결정한 뒤 수행한다.
//
// 실패는 모두 image pipeline의 image_decode_failed로 통일해 host가 단일 코드로 처리할 수 있게 한다.
// 별도 unsafe_svg/svg_preprocess_failed 같은 세분화 코드는 host UX 요구가 생기면 추가한다.

import {
  decodeSvgDataURL,
  enhanceBrowserCompatibility,
  sanitizeSvgForRendering,
} from "@cp949/web-image-util";

import { createImagePipelineError } from "./imagePipelineError";

/**
 * 정제/보정된 SVG를 다시 직렬화한 data URL을 담아 돌려주는 결과 타입.
 * 호출자(image pipeline)는 이 src를 PreparedImageSource.src로 그대로 사용한다.
 */
export type SvgPreprocessResult = {
  /** 정제된 SVG가 담긴 `data:image/svg+xml;charset=utf-8,...` 형식의 data URL */
  readonly src: string;
};

const SVG_DATA_URL_PREFIX = "data:image/svg+xml";
const SVG_PREPARE_FAILED_MESSAGE = "SVG image could not be prepared.";

// enhanceBrowserCompatibility가 fail-closed로 거절해야 할 warning 시작 문구.
// 본문이 SVG로 파싱되지 않거나 root가 svg가 아닌 경우만 거절하고, 환경 한계나
// 처리 단계의 부분 실패(예: happy-dom의 namespace selector 미지원)는 통과시킨다.
const FATAL_COMPAT_WARNING_PREFIXES = [
  "XML parse error",
  "Root element is not <svg>",
] as const;

/**
 * SVG data URL을 sanitize/compat 보정 후 다시 SVG data URL로 돌려준다.
 *
 * 실패 조건은 모두 같은 image_decode_failed pipeline error로 던진다.
 * - 입력이 SVG data URL이 아닐 때
 * - data URL 본문 decode 실패
 * - SVG root 검증 실패
 * - 자체 DOMParser 검증으로 XML이 SVG로 해석되지 않을 때
 *
 * 반환 src는 항상 `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}` 형식이다.
 * sanitize/compat 결과의 base64 여부와 무관하게 단일 형식으로 통일해 host와 decode 단계가
 * 같은 가정으로 다룰 수 있도록 한다.
 *
 * @param src 정제 대상 SVG data URL
 * @returns 정제·보정된 SVG가 담긴 data URL을 보유한 결과 객체
 * @throws image_decode_failed code의 ImagePipelineError. 형식·파싱·보정 실패 시.
 */
export function preprocessSvgSource(src: string): SvgPreprocessResult {
  const svgText = readSvgTextFromDataUrlOrFail(src);
  let sanitized: string;
  try {
    sanitized = sanitizeSvgForRendering(svgText);
  } catch {
    throw failedSvgPreprocess();
  }
  // sanitize 결과를 자체 DOMParser로 검증한다.
  // enhanceBrowserCompatibility는 환경에 따라 처리 경고를 남길 수 있어 단독 신뢰 신호로 쓰기 어렵다.
  ensureSvgParsesAsSvg(sanitized);

  let enhanced: ReturnType<typeof enhanceBrowserCompatibility>;
  try {
    enhanced = enhanceBrowserCompatibility(sanitized, {
      addNamespaces: true,
      fixDimensions: true,
      modernizeSyntax: true,
      addPreserveAspectRatio: true,
      mode: "preserve-framing",
      ensureNonZeroViewport: true,
      preferResponsive: false,
      enableLiveBBox: false,
      enableHeuristicBBox: true,
    });
  } catch {
    throw failedSvgPreprocess();
  }

  if (hasFatalCompatWarning(enhanced.report.warnings)) {
    throw failedSvgPreprocess();
  }

  // 보정 후에도 root가 <svg>인지 한 번 더 확인한다.
  // sanitize 후 빈 문자열이 되거나 root가 사라지는 비정상 입력을 같은 코드로 거른다.
  ensureSvgRoot(enhanced.enhancedSvg);

  return {
    src: `${SVG_DATA_URL_PREFIX};charset=utf-8,${encodeURIComponent(enhanced.enhancedSvg)}`,
  };
}

/**
 * compat report의 warning 중 SVG 본문이 SVG가 아니라는 신호만 fail-closed로 처리한다.
 * "DOMParser is not available"이나 "Processing error"처럼 환경/처리 한계로 발생하는 경고는
 * sanitize 결과 SVG 자체에 영향을 주지 않으므로 무시한다.
 *
 * @param warnings enhanceBrowserCompatibility report의 warning 배열
 * @returns 본문 자체를 SVG로 볼 수 없는 fatal 경고가 있으면 true
 */
function hasFatalCompatWarning(warnings: readonly string[]): boolean {
  return warnings.some((warning) =>
    FATAL_COMPAT_WARNING_PREFIXES.some((prefix) => warning.startsWith(prefix)),
  );
}

/**
 * sanitize된 SVG text가 image/svg+xml로 파싱되고 root가 <svg>인지 확인한다.
 * DOMParser가 없는 환경에서는 XML 안전성을 확인할 수 없으므로 fail-closed 한다.
 *
 * @param svgText 검증 대상 SVG 텍스트
 * @throws image_decode_failed code의 ImagePipelineError. 파싱 실패 또는 root가 svg가 아닐 때.
 */
function ensureSvgParsesAsSvg(svgText: string): void {
  ensureSvgRoot(svgText);
  if (typeof DOMParser === "undefined") {
    throw failedSvgPreprocess();
  }
  let doc: Document;
  try {
    doc = new DOMParser().parseFromString(svgText, "image/svg+xml");
  } catch {
    throw failedSvgPreprocess();
  }
  if (doc.querySelector("parsererror")) {
    throw failedSvgPreprocess();
  }
  const root = doc.documentElement;
  if (!root || root.nodeName.toLowerCase() !== "svg") {
    throw failedSvgPreprocess();
  }
}

/**
 * web-image-util의 SVG data URL decode 실패를 editor pipeline error로 맞춘다.
 * 실제 data URL 파싱과 UTF-8 검증은 라이브러리 public API가 담당한다.
 *
 * @param svgDataUrl 디코딩 대상 SVG data URL
 * @returns data URL에서 추출된 SVG 본문 텍스트
 * @throws image_decode_failed code의 ImagePipelineError. data URL 디코딩에 실패할 때.
 */
function readSvgTextFromDataUrlOrFail(svgDataUrl: string): string {
  try {
    return decodeSvgDataURL(svgDataUrl).text;
  } catch {
    throw failedSvgPreprocess();
  }
}

/**
 * SVG text 안에 첫 element가 <svg>인지 가벼운 텍스트 검사로 확인한다.
 * 본격적인 XML 검증은 enhanceBrowserCompatibility 내부 DOMParser가 담당하고,
 * 여기서는 명백히 SVG가 아닌 입력을 빠르게 거르는 데만 사용한다.
 *
 * @param svgText 검사 대상 SVG 텍스트
 * @throws image_decode_failed code의 ImagePipelineError. 본문이 비었거나 첫 element가 svg가 아닐 때.
 */
function ensureSvgRoot(svgText: string): void {
  const trimmed = svgText.trim();
  if (trimmed.length === 0) {
    throw failedSvgPreprocess();
  }
  // XML prolog와 주석을 건너뛴 뒤 처음 만나는 element 이름을 확인한다.
  const firstTagMatch = trimmed.match(/<([!?]?[A-Za-z][^\s/>]*)/);
  if (!firstTagMatch) {
    throw failedSvgPreprocess();
  }
  const head = trimmed.slice(0, 4096).toLowerCase();
  if (!/<svg(?:[\s/>])/.test(head)) {
    throw failedSvgPreprocess();
  }
}

/**
 * SVG preprocess 실패 시 던질 단일 pipeline error를 만든다.
 * 호출 지점이 여러 개라도 동일한 코드/메시지를 유지한다.
 *
 * @returns image_decode_failed code의 ImagePipelineError 인스턴스
 */
function failedSvgPreprocess() {
  return createImagePipelineError(
    "image_decode_failed",
    SVG_PREPARE_FAILED_MESSAGE,
  );
}
