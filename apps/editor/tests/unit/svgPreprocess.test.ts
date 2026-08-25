/*
 * SVG preprocess wrapper의 sanitize/compatibility 정책과 실패 매핑을 검증한다.
 *
 * 핵심 계약:
 * - 안전한 SVG data URL은 정제/보정된 SVG data URL로 그대로 통과한다.
 * - script, on* event handler, foreignObject, 외부 href/src는 sanitize에서 제거된다.
 * - 내부 fragment href는 보존되고, 누락된 namespace, viewBox, 그리고 xlink:href는 보정된다.
 * - SVG가 아니거나 broken XML 입력은 image_decode_failed로 reject된다.
 *
 * @cp949/web-image-util은 실제 동작 그대로 사용한다. 외부 의존을 mock하면
 * sanitize 정책이 변할 때 wrapper의 보호막이 무너져도 테스트가 검출하지 못하기 때문이다.
 *
 * 이 파일만 jsdom 환경에서 돌린다. enhanceBrowserCompatibility는 namespace 기반 CSS selector와
 * DOMParser parsererror element 표현에 의존하는데, 기본 happy-dom 환경은 이를 일부 지원하지 않아
 * compat 보정 단계가 실제 브라우저처럼 동작하지 않는다.
 */
// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";
import {
  type ImagePipelineError,
  isImagePipelineError,
} from "../../src/image/imagePipelineError";
import { preprocessSvgSource } from "../../src/image/svgPreprocess";

afterEach(() => {
  vi.unstubAllGlobals();
});

/**
 * percent-encoded SVG data URL을 만든다.
 * 테스트 입력으로 자주 쓰는 형태이므로 helper로 묶는다.
 */
