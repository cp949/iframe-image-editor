import { type Dispatch, type SetStateAction, useCallback } from "react";

import { findFixtureById } from "./fixtures/catalog";
import { resolveFixtureImage } from "./fixtures/resolveFixtureImage";
import { summarizeCommandError } from "./formatHostError";
import { toFixtureContext } from "./hostShellMapping";
import type { LastCommandOutcome, LastFixtureSnapshot } from "./hostShellTypes";
import type { HostCommandRunner } from "./useHostCommandRunner";
import type { ImageEditorControllerHandle } from "./useImageEditorController";

export type HostFixtureCommandsOptions = {
  controller: ImageEditorControllerHandle["controller"];
  canRunCommand: boolean;
  selectedFixtureId: string;
  runInFlightCommand: HostCommandRunner["runInFlightCommand"];
  clearCurrentInputContext: () => void;
  setLastCommand: Dispatch<SetStateAction<LastCommandOutcome | null>>;
  setLastFixture: Dispatch<SetStateAction<LastFixtureSnapshot | null>>;
};

/**
 * fixture catalog 입력을 editor updateImage command로 전달하는 handler를 만든다.
 * 성공/실패 모두 fixture context를 보존해 command 패널과 fixture 패널이 같은 입력을 가리키게 한다.
 */
export function useHostFixtureCommands({
  controller,
  canRunCommand,
  selectedFixtureId,
  runInFlightCommand,
  clearCurrentInputContext,
  setLastCommand,
  setLastFixture,
}: HostFixtureCommandsOptions) {
  const handleLoadFixture = useCallback(async () => {
    if (!controller || !canRunCommand) return;
    const fixtureEntry = findFixtureById(selectedFixtureId);
    if (!fixtureEntry) return;

    // 호출 시점에 fixture context를 고정해 성공/실패 패널이 같은 라벨을 보게 한다.
    const fixtureContext = toFixtureContext(fixtureEntry);

    const result = await runInFlightCommand(
      "updateImage",
      async () => {
        const image = await resolveFixtureImage(fixtureEntry);
        await controller.invoke("updateImage", [image]);
      },
      { beforeStart: clearCurrentInputContext },
    );

    if (result.status === "ok") {
      const ts = Date.now();
      setLastCommand({
        name: "updateImage",
        status: "ok",
        ts,
        fixture: fixtureContext,
      });
      setLastFixture({
        ...fixtureContext,
        ts,
        status: "ok",
      });
      return;
    }

    const message = summarizeCommandError(result.error);
    const ts = Date.now();
    setLastCommand({
      name: "updateImage",
      status: "error",
      message,
      ts,
      fixture: fixtureContext,
    });
    setLastFixture({
      ...fixtureContext,
      ts,
      status: "error",
      errorSummary: message,
    });
  }, [
    controller,
    canRunCommand,
    selectedFixtureId,
    runInFlightCommand,
    clearCurrentInputContext,
    setLastCommand,
    setLastFixture,
  ]);

  return { handleLoadFixture };
}
