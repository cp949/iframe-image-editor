/**
 * 이미지 load와 export가 공유하는 작업 세대 판정을 검증한다.
 * 새 작업이 시작되거나 취소되면 이전 작업이 즉시 stale이 되어야 한다.
 */

import { describe, expect, it, vi } from "vitest";
import {
  createImageWorkCoordinator,
  runUnlessStale,
} from "../../src/editor/imageWorkCoordinator";

describe("이미지 작업 코디네이터", () => {
  it("invalidate하면 이전 ticket만 stale이 되고 abort 신호가 즉시 발생한다", () => {
    const work = createImageWorkCoordinator();
    const before = work.observe();
    const onAbort = vi.fn();
    before.signal.addEventListener("abort", onAbort);

    work.invalidate();
    const after = work.observe();

    expect(before.isStale()).toBe(true);
    expect(onAbort).toHaveBeenCalledTimes(1);
    expect(after.isStale()).toBe(false);
  });

  it("observe는 다른 작업을 stale로 만들지 않는다", () => {
    const work = createImageWorkCoordinator();
    const first = work.observe();
    work.observe();
    expect(first.isStale()).toBe(false);
  });

  it("loadKey 순번은 prefix가 달라도 겹치지 않는다", () => {
    const work = createImageWorkCoordinator();
    expect(work.nextLoadKey("ui")).toBe("ui:1");
    expect(work.nextLoadKey("protocol")).toBe("protocol:2");
  });

  it.each([
    ["성공", () => Promise.resolve("done")],
    ["실패", () => Promise.reject(new Error("boom"))],
  ])("stale이 된 작업의 %s 결과는 null로 버린다", async (_name, run) => {
    const work = createImageWorkCoordinator();
    const ticket = work.observe();
    const result = runUnlessStale(ticket, run);
    work.invalidate();
    await expect(result).resolves.toBeNull();
  });

  it("stale이 아니면 결과와 실패를 그대로 전달한다", async () => {
    const work = createImageWorkCoordinator();
    await expect(
      runUnlessStale(work.observe(), () => Promise.resolve("done")),
    ).resolves.toBe("done");
    await expect(
      runUnlessStale(work.observe(), () => Promise.reject(new Error("boom"))),
    ).rejects.toThrow("boom");
  });
});
