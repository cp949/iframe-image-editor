/**
 * fabric crop 도메인 helper들의 단위 테스트.
 * RM-022/023의 ratio·clamp·resize 계약과 RM-024A의 visible viewport 기반
 * initial crop bounds 계산, 그리고 RM-025 size overlay 계산 계약을 함께 검증한다.
 */
import * as fabric from "fabric";
import { describe, expect, it } from "vitest";
import {
  getCropInnerBounds,
  getInitialCropBounds,
  lockCropRectAspectRatio,
  nudgeCropRect,
  recenterCropForRatio,
  resizeCropRectForViewportZoom,
} from "../../src/fabric/fabricCrop";
import {
  CROP_HANDLE_HIT_SIZE_PX,
  CROP_HANDLE_TOUCH_HIT_SIZE_PX,
  CROP_HANDLE_VISUAL_SIZE_PX,
  CROP_RECT_STROKE_WIDTH_PX,
  configureCropRectControls,
  createCropRect,
  getCropHandleHitBounds,
  syncCropRectViewportStroke,
} from "../../src/fabric/fabricCropControls";
import { normalizeExportRegion } from "../../src/fabric/fabricExport";
import {
  clampRectToBounds,
  getCropResultOverlaySize,
  getImageBoundsOverlaySize,
  getInitialCropRect,
  getScaledCropRect,
  intersectRects,
} from "../../src/fabric/fabricGeometry";
import { getVisibleCanvasRect } from "../../src/fabric/fabricViewport";

/**
 * fabric.Canvas 의 최소 mock을 만든다.
 * getVisibleCanvasRect 가 실제로 사용하는 viewportTransform / getWidth /
 * getHeight 만 노출하면 충분하다. 다른 fabric 의존성은 호출하지 않으므로
 * unknown 캐스팅으로 타입만 맞춘다.
 */
function createCanvasMock(input: {
  viewportTransform: [number, number, number, number, number, number];
  width: number;
  height: number;
  zoom?: number;
}): fabric.Canvas {
  return {
    viewportTransform: input.viewportTransform,
    getWidth: () => input.width,
    getHeight: () => input.height,
    getZoom: () => input.zoom ?? input.viewportTransform[0],
  } as unknown as fabric.Canvas;
}

/**
 * Fabric 기본 control map에서 테스트가 전제로 삼는 control을 가져온다.
 * control이 없으면 helper 계약 자체가 깨진 것이므로 즉시 실패시킨다.
 */
function getRequiredControl(
  cropRect: fabric.Rect,
  key: string,
): fabric.Control {
  const control = cropRect.controls[key];
  if (!control) throw new Error(`Expected ${key} control.`);
  return control;
}

describe("fabric crop helpers", () => {
  it("정사각형 비율이면 가운데 crop rect를 만든다", () => {
    expect(
      getInitialCropRect({
        imageLeft: 100,
        imageTop: 50,
        imageWidth: 400,
        imageHeight: 200,
        ratio: 1,
      }),
    ).toEqual({ left: 200, top: 50, width: 200, height: 200 });
  });

  it("crop rect를 변환된 이미지 경계 안으로 줄인다", () => {
    expect(
      clampRectToBounds(
        { left: 250, top: 75, width: 300, height: 260 },
        { left: 100, top: 50, width: 400, height: 200 },
      ),
    ).toEqual({ left: 250, top: 75, width: 250, height: 175 });
  });

  it("crop rect가 완전히 바깥에 있으면 이미지 경계 안으로 되돌린다", () => {
    expect(
      clampRectToBounds(
        { left: 620, top: 280, width: 80, height: 60 },
        { left: 100, top: 50, width: 400, height: 200 },
      ),
    ).toEqual({ left: 420, top: 190, width: 80, height: 60 });
  });

  it("고정 비율 crop을 resize하면 선택한 비율을 유지한다", () => {
    expect(
      getScaledCropRect({
        current: { left: 100, top: 50, width: 200, height: 200 },
        imageRect: { left: 0, top: 0, width: 500, height: 300 },
        nextWidth: 260,
        nextHeight: 190,
        ratio: 1,
      }),
    ).toEqual({ left: 100, top: 50, width: 250, height: 250 });
  });

  it("free crop 모드에서는 너비와 높이를 독립적으로 바꾼다", () => {
    expect(
      getScaledCropRect({
        current: { left: 100, top: 50, width: 200, height: 200 },
        imageRect: { left: 0, top: 0, width: 500, height: 300 },
        nextWidth: 260,
        nextHeight: 190,
        ratio: null,
      }),
    ).toEqual({ left: 100, top: 50, width: 260, height: 190 });
  });
});

