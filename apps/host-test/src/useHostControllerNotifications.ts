import { type Dispatch, type SetStateAction, useEffect } from "react";

import {
  type FormattedErrorEntry,
  summarizeErrorPayload,
} from "./formatHostError";
import { toImageResultEntry } from "./hostShellMapping";
import type {
  ImageResultEntry,
  InFlightCommand,
  LastCommandOutcome,
  LastFixtureSnapshot,
} from "./hostShellTypes";
import type { LocalImageSummary } from "./localImages/types";
import type { EditorStateChangedPayload } from "./imageEditorProtocol";
import type { ImageEditorControllerHandle } from "./useImageEditorController";

export type HostControllerNotificationOptions = {
  controller: ImageEditorControllerHandle["controller"];
  loadEditorIframe: ImageEditorControllerHandle["loadEditorIframe"];
  setEditorState: Dispatch<SetStateAction<EditorStateChangedPayload | null>>;
  setLastCommand: Dispatch<SetStateAction<LastCommandOutcome | null>>;
  setLastError: Dispatch<SetStateAction<FormattedErrorEntry | null>>;
  setLastCancelTs: Dispatch<SetStateAction<number | null>>;
  setInFlightCommand: Dispatch<SetStateAction<InFlightCommand | null>>;
  setLastImageResult: Dispatch<SetStateAction<ImageResultEntry | null>>;
  setLastFixture: Dispatch<SetStateAction<LastFixtureSnapshot | null>>;
  setLastLocalImage: Dispatch<SetStateAction<LocalImageSummary | null>>;
  setIsDraggingOver: Dispatch<SetStateAction<boolean>>;
  setLastDropNote: Dispatch<SetStateAction<string | null>>;
};

/**
 * controller notification을 host shell 상태로 반영하고 iframe navigation 시작 시점을 조율한다.
 * controller가 교체되면 이전 구독을 해제하고, 종료된 controller의 마지막 snapshot을 비운다.
 */
export function useHostControllerNotifications({
  controller,
  loadEditorIframe,
  setEditorState,
  setLastCommand,
  setLastError,
  setLastCancelTs,
  setInFlightCommand,
  setLastImageResult,
  setLastFixture,
  setLastLocalImage,
  setIsDraggingOver,
  setLastDropNote,
}: HostControllerNotificationOptions) {
  useEffect(() => {
    if (!controller) return;

    const unsubscribeStateChanged = controller.onNotificationFromIframe(
      "stateChanged",
      (payload) => {
        setEditorState(payload);
      },
    );
    const unsubscribeError = controller.onNotificationFromIframe(
      "error",
      (payload) => {
        setLastError(summarizeErrorPayload(payload));
      },
    );
    const unsubscribeCancel = controller.onNotificationFromIframe(
      "cancel",
      () => {
        setLastCancelTs(Date.now());
      },
    );
    const unsubscribeImageResult = controller.onNotificationFromIframe(
      "imageResult",
      (payload) => {
        setLastImageResult(toImageResultEntry(payload, "notification"));
      },
    );

    loadEditorIframe();

    return () => {
      unsubscribeStateChanged();
      unsubscribeError();
      unsubscribeCancel();
      unsubscribeImageResult();
      setEditorState(null);
      setLastCommand(null);
      setLastError(null);
      setLastCancelTs(null);
      setInFlightCommand(null);
      setLastImageResult(null);
      setLastFixture(null);
      setLastLocalImage(null);
      setIsDraggingOver(false);
      setLastDropNote(null);
    };
  }, [
    controller,
    loadEditorIframe,
    setEditorState,
    setLastCommand,
    setLastError,
    setLastCancelTs,
    setInFlightCommand,
    setLastImageResult,
    setLastFixture,
    setLastLocalImage,
    setIsDraggingOver,
    setLastDropNote,
  ]);
}
