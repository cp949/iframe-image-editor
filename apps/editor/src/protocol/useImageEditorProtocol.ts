// iframe embedded context에서 host와 iframecall 프로토콜로 통신하는 adapter hook.
// command class는 별도 모듈에 두고, 이 파일은 runner 활성화와 outbound handle 생성을 맡는다.

import type { IframeHelper } from "@cp949/iframecall/iframe";
import { useIframeCallRunner } from "@cp949/iframecall/iframe";
import { useRef, useState } from "react";
import { createEditorProtocolError } from "./imageEditorIframecallAdapter";
import {
  ImageEditorCommandsImpl,
  type ImageEditorProtocolCommands,
} from "./imageEditorProtocolCommands";
import type {
  EditorImageResult,
  EditorStateChangedPayload,
  ImageEditorCommands,
  ImageEditorNotifications,
} from "./types";

export type { ImageEditorProtocolCommands } from "./imageEditorProtocolCommands";

export type EditorLifecycleErrorCode =
  | "invalid_image"
  | "image_decode_failed"
  | "image_too_large"
  | "export_failed";

export type ImageEditorProtocolErrorInput = {
  readonly code: EditorLifecycleErrorCode;
  readonly message: string;
  readonly command?: string;
  readonly details?: unknown;
};

// iframecall 0.2.0부터 useIframeCallRunner는 runner handle을 외부로 노출하지 않으므로
// terminated/dispose 호출이 불가능하다. 도메인 코드에서도 호출처가 없어 인터페이스에서 제거한다.
// runner lifecycle 정리는 hook이 unmount 시점에 자동으로 수행한다.
export type ImageEditorProtocolHandle = {
  readonly isActive: boolean;
  readonly sendInitialStateThenReady: (
    payload: EditorStateChangedPayload,
  ) => void;
  readonly sendStateChanged: (payload: EditorStateChangedPayload) => void;
  readonly sendImageResult: (payload: EditorImageResult) => void;
  readonly sendError: (error: ImageEditorProtocolErrorInput) => void;
  readonly sendCancel: () => void;
};

/**
 * embedded iframe context에서 parent origin을 결정한다.
 * standalone page이거나 origin을 특정할 수 없으면 null을 반환한다.
 * allowlist가 있으면 목록에 없는 origin도 null로 거절한다.
 */
export function resolveParentOrigin(input: {
  isEmbedded: boolean;
  searchParams: URLSearchParams;
  referrer: string;

  /** 쉼표로 구분한 허용 origin 목록. 비어 있으면 제한 없음 */
  allowlist?: string;
}): string | null {
  if (!input.isEmbedded) return null;

  const queryOrigin = input.searchParams.get("parentOrigin");
  const origin = parseOrigin(queryOrigin ?? input.referrer);
  if (origin === null) return null;

  return isAllowedOrigin(origin, input.allowlist) ? origin : null;
}

/**
 * build 설정의 allowlist와 대조한다.
 * 설정했지만 유효한 항목이 하나도 없으면 오타가 전체 허용이 되지 않게 모두 거절한다.
 */
function isAllowedOrigin(origin: string, allowlist: string | undefined) {
  if (!allowlist?.trim()) return true;
  return allowlist.split(",").some((entry) => parseOrigin(entry) === origin);
}

function parseOrigin(value: string): string | null {
  try {
    const url = new URL(value);
    const origin = url.origin;
    if (!origin || origin === "null" || origin === "*") return null;
    return origin;
  } catch {
    return null;
  }
}

// createActiveHandle이 기대하는 helper 타입 alias.
// iframecall 0.2.0부터 useIframeCallRunner가 runner 대신 iframeHelper만 노출한다.
type ProtocolIframeHelper = IframeHelper<ImageEditorNotifications>;

/**
 * iframeHelper를 감싸 editor protocol의 outbound notify 인터페이스를 제공한다.
 * sendInitialStateThenReady는 한 번만 실행되며 stateChanged → ready 순서를 보장한다.
 */
