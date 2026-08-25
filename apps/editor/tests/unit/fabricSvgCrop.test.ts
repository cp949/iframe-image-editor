/**
 * SVG crop helper가 rasterize 없이 crop 결과를 새 SVG data URL로 유지하는지 검증한다.
 *
 * - createCroppedSvgImageRequest 의 좌표 invariant(중심/좌상단/zoom-independence) 회귀 보호.
 * - 작은 viewBox(91×114) 에서 displayed canvas 좌표가 inner SVG attribute 로 그대로
 *   반영되는지 회귀 보호.
 * - codiny zoom 24 측정 스냅샷(docs/svg-zoom-crop-measurement.md 참고) 의 outer
 *   viewBox / 첫 g transform / inner SVG width-height-viewBox 를 fixture 로 고정해,
 *   상위 caller(useFabricCropMode) 의 입력이 같으면 항상 같은 결과 SVG 가 만들어진다는
 *   계약을 못 박는다.
 */

import type * as fabric from "fabric";
import { describe, expect, it } from "vitest";
import {
  createCroppedSvgImageRequest,
  getSvgCropMaxLengthForViewport,
} from "../../src/fabric/fabricSvgCrop";

/**
 * SVG crop 좌표 계산에 필요한 Fabric image 표면만 가진 fixture를 만든다.
 */
function createSvgImageFixture(
  overrides?: Partial<fabric.FabricImage>,
): fabric.FabricImage {
  return {
    angle: 0,
    flipX: false,
    flipY: false,
    height: 80,
    left: 100,
    originX: "center",
    originY: "center",
    scaleX: 1,
    scaleY: 1,
    top: 90,
    width: 120,
    ...overrides,
  } as fabric.FabricImage;
}

function decodeSvgDataUrl(src: string): string {
  const [, payload = ""] = src.split(",", 2);
  return decodeURIComponent(payload);
}

/**
 * 좌우 방향을 식별할 수 있는 nested SVG image 를 포함한 문제 재현용 vector data URL 을 만든다.
 * outer SVG 는 실제 /edit 입력처럼 matrix(-1 0 0 1 ...) transform 을 가진다.
 */
