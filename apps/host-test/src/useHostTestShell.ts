import {
  type ChangeEvent,
  type Dispatch,
  type DragEvent,
  type SetStateAction,
  useCallback,
  useMemo,
  useState,
} from "react";

import { FIXTURE_CATALOG } from "./fixtures/catalog";
import { type FixtureSummary, toFixtureSummary } from "./fixtures/types";
import {
  type FormattedErrorEntry,
  summarizeCommandError,
} from "./formatHostError";
import {
  deriveHostShellCapabilities,
  formatLifecycleErrorDetail,
} from "./hostShellCapabilities";
import {
  DEFAULT_FIXTURE_ID,
  type ImageResultEntry,
  type InFlightCommand,
  type LastCommandOutcome,
  type LastFixtureSnapshot,
} from "./hostShellTypes";
import type { LocalImageSummary } from "./localImages/types";
import type { EditorStateChangedPayload } from "./imageEditorProtocol";
import { useHostCommandRunner } from "./useHostCommandRunner";
import { useHostControllerNotifications } from "./useHostControllerNotifications";
import { useHostFixtureCommands } from "./useHostFixtureCommands";
import { useHostImageResultCommand } from "./useHostImageResultCommand";
import { useHostLocalImageInput } from "./useHostLocalImageInput";
import type { ImageEditorControllerHandle } from "./useImageEditorController";

export type UseHostTestShellOptions = Pick<
  ImageEditorControllerHandle,
  | "controller"
  | "status"
  | "readyError"
  | "terminationError"
  | "loadEditorIframe"
>;

export type UseHostTestShellResult = {
  editorState: EditorStateChangedPayload | null;
  lastCommand: LastCommandOutcome | null;
  lastError: FormattedErrorEntry | null;
  lastCancelTs: number | null;
  inFlightCommand: InFlightCommand | null;
  lastImageResult: ImageResultEntry | null;
  selectedFixtureId: string;
  setSelectedFixtureId: Dispatch<SetStateAction<string>>;
  lastFixture: LastFixtureSnapshot | null;
  lastLocalImage: LocalImageSummary | null;
  isDraggingOver: boolean;
  lastDropNote: string | null;
  fixtureSummaries: readonly FixtureSummary[];
  selectedFixtureSummary: FixtureSummary | undefined;
  terminationDetail: string | null;
  readyErrorDetail: string | null;
  canRunCommand: boolean;
  canApply: boolean;
  canLoadFixture: boolean;
  canLoadLocalImage: boolean;
  handleLoadFixture: () => Promise<void>;
  handleRequestImageResult: () => Promise<void>;
  handleCancel: () => Promise<void>;
  handleLocalFileChange: (
    event: ChangeEvent<HTMLInputElement>,
  ) => Promise<void>;
  handleDragEnter: (event: DragEvent<HTMLElement>) => void;
  handleDragOver: (event: DragEvent<HTMLElement>) => void;
  handleDragLeave: (event: DragEvent<HTMLElement>) => void;
  handleDrop: (event: DragEvent<HTMLElement>) => Promise<void>;
};

/**
 * host-test page의 렌더링 외 shell 상태와 command orchestration을 한곳에 모은다.
 * HostTestApp은 JSX 구조와 스타일을 유지하고, 이 hook은 controller lifecycle에 맞춘 입력/command 상태만 책임진다.
 */
