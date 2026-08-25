/**
 * toolbar transform popover가 사용하는 숫자 정규화와 scale draft 계산 규칙을 검증한다.
 */

import { describe, expect, it } from "vitest";
import {
  createScaleDraft,
  getSliderValue,
  isSameScaleDraft,
  normalizeAngle,
  roundDisplayNumber,
} from "../../src/editor/toolbarTransformMath";
import type { FabricTransformSnapshot } from "../../src/fabric/fabricTypes";

const transform: FabricTransformSnapshot = {
  angle: 725,
  height: 50,
  naturalHeight: 50,
  naturalWidth: 100,
  scalePercent: 100,
  width: 100,
};

describe("toolbarTransformMath", () => {
  it("scale draft는 기준 자연 크기를 유지하면서 선택한 입력값에 맞춰 비율을 계산한다", () => {
    expect(createScaleDraft("width", "200", transform)).toEqual({
      height: 100,
      scalePercent: 200,
      width: 200,
    });
    expect(createScaleDraft("height", "25", transform)).toEqual({
      height: 25,
      scalePercent: 50,
      width: 50,
    });
    expect(createScaleDraft("percent", "125.5", transform)).toEqual({
      height: 62.75,
      scalePercent: 125.5,
      width: 125.5,
    });
  });

  it("유효하지 않은 scale 입력은 draft를 만들지 않는다", () => {
    expect(createScaleDraft("width", "0", transform)).toBeNull();
    expect(createScaleDraft("height", "-1", transform)).toBeNull();
    expect(createScaleDraft("percent", "abc", transform)).toBeNull();
  });

  it("각도와 slider 값은 toolbar 입력 표시에 맞게 정규화한다", () => {
    expect(roundDisplayNumber(10.126)).toBe(10.13);
    expect(normalizeAngle(370)).toBe(10);
    expect(normalizeAngle(-15)).toBe(345);
    expect(getSliderValue("370", 0)).toBe(10);
    expect(getSliderValue("bad", 725)).toBe(5);
    expect(getSliderValue("270", 0)).toBe(-90);
  });

  it("scale draft는 표시값 세 항목이 모두 같을 때만 같은 값으로 판단한다", () => {
    expect(
      isSameScaleDraft(
        { height: 50, scalePercent: 100, width: 100 },
        transform,
      ),
    ).toBe(true);
    expect(
      isSameScaleDraft(
        { height: 50, scalePercent: 100, width: 101 },
        transform,
      ),
    ).toBe(false);
    expect(
      isSameScaleDraft({ height: 50, scalePercent: 100, width: 100 }, null),
    ).toBe(false);
  });
});