describe("intersectRects", () => {
  it("두 사각형이 명확히 겹치면 교집합 사각형을 반환한다", () => {
    expect(
      intersectRects(
        { left: 0, top: 0, width: 100, height: 100 },
        { left: 50, top: 50, width: 100, height: 100 },
      ),
    ).toEqual({ left: 50, top: 50, width: 50, height: 50 });
  });

  it("두 사각형이 전혀 겹치지 않으면 null을 반환한다", () => {
    expect(
      intersectRects(
        { left: 0, top: 0, width: 50, height: 50 },
        { left: 200, top: 200, width: 50, height: 50 },
      ),
    ).toBeNull();
  });

  it("교집합이 1px 미만이면 의미 없는 영역으로 보고 null을 반환한다", () => {
    // 너비 0.5px 만 겹치는 케이스: 사용자가 잡을 수 없는 영역이므로 null.
    expect(
      intersectRects(
        { left: 0, top: 0, width: 100, height: 100 },
        { left: 99.5, top: 0, width: 100, height: 100 },
      ),
    ).toBeNull();
    // 높이 0.5px 만 겹치는 케이스도 동일하게 null.
    expect(
      intersectRects(
        { left: 0, top: 0, width: 100, height: 100 },
        { left: 0, top: 99.5, width: 100, height: 100 },
      ),
    ).toBeNull();
  });

  it("두 사각형이 동일하면 같은 사각형을 그대로 반환한다", () => {
    const rect = { left: 10, top: 20, width: 80, height: 60 };
    expect(intersectRects(rect, rect)).toEqual(rect);
  });

  it("한쪽이 다른 쪽을 완전히 포함하면 안쪽 사각형을 반환한다", () => {
    const outer = { left: 0, top: 0, width: 200, height: 200 };
    const inner = { left: 40, top: 30, width: 60, height: 80 };
    expect(intersectRects(outer, inner)).toEqual(inner);
    expect(intersectRects(inner, outer)).toEqual(inner);
  });
});

describe("getVisibleCanvasRect", () => {
  it("identity viewport transform이면 canvas 원점 기준 rect를 반환한다", () => {
    const canvas = createCanvasMock({
      viewportTransform: [1, 0, 0, 1, 0, 0],
      width: 800,
      height: 600,
    });
    expect(getVisibleCanvasRect(canvas)).toEqual({
      left: 0,
      top: 0,
      width: 800,
      height: 600,
    });
  });

  it("scale과 translate가 적용된 viewport transform을 역으로 풀어 canvas 좌표 rect를 반환한다", () => {
    // display-fit 스타일: scale 2, translate (100, 50).
    // viewport (0,0)~(800,600) 모서리를 역변환하면
    // canvas 좌표로 (-50,-25)~(350,275) 가 되어야 한다.
    const canvas = createCanvasMock({
      viewportTransform: [2, 0, 0, 2, 100, 50],
      width: 800,
      height: 600,
    });
    expect(getVisibleCanvasRect(canvas)).toEqual({
      left: -50,
      top: -25,
      width: 400,
      height: 300,
    });
  });
});

