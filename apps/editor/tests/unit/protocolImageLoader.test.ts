/*
 * protocolImageLoader의 updateImage 처리 계약을 검증한다.
 * pipeline 준비, Fabric 준비 대기, lifecycle error 매핑, stale updateImage 처리를 고정한다.
 */

import { describe, expect, it, vi } from "vitest";
import { createEditorProtocolOrchestration } from "../../src/editor/editorProtocolOrchestration";
import {
  createImagePipelineError,
  type PreparedImageSource,
} from "../../src/image/imagePipeline";
import {
  createDeferred,
  createNeverSettlingPromise,
  DEFAULT_PREPARED_IMAGE,
  makeDeps,
} from "./editorProtocolTestHelpers";

describe("protocol image loader의 updateImage 처리", () => {
  it("문자열 image 제공 시 prepareImageSource를 dataUrl protocol 입력으로 호출한다", async () => {
    const deps = makeDeps();
    const orchestration = createEditorProtocolOrchestration(deps);

    await orchestration.updateImage("data:image/png;base64,abc");

    expect(deps.prepareImageSource).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: "dataUrl",
        source: "protocol",
        src: "data:image/png;base64,abc",
        abortSignal: expect.any(AbortSignal),
      }),
    );
  });

  it("문자열 image 제공 시 pipeline 결과의 src/format/width/height로 image/loaded를 dispatch한다", async () => {
    const deps = makeDeps({
      prepareImageSource: vi.fn().mockResolvedValue({
        src: "data:image/jpeg;base64,prepared",
        format: "jpeg",
        width: 320,
        height: 240,
      } satisfies PreparedImageSource),
    });
    const orchestration = createEditorProtocolOrchestration(deps);

    await orchestration.updateImage("data:image/jpeg;base64,raw");

    expect(deps.dispatch).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "image/loaded",
        image: expect.objectContaining({
          src: "data:image/jpeg;base64,prepared",
          format: "jpeg",
          width: 320,
          height: 240,
        }),
      }),
    );
  });

  it("pipeline invalid_image는 protocol updateImage 표면에서 image_decode_failed로 매핑한다", async () => {
    // invalid_image는 file 입력 전용 lifecycle code다.
    // string source 경로에서는 command reject, lifecycle notify, state error가 모두 decode 실패로 통일되어야 한다.
    const deps = makeDeps({
      prepareImageSource: vi
        .fn()
        .mockRejectedValue(
          createImagePipelineError(
            "invalid_image",
            "Choose an image file to continue.",
          ),
        ),
    });
    const orchestration = createEditorProtocolOrchestration(deps);

    await expect(
      orchestration.updateImage("data:application/pdf;base64,abc"),
    ).rejects.toMatchObject({
      code: "image_decode_failed",
      message: "Image could not be decoded.",
      command: "updateImage",
    });

    expect(deps.dispatch).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "image/error",
        code: "image_decode_failed",
        message: "Image could not be decoded.",
      }),
    );
    expect(deps.handle.sendError).toHaveBeenCalledWith(
      expect.objectContaining({
        code: "image_decode_failed",
        message: "Image could not be decoded.",
        command: "updateImage",
      }),
    );
  });

  it("pipeline image_decode_failed는 image/error dispatch와 sendError 후 image_decode_failed로 reject한다", async () => {
    const deps = makeDeps({
      prepareImageSource: vi
        .fn()
        .mockRejectedValue(
          createImagePipelineError(
            "image_decode_failed",
            "Image could not be decoded.",
          ),
        ),
    });
    const orchestration = createEditorProtocolOrchestration(deps);

    await expect(
      orchestration.updateImage("data:image/png;base64,abc"),
    ).rejects.toMatchObject({
      code: "image_decode_failed",
      command: "updateImage",
    });

    expect(deps.dispatch).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "image/error",
        code: "image_decode_failed",
      }),
    );
    expect(deps.handle.sendError).toHaveBeenCalledWith(
      expect.objectContaining({
        code: "image_decode_failed",
        command: "updateImage",
      }),
    );
  });

  it("pipeline image_too_large는 image/error dispatch와 sendError 후 image_too_large로 reject한다", async () => {
    // imageSizePolicy 상한 초과는 adapter가 image_too_large code/message를 던진다.
    // protocol updateImage는 그 code/message를 lifecycle error와 reject error에 동시에 보존해야 한다.
    const deps = makeDeps({
      prepareImageSource: vi
        .fn()
        .mockRejectedValue(
          createImagePipelineError(
            "image_too_large",
            "Image is too large. Choose an image up to 24 megapixels.",
          ),
        ),
    });
    const orchestration = createEditorProtocolOrchestration(deps);

    await expect(
      orchestration.updateImage("data:image/png;base64,big"),
    ).rejects.toMatchObject({
      code: "image_too_large",
      message: "Image is too large. Choose an image up to 24 megapixels.",
      command: "updateImage",
    });

    expect(deps.dispatch).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "image/error",
        code: "image_too_large",
        message: "Image is too large. Choose an image up to 24 megapixels.",
      }),
    );
    expect(deps.handle.sendError).toHaveBeenCalledWith(
      expect.objectContaining({
        code: "image_too_large",
        message: "Image is too large. Choose an image up to 24 megapixels.",
        command: "updateImage",
      }),
    );
  });

  it("RM-062: pipeline 내부 unsupported_format은 public surface에서 image_decode_failed로 통일한다", async () => {
    // imagePipelineError에는 unsupported_format이 후보 코드로 정의돼 있지만
    // public protocol 표면(stateChanged.errorCode, sendError, command response)은
    // 현재 정책상 image_decode_failed로 통일해 host가 동일 분기로 처리하도록 한다.
    // unsupported_format을 별도 public code로 노출하려면 별도 RM에서 host UX와
    // 함께 재검토해야 한다는 사실을 매핑 테스트로 잠근다.
    const deps = makeDeps({
      prepareImageSource: vi
        .fn()
        .mockRejectedValue(
          createImagePipelineError(
            "unsupported_format",
            "Unsupported image format.",
          ),
        ),
    });
    const orchestration = createEditorProtocolOrchestration(deps);

    await expect(
      orchestration.updateImage("data:image/heic;base64,abc"),
    ).rejects.toMatchObject({
      code: "image_decode_failed",
      command: "updateImage",
    });

    expect(deps.dispatch).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "image/error",
        code: "image_decode_failed",
      }),
    );
    expect(deps.handle.sendError).toHaveBeenCalledWith(
      expect.objectContaining({
        code: "image_decode_failed",
        command: "updateImage",
      }),
    );
  });

  it("pipeline이 일반 Error를 throw해도 image_decode_failed로 매핑해 lifecycle error를 보낸다", async () => {
    // pipeline adapter는 보통 ImagePipelineError를 던지지만, 방어적으로 unknown 예외도
    // protocol 공개 surface(image_decode_failed)로 통일해 host가 동일 코드 체계로 받도록 한다.
    const deps = makeDeps({
      prepareImageSource: vi.fn().mockRejectedValue(new Error("decode error")),
    });
    const orchestration = createEditorProtocolOrchestration(deps);

    await expect(
      orchestration.updateImage("data:image/png;base64,abc"),
    ).rejects.toMatchObject({
      code: "image_decode_failed",
      command: "updateImage",
    });

    expect(deps.handle.sendError).toHaveBeenCalledWith(
      expect.objectContaining({
        code: "image_decode_failed",
        command: "updateImage",
      }),
    );
  });

  it("SVG preprocess 실패가 pipeline에서 image_decode_failed로 올라오면 sendError와 image/error로 전파한다", async () => {
    // RM-041: SVG sanitize/compat 실패는 pipeline이 SVG-friendly 메시지로 image_decode_failed를 던진다.
    // protocol 공개 surface는 기존 decode 실패와 동일한 코드/명령 식별자를 유지한다.
    const deps = makeDeps({
      prepareImageSource: vi
        .fn()
        .mockRejectedValue(
          createImagePipelineError(
            "image_decode_failed",
            "SVG image could not be prepared.",
          ),
        ),
    });
    const orchestration = createEditorProtocolOrchestration(deps);

    await expect(
      orchestration.updateImage("data:image/svg+xml;charset=utf-8,broken"),
    ).rejects.toMatchObject({
      code: "image_decode_failed",
      command: "updateImage",
    });

    expect(deps.dispatch).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "image/error",
        code: "image_decode_failed",
      }),
    );
    expect(deps.handle.sendError).toHaveBeenCalledWith(
      expect.objectContaining({
        code: "image_decode_failed",
        command: "updateImage",
      }),
    );
  });

  it("이미지가 undefined이면 prepareImageSource를 호출하지 않고 image/cleared를 dispatch한다", async () => {
    const deps = makeDeps();
    const orchestration = createEditorProtocolOrchestration(deps);

    await orchestration.updateImage(undefined);

    expect(deps.prepareImageSource).not.toHaveBeenCalled();
    expect(deps.dispatch).toHaveBeenCalledWith({ type: "image/cleared" });
  });

  it("빈 문자열 이미지는 clear가 아니라 prepareImageSource decode 경로로 처리한다", async () => {
    const deps = makeDeps();
    const orchestration = createEditorProtocolOrchestration(deps);

    await orchestration.updateImage("");

    expect(deps.prepareImageSource).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: "dataUrl",
        source: "protocol",
        src: "",
        abortSignal: expect.any(AbortSignal),
      }),
    );
    expect(deps.dispatch).toHaveBeenCalledWith(
      expect.objectContaining({ type: "image/loading" }),
    );
    expect(deps.dispatch).toHaveBeenCalledWith(
      expect.objectContaining({ type: "image/loaded" }),
    );
  });

  it("이미지 로드 후 loadKey 기준으로 Fabric 이미지 준비를 기다린 뒤 resolve한다", async () => {
    const waitForImageReadyForExport = vi.fn().mockResolvedValue(true);
    const deps = makeDeps({ waitForImageReadyForExport });
    const orchestration = createEditorProtocolOrchestration(deps);

    await orchestration.updateImage("data:image/png;base64,abc");

    expect(waitForImageReadyForExport).toHaveBeenCalledWith("protocol:1");
    expect(deps.dispatch).toHaveBeenCalledWith({
      type: "image/prepared",
      loadKey: "protocol:1",
    });
  });

  it("패브릭 이미지 준비가 끝나기 전에는 requestImageResult를 loading 상태로 거부한다", async () => {
    const fabricReady = createDeferred<boolean>();
    const waitForImageReadyForExport = vi.fn(() => fabricReady.promise);
    const deps = makeDeps({ waitForImageReadyForExport });
    const orchestration = createEditorProtocolOrchestration(deps);

    const updatePromise = orchestration.updateImage(
      "data:image/png;base64,abc",
    );

    await expect(orchestration.requestImageResult()).rejects.toMatchObject({
      code: "not_applicable",
      command: "requestImageResult",
      message: "Image is loading.",
    });

    fabricReady.resolve(true);
    await expect(updatePromise).resolves.toBeUndefined();
  });

  it("패브릭 이미지 준비가 실패하면 image_decode_failed로 reject하고 lifecycle error를 보낸다", async () => {
    const deps = makeDeps({
      waitForImageReadyForExport: vi.fn().mockResolvedValue(false),
    });
    const orchestration = createEditorProtocolOrchestration(deps);

    await expect(
      orchestration.updateImage("data:image/png;base64,abc"),
    ).rejects.toMatchObject({
      code: "image_decode_failed",
      command: "updateImage",
    });

    expect(deps.dispatch).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "image/prepareFailed",
        code: "image_decode_failed",
      }),
    );
    expect(deps.handle.sendError).toHaveBeenCalledWith(
      expect.objectContaining({
        code: "image_decode_failed",
        command: "updateImage",
      }),
    );
  });
});

