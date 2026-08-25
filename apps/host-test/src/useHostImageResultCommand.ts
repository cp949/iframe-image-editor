import { type Dispatch, type SetStateAction, useCallback } from "react";

import {
  summarizeCommandError,
  summarizeErrorPayload,
} from "./formatHostError";
import { deriveImageResultInputContexts } from "./hostShellCapabilities";
import { toImageResultEntry } from "./hostShellMapping";
import type {
  ImageResultEntry,
  LastCommandOutcome,
  LastFixtureSnapshot,
} from "./hostShellTypes";
import type { LocalImageSummary } from "./localImages/types";
import type { HostCommandRunner } from "./useHostCommandRunner";
import type { ImageEditorControllerHandle } from "./useImageEditorController";

export type HostImageResultCommandOptions = {
  controller: ImageEditorControllerHandle["controller"];
  canApply: boolean;
  lastFixture: LastFixtureSnapshot | null;
  lastLocalImage: LocalImageSummary | null;
  runInFlightCommand: HostCommandRunner["runInFlightCommand"];
  setLastImageResult: Dispatch<SetStateAction<ImageResultEntry | null>>;
  setLastCommand: Dispatch<SetStateAction<LastCommandOutcome | null>>;
};

/**
 * 외부 Apply 버튼이 호출하는 requestImageResult command handler를 만든다.
 * response 결과에는 직전 성공 입력 컨텍스트를 붙이고, 오류도 같은 패널 entry로 요약한다.
 */
export function useHostImageResultCommand({
  controller,
  canApply,
  lastFixture,
  lastLocalImage,
  runInFlightCommand,
  setLastImageResult,
  setLastCommand,
}: HostImageResultCommandOptions) {
  const handleRequestImageResult = useCallback(async () => {
    if (!controller || !canApply) return;
    const {
      fixtureContext: fixtureContextForResult,
      localContext: localContextForResult,
    } = deriveImageResultInputContexts(lastFixture, lastLocalImage);
    const result = await runInFlightCommand("requestImageResult", () =>
      controller.invoke("requestImageResult", []),
    );

    if (result.status === "ok") {
      setLastImageResult(
        toImageResultEntry(result.value, "response", {
          fixtureContext: fixtureContextForResult,
          localContext: localContextForResult,
        }),
      );
      setLastCommand({
        name: "requestImageResult",
        status: "ok",
        ts: Date.now(),
        fixture: fixtureContextForResult,
      });
      return;
    }

    const summary = summarizeErrorPayload(result.error);
    const ts = Date.now();
    setLastImageResult({
      source: "response",
      kind: "error",
      error: summary,
      ts,
      fixtureContext: fixtureContextForResult,
      localContext: localContextForResult,
    });
    setLastCommand({
      name: "requestImageResult",
      status: "error",
      message: summarizeCommandError(result.error),
      ts,
      fixture: fixtureContextForResult,
    });
  }, [
    controller,
    canApply,
    lastFixture,
    lastLocalImage,
    runInFlightCommand,
    setLastImageResult,
    setLastCommand,
  ]);

  return { handleRequestImageResult };
}