describe("getInitialCropBounds", () => {
  it("visible canvas rect가 image를 완전히 포함하면 image rect를 그대로 사용한다", () => {
    const canvas = createCanvasMock({
      viewportTransform: [1, 0, 0, 1, 0, 0],
      width: 1000,
      height: 800,
    });
    const imageRect = { left: 100, top: 80, width: 400, height: 300 };
    // visible은 (0,0,1000,800)에서 기본 margin 2px 적용해 (2,2,996,796).
    // image(100,80,400,300)을 완전히 포함하므로 교집합 = imageRect.
    expect(getInitialCropBounds({ canvas, imageRect })).toEqual(imageRect);
  });

  it("visible canvas rect가 image와 부분적으로 겹치면 inset된 교집합을 반환한다", () => {
    // viewportTransform [2,0,0,2,0,0] 기준 visible rect = (0,0,250,200).
    // 기본 margin 2px 는 zoom 2 에서 canvas 1px 로 환산된다. image 와 교집합:
    // 좌상단 (100,50), 우하단 (min(500,249), min(350,199)) = (249,199) →
    // (100,50,149,149).
    const canvas = createCanvasMock({
      viewportTransform: [2, 0, 0, 2, 0, 0],
      width: 500,
      height: 400,
    });
    const imageRect = { left: 100, top: 50, width: 400, height: 300 };
    expect(getInitialCropBounds({ canvas, imageRect })).toEqual({
      left: 100,
      top: 50,
      width: 149,
      height: 149,
    });
  });

  it("viewport margin은 현재 zoom에 맞춰 canvas 좌표로 환산한다", () => {
    // zoom 0.5 에서 9px control margin은 canvas 좌표 18px 이다.
    // 낮은 contain-fit 배율에서도 crop handle이 viewport 밖으로 잘리지 않도록
    // CSS pixel 기준 여백을 좌표계에 맞춰 넓게 잡는다.
    const canvas = createCanvasMock({
      viewportTransform: [0.5, 0, 0, 0.5, 0, 0],
      width: 100,
      height: 100,
    });
    const imageRect = { left: 100, top: 50, width: 400, height: 300 };
    expect(
      getInitialCropBounds({ canvas, imageRect, viewportMarginPx: 9 }),
    ).toEqual({
      left: 100,
      top: 50,
      width: 82,
      height: 132,
    });
  });

  it("zoom된 viewport에서도 지정한 handle margin만큼 교집합을 안쪽으로 줄인다", () => {
    // zoom 2 에서 10px margin은 canvas 좌표 5px 이다.
    const canvas = createCanvasMock({
      viewportTransform: [2, 0, 0, 2, 0, 0],
      width: 500,
      height: 400,
    });
    const imageRect = { left: 100, top: 50, width: 400, height: 300 };
    expect(
      getInitialCropBounds({ canvas, imageRect, viewportMarginPx: 10 }),
    ).toEqual({
      left: 100,
      top: 50,
      width: 145,
      height: 145,
    });
  });

  it("교집합 너비가 최소 가시 임계값 미만이면 image rect 전체로 fallback한다", () => {
    // visible 폭이 매우 좁아 imageRect와의 교집합 너비가 16px 미만이 되도록
    // 캔버스를 작게 잡는다. viewport (0,0,12,400). image는 (0,0,400,300)이라
    // 교집합 너비가 inset 후 8px (< 16) → fallback.
    const canvas = createCanvasMock({
      viewportTransform: [1, 0, 0, 1, 0, 0],
      width: 12,
      height: 400,
    });
    const imageRect = { left: 0, top: 0, width: 400, height: 300 };
    expect(getInitialCropBounds({ canvas, imageRect })).toEqual(imageRect);
  });

  it("viewport와 image가 전혀 겹치지 않으면 image rect 전체로 fallback한다", () => {
    const canvas = createCanvasMock({
      viewportTransform: [1, 0, 0, 1, 0, 0],
      width: 200,
      height: 200,
    });
    // image가 visible rect 바깥(우측 멀리)에 있는 상황.
    const imageRect = { left: 1000, top: 1000, width: 400, height: 300 };
    expect(getInitialCropBounds({ canvas, imageRect })).toEqual(imageRect);
  });
});

