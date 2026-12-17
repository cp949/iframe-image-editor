// standalone UI에서 사용하는 최종 이미지 export를 담당한다.
// public iframecall command export는 editorProtocolOrchestration이 맡고, 이 hook은 UI Done notify만 처리한다.

import { type RefObject, useCallback } from "react";
import type { FabricEditorHandle } from "../fabric/fabricTypes";
import type { EditorImageResult } from "../protocol/types";
import type { ImageEditorProtocolHandle } from "../protocol/useImageEditorProtocol";
import type { EditorState } from "../state/editorState";
import type { ExportGuard } from "./exportGuard";
import {
  type ImageWorkCoordinator,
  runUnlessStale,
} from "./imageWorkCoordinator";
import { canStartExport, runGuardedExport } from "./runGuardedExport";

const EXPORT_FAILURE_MESSAGE = "The edited image could not be generated.";

type UseEditorImageExportInput = {
  canApply: boolean;
  exportGuard: ExportGuard;
  fabricEditorRef: RefObject<FabricEditorHandle | null>;
  imageWork: ImageWorkCoordinator;
  isExporting: boolean;
  protocolHandleRef: RefObject<ImageEditorProtocolHandle>;
  state: EditorState;
};

/**
 * UI Done 버튼이 사용하는 export 실행기를 만든다.
 * 성공 시 새 protocol notify로 결과 payload를 전송한다.
 */
export function useEditorImageExport({
  canApply,
  exportGuard,
  fabricEditorRef,
  imageWork,
  isExporting,
  protocolHandleRef,
  state,
}: UseEditorImageExportInput) {
  const requestEditorImageResultInternal =
    useCallback(async (): Promise<EditorImageResult | null> => {
      const ticket = imageWork.observe();
      const imageMaxLength = state.imageMaxLength;

      try {
        // stale 판정은 runGuardedExport의 실패 처리보다 안쪽에서 끝낸다.
        return await runGuardedExport(
          exportGuard,
          () =>
            runUnlessStale(ticket, async () => {
              // UI Done 경로도 host command와 동일한 preferred export 정책을 공유한다.
              // SVG로 표현 가능한 상태는 SVG, 그 외는 PNG로 fallback해 imageResult notify를 보낸다.
              const result =
                await fabricEditorRef.current?.exportPreferredResult({
                  maxLength: imageMaxLength,
                  mimeType: "image/png",
                });
              if (!result) throw new Error("Editor canvas is not ready.");
              return {
                value: result.value,
                width: result.width,
                height: result.height,
                mimeType: result.mimeType,
              };
            }),
          EXPORT_FAILURE_MESSAGE,
        );
      } catch {
        protocolHandleRef.current.sendError({
          code: "export_failed",
          message: EXPORT_FAILURE_MESSAGE,
        });
        return null;
      }
    }, [
      exportGuard,
      fabricEditorRef,
      imageWork,
      protocolHandleRef,
      state.imageMaxLength,
    ]);

  const sendImageResultNotification = useCallback(
    (result: EditorImageResult) => {
      protocolHandleRef.current.sendImageResult(result);
    },
    [protocolHandleRef],
  );

  const requestResultFromUi = useCallback(async () => {
    if (
      !canStartExport({
        canApply,
        exportGuard,
        fabricEditorRef,
        isExporting,
        state,
      })
    ) {
      return;
    }
    const result = await requestEditorImageResultInternal();
    if (!result) return;
    sendImageResultNotification(result);
  }, [
    canApply,
    exportGuard,
    fabricEditorRef,
    isExporting,
    sendImageResultNotification,
    state,
    requestEditorImageResultInternal,
  ]);

  return { requestResultFromUi };
}
