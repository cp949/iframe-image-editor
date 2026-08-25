import {
  type ChangeEvent,
  type Dispatch,
  type DragEvent,
  type SetStateAction,
  useCallback,
} from "react";

import { summarizeCommandError } from "./formatHostError";
import type { LastCommandOutcome } from "./hostShellTypes";
import { readLocalImageFile } from "./localImages/readLocalImageFile";
import type { LocalImageSource, LocalImageSummary } from "./localImages/types";
import type { HostCommandRunner } from "./useHostCommandRunner";
import type { ImageEditorControllerHandle } from "./useImageEditorController";

export type HostLocalImageInputOptions = {
  controller: ImageEditorControllerHandle["controller"];
  canRunCommand: boolean;
  runInFlightCommand: HostCommandRunner["runInFlightCommand"];
  clearCurrentInputContext: () => void;
  setLastCommand: Dispatch<SetStateAction<LastCommandOutcome | null>>;
  setLastLocalImage: Dispatch<SetStateAction<LocalImageSummary | null>>;
  setIsDraggingOver: Dispatch<SetStateAction<boolean>>;
  setLastDropNote: Dispatch<SetStateAction<string | null>>;
};

/**
 * local file picker와 drag-drop 입력을 updateImage command로 연결하는 handler 묶음을 만든다.
 * host-side guard 실패와 controller reject를 구분해 마지막 local image summary에 남긴다.
 */
export function useHostLocalImageInput({
  controller,
  canRunCommand,
  runInFlightCommand,
  clearCurrentInputContext,
  setLastCommand,
  setLastLocalImage,
  setIsDraggingOver,
  setLastDropNote,
}: HostLocalImageInputOptions) {
  const runLocalImageLoad = useCallback(
    async (file: File, source: LocalImageSource) => {
      if (!controller || !canRunCommand) return;

      let pendingLocalSummary: LocalImageSummary | null = null;
      const result = await runInFlightCommand(
        "updateImage",
        async () => {
          const localResult = await readLocalImageFile(file, source);
          if (localResult.kind === "ok") {
            pendingLocalSummary = localResult.summary;
            await controller.invoke("updateImage", [localResult.dataUrl]);
          }
          return localResult;
        },
        { beforeStart: clearCurrentInputContext },
      );

      if (result.status === "ok") {
        if (result.value.kind === "error") {
          setLastLocalImage(result.value.summary);
          setLastCommand({
            name: "updateImage",
            status: "error",
            message: result.value.summary.errorSummary,
            ts: Date.now(),
          });
          return;
        }
        setLastLocalImage(result.value.summary);
        setLastCommand({
          name: "updateImage",
          status: "ok",
          ts: Date.now(),
        });
        return;
      }

      const message = summarizeCommandError(result.error);
      const failedLocalSummary =
        pendingLocalSummary as LocalImageSummary | null;
      if (failedLocalSummary) {
        setLastLocalImage({
          ...failedLocalSummary,
          status: "error",
          errorSummary: message,
        });
      }
      setLastCommand({
        name: "updateImage",
        status: "error",
        message,
        ts: Date.now(),
      });
    },
    [
      controller,
      canRunCommand,
      runInFlightCommand,
      clearCurrentInputContext,
      setLastLocalImage,
      setLastCommand,
    ],
  );

  const handleLocalFileChange = useCallback(
    async (event: ChangeEvent<HTMLInputElement>) => {
      const file = event.target.files?.[0];
      // 같은 파일을 다시 선택해도 onChange가 다시 발생하도록 input 값을 즉시 비운다.
      event.target.value = "";
      if (!file) return;
      await runLocalImageLoad(file, "file-picker");
    },
    [runLocalImageLoad],
  );

  const handleDragEnter = useCallback(
    (event: DragEvent<HTMLElement>) => {
      event.preventDefault();
      event.stopPropagation();
      setIsDraggingOver(true);
    },
    [setIsDraggingOver],
  );

  const handleDragOver = useCallback(
    (event: DragEvent<HTMLElement>) => {
      event.preventDefault();
      event.stopPropagation();
      if (event.dataTransfer) {
        event.dataTransfer.dropEffect = "copy";
      }
      setIsDraggingOver(true);
    },
    [setIsDraggingOver],
  );

  const handleDragLeave = useCallback(
    (event: DragEvent<HTMLElement>) => {
      event.preventDefault();
      event.stopPropagation();
      setIsDraggingOver(false);
    },
    [setIsDraggingOver],
  );

  const handleDrop = useCallback(
    async (event: DragEvent<HTMLElement>) => {
      event.preventDefault();
      event.stopPropagation();
      setIsDraggingOver(false);
      if (!controller || !canRunCommand) return;

      const items = event.dataTransfer?.items ?? null;
      const files = event.dataTransfer?.files ?? null;
      const collectedFiles: File[] = [];
      if (items && items.length > 0) {
        for (let i = 0; i < items.length; i += 1) {
          const item = items[i];
          if (item && item.kind === "file") {
            const file = item.getAsFile();
            if (file) collectedFiles.push(file);
          }
        }
      } else if (files && files.length > 0) {
        for (let i = 0; i < files.length; i += 1) {
          const file = files[i];
          if (file) collectedFiles.push(file);
        }
      }

      if (collectedFiles.length === 0) {
        clearCurrentInputContext();
        setLastCommand(null);
        setLastDropNote(
          "drop에서 파일을 찾지 못해 editor로 보내지 않았다. 이미지 파일만 drop 가능하다.",
        );
        return;
      }

      const file = collectedFiles[0];
      if (!file) return;
      await runLocalImageLoad(file, "drag-drop");
      if (collectedFiles.length > 1) {
        setLastDropNote(
          `여러 파일이 한 번에 drop되어 첫 번째 파일만 editor로 보냈다 (총 ${collectedFiles.length}개).`,
        );
      }
    },
    [
      controller,
      canRunCommand,
      runLocalImageLoad,
      clearCurrentInputContext,
      setIsDraggingOver,
      setLastCommand,
      setLastDropNote,
    ],
  );

  return {
    handleLocalFileChange,
    handleDragEnter,
    handleDragOver,
    handleDragLeave,
    handleDrop,
  };
}
