import { type RefObject, useCallback } from "react";
import type { FabricEditorHandle } from "../fabric/fabricTypes";
import type { EditorState } from "../state/editorState";
import type { ExportGuard } from "./exportGuard";
import {
  type ImageWorkCoordinator,
  runUnlessStale,
} from "./imageWorkCoordinator";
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
  imageWork: ImageWorkCoordinator;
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
  imageWork,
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

    // 다운로드 도중 새 이미지가 로드되면 지나간 요청이므로 저장하지 않고 조용히 버린다.
    const ticket = imageWork.observe();

    await runGuardedExport(
      exportGuard,
      () =>
        runUnlessStale(ticket, async () => {
          const result = await fabricEditorRef.current?.exportPreferredResult({
            maxLength: state.imageMaxLength,
            mimeType: "image/png",
          });
          if (!result) throw new Error("Editor canvas is not ready.");
          // 저장은 되돌릴 수 없으므로 호출 직전에 한 번 더 확인한다.
          if (ticket.isStale()) return null;
          const extension = result.mimeType === "image/svg+xml" ? "svg" : "png";
          downloadImage({
            filename: `iframe-image-editor-image.${extension}`,
            mimeType: result.mimeType,
            value: result.value,
          });
          return result;
        }),
      DOWNLOAD_FAILURE_MESSAGE,
    );
  }, [
    canApply,
    downloadImage,
    exportGuard,
    fabricEditorRef,
    imageWork,
    isExporting,
    state,
  ]);

  return { requestDownloadFromUi };
}
