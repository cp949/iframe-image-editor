import type * as fabric from "fabric";
import type { ImageRequest } from "../state/editorState";
import type { ExportRegion } from "./fabricExport";
import { serializeSvgRootAsInner } from "./fabricSvgRootNormalizer";

type SvgCropInput = {
  baselineAngle?: number;
  baselineFlipX?: boolean;
  baselineFlipY?: boolean;
  imageObject: fabric.FabricImage;
  vectorSrc: string;
  cropRegion: ExportRegion;
  outputScale?: number;
};

const SVG_CROP_MAX_OUTPUT_PIXELS = 16_000_000;
const SVG_CROP_MAX_OUTPUT_EDGE_PX = 8192;

/**
 * 회전/flip이 없는 SVG crop을 rasterize 없이 새 SVG ImageRequest로 만든다.
 * crop 영역을 새 viewport로 삼고 원본 SVG를 crop 기준만큼 음수 오프셋으로 배치해
 * 이미지 밖 영역은 투명하게 남긴다.
 */
export function createCroppedSvgImageRequest(
  input: SvgCropInput,
): ImageRequest | null {
  if (!canRepresentSvgCropAsVector(input)) return null;

  const region = {
    left: input.cropRegion.left,
    top: input.cropRegion.top,
    width: Math.max(1, input.cropRegion.width),
    height: Math.max(1, input.cropRegion.height),
  };
  const naturalWidth = Math.max(1, input.imageObject.width ?? 1);
  const naturalHeight = Math.max(1, input.imageObject.height ?? 1);
  const scaleX = input.imageObject.scaleX ?? 1;
  const scaleY = input.imageObject.scaleY ?? scaleX;
  const outputScale = Math.max(1, input.outputScale ?? 1);
  const outputWidth = region.width * outputScale;
  const outputHeight = region.height * outputScale;
  const displayedWidth = naturalWidth * scaleX;
  const displayedHeight = naturalHeight * scaleY;
  const imageLeft = getObjectLeft(input.imageObject, displayedWidth);
  const imageTop = getObjectTop(input.imageObject, displayedHeight);
  const displayFlipTransform = createDisplayFlipTransform({
    flipX:
      (input.imageObject.flipX ?? false) !== (input.baselineFlipX ?? false),
    flipY:
      (input.imageObject.flipY ?? false) !== (input.baselineFlipY ?? false),
    height: displayedHeight,
    width: displayedWidth,
  });
  const originalSvg = parseSvgDataUrl(input.vectorSrc);
  if (!originalSvg) return null;
  const innerSvg = serializeSvgRootAsInner(originalSvg.root, {
    height: displayedHeight,
    width: displayedWidth,
  });
  const translateX = (imageLeft - region.left) * outputScale;
  const translateY = (imageTop - region.top) * outputScale;

  const svg = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${formatSvgNumber(outputWidth)}" height="${formatSvgNumber(outputHeight)}" viewBox="0 0 ${formatSvgNumber(outputWidth)} ${formatSvgNumber(outputHeight)}">`,
    `<defs><clipPath id="cropViewportClip"><rect x="0" y="0" width="${formatSvgNumber(outputWidth)}" height="${formatSvgNumber(outputHeight)}"/></clipPath></defs>`,
    `<g clip-path="url(#cropViewportClip)" transform="translate(${formatSvgNumber(translateX)} ${formatSvgNumber(translateY)}) scale(${formatSvgNumber(outputScale)})">`,
    displayFlipTransform ? `<g transform="${displayFlipTransform}">` : "",
    innerSvg,
    displayFlipTransform ? "</g>" : "",
    "</g>",
    "</svg>",
  ].join("");
  const src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

  return {
    format: "svg",
    height: Math.round(outputHeight),
    src,
    vectorSource: { kind: "svg", src },
    width: Math.round(outputWidth),
  };
}

/**
 * SVG crop 결과가 화면에 다시 붙을 때 사용할 목표 long edge를 계산한다.
 * 현재 zoom 디테일과 crop 직후 viewport fit 크기를 모두 고려하되,
 * 브라우저 canvas가 감당할 수 있는 픽셀 수와 edge 한도 안으로 제한한다.
 */
export function getSvgCropMaxLengthForViewport(input: {
  canvasSize: { width: number; height: number };
  region: { width: number; height: number };
  zoom: number;
}) {
  const width = Math.max(1, input.region.width);
  const height = Math.max(1, input.region.height);
  const longest = Math.max(width, height);
  const postCropFitLongEdge = Math.max(
    1,
    Math.round(
      Math.max(input.canvasSize.width, input.canvasSize.height) * 0.78,
    ),
  );
  const desiredLongEdge = Math.max(
    longest * Math.max(1, input.zoom),
    postCropFitLongEdge,
  );
  const desiredMultiplier = desiredLongEdge / longest;
  const pixelSafeMultiplier = Math.sqrt(
    SVG_CROP_MAX_OUTPUT_PIXELS / (width * height),
  );
  const edgeSafeMultiplier = SVG_CROP_MAX_OUTPUT_EDGE_PX / longest;
  const multiplier = Math.min(
    desiredMultiplier,
    pixelSafeMultiplier,
    edgeSafeMultiplier,
  );
  return Math.max(1, Math.round(longest * multiplier));
}