/**
 * RM-025 image bounds overlay size 계약.
 * fabric `getBoundingRect()` 결과를 받아 `normalizeExportRegion` 과 동일한
 * 정수화 규칙으로 `{ width, height }` 만 반환한다는 사실을 고정한다.
 * helper 가 viewport zoom/CSS pixel 값을 받지 않는다는 회귀를 함께 둔다.
 */
describe("getImageBoundsOverlaySize", () => {
  it("fabric object bounds를 정수화한 width/height를 반환한다", () => {
    expect(
      getImageBoundsOverlaySize({
        left: 12.4,
        top: -3.6,
        width: 1023.4,
        height: 768.6,
      }),
    ).toEqual({ width: 1023, height: 769 });
  });

  it("1px 미만의 width/height는 1px로 끌어올린다", () => {
    // export 경로(`normalizeExportRegion`)와 동일한 정수화 하한을 따른다.
    expect(
      getImageBoundsOverlaySize({
        left: 0,
        top: 0,
        width: 0.2,
        height: 0,
      }),
    ).toEqual({ width: 1, height: 1 });
  });

  it("display zoom transform이 달라져도 같은 fabric bounds면 같은 값을 반환한다", () => {
    // RM-024 wheel zoom 전후로 viewport transform 만 바뀌고 fabric object
    // 의 `getBoundingRect()` 결과는 동일하다는 가정을 그대로 회귀로 둔다.
    const fabricBounds = {
      left: 50,
      top: 80,
      width: 800.49,
      height: 600.5,
    };
    const beforeZoom = getImageBoundsOverlaySize(fabricBounds);
    const afterZoom = getImageBoundsOverlaySize(fabricBounds);
    expect(beforeZoom).toEqual(afterZoom);
    // 추가로 `normalizeExportRegion` 과 동일한 정수화 결과인지도 직접 확인한다.
    const expected = normalizeExportRegion(fabricBounds);
    expect(beforeZoom).toEqual({
      width: expected.width,
      height: expected.height,
    });
  });
});

/**
 * RM-025 crop result overlay size 계약.
 * apply/export 경로가 사용하는 `clampRectToBounds → normalizeExportRegion`
 * 결과와 정확히 일치해야 한다. overlay 가 보여주는 정수 크기와 실제 잘려
 * 나갈 이미지 크기가 어긋나지 않도록 회귀를 둔다.
 */
