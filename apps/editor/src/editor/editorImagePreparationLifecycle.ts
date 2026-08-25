/**
 * 이미지 준비 lifecycle의 비동기 대기자와 fallback 상태 전이를 관리한다.
 * React hook은 외부 의존성 연결만 맡고, loadKey 기반 stale 판정은 이 모듈에 모은다.
 */

import type { ImageRequest } from "../state/editorState";

/**
 * 새 이미지가 Fabric 준비 단계에서 실패했을 때 되돌릴 이전 이미지 상태.
 */
export type ImagePrepareFallback = {
  /** 복구할 이전 편집 이미지 */
  previousImage: ImageRequest | null;

  /** dirty 판정 기준이 되는 이전 clean image */
  previousCleanImage: ImageRequest | null;

  /** 이전 편집 상태의 dirty 여부 */
  previousDirty: boolean;
};

type FabricImageReadyResult = { kind: "invalidated" } | { kind: "ready" };

type FabricImageLoadFailedResult =
  | { kind: "invalidated" }
  | { kind: "waiting" }
  | { kind: "fallback"; fallback: ImagePrepareFallback };

const EMPTY_PREPARE_FALLBACK: ImagePrepareFallback = {
  previousCleanImage: null,
  previousDirty: false,
  previousImage: null,
};

/**
 * 이미지 준비 lifecycle의 loadKey 기반 stale guard와 fallback 상태를 관리한다.
 * React ref와 reducer dispatch는 hook에 남기고, pending waiter와 fallback 전이만 이 객체가 맡는다.
 */
export function createEditorImagePreparationLifecycle() {
  const fabricReadyResolvers = new Map<string, (isReady: boolean) => void>();
  const invalidatedLoadKeys = new Set<string>();
  const imagePrepareFallbacks = new Map<string, ImagePrepareFallback>();

  const invalidateLoadKey = (loadKey: string | null | undefined) => {
    if (loadKey) invalidatedLoadKeys.add(loadKey);
  };

  const consumeInvalidated = (loadKey: string): boolean =>
    invalidatedLoadKeys.delete(loadKey);

  const invalidateGeneration = (currentLoadKey: string | null | undefined) => {
    invalidateLoadKey(currentLoadKey);
    for (const loadKey of fabricReadyResolvers.keys()) {
      invalidatedLoadKeys.add(loadKey);
    }
    for (const loadKey of imagePrepareFallbacks.keys()) {
      invalidatedLoadKeys.add(loadKey);
    }
    for (const resolve of fabricReadyResolvers.values()) {
      resolve(false);
    }
    fabricReadyResolvers.clear();
    imagePrepareFallbacks.clear();
  };

  const waitForImageReady = (loadKey: string) => {
    fabricReadyResolvers.get(loadKey)?.(false);
    return new Promise<boolean>((resolve) => {
      fabricReadyResolvers.set(loadKey, resolve);
    });
  };

  const rememberFallback = (
    loadKey: string,
    fallback: ImagePrepareFallback,
  ) => {
    imagePrepareFallbacks.set(loadKey, fallback);
    invalidatedLoadKeys.delete(loadKey);
  };

  const resolveFabricImageReady = (loadKey: string): FabricImageReadyResult => {
    if (consumeInvalidated(loadKey)) return { kind: "invalidated" };
    fabricReadyResolvers.get(loadKey)?.(true);
    fabricReadyResolvers.delete(loadKey);
    imagePrepareFallbacks.delete(loadKey);
    return { kind: "ready" };
  };

  const resolveFabricImageLoadFailed = (
    loadKey: string,
  ): FabricImageLoadFailedResult => {
    if (consumeInvalidated(loadKey)) return { kind: "invalidated" };
    const waiter = fabricReadyResolvers.get(loadKey);
    if (waiter) {
      waiter(false);
      fabricReadyResolvers.delete(loadKey);
      return { kind: "waiting" };
    }
    const fallback =
      imagePrepareFallbacks.get(loadKey) ?? EMPTY_PREPARE_FALLBACK;
    imagePrepareFallbacks.delete(loadKey);
    return { kind: "fallback", fallback };
  };

  return {
    consumeInvalidated,
    invalidateGeneration,
    invalidateLoadKey,
    rememberFallback,
    resolveFabricImageLoadFailed,
    resolveFabricImageReady,
    waitForImageReady,
  };
}