function svgDataUrl(svg: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

/**
 * base64 본문 SVG data URL을 만든다.
 * UTF-8 byte로 변환한 뒤 btoa로 인코딩해 ASCII 외 문자도 안전하게 표현한다.
 */
function svgBase64DataUrl(svg: string): string {
  const bytes = new TextEncoder().encode(svg);
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return `data:image/svg+xml;base64,${btoa(binary)}`;
}

/**
 * SVG 안의 image href에 넣을 중첩 SVG data URL을 만든다.
 * 실제 host 입력처럼 outer SVG가 inner SVG를 data URL image로 감싸는 fixture에 사용한다.
 */
function nestedSvgImageDataUrl(svg: string): string {
  return svgBase64DataUrl(svg);
}

/**
 * preprocess 결과 src를 SVG text로 복원한다.
 * wrapper가 항상 percent-encoded utf-8 data URL을 돌려준다는 가정을 활용한다.
 */
function decodeResultSvg(dataUrl: string): string {
  const commaIndex = dataUrl.indexOf(",");
  if (commaIndex < 0) throw new Error("data URL 본문이 없습니다.");
  const header = dataUrl.slice(0, commaIndex).toLowerCase();
  const body = dataUrl.slice(commaIndex + 1);
  if (header.includes(";base64")) {
    return atob(body);
  }
  return decodeURIComponent(body);
}

/**
 * preprocessSvgSource가 image_decode_failed pipeline error를 던지는지 단언한다.
 * vitest 기본 toThrow 매처가 plain object의 code 필드를 깊게 비교하지 못하므로,
 * 실제 throw된 값을 잡아 ImagePipelineError shape으로 다시 검증한다.
 */
function expectImageDecodeFailed(fn: () => unknown): ImagePipelineError {
  let caught: unknown;
  let didThrow = false;
  try {
    fn();
  } catch (error) {
    caught = error;
    didThrow = true;
  }
  if (!didThrow) {
    throw new Error("preprocessSvgSource가 throw할 것을 기대했지만 통과했다.");
  }
  if (!isImagePipelineError(caught)) {
    throw new Error(
      `ImagePipelineError를 기대했지만 다른 형태가 throw되었다: ${JSON.stringify(caught)}`,
    );
  }
  expect(caught.code).toBe("image_decode_failed");
  return caught;
}

describe("preprocessSvgSource", () => {
  describe("입력 형식과 통과 동작", () => {
    it("percent-encoded SVG data URL은 다시 SVG data URL로 반환한다", () => {
      const result = preprocessSvgSource(
        svgDataUrl(
          `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32"><rect width="32" height="32" fill="#0f766e"/></svg>`,
        ),
      );

      expect(result.src.startsWith("data:image/svg+xml;charset=utf-8,")).toBe(
        true,
      );
      expect(decodeResultSvg(result.src)).toContain("<svg");
    });

    it("base64 인코딩된 SVG data URL도 정제된 SVG data URL로 반환한다", () => {
      const result = preprocessSvgSource(
        svgBase64DataUrl(
          `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 16 16"><circle cx="8" cy="8" r="4"/></svg>`,
        ),
      );

      // 입력이 base64라도 출력은 단일 percent-encoded utf-8 형식으로 통일한다.
      expect(result.src.startsWith("data:image/svg+xml;charset=utf-8,")).toBe(
        true,
      );
      const decoded = decodeResultSvg(result.src);
      expect(decoded).toContain("<svg");
      expect(decoded).toContain("circle");
    });

    it("UTF-8로 해석할 수 없는 SVG data URL은 image_decode_failed로 reject한다", () => {
      const invalidUtf8SvgDataUrl =
        "data:image/svg+xml;base64,PHN2Zz48ZGVzYz7//jwvZGVzYz48L3N2Zz4=";

      expectImageDecodeFailed(() => preprocessSvgSource(invalidUtf8SvgDataUrl));
    });
  });

  describe("위험 요소 제거", () => {
    it("<script> 요소를 제거한다", () => {
      const result = preprocessSvgSource(
        svgDataUrl(
          `<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10" viewBox="0 0 10 10"><script>alert(1)</script><rect width="10" height="10"/></svg>`,
        ),
      );

      const decoded = decodeResultSvg(result.src);
      expect(decoded.toLowerCase()).not.toContain("<script");
      expect(decoded.toLowerCase()).not.toContain("alert");
    });

    it("on* event handler 속성을 제거한다", () => {
      const result = preprocessSvgSource(
        svgDataUrl(
          `<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10" viewBox="0 0 10 10" onload="alert(1)"><rect width="10" height="10" onclick="boom()"/></svg>`,
        ),
      );

      const decoded = decodeResultSvg(result.src);
      expect(decoded.toLowerCase()).not.toContain("onload=");
      expect(decoded.toLowerCase()).not.toContain("onclick=");
      expect(decoded.toLowerCase()).not.toContain("alert");
      expect(decoded.toLowerCase()).not.toContain("boom");
    });

    it("<foreignObject>를 제거한다", () => {
      const result = preprocessSvgSource(
        svgDataUrl(
          `<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 20 20"><foreignObject width="20" height="20"><div xmlns="http://www.w3.org/1999/xhtml">html</div></foreignObject><rect width="20" height="20"/></svg>`,
        ),
      );

      const decoded = decodeResultSvg(result.src);
      expect(decoded.toLowerCase()).not.toContain("<foreignobject");
      expect(decoded).not.toContain("<div");
    });

    it("외부 href는 제거하고 data image 참조는 보존한다", () => {
      const result = preprocessSvgSource(
        svgDataUrl(
          `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="20" height="20" viewBox="0 0 20 20">` +
            `<image href="https://evil.example/x.png" width="20" height="20"/>` +
            `<image src="data:image/png;base64,AAA" width="20" height="20"/>` +
            `<use xlink:href="http://evil.example/icon.svg#x"/>` +
            `</svg>`,
        ),
      );

      const decoded = decodeResultSvg(result.src);
      expect(decoded).not.toContain("evil.example");
      expect(decoded).toContain("data:image/png");
    });

    it("내부 fragment href는 보존한다", () => {
      const result = preprocessSvgSource(
        svgDataUrl(
          `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="20" height="20" viewBox="0 0 20 20">` +
            `<defs><symbol id="icon"><rect width="10" height="10"/></symbol></defs>` +
            `<use href="#icon"/>` +
            `</svg>`,
        ),
      );

      const decoded = decodeResultSvg(result.src);
      expect(decoded).toContain('href="#icon"');
    });

    it("중첩 SVG data image는 표시용 href를 보존한다", () => {
      const nestedImageSrc = nestedSvgImageDataUrl(
        `<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10" viewBox="0 0 10 10"><rect width="10" height="10" fill="#0f766e"/></svg>`,
      );

      const result = preprocessSvgSource(
        svgDataUrl(
          `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="81px" height="114px" viewBox="0 0 81 114">` +
            `<g transform="matrix(-1 0 0 1 40.5 57)">` +
            `<image xlink:href="${nestedImageSrc}" x="-40.5" y="-57" width="81" height="114"></image>` +
            `</g>` +
            `</svg>`,
        ),
      );

      const decoded = decodeResultSvg(result.src);
      expect(decoded).toContain("<image");
      expect(decoded).toContain("data:image/svg+xml");
      expect(decoded).toMatch(/\s(?:href|xlink:href)="data:image\/svg\+xml/);
    });
  });

  describe("호환성 보정", () => {
    it("xmlns가 없는 SVG에 namespace를 보정한다", () => {
      const result = preprocessSvgSource(
        svgDataUrl(
          `<svg width="10" height="10" viewBox="0 0 10 10"><rect width="10" height="10"/></svg>`,
        ),
      );

      const decoded = decodeResultSvg(result.src);
      expect(decoded).toContain("http://www.w3.org/2000/svg");
    });

    it("viewBox가 없는 SVG에 viewBox를 보정한다", () => {
      const result = preprocessSvgSource(
        svgDataUrl(
          `<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20"><rect width="40" height="20"/></svg>`,
        ),
      );

      const decoded = decodeResultSvg(result.src);
      expect(decoded.toLowerCase()).toContain("viewbox=");
    });

    it("xlink:href를 modern href로 보정한다", () => {
      const result = preprocessSvgSource(
        svgDataUrl(
          `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="20" height="20" viewBox="0 0 20 20">` +
            `<defs><symbol id="icon"><rect width="10" height="10"/></symbol></defs>` +
            `<use xlink:href="#icon"/>` +
            `</svg>`,
        ),
      );

      const decoded = decodeResultSvg(result.src);
      // modernizeSyntax가 적용되면 xlink:href 표현이 사라지고 href만 남아야 한다.
      expect(decoded).toContain('href="#icon"');
      expect(decoded).not.toContain("xlink:href=");
    });
  });

  describe("실패 매핑", () => {
    it("SVG가 아닌 data URL은 image_decode_failed로 reject한다", () => {
      expectImageDecodeFailed(() =>
        preprocessSvgSource("data:image/png;base64,AAAA"),
      );
    });

    it("data URL 형식이 아닌 입력도 image_decode_failed로 reject한다", () => {
      expectImageDecodeFailed(() => preprocessSvgSource("not-a-data-url"));
    });

    it("data URL comma가 없는 입력도 image_decode_failed로 reject한다", () => {
      expectImageDecodeFailed(() =>
        preprocessSvgSource("data:image/svg+xml;charset=utf-8"),
      );
    });

    it("SVG root가 아닌 본문은 image_decode_failed로 reject한다", () => {
      expectImageDecodeFailed(() =>
        preprocessSvgSource(svgDataUrl("<html><body>nope</body></html>")),
      );
    });

    it("malformed SVG는 image_decode_failed로 reject한다", () => {
      // <svg> open 태그만 있고 닫힘이 없는 broken XML.
      expectImageDecodeFailed(() =>
        preprocessSvgSource(svgDataUrl("<svg><rect>")),
      );
    });

    it("DOMParser가 없으면 XML 안전성을 확인할 수 없어 image_decode_failed로 reject한다", () => {
      vi.stubGlobal("DOMParser", undefined);

      expectImageDecodeFailed(() =>
        preprocessSvgSource(
          svgDataUrl(
            `<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10" viewBox="0 0 10 10"><rect width="10" height="10"/></svg>`,
          ),
        ),
      );
    });
  });
});
