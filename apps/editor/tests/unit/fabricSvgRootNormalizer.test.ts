/**
 * SVG root 정규화 helper가 원본 SVG layout 규칙을 displayed pixel 좌표계로
 * 옮기는지 검증한다.
 */

import { describe, expect, it } from "vitest";
import { serializeSvgRootAsInner } from "../../src/fabric/fabricSvgRootNormalizer";

/**
 * 테스트용 SVG 문자열을 DOMParser로 파싱해 root SVG 노드를 만든다.
 */
function parseSvgRoot(source: string): SVGSVGElement {
  const document = new DOMParser().parseFromString(source, "image/svg+xml");
  const root = document.documentElement;
  if (!root || root.nodeName.toLowerCase() !== "svg") {
    throw new Error("SVG root 노드 없음");
  }
  return root as unknown as SVGSVGElement;
}

describe("serializeSvgRootAsInner", () => {
  it("root 표현 속성은 보존하고 layout 속성은 displayed pixel 좌표계로 교체한다", () => {
    const root = parseSvgRoot(
      '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="80" viewBox="0 0 240 160" preserveAspectRatio="xMidYMid meet" color="#ef4444" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" style="opacity:0.8"><path d="M0 0 L240 160"/></svg>',
    );

    const svg = serializeSvgRootAsInner(root, { width: 120, height: 80 });

    expect(svg).not.toContain('preserveAspectRatio="xMidYMid meet"');
    expect(svg).toContain('color="#ef4444"');
    expect(svg).toContain('fill="none"');
    expect(svg).toContain('stroke="currentColor"');
    expect(svg).toContain('stroke-width="2"');
    expect(svg).toContain('stroke-linecap="round"');
    expect(svg).toContain('style="opacity:0.8"');
    expect(svg).toContain('width="120"');
    expect(svg).toContain('height="80"');
    expect(svg).toContain('viewBox="0 0 120 80"');
    expect(svg).toContain(
      'data-crop-normalized-root="true" transform="translate(0 0) scale(0.5 0.5) translate(0 0)"',
    );
  });

  it("preserveAspectRatio meet 여백을 displayed pixel 좌표계 정규화에 반영한다", () => {
    const root = parseSvgRoot(
      '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="80" viewBox="0 0 240 80" preserveAspectRatio="xMidYMid meet"><rect width="240" height="80"/></svg>',
    );

    const svg = serializeSvgRootAsInner(root, { width: 120, height: 80 });

    expect(svg).not.toContain("preserveAspectRatio");
    expect(svg).toContain('viewBox="0 0 120 80"');
    expect(svg).toContain(
      'data-crop-normalized-root="true" transform="translate(0 20) scale(0.5 0.5) translate(0 0)"',
    );
  });

  it("preserveAspectRatio none은 비율을 맞추지 않고 축별로 정규화한다", () => {
    const root = parseSvgRoot(
      '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="80" viewBox="0 0 240 80" preserveAspectRatio="none"><rect width="240" height="80"/></svg>',
    );

    const svg = serializeSvgRootAsInner(root, { width: 120, height: 80 });

    expect(svg).not.toContain("preserveAspectRatio");
    expect(svg).toContain(
      'data-crop-normalized-root="true" transform="scale(0.5 1) translate(0 0)"',
    );
  });

  it("viewBox 없는 root의 소수 px width와 height는 축별 scale 기준으로 정규화한다", () => {
    const root = parseSvgRoot(
      '<svg xmlns="http://www.w3.org/2000/svg" width="12.5px" height="25.5px"><rect width="12.5" height="25.5"/></svg>',
    );

    const svg = serializeSvgRootAsInner(root, { width: 25, height: 25.5 });

    expect(svg).toContain('width="25"');
    expect(svg).toContain('height="25.5"');
    expect(svg).toContain('viewBox="0 0 25 25.5"');
    expect(svg).toContain(
      'data-crop-normalized-root="true" transform="scale(2 1) translate(0 0)"',
    );
  });
});