describe("getCropResultOverlaySize", () => {
  it("clamp된 crop rect를 normalizeExportRegion과 같은 정수값으로 반환한다", () => {
    const cropInnerBounds = {
      left: 100.4,
      top: 50.5,
      width: 320.7,
      height: 180.3,
    };
    const imageBounds = { left: 0, top: 0, width: 800, height: 600 };
    const expected = normalizeExportRegion(
      clampRectToBounds(cropInnerBounds, imageBounds),
    );
    expect(getCropResultOverlaySize({ cropInnerBounds, imageBounds })).toEqual({
      width: expected.width,
      height: expected.height,
    });
  });

  it("image bounds 밖으로 나간 crop rect는 clamp한 정수 크기를 반환한다", () => {
    // crop rect 일부가 이미지 오른쪽 아래로 빠져나간 상황. apply 경로와
    // 동일하게 image bounds 안으로 잘라낸 뒤 정수화한다.
    const cropInnerBounds = {
      left: 600,
      top: 400,
      width: 300,
      height: 300,
    };
    const imageBounds = { left: 0, top: 0, width: 800, height: 600 };
    expect(getCropResultOverlaySize({ cropInnerBounds, imageBounds })).toEqual({
      width: 200,
      height: 200,
    });
  });

  it("display zoom transform과 무관하게 clamp+normalize 결과와 같은 정수값을 반환한다", () => {
    // wheel zoom 으로 viewport transform 이 바뀌어도 fabric 좌표계 bounds
    // 자체는 동일하므로 helper 출력도 동일해야 한다. 추가로 export 경로의
    // `clampRectToBounds → normalizeExportRegion` 결과와 정확히 일치하는지
    // 직접 못 박아, helper 가 zoom 등 다른 인자를 섞기 시작하면 회귀로 잡는다.
    const cropInnerBounds = {
      left: 32.6,
      top: 48.2,
      width: 256.3,
      height: 192.7,
    };
    const imageBounds = { left: 0, top: 0, width: 1024, height: 768 };
    const first = getCropResultOverlaySize({ cropInnerBounds, imageBounds });
    const second = getCropResultOverlaySize({ cropInnerBounds, imageBounds });
    expect(first).toEqual(second);
    const expected = normalizeExportRegion(
      clampRectToBounds(cropInnerBounds, imageBounds),
    );
    expect(first).toEqual({
      width: expected.width,
      height: expected.height,
    });
  });
});

/**
 * RM-025 에서 apply 경로와 overlay 경로가 같은 `getCropInnerBounds` helper
 * 를 공유한다는 사실을 확인한다. fabric.Rect 의 scaleX/scaleY 가 적용된
 * width/height 가 같은 규칙으로 풀린다는 회귀를 둔다.
 */
describe("getCropInnerBounds", () => {
  it("scaleX/scaleY를 적용한 fabric.Rect bounds를 반환한다", () => {
    const cropRect = new fabric.Rect({
      left: 40,
      top: 30,
      width: 100,
      height: 80,
      scaleX: 2,
      scaleY: 1.5,
    });
    expect(getCropInnerBounds(cropRect)).toEqual({
      left: 40,
      top: 30,
      width: 200,
      height: 120,
    });
  });

  it("scale 적용 후 width/height가 1px 미만이어도 최소 1px로 보정한다", () => {
    const cropRect = new fabric.Rect({
      left: 0,
      top: 0,
      width: 10,
      height: 10,
      scaleX: 0,
      scaleY: 0,
    });
    expect(getCropInnerBounds(cropRect)).toEqual({
      left: 0,
      top: 0,
      width: 1,
      height: 1,
    });
  });
});

describe("resizeCropRectForViewportZoom", () => {
  it("display zoom이 바뀌어도 crop rect의 화면 위치와 크기를 유지한다", () => {
    const cropRect = new fabric.Rect({
      left: 40,
      top: 30,
      width: 200,
      height: 100,
    });

    resizeCropRectForViewportZoom({
      cropRect,
      nextViewportTransform: [4, 0, 0, 4, 0, 0],
      previousZoom: 1,
      previousViewportTransform: [1, 0, 0, 1, 0, 0],
      nextZoom: 4,
    });

    expect(cropRect.left).toBe(10);
    expect(cropRect.top).toBe(7.5);
    expect(cropRect.width).toBe(50);
    expect(cropRect.height).toBe(25);
    expect(cropRect.scaleX).toBe(1);
    expect(cropRect.scaleY).toBe(1);
  });

  it("마우스 위치 기준 zoom으로 viewport가 이동해도 crop rect는 화면에 남는다", () => {
    const cropRect = new fabric.Rect({
      left: 40,
      top: 30,
      width: 200,
      height: 100,
    });

    resizeCropRectForViewportZoom({
      cropRect,
      nextViewportTransform: [4, 0, 0, 4, 0, -1200],
      previousZoom: 1,
      previousViewportTransform: [1, 0, 0, 1, 0, 0],
      nextZoom: 4,
    });

    expect(cropRect.left).toBe(10);
    expect(cropRect.top).toBe(307.5);
    expect(cropRect.width).toBe(50);
    expect(cropRect.height).toBe(25);
    expect(cropRect.scaleX).toBe(1);
    expect(cropRect.scaleY).toBe(1);
  });
});

