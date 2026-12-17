import { createStateChangedPayload } from "../protocol/messages";
import type { EditorImageResult } from "../protocol/types";
import type { OrchestrationDeps } from "./editorProtocolOrchestrationTypes";
import type { ExportOutcome } from "./exportGuard";
import { runUnlessStale } from "./imageWorkCoordinator";
import type { ProtocolImageLoader } from "./protocolImageLoader";
import {
  createNotApplicableError,
  isNotApplicableError,
} from "./protocolNotApplicableError";

export type ProtocolExporter = {
  requestImageResult: () => Promise<EditorImageResult>;
};

/**
 * public requestImageResult command의 export 상태 머신을 만든다.
 * export 가능 여부, ExportGuard를 통한 재진입 방지, stateChanged 보정 notify와 실패 전파를 담당한다.
 */
export function createProtocolExporter(input: {
  deps: OrchestrationDeps;
  imageLoader: Pick<ProtocolImageLoader, "hasPendingLoad">;
}): ProtocolExporter {
  const { deps, imageLoader } = input;

  const createStaleExportError = () =>
    createNotApplicableError(
      "Export request superseded.",
      "requestImageResult",
    );

  const createExportFailedError = () => ({
    code: "export_failed" as const,
    message: "Export failed.",
  });

  const sendExportStateChanged = (isExporting: boolean): void => {
    const snapshot = deps.getSnapshot();
    deps.protocolHandle.sendStateChanged(
      createStateChangedPayload({
        ...snapshot,
        isExporting,
        canApply: isExporting ? false : snapshot.canApply,
        canCancelCrop: isExporting ? false : snapshot.canCancelCrop,
      }),
    );
  };

  const sendExportFailedStateChanged = (
    failure: ReturnType<typeof createExportFailedError>,
  ): void => {
    deps.protocolHandle.sendStateChanged(
      createStateChangedPayload({
        ...deps.getSnapshot(),
        isExporting: false,
        canApply: false,
        canCancelCrop: false,
        errorCode: failure.code,
      }),
    );
  };

  const throwExportFailedError = (
    failure: ReturnType<typeof createExportFailedError>,
  ): never => {
    deps.protocolHandle.sendError({
      code: failure.code,
      message: failure.message,
      command: "requestImageResult",
    });
    throw {
      code: failure.code,
      message: failure.message,
      command: "requestImageResult",
    };
  };

  const requestImageResult = async (): Promise<EditorImageResult> => {
    assertExportCanStart();
    const token = deps.exportGuard.tryBeginExport();
    const ticket = deps.imageWork.observe();
    sendExportStateChanged(true);

    let outcome: ExportOutcome | null = null;
    try {
      const result = await runUnlessStale(ticket, () =>
        deps.exportResult({
          maxLength: deps.getImageMaxLength(),
          mimeType: "image/png",
        }),
      );
      if (!result) throw createStaleExportError();
      outcome = { type: "succeeded" };
      sendExportStateChanged(false);
      return {
        value: result.value,
        width: result.width,
        height: result.height,
        mimeType: result.mimeType,
      };
    } catch (caught) {
      if (isNotApplicableError(caught)) {
        throw caught;
      }
      const failure = createExportFailedError();
      outcome = { type: "failed", message: failure.message };
      sendExportFailedStateChanged(failure);
      return throwExportFailedError(failure);
    } finally {
      deps.exportGuard.endExport(token, outcome);
    }
  };

  const assertExportCanStart = (): void => {
    if (imageLoader.hasPendingLoad()) {
      throw createNotApplicableError("Image is loading.", "requestImageResult");
    }

    if (deps.exportGuard.isInFlight()) {
      throw createNotApplicableError(
        "Editor is already exporting.",
        "requestImageResult",
      );
    }

    const snapshot = deps.getSnapshot();
    if (!snapshot.canApply) {
      const message = snapshot.isLoading
        ? "Image is loading."
        : snapshot.mode === "crop"
          ? "Cannot export while in crop mode."
          : "Editor is not ready to export.";
      throw createNotApplicableError(message, "requestImageResult");
    }

    const currentImage = deps.getCurrentImage?.();
    const currentImageReadyKey = currentImage?.loadKey ?? currentImage?.src;
    if (
      currentImageReadyKey &&
      deps.isImageReadyForExport?.(currentImageReadyKey) === false
    ) {
      throw createNotApplicableError("Image is loading.", "requestImageResult");
    }
  };

  return { requestImageResult };
}
