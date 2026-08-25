import {
  isImagePipelineError,
  type PreparedImageSource,
} from "../image/imagePipeline";
import type { EditorErrorCode } from "../state/editorState";
import type { OrchestrationDeps } from "./editorProtocolOrchestrationTypes";
import {
  createNotApplicableError,
  type ProtocolWorkCoordinator,
} from "./protocolWorkCoordinator";

// updateImage 경로에서 reducer의 image/error, image/prepareFailed action에 dispatch 가능한
// 코드 부분집합. lifecycle union(EditorLifecycleErrorCode)에서 export_failed만 제외한다.
type UpdateImageErrorCode = Exclude<EditorErrorCode, "export_failed">;

type PendingUpdateImageLoad = {
  abortController: AbortController;
  generation: string;
  stalePromise: Promise<never>;
  token: symbol;
};

export type ProtocolImageLoader = {
  hasPendingLoad: () => boolean;
  invalidatePendingLoad: () => void;
  updateImage: (image?: string) => Promise<void>;
};

/**
 * pipeline ImagePipelineError의 code를 updateImage가 dispatch/protocol로 보낼 수 있는
 * 부분집합으로 좁힌다. unsupported_format은 현재 host에 노출 가능한 lifecycle code가 아니므로
 * image_decode_failed로 통일해 fallback 메시지를 함께 적용한다.
 */
function mapPipelineErrorToUpdateImageError(error: {
  code: string;
  message: string;
}): { code: UpdateImageErrorCode; message: string } {
  if (
    error.code === "image_decode_failed" ||
    error.code === "image_too_large"
  ) {
    return { code: error.code, message: error.message };
  }
  if (error.code === "invalid_image") {
    return {
      code: "image_decode_failed",
      message: "Image could not be decoded.",
    };
  }
  return {
    code: "image_decode_failed",
    message: "Image could not be decoded.",
  };
}

/**
 * updateImage의 pending load 식별자와 stale 판정을 관리한다.
 * createProtocolImageLoader가 pipeline/Fabric 흐름에만 집중하도록 token, generation,
 * stale promise, protocol loadKey 순서를 한곳에 모은다.
 */
function createPendingUpdateImageLoadState(work: ProtocolWorkCoordinator) {
  let currentLoadToken: symbol | null = null;
  let currentAbortController: AbortController | null = null;
  let currentGenerationWatchId: ReturnType<
    typeof globalThis.setInterval
  > | null = null;
  let rejectCurrentLoadAsStale: ((error: unknown) => void) | null = null;
  let localLoadKeySeq = 0;

  const createStaleError = () =>
    createNotApplicableError("Image request superseded", "updateImage");

  const clearCurrent = (): void => {
    currentLoadToken = null;
    currentAbortController = null;
    rejectCurrentLoadAsStale = null;
    if (currentGenerationWatchId !== null) {
      globalThis.clearInterval(currentGenerationWatchId);
      currentGenerationWatchId = null;
    }
  };

  const clearIfCurrent = (load: PendingUpdateImageLoad): void => {
    if (currentLoadToken !== load.token) {
      return;
    }
    clearCurrent();
  };

  const rejectCurrentAsStale = (): void => {
    currentAbortController?.abort();
    rejectCurrentLoadAsStale?.(createStaleError());
    clearCurrent();
  };

  const createStaleUpdateImageError = (load: PendingUpdateImageLoad) => {
    clearIfCurrent(load);
    return createStaleError();
  };

  const isCurrent = (load: PendingUpdateImageLoad): boolean =>
    currentLoadToken === load.token &&
    work.readGeneration() === load.generation;

  return {
    begin(): PendingUpdateImageLoad {
      rejectCurrentAsStale();
      const token = Symbol();
      const abortController = new AbortController();
      currentAbortController = abortController;
      currentLoadToken = token;
      const generation = work.readGeneration();
      const stalePromise = new Promise<never>((_, reject) => {
        rejectCurrentLoadAsStale = reject;
      });
      currentGenerationWatchId = globalThis.setInterval(() => {
        if (currentLoadToken !== token) return;
        if (work.readGeneration() === generation) return;
        rejectCurrentAsStale();
      }, 50);
      return {
        abortController,
        generation,
        stalePromise,
        token,
      };
    },

    finish(load: PendingUpdateImageLoad): void {
      clearIfCurrent(load);
    },

    hasPendingLoad(): boolean {
      return currentLoadToken !== null;
    },

    // 진행 중인 load가 있다면 abort + stale로 settle해 await가 영원히 hang되지 않게 한다.
    // clear (image undefined), 새 generation, 외부 무효화 모두 같은 의미이므로 한 함수로 통합한다.
    invalidate(): void {
      rejectCurrentAsStale();
    },

    nextLoadKey(): string {
      localLoadKeySeq += 1;
      return `protocol:${localLoadKeySeq}`;
    },

    rejectIfStale(load: PendingUpdateImageLoad): void {
      if (!isCurrent(load)) {
        throw createStaleUpdateImageError(load);
      }
    },
  };
}

/**
 * public updateImage command의 load 상태 머신을 만든다.
 * pipeline 준비, Fabric ready 대기, stale load 거부와 lifecycle error 전송을 이 경계에서 처리한다.
 * host가 await 이후 바로 export를 요청할 수 있도록 command 완료 시점은 Fabric 준비 완료까지 포함한다.
 */
