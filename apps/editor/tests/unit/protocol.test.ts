/**
 * editor public protocol 계약 검증.
 *
 * iframecall adapter용 mapper/validator(createStateChangedPayload,
 * createImageResultPayload, createEditorProtocolError,
 * validateImageEditorCommandArgs 등)가 명세대로 동작하는지 고정한다.
 */

import { describe, expect, it } from "vitest";
import {
  createImageResultPayload,
  createStateChangedPayload,
} from "../../src/protocol/messages";
import {
  createEditorProtocolError,
  createRequestImageResultBlockedError,
  validateImageEditorCommandArgs,
} from "../../src/protocol/imageEditorIframecallAdapter";
import type {
  EditorProtocolErrorCode,
  EditorStateChangedPayload,
} from "../../src/protocol/types";
import type { EditorStateSnapshot } from "../../src/state/editorState";

// ─── iframecall adapter mapper 테스트 ────────────────────────────────────

/**
 * createStateChangedPayload 테스트용 snapshot 생성 헬퍼.
 * 기본값을 오버라이드해 특정 필드만 변경한 snapshot을 만들 때 사용한다.
 */
function makeSnapshot(
  overrides: Partial<EditorStateSnapshot> = {},
): EditorStateSnapshot {
  return {
    routeMode: "create",
    uiMode: "embedded",
    mode: "edit",
    editorMode: "edit",
    hasImage: true,
    isDirty: false,
    isLoading: false,
    isExporting: false,
    canApply: true,
    canCancelCrop: false,
    canEnterCrop: true,
    errorCode: null,
    ...overrides,
  };
}

describe("상태 변경 payload 생성", () => {
  it("공개 필드만 포함하고 내부 필드(routeMode, uiMode, editorMode, isExporting)는 제외한다", () => {
    const payload = createStateChangedPayload(makeSnapshot());
    expect(payload).toEqual({
      mode: "edit",
      hasImage: true,
      isDirty: false,
      isLoading: false,
      canApply: true,
      canCancelCrop: false,
      errorCode: null,
    });
    expect(payload).not.toHaveProperty("routeMode");
    expect(payload).not.toHaveProperty("uiMode");
    expect(payload).not.toHaveProperty("editorMode");
    expect(payload).not.toHaveProperty("isExporting");
  });

  it("RM-060 공개 payload는 정확히 7개 key 집합만 노출한다", () => {
    // host shell 이 의존하는 public field set 을 강하게 고정한다.
    // 신규 field 추가는 RM-060 범위 밖이므로 이 단언이 무너지면 별도 RM 으로 합의해야 한다.
    // 이 단언은 위쪽 toEqual 단언과 의도가 다르다: 신규 field 추가를 키 집합 단위에서
    // 한 번 더 막기 위한 lock 이므로 두 테스트를 합치지 마라.
    const payload = createStateChangedPayload(makeSnapshot());
    expect(Object.keys(payload).sort()).toEqual([
      "canApply",
      "canCancelCrop",
      "errorCode",
      "hasImage",
      "isDirty",
      "isLoading",
      "mode",
    ]);
  });

  it("crop 모드 snapshot 은 mode='crop', canApply=false, canCancelCrop=true 로 노출한다", () => {
    // RM-060 외부 Apply 비활성화 정책의 protocol 계층 단언.
    // reducer 단언은 editorReducer.test.ts 가, e2e 단언은 rm005-protocol.spec.ts 가 책임진다.
    const payload = createStateChangedPayload(
      makeSnapshot({
        mode: "crop",
        editorMode: "crop",
        canApply: false,
        canCancelCrop: true,
      }),
    );
    expect(payload.mode).toBe("crop");
    expect(payload.canApply).toBe(false);
    expect(payload.canCancelCrop).toBe(true);
  });

  it("error 상태는 errorCode 를 그대로 보존하고 canApply 를 false 로 노출한다", () => {
    // host shell 이 errorCode 로 error UI 를 표시하고 동시에 Apply 를 비활성화할 수 있도록
    // protocol payload 계층에서도 두 값이 함께 살아남는지 확인한다.
    const payload = createStateChangedPayload(
      makeSnapshot({
        canApply: false,
        errorCode: "image_decode_failed",
      }),
    );
    expect(payload.errorCode).toBe("image_decode_failed");
    expect(payload.canApply).toBe(false);
  });

  it("로딩이 false이고 exporting이 true이면 isLoading을 true로 노출한다", () => {
    const payload = createStateChangedPayload(
      makeSnapshot({ isLoading: false, isExporting: true }),
    );
    expect(payload.isLoading).toBe(true);
  });

  it("로딩과 exporting 모두 true이면 isLoading을 true로 노출한다", () => {
    const payload = createStateChangedPayload(
      makeSnapshot({ isLoading: true, isExporting: true }),
    );
    expect(payload.isLoading).toBe(true);
  });

  it("로딩과 exporting 모두 false이면 isLoading을 false로 노출한다", () => {
    const payload = createStateChangedPayload(
      makeSnapshot({ isLoading: false, isExporting: false }),
    );
    expect(payload.isLoading).toBe(false);
  });
});