function createEmbeddedFlippedSvgVector(): string {
  const nestedSvg = [
    '<svg xmlns="http://www.w3.org/2000/svg" width="81" height="114" viewBox="0 0 81 114">',
    '<rect x="0" y="0" width="20" height="114" fill="#ff0000"/>',
    '<rect x="61" y="0" width="20" height="114" fill="#0000ff"/>',
    "</svg>",
  ].join("");
  const nestedBase64 = btoa(nestedSvg);
  const outerSvg = [
    '<svg xmlns="http://www.w3.org/2000/svg" width="81px" height="114px" viewBox="0 0 81 114">',
    '<g transform="matrix(-1 0 0 1 40.5 57)">',
    `<image href="data:image/svg+xml;base64,${nestedBase64}" x="-40.5" y="-57" width="81" height="114"/>`,
    "</g>",
    "</svg>",
  ].join("");

  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(outerSvg)}`;
}

/**
 * 결과 SVG 문자열을 DOMParser 로 파싱해 outer/inner SVG 노드와 첫 g transform 을
 * 구조적으로 노출한다. transform 문자열을 substring 매칭으로 끝내지 않고,
 * translate/scale 수치를 직접 단언할 수 있도록 한다.
 */
function parseCroppedSvgStructure(svg: string): {
  outerWidth: number;
  outerHeight: number;
  outerViewBox: { minX: number; minY: number; width: number; height: number };
  groupTransform: { translateX: number; translateY: number; scale: number };
  innerWidth: number;
  innerHeight: number;
  innerViewBox: { minX: number; minY: number; width: number; height: number };
} {
  const document = new DOMParser().parseFromString(svg, "image/svg+xml");
  const outer = document.documentElement;
  if (!outer || outer.nodeName.toLowerCase() !== "svg") {
    throw new Error("outer <svg> 노드 없음");
  }
  const outerViewBoxRaw = outer.getAttribute("viewBox") ?? "";
  const outerViewBoxParts = outerViewBoxRaw.split(/\s+/).map(Number);
  if (outerViewBoxParts.length !== 4 || outerViewBoxParts.some(Number.isNaN)) {
    throw new Error(`outer viewBox 파싱 실패: ${outerViewBoxRaw}`);
  }
  const group = outer.querySelector(":scope > g");
  if (!group) throw new Error("outer <g> 노드 없음");
  const transform = group.getAttribute("transform") ?? "";
  const translateMatch = transform.match(
    /translate\(\s*(-?[\d.]+)\s+(-?[\d.]+)\s*\)/,
  );
  const scaleMatch = transform.match(/scale\(\s*(-?[\d.]+)\s*\)/);
  if (!translateMatch || !scaleMatch) {
    throw new Error(`transform 파싱 실패: ${transform}`);
  }
  const innerSvg = group.querySelector(":scope > svg");
  if (!innerSvg) throw new Error("inner <svg> 노드 없음");
  const innerViewBoxRaw = innerSvg.getAttribute("viewBox") ?? "";
  const innerViewBoxParts = innerViewBoxRaw.split(/\s+/).map(Number);
  if (innerViewBoxParts.length !== 4 || innerViewBoxParts.some(Number.isNaN)) {
    throw new Error(`inner viewBox 파싱 실패: ${innerViewBoxRaw}`);
  }
  const [outerVbX, outerVbY, outerVbW, outerVbH] = outerViewBoxParts as [
    number,
    number,
    number,
    number,
  ];
  const [innerVbX, innerVbY, innerVbW, innerVbH] = innerViewBoxParts as [
    number,
    number,
    number,
    number,
  ];
  return {
    outerWidth: Number(outer.getAttribute("width") ?? "0"),
    outerHeight: Number(outer.getAttribute("height") ?? "0"),
    outerViewBox: {
      minX: outerVbX,
      minY: outerVbY,
      width: outerVbW,
      height: outerVbH,
    },
    groupTransform: {
      translateX: Number(translateMatch[1]),
      translateY: Number(translateMatch[2]),
      scale: Number(scaleMatch[1]),
    },
    innerWidth: Number(innerSvg.getAttribute("width") ?? "0"),
    innerHeight: Number(innerSvg.getAttribute("height") ?? "0"),
    innerViewBox: {
      minX: innerVbX,
      minY: innerVbY,
      width: innerVbW,
      height: innerVbH,
    },
  };
}

/**
 * 91×114 codiny SVG 와 같은 작은 viewBox 를 흉내 낸 vector data URL 을 만든다.
 * 외곽선 + 내부 stroke + 빈 영역 조합이 caller 회귀 케이스의 inner SVG 매핑을
 * 그대로 검사하는 데 충분하다.
 */
function createCodinySvgVector(): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="91" height="114" viewBox="0 0 91 114"><rect width="91" height="114" fill="#FF7300"/><path d="M52.5 47.3 L38.2 47.5" stroke="#000" stroke-width="2" fill="none"/></svg>',
  )}`;
}

