/**
 * Fabric canvas 위에 얹는 DOM overlay 위치 계산을 검증한다.
 */
import { describe, expect, it } from "vitest";
import { getCropSizeOverlayPosition } from "../../src/fabric/fabricOverlay";

describe("getCropSizeOverlayPosition", () => {
  it("crop rect 위쪽 공간이 충분하면 상단 중앙 위에 배치한다", () => {
    expect(
      getCropSizeOverlayPosition({
        cropRect: { left: 100, top: 80, width: 120, height: 90 },
        viewport: { width: 500, height: 400 },
      }),
    ).toEqual({ left: 160, top: 56 });
  });

  it("crop rect 위쪽 공간이 부족하면 rect 내부 상단으로 내린다", () => {
    expect(
      getCropSizeOverlayPosition({
        cropRect: { left: 100, top: 20, width: 120, height: 90 },
        viewport: { width: 500, height: 400 },
      }),
    ).toEqual({ left: 160, top: 28 });
  });

  it("overlay 중심은 viewport 좌우 안전 여백 안으로 제한한다", () => {
    expect(
      getCropSizeOverlayPosition({
        cropRect: { left: 0, top: 80, width: 20, height: 90 },
        viewport: { width: 200, height: 400 },
      }),
    ).toEqual({ left: 68, top: 56 });

    expect(
      getCropSizeOverlayPosition({
        cropRect: { left: 180, top: 80, width: 20, height: 90 },
        viewport: { width: 200, height: 400 },
      }),
    ).toEqual({ left: 132, top: 56 });
  });
});
