/**
 * editor 이미지 준비 lifecycle helper가 loadKey 기준 stale guard와 fallback을 관리하는지 검증한다.
 * React hook 밖에서 순수 상태 전이를 고정해 useEditorImagePreparation의 책임을 좁힌다.
 */

import { describe, expect, it, vi } from "vitest";
import { createEditorImagePreparationLifecycle } from "../../src/editor/editorImagePreparationLifecycle";
import type { ImageRequest } from "../../src/state/editorState";

const previousImage = {
  format: "png",
  height: 80,
  loadKey: "previous",
  src: "data:image/png;base64,previous",
  width: 100,
} satisfies ImageRequest;

describe("editorImagePreparationLifecycle", () => {
  it("generation 무효화는 현재 loadKey와 pending ready와 fallback을 stale 처리하고 waiter를 false로 해소한다", async () => {
    const lifecycle = createEditorImagePreparationLifecycle();
    const firstWaiter = vi.fn();
    const secondWaiter = vi.fn();

    lifecycle.waitForImageReady("pending:1").then(firstWaiter);
    lifecycle.waitForImageReady("pending:2").then(secondWaiter);
    lifecycle.rememberFallback("fallback:1", {
      previousCleanImage: previousImage,
      previousDirty: true,
      previousImage,
    });

    lifecycle.invalidateGeneration("current:1");
    await Promise.resolve();

    expect(firstWaiter).toHaveBeenCalledWith(false);
    expect(secondWaiter).toHaveBeenCalledWith(false);
    expect(lifecycle.consumeInvalidated("current:1")).toBe(true);
    expect(lifecycle.consumeInvalidated("pending:1")).toBe(true);
    expect(lifecycle.consumeInvalidated("pending:2")).toBe(true);
    expect(lifecycle.resolveFabricImageLoadFailed("fallback:1")).toEqual({
      kind: "invalidated",
    });
    expect(lifecycle.consumeInvalidated("fallback:1")).toBe(false);
  });

  it("Fabric ready 성공은 waiter를 true로 해소하고 fallback을 제거한다", async () => {
    const lifecycle = createEditorImagePreparationLifecycle();
    const waiter = vi.fn();

    lifecycle.waitForImageReady("ui:1").then(waiter);
    lifecycle.rememberFallback("ui:1", {
      previousCleanImage: previousImage,
      previousDirty: false,
      previousImage,
    });

    expect(lifecycle.resolveFabricImageReady("ui:1")).toEqual({
      kind: "ready",
    });
    await Promise.resolve();

    expect(waiter).toHaveBeenCalledWith(true);
    expect(lifecycle.resolveFabricImageLoadFailed("ui:1")).toEqual({
      kind: "fallback",
      fallback: {
        previousCleanImage: null,
        previousDirty: false,
        previousImage: null,
      },
    });
  });
});
