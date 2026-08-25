/*
 * protocolExporter의 requestImageResult 처리 계약을 검증한다.
 * export 가능 여부, 실패 전파, 중복 export, stale export 처리를 순수 함수 단위로 고정한다.
 */

import { describe, expect, it, vi } from "vitest";
import { createEditorProtocolOrchestration } from "../../src/editor/editorProtocolOrchestration";
import type { PreparedImageSource } from "../../src/image/imagePipeline";
import {
  createDeferred,
  DEFAULT_PREPARED_IMAGE,
  type ExportResult,
  makeDeps,
  makeImageRequest,
  makeSnapshot,
} from "./editorProtocolTestHelpers";

describe("protocol exporter의 requestImageResult 처리", () => {
  it("적용할 수 없는 상태이면 not_applicable을 throw한다", async () => {
    const deps = makeDeps({
      getSnapshot: vi.fn().mockReturnValue(makeSnapshot({ canApply: false })),
    });
    const orchestration = createEditorProtocolOrchestration(deps);

    await expect(orchestration.requestImageResult()).rejects.toMatchObject({
      code: "not_applicable",
      command: "requestImageResult",
    });
  });

  it("현재 이미지 loadKey가 Fabric 준비 전이면 loading 상태로 requestImageResult를 거부한다", async () => {
    const deps = makeDeps({
      getCurrentImage: vi.fn().mockReturnValue(makeImageRequest()),
      isImageReadyForExport: vi.fn().mockReturnValue(false),
    });
    const orchestration = createEditorProtocolOrchestration(deps);

    await expect(orchestration.requestImageResult()).rejects.toMatchObject({
      code: "not_applicable",
      command: "requestImageResult",
      message: "Image is loading.",
    });
    expect(deps.exportResult).not.toHaveBeenCalled();
  });

  it("로드 키가 없는 현재 이미지도 src 기준 Fabric 준비 전이면 requestImageResult를 거부한다", async () => {
    const deps = makeDeps({
      getCurrentImage: vi
        .fn()
        .mockReturnValue(makeImageRequest({ loadKey: undefined })),
      isImageReadyForExport: vi.fn().mockReturnValue(false),
    });
    const orchestration = createEditorProtocolOrchestration(deps);

    await expect(orchestration.requestImageResult()).rejects.toMatchObject({
      code: "not_applicable",
      message: "Image is loading.",
    });
    expect(deps.isImageReadyForExport).toHaveBeenCalledWith(
      "data:image/png;base64,abc",
    );
  });

  it("로딩 중이면 'Image is loading.' 메시지로 throw한다", async () => {
    const deps = makeDeps({
      getSnapshot: vi
        .fn()
        .mockReturnValue(makeSnapshot({ canApply: false, isLoading: true })),
    });
    const orchestration = createEditorProtocolOrchestration(deps);

    await expect(orchestration.requestImageResult()).rejects.toMatchObject({
      code: "not_applicable",
      message: "Image is loading.",
    });
  });

  it("모드가 crop이면 canCancelCrop=true 상태에서도 'Cannot export while in crop mode.'로 거부하고 export를 시작하지 않는다", async () => {
    // RM-023: crop 모드 중 host external Apply 가 final export 로 오해되면 안 된다.
    // crop 모드 snapshot 은 canApply=false, canCancelCrop=true 계약을 유지하고,
    // public requestImageResult 는 not_applicable 로 거부하며 fabric exportResult 와
    // export/* dispatch 가 절대 호출되지 않아야 한다.
    const deps = makeDeps({
      getSnapshot: vi.fn().mockReturnValue(
        makeSnapshot({
          canApply: false,
          canCancelCrop: true,
          mode: "crop",
          editorMode: "crop",
        }),
      ),
    });
    const orchestration = createEditorProtocolOrchestration(deps);

    await expect(orchestration.requestImageResult()).rejects.toMatchObject({
      code: "not_applicable",
      command: "requestImageResult",
      message: "Cannot export while in crop mode.",
    });
    expect(deps.exportResult).not.toHaveBeenCalled();
    expect(deps.dispatch).not.toHaveBeenCalledWith(
      expect.objectContaining({ type: "export/requested" }),
    );
    expect(deps.handle.sendStateChanged).not.toHaveBeenCalled();
  });

  it("내보내기 함수가 실패하면 export/failed dispatch와 sendError 후 throw한다", async () => {
    const deps = makeDeps({
      exportResult: vi.fn().mockRejectedValue(new Error("canvas error")),
    });
    const orchestration = createEditorProtocolOrchestration(deps);

    await expect(orchestration.requestImageResult()).rejects.toMatchObject({
      code: "export_failed",
      command: "requestImageResult",
    });

    expect(deps.dispatch).toHaveBeenCalledWith(
      expect.objectContaining({ type: "export/failed" }),
    );
    expect(deps.handle.sendError).toHaveBeenCalledWith(
      expect.objectContaining({
        code: "export_failed",
        command: "requestImageResult",
      }),
    );
  });

  it("성공 시 EditorImageResult를 반환하고 export/succeeded를 dispatch한다", async () => {
    const deps = makeDeps();
    const orchestration = createEditorProtocolOrchestration(deps);

    const result = await orchestration.requestImageResult();

    expect(result).toEqual({
      value: "data:image/png;base64,abc",
      width: 100,
      height: 80,
      mimeType: "image/png",
    });
    expect(deps.dispatch).toHaveBeenCalledWith({ type: "export/succeeded" });
  });

  it("SVG를 반환한 preferred export는 requestImageResult도 SVG 결과로 만든다", async () => {
    // preferred export 정책은 protocol command response까지 그대로 흘러야 한다.
    // protocolExporter가 mimeType을 다시 PNG로 덮어쓰면 이 단언이 깨진다.
    const deps = makeDeps({
      exportResult: vi.fn().mockResolvedValue({
        value: "data:image/svg+xml;charset=utf-8,%3Csvg/%3E",
        width: 120,
        height: 80,
        mimeType: "image/svg+xml",
      }),
    });
    const orchestration = createEditorProtocolOrchestration(deps);

    await expect(orchestration.requestImageResult()).resolves.toEqual({
      value: "data:image/svg+xml;charset=utf-8,%3Csvg/%3E",
      width: 120,
      height: 80,
      mimeType: "image/svg+xml",
    });
  });

  it("성공 시 sendImageResult notify는 보내지 않는다 (command response만)", async () => {
    const deps = makeDeps();
    const orchestration = createEditorProtocolOrchestration(deps);

    await orchestration.requestImageResult();

    expect(deps.handle.sendImageResult).not.toHaveBeenCalled();
  });

  it("빠른 export 성공이어도 stateChanged busy true와 false를 직접 전송한다", async () => {
    const deps = makeDeps();
    const orchestration = createEditorProtocolOrchestration(deps);

    await orchestration.requestImageResult();

    expect(deps.handle.sendStateChanged).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        isLoading: true,
        canApply: false,
        canCancelCrop: false,
      }),
    );
    expect(deps.handle.sendStateChanged).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        isLoading: false,
        canApply: true,
      }),
    );
  });

  it("내보내기 중 중복 requestImageResult는 not_applicable로 reject한다", async () => {
    const pendingExport = createDeferred<ExportResult>();
    const deps = makeDeps({
      exportResult: vi.fn().mockReturnValueOnce(pendingExport.promise),
    });
    const orchestration = createEditorProtocolOrchestration(deps);

    const first = orchestration.requestImageResult();
    const second = orchestration.requestImageResult();

    await expect(second).rejects.toMatchObject({
      code: "not_applicable",
      command: "requestImageResult",
    });

    pendingExport.resolve({
      value: "data:image/png;base64,abc",
      width: 100,
      height: 80,
      mimeType: "image/png",
    });
    await expect(first).resolves.toMatchObject({
      value: "data:image/png;base64,abc",
    });
    expect(deps.exportResult).toHaveBeenCalledTimes(1);
  });

  it("ExportGuard가 이미 export 중이면 requestImageResult는 not_applicable로 reject한다", async () => {
    const deps = makeDeps();
    deps.exportGuard.tryBeginExport();
    const orchestration = createEditorProtocolOrchestration(deps);

    await expect(orchestration.requestImageResult()).rejects.toMatchObject({
      code: "not_applicable",
      command: "requestImageResult",
    });
    expect(deps.exportResult).not.toHaveBeenCalled();
  });

  it("stale export가 뒤늦게 끝나도 그사이 새로 시작된 export의 in-flight 상태를 지우지 않는다", async () => {
    // 이미지 교체로 ExportGuard가 invalidate된 뒤 새 export가 시작된 상황을 재현한다.
    // finally가 stale 판정과 무관하게 항상 실행되던 구조에서는 이 새 export의 상태가
    // 지워질 수 있었다 — 이 테스트가 그 race의 회귀를 고정한다.
    const pendingExport = createDeferred<ExportResult>();
    const deps = makeDeps({
      exportResult: vi.fn().mockReturnValueOnce(pendingExport.promise),
    });
    const orchestration = createEditorProtocolOrchestration(deps);

    const stalePromise = orchestration.requestImageResult();
    await orchestration.updateImage(undefined);
    deps.exportGuard.invalidate();
    const freshToken = deps.exportGuard.tryBeginExport();

    pendingExport.resolve({
      value: "data:image/png;base64,abc",
      width: 100,
      height: 80,
      mimeType: "image/png",
    });
    await expect(stalePromise).rejects.toMatchObject({
      code: "not_applicable",
    });

    expect(deps.exportGuard.isInFlight()).toBe(true);
    deps.exportGuard.endExport(freshToken, { type: "succeeded" });
    expect(deps.exportGuard.isInFlight()).toBe(false);
  });

  it("공개 updateImage pipeline 준비가 진행 중이면 requestImageResult는 not_applicable로 reject한다", async () => {
    const pendingPrepare = createDeferred<PreparedImageSource>();
    const deps = makeDeps({
      prepareImageSource: vi.fn().mockReturnValueOnce(pendingPrepare.promise),
    });
    const orchestration = createEditorProtocolOrchestration(deps);

    const updatePromise = orchestration.updateImage(
      "data:image/png;base64,next",
    );
    await expect(orchestration.requestImageResult()).rejects.toMatchObject({
      code: "not_applicable",
      command: "requestImageResult",
    });

    pendingPrepare.resolve(DEFAULT_PREPARED_IMAGE);
    await updatePromise;
    expect(deps.exportResult).not.toHaveBeenCalled();
  });

  it("내보내기 중 clear가 오면 기존 requestImageResult는 not_applicable로 reject하고 lifecycle sendError를 보내지 않는다", async () => {
    const pendingExport = createDeferred<ExportResult>();
    const deps = makeDeps({
      exportResult: vi.fn().mockReturnValueOnce(pendingExport.promise),
    });
    const orchestration = createEditorProtocolOrchestration(deps);

    const exportPromise = orchestration.requestImageResult();
    await orchestration.updateImage(undefined);
    pendingExport.resolve({
      value: "data:image/png;base64,abc",
      width: 100,
      height: 80,
      mimeType: "image/png",
    });

    await expect(exportPromise).rejects.toMatchObject({
      code: "not_applicable",
      command: "requestImageResult",
    });
    expect(deps.handle.sendError).not.toHaveBeenCalled();
    expect(deps.dispatch).not.toHaveBeenCalledWith({
      type: "export/succeeded",
    });
  });

  it("오래된 export가 실패해도 export_failed lifecycle error를 보내지 않는다", async () => {
    const pendingExport = createDeferred<ExportResult>();
    const deps = makeDeps({
      exportResult: vi.fn().mockReturnValueOnce(pendingExport.promise),
    });
    const orchestration = createEditorProtocolOrchestration(deps);

    const exportPromise = orchestration.requestImageResult();
    await orchestration.updateImage(undefined);
    pendingExport.reject(new Error("canvas failed after stale"));

    await expect(exportPromise).rejects.toMatchObject({
      code: "not_applicable",
      command: "requestImageResult",
    });
    expect(deps.handle.sendError).not.toHaveBeenCalled();
    expect(deps.dispatch).not.toHaveBeenCalledWith(
      expect.objectContaining({ type: "export/failed" }),
    );
  });
});