describe("이미지 결과 payload 생성", () => {
  it("값과 크기 및 고정 mimeType을 포함한 payload를 반환한다", () => {
    expect(
      createImageResultPayload("data:image/png;base64,abc", 800, 600),
    ).toEqual({
      value: "data:image/png;base64,abc",
      width: 800,
      height: 600,
      mimeType: "image/png",
    });
  });

  it("RM-061 공개 result payload는 정확히 4개 key 집합만 노출한다", () => {
    // host shell이 의존하는 public field set을 강하게 고정한다.
    // 신규 field 추가는 RM-061 범위 밖이므로 이 단언이 무너지면 별도 RM으로 합의해야 한다.
    // 이 단언은 위쪽 toEqual 단언과 의도가 다르다: 신규 field 추가를 키 집합 단위에서
    // 한 번 더 막기 위한 lock이므로 두 테스트를 합치지 마라.
    const payload = createImageResultPayload(
      "data:image/png;base64,abc",
      800,
      600,
    );
    expect(Object.keys(payload).sort()).toEqual([
      "height",
      "mimeType",
      "value",
      "width",
    ]);
  });

  it("결과 payload는 PNG와 SVG MIME을 모두 표현할 수 있다", () => {
    // wire 계층에서 SVG/PNG union을 동시에 받아낼 수 있어야 한다.
    // 신규 mimeType이 추가되려면 host-test 타입과 함께 갱신해야 하므로
    // 두 MIME 모두에서 helper가 동일한 4개 필드만 만든다는 사실을 잠근다.
    const png = createImageResultPayload("data:image/png;base64,a", 1, 1);
    const svg = createImageResultPayload(
      "data:image/svg+xml;charset=utf-8,%3Csvg/%3E",
      10,
      20,
      "image/svg+xml",
    );

    expect(png.mimeType).toBe("image/png");
    expect(svg.mimeType).toBe("image/svg+xml");
    expect(Object.keys(png).sort()).toEqual([
      "height",
      "mimeType",
      "value",
      "width",
    ]);
    expect(Object.keys(svg).sort()).toEqual([
      "height",
      "mimeType",
      "value",
      "width",
    ]);
  });
});

// ─── iframecall adapter 에러 생성 테스트 ──────────────────────────────────

describe("검증: editor protocol 에러 생성", () => {
  it("직렬화된 iframecall 에러 shape을 반환한다", () => {
    const err = createEditorProtocolError("export_failed", "export error");
    expect(err).toEqual({ code: "export_failed", message: "export error" });
  });

  it("각 에러 코드를 그대로 보존한다", () => {
    const codes = [
      "invalid_image",
      "image_decode_failed",
      "image_too_large",
      "export_failed",
      "not_applicable",
      "invalid_args",
    ] as const;
    for (const code of codes) {
      expect(createEditorProtocolError(code, "msg").code).toBe(code);
    }
  });

  it("동작: command 옵션을 포함하면 command 필드가 추가된다", () => {
    const err = createEditorProtocolError("invalid_args", "bad arg", {
      command: "updateImage",
    });
    expect(err.command).toBe("updateImage");
  });

  it("동작: details 옵션을 포함하면 details 필드가 추가된다", () => {
    const err = createEditorProtocolError("invalid_args", "bad arg", {
      details: { received: 42 },
    });
    expect(err.details).toEqual({ received: 42 });
  });

  it("옵션 없이 생성하면 command, details 필드가 없다", () => {
    const err = createEditorProtocolError("not_applicable", "blocked");
    expect(err).not.toHaveProperty("command");
    expect(err).not.toHaveProperty("details");
  });
});

describe("이미지 결과 요청 차단 에러 생성", () => {
  it("동작: code가 not_applicable이고 command가 requestImageResult인 에러를 반환한다", () => {
    const err = createRequestImageResultBlockedError("no image loaded");
    expect(err.code).toBe("not_applicable");
    expect(err.command).toBe("requestImageResult");
    expect(err.message).toBe("no image loaded");
  });
});

// ─── RM-062: public error code 분리 정책 ─────────────────────────────────
//
// host UI가 lifecycle error notify(`error`)와 stateChanged.errorCode를
// command response error와 명확히 분리해 처리할 수 있도록, 두 표면이
// 어떤 code를 노출해야 하는지 타입과 값 단위에서 함께 잠근다.
// `unsupported_format`은 image pipeline 내부 후보 코드일 뿐 public protocol
// 표면에는 등장하지 않는다는 정책을 같은 단언 묶음에서 못 박는다.

