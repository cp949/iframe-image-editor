/**
 * UI export의 공통 시작 조건과 ExportGuard 기반 실행 순서를 제공한다.
 * 호출부별 staleness 판정과 후처리는 각 hook에 남긴다.
 */

import type { RefObject } from "react";
import type { FabricEditorHandle } from "../fabric/fabricTypes";
import type { EditorState } from "../state/editorState";
import type { ExportGuard } from "./exportGuard";

type CanStartExportInput = {
  canApply: boolean;
  exportGuard: ExportGuard;
  fabricEditorRef: RefObject<FabricEditorHandle | null>;
  isExporting: boolean;
  state: EditorState;
};

/**
 * UI 상태와 Fabric 준비 상태가 현재 export를 시작해도 되는지 판정한다.
 */
export function canStartExport({
  canApply,
  exportGuard,
  fabricEditorRef,
  isExporting,
  state,
}: CanStartExportInput): boolean {
  return Boolean(
    canApply &&
    !isExporting &&
    state.image &&
    state.status === "ready" &&
    fabricEditorRef.current?.isImageReadyFor(
      state.image.loadKey ?? state.image.src,
    ) &&
    !exportGuard.isInFlight(),
  );
}

/**
 * ExportGuard mutex 안에서 작업을 실행하고 결과에 맞는 종료 상태를 남긴다.
 * null은 stale 결과로 취급하며, 실패는 상태 반영 후 원본 오류를 다시 던진다.
 */
export async function runGuardedExport<T>(
  guard: ExportGuard,
  fn: () => Promise<T | null>,
  failureMessage: string,
): Promise<T | null> {
  const token = guard.tryBeginExport();
  try {
    const result = await fn();
    guard.endExport(token, result === null ? null : { type: "succeeded" });
    return result;
  } catch (error) {
    guard.endExport(token, { type: "failed", message: failureMessage });
    throw error;
  }
}