describe("protocol image loader의 stale updateImage 처리", () => {
  it("두 번째 updateImage가 오면 첫 번째는 not_applicable으로 reject되고 lifecycle sendError를 보내지 않는다", async () => {
    // 첫 번째 prepareImageSource를 지연시켜 두 번째 요청이 먼저 token을 교체하도록 한다
    const firstPrepare = createDeferred<PreparedImageSource>();

    const deps = makeDeps({
      prepareImageSource: vi
        .fn()
        .mockReturnValueOnce(firstPrepare.promise)
        .mockResolvedValueOnce({
          src: "data:image/png;base64,second",
          format: "png",
          width: 200,
          height: 150,
        } satisfies PreparedImageSource),
    });
    const orchestration = createEditorProtocolOrchestration(deps);

    const first = orchestration.updateImage("data:image/png;base64,first");
    // 두 번째 요청을 바로 시작해 token을 교체한다
    const second = orchestration.updateImage("data:image/png;base64,second");

    // 두 번째 요청이 완료된 후 첫 번째 prepare를 resolve한다
    await second;
    firstPrepare.resolve(DEFAULT_PREPARED_IMAGE);

    await expect(first).rejects.toMatchObject({
      code: "not_applicable",
      command: "updateImage",
    });

    // stale 요청은 lifecycle sendError를 보내지 않는다
    expect(deps.handle.sendError).not.toHaveBeenCalled();
  });

  it("두 번째 updateImage가 오면 첫 번째 pipeline 준비가 끝나기 전에도 stale promise를 settle한다", async () => {
    const deps = makeDeps({
      prepareImageSource: vi
        .fn()
        .mockReturnValueOnce(createNeverSettlingPromise<PreparedImageSource>())
        .mockResolvedValueOnce({
          src: "data:image/png;base64,second",
          format: "png",
          width: 200,
          height: 150,
        } satisfies PreparedImageSource),
    });
    const orchestration = createEditorProtocolOrchestration(deps);

    const first = orchestration.updateImage("data:image/png;base64,first");
    const second = orchestration.updateImage("data:image/png;base64,second");

    await expect(first).rejects.toMatchObject({
      code: "not_applicable",
      command: "updateImage",
    });
    await expect(second).resolves.toBeUndefined();
    expect(deps.handle.sendError).not.toHaveBeenCalled();
  });

  it("두 번째 updateImage가 오면 첫 번째 pipeline에 전달한 abort signal을 중단한다", async () => {
    let firstAbortSignal: AbortSignal | undefined;
    const deps = makeDeps({
      prepareImageSource: vi
        .fn()
        .mockImplementationOnce((input) => {
          firstAbortSignal = input.abortSignal;
          return createNeverSettlingPromise<PreparedImageSource>();
        })
        .mockResolvedValueOnce({
          src: "data:image/png;base64,second",
          format: "png",
          width: 200,
          height: 150,
        } satisfies PreparedImageSource),
    });
    const orchestration = createEditorProtocolOrchestration(deps);

    const first = orchestration.updateImage("data:image/png;base64,first");
    const second = orchestration.updateImage("data:image/png;base64,second");

    await expect(first).rejects.toMatchObject({
      code: "not_applicable",
      command: "updateImage",
    });
    await expect(second).resolves.toBeUndefined();
    expect(firstAbortSignal?.aborted).toBe(true);
    expect(deps.handle.sendError).not.toHaveBeenCalled();
  });

  it("초기화 요청이 오면 진행 중인 updateImage는 not_applicable로 reject되고 lifecycle sendError를 보내지 않는다", async () => {
    const firstPrepare = createDeferred<PreparedImageSource>();

    const deps = makeDeps({
      prepareImageSource: vi.fn().mockReturnValueOnce(firstPrepare.promise),
    });
    const orchestration = createEditorProtocolOrchestration(deps);

    const first = orchestration.updateImage("data:image/png;base64,first");
    await orchestration.updateImage(undefined);
    firstPrepare.resolve(DEFAULT_PREPARED_IMAGE);

    await expect(first).rejects.toMatchObject({
      code: "not_applicable",
      command: "updateImage",
    });
    expect(deps.handle.sendError).not.toHaveBeenCalled();
  });

  it("초기화 요청이 오면 진행 중인 updateImage pipeline 준비가 끝나기 전에도 stale promise를 settle한다", async () => {
    const deps = makeDeps({
      prepareImageSource: vi
        .fn()
        .mockReturnValueOnce(createNeverSettlingPromise<PreparedImageSource>()),
    });
    const orchestration = createEditorProtocolOrchestration(deps);

    const first = orchestration.updateImage("data:image/png;base64,first");
    await orchestration.updateImage(undefined);

    await expect(first).rejects.toMatchObject({
      code: "not_applicable",
      command: "updateImage",
    });
    expect(deps.handle.sendError).not.toHaveBeenCalled();
  });

  it("레거시 load가 generation을 바꾸면 진행 중인 public updateImage는 stale reject된다", async () => {
    let editorGeneration = 0;
    const firstPrepare = createDeferred<PreparedImageSource>();
    const deps = makeDeps({
      prepareImageSource: vi.fn().mockReturnValueOnce(firstPrepare.promise),
      getEditorGeneration: vi.fn(() => editorGeneration),
    });
    const orchestration = createEditorProtocolOrchestration(deps);

    const first = orchestration.updateImage("data:image/png;base64,first");
    editorGeneration += 1;
    firstPrepare.resolve(DEFAULT_PREPARED_IMAGE);

    await expect(first).rejects.toMatchObject({
      code: "not_applicable",
      command: "updateImage",
    });
    expect(deps.dispatch).not.toHaveBeenCalledWith(
      expect.objectContaining({ type: "image/loaded" }),
    );
    expect(deps.handle.sendError).not.toHaveBeenCalled();
  });

  it("레거시 load로 stale 처리된 뒤에도 다음 requestImageResult는 loading으로 막히지 않는다", async () => {
    let editorGeneration = 0;
    const firstPrepare = createDeferred<PreparedImageSource>();
    const deps = makeDeps({
      prepareImageSource: vi.fn().mockReturnValueOnce(firstPrepare.promise),
      getEditorGeneration: vi.fn(() => editorGeneration),
    });
    const orchestration = createEditorProtocolOrchestration(deps);

    const first = orchestration.updateImage("data:image/png;base64,first");
    editorGeneration += 1;
    firstPrepare.resolve(DEFAULT_PREPARED_IMAGE);

    await expect(first).rejects.toMatchObject({
      code: "not_applicable",
      command: "updateImage",
    });

    await expect(orchestration.requestImageResult()).resolves.toMatchObject({
      value: "data:image/png;base64,abc",
    });
    expect(deps.exportResult).toHaveBeenCalledTimes(1);
  });

  it("레거시 load가 generation을 바꾸면 끝나지 않는 public updateImage도 abort 후 stale reject된다", async () => {
    let editorGeneration = 0;
    let firstAbortSignal: AbortSignal | undefined;
    const deps = makeDeps({
      prepareImageSource: vi.fn().mockImplementationOnce((input) => {
        firstAbortSignal = input.abortSignal;
        return createNeverSettlingPromise<PreparedImageSource>();
      }),
      getEditorGeneration: vi.fn(() => editorGeneration),
    });
    const orchestration = createEditorProtocolOrchestration(deps);

    const first = orchestration.updateImage("data:image/png;base64,first");
    editorGeneration += 1;

    await expect(first).rejects.toMatchObject({
      code: "not_applicable",
      command: "updateImage",
    });
    expect(firstAbortSignal?.aborted).toBe(true);
    await expect(orchestration.requestImageResult()).resolves.toMatchObject({
      value: "data:image/png;base64,abc",
    });
    expect(deps.handle.sendError).not.toHaveBeenCalled();
  });

  it("패브릭 준비 대기 중 두 번째 updateImage가 오면 첫 요청을 stale 처리한다", async () => {
    const firstReady = createDeferred<boolean>();
    const waitForImageReadyForExport = vi
      .fn()
      .mockReturnValueOnce(firstReady.promise)
      .mockResolvedValueOnce(true);
    const deps = makeDeps({ waitForImageReadyForExport });
    const orchestration = createEditorProtocolOrchestration(deps);

    const first = orchestration.updateImage("data:image/png;base64,first");
    await vi.waitFor(() => {
      expect(waitForImageReadyForExport).toHaveBeenCalledWith("protocol:1");
    });

    const second = orchestration.updateImage("data:image/png;base64,second");

    await expect(first).rejects.toMatchObject({
      code: "not_applicable",
      command: "updateImage",
    });
    await expect(second).resolves.toBeUndefined();
    firstReady.resolve(true);
    expect(deps.handle.sendError).not.toHaveBeenCalled();
  });

  it("패브릭 준비 대기 중 clear가 오면 첫 요청을 stale 처리한다", async () => {
    const waitForImageReadyForExport = vi.fn(() =>
      createNeverSettlingPromise<boolean>(),
    );
    const deps = makeDeps({ waitForImageReadyForExport });
    const orchestration = createEditorProtocolOrchestration(deps);

    const first = orchestration.updateImage("data:image/png;base64,first");
    await vi.waitFor(() => {
      expect(waitForImageReadyForExport).toHaveBeenCalledWith("protocol:1");
    });

    await orchestration.updateImage(undefined);

    await expect(first).rejects.toMatchObject({
      code: "not_applicable",
      command: "updateImage",
    });
    expect(deps.handle.sendError).not.toHaveBeenCalled();
  });

  it("패브릭 준비 대기 중 generation이 바뀌면 준비 완료 후 stale 처리한다", async () => {
    let editorGeneration = 0;
    const ready = createDeferred<boolean>();
    const waitForImageReadyForExport = vi.fn(() => ready.promise);
    const deps = makeDeps({
      getEditorGeneration: vi.fn(() => editorGeneration),
      waitForImageReadyForExport,
    });
    const orchestration = createEditorProtocolOrchestration(deps);

    const first = orchestration.updateImage("data:image/png;base64,first");
    await vi.waitFor(() => {
      expect(waitForImageReadyForExport).toHaveBeenCalledWith("protocol:1");
    });

    editorGeneration += 1;
    ready.resolve(true);

    await expect(first).rejects.toMatchObject({
      code: "not_applicable",
      command: "updateImage",
    });
    expect(deps.handle.sendError).not.toHaveBeenCalled();
  });
});
