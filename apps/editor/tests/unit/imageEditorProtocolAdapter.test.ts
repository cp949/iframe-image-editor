/**
 * Image Editor protocol adapter의 targetOrigin resolution, command validation,
 * notify 전송, ready lifecycle을 검증한다.
 */

import { describe, expect, it, vi } from "vitest";
import { createValidatedImageEditorCommands } from "../../src/protocol/imageEditorProtocolCommands";
import type {
  EditorImageResult,
  EditorStateChangedPayload,
} from "../../src/protocol/types";
import type { ImageEditorProtocolHandle } from "../../src/protocol/useImageEditorProtocol";
import {
  createActiveHandle,
  resolveParentOrigin,
} from "../../src/protocol/useImageEditorProtocol";

// ─── resolveParentOrigin 테스트 ───────────────────────────────────────────────

describe("부모 origin 해석", () => {
  /**
   * query로 parentOrigin을 받은 embedded editor가 allowlist와 함께 origin을 해석한 결과를 만든다.
   */
  function resolveWithAllowlist(parentOrigin: string, allowlist: string) {
    return resolveParentOrigin({
      isEmbedded: true,
      searchParams: new URLSearchParams({ parentOrigin }),
      referrer: "",
      allowlist,
    });
  }

  it.each(["", "   "])(
    "allowlist가 비어 있으면(%j) 모든 origin을 허용한다",
    (allowlist) => {
      expect(resolveWithAllowlist("https://any.example.com", allowlist)).toBe(
        "https://any.example.com",
      );
    },
  );

  it("allowlist에 있는 origin은 path와 공백이 섞여 있어도 허용한다", () => {
    expect(
      resolveWithAllowlist(
        "https://host.example.com",
        "https://other.example.com, https://host.example.com/app/",
      ),
    ).toBe("https://host.example.com");
  });

  it.each(["https://attacker.example.com", "http://host.example.com"])(
    "allowlist에 없는 %s는 null을 반환한다",
    (parentOrigin) => {
      expect(
        resolveWithAllowlist(parentOrigin, "https://host.example.com"),
      ).toBeNull();
    },
  );

  it("referrer에서 얻은 origin에도 allowlist를 적용한다", () => {
    expect(
      resolveParentOrigin({
        isEmbedded: true,
        searchParams: new URLSearchParams(),
        referrer: "https://attacker.example.com/page",
        allowlist: "https://host.example.com",
      }),
    ).toBeNull();
  });

  it("allowlist 항목이 모두 잘못됐으면 아무 origin도 허용하지 않는다", () => {
    expect(
      resolveWithAllowlist("https://host.example.com", "host.example.com,*"),
    ).toBeNull();
  });

  it("임베드 상태가 false이면 referrer가 있어도 null을 반환한다", () => {
    expect(
      resolveParentOrigin({
        isEmbedded: false,
        searchParams: new URLSearchParams(),
        referrer: "https://host.example.com/page",
      }),
    ).toBeNull();
  });

  it("임베드 상태가 true이고 parentOrigin query가 있으면 origin을 정규화해 반환한다", () => {
    expect(
      resolveParentOrigin({
        isEmbedded: true,
        searchParams: new URLSearchParams(
          "parentOrigin=https://host.example.com/path?q=1",
        ),
        referrer: "",
      }),
    ).toBe("https://host.example.com");
  });

  it("임베드 상태가 true이고 parentOrigin이 없으면 referrer origin을 사용한다", () => {
    expect(
      resolveParentOrigin({
        isEmbedded: true,
        searchParams: new URLSearchParams(),
        referrer: "https://referrer.example.com/some/path",
      }),
    ).toBe("https://referrer.example.com");
  });

  it("부모 origin query가 referrer보다 우선한다", () => {
    expect(
      resolveParentOrigin({
        isEmbedded: true,
        searchParams: new URLSearchParams(
          "parentOrigin=https://query.example.com",
        ),
        referrer: "https://referrer.example.com",
      }),
    ).toBe("https://query.example.com");
  });

  it("잘못된 URL은 null을 반환한다", () => {
    expect(
      resolveParentOrigin({
        isEmbedded: true,
        searchParams: new URLSearchParams("parentOrigin=not-a-url"),
        referrer: "",
      }),
    ).toBeNull();
  });

  it("부모 origin이 * 이면 null을 반환한다", () => {
    expect(
      resolveParentOrigin({
        isEmbedded: true,
        searchParams: new URLSearchParams("parentOrigin=*"),
        referrer: "",
      }),
    ).toBeNull();
  });

  it("빈 referrer이면 null을 반환한다", () => {
    expect(
      resolveParentOrigin({
        isEmbedded: true,
        searchParams: new URLSearchParams(),
        referrer: "",
      }),
    ).toBeNull();
  });

  // RM-063: 비허용 parentOrigin query 값이 referrer로 fallback되지 않고 null을 반환해야 한다.
  it("parentOrigin=null 문자열은 null을 반환하며 referrer로 fallback하지 않는다", () => {
    expect(
      resolveParentOrigin({
        isEmbedded: true,
        searchParams: new URLSearchParams("parentOrigin=null"),
        referrer: "https://referrer.example.com",
      }),
    ).toBeNull();
  });

  it("parentOrigin이 빈 문자열이면 null을 반환한다", () => {
    expect(
      resolveParentOrigin({
        isEmbedded: true,
        searchParams: new URLSearchParams("parentOrigin="),
        referrer: "https://referrer.example.com",
      }),
    ).toBeNull();
  });

  it("parentOrigin=javascript:alert(1) 같은 비http scheme은 null을 반환한다", () => {
    expect(
      resolveParentOrigin({
        isEmbedded: true,
        // new URL("javascript:alert(1)").origin 은 "null" 문자열이다.
        searchParams: new URLSearchParams("parentOrigin=javascript:alert(1)"),
        referrer: "https://referrer.example.com",
      }),
    ).toBeNull();
  });

  it("referrer가 null 문자열이면 null을 반환한다", () => {
    expect(
      resolveParentOrigin({
        isEmbedded: true,
        searchParams: new URLSearchParams(),
        referrer: "null",
      }),
    ).toBeNull();
  });

  it("referrer가 * 이면 null을 반환한다", () => {
    expect(
      resolveParentOrigin({
        isEmbedded: true,
        searchParams: new URLSearchParams(),
        referrer: "*",
      }),
    ).toBeNull();
  });

  it("referrer가 유효하지 않은 URL이면 null을 반환한다", () => {
    expect(
      resolveParentOrigin({
        isEmbedded: true,
        searchParams: new URLSearchParams(),
        referrer: "not-a-valid-url",
      }),
    ).toBeNull();
  });
});

