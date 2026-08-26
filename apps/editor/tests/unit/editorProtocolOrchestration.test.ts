/*
 * editor protocol orchestration의 public command router 계약을 검증한다.
 * cancel, crop ratio, image max length command가 올바른 side effect를 발생시키는지 고정한다.
 */

import { describe, expect, it, vi } from "vitest";
import { createEditorProtocolOrchestration } from "../../src/editor/editorProtocolOrchestration";
import type { PreparedImageSource } from "../../src/image/imagePipeline";
import {
  createNeverSettlingPromise,
  makeDeps,
  makeSnapshot,
} from "./editorProtocolTestHelpers";

describe("공개 명령 라우터의 상태 스냅샷 처리", () => {
  it("명령 호출 시점의 최신 편집 상태를 반환한다", async () => {
    let snapshot = makeSnapshot({
      canApply: false,
      hasImage: false,
      isDirty: false,
      isLoading: true,
      mode: "edit",
    });
    const deps = makeDeps({ getSnapshot: () => snapshot });
    const orchestration = createEditorProtocolOrchestration(deps);

    snapshot = makeSnapshot({
      canApply: true,
      canCancelCrop: true,
      errorCode: null,
      hasImage: true,
      isDirty: true,
      isLoading: false,
      mode: "crop",
    });

    await expect(orchestration.getStateSnapshot()).resolves.toEqual({
      canApply: true,
      canCancelCrop: true,
      errorCode: null,
      hasImage: true,
      isDirty: true,
      isLoading: false,
      mode: "crop",
    });
  });
});

describe("public command router의 cancel 처리", () => {
  it("취소 command는 진행 중인 updateImage pipeline 준비를 즉시 stale 처리하고 cancel notify를 보낸다", async () => {
    const onCancel = vi.fn();
    const deps = makeDeps({
      prepareImageSource: vi
        .fn()
        .mockReturnValueOnce(createNeverSettlingPromise<PreparedImageSource>()),
      onCancel,
    });
    const orchestration = createEditorProtocolOrchestration(deps);

    const first = orchestration.updateImage("data:image/png;base64,first");
    await orchestration.cancel();

    await expect(first).rejects.toMatchObject({
      code: "not_applicable",
      command: "updateImage",
    });
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(deps.handle.sendCancel).toHaveBeenCalledTimes(1);
    expect(deps.handle.sendError).not.toHaveBeenCalled();
  });

  it("취소 command는 패브릭 준비 대기 중인 updateImage도 즉시 stale 처리한다", async () => {
    const waitForImageReadyForExport = vi.fn(() =>
      createNeverSettlingPromise<boolean>(),
    );
    const deps = makeDeps({ waitForImageReadyForExport });
    const orchestration = createEditorProtocolOrchestration(deps);

    const first = orchestration.updateImage("data:image/png;base64,first");
    await vi.waitFor(() => {
      expect(waitForImageReadyForExport).toHaveBeenCalledWith("protocol:1");
    });

    await orchestration.cancel();

    await expect(first).rejects.toMatchObject({
      code: "not_applicable",
      command: "updateImage",
    });
    expect(deps.handle.sendCancel).toHaveBeenCalledTimes(1);
    expect(deps.handle.sendError).not.toHaveBeenCalled();
  });
});

describe("public command router의 crop ratio 처리", () => {
  it("자르기 비율 설정은 cropRatios/set action을 dispatch한다", () => {
    const deps = makeDeps();
    const orchestration = createEditorProtocolOrchestration(deps);
    const ratios = [{ key: "square", ratio: 1 }];

    orchestration.setCropAspectRatios(ratios);

    expect(deps.dispatch).toHaveBeenCalledWith({
      type: "cropRatios/set",
      ratios,
    });
  });
});

describe("public command router의 image max length 처리", () => {
  it("이미지 최대 길이 설정은 imageMaxLength/set action을 dispatch한다", () => {
    const deps = makeDeps();
    const orchestration = createEditorProtocolOrchestration(deps);

    orchestration.setImageMaxLength(1024);

    expect(deps.dispatch).toHaveBeenCalledWith({
      type: "imageMaxLength/set",
      maxLength: 1024,
    });
  });

  it("프로토콜 export용 maxLength ref를 dispatch 전에 동기 갱신한다", () => {
    const setImageMaxLengthForProtocol = vi.fn();
    const deps = makeDeps({ setImageMaxLengthForProtocol });
    const orchestration = createEditorProtocolOrchestration(deps);

    orchestration.setImageMaxLength(1024);

    expect(setImageMaxLengthForProtocol).toHaveBeenCalledWith(1024);
    expect(
      setImageMaxLengthForProtocol.mock.invocationCallOrder[0],
    ).toBeLessThan(vi.mocked(deps.dispatch).mock.invocationCallOrder[0] ?? 0);
  });
});
