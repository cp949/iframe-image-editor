/**
 * protocol command가 지금 상태에서 실행될 수 없을 때 쓰는 오류를 만든다.
 */

export type NotApplicableError = ReturnType<typeof createNotApplicableError>;

export function createNotApplicableError(message: string, command: string) {
  return {
    code: "not_applicable" as const,
    message,
    command,
  };
}

/** 이미 host에 그대로 전달할 not_applicable 오류인지 판정한다. */
export function isNotApplicableError(
  error: unknown,
): error is NotApplicableError {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === "not_applicable"
  );
}
