import type { EditorAction } from "../state/editorReducer";

export type ExportOutcome =
  | { type: "succeeded" }
  | { type: "failed"; message: string };

export type ExportGuard = {
  tryBeginExport: () => string;
  endExport: (token: string, outcome: ExportOutcome | null) => void;
  invalidate: () => void;
  isInFlight: () => boolean;
};

/**
 * "지금 export 중인가"라는 사실의 단일 출처를 만든다.
 * mutex(토큰 존재 여부)와 그에 따른 reducer dispatch를 함께 캡슐화해,
 * 호출부가 두 가지를 따로 맞출 필요를 없앤다.
 */
export function createExportGuard(input: {
  dispatch: (action: EditorAction) => void;
}): ExportGuard {
  const { dispatch } = input;
  let currentToken: string | null = null;
  let tokenSeq = 0;

  const tryBeginExport = (): string => {
    tokenSeq += 1;
    const token = `export:${tokenSeq}`;
    currentToken = token;
    dispatch({ type: "export/requested" });
    return token;
  };

  // 토큰이 어긋나면 이미 다른 export(또는 invalidate)가 이 자리를 차지했다는 뜻이다.
  // mutex도 dispatch도 건드리지 않고 조용히 무시해야 새 export의 상태를 지우지 않는다.
  const endExport = (token: string, outcome: ExportOutcome | null): void => {
    if (token !== currentToken) return;
    currentToken = null;
    if (outcome === null) return;
    if (outcome.type === "succeeded") {
      dispatch({ type: "export/succeeded" });
      return;
    }
    dispatch({ type: "export/failed", message: outcome.message });
  };

  const invalidate = (): void => {
    currentToken = null;
  };

  const isInFlight = (): boolean => currentToken !== null;

  return { tryBeginExport, endExport, invalidate, isInFlight };
}