// ─── createValidatedImageEditorCommands 테스트 ────────────────────────────────

describe("검증된 Image Editor command 생성", () => {
  /**
   * 각 테스트에서 재사용하는 mock callback 세트.
   * vi.fn()으로 만들어 호출 여부를 검증한다.
   */
  function makeCallbacks() {
    return {
      updateImage: vi.fn().mockResolvedValue(undefined),
      setCropAspectRatios: vi.fn(),
      setImageMaxLength: vi.fn(),
      requestImageResult: vi.fn().mockResolvedValue({
        value: "data:image/png;base64,abc",
        width: 100,
        height: 100,
        mimeType: "image/png" as const,
      }),
      getStateSnapshot: vi.fn(async () => ({
        canApply: true,
        canCancelCrop: false,
        errorCode: null,
        hasImage: true,
        isDirty: false,
        isLoading: false,
        mode: "edit" as const,
      })),
      cancel: vi.fn().mockResolvedValue(undefined),
    };
  }

  it("이미지 업데이트에 null을 전달하면 invalid_args를 throw한다", async () => {
    const commands = createValidatedImageEditorCommands(makeCallbacks());
    await expect(
      commands.updateImage(null as unknown as string),
    ).rejects.toMatchObject({
      code: "invalid_args",
      command: "updateImage",
    });
  });

  it("추가 인자는 invalid_args를 throw한다", async () => {
    const callbacks = makeCallbacks();
    const commands = createValidatedImageEditorCommands(callbacks);
    // requestImageResult는 인자를 받지 않으므로 인자 전달 시 invalid_args
    await expect(
      (
        commands.requestImageResult as unknown as (
          ...args: unknown[]
        ) => Promise<unknown>
      )("extra"),
    ).rejects.toMatchObject({ code: "invalid_args" });
  });

  it("현재 편집 상태를 인자 없이 조회한다", async () => {
    const callbacks = makeCallbacks();
    const commands = createValidatedImageEditorCommands(callbacks);

    await expect(commands.getStateSnapshot()).resolves.toEqual({
      canApply: true,
      canCancelCrop: false,
      errorCode: null,
      hasImage: true,
      isDirty: false,
      isLoading: false,
      mode: "edit",
    });
    expect(callbacks.getStateSnapshot).toHaveBeenCalledTimes(1);
  });

  it("현재 상태 조회에 인자가 전달되면 invalid_args로 거절한다", async () => {
    const callbacks = makeCallbacks();
    const commands = createValidatedImageEditorCommands(callbacks);

    await expect(
      (
        commands.getStateSnapshot as unknown as (
          ...args: unknown[]
        ) => Promise<unknown>
      )("unexpected"),
    ).rejects.toMatchObject({ code: "invalid_args" });
    expect(callbacks.getStateSnapshot).not.toHaveBeenCalled();
  });

  it("유효한 updateImage string은 callback을 호출한다", async () => {
    const callbacks = makeCallbacks();
    const commands = createValidatedImageEditorCommands(callbacks);
    await commands.updateImage("data:image/png;base64,abc");
    expect(callbacks.updateImage).toHaveBeenCalledWith(
      "data:image/png;base64,abc",
    );
  });

  it("음수 maxLength는 invalid_args를 throw한다", async () => {
    const commands = createValidatedImageEditorCommands(makeCallbacks());
    await expect(commands.setImageMaxLength(-1)).rejects.toMatchObject({
      code: "invalid_args",
      command: "setImageMaxLength",
    });
  });

  it.each([8193, 100000, 1024.5, Number.POSITIVE_INFINITY])(
    "maxLength %s는 invalid_args로 거절하고 callback을 호출하지 않는다",
    async (maxLength) => {
      const callbacks = makeCallbacks();
      const commands = createValidatedImageEditorCommands(callbacks);
      await expect(commands.setImageMaxLength(maxLength)).rejects.toMatchObject(
        {
          code: "invalid_args",
          command: "setImageMaxLength",
        },
      );
      expect(callbacks.setImageMaxLength).not.toHaveBeenCalled();
    },
  );

  it.each([0, 1024, 8192])(
    "maxLength %s는 callback에 전달한다",
    async (maxLength) => {
      const callbacks = makeCallbacks();
      const commands = createValidatedImageEditorCommands(callbacks);
      await commands.setImageMaxLength(maxLength);
      expect(callbacks.setImageMaxLength).toHaveBeenCalledWith(maxLength);
    },
  );

  it("잘못된 ratio는 invalid_args를 throw한다", async () => {
    const commands = createValidatedImageEditorCommands(makeCallbacks());
    await expect(
      commands.setCropAspectRatios([{ key: "bad", ratio: -1 }]),
    ).rejects.toMatchObject({
      code: "invalid_args",
      command: "setCropAspectRatios",
    });
  });

  it("취소 command는 인자 없이 callback을 호출한다", async () => {
    const callbacks = makeCallbacks();
    const commands = createValidatedImageEditorCommands(callbacks);
    await commands.cancel();
    expect(callbacks.cancel).toHaveBeenCalledTimes(1);
    expect(callbacks.cancel).toHaveBeenCalledWith();
  });

  it("취소 command에 추가 인자를 전달하면 invalid_args를 throw한다", async () => {
    const callbacks = makeCallbacks();
    const commands = createValidatedImageEditorCommands(callbacks);
    // 와이어 시그니처는 인자가 없는 cancel이지만, host가 잘못된 args를 보냈을 때 validation이 막아야 한다.
    // 타입 시그니처를 우회해 추가 인자를 강제로 넘긴 뒤 invalid_args reject를 확인한다.
    await expect(
      (commands.cancel as unknown as (...args: unknown[]) => Promise<unknown>)(
        "extra",
      ),
    ).rejects.toMatchObject({ code: "invalid_args", command: "cancel" });
    expect(callbacks.cancel).not.toHaveBeenCalled();
  });

  // RM-062: createValidatedImageEditorCommands는 인자 검증 경계만 책임진다.
  // invalid_args를 만들어 reject할 뿐 lifecycle error notify(`sendError`)나
  // editor reducer dispatch는 절대 호출하지 않아야 host가 두 표면을 분리해
  // 처리할 수 있다. 검증 실패가 callback으로 새는지도 함께 확인한다.
  it("RM-062: invalid_args reject는 callback이나 lifecycle 부수 효과를 만들지 않는 순수 validation 경계다", async () => {
    const callbacks = makeCallbacks();
    const commands = createValidatedImageEditorCommands(callbacks);

    await expect(
      commands.updateImage(null as unknown as string),
    ).rejects.toMatchObject({ code: "invalid_args", command: "updateImage" });
    await expect(
      (
        commands.requestImageResult as unknown as (
          ...args: unknown[]
        ) => Promise<unknown>
      )("extra"),
    ).rejects.toMatchObject({
      code: "invalid_args",
      command: "requestImageResult",
    });
    await expect(commands.setImageMaxLength(-1)).rejects.toMatchObject({
      code: "invalid_args",
      command: "setImageMaxLength",
    });
    await expect(
      commands.setCropAspectRatios([{ key: "bad", ratio: 0 }]),
    ).rejects.toMatchObject({
      code: "invalid_args",
      command: "setCropAspectRatios",
    });
    await expect(
      (commands.cancel as unknown as (...args: unknown[]) => Promise<unknown>)(
        "extra",
      ),
    ).rejects.toMatchObject({ code: "invalid_args", command: "cancel" });

    // adapter 계층은 callback을 호출하지 않으므로 lifecycle error notify나 reducer
    // dispatch를 만들 도구 자체를 갖고 있지 않다. callback 미호출이 그 사실을 증명한다.
    expect(callbacks.updateImage).not.toHaveBeenCalled();
    expect(callbacks.setImageMaxLength).not.toHaveBeenCalled();
    expect(callbacks.setCropAspectRatios).not.toHaveBeenCalled();
    expect(callbacks.requestImageResult).not.toHaveBeenCalled();
    expect(callbacks.cancel).not.toHaveBeenCalled();
  });
});

