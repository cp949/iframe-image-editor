import {
  type Dispatch,
  type SetStateAction,
  useCallback,
  useState,
} from "react";

import type { InFlightCommand } from "./hostShellTypes";

export type InFlightExecutionResult<T> =
  | { status: "ok"; value: T }
  | { status: "error"; error: unknown };

export type HostCommandRunner = {
  inFlightCommand: InFlightCommand | null;
  setInFlightCommand: Dispatch<SetStateAction<InFlightCommand | null>>;
  runInFlightCommand: <T>(
    command: InFlightCommand,
    execute: () => Promise<T>,
    options?: { beforeStart?: () => void },
  ) => Promise<InFlightExecutionResult<T>>;
};

/**
 * host command의 단일 in-flight 채널과 실행 lifecycle을 관리한다.
 * 호출자는 command별 성공/실패 snapshot만 처리하고, 진행 중 상태 해제는 이 hook에 맡긴다.
 */
export function useHostCommandRunner(): HostCommandRunner {
  const [inFlightCommand, setInFlightCommand] =
    useState<InFlightCommand | null>(null);

  const runInFlightCommand = useCallback(
    async <T>(
      command: InFlightCommand,
      execute: () => Promise<T>,
      options: { beforeStart?: () => void } = {},
    ): Promise<InFlightExecutionResult<T>> => {
      options.beforeStart?.();
      setInFlightCommand(command);
      try {
        const value = await execute();
        return { status: "ok", value };
      } catch (error) {
        return { status: "error", error };
      } finally {
        setInFlightCommand(null);
      }
    },
    [],
  );

  return {
    inFlightCommand,
    setInFlightCommand,
    runInFlightCommand,
  };
}
