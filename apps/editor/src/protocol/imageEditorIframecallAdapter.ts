// iframecall adapter 경계.
// raw unknown[] 입력을 검증하고 SerializedIframeCallError를 생성하는 순수 함수만 둔다.
// 실제 runner 등록과 domain 연결은 상위 레이어에서 담당한다.

import type { SerializedIframeCallError } from "@cp949/iframecall/iframe";
import { MAX_IMAGE_OUTPUT_LENGTH } from "../image/imageSizePolicy";
import type { EditorProtocolErrorCode } from "./types";

export function createEditorProtocolError(
  code: EditorProtocolErrorCode,
  message: string,
  options?: { command?: string; details?: unknown },
): SerializedIframeCallError {
  return {
    code,
    message,
    ...(options?.command !== undefined && { command: options.command }),
    ...(options?.details !== undefined && { details: options.details }),
  };
}

// requestImageResult 차단 시 일관된 에러를 만들기 위한 헬퍼.
// reason에는 차단 이유(예: "no image loaded")를 그대로 전달한다.
export function createRequestImageResultBlockedError(
  reason: string,
): SerializedIframeCallError {
  return createEditorProtocolError("not_applicable", reason, {
    command: "requestImageResult",
  });
}

// iframecall runner가 handler를 호출하기 전 adapter handler 안에서 가장 먼저 호출한다.
// null 반환은 검증 통과, SerializedIframeCallError 반환은 즉시 reject 처리한다.
export function validateImageEditorCommandArgs(
  command: string,
  args: unknown[],
): SerializedIframeCallError | null {
  if (command === "updateImage") {
    if (args.length > 1) {
      return createEditorProtocolError(
        "invalid_args",
        "updateImage takes 0 or 1 argument",
        { command },
      );
    }
    if (args.length === 1 && args[0] !== undefined) {
      if (typeof args[0] !== "string") {
        return createEditorProtocolError(
          "invalid_args",
          "updateImage argument must be a string or undefined",
          { command },
        );
      }
    }
    return null;
  }

  if (command === "setCropAspectRatios") {
    if (args.length !== 1 || !Array.isArray(args[0])) {
      return createEditorProtocolError(
        "invalid_args",
        "setCropAspectRatios requires a ratios array",
        { command },
      );
    }
    const ratios = args[0] as unknown[];
    for (const item of ratios) {
      if (
        typeof item !== "object" ||
        item === null ||
        typeof (item as Record<string, unknown>).key !== "string" ||
        typeof (item as Record<string, unknown>).ratio !== "number" ||
        !Number.isFinite((item as Record<string, unknown>).ratio as number) ||
        ((item as Record<string, unknown>).ratio as number) <= 0
      ) {
        return createEditorProtocolError(
          "invalid_args",
          "invalid crop ratio in setCropAspectRatios",
          { command },
        );
      }
    }
    return null;
  }

  if (command === "setImageMaxLength") {
    if (args.length !== 1 || typeof args[0] !== "number") {
      return createEditorProtocolError(
        "invalid_args",
        "setImageMaxLength requires a number",
        { command },
      );
    }
    // 음수는 export 크기 정책이 모호하고, 상한 초과는 canvas 메모리 한도를 넘긴다.
    const maxLength = args[0];
    if (
      !Number.isInteger(maxLength) ||
      maxLength < 0 ||
      maxLength > MAX_IMAGE_OUTPUT_LENGTH
    ) {
      return createEditorProtocolError(
        "invalid_args",
        `setImageMaxLength must be an integer from 0 to ${MAX_IMAGE_OUTPUT_LENGTH}`,
        { command },
      );
    }
    return null;
  }

  if (command === "requestImageResult") {
    if (args.length !== 0) {
      return createEditorProtocolError(
        "invalid_args",
        "requestImageResult takes no arguments",
        { command },
      );
    }
    return null;
  }

  if (command === "getStateSnapshot") {
    if (args.length !== 0) {
      return createEditorProtocolError(
        "invalid_args",
        "getStateSnapshot takes no arguments",
        { command },
      );
    }

    return null;
  }

  if (command === "cancel") {
    if (args.length !== 0) {
      return createEditorProtocolError(
        "invalid_args",
        "cancel takes no arguments",
        { command },
      );
    }
    return null;
  }

  return null;
}
