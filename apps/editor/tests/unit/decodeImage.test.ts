/*
 * decodeImage가 decode() 지원 여부에 맞는 adapter를 골라 호출하는지 검증한다.
 * decode() 지원 환경(happy-dom 기본값, 현재 목표 baseline인 Chrome 75 포함)에서는
 * native 경로를, 미지원 환경(Firefox 67/68 등 — 향후 Firefox 지원 추가에 대비한
 * 시나리오)에서는 대체 경로를 타야 함을 deps 주입으로 확인한다. 각 adapter
 * 자체의 실제 동작(호출 순서, resolve/reject)은
 * tests/unit/browserCompat/imageDecode.test.ts가 담당한다.
 */

import { describe, expect, it, vi } from "vitest";
import { decodeImage, type DecodeImageDeps } from "../../src/image/decodeImage";

describe("decodeImage 분기 선택", () => {
  it("decode() 지원 환경에서는 native 경로만 호출한다", async () => {
    const decodeViaNativeApi = vi.fn(async () => undefined);
    const decodeViaLoadEvent = vi.fn(async () => undefined);
    const deps: DecodeImageDeps = {
      supportsImageDecode: () => true,
      decodeViaNativeApi,
      decodeViaLoadEvent,
    };

    const result = await decodeImage("blob:native", deps);

    expect(decodeViaNativeApi).toHaveBeenCalledTimes(1);
    expect(decodeViaNativeApi).toHaveBeenCalledWith(
      result.image,
      "blob:native",
    );
    expect(decodeViaLoadEvent).not.toHaveBeenCalled();
  });

  it("decode() 미지원 환경에서는 대체 경로만 호출한다", async () => {
    const decodeViaNativeApi = vi.fn(async () => undefined);
    const decodeViaLoadEvent = vi.fn(async () => undefined);
    const deps: DecodeImageDeps = {
      supportsImageDecode: () => false,
      decodeViaNativeApi,
      decodeViaLoadEvent,
    };

    const result = await decodeImage("blob:fallback", deps);

    expect(decodeViaLoadEvent).toHaveBeenCalledTimes(1);
    expect(decodeViaLoadEvent).toHaveBeenCalledWith(
      result.image,
      "blob:fallback",
    );
    expect(decodeViaNativeApi).not.toHaveBeenCalled();
  });
});

describe("decodeImage 기본 동작 (happy-dom 실제 환경)", () => {
  it("decode()가 있는 기본 환경에서는 deps 없이도 성공한다", async () => {
    const result = await decodeImage("data:image/png;base64,AA==");

    expect(result.image).toBeInstanceOf(HTMLImageElement);
  });
});
