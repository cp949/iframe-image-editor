/**
 * Chrome 75에 없는 런타임 API를 browserCompat polyfill 진입점이 보강하는지 검증한다.
 */

import { afterEach, describe, expect, it, vi } from "vitest";

const originalAllSettledDescriptor = Object.getOwnPropertyDescriptor(
  Promise,
  "allSettled",
);

afterEach(() => {
  if (originalAllSettledDescriptor) {
    Object.defineProperty(Promise, "allSettled", originalAllSettledDescriptor);
  }
  vi.resetModules();
});

describe("browserCompat 폴리필", () => {
  it("Promise.allSettled이 없는 환경에서는 해당 함수를 보강한다", async () => {
    Object.defineProperty(Promise, "allSettled", {
      configurable: true,
      value: undefined,
      writable: true,
    });

    await import("../../../src/browserCompat/polyfills");

    await expect(
      Promise.allSettled([Promise.resolve("완료"), Promise.reject("실패")]),
    ).resolves.toEqual([
      { status: "fulfilled", value: "완료" },
      { reason: "실패", status: "rejected" },
    ]);
  });
});
