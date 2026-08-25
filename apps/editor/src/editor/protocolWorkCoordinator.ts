import type { OrchestrationDeps } from "./editorProtocolOrchestrationTypes";

export type NotApplicableError = ReturnType<typeof createNotApplicableError>;

export type ProtocolWorkCoordinator = {
  createNotApplicableError: typeof createNotApplicableError;
  invalidatePendingWork: () => void;
  isNotApplicableError: (error: unknown) => error is NotApplicableError;
  readGeneration: () => string;
};

export function createNotApplicableError(message: string, command: string) {
  return {
    code: "not_applicable" as const,
    message,
    command,
  };
}

function isNotApplicableError(error: unknown): error is NotApplicableError {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === "not_applicable"
  );
}

/**
 * protocol command 사이에서 공유하는 stale generation을 관리한다.
 * 이미지 load와 export가 같은 기준으로 오래된 작업을 판정하도록 작은 표면만 노출한다.
 */
export function createProtocolWorkCoordinator(
  deps: Pick<OrchestrationDeps, "getEditorGeneration" | "invalidateEditorWork">,
): ProtocolWorkCoordinator {
  let localGeneration = 0;

  const readGeneration = (): string =>
    `${localGeneration}:${deps.getEditorGeneration?.() ?? 0}`;

  const invalidatePendingWork = (): void => {
    localGeneration += 1;
    deps.invalidateEditorWork?.();
  };

  return {
    createNotApplicableError,
    invalidatePendingWork,
    isNotApplicableError,
    readGeneration,
  };
}
