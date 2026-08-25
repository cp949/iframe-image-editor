import type { FixtureSummary } from "./fixtures/types";
import { summarizeErrorPayload } from "./formatHostError";
import { toLocalContext } from "./hostShellMapping";
import type {
  ImageResultFixtureContext,
  ImageResultLocalContext,
  InFlightCommand,
  LastFixtureSnapshot,
} from "./hostShellTypes";
import type { LocalImageSummary } from "./localImages/types";
import type { EditorStateChangedPayload } from "./imageEditorProtocol";
import type { ControllerStatus } from "./useImageEditorController";

export type HostShellCapabilitiesInput = {
  controller: unknown | null;
  status: ControllerStatus;
  inFlightCommand: InFlightCommand | null;
  selectedFixtureSummary: FixtureSummary | undefined;
  editorState: EditorStateChangedPayload | null;
  lastFixture: LastFixtureSnapshot | null;
  lastLocalImage: LocalImageSummary | null;
};

export type HostShellCapabilities = {
  canRunCommand: boolean;
  canApply: boolean;
  canLoadFixture: boolean;
  canLoadLocalImage: boolean;
};

export type ImageResultInputContexts = {
  fixtureContext?: ImageResultFixtureContext;
  localContext?: ImageResultLocalContext;
};

/**
 * host 외부 action 버튼들의 활성화 규칙을 한곳에서 계산한다.
 * stale editorState와 실패 입력 컨텍스트가 Apply를 다시 열지 않도록 성공 입력 여부를 함께 본다.
 */
export const deriveHostShellCapabilities = ({
  controller,
  status,
  inFlightCommand,
  selectedFixtureSummary,
  editorState,
  lastFixture,
  lastLocalImage,
}: HostShellCapabilitiesInput): HostShellCapabilities => {
  const canRunCommand =
    controller !== null && status === "ready" && inFlightCommand === null;
  const hasCurrentSuccessfulInput =
    lastFixture?.status === "ok" || lastLocalImage?.status === "ok";
  const canApply =
    canRunCommand &&
    hasCurrentSuccessfulInput &&
    editorState?.canApply === true &&
    editorState.isLoading === false;

  return {
    canRunCommand,
    canApply,
    canLoadFixture: canRunCommand && selectedFixtureSummary !== undefined,
    canLoadLocalImage: canRunCommand,
  };
};

/**
 * controller lifecycle error를 화면에 노출할 짧은 code/message 문자열로 바꾼다.
 * 현재 lifecycle 상태와 error가 모두 맞을 때만 값을 만든다.
 */
export const formatLifecycleErrorDetail = (
  status: ControllerStatus,
  expectedStatus: ControllerStatus,
  error: unknown,
): string | null => {
  if (status !== expectedStatus || !error) return null;
  const summary = summarizeErrorPayload(error);
  return `${summary.code} / ${summary.message}`;
};

/**
 * requestImageResult response에 붙일 직전 입력 컨텍스트를 선택한다.
 * fixture와 local snapshot이 실수로 동시에 살아 있으면 fixture를 우선해 기존 hook 계약을 유지한다.
 */
export const deriveImageResultInputContexts = (
  lastFixture: LastFixtureSnapshot | null,
  lastLocalImage: LocalImageSummary | null,
): ImageResultInputContexts => {
  const fixtureContext: ImageResultFixtureContext | undefined =
    lastFixture && lastFixture.status === "ok"
      ? {
          id: lastFixture.id,
          label: lastFixture.label,
          category: lastFixture.category,
          expected: lastFixture.expected,
          source: "load-success",
        }
      : undefined;
  const localContext: ImageResultLocalContext | undefined =
    !fixtureContext && lastLocalImage && lastLocalImage.status === "ok"
      ? toLocalContext(lastLocalImage)
      : undefined;

  return { fixtureContext, localContext };
};