/**
 * crop rect Fabric 객체 생성과 control 설정 계약을 검증한다.
 * FabricEditorCanvas 는 lifecycle 과 이벤트 연결만 담당하고, rect 자체의
 * 시각/조작 옵션은 fabricCrop helper 에 모여 있어야 한다.
 */
describe("crop rect Fabric 객체 설정", () => {
  it("createCropRect는 crop 영역과 생성 옵션을 Fabric rect에 반영한다", () => {
    const cropRect = createCropRect({
      left: 40,
      top: 30,
      width: 180,
      height: 120,
    });

    expect(cropRect.left).toBe(40);
    expect(cropRect.top).toBe(30);
    expect(cropRect.width).toBe(180);
    expect(cropRect.height).toBe(120);
    expect(cropRect.originX).toBe("left");
    expect(cropRect.originY).toBe("top");
    expect(cropRect.fill).toBe("rgba(255,255,255,0.08)");
    expect(cropRect.stroke).toBe("#0b6b58");
    expect(cropRect.strokeWidth).toBe(CROP_RECT_STROKE_WIDTH_PX);
    expect(cropRect.strokeUniform).toBe(true);
    expect(cropRect.lockRotation).toBe(true);
    expect(cropRect.lockScalingFlip).toBe(true);
    expect(cropRect.transparentCorners).toBe(true);
    expect(cropRect.cornerSize).toBe(CROP_HANDLE_HIT_SIZE_PX);
    expect(cropRect.touchCornerSize).toBe(CROP_HANDLE_TOUCH_HIT_SIZE_PX);
    expect(cropRect.get("data")).toEqual({ testId: "fabric-crop-rect" });
  });

  it("syncCropRectViewportStroke는 화면 기준 stroke 두께를 zoom과 무관하게 유지한다", () => {
    const cropRect = createCropRect({
      left: 0,
      top: 0,
      width: 100,
      height: 80,
    });
    const canvas = { getZoom: () => 4 } as unknown as fabric.Canvas;

    syncCropRectViewportStroke(canvas, cropRect);

    expect(cropRect.strokeWidth).toBe(CROP_RECT_STROKE_WIDTH_PX / 4);
  });

  it("configureCropRectControls는 resize handle 렌더러를 교체하고 회전 handle을 숨긴다", () => {
    const cropRect = createCropRect({
      left: 0,
      top: 0,
      width: 100,
      height: 80,
    });
    const defaultTopLeftRender = getRequiredControl(cropRect, "tl").render;
    const defaultMiddleTopRender = getRequiredControl(cropRect, "mt").render;

    configureCropRectControls(cropRect);

    for (const key of [
      "tl",
      "tr",
      "bl",
      "br",
      "mt",
      "mb",
      "ml",
      "mr",
    ] as const) {
      expect(getRequiredControl(cropRect, key).render).not.toBe(
        defaultTopLeftRender,
      );
    }
    expect(getRequiredControl(cropRect, "tl").render).toBe(
      getRequiredControl(cropRect, "br").render,
    );
    expect(getRequiredControl(cropRect, "mt").render).not.toBe(
      defaultMiddleTopRender,
    );
    expect(getRequiredControl(cropRect, "mtr").visible).toBe(true);
    expect(cropRect.isControlVisible("mtr")).toBe(false);
  });
});