describe("검증: RM-062 public error code 표면 분리", () => {
  /**
   * 두 string-literal union 타입이 동일한 멤버 집합인지 컴파일 타임에 검증하는 헬퍼.
   * 양방향 assignability를 강제해 lifecycle/response 표면의 union 정의가 정확히
   * 의도한 코드 집합으로만 구성됐는지 잠근다.
   */
  type Equals<A, B> =
    (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2
      ? true
      : false;

  it("stateChanged.errorCode는 lifecycle 4종과 null만 노출하고 response-only 코드는 포함하지 않는다", () => {
    // EditorStateChangedPayload.errorCode union이 정확히 4 lifecycle code + null인지
    // 컴파일 타임에 단언한다. response-only 코드(not_applicable, invalid_args)가
    // 끼면 union이 달라지므로 이 assertion이 type 오류로 깨진다.
    type ExpectedLifecycleErrorCode =
      | "invalid_image"
      | "image_decode_failed"
      | "image_too_large"
      | "export_failed"
      | null;
    const _typeLock: Equals<
      EditorStateChangedPayload["errorCode"],
      ExpectedLifecycleErrorCode
    > = true;
    void _typeLock;

    // 런타임 비교로 한 번 더 잠근다.
    const lifecycleCodes: NonNullable<
      EditorStateChangedPayload["errorCode"]
    >[] = [
      "invalid_image",
      "image_decode_failed",
      "image_too_large",
      "export_failed",
    ];
    expect(new Set(lifecycleCodes).size).toBe(4);
    expect(lifecycleCodes as readonly string[]).not.toContain("not_applicable");
    expect(lifecycleCodes as readonly string[]).not.toContain("invalid_args");
  });

  it("EditorProtocolErrorCode는 lifecycle 4종에 not_applicable과 invalid_args를 더한 6종 집합이다", () => {
    // command response error 표면은 lifecycle code를 포함하면서 추가로
    // not_applicable, invalid_args를 받는다. 새 response-only code를 도입하면
    // 이 단언이 깨져 host 분기 정책을 동시에 점검하게 한다.
    type ExpectedProtocolErrorCode =
      | "invalid_image"
      | "image_decode_failed"
      | "image_too_large"
      | "export_failed"
      | "not_applicable"
      | "invalid_args";
    const _typeLock: Equals<
      EditorProtocolErrorCode,
      ExpectedProtocolErrorCode
    > = true;
    void _typeLock;

    const responseCodes: EditorProtocolErrorCode[] = [
      "invalid_image",
      "image_decode_failed",
      "image_too_large",
      "export_failed",
      "not_applicable",
      "invalid_args",
    ];
    expect(new Set(responseCodes).size).toBe(6);
    for (const code of responseCodes) {
      expect(createEditorProtocolError(code, "msg").code).toBe(code);
    }
  });

  it("unsupported_format은 public EditorProtocolErrorCode union에 포함되지 않는다", () => {
    // image pipeline 내부 후보 코드(`unsupported_format`)는 host에 직접 노출하지 않는다.
    // host에 도달할 때는 image_decode_failed로 통일되며, 이 정책은
    // editorProtocolOrchestration.test.ts의 매핑 테스트와 함께 잠긴다.
    // 컴파일 타임 단언으로 union 분리도 함께 보호한다.
    type IsPublicCode = "unsupported_format" extends EditorProtocolErrorCode
      ? true
      : false;
    const _typeLock: Equals<IsPublicCode, false> = true;
    void _typeLock;

    // 런타임에서도 createEditorProtocolError가 받는 코드 목록에 포함되지 않음을 확인한다.
    const publicCodes: readonly string[] = [
      "invalid_image",
      "image_decode_failed",
      "image_too_large",
      "export_failed",
      "not_applicable",
      "invalid_args",
    ];
    expect(publicCodes).not.toContain("unsupported_format");
  });
});

// ─── validateImageEditorCommandArgs 테스트 ────────────────────────────────

describe("Image Editor command 인자 검증", () => {
  describe("이미지 업데이트 인자", () => {
    it("인자 없이 호출하면 null을 반환한다", () => {
      expect(validateImageEditorCommandArgs("updateImage", [])).toBeNull();
    });

    it("문자열 인자 하나는 유효하다", () => {
      expect(
        validateImageEditorCommandArgs("updateImage", [
          "data:image/png;base64,a",
        ]),
      ).toBeNull();
    });

    it("동작: undefined 인자 하나는 유효하다", () => {
      expect(
        validateImageEditorCommandArgs("updateImage", [undefined]),
      ).toBeNull();
    });

    it("동작: null 인자이면 invalid_args 에러를 반환한다", () => {
      const err = validateImageEditorCommandArgs("updateImage", [null]);
      expect(err?.code).toBe("invalid_args");
      expect(err?.command).toBe("updateImage");
    });

    it("인자가 2개 이상이면 invalid_args 에러를 반환한다", () => {
      const err = validateImageEditorCommandArgs("updateImage", ["a", "b"]);
      expect(err?.code).toBe("invalid_args");
    });
  });

  describe("자르기 비율 설정 인자", () => {
    it("유효한 ratios 배열은 null을 반환한다", () => {
      expect(
        validateImageEditorCommandArgs("setCropAspectRatios", [
          [{ key: "square", ratio: 1 }],
        ]),
      ).toBeNull();
    });

    it("빈 배열은 유효하다", () => {
      expect(
        validateImageEditorCommandArgs("setCropAspectRatios", [[]]),
      ).toBeNull();
    });

    it("배열 인자 없이 호출하면 invalid_args 에러를 반환한다", () => {
      const err = validateImageEditorCommandArgs("setCropAspectRatios", []);
      expect(err?.code).toBe("invalid_args");
    });

    it("동작: ratio가 0인 항목이 있으면 invalid_args 에러를 반환한다", () => {
      const err = validateImageEditorCommandArgs("setCropAspectRatios", [
        [{ key: "bad", ratio: 0 }],
      ]);
      expect(err?.code).toBe("invalid_args");
    });

    it("동작: ratio가 음수이면 invalid_args 에러를 반환한다", () => {
      const err = validateImageEditorCommandArgs("setCropAspectRatios", [
        [{ key: "neg", ratio: -1 }],
      ]);
      expect(err?.code).toBe("invalid_args");
    });

    it("동작: ratio가 NaN이면 invalid_args 에러를 반환한다", () => {
      const err = validateImageEditorCommandArgs("setCropAspectRatios", [
        [{ key: "nan", ratio: NaN }],
      ]);
      expect(err?.code).toBe("invalid_args");
    });

    it("동작: key가 없는 항목이 있으면 invalid_args 에러를 반환한다", () => {
      const err = validateImageEditorCommandArgs("setCropAspectRatios", [
        [{ ratio: 1 }],
      ]);
      expect(err?.code).toBe("invalid_args");
    });
  });

  describe("이미지 최대 길이 설정 인자", () => {
    it("양수 maxLength는 null을 반환한다", () => {
      expect(
        validateImageEditorCommandArgs("setImageMaxLength", [1024]),
      ).toBeNull();
    });

    it("0은 유효하다", () => {
      expect(
        validateImageEditorCommandArgs("setImageMaxLength", [0]),
      ).toBeNull();
    });

    it("동작: Infinity는 invalid_args 에러를 반환한다", () => {
      const err = validateImageEditorCommandArgs("setImageMaxLength", [
        Infinity,
      ]);
      expect(err?.code).toBe("invalid_args");
    });

    it("동작: NaN은 invalid_args 에러를 반환한다", () => {
      const err = validateImageEditorCommandArgs("setImageMaxLength", [NaN]);
      expect(err?.code).toBe("invalid_args");
    });

    it("음수는 invalid_args 에러를 반환한다", () => {
      const err = validateImageEditorCommandArgs("setImageMaxLength", [-1]);
      expect(err?.code).toBe("invalid_args");
    });

    it("인자 없이 호출하면 invalid_args 에러를 반환한다", () => {
      const err = validateImageEditorCommandArgs("setImageMaxLength", []);
      expect(err?.code).toBe("invalid_args");
    });

    it("문자열 인자이면 invalid_args 에러를 반환한다", () => {
      const err = validateImageEditorCommandArgs("setImageMaxLength", ["100"]);
      expect(err?.code).toBe("invalid_args");
    });
  });

  describe("이미지 결과 요청 인자", () => {
    it("인자 없이 호출하면 null을 반환한다", () => {
      expect(
        validateImageEditorCommandArgs("requestImageResult", []),
      ).toBeNull();
    });

    it("예상치 못한 인자가 있으면 invalid_args 에러를 반환한다", () => {
      const err = validateImageEditorCommandArgs("requestImageResult", [
        "extra",
      ]);
      expect(err?.code).toBe("invalid_args");
      expect(err?.command).toBe("requestImageResult");
    });
  });

  describe("알 수 없는 command", () => {
    it("알 수 없는 command는 null을 반환한다", () => {
      expect(
        validateImageEditorCommandArgs("unknownCommand", ["anything"]),
      ).toBeNull();
    });
  });
});
