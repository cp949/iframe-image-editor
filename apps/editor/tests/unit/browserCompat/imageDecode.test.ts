/*
 * browserCompat/imageDecode의 브라우저 API 감지와 두 adapter의 실제 동작을 검증한다.
 * decode() 지원 여부 판단, native adapter의 호출 순서(src 대입 후 decode()),
 * 대체 adapter의 호출 순서(리스너를 먼저 걸고 src 대입)와 resolve/reject를 확인한다.
 * 이 adapter를 어느 시점에 선택하는지(오케스트레이션)는 decodeImage.test.ts가 담당한다.
 */

import { describe, expect, it, vi } from "vitest";
import {
  decodeViaLoadEvent,
  decodeViaNativeApi,
  supportsImageDecode,
} from "../../../src/browserCompat/imageDecode";

describe("supportsImageDecode", () => {
  it("decode가 함수면 지원한다고 판단한다", () => {
    expect(supportsImageDecode({ decode: () => Promise.resolve() })).toBe(true);
  });

  it("decode가 없으면(Firefox 67/68 등) 미지원으로 판단한다", () => {
    const noDecode = {} as unknown as Pick<HTMLImageElement, "decode">;
    expect(supportsImageDecode(noDecode)).toBe(false);
  });
});

describe("decodeViaNativeApi", () => {
  it("src를 먼저 대입한 뒤 decode()를 호출한다", async () => {
    const calls: string[] = [];
    const image = {
      set src(_value: string) {
        calls.push("src");
      },
      decode: vi.fn(async () => {
        calls.push("decode");
      }),
    } as unknown as HTMLImageElement;

    await decodeViaNativeApi(image, "blob:ok");

    expect(calls).toEqual(["src", "decode"]);
  });
});

/*
 * onload/onerror 호출 시점에 src 대입 상태를 함께 관찰하는 fixture다.
 * decodeViaLoadEvent가 "리스너를 먼저 걸고 나서 src를 대입"하는 순서를
 * 지키는지 직접 확인할 수 있게, src setter에서 그 시점의 onload를 기록한다.
 */
class OrderTrackingImage {
  onload: (() => void) | null = null;
  onerror: ((event: unknown) => void) | null = null;
  onloadWhenSrcAssigned: unknown = "src가 대입된 적 없음";
  #src = "";

  get src(): string {
    return this.#src;
  }

  set src(value: string) {
    this.onloadWhenSrcAssigned = this.onload;
    this.#src = value;
  }
}

describe("decodeViaLoadEvent", () => {
  it("리스너를 먼저 건 뒤 src를 대입하고, onload가 오면 resolve한다", async () => {
    const image = new OrderTrackingImage();

    const promise = decodeViaLoadEvent(
      image as unknown as HTMLImageElement,
      "blob:ok",
    );

    expect(image.onloadWhenSrcAssigned).toBeTypeOf("function");
    expect(image.src).toBe("blob:ok");

    image.onload?.();

    await expect(promise).resolves.toBeUndefined();
  });

  it("onerror가 발생하면 디코드 실패로 reject한다", async () => {
    const image = new OrderTrackingImage();

    const promise = decodeViaLoadEvent(
      image as unknown as HTMLImageElement,
      "blob:broken",
    );
    image.onerror?.(new Event("error"));

    await expect(promise).rejects.toThrow();
  });
});
