/**
 * UI export 공통 시작 조건과 ExportGuard 기반 실행 계약을 검증한다.
 * 시작 불가 상태의 차단, stale null 종료, 성공/실패 dispatch와 원본 오류 전파를 고정한다.
 */

import { describe, expect, it, vi } from "vitest";
import { createExportGuard } from "../../src/editor/exportGuard";
import {
  canStartExport,
  runGuardedExport,
} from "../../src/editor/runGuardedExport";
import type { FabricEditorHandle } from "../../src/fabric/fabricTypes";
import type { EditorAction } from "../../src/state/editorReducer";
import {
  createInitialEditorState,
  type EditorState,
} from "../../src/state/editorState";

/**
 * 공통 시작 조건을 만족하는 ready 상태와 Fabric ref를 만든다.
 * 개별 테스트는 차단하려는 조건만 덮어쓴다.
 */
function createStartExportInput() {
  const image = {
    format: "png" as const,
    height: 80,
    loadKey: "image:1",
    src: "data:image/png;base64,abc",
    width: 100,
  };
  const state: EditorState = {
    ...createInitialEditorState({ routeMode: "edit" }),
    cleanImage: image,
    image,
    status: "ready",
  };
  const dispatch = vi.fn<(action: EditorAction) => void>();
  const exportGuard = createExportGuard({ dispatch });
  const fabricHandle = {
    isImageReadyFor: vi.fn(() => true),
  } as unknown as FabricEditorHandle;
  const fabricEditorRef: { current: FabricEditorHandle | null } = {
    current: fabricHandle,
  };

  return {
    canApply: true,
    exportGuard,
    fabricEditorRef,
    isExporting: false,
    state,
  };
}

describe("canStartExport", () => {
  it("UI와 이미지 준비 조건을 모두 만족하면 export를 시작할 수 있다", () => {
    const input = createStartExportInput();

    expect(canStartExport(input)).toBe(true);
    expect(input.fabricEditorRef.current?.isImageReadyFor).toHaveBeenCalledWith(
      "image:1",
    );
  });

  it("UI가 적용 불가하거나 exporting 상태이면 export를 시작하지 않는다", () => {
    const cannotApply = createStartExportInput();
    cannotApply.canApply = false;
    const exporting = createStartExportInput();
    exporting.isExporting = true;

    expect(canStartExport(cannotApply)).toBe(false);
    expect(canStartExport(exporting)).toBe(false);
  });

  it("이미지 또는 Fabric이 준비되지 않았으면 export를 시작하지 않는다", () => {
    const missingImage = createStartExportInput();
    missingImage.state = { ...missingImage.state, image: null };
    const loading = createStartExportInput();
    loading.state = { ...loading.state, status: "loading" };
    const missingFabric = createStartExportInput();
    missingFabric.fabricEditorRef.current = null;

    expect(canStartExport(missingImage)).toBe(false);
    expect(canStartExport(loading)).toBe(false);
    expect(canStartExport(missingFabric)).toBe(false);
  });

  it("다른 export가 진행 중이면 중복 export를 시작하지 않는다", () => {
    const input = createStartExportInput();
    input.exportGuard.tryBeginExport();

    expect(canStartExport(input)).toBe(false);
  });
});

describe("runGuardedExport", () => {
  it("값을 반환한 작업은 성공으로 종료하고 결과를 그대로 반환한다", async () => {
    const dispatch = vi.fn<(action: EditorAction) => void>();
    const guard = createExportGuard({ dispatch });

    const result = await runGuardedExport(
      guard,
      async () => "result",
      "export failed",
    );

    expect(result).toBe("result");
    expect(dispatch.mock.calls.map(([action]) => action)).toEqual([
      { type: "export/requested" },
      { type: "export/succeeded" },
    ]);
  });

  it("null을 반환한 stale 작업은 상태 action 없이 in-flight만 해제한다", async () => {
    const dispatch = vi.fn<(action: EditorAction) => void>();
    const guard = createExportGuard({ dispatch });

    const result = await runGuardedExport(
      guard,
      async () => null,
      "export failed",
    );

    expect(result).toBeNull();
    expect(dispatch).toHaveBeenCalledTimes(1);
    expect(dispatch).toHaveBeenCalledWith({ type: "export/requested" });
    expect(guard.isInFlight()).toBe(false);
  });

  it("실패한 작업은 실패 상태를 남기고 원본 오류를 다시 던진다", async () => {
    const dispatch = vi.fn<(action: EditorAction) => void>();
    const guard = createExportGuard({ dispatch });
    const originalError = new Error("boom");

    await expect(
      runGuardedExport(
        guard,
        async () => {
          throw originalError;
        },
        "export failed",
      ),
    ).rejects.toBe(originalError);
    expect(dispatch.mock.calls.map(([action]) => action)).toEqual([
      { type: "export/requested" },
      { type: "export/failed", message: "export failed" },
    ]);
    expect(guard.isInFlight()).toBe(false);
  });
});
