/**
 * SVG root를 Fabric displayed pixel 좌표계에 맞춘 inner SVG 문자열로 정규화한다.
 *
 * vector crop은 원본 SVG root의 자체 layout 규칙을 한 번 해석한 뒤,
 * crop wrapper 안에서는 pixel 좌표계만 다루도록 이 모듈에 책임을 둔다.
 */

type SvgViewBox = {
  hasExplicitViewBox: boolean;
  minX: number;
  minY: number;
  width: number;
  height: number;
};

type SvgPreserveAspectRatio =
  | { type: "none" }
  | {
      alignX: "min" | "mid" | "max";
      alignY: "min" | "mid" | "max";
      type: "meet" | "slice";
    };

/**
 * 원본 SVG root를 displayed pixel 크기와 viewBox를 가진 inner SVG 문자열로 직렬화한다.
 *
 * root의 layout 속성은 새 pixel viewport로 교체하고, 나머지 표현 속성은 상속이 깨지지
 * 않도록 보존한다.
 */
export function serializeSvgRootAsInner(
  root: SVGSVGElement,
  size: { width: number; height: number },
): string {
  const sourceViewBox = parseSvgViewBox(root) ?? {
    hasExplicitViewBox: false,
    minX: 0,
    minY: 0,
    width: size.width,
    height: size.height,
  };
  const normalizedRoot = root.ownerDocument.createElementNS(
    "http://www.w3.org/2000/svg",
    "svg",
  );
  normalizedRoot.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  normalizedRoot.setAttribute("width", formatSvgNumber(size.width));
  normalizedRoot.setAttribute("height", formatSvgNumber(size.height));
  normalizedRoot.setAttribute(
    "viewBox",
    `0 0 ${formatSvgNumber(size.width)} ${formatSvgNumber(size.height)}`,
  );
  copyRootNonLayoutAttributes(root, normalizedRoot);

  const normalizer = root.ownerDocument.createElementNS(
    "http://www.w3.org/2000/svg",
    "g",
  );
  normalizer.setAttribute("data-crop-normalized-root", "true");
  normalizer.setAttribute(
    "transform",
    createSvgRootNormalizerTransform(
      sourceViewBox,
      size,
      sourceViewBox.hasExplicitViewBox
        ? parseSvgPreserveAspectRatio(root)
        : { type: "none" },
    ),
  );

  for (const child of Array.from(root.childNodes)) {
    normalizer.appendChild(child.cloneNode(true));
  }
  normalizedRoot.appendChild(normalizer);

  const serializer = new XMLSerializer();
  return serializer.serializeToString(normalizedRoot);
}

function parseSvgViewBox(root: SVGSVGElement): SvgViewBox | null {
  const rawViewBox = root.getAttribute("viewBox");
  if (rawViewBox) {
    const parts = rawViewBox
      .trim()
      .split(/[\s,]+/)
      .map(Number);
    const [minX, minY, width, height] = parts;
    if (
      minX !== undefined &&
      minY !== undefined &&
      width !== undefined &&
      height !== undefined &&
      parts.length === 4 &&
      parts.every(Number.isFinite) &&
      width > 0 &&
      height > 0
    ) {
      return { hasExplicitViewBox: true, minX, minY, width, height };
    }
  }

  const width = parseSvgLength(root.getAttribute("width"));
  const height = parseSvgLength(root.getAttribute("height"));
  if (width && height) {
    return { hasExplicitViewBox: false, minX: 0, minY: 0, width, height };
  }
  return null;
}

function parseSvgLength(value: string | null): number | null {
  if (!value) return null;
  const match = value
    .trim()
    .match(/^(-?(?:\d+\.\d*|\d*\.\d+|\d+)(?:e[-+]?\d+)?)/i);
  if (!match) return null;
  const number = Number(match[1]);
  return Number.isFinite(number) && number > 0 ? number : null;
}

/**
 * SVG root의 preserveAspectRatio를 displayed pixel 좌표계 변환에 필요한 형태로 해석한다.
 */
function parseSvgPreserveAspectRatio(
  root: SVGSVGElement,
): SvgPreserveAspectRatio {
  const fallback: SvgPreserveAspectRatio = {
    alignX: "mid",
    alignY: "mid",
    type: "meet",
  };
  const tokens = (root.getAttribute("preserveAspectRatio") ?? "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (tokens[0]?.toLowerCase() === "defer") tokens.shift();

  const align = tokens[0];
  if (!align) return fallback;
  if (align === "none") return { type: "none" };

  const alignMatch = /^x(Min|Mid|Max)Y(Min|Mid|Max)$/.exec(align);
  if (!alignMatch) return fallback;

  return {
    alignX: parseSvgAlignPart(alignMatch[1]),
    alignY: parseSvgAlignPart(alignMatch[2]),
    type: tokens[1]?.toLowerCase() === "slice" ? "slice" : "meet",
  };
}

function parseSvgAlignPart(value: string | undefined): "min" | "mid" | "max" {
  if (value === "Min") return "min";
  if (value === "Max") return "max";
  return "mid";
}

/**
 * 원본 root contents를 새 displayed viewport 안에 실제 SVG root 렌더링 규칙대로 배치한다.
 */
function createSvgRootNormalizerTransform(
  sourceViewBox: SvgViewBox,
  viewport: { width: number; height: number },
  preserveAspectRatio: SvgPreserveAspectRatio,
): string {
  const sourceOffset = `translate(${formatSvgNumber(-sourceViewBox.minX)} ${formatSvgNumber(-sourceViewBox.minY)})`;
  const scaleX = viewport.width / sourceViewBox.width;
  const scaleY = viewport.height / sourceViewBox.height;

  if (preserveAspectRatio.type === "none") {
    return `scale(${formatSvgNumber(scaleX)} ${formatSvgNumber(scaleY)}) ${sourceOffset}`;
  }

  const scale =
    preserveAspectRatio.type === "slice"
      ? Math.max(scaleX, scaleY)
      : Math.min(scaleX, scaleY);
  const scaledWidth = sourceViewBox.width * scale;
  const scaledHeight = sourceViewBox.height * scale;
  const offsetX = getSvgAlignOffset(
    viewport.width - scaledWidth,
    preserveAspectRatio.alignX,
  );
  const offsetY = getSvgAlignOffset(
    viewport.height - scaledHeight,
    preserveAspectRatio.alignY,
  );

  return `translate(${formatSvgNumber(offsetX)} ${formatSvgNumber(offsetY)}) scale(${formatSvgNumber(scale)} ${formatSvgNumber(scale)}) ${sourceOffset}`;
}

function getSvgAlignOffset(
  remaining: number,
  align: "min" | "mid" | "max",
): number {
  if (align === "min") return 0;
  if (align === "max") return remaining;
  return remaining / 2;
}

function copyRootNonLayoutAttributes(
  source: SVGSVGElement,
  target: SVGSVGElement,
): void {
  for (const attribute of Array.from(source.attributes)) {
    if (isRootLayoutAttribute(attribute.name)) continue;
    target.setAttribute(attribute.name, attribute.value);
  }
}

function isRootLayoutAttribute(name: string): boolean {
  return (
    name === "height" ||
    name === "preserveAspectRatio" ||
    name === "viewBox" ||
    name === "width" ||
    name === "x" ||
    name === "y" ||
    name === "xmlns"
  );
}

function formatSvgNumber(value: number): string {
  return Number.isInteger(value)
    ? String(value)
    : String(Number(value.toFixed(4)));
}