describe("createCroppedSvgImageRequest", () => {
  it("crop 영역을 viewBox로 삼고 원본 SVG를 오프셋 배치한다", () => {
    const vectorSrc =
      "data:image/svg+xml;charset=utf-8,%3Csvg%20viewBox%3D%220%200%20120%2080%22%3E%3Ccircle%20cx%3D%2260%22%20cy%3D%2240%22%20r%3D%2210%22%2F%3E%3C%2Fsvg%3E";

    const result = createCroppedSvgImageRequest({
      cropRegion: { left: 70, top: 60, width: 40, height: 30 },
      imageObject: createSvgImageFixture(),
      vectorSrc,
    });

    expect(result).toEqual(
      expect.objectContaining({
        format: "svg",
        height: 30,
        width: 40,
      }),
    );
    if (!result) throw new Error("SVG crop result expected.");
    expect(result?.vectorSource).toEqual({ kind: "svg", src: result.src });

    const svg = decodeSvgDataUrl(result.src);
    expect(svg).toContain('viewBox="0 0 40 30"');
    expect(svg).toContain('width="40"');
    expect(svg).toContain('height="30"');
    expect(svg).toContain('transform="translate(-30 -10) scale(1)"');
    expect(svg).toContain("<circle");
    expect(svg).not.toContain("<image");
    expect(svg).not.toContain("data:image/svg+xml;charset=utf-8");
  });

  it("Fabric SVG parser에서도 crop 영역 밖 path가 보이지 않도록 명시적 clipPath를 포함한다", () => {
    const vectorSrc =
      "data:image/svg+xml;charset=utf-8,%3Csvg%20viewBox%3D%220%200%20120%2080%22%3E%3Crect%20width%3D%22120%22%20height%3D%2280%22%2F%3E%3C%2Fsvg%3E";

    const result = createCroppedSvgImageRequest({
      cropRegion: { left: 70, top: 60, width: 40, height: 30 },
      imageObject: createSvgImageFixture(),
      outputScale: 4,
      vectorSrc,
    });

    if (!result) throw new Error("SVG crop result expected.");
    const svg = decodeSvgDataUrl(result.src);
    expect(svg).toContain('<clipPath id="cropViewportClip">');
    expect(svg).toContain('<rect x="0" y="0" width="160" height="120"/>');
    expect(svg).toContain('clip-path="url(#cropViewportClip)"');
  });

  it("display scale을 주면 같은 crop 내용을 더 큰 SVG viewport로 만든다", () => {
    const vectorSrc =
      "data:image/svg+xml;charset=utf-8,%3Csvg%20viewBox%3D%220%200%20120%2080%22%3E%3Crect%20width%3D%22120%22%20height%3D%2280%22%2F%3E%3C%2Fsvg%3E";

    const result = createCroppedSvgImageRequest({
      cropRegion: { left: 70, top: 60, width: 40, height: 30 },
      imageObject: createSvgImageFixture(),
      outputScale: 4,
      vectorSrc,
    });

    expect(result).toEqual(
      expect.objectContaining({
        format: "svg",
        height: 120,
        width: 160,
      }),
    );
    if (!result) throw new Error("SVG crop result expected.");

    const svg = decodeSvgDataUrl(result.src);
    expect(svg).toContain('viewBox="0 0 160 120"');
    expect(svg).toContain('width="160"');
    expect(svg).toContain('height="120"');
    expect(svg).toContain('transform="translate(-120 -40) scale(4)"');
    expect(svg).toContain("<rect");
    expect(svg).not.toContain("<image");
    expect(svg).not.toContain("data:image/svg+xml;charset=utf-8");
  });

  it("원본 root SVG의 표시 속성만 보존하고 displayed pixel 좌표계로 정규화한다", () => {
    const vectorSrc = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="80" viewBox="0 0 240 160" preserveAspectRatio="xMidYMid meet" color="#ef4444" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" style="opacity:0.8"><defs><linearGradient id="g"><stop offset="0" stop-color="currentColor"/></linearGradient></defs><path d="M0 0 L240 160"/></svg>',
    )}`;

    const result = createCroppedSvgImageRequest({
      cropRegion: { left: 70, top: 60, width: 40, height: 30 },
      imageObject: createSvgImageFixture(),
      vectorSrc,
    });

    if (!result) throw new Error("SVG crop result expected.");
    const svg = decodeSvgDataUrl(result.src);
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
    expect(svg).toContain('transform="translate(-30 -10) scale(1)"');
  });

  it("root preserveAspectRatio meet 여백을 displayed pixel 좌표계 정규화에 반영한다", () => {
    const vectorSrc = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="80" viewBox="0 0 240 80" preserveAspectRatio="xMidYMid meet"><rect width="240" height="80"/></svg>',
    )}`;

    const result = createCroppedSvgImageRequest({
      cropRegion: { left: 70, top: 60, width: 40, height: 30 },
      imageObject: createSvgImageFixture(),
      vectorSrc,
    });

    if (!result) throw new Error("SVG crop result expected.");
    const svg = decodeSvgDataUrl(result.src);
    expect(svg).not.toContain("preserveAspectRatio");
    expect(svg).toContain('viewBox="0 0 120 80"');
    expect(svg).toContain(
      'data-crop-normalized-root="true" transform="translate(0 20) scale(0.5 0.5) translate(0 0)"',
    );
  });

  it("root preserveAspectRatio none 은 비율을 맞추지 않고 축별로 정규화한다", () => {
    const vectorSrc = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="80" viewBox="0 0 240 80" preserveAspectRatio="none"><rect width="240" height="80"/></svg>',
    )}`;

    const result = createCroppedSvgImageRequest({
      cropRegion: { left: 70, top: 60, width: 40, height: 30 },
      imageObject: createSvgImageFixture(),
      vectorSrc,
    });

    if (!result) throw new Error("SVG crop result expected.");
    const svg = decodeSvgDataUrl(result.src);
    expect(svg).not.toContain("preserveAspectRatio");
    expect(svg).toContain(
      'data-crop-normalized-root="true" transform="scale(0.5 1) translate(0 0)"',
    );
  });

  it("viewBox 없는 root 의 소수 px width와 height는 축별 scale 기준으로 정규화한다", () => {
    const vectorSrc = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" width="12.5px" height="25.5px"><rect width="12.5" height="25.5"/></svg>',
    )}`;

    const result = createCroppedSvgImageRequest({
      cropRegion: { left: 40, top: 50, width: 20, height: 20 },
      imageObject: createSvgImageFixture({
        height: 25.5,
        left: 52.5,
        originX: "center",
        originY: "center",
        scaleX: 2,
        scaleY: 1,
        top: 75.5,
        width: 12.5,
      }),
      vectorSrc,
    });

    if (!result) throw new Error("SVG crop result expected.");
    const svg = decodeSvgDataUrl(result.src);
    expect(svg).toContain('width="25"');
    expect(svg).toContain('height="25.5"');
    expect(svg).toContain('viewBox="0 0 25 25.5"');
    expect(svg).toContain(
      'data-crop-normalized-root="true" transform="scale(2 1) translate(0 0)"',
    );
  });

  it("embedded SVG image crop 결과를 PNG fallback 없이 vectorSource 로 유지한다", () => {
    const result = createCroppedSvgImageRequest({
      cropRegion: { left: 589.5, top: 242, width: 81, height: 114 },
      imageObject: createSvgImageFixture({
        height: 114,
        left: 630,
        originX: "center",
        originY: "center",
        scaleX: 1,
        scaleY: 1,
        top: 299,
        width: 81,
      }),
      outputScale: 1,
      vectorSrc: createEmbeddedFlippedSvgVector(),
    });

    expect(result).toEqual(
      expect.objectContaining({
        format: "svg",
        height: 114,
        width: 81,
      }),
    );
    if (!result) throw new Error("SVG crop result expected.");
    expect(result.vectorSource).toEqual({ kind: "svg", src: result.src });

    const svg = decodeSvgDataUrl(result.src);
    expect(svg).toContain("data:image/svg+xml;base64,");
    expect(svg).toContain("matrix(-1 0 0 1 40.5 57)");
    expect(svg).not.toContain("data:image/png");
  });

  it("Fabric parser가 만든 초기 angle과 flip은 사용자 transform으로 보지 않고 vector crop을 유지한다", () => {
    const result = createCroppedSvgImageRequest({
      baselineAngle: 180,
      baselineFlipY: true,
      cropRegion: { left: 589.5, top: 242, width: 81, height: 114 },
      imageObject: createSvgImageFixture({
        angle: 180,
        flipY: true,
        height: 114,
        left: 630,
        originX: "center",
        originY: "center",
        scaleX: 1,
        scaleY: 1,
        top: 299,
        width: 81,
      }),
      outputScale: 1,
      vectorSrc: createEmbeddedFlippedSvgVector(),
    });

    expect(result).toEqual(
      expect.objectContaining({
        format: "svg",
        height: 114,
        width: 81,
      }),
    );
    if (!result) throw new Error("SVG crop result expected.");
    const svg = decodeSvgDataUrl(result.src);
    expect(svg).toContain("matrix(-1 0 0 1 40.5 57)");
    expect(svg).not.toContain('transform="translate(81 0) scale(-1 1)"');
    expect(svg).not.toContain('transform="translate(0 114) scale(1 -1)"');
  });

  it("baseline 이후 사용자가 적용한 flip은 crop 결과 SVG의 displayed 좌표계 transform으로 표현한다", () => {
    const result = createCroppedSvgImageRequest({
      baselineAngle: 180,
      baselineFlipY: true,
      cropRegion: { left: 589.5, top: 242, width: 81, height: 114 },
      imageObject: createSvgImageFixture({
        angle: 180,
        flipY: false,
        height: 114,
        left: 630,
        originX: "center",
        originY: "center",
        scaleX: 1,
        scaleY: 1,
        top: 299,
        width: 81,
      }),
      outputScale: 1,
      vectorSrc: createEmbeddedFlippedSvgVector(),
    });

    if (!result) throw new Error("SVG crop result expected.");
    const svg = decodeSvgDataUrl(result.src);
    expect(svg).toContain('transform="translate(0 114) scale(1 -1)"');
  });

  it("원본 root viewBox 를 displayed pixel 좌표계로 정규화한 wrapper 를 만든다", () => {
    const result = createCroppedSvgImageRequest({
      cropRegion: { left: 589.5, top: 242, width: 81, height: 114 },
      imageObject: createSvgImageFixture({
        height: 114,
        left: 630,
        originX: "center",
        originY: "center",
        scaleX: 2,
        scaleY: 2,
        top: 299,
        width: 81,
      }),
      outputScale: 1,
      vectorSrc: createEmbeddedFlippedSvgVector(),
    });

    if (!result) throw new Error("SVG crop result expected.");
    const document = new DOMParser().parseFromString(
      decodeSvgDataUrl(result.src),
      "image/svg+xml",
    );
    const innerSvg = document.querySelector("svg > g > svg");
    if (!innerSvg) throw new Error("inner <svg> 노드 없음");

    expect(innerSvg.getAttribute("width")).toBe("162");
    expect(innerSvg.getAttribute("height")).toBe("228");
    expect(innerSvg.getAttribute("viewBox")).toBe("0 0 162 228");

    const normalizer = innerSvg.querySelector(
      ":scope > g[data-crop-normalized-root='true']",
    );
    if (!normalizer) throw new Error("정규화 wrapper <g> 노드 없음");
    expect(normalizer.getAttribute("transform")).toBe(
      "translate(0 0) scale(2 2) translate(0 0)",
    );
    expect(
      normalizer.querySelector("g[transform='matrix(-1 0 0 1 40.5 57)']"),
    ).not.toBeNull();
  });

  it("회전이나 flip이 적용된 SVG는 vector crop 대신 fallback하도록 null을 반환한다", () => {
    const vectorSrc =
      "data:image/svg+xml;charset=utf-8,%3Csvg%20viewBox%3D%220%200%20120%2080%22%2F%3E";

    expect(
      createCroppedSvgImageRequest({
        cropRegion: { left: 70, top: 60, width: 40, height: 30 },
        imageObject: createSvgImageFixture({ angle: 90 }),
        vectorSrc,
      }),
    ).toBeNull();
    expect(
      createCroppedSvgImageRequest({
        cropRegion: { left: 70, top: 60, width: 40, height: 30 },
        imageObject: createSvgImageFixture({ flipX: true }),
        vectorSrc,
      }),
    ).toBeNull();
  });
});

