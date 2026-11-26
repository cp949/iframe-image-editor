/**
 * 편집 대상 이미지와 crop rect의 선택 프레임 시각 규칙을 검증한다.
 * 강조색, 터치 영역, 회전 핸들 제거, 작은 이미지의 변 핸들 숨김, crop 바깥 어둡게 처리를 고정한다.
 */
import * as fabric from "fabric";
import { describe, expect, it } from "vitest";
import {
  configureCropRectControls,
  createCropRect,
} from "../../src/fabric/fabricCropControls";
import {
  configureImageSelectionControls,
  EDITOR_ACCENT_COLOR,
} from "../../src/fabric/fabricSelectionControls";

/**
 * 선택 프레임 설정을 마친 이미지 대역을 만든다.
 * 크기만 바꿔 가며 핸들 표시 규칙을 확인할 때 사용한다.
 */
function createConfiguredObject(width: number, height: number) {
  const object = new fabric.Rect({ width, height, strokeWidth: 0 });
  configureImageSelectionControls(object);
  return object;
}

/**
 * 그리기 호출을 기록하는 2D context 대역을 만든다.
 * happy-dom에는 실제 canvas 렌더러가 없어, 색과 채우기 방식을 호출 순서로 관찰한다.
 */
function createRecordingContext() {
  const strokes: string[] = [];
  const fills: Array<{ style: string; rule: string | undefined }> = [];
  const state = { strokeStyle: "", fillStyle: "", lineWidth: 1 };
  const context = new Proxy(state as unknown as CanvasRenderingContext2D, {
    get(target, property) {
      if (property in state) return Reflect.get(target, property);
      if (property === "stroke" || property === "strokeRect") {
        return () => strokes.push(state.strokeStyle);
      }
      if (property === "fill") {
        return (rule?: string) =>
          fills.push({ style: state.fillStyle, rule: rule });
      }
      return () => undefined;
    },
  });
  return { context, fills, strokes };
}

describe("configureImageSelectionControls", () => {
  it("선택 테두리와 핸들에 에디터 강조색을 쓴다", () => {
    const object = createConfiguredObject(300, 300);

    expect(EDITOR_ACCENT_COLOR).toBe("#1677d2");
    expect(object.borderColor).toBe(EDITOR_ACCENT_COLOR);
    expect(object.cornerColor).toBe(EDITOR_ACCENT_COLOR);
  });

  it("터치 영역은 44px이고 마우스 영역은 20px이다", () => {
    const object = createConfiguredObject(300, 300);

    expect(object.touchCornerSize).toBe(44);
    expect(object.cornerSize).toBe(20);
  });

  it("회전 핸들은 숨기고 모서리와 변 핸들은 보여준다", () => {
    const object = createConfiguredObject(300, 300);

    expect(object.isControlVisible("mtr")).toBe(false);
    for (const key of ["tl", "tr", "bl", "br", "mt", "mb", "ml", "mr"]) {
      expect(object.isControlVisible(key)).toBe(true);
    }
  });

  it("화면상 너비가 88px보다 좁으면 위아래 변 핸들만 숨긴다", () => {
    const object = createConfiguredObject(87, 300);

    expect(object.isControlVisible("mt")).toBe(false);
    expect(object.isControlVisible("mb")).toBe(false);
    expect(object.isControlVisible("ml")).toBe(true);
    expect(object.isControlVisible("mr")).toBe(true);
    expect(object.isControlVisible("tl")).toBe(true);
  });

  it("화면상 높이가 88px보다 낮으면 좌우 변 핸들만 숨긴다", () => {
    const object = createConfiguredObject(300, 87);

    expect(object.isControlVisible("ml")).toBe(false);
    expect(object.isControlVisible("mr")).toBe(false);
    expect(object.isControlVisible("mt")).toBe(true);
  });

  it("변 핸들 표시 여부는 화면 배율을 반영한다", () => {
    const object = createConfiguredObject(30, 30);
    expect(object.isControlVisible("mt")).toBe(false);

    object.canvas = { getZoom: () => 4 } as unknown as fabric.Canvas;

    expect(object.isControlVisible("mt")).toBe(true);
    expect(object.isControlVisible("ml")).toBe(true);
  });

  it("선택 테두리는 흰 바탕선 위에 강조색 선을 겹쳐 그린다", () => {
    const object = createConfiguredObject(300, 300);
    const { context, strokes } = createRecordingContext();

    object.drawBorders(context, { scaleX: 1, scaleY: 1 } as never, {});

    expect(strokes).toEqual(["#ffffff", EDITOR_ACCENT_COLOR]);
  });
});

describe("crop rect 선택 프레임", () => {
  it("crop 테두리에 에디터 강조색을 쓴다", () => {
    const cropRect = createCropRect({
      left: 0,
      top: 0,
      width: 200,
      height: 200,
    });

    expect(cropRect.stroke).toBe(EDITOR_ACCENT_COLOR);
    expect(cropRect.borderColor).toBe(EDITOR_ACCENT_COLOR);
    expect(cropRect.cornerColor).toBe(EDITOR_ACCENT_COLOR);
  });

  it("crop 영역 바깥만 어둡게 칠한다", () => {
    const cropRect = createCropRect({
      left: 0,
      top: 0,
      width: 200,
      height: 200,
    });
    configureCropRectControls(cropRect);
    const { context, fills } = createRecordingContext();

    cropRect.drawBorders(context, { scaleX: 1, scaleY: 1 } as never, {});

    expect(fills).toEqual([{ style: "rgba(31,41,51,0.45)", rule: "evenodd" }]);
  });
});