export function useHostTestShell({
  controller,
  status,
  readyError,
  terminationError,
  loadEditorIframe,
}: UseHostTestShellOptions): UseHostTestShellResult {
  // stateChanged 외에도 화면이 갱신해야 하는 항목이 여러 개라 Component 내부 상태로 둔다.
  // controller가 교체되면 useEffect cleanup이 이전 값을 비워준다.
  const [editorState, setEditorState] =
    useState<EditorStateChangedPayload | null>(null);
  const [lastCommand, setLastCommand] = useState<LastCommandOutcome | null>(
    null,
  );
  const [lastError, setLastError] = useState<FormattedErrorEntry | null>(null);
  const [lastCancelTs, setLastCancelTs] = useState<number | null>(null);
  const { inFlightCommand, setInFlightCommand, runInFlightCommand } =
    useHostCommandRunner();
  // requestImageResult response와 imageResult notification 결과를 한 패널에서 보여 주기 위해
  // 마지막 entry만 보관한다. 두 경로가 번갈아 오면 가장 최근 도착 entry로 덮인다.
  const [lastImageResult, setLastImageResult] =
    useState<ImageResultEntry | null>(null);
  // fixture selector 상태. 선택된 id가 catalog에 없으면 default로 떨어뜨려
  // 잘못된 id가 React state에 영구 고착되지 않게 한다.
  const [selectedFixtureId, setSelectedFixtureId] =
    useState<string>(DEFAULT_FIXTURE_ID);
  // 마지막으로 editor에 전달된 fixture metadata. resolve 단계에서 실패하면 갱신하지 않는다.
  const [lastFixture, setLastFixture] = useState<LastFixtureSnapshot | null>(
    null,
  );
  // 마지막으로 처리한 local image 요약. helper의 LocalImageSummary 모양을 그대로 사용해
  // ts/status/errorSummary 정보를 한 곳에서 추적한다. data URL 본문은 절대 들어 있지 않다.
  // fixture load 시작 시점에는 비워 두어 last-fixture/last-local 둘 중 하나만 "현재 입력"으로 살아있게 한다.
  const [lastLocalImage, setLastLocalImage] =
    useState<LocalImageSummary | null>(null);
  // drag-drop 시각 피드백용 플래그. dragenter/dragover에서 true, dragleave/drop에서 false로 돌려
  // drop zone이 현재 drop을 받을 준비가 되었는지를 사용자에게 보여 준다.
  const [isDraggingOver, setIsDraggingOver] = useState<boolean>(false);
  // drop 입력 중 host-side guard만으로 식별할 수 있는 안내(예: 다중 파일 drop, non-file drop)를 표면화한다.
  // 본격적인 command error는 lastError/lastCommand 패널에서 다루므로 이 라인은 정보용으로만 사용한다.
  const [lastDropNote, setLastDropNote] = useState<string | null>(null);

  // catalog summary는 카탈로그 entry가 정적이므로 한 번만 만든다.
  // toFixtureSummary는 builder 참조를 의도적으로 떼어내 raw payload가 React tree에 흘러가지 않게 한다.
  const fixtureSummaries: readonly FixtureSummary[] = useMemo(
    () => FIXTURE_CATALOG.map(toFixtureSummary),
    [],
  );

  // 현재 선택된 fixture summary. catalog와 selector state는 정적이라 새로 만들 일은 거의 없지만
  // selectedFixtureId가 외부 상태로 인해 catalog와 어긋나도 안전하게 fallback한다.
  const selectedFixtureSummary: FixtureSummary | undefined = useMemo(
    () => fixtureSummaries.find((entry) => entry.id === selectedFixtureId),
    [fixtureSummaries, selectedFixtureId],
  );

  useHostControllerNotifications({
    controller,
    loadEditorIframe,
    setEditorState,
    setLastCommand,
    setLastError,
    setLastCancelTs,
    setInFlightCommand,
    setLastImageResult,
    setLastFixture,
    setLastLocalImage,
    setIsDraggingOver,
    setLastDropNote,
  });

  // 종료 사유는 controller가 전달한 SerializedIframeCallError가 있을 때만 표시한다.
  // host-unmount 같은 호스트 주도 dispose는 effect cleanup으로 cancel되어 여기까지 오지 않는다.
  // 노출하는 문자열은 짧은 코드/메시지 쌍으로 한정하고, raw payload는 그대로 내보내지 않는다.
  const terminationDetail = formatLifecycleErrorDetail(
    status,
    "terminated",
    terminationError,
  );

  // ready 실패 사유는 종료와 별개 라이프사이클이라 별도 라인으로 분리해 노출한다.
  // readyError는 unknown 형식이므로 error notification과 동일한 요약기를 거쳐 code/message만 남긴다.
  const readyErrorDetail = formatLifecycleErrorDetail(
    status,
    "failed",
    readyError,
  );

  const { canRunCommand, canApply, canLoadFixture, canLoadLocalImage } =
    deriveHostShellCapabilities({
      controller,
      status,
      inFlightCommand,
      selectedFixtureSummary,
      editorState,
      lastFixture,
      lastLocalImage,
    });

  // 새 입력 시도 또는 host-side drop 거절 시 공통으로 stale context를 정리한다.
  // editorState도 함께 비워 새 입력에 대한 fresh stateChanged가 도착하기 전까지
  // 이전 이미지의 canApply=true 신호로 외부 Apply가 열리지 않게 한다.
  const clearCurrentInputContext = useCallback(() => {
    setLastImageResult(null);
    setLastError(null);
    setLastFixture(null);
    setLastLocalImage(null);
    setLastDropNote(null);
    setEditorState(null);
  }, []);

  const { handleLoadFixture } = useHostFixtureCommands({
    controller,
    canRunCommand,
    selectedFixtureId,
    runInFlightCommand,
    clearCurrentInputContext,
    setLastCommand,
    setLastFixture,
  });

  const { handleRequestImageResult } = useHostImageResultCommand({
    controller,
    canApply,
    lastFixture,
    lastLocalImage,
    runInFlightCommand,
    setLastImageResult,
    setLastCommand,
  });

  const {
    handleLocalFileChange,
    handleDragEnter,
    handleDragOver,
    handleDragLeave,
    handleDrop,
  } = useHostLocalImageInput({
    controller,
    canRunCommand,
    runInFlightCommand,
    clearCurrentInputContext,
    setLastCommand,
    setLastLocalImage,
    setIsDraggingOver,
    setLastDropNote,
  });

  // 외부 Cancel 버튼이 호출하는 cancel command 핸들러. ready 상태에서만 활성화되도록
  // canRunCommand 게이트로 막고, cancel도 같은 in-flight 채널을 점유해 다른 command와 중복 실행되지 않게 한다.
  // command success/error는 last-command 패널에 기록되고, iframe이 보낸 cancel notify는 last-cancel 라인에서 별도로 따라간다.
  const handleCancel = useCallback(async () => {
    if (!controller || !canRunCommand) return;
    const result = await runInFlightCommand("cancel", () =>
      controller.invoke("cancel", []),
    );
    if (result.status === "ok") {
      setLastCommand({ name: "cancel", status: "ok", ts: Date.now() });
    } else {
      setLastCommand({
        name: "cancel",
        status: "error",
        message: summarizeCommandError(result.error),
        ts: Date.now(),
      });
    }
  }, [controller, canRunCommand, runInFlightCommand]);

  return {
    editorState,
    lastCommand,
    lastError,
    lastCancelTs,
    inFlightCommand,
    lastImageResult,
    selectedFixtureId,
    setSelectedFixtureId,
    lastFixture,
    lastLocalImage,
    isDraggingOver,
    lastDropNote,
    fixtureSummaries,
    selectedFixtureSummary,
    terminationDetail,
    readyErrorDetail,
    canRunCommand,
    canApply,
    canLoadFixture,
    canLoadLocalImage,
    handleLoadFixture,
    handleRequestImageResult,
    handleCancel,
    handleLocalFileChange,
    handleDragEnter,
    handleDragOver,
    handleDragLeave,
    handleDrop,
  };
}
