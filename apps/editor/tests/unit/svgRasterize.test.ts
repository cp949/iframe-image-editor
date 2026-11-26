/*
 * SVG late rasterize helper의 입력 invariant와 실패 매핑을 검증한다.
 *
 * 실제 @cp949/web-image-util 호출 없이 deps로 processImage를 mock 주입해
 * helper가 목표 width/height/포맷을 정확히 그대로 라이브러리에 전달하는지,
 * 그리고 라이브러리 실패가 일반 Error로 다시 throw되는지를 확인한다.
 * 라이브러리 자체의 PNG 인코딩 품질은 RM-042 e2e 테스트가 담당한다.
 */

import { describe, expect, it, vi } from "vitest";
import { rasterizeSvgForOutput } from "../../src/image/svgRasterize";

/*
 * processImage 호출 chain을 흉내낸 stub을 만든다.
 * resize 호출 시 받은 config를 기록해 helper가 fit/width/height를 그대로 넘기는지 확인하고,
 * toDataURL 호출에 대해서는 지정한 dataURL 또는 reject로 응답하게 한다.
 */
function makeProcessImageStub(
  outcome:
    | { dataURL: string }
    | { reject: unknown }
    | { toDataURLThrows: unknown },
) {
  const calls = {
    sources: [] as unknown[],
    resizeConfigs: [] as unknown[],
    outputOptions: [] as unknown[],
  };

  const toDataURL = vi.fn(async (options?: unknown) => {
    calls.outputOptions.push(options);
    if ("reject" in outcome) {
      throw outcome.reject;
    }
    if ("toDataURLThrows" in outcome) {
      throw outcome.toDataURLThrows;
    }
    return {
      dataURL: outcome.dataURL,
      // ResultDataURL의 부가 메서드는 helper가 사용하지 않으므로 더미로 둔다.
      toCanvas: async () => ({}) as HTMLCanvasElement,
      toBlob: async () => new Blob(),
      toFile: async () => new File([], "x"),
      toElement: async () => ({}) as HTMLImageElement,
      toArrayBuffer: async () => new ArrayBuffer(0),
      toUint8Array: async () => new Uint8Array(),
    };
  });

  const resize = vi.fn((config: unknown) => {
    calls.resizeConfigs.push(config);
    return { toDataURL };
  });

  const processImage = vi.fn((source: unknown) => {
    calls.sources.push(source);
    return { resize };
  });

  return { processImage, calls, toDataURL, resize };
}

describe("rasterizeSvgForOutput", () => {
  it("입력 src를 processImage에 전달하고 fit:fill로 정확한 width/height를 강제한다", async () => {
    const stub = makeProcessImageStub({ dataURL: "data:image/png;base64,PNG" });

    const result = await rasterizeSvgForOutput(
      {
        src: "data:image/svg+xml;charset=utf-8,%3Csvg/%3E",
        width: 800,
        height: 600,
      },
      // helper 단위 테스트는 라이브러리 호출 없이 mock으로 대체한다.
      {
        processImage:
          stub.processImage as unknown as typeof import("@cp949/web-image-util").processImage,
      },
    );

    // SVG src를 그대로 라이브러리에 넘겨야 한다 (정제 책임은 svgPreprocess에 있음).
    expect(stub.calls.sources).toEqual([
      "data:image/svg+xml;charset=utf-8,%3Csvg/%3E",
    ]);
    // late rasterize는 호출자가 정한 출력 크기를 그대로 강제한다.
    expect(stub.calls.resizeConfigs).toEqual([
      { fit: "fill", width: 800, height: 600 },
    ]);
    // 출력 포맷은 항상 PNG로 고정.
    expect(stub.calls.outputOptions).toEqual([{ format: "png" }]);

    expect(result).toEqual({
      src: "data:image/png;base64,PNG",
      width: 800,
      height: 600,
      mimeType: "image/png",
    });
  });

  it("입력 width/height를 그대로 echo해 호출자의 region 크기 추적을 단순화한다", async () => {
    const stub = makeProcessImageStub({ dataURL: "data:image/png;base64,A" });

    const result = await rasterizeSvgForOutput(
      { src: "data:image/svg+xml;charset=utf-8,x", width: 13, height: 27 },
      {
        processImage:
          stub.processImage as unknown as typeof import("@cp949/web-image-util").processImage,
      },
    );

    // helper는 결과 width/height를 라이브러리에서 다시 측정하지 않고 입력값을 그대로 돌려준다.
    expect(result.width).toBe(13);
    expect(result.height).toBe(27);
    expect(result.mimeType).toBe("image/png");
  });

  it("processImage 단계 실패는 일반 Error로 다시 던진다", async () => {
    const original = new Error("library boom");
    const stub = makeProcessImageStub({ reject: original });

    let caught: unknown;
    try {
      await rasterizeSvgForOutput(
        { src: "data:image/svg+xml;charset=utf-8,x", width: 10, height: 10 },
        {
          processImage:
            stub.processImage as unknown as typeof import("@cp949/web-image-util").processImage,
        },
      );
    } catch (error) {
      caught = error;
    }

    // 호출자(TASK-03)는 export catch에서 일반 Error를 export_failed로 매핑한다.
    expect(caught).toBeInstanceOf(Error);
    expect((caught as Error).message).toBe(
      "SVG could not be rasterized for export.",
    );
    // 원본 에러는 cause로 보존돼 telemetry 추적이 가능해야 한다.
    expect((caught as Error).cause).toBe(original);
  });

  it("toDataURL 단계 실패도 동일한 일반 Error로 통일한다", async () => {
    const original = new Error("encode failed");
    const stub = makeProcessImageStub({ toDataURLThrows: original });

    let caught: unknown;
    try {
      await rasterizeSvgForOutput(
        { src: "data:image/svg+xml;charset=utf-8,x", width: 10, height: 10 },
        {
          processImage:
            stub.processImage as unknown as typeof import("@cp949/web-image-util").processImage,
        },
      );
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(Error);
    expect((caught as Error).message).toBe(
      "SVG could not be rasterized for export.",
    );
  });

  it("빈 dataURL을 받으면 export 실패로 거절해 깨진 결과가 호출자에게 흘러가지 않게 한다", async () => {
    const stub = makeProcessImageStub({ dataURL: "" });

    let caught: unknown;
    try {
      await rasterizeSvgForOutput(
        { src: "data:image/svg+xml;charset=utf-8,x", width: 10, height: 10 },
        {
          processImage:
            stub.processImage as unknown as typeof import("@cp949/web-image-util").processImage,
        },
      );
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(Error);
    expect((caught as Error).message).toBe(
      "SVG could not be rasterized for export.",
    );
  });
});