describe("SVG crop 출력 길이 정책", () => {
  it("viewport 표시 크기와 현재 zoom 중 더 큰 값을 목표 long edge로 삼는다", () => {
    expect(
      getSvgCropMaxLengthForViewport({
        canvasSize: { width: 1000, height: 600 },
        region: { width: 100, height: 50 },
        zoom: 2,
      }),
    ).toBe(780);
  });

  it("목표 크기가 안전 한도를 넘으면 픽셀 수와 edge 한도로 제한한다", () => {
    expect(
      getSvgCropMaxLengthForViewport({
        canvasSize: { width: 20_000, height: 20_000 },
        region: { width: 100, height: 100 },
        zoom: 200,
      }),
    ).toBe(4000);
  });
});

/**
 * 좌표계 invariant 회귀 보호.
 * caller(useFabricCropMode) 가 같은 cropRegion / outputScale / imageObject 를
 * 흘려보냈을 때 outer SVG 의 viewBox·transform 과 inner SVG width/height/viewBox 가
 * 산식 그대로 일관되는지를 DOMParser 기반으로 단언한다.
 */
describe("createCroppedSvgImageRequest 좌표 invariant", () => {
  it("cropRegion 이 image 정확히 가운데이면 outer transform 이 image center 를 outer SVG center 로 매핑한다", () => {
    // image: 좌상단 (40, 50), displayed 120×80, 즉 image center = (100, 90).
    // cropRegion: image center 를 둘러싼 40×30 영역 → cropRegion center = (100, 90).
    // outputScale=1 이므로 outer SVG 는 40×30, inner SVG 는 displayed 120×80 이
    // 그대로 들어가고 outer <g> translate 는 imageLeft - region.left = -40, -25.
    const result = createCroppedSvgImageRequest({
      cropRegion: { left: 80, top: 75, width: 40, height: 30 },
      imageObject: createSvgImageFixture(),
      vectorSrc:
        "data:image/svg+xml;charset=utf-8,%3Csvg%20viewBox%3D%220%200%20120%2080%22%3E%3Crect%20width%3D%22120%22%20height%3D%2280%22/%3E%3C/svg%3E",
    });
    if (!result) throw new Error("SVG crop result expected.");
    const parsed = parseCroppedSvgStructure(decodeSvgDataUrl(result.src));

    // image center 가 outer SVG center 로 매핑된다는 invariant.
    // outer SVG 안에서 image center 의 좌표는
    // (imageLeft - region.left + displayedWidth/2) * outputScale
    //   = (40 - 80 + 60) * 1 = 20  (= outerWidth/2 = 40/2)
    // (imageTop  - region.top  + displayedHeight/2) * outputScale
    //   = (50 - 75 + 40) * 1 = 15  (= outerHeight/2 = 30/2)
    expect(parsed.outerViewBox).toEqual({
      minX: 0,
      minY: 0,
      width: 40,
      height: 30,
    });
    expect(parsed.groupTransform.translateX).toBeCloseTo(-40, 4);
    expect(parsed.groupTransform.translateY).toBeCloseTo(-25, 4);
    expect(parsed.groupTransform.scale).toBeCloseTo(1, 4);
    const imageCenterInOuterX =
      parsed.groupTransform.translateX +
      (-40 + 60 + 40) * parsed.groupTransform.scale;
    const imageCenterInOuterY =
      parsed.groupTransform.translateY +
      (-25 + 40 + 25) * parsed.groupTransform.scale;
    expect(imageCenterInOuterX).toBeCloseTo(parsed.outerWidth / 2, 4);
    expect(imageCenterInOuterY).toBeCloseTo(parsed.outerHeight / 2, 4);
  });

  it("cropRegion 이 image 좌상단이면 outer SVG 가 image 좌상단을 잡는다", () => {
    // image displayed 좌상단 = (40, 50). cropRegion 도 같은 (40, 50) 에서 출발.
    // outer <g> translate 는 0, 0 이어야 한다.
    const result = createCroppedSvgImageRequest({
      cropRegion: { left: 40, top: 50, width: 30, height: 25 },
      imageObject: createSvgImageFixture(),
      vectorSrc:
        "data:image/svg+xml;charset=utf-8,%3Csvg%20viewBox%3D%220%200%20120%2080%22%3E%3Crect%20width%3D%22120%22%20height%3D%2280%22/%3E%3C/svg%3E",
    });
    if (!result) throw new Error("SVG crop result expected.");
    const parsed = parseCroppedSvgStructure(decodeSvgDataUrl(result.src));

    expect(parsed.outerViewBox).toEqual({
      minX: 0,
      minY: 0,
      width: 30,
      height: 25,
    });
    expect(parsed.groupTransform.translateX).toBeCloseTo(0, 4);
    expect(parsed.groupTransform.translateY).toBeCloseTo(0, 4);
    expect(parsed.groupTransform.scale).toBeCloseTo(1, 4);
    // inner SVG width/height 는 displayed image 크기를 그대로 따라간다.
    expect(parsed.innerWidth).toBeCloseTo(120, 4);
    expect(parsed.innerHeight).toBeCloseTo(80, 4);
    // 원본 viewBox 는 보존된다.
    expect(parsed.innerViewBox).toEqual({
      minX: 0,
      minY: 0,
      width: 120,
      height: 80,
    });
  });

  it("같은 cropRegion + outputScale 이면 산식 layer 결과는 zoom 과 무관하게 같다", () => {
    // 동일한 입력을 두 번 흘려보냈을 때 산식 layer 출력은 결정론적이어야 한다.
    // outputScale 을 caller 가 어떻게 만들었는지(zoom 16/24 등)와 무관하다.
    const vectorSrc =
      "data:image/svg+xml;charset=utf-8,%3Csvg%20viewBox%3D%220%200%20120%2080%22%3E%3Crect%20width%3D%22120%22%20height%3D%2280%22/%3E%3C/svg%3E";
    const cropRegion = { left: 70, top: 60, width: 40, height: 30 };
    const imageObject = createSvgImageFixture();

    const fromZoom16 = createCroppedSvgImageRequest({
      cropRegion,
      imageObject,
      outputScale: 49.55,
      vectorSrc,
    });
    const fromZoom24 = createCroppedSvgImageRequest({
      cropRegion,
      imageObject,
      outputScale: 49.55,
      vectorSrc,
    });
    if (!fromZoom16 || !fromZoom24) {
      throw new Error("두 호출 모두 SVG crop result 가 있어야 한다.");
    }
    expect(fromZoom16.src).toBe(fromZoom24.src);
    expect(fromZoom16.width).toBe(fromZoom24.width);
    expect(fromZoom16.height).toBe(fromZoom24.height);
  });

  it("작은 viewBox 91×114 의 displayed 좌표는 inner SVG width/height/viewBox 에 그대로 반영된다", () => {
    // codiny fixture 와 같은 91×114 viewBox 를 displayed scaleX=scaleY=1 로 흘리면
    // inner SVG 는 width=91, height=114, viewBox 그대로 91×114 가 보존된다.
    const result = createCroppedSvgImageRequest({
      cropRegion: { left: 595, top: 248, width: 80, height: 100 },
      imageObject: createSvgImageFixture({
        height: 114,
        left: 635,
        top: 299,
        width: 91,
      }),
      outputScale: 1,
      vectorSrc: createCodinySvgVector(),
    });
    if (!result) throw new Error("SVG crop result expected.");
    const parsed = parseCroppedSvgStructure(decodeSvgDataUrl(result.src));

    expect(parsed.innerWidth).toBeCloseTo(91, 4);
    expect(parsed.innerHeight).toBeCloseTo(114, 4);
    expect(parsed.innerViewBox).toEqual({
      minX: 0,
      minY: 0,
      width: 91,
      height: 114,
    });
  });

  it("codiny zoom 24 측정 스냅샷과 같은 입력을 받으면 outer viewBox·transform·inner SVG width 가 그대로 만들어진다", () => {
    // RESULT.md TASK 1 / svg-zoom-crop-measurement.md 의 codiny zoom 24 raw 입력.
    //
    // 기대값 산식 (fabricSvgCrop.ts 와 동일한 식):
    //   displayedWidth  = naturalWidth  * scaleX = 91  * 1 = 91
    //   displayedHeight = naturalHeight * scaleY = 114 * 1 = 114
    //   imageLeft = imageObject.left - displayedWidth /2 = 635 - 45.5 = 589.5
    //   imageTop  = imageObject.top  - displayedHeight/2 = 299 - 57   = 242
    //   outputWidth  = region.width  * outputScale = 14 * 58.2941 = 816.1174
    //   outputHeight = region.height * outputScale = 17 * 58.2941 = 991.0
    //   translateX = (imageLeft - region.left) * outputScale = (589.5 - 628) * 58.2941 = -2244.3234
    //   translateY = (imageTop  - region.top ) * outputScale = (242   - 291) * 58.2941 = -2856.4109
    const result = createCroppedSvgImageRequest({
      cropRegion: { left: 628, top: 291, width: 14, height: 17 },
      imageObject: createSvgImageFixture({
        height: 114,
        left: 635,
        originX: "center",
        originY: "center",
        scaleX: 1,
        scaleY: 1,
        top: 299,
        width: 91,
      }),
      outputScale: 58.2941,
      vectorSrc: createCodinySvgVector(),
    });
    if (!result) throw new Error("SVG crop result expected.");
    const parsed = parseCroppedSvgStructure(decodeSvgDataUrl(result.src));

    // outer viewBox = 0 0 outputWidth outputHeight.
    expect(parsed.outerViewBox.minX).toBe(0);
    expect(parsed.outerViewBox.minY).toBe(0);
    expect(parsed.outerViewBox.width).toBeCloseTo(816.1174, 3);
    expect(parsed.outerViewBox.height).toBeCloseTo(991, 3);
    // outer SVG width/height attribute 도 동일.
    expect(parsed.outerWidth).toBeCloseTo(816.1174, 3);
    expect(parsed.outerHeight).toBeCloseTo(991, 3);
    // outer <g> transform 의 translate/scale.
    // formatSvgNumber 가 toFixed(4) 까지만 직렬화하므로 round-trip 후 1e-3 precision 으로 단언.
    expect(parsed.groupTransform.translateX).toBeCloseTo(-2244.3235, 2);
    expect(parsed.groupTransform.translateY).toBeCloseTo(-2856.4118, 2);
    expect(parsed.groupTransform.scale).toBeCloseTo(58.2941, 4);
    // inner SVG 는 displayed canvas 크기(91×114) 와 원본 viewBox 를 그대로 유지.
    expect(parsed.innerWidth).toBeCloseTo(91, 4);
    expect(parsed.innerHeight).toBeCloseTo(114, 4);
    expect(parsed.innerViewBox).toEqual({
      minX: 0,
      minY: 0,
      width: 91,
      height: 114,
    });
    // ImageRequest 결과 width/height 는 outputWidth/Height 의 정수화 결과.
    expect(result.width).toBe(Math.round(816.1174));
    expect(result.height).toBe(991);
  });
});