// ─── createActiveHandle notify 테스트 ─────────────────────────────────────────

/**
 * createActiveHandle 테스트용 mock iframeHelper 생성 헬퍼.
 * iframecall 0.2.0부터 hook은 runner handle을 노출하지 않으므로 helper 인터페이스만 흉내낸다.
 * sendNotificationToHost/sendLifecycleReady 호출을 기록한다.
 */
function makeMockHelper() {
  return {
    helper: {
      sendNotificationToHost: vi.fn(),
      sendLifecycleReady: vi.fn(),
      debug: { subscribe: vi.fn(() => () => {}) },
    },
  };
}

describe("어댑터 notify 이름 검증", () => {
  it("상태 변경 전송은 sendNotificationToHost('stateChanged')를 호출한다", () => {
    const { helper } = makeMockHelper();
    const readySentRef = { current: false };
    const handle: ImageEditorProtocolHandle = createActiveHandle(
      helper,
      readySentRef,
    );
    const payload: EditorStateChangedPayload = {
      mode: "edit",
      hasImage: true,
      isDirty: false,
      isLoading: false,
      canApply: true,
      canCancelCrop: false,
      errorCode: null,
    };
    handle.sendStateChanged(payload);
    expect(helper.sendNotificationToHost).toHaveBeenCalledWith(
      "stateChanged",
      payload,
    );
  });

  it("이미지 결과 전송은 sendNotificationToHost('imageResult')를 호출한다", () => {
    const { helper } = makeMockHelper();
    const readySentRef = { current: false };
    const handle = createActiveHandle(helper, readySentRef);
    const result: EditorImageResult = {
      value: "data:image/png;base64,abc",
      width: 100,
      height: 50,
      mimeType: "image/png",
    };
    handle.sendImageResult(result);
    expect(helper.sendNotificationToHost).toHaveBeenCalledWith(
      "imageResult",
      result,
    );
  });

  it("에러 전송은 sendNotificationToHost('error')를 호출한다", () => {
    const { helper } = makeMockHelper();
    const readySentRef = { current: false };
    const handle = createActiveHandle(helper, readySentRef);
    handle.sendError({ code: "export_failed", message: "export error" });
    expect(helper.sendNotificationToHost).toHaveBeenCalledWith(
      "error",
      expect.objectContaining({ code: "export_failed" }),
    );
  });

  it("취소 전송은 sendNotificationToHost('cancel')를 호출한다", () => {
    const { helper } = makeMockHelper();
    const readySentRef = { current: false };
    const handle = createActiveHandle(helper, readySentRef);
    handle.sendCancel();
    expect(helper.sendNotificationToHost).toHaveBeenCalledWith(
      "cancel",
      undefined,
    );
  });

  it("초기 상태와 ready 전송은 sendLifecycleReady를 호출한다", () => {
    const { helper } = makeMockHelper();
    const readySentRef = { current: false };
    const handle = createActiveHandle(helper, readySentRef);
    const payload: EditorStateChangedPayload = {
      mode: "edit",
      hasImage: false,
      isDirty: false,
      isLoading: false,
      canApply: false,
      canCancelCrop: false,
      errorCode: null,
    };
    handle.sendInitialStateThenReady(payload);
    expect(helper.sendLifecycleReady).toHaveBeenCalledTimes(1);
  });
});