describe("lockCropRectAspectRatio", () => {
  it("resize 결과가 이미지 밖으로 커져도 crop rect의 보이는 크기를 유지한다", () => {
    const cropRect = new fabric.Rect({
      left: 120,
      top: 80,
      width: 100,
      height: 80,
      scaleX: 2.2,
      scaleY: 1.5,
    });

    lockCropRectAspectRatio({
      cropRect,
      imageRect: { left: 0, top: 0, width: 200, height: 120 },
      ratio: null,
    });

    expect(cropRect.left).toBe(120);
    expect(cropRect.top).toBe(80);
    expect(cropRect.width).toBeCloseTo(220);
    expect(cropRect.height).toBe(120);
    expect(cropRect.scaleX).toBe(1);
    expect(cropRect.scaleY).toBe(1);
  });
});

describe("recenterCropForRatio", () => {
  it("선택한 고정 비율에 맞춰 crop rect를 이미지 경계 안에서 다시 맞춘다", () => {
    const cropRect = new fabric.Rect({
      left: 80,
      top: 40,
      width: 180,
      height: 120,
    });

    recenterCropForRatio({
      cropRect,
      imageRect: { left: 0, top: 0, width: 300, height: 200 },
      ratio: 1,
    });

    expect(cropRect.left).toBe(70);
    expect(cropRect.top).toBe(0);
    expect(cropRect.width).toBe(200);
    expect(cropRect.height).toBe(200);
    expect(cropRect.scaleX).toBe(1);
    expect(cropRect.scaleY).toBe(1);
  });

  it("자유 비율이면 현재 크기를 유지하되 이미지 경계보다 커지지 않게 한다", () => {
    const cropRect = new fabric.Rect({
      left: -20,
      top: 30,
      width: 500,
      height: 80,
    });

    recenterCropForRatio({
      cropRect,
      imageRect: { left: 10, top: 20, width: 200, height: 120 },
      ratio: null,
    });

    expect(cropRect.left).toBe(10);
    expect(cropRect.top).toBe(30);
    expect(cropRect.width).toBe(200);
    expect(cropRect.height).toBe(80);
  });
});

/**
 * RM-026 crop handle 시각/히트 분리 계약.
 * "보이는 핸들 visual" 과 "실제 pointer hit target" 이 다른 크기여야 한다는
 * 계약을 상수 수준에서 못 박는다. Fabric Control 적용은 TASK-02 에서 따로
 * 진행되지만, 그 전에 mouse hit ≥ visual, touch hit ≥ mouse hit, touch hit ≥ 44
 * 같은 invariant 가 회귀로 잡혀 있어야 RM-026 의 의미가 흐려지지 않는다.
 */
describe("crop handle hit target 계약", () => {
  it("hit size는 visual size보다 크다", () => {
    // 모바일 손가락 hit 정확도를 위해 hit 영역이 visual 보다 항상 커야 한다.
    expect(CROP_HANDLE_HIT_SIZE_PX).toBeGreaterThan(CROP_HANDLE_VISUAL_SIZE_PX);
  });

  it("mouse hit size는 모바일 터치 친화적 하한 이상이다", () => {
    // 데스크탑 mouse 기준이라도 모바일 viewport 에서 같은 cornerSize 가
    // hit 의 하한 역할을 하므로, 너무 작은 값으로 회귀하지 않도록 못 박는다.
    expect(CROP_HANDLE_HIT_SIZE_PX).toBeGreaterThanOrEqual(32);
  });

  it("touch hit size는 mouse hit size 이상이다", () => {
    // touchCornerSize 는 mouse cornerSize 보다 작거나 같아지면 의미가 없다.
    expect(CROP_HANDLE_TOUCH_HIT_SIZE_PX).toBeGreaterThanOrEqual(
      CROP_HANDLE_HIT_SIZE_PX,
    );
  });

  it("touch hit size는 HIG 권장 최소 터치 타깃 44px 이상이다", () => {
    // Apple HIG / Material 권장 최소값. 이 아래로 내려가면 모바일 사용자의
    // 핸들 hit 실패가 다시 생긴다.
    expect(CROP_HANDLE_TOUCH_HIT_SIZE_PX).toBeGreaterThanOrEqual(44);
  });

  it("getCropHandleHitBounds는 중심 좌표를 기준으로 한 hitSize 정사각형을 만든다", () => {
    // (100, 80) 중심에 36px hit size → (82, 62, 36, 36).
    expect(getCropHandleHitBounds(100, 80)).toEqual({
      left: 82,
      top: 62,
      width: 36,
      height: 36,
    });
  });

  it("getCropHandleHitBounds는 hitSize 인자가 0/음수여도 최소 1px 정사각형으로 보정한다", () => {
    // size 가 0/음수가 되면 hit test 가 무의미해지므로 helper 단계에서 1px 로
    // 끌어올린다. 좌표는 정수화하지 않고 그대로 둔다(중심 기준 floating left).
    expect(getCropHandleHitBounds(10, 20, 0)).toEqual({
      left: 9.5,
      top: 19.5,
      width: 1,
      height: 1,
    });
    expect(getCropHandleHitBounds(0, 0, -8)).toEqual({
      left: -0.5,
      top: -0.5,
      width: 1,
      height: 1,
    });
  });
});