/**
 * SVG data URL을 지정한 크기의 PNG data URL로 raster한다.
 * jsdom처럼 SVG decode를 지원하지 않는 환경에서는 원본 src를 반환해
 * unit test가 브라우저 전용 decode에 묶이지 않게 한다.
 */
export async function rasterizeSvgDataUrlToPng(input: {
  src: string;
  width: number;
  height: number;
  timeoutMs?: number;
}): Promise<string> {
  if (typeof Image === "undefined" || typeof document === "undefined") {
    return input.src;
  }
  const targetWidth = Math.max(1, Math.round(input.width));
  const targetHeight = Math.max(1, Math.round(input.height));
  const rasterTimeoutMs = input.timeoutMs ?? 1500;
  return await new Promise<string>((resolve) => {
    const image = new Image();
    let resolved = false;
    const finish = (result: string) => {
      if (resolved) return;
      resolved = true;
      resolve(result);
    };
    const timer = setTimeout(() => finish(input.src), rasterTimeoutMs);
    image.onload = () => {
      clearTimeout(timer);
      const canvas = document.createElement("canvas");
      canvas.width = targetWidth;
      canvas.height = targetHeight;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        finish(input.src);
        return;
      }
      ctx.clearRect(0, 0, targetWidth, targetHeight);
      ctx.drawImage(image, 0, 0, targetWidth, targetHeight);
      try {
        finish(canvas.toDataURL("image/png"));
      } catch {
        finish(input.src);
      }
    };
    image.onerror = () => {
      clearTimeout(timer);
      finish(input.src);
    };
    image.src = input.src;
  });
}

function canRepresentSvgCropAsVector(input: SvgCropInput): boolean {
  const imageObject = input.imageObject;
  const angleDelta = normalizeAngleDelta(
    (imageObject.angle ?? 0) - (input.baselineAngle ?? 0),
  );
  const hasUntrackedFlip =
    (imageObject.flipX && input.baselineFlipX === undefined) ||
    (imageObject.flipY && input.baselineFlipY === undefined);
  return Math.abs(angleDelta) < 0.0001 && !hasUntrackedFlip;
}

function normalizeAngleDelta(value: number): number {
  const normalized = (((value % 360) + 540) % 360) - 180;
  return Object.is(normalized, -0) ? 0 : normalized;
}

function createDisplayFlipTransform(input: {
  flipX: boolean;
  flipY: boolean;
  width: number;
  height: number;
}): string | null {
  if (!input.flipX && !input.flipY) return null;
  const translateX = input.flipX ? input.width : 0;
  const translateY = input.flipY ? input.height : 0;
  const scaleX = input.flipX ? -1 : 1;
  const scaleY = input.flipY ? -1 : 1;
  return `translate(${formatSvgNumber(translateX)} ${formatSvgNumber(translateY)}) scale(${formatSvgNumber(scaleX)} ${formatSvgNumber(scaleY)})`;
}

function parseSvgDataUrl(
  src: string,
): { root: SVGSVGElement; document: Document } | null {
  const text = decodeSvgDataUrl(src);
  if (!text || typeof DOMParser === "undefined") return null;
  const document = new DOMParser().parseFromString(text, "image/svg+xml");
  const root = document.documentElement;
  if (!root || root.nodeName.toLowerCase() !== "svg") return null;
  if (root.querySelector("parsererror")) return null;
  return { root: root as unknown as SVGSVGElement, document };
}

function decodeSvgDataUrl(src: string): string | null {
  const commaIndex = src.indexOf(",");
  if (commaIndex < 0) return null;
  const header = src.slice(0, commaIndex).toLowerCase();
  const payload = src.slice(commaIndex + 1);
  if (!header.startsWith("data:image/svg+xml")) return null;
  try {
    if (header.includes(";base64")) {
      return atob(payload);
    }
    return decodeURIComponent(payload);
  } catch {
    return null;
  }
}

function getObjectLeft(
  imageObject: fabric.FabricImage,
  displayedWidth: number,
): number {
  if (imageObject.originX === "left") return imageObject.left ?? 0;
  if (imageObject.originX === "right")
    return (imageObject.left ?? 0) - displayedWidth;
  return (imageObject.left ?? 0) - displayedWidth / 2;
}

function getObjectTop(
  imageObject: fabric.FabricImage,
  displayedHeight: number,
): number {
  if (imageObject.originY === "top") return imageObject.top ?? 0;
  if (imageObject.originY === "bottom")
    return (imageObject.top ?? 0) - displayedHeight;
  return (imageObject.top ?? 0) - displayedHeight / 2;
}

function formatSvgNumber(value: number): string {
  return Number.isInteger(value)
    ? String(value)
    : String(Number(value.toFixed(4)));
}