describe("초기 상태와 ready 전송 순서 및 멱등성", () => {
  it("상태 변경이 ready보다 먼저 전송된다", () => {
    const { helper } = makeMockHelper();
    const readySentRef = { current: false };
    const handle = createActiveHandle(helper, readySentRef);
    const payload: EditorStateChangedPayload = {
      mode: "edit",
      hasImage: true,
      isDirty: false,
      isLoading: false,
      canApply: true,
      canCancelCrop: false,
      errorCode: null,
    };
    handle.sendInitialStateThenReady(payload);

    // sendNotificationToHost가 sendLifecycleReady보다 먼저 호출되어야 한다.
    const sendNotificationOrder =
      helper.sendNotificationToHost.mock.invocationCallOrder[0] ?? 0;
    const sendReadyOrder =
      helper.sendLifecycleReady.mock.invocationCallOrder[0] ?? 0;
    expect(sendNotificationOrder).toBeGreaterThan(0);
    expect(sendReadyOrder).toBeGreaterThan(0);
    expect(sendNotificationOrder).toBeLessThan(sendReadyOrder);
    expect(helper.sendNotificationToHost).toHaveBeenCalledWith(
      "stateChanged",
      payload,
    );
  });

  it("두 번 호출해도 sendNotificationToHost와 sendLifecycleReady는 각 1회만 실행된다", () => {
    const { helper } = makeMockHelper();
    const readySentRef = { current: false };
    const handle = createActiveHandle(helper, readySentRef);
    const payload: EditorStateChangedPayload = {
      mode: "edit",
      hasImage: true,
      isDirty: false,
      isLoading: false,
      canApply: true,
      canCancelCrop: false,
      errorCode: null,
    };
    handle.sendInitialStateThenReady(payload);
    handle.sendInitialStateThenReady(payload);

    // stateChanged 1회 + ready 1회만 전송되어야 한다.
    expect(helper.sendNotificationToHost).toHaveBeenCalledTimes(1);
    expect(helper.sendLifecycleReady).toHaveBeenCalledTimes(1);
  });
});
