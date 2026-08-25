import {
  type IframeCallControllerStatus,
  type UseIframeCallControllerResult,
  useIframeCallController,
} from "@cp949/iframecall/host";
import { useCallback, useMemo, useState } from "react";
import type {
  ImageEditorCommands,
  ImageEditorNotifications,
} from "./imageEditorProtocol";

export type ControllerStatus = IframeCallControllerStatus;
type ImageEditorIframeControllerResult = UseIframeCallControllerResult<
  ImageEditorCommands,
  ImageEditorNotifications
>;

export type ImageEditorControllerHandle = {
  iframeRef: ImageEditorIframeControllerResult["iframeRef"];
  controller: ImageEditorIframeControllerResult["controller"];
  status: ImageEditorIframeControllerResult["status"];
  terminationError: ImageEditorIframeControllerResult["terminationError"];
  readyError: ImageEditorIframeControllerResult["readyError"];
  targetOrigin: string;
  // controller와 notification 구독이 모두 붙은 뒤에만 실제 editor URL로 전환하기 위한 src 값.
  // null이면 iframe은 about:blank에 머물러 ready notify를 너무 일찍 보내지 않는다.
  iframeSrc: string | null;
  // page가 notification 구독을 마친 뒤 호출해 iframe navigation을 시작한다.
  loadEditorIframe: () => void;
};

// targetOrigin 검증용. wildcard나 빈 값이 들어오면 controller 생성 시 거부되므로 fallback으로 떨어뜨린다.
const isUsableOrigin = (origin: string) =>
  origin.length > 0 && origin !== "null";

// iframeUrl과 fallback URL에서 origin을 추출한다. 외부 입력이 잘못된 형태일 수 있으므로
// URL 생성 단계에서 throw가 발생하면 fallback으로 내려간다.
const resolveTargetOrigin = (
  iframeUrl: string,
  fallbackUrl: string,
): string => {
  try {
    const origin = new URL(iframeUrl).origin;
    if (isUsableOrigin(origin)) {
      return origin;
    }
  } catch {
    // fall through to fallback
  }
  // fallback URL은 개발자가 통제하는 상수이므로 여기서도 실패하면 그건 설정 버그다.
  return new URL(fallbackUrl).origin;
};

export type UseImageEditorControllerOptions = {
  iframeUrl: string;
  fallbackUrl: string;
};

/**
 * iframe element가 attach된 시점부터 host controller lifecycle을 React 상태로 노출한다.
 * iframeUrl이 바뀌면 기존 controller를 dispose하고 다시 생성한다.
 *
 * 주의: ready promise reject와 terminated promise resolve는 unmount 이후에 도착할 수 있다.
 * effect cleanup 시 cancel flag를 세워 stale state set을 막는다.
 */
export function useImageEditorController({
  iframeUrl,
  fallbackUrl,
}: UseImageEditorControllerOptions): ImageEditorControllerHandle {
  // resolveTargetOrigin은 URL 파싱을 동반하므로 입력이 바뀔 때만 다시 계산한다.
  // 매 렌더 호출되면 동일 origin을 매번 재계산하므로 useMemo로 안정화한다.
  const targetOrigin = useMemo(
    () => resolveTargetOrigin(iframeUrl, fallbackUrl),
    [iframeUrl, fallbackUrl],
  );

  const { iframeRef, controller, status, terminationError, readyError } =
    useIframeCallController<ImageEditorCommands, ImageEditorNotifications>({
      targetOrigin,
    });

  const [loadedIframe, setLoadedIframe] = useState<{
    readonly url: string;
  } | null>(null);

  const loadEditorIframe = useCallback(() => {
    setLoadedIframe({ url: iframeUrl });
  }, [iframeUrl]);

  const iframeSrc = loadedIframe?.url === iframeUrl ? loadedIframe.url : null;

  return {
    iframeRef,
    controller,
    status,
    terminationError,
    readyError,
    targetOrigin,
    iframeSrc,
    loadEditorIframe,
  };
}
