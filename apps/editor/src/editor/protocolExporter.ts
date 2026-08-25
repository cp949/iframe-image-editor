import { createStateChangedPayload } from "../protocol/messages";
import type { EditorImageResult } from "../protocol/types";
import type { OrchestrationDeps } from "./editorProtocolOrchestrationTypes";
import type { ExportOutcome } from "./exportGuard";
import type { ProtocolImageLoader } from "./protocolImageLoader";
import type { ProtocolWorkCoordinator } from "./protocolWorkCoordinator";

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
  work: ProtocolWorkCoordinator;
}): ProtocolExporter {
  const { deps, imageLoader, work } = input;

  const createStaleExportError = () =>
    work.createNotApplicableError(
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
    const generation = work.readGeneration();
    sendExportStateChanged(true);

    let outcome: ExportOutcome | null = null;
    try {
      const result = await deps.exportResult({
        maxLength: deps.getImageMaxLength(),
        mimeType: "image/png",
      });
      if (work.readGeneration() !== generation) {
        throw createStaleExportError();
      }
      outcome = { type: "succeeded" };
      sendExportStateChanged(false);
      return {
        value: result.value,
        width: result.width,
        height: result.height,
        mimeType: result.mimeType,
      };
    } catch (caught) {
      if (work.isNotApplicableError(caught)) {
        throw caught;
      }
      if (work.readGeneration() !== generation) {
        throw createStaleExportError();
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
      throw work.createNotApplicableError(
        "Image is loading.",
        "requestImageResult",
      );
    }

    if (deps.exportGuard.isInFlight()) {
      throw work.createNotApplicableError(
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
      throw work.createNotApplicableError(message, "requestImageResult");
    }

    const currentImage = deps.getCurrentImage?.();
    const currentImageReadyKey = currentImage?.loadKey ?? currentImage?.src;
    if (
      currentImageReadyKey &&
      deps.isImageReadyForExport?.(currentImageReadyKey) === false
    ) {
      throw work.createNotApplicableError(
        "Image is loading.",
        "requestImageResult",
      );
    }
  };

  return { requestImageResult };
}
