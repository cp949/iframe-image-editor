// standalone UI에서 사용하는 최종 이미지 export를 담당한다.
// public iframecall command export는 editorProtocolOrchestration이 맡고, 이 hook은 UI Done notify만 처리한다.

import { type RefObject, useCallback } from "react";
import type { FabricEditorHandle } from "../fabric/fabricTypes";
import type { EditorImageResult } from "../protocol/types";
import type { ImageEditorProtocolHandle } from "../protocol/useImageEditorProtocol";
import type { EditorState } from "../state/editorState";
import type { ExportGuard } from "./exportGuard";
import { canStartExport, runGuardedExport } from "./runGuardedExport";

const EXPORT_FAILURE_MESSAGE = "The edited image could not be generated.";

type UseEditorImageExportInput = {
  canApply: boolean;
  exportGuard: ExportGuard;
  fabricEditorRef: RefObject<FabricEditorHandle | null>;
  generationSeqRef: RefObject<number>;
  imageRequestSeqRef: RefObject<number>;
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
  generationSeqRef,
  imageRequestSeqRef,
  isExporting,
  protocolHandleRef,
  state,
}: UseEditorImageExportInput) {
  const requestEditorImageResultInternal =
    useCallback(async (): Promise<EditorImageResult | null> => {
      const generationSeq = generationSeqRef.current + 1;
      generationSeqRef.current = generationSeq;
      const imageRequestSeq = imageRequestSeqRef.current;
      const imageMaxLength = state.imageMaxLength;
      const isStale = () =>
        generationSeqRef.current !== generationSeq ||
        imageRequestSeqRef.current !== imageRequestSeq;

      try {
        return await runGuardedExport(
          exportGuard,
          async () => {
            try {
              // UI Done 경로도 host command와 동일한 preferred export 정책을 공유한다.
              // SVG로 표현 가능한 상태는 SVG, 그 외는 PNG로 fallback해 imageResult notify를 보낸다.
              const result =
                await fabricEditorRef.current?.exportPreferredResult({
                  maxLength: imageMaxLength,
                  mimeType: "image/png",
                });
              if (!result) throw new Error("Editor canvas is not ready.");
              if (isStale()) return null;
              return {
                value: result.value,
                width: result.width,
                height: result.height,
                mimeType: result.mimeType,
              };
            } catch (error) {
              // stale 판정은 runGuardedExport의 실패 처리(dispatch)에 닿기 전에
              // 여기서 걸러야 한다 — 그렇지 않으면 이미 지나간 요청의 실패가
              // 최신 상태를 덮어써 reducer error를 남긴다.
              if (isStale()) return null;
              throw error;
            }
          },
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
      generationSeqRef,
      imageRequestSeqRef,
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
