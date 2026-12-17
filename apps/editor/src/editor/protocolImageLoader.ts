/**
 * public updateImage command의 load 흐름을 담당한다.
 */
import {
  type ImageLoadError,
  mapUpdateImageError,
} from "../image/imageLoadError";
import type { PreparedImageSource } from "../image/imagePipeline";
import type { OrchestrationDeps } from "./editorProtocolOrchestrationTypes";
import type { ImageWorkTicket } from "./imageWorkCoordinator";
import { createNotApplicableError } from "./protocolNotApplicableError";

export type ProtocolImageLoader = {
  hasPendingLoad: () => boolean;
  updateImage: (image?: string) => Promise<void>;
};

type PendingUpdateImageLoad = {
  ticket: ImageWorkTicket;

  // 대체되는 즉시 reject된다. 끝나지 않는 await와 race해 command가 hang되지 않게 한다.
  stale: Promise<never>;
};

/** 대체된 updateImage를 host에 알리는 오류를 만든다. */
const createStaleError = () =>
  createNotApplicableError("Image request superseded", "updateImage");

/** 현재 작업 세대에 묶인 pending load를 만든다. */
function createPendingLoad(ticket: ImageWorkTicket): PendingUpdateImageLoad {
  const stale = new Promise<never>((_, reject) => {
    ticket.signal.addEventListener("abort", () => reject(createStaleError()), {
      once: true,
    });
  });
  // load가 끝난 뒤의 invalidate는 기다리는 곳이 없으므로 여기서 소비한다.
  stale.catch(() => {});
  return { ticket, stale };
}

/** 대체된 load면 이후 dispatch를 하지 않도록 끊는다. */
function rejectIfStale(load: PendingUpdateImageLoad): void {
  if (load.ticket.isStale()) throw createStaleError();
}

/**
 * public updateImage command의 load 상태 머신을 만든다.
 * pipeline 준비, Fabric ready 대기, stale load 거부와 lifecycle error 전송을 이 경계에서 처리한다.
 * host가 await 이후 바로 export를 요청할 수 있도록 command 완료 시점은 Fabric 준비 완료까지 포함한다.
 */
export function createProtocolImageLoader(
  deps: OrchestrationDeps,
): ProtocolImageLoader {
  let pendingLoad: PendingUpdateImageLoad | null = null;

  const finish = (load: PendingUpdateImageLoad): void => {
    if (pendingLoad === load) pendingLoad = null;
  };

  const throwUpdateImageError = (error: ImageLoadError): never => {
    deps.protocolHandle.sendError({ ...error, command: "updateImage" });
    throw { ...error, command: "updateImage" };
  };

  // protocol updateImage 입력 문자열을 pipeline adapter로 정규화한다.
  const preparePipelineImageForUpdate = async (
    image: string,
    load: PendingUpdateImageLoad,
  ): Promise<PreparedImageSource> => {
    try {
      return await Promise.race([
        deps.prepareImageSource({
          kind: "dataUrl",
          source: "protocol",
          src: image,
          abortSignal: load.ticket.signal,
        }),
        load.stale,
      ]);
    } catch (caught) {
      // 이미 다음 요청이 왔으면 lifecycle 오류를 보내지 않는다.
      rejectIfStale(load);
      const error = mapUpdateImageError(caught);
      deps.dispatch({ type: "image/error", ...error });
      finish(load);
      return throwUpdateImageError(error);
    }
  };

  // pipeline 성공 결과에 protocol loadKey를 부여하고 image/loaded를 dispatch한다.
  // Fabric 이미지 준비 완료 대기 중에 대체되면 not_applicable 처리한다.
  const dispatchPreparedImageForUpdate = async (
    prepared: PreparedImageSource,
    load: PendingUpdateImageLoad,
  ): Promise<void> => {
    rejectIfStale(load);

    const previousImage = deps.getCurrentImage?.() ?? null;
    const previousCleanImage = deps.getCurrentCleanImage?.() ?? null;
    const previousDirty = deps.getCurrentDirty?.() ?? false;
    const loadKey = deps.imageWork.nextLoadKey("protocol");
    // vectorSource까지 reducer에 전달해야 SVG late rasterize export가 동작하므로 spread 한다.
    deps.dispatch({ type: "image/loaded", image: { ...prepared, loadKey } });
    const isFabricReady = await Promise.race([
      deps.waitForImageReadyForExport?.(loadKey) ?? Promise.resolve(true),
      load.stale,
    ]);
    rejectIfStale(load);
    finish(load);
    if (!isFabricReady) {
      // Fabric image 준비 실패는 pipeline reject가 아니라 캔버스 단계 실패다.
      // host가 export 준비 실패를 구분할 수 있도록 UI 파일 실패 문구와 다른 메시지를 쓴다.
      const error: ImageLoadError = {
        code: "image_decode_failed",
        message: "Image could not be prepared for export.",
      };
      deps.dispatch({
        type: "image/prepareFailed",
        ...error,
        previousImage,
        previousCleanImage,
        previousDirty,
      });
      throwUpdateImageError(error);
    }
    deps.dispatch({ type: "image/prepared", loadKey });
  };

  // host가 await 직후 export할 수 있도록 command 완료는 Fabric 준비 완료까지 포함한다.
  const updateImage = async (image?: string): Promise<void> => {
    if (image === undefined) {
      // 이미지 없이 호출하면 clear 경로로 처리한다.
      deps.dispatch({ type: "image/cleared" });
      return;
    }

    const load = createPendingLoad(deps.imageWork.observe());
    pendingLoad = load;
    deps.dispatch({ type: "image/loading" });

    const prepared = await preparePipelineImageForUpdate(image, load);
    await dispatchPreparedImageForUpdate(prepared, load);
  };

  return {
    hasPendingLoad: () => pendingLoad !== null && !pendingLoad.ticket.isStale(),
    updateImage,
  };
}