export function createProtocolImageLoader(input: {
  deps: OrchestrationDeps;
  work: ProtocolWorkCoordinator;
}): ProtocolImageLoader {
  const { deps, work } = input;
  const pendingLoad = createPendingUpdateImageLoadState(work);

  // updateImage 경로의 lifecycle error factory.
  // pipeline에서 받은 code/message를 그대로 살리되, dispatch 가능한 code 부분집합만
  // 받도록 타입으로 강제한다(export_failed는 export/failed가 별도로 처리한다).
  const createUpdateImageError = (
    code: UpdateImageErrorCode,
    message: string,
  ) => ({
    code,
    message,
  });

  const throwUpdateImageError = (error: {
    code: UpdateImageErrorCode;
    message: string;
  }): never => {
    deps.protocolHandle.sendError({
      code: error.code,
      message: error.message,
      command: "updateImage",
    });
    throw {
      code: error.code,
      message: error.message,
      command: "updateImage",
    };
  };

  // protocol updateImage 입력 문자열을 pipeline adapter로 정규화한다.
  // stale token/generation guard와 lifecycle error notify 정책은 기존 흐름을 그대로 따른다.
  const preparePipelineImageForUpdate = async (input: {
    image: string;
    load: PendingUpdateImageLoad;
  }): Promise<PreparedImageSource> => {
    try {
      return await Promise.race([
        deps.prepareImageSource({
          kind: "dataUrl",
          source: "protocol",
          src: input.image,
          abortSignal: input.load.abortController.signal,
        }),
        input.load.stalePromise,
      ]);
    } catch (caught) {
      if (work.isNotApplicableError(caught)) {
        throw caught;
      }
      // 이미 다음 요청이 왔으므로 lifecycle 오류를 보내지 않는다
      pendingLoad.rejectIfStale(input.load);
      // string source 경로에서는 file 입력 전용 invalid_image를 public 표면에 노출하지 않는다.
      // image_decode_failed, image_too_large는 보존하고 나머지는 decode 실패로 통일한다.
      const error = isImagePipelineError(caught)
        ? mapPipelineErrorToUpdateImageError(caught)
        : createUpdateImageError(
            "image_decode_failed",
            "Image could not be decoded.",
          );
      deps.dispatch({
        type: "image/error",
        code: error.code,
        message: error.message,
      });
      pendingLoad.finish(input.load);
      return throwUpdateImageError(error);
    }
  };

  // pipeline 성공 결과에 protocol loadKey를 부여하고 image/loaded를 dispatch한다.
  // Fabric 이미지 준비 완료 대기 중에도 stale/generation 변경은 그대로 not_applicable 처리한다.
  const dispatchPreparedImageForUpdate = async (input: {
    load: PendingUpdateImageLoad;
    prepared: PreparedImageSource;
  }): Promise<void> => {
    pendingLoad.rejectIfStale(input.load);

    const previousImage = deps.getCurrentImage?.() ?? null;
    const previousCleanImage = deps.getCurrentCleanImage?.() ?? null;
    const previousDirty = deps.getCurrentDirty?.() ?? false;
    const loadKey = pendingLoad.nextLoadKey();
    // pipeline이 결정한 src/format/width/height와 정제된 SVG 분기에서 set되는 vectorSource를
    // 그대로 전달하고 protocol loadKey만 추가한다. spread 하지 않으면 SVG late
    // rasterize에서 export 직전 참조해야 하는 vectorSource가 reducer에 전달되지 못한다.
    deps.dispatch({
      type: "image/loaded",
      image: {
        ...input.prepared,
        loadKey,
      },
    });
    const isFabricReady = await Promise.race([
      deps.waitForImageReadyForExport?.(loadKey) ?? Promise.resolve(true),
      input.load.stalePromise,
    ]);
    pendingLoad.rejectIfStale(input.load);
    pendingLoad.finish(input.load);
    if (!isFabricReady) {
      // Fabric image 준비 실패는 pipeline reject가 아니라 캔버스 단계 실패다.
      // public command는 export 준비 실패를 host가 구분할 수 있도록 UI 파일 실패 문구와 다른 메시지를 쓴다.
      const error = createUpdateImageError(
        "image_decode_failed",
        "Image could not be prepared for export.",
      );
      deps.dispatch({
        type: "image/prepareFailed",
        code: error.code,
        message: error.message,
        previousImage,
        previousCleanImage,
        previousDirty,
      });
      throwUpdateImageError(error);
    }
    deps.dispatch({ type: "image/prepared", loadKey });
  };

  const updateImage = async (image?: string): Promise<void> => {
    if (image === undefined) {
      // 이미지 없이 호출하면 clear 경로로 처리한다.
      // 진행 중인 이전 load가 있으면 stale로 settle해 await가 영원히 hang되지 않게 한다.
      pendingLoad.invalidate();
      deps.dispatch({ type: "image/cleared" });
      return;
    }

    const load = pendingLoad.begin();
    deps.dispatch({ type: "image/loading" });

    const prepared = await preparePipelineImageForUpdate({
      image,
      load,
    });

    await dispatchPreparedImageForUpdate({
      load,
      prepared,
    });
  };

  return {
    hasPendingLoad: pendingLoad.hasPendingLoad,
    invalidatePendingLoad: pendingLoad.invalidate,
    updateImage,
  };
}
