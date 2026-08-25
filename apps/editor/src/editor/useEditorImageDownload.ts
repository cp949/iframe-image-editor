import { type RefObject, useCallback } from "react";
import type { FabricEditorHandle } from "../fabric/fabricTypes";
import type { EditorState } from "../state/editorState";
import type { ExportGuard } from "./exportGuard";
import { canStartExport, runGuardedExport } from "./runGuardedExport";

const DOWNLOAD_FAILURE_MESSAGE = "The edited image could not be downloaded.";

type ImageDownloadPayload = {
  filename: string;
  mimeType: "image/png" | "image/svg+xml";
  value: string;
};

type UseEditorImageDownloadInput = {
  canApply: boolean;
  downloadImage?: (payload: ImageDownloadPayload) => void;
  exportGuard: ExportGuard;
  fabricEditorRef: RefObject<FabricEditorHandle | null>;
  generationSeqRef: RefObject<number>;
  imageRequestSeqRef: RefObject<number>;
  isExporting: boolean;
  state: EditorState;
};

function createBlobFromDataUrl(payload: ImageDownloadPayload): Blob {
  const [header = "", body = ""] = payload.value.split(",", 2);
  const isBase64 = /;base64(?:;|$)/i.test(header);
  if (!isBase64) {
    return new Blob([decodeURIComponent(body)], { type: payload.mimeType });
  }
  const binary = atob(body);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return new Blob([bytes], { type: payload.mimeType });
}

function downloadImageWithAnchor(payload: ImageDownloadPayload) {
  const objectUrl = URL.createObjectURL(createBlobFromDataUrl(payload));
  const anchor = document.createElement("a");
  anchor.href = objectUrl;
  anchor.download = payload.filename;
  anchor.rel = "noopener";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 0);
}

export function useEditorImageDownload({
  canApply,
  downloadImage = downloadImageWithAnchor,
  exportGuard,
  fabricEditorRef,
  generationSeqRef,
  imageRequestSeqRef,
  isExporting,
  state,
}: UseEditorImageDownloadInput) {
  const requestDownloadFromUi = useCallback(async () => {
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

    // Export(Done)와 같은 generation/imageRequestSeq 스냅샷으로 staleness를 판정한다.
    // 다운로드 도중 새 이미지가 로드되면 이미 지나간 요청이므로 파일을 저장하지 않고 조용히 버린다 —
    // Export도 stale일 때 host/로컬 어디에도 알리지 않으므로 같은 규칙을 따른다.
    const generationSeq = generationSeqRef.current + 1;
    generationSeqRef.current = generationSeq;
    const imageRequestSeq = imageRequestSeqRef.current;
    const isStale = () =>
      generationSeqRef.current !== generationSeq ||
      imageRequestSeqRef.current !== imageRequestSeq;

    await runGuardedExport(
      exportGuard,
      async () => {
        try {
          const result = await fabricEditorRef.current?.exportPreferredResult({
            maxLength: state.imageMaxLength,
            mimeType: "image/png",
          });
          if (!result) throw new Error("Editor canvas is not ready.");
          if (isStale()) return null;
          const extension = result.mimeType === "image/svg+xml" ? "svg" : "png";
          downloadImage({
            filename: `iframe-image-editor-image.${extension}`,
            mimeType: result.mimeType,
            value: result.value,
          });
          return result;
        } catch (error) {
          // stale 판정은 실패 dispatch보다 먼저 걸러야 한다 — 그렇지 않으면
          // 이미 지나간 요청의 실패가 최신 상태를 덮어써 reducer error를 남긴다.
          if (isStale()) return null;
          throw error;
        }
      },
      DOWNLOAD_FAILURE_MESSAGE,
    );
  }, [
    canApply,
    downloadImage,
    exportGuard,
    fabricEditorRef,
    generationSeqRef,
    imageRequestSeqRef,
    isExporting,
    state,
  ]);

  return { requestDownloadFromUi };
}