/**
 * 200×100 이미지 안에 crop rect를 두고 키보드 조작 한 번을 적용한 bounds를 돌려준다.
 * 이미지 원점을 (10, 20)에 두어 좌표 원점과 이미지 경계를 혼동하면 드러나게 한다.
 */
function nudged(
  start: { left: number; top: number; width: number; height: number },
  nudge: Parameters<typeof nudgeCropRect>[0]["nudge"],
  ratio: number | null = null,
) {
  const cropRect = createCropRect(start);
  nudgeCropRect({
    cropRect,
    imageRect: { left: 10, top: 20, width: 200, height: 100 },
    nudge,
    ratio,
  });
  return getCropInnerBounds(cropRect);
}

describe("키보드 crop 조작", () => {
  const start = { left: 30, top: 40, width: 80, height: 40 };

  it("이동은 크기를 유지한 채 지정한 만큼 위치를 옮긴다", () => {
    expect(nudged(start, { kind: "move", dx: -1, dy: 10 })).toEqual({
      left: 29,
      top: 50,
      width: 80,
      height: 40,
    });
  });

  it("이동은 이미지 경계에서 멈춘다", () => {
    expect(nudged(start, { kind: "move", dx: -100, dy: 500 })).toEqual({
      left: 10,
      top: 80,
      width: 80,
      height: 40,
    });
  });

  it("크기 조절은 왼쪽 위 모서리를 고정한다", () => {
    expect(nudged(start, { kind: "resize", dx: 10, dy: -1 })).toEqual({
      left: 30,
      top: 40,
      width: 90,
      height: 39,
    });
  });

  it("크기 조절은 이미지 밖으로 커지거나 1px 아래로 줄지 않는다", () => {
    expect(nudged(start, { kind: "resize", dx: 500, dy: -500 })).toEqual({
      left: 30,
      top: 40,
      width: 180,
      height: 1,
    });
  });

  it.each([
    [{ kind: "resize", dx: 10, dy: 0 }, 90, 45],
    [{ kind: "resize", dx: 0, dy: -10 }, 60, 30],
    [{ kind: "resize", dx: 500, dy: 0 }, 160, 80],
  ] as const)(
    "고정 비율에서는 %j 조작에도 2:1을 유지하고 이미지 안에 머문다",
    (nudge, width, height) => {
      expect(nudged(start, nudge, 2)).toEqual({
        left: 30,
        top: 40,
        width,
        height,
      });
    },
  );

  it("마우스로 이미지 밖까지 끌어 둔 영역은 첫 조작에서 이미지 안으로 들어온다", () => {
    expect(
      nudged(
        { left: -50, top: 40, width: 80, height: 40 },
        { kind: "move", dx: -1, dy: 0 },
      ),
    ).toEqual({ left: 10, top: 40, width: 80, height: 40 });
  });
});
