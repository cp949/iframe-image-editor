import * as fabric from "fabric";
import type { FabricImageMeta } from "./fabricTypes";

export type Size = {
  width: number;
  height: number;
};

/**
 * 편집 canvas에 올릴 Fabric object를 만든다.
 * SVG data URL은 Fabric SVG parser로 vector object를 만들고, 그 외 이미지는 기존
 * FabricImage.fromURL 경로로 로드한다.
 */
export async function createFabricImage(
  src: string,
): Promise<fabric.FabricImage> {
  const image = isSvgDataUrl(src)
    ? await createFabricSvgObject(src)
    : await fabric.FabricImage.fromURL(src, {
        crossOrigin: "anonymous",
      });
  image.set({
    originX: "center",
    originY: "center",
    selectable: true,
    hasControls: true,
  });
  return image as fabric.FabricImage;
}

async function createFabricSvgObject(
  src: string,
): Promise<fabric.FabricObject> {
  const svgText = decodeSvgDataUrl(src);
  if (!svgText) throw new Error("SVG data URL could not be decoded.");
  const { objects, options } = await fabric.loadSVGFromString(svgText);
  const svgObjects = objects.filter(
    (object): object is fabric.FabricObject => object != null,
  );
  if (svgObjects.length === 0) {
    throw new Error("SVG did not produce Fabric objects.");
  }
  const svgObject = fabric.util.groupSVGElements(svgObjects, options);
  applySvgViewportLayout(svgObject, options);
  disableObjectCachingDeep(svgObject);
  return svgObject;
}

function applySvgViewportLayout(
  object: fabric.FabricObject,
  options: Record<string, unknown>,
): void {
  const width = Number(options.width);
  const height = Number(options.height);
  if (!Number.isFinite(width) || !Number.isFinite(height)) return;
  if (width <= 0 || height <= 0) return;

  object.set({
    clipPath: new fabric.Rect({ width, height }),
    height,
    width,
  });
}

function disableObjectCachingDeep(object: fabric.FabricObject): void {
  object.set({
    objectCaching: false,
    noScaleCache: false,
  });
  const maybeGroup = object as fabric.FabricObject & {
    getObjects?: () => fabric.FabricObject[];
  };
  for (const child of maybeGroup.getObjects?.() ?? []) {
    disableObjectCachingDeep(child);
  }
}

function isSvgDataUrl(src: string): boolean {
  return src
    .slice(0, src.indexOf(","))
    .toLowerCase()
    .startsWith("data:image/svg+xml");
}

function decodeSvgDataUrl(src: string): string | null {
  const commaIndex = src.indexOf(",");
  if (commaIndex < 0) return null;
  const header = src.slice(0, commaIndex).toLowerCase();
  const payload = src.slice(commaIndex + 1);
  if (!header.startsWith("data:image/svg+xml")) return null;
  try {
    if (header.includes(";base64")) return atob(payload);
    return decodeURIComponent(payload);
  } catch {
    return null;
  }
}

/**
 * Fabric image object의 표준 `data` 필드에서 editor metadata를 안전하게 읽는다.
 * Fabric typings은 `data`를 any로 노출하므로 호출 측에서 객체 가드만 한다.
 */
export function getFabricImageMeta(
  image: fabric.FabricImage,
): FabricImageMeta | undefined {
  const data = (image as { data?: unknown }).data;
  if (!data || typeof data !== "object") return undefined;
  return data as FabricImageMeta;
}

/**
 * Fabric image object의 `data` 필드에 editor metadata를 set한다.
 * lifecycle hook이 image 생성 직후 한 번만 호출한다.
 */
export function setFabricImageMeta(
  image: fabric.FabricImage,
  meta: FabricImageMeta,
): void {
  image.set("data", meta);
}

export function getContainScale(source: Size, container: Size): number {
  if (source.width <= 0 || source.height <= 0) return 1;
  if (container.width <= 0 || container.height <= 0) return 1;
  return Math.min(
    container.width / source.width,
    container.height / source.height,
  );
}

export function centerObjectInCanvas(
  object: fabric.FabricObject,
  canvasSize: Size,
) {
  object.set({
    left: canvasSize.width / 2,
    top: canvasSize.height / 2,
  });
  object.setCoords();
}
