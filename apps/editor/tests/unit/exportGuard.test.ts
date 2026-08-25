/**
 * export-in-flight 상태를 하나로 캡슐화하는 ExportGuard의 계약을 검증한다.
 * 토큰 불일치 시 mutex/dispatch 모두 무시되는 stale 방어와, invalidate가
 * 뒤늦게 도착하는 endExport를 무력화하는지를 고정한다.
 */

import { describe, expect, it, vi } from "vitest";
import { createExportGuard } from "../../src/editor/exportGuard";
import type { EditorAction } from "../../src/state/editorReducer";

describe("createExportGuard", () => {
  it("tryBeginExport는 export/requested를 dispatch하고 in-flight 상태로 만든다", () => {
    const dispatch = vi.fn<(action: EditorAction) => void>();
    const guard = createExportGuard({ dispatch });

    guard.tryBeginExport();

    expect(dispatch).toHaveBeenCalledWith({ type: "export/requested" });
    expect(guard.isInFlight()).toBe(true);
  });

  it("endExport가 성공 outcome이면 export/succeeded를 dispatch하고 in-flight을 해제한다", () => {
    const dispatch = vi.fn<(action: EditorAction) => void>();
    const guard = createExportGuard({ dispatch });
    const token = guard.tryBeginExport();

    guard.endExport(token, { type: "succeeded" });

    expect(dispatch).toHaveBeenCalledWith({ type: "export/succeeded" });
    expect(guard.isInFlight()).toBe(false);
  });

  it("endExport가 실패 outcome이면 export/failed를 message와 함께 dispatch한다", () => {
    const dispatch = vi.fn<(action: EditorAction) => void>();
    const guard = createExportGuard({ dispatch });
    const token = guard.tryBeginExport();

    guard.endExport(token, { type: "failed", message: "boom" });

    expect(dispatch).toHaveBeenCalledWith({
      type: "export/failed",
      message: "boom",
    });
    expect(guard.isInFlight()).toBe(false);
  });

  it("endExport가 outcome=null이면 in-flight만 해제하고 dispatch하지 않는다", () => {
    const dispatch = vi.fn<(action: EditorAction) => void>();
    const guard = createExportGuard({ dispatch });
    const token = guard.tryBeginExport();
    dispatch.mockClear();

    guard.endExport(token, null);

    expect(dispatch).not.toHaveBeenCalled();
    expect(guard.isInFlight()).toBe(false);
  });

  it("오래된 토큰의 endExport는 새로 시작된 export의 in-flight 상태를 지우지 않는다", () => {
    // protocolExporter의 finally가 stale 판정 이후에도 무조건 실행되던 race를 재현한다.
    const dispatch = vi.fn<(action: EditorAction) => void>();
    const guard = createExportGuard({ dispatch });
    const staleToken = guard.tryBeginExport();
    guard.invalidate();
    const freshToken = guard.tryBeginExport();
    dispatch.mockClear();

    guard.endExport(staleToken, { type: "succeeded" });

    expect(dispatch).not.toHaveBeenCalled();
    expect(guard.isInFlight()).toBe(true);

    guard.endExport(freshToken, { type: "succeeded" });
    expect(guard.isInFlight()).toBe(false);
  });

  it("invalidate 이후에는 in-flight이 즉시 false가 된다", () => {
    const dispatch = vi.fn<(action: EditorAction) => void>();
    const guard = createExportGuard({ dispatch });
    guard.tryBeginExport();

    guard.invalidate();

    expect(guard.isInFlight()).toBe(false);
  });
});