export function createActiveHandle(
  helper: ProtocolIframeHelper,
  readySentRef: { current: boolean },
): ImageEditorProtocolHandle {
  return {
    isActive: true,
    sendInitialStateThenReady(payload: EditorStateChangedPayload) {
      if (readySentRef.current) return;
      readySentRef.current = true;
      helper.sendNotificationToHost("stateChanged", payload);
      helper.sendLifecycleReady();
    },
    sendStateChanged(payload: EditorStateChangedPayload) {
      helper.sendNotificationToHost("stateChanged", payload);
    },
    sendImageResult(payload: EditorImageResult) {
      helper.sendNotificationToHost("imageResult", payload);
    },
    sendError(error: ImageEditorProtocolErrorInput) {
      const serialized = createEditorProtocolError(error.code, error.message, {
        command: error.command,
        details: error.details,
      });
      helper.sendNotificationToHost("error", serialized);
    },
    sendCancel() {
      helper.sendNotificationToHost("cancel", undefined);
    },
  };
}

/**
 * standalone 환경이거나 origin을 특정할 수 없을 때 반환하는 no-op handle.
 * isActive가 false이므로 상위 컴포넌트에서 embedded 여부를 판단할 수 있다.
 */
export function createNoopHandle(): ImageEditorProtocolHandle {
  return {
    isActive: false,
    sendInitialStateThenReady: () => {},
    sendStateChanged: () => {},
    sendImageResult: () => {},
    sendError: () => {},
    sendCancel: () => {},
  };
}

/**
 * embedded iframe에서는 iframecall runner를 활성화하고, standalone에서는 no-op handle을 반환한다.
 * callbacks는 ref로 고정해 runner 재생성 없이 최신 editor 동작을 command instance에 연결한다.
 */
export function useImageEditorProtocol(
  callbacks: ImageEditorProtocolCommands,
): ImageEditorProtocolHandle {
  // callbacks는 매 render마다 새 참조가 오므로 ref로 보관해 runner 재생성 없이 최신값을 참조한다.
  const callbacksRef = useRef(callbacks);
  callbacksRef.current = callbacks;

  // noop handle을 stable ref로 관리해 runner 초기화 전후 참조 동등성을 유지한다.
  const noopHandleRef = useRef<ImageEditorProtocolHandle>(createNoopHandle());

  // standalone 여부를 mount 시 한 번 판별한다.
  const [targetOrigin] = useState<string | null>(() => {
    if (typeof window === "undefined") return null;
    const isEmbedded = window.parent !== window;
    const searchParams = new URLSearchParams(window.location.search);
    return resolveParentOrigin({
      isEmbedded,
      searchParams,
      referrer: document.referrer,
      allowlist: import.meta.env.VITE_ALLOWED_PARENT_ORIGINS,
    });
  });

  // runner는 targetOrigin이 있을 때만 생성한다.
  // iframecall 0.2.0부터 hook은 runner handle을 노출하지 않고 commands/iframeHelper만 돌려준다.
  const { iframeHelper, commands, isActive } = useIframeCallRunner<
    ImageEditorCommands,
    ImageEditorNotifications
  >(
    targetOrigin !== null
      ? {
          targetOrigin,
          allowedOrigins: [targetOrigin],
          Commands: ImageEditorCommandsImpl,
        }
      : // standalone이면 runner는 생성되어 isActive도 true가 되지만,
        // 아래 targetOrigin === null 가드에서 noop handle을 반환해 외부에는 inactive로 노출된다.
        // 이때 runner는 살아 있지만 allowedOrigins: []로 inbound 메시지가 모두 무시된다.
        {
          targetOrigin: "https://noop.internal",
          allowedOrigins: [],
          Commands: ImageEditorCommandsImpl,
        },
  );

  const handleRef = useRef<ImageEditorProtocolHandle | null>(null);
  // helper reference identity로 runner 재생성을 감지한다 (이전 RunnerHandle 추적과 동일한 의미).
  const handleHelperRef = useRef<ProtocolIframeHelper | null>(null);
  const readySentRef = useRef(false);

  // runner가 없거나 standalone이면 noop handle을 반환한다.
  if (targetOrigin === null || !isActive || !iframeHelper || !commands) {
    return noopHandleRef.current;
  }

  // Commands instance field에 최신 callbacksRef를 직접 할당 (prototype setter 없음).
  // runner 활성화 렌더에서 바로 real handle을 반환해야 host ready notify가 누락되지 않는다.
  (commands as ImageEditorCommandsImpl).callbacksRef = callbacksRef;

  if (handleRef.current === null || handleHelperRef.current !== iframeHelper) {
    readySentRef.current = false;
    handleHelperRef.current = iframeHelper;
    handleRef.current = createActiveHandle(iframeHelper, readySentRef);
  }

  return handleRef.current;
}
