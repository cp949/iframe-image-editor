/**
 * Fabric 이미지 로더가 raster 이미지와 SVG vector 이미지를 서로 다른 경로로 올리는지 검증한다.
 * SVG는 FabricImage.fromURL 대신 Fabric SVG parser를 사용해 확대 표시에서 vector object로 남긴다.
 */

import type * as fabric from "fabric";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createFabricImage } from "../../src/fabric/fabricImage";

const fabricMocks = vi.hoisted(() => ({
  clipPathLayout: vi.fn(),
  fromURL: vi.fn(),
  groupSVGElements: vi.fn(),
  layoutManager: vi.fn(),
  loadSVGFromString: vi.fn(),
  rect: vi.fn(),
}));

vi.mock("fabric", () => ({
  ClipPathLayout: fabricMocks.clipPathLayout,
  FabricImage: {
    fromURL: fabricMocks.fromURL,
  },
  LayoutManager: fabricMocks.layoutManager,
  Rect: fabricMocks.rect,
  loadSVGFromString: fabricMocks.loadSVGFromString,
  util: {
    groupSVGElements: fabricMocks.groupSVGElements,
  },
}));

describe("createFabricImage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    fabricMocks.clipPathLayout.mockImplementation(function ClipPathLayout() {
      return {
        type: "clip-path",
      };
    });
    fabricMocks.layoutManager.mockImplementation(
      function LayoutManager(strategy) {
        return {
          strategy,
          type: "layoutManager",
        };
      },
    );
    fabricMocks.rect.mockImplementation(function Rect(options) {
      return {
        ...options,
        type: "rect",
      };
    });
  });

  it("PNG data URL은 기존 FabricImage.fromURL 경로로 로드한다", async () => {
    const image = createFakeFabricObject();
    fabricMocks.fromURL.mockResolvedValueOnce(image);

    const result = await createFabricImage("data:image/png;base64,AAAA");

    expect(result).toBe(image);
    expect(fabricMocks.fromURL).toHaveBeenCalledWith(
      "data:image/png;base64,AAAA",
      { crossOrigin: "anonymous" },
    );
    expect(fabricMocks.loadSVGFromString).not.toHaveBeenCalled();
  });

  it("SVG data URL은 Fabric SVG parser 결과를 group object로 로드한다", async () => {
    const pathObject = createFakeFabricObject();
    const groupObject = createFakeFabricObject({ children: [pathObject] });
    const svgText =
      '<svg xmlns="http://www.w3.org/2000/svg" width="91" height="114"><path d="M0 0"/></svg>';
    const svgDataUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(
      svgText,
    )}`;
    fabricMocks.loadSVGFromString.mockResolvedValueOnce({
      allElements: [],
      elements: [],
      objects: [pathObject],
      options: { height: 114, width: 91 },
    });
    fabricMocks.groupSVGElements.mockReturnValueOnce(groupObject);

    const result = await createFabricImage(svgDataUrl);

    expect(result).toBe(groupObject);
    expect(fabricMocks.loadSVGFromString).toHaveBeenCalledWith(svgText);
    expect(fabricMocks.groupSVGElements).toHaveBeenCalledWith([pathObject], {
      height: 114,
      width: 91,
    });
    expect(fabricMocks.fromURL).not.toHaveBeenCalled();
    expect(groupObject.set).toHaveBeenCalledWith({
      hasControls: true,
      originX: "center",
      originY: "center",
      selectable: true,
    });
    expect(groupObject.set).toHaveBeenCalledWith({
      objectCaching: false,
      noScaleCache: false,
    });
    expect(pathObject.set).toHaveBeenCalledWith({
      objectCaching: false,
      noScaleCache: false,
    });
    expect(fabricMocks.rect).toHaveBeenCalledWith({
      height: 114,
      width: 91,
    });
    expect(groupObject.set).toHaveBeenCalledWith({
      clipPath: {
        height: 114,
        type: "rect",
        width: 91,
      },
      height: 114,
      width: 91,
    });
    expect(fabricMocks.clipPathLayout).not.toHaveBeenCalled();
    expect(fabricMocks.layoutManager).not.toHaveBeenCalled();
    expect(
      (groupObject as fabric.FabricObject & { triggerLayout: () => void })
        .triggerLayout,
    ).not.toHaveBeenCalled();
  });
});

/**
 * Fabric object 공통 set 표면만 가진 loader fixture를 만든다.
 */
function createFakeFabricObject(input?: {
  children?: readonly fabric.FabricObject[];
}): fabric.FabricObject {
  return {
    getObjects: input?.children ? vi.fn(() => input.children) : undefined,
    set: vi.fn(),
    triggerLayout: vi.fn(),
  } as unknown as fabric.FabricObject;
}
