import type {
  ChangeEvent,
  CSSProperties,
  Dispatch,
  DragEvent,
  SetStateAction,
} from "react";

import type { FixtureSummary } from "./fixtures/types";
import type { FormattedErrorEntry } from "./formatHostError";
import { formatTimestamp } from "./formatHostError";
import {
  FIXTURE_CATEGORY_LABEL,
  FIXTURE_EXPECTED_LABEL,
  type ImageResultEntry,
  type InFlightCommand,
  type LastCommandOutcome,
  type LastFixtureSnapshot,
  STATUS_LABEL,
} from "./hostShellTypes";
import type { LocalImageSummary } from "./localImages/types";
import type { EditorStateChangedPayload } from "./imageEditorProtocol";
import type { ControllerStatus } from "./useImageEditorController";

export type HostTestStyles = Record<string, CSSProperties>;

type PanelProps = {
  styles: HostTestStyles;
};

type ControllerLifecyclePanelProps = PanelProps & {
  readyErrorDetail: string | null;
  status: ControllerStatus;
  terminationDetail: string | null;
};

export function ControllerLifecyclePanel({
  readyErrorDetail,
  status,
  styles,
  terminationDetail,
}: ControllerLifecyclePanelProps) {
  return (
    <section aria-label="Controller lifecycle status" style={styles.status}>
      <div style={styles.statusRow}>
        <span style={styles.statusLabel}>controller status</span>
        <span data-testid="controller-status" style={styles.statusValue}>
          {STATUS_LABEL[status]}
        </span>
      </div>
      {terminationDetail ? (
        <p data-testid="controller-termination" style={styles.statusDetail}>
          종료 detail: {terminationDetail}
        </p>
      ) : null}
      {readyErrorDetail ? (
        <p data-testid="controller-ready-error" style={styles.statusDetail}>
          ready 실패 detail: {readyErrorDetail}
        </p>
      ) : null}
    </section>
  );
}

export type ExternalActionsPanelViewModel = {
  canApply: boolean;
  canLoadFixture: boolean;
  canLoadLocalImage: boolean;
  canRunCommand: boolean;
  fixtureSummaries: readonly FixtureSummary[];
  handleCancel: () => Promise<void>;
  handleDragEnter: (event: DragEvent<HTMLElement>) => void;
  handleDragLeave: (event: DragEvent<HTMLElement>) => void;
  handleDragOver: (event: DragEvent<HTMLElement>) => void;
  handleDrop: (event: DragEvent<HTMLElement>) => Promise<void>;
  handleLoadFixture: () => Promise<void>;
  handleLocalFileChange: (
    event: ChangeEvent<HTMLInputElement>,
  ) => Promise<void>;
  handleRequestImageResult: () => Promise<void>;
  inFlightCommand: InFlightCommand | null;
  isDraggingOver: boolean;
  lastCommand: LastCommandOutcome | null;
  lastDropNote: string | null;
  lastFixture: LastFixtureSnapshot | null;
  lastLocalImage: LocalImageSummary | null;
  selectedFixtureId: string;
  selectedFixtureSummary: FixtureSummary | undefined;
  setSelectedFixtureId: Dispatch<SetStateAction<string>>;
};

type ExternalActionsPanelProps = PanelProps & {
  actions: ExternalActionsPanelViewModel;
};

export function ExternalActionsPanel({
  actions,
  styles,
}: ExternalActionsPanelProps) {
  const {
    canApply,
    canLoadFixture,
    canLoadLocalImage,
    canRunCommand,
    fixtureSummaries,
    handleCancel,
    handleDragEnter,
    handleDragLeave,
    handleDragOver,
    handleDrop,
    handleLoadFixture,
    handleLocalFileChange,
    handleRequestImageResult,
    inFlightCommand,
    isDraggingOver,
    lastCommand,
    lastDropNote,
    lastFixture,
    lastLocalImage,
    selectedFixtureId,
    selectedFixtureSummary,
    setSelectedFixtureId,
  } = actions;

  return (
    <section aria-label="External action area" style={styles.actions}>
      {/* 한 문단에 시나리오를 모두 담으면 호흡이 길어 사용자가 어느 흐름을 따라야 할지 헷갈린다.
          load → edit → apply / 실패 / cancel 세 가지를 짧은 ul로 분리해 호흡을 끊는다. */}
      <ul style={styles.actionsHint}>
        <li>
          fixture를 선택한 뒤 Load selected fixture로 editor에 전달하거나, Local
          image 파일 선택 또는 drop 영역에 이미지 파일을 떨어뜨려 자기 이미지를
          직접 올립니다.
        </li>
        <li>
          정상 입력은 iframe 안의 rotate/crop/scale 도구로 편집한 다음 Apply를
          눌러 export metadata를 확인합니다 (Apply는 requestImageResult
          command).
        </li>
        <li>
          깨진 입력은 load 직후 last-fixture-summary, last-local-image-summary
          또는 lastError 패널에서 의도된 실패 사유를 확인합니다.
        </li>
        <li>
          Cancel은 controller.invoke("cancel", [])로 호출되고, iframe이 보낸
          cancel notify는 last-cancel 라인에서 따로 확인합니다.
        </li>
      </ul>
      {/* fixture selector. command 실행 중에는 select도 함께 비활성화해 중복 조작을 막는다.
          option label은 사용자가 한눈에 카테고리/기대결과를 가늠할 수 있게 한국어 라벨로 합성한다. */}
      <div style={styles.selectorRow}>
        <label htmlFor="fixture-selector" style={styles.selectorLabel}>
          fixture
        </label>
        <select
          data-testid="fixture-selector"
          disabled={!canRunCommand}
          id="fixture-selector"
          onChange={(event) => setSelectedFixtureId(event.target.value)}
          style={styles.selectorInput}
          value={selectedFixtureId}
        >
          {fixtureSummaries.map((entry) => (
            <option
              data-testid={`fixture-option-${entry.id}`}
              key={entry.id}
              value={entry.id}
            >
              {entry.label} · {FIXTURE_CATEGORY_LABEL[entry.category]} ·{" "}
              {FIXTURE_EXPECTED_LABEL[entry.expected]}
            </option>
          ))}
        </select>
      </div>
      {selectedFixtureSummary ? (
        <p data-testid="fixture-notes" style={styles.statusDetail}>
          {selectedFixtureSummary.notes}
        </p>
      ) : null}
      <div style={styles.actionRow}>
        <button
          aria-label="Load selected fixture (controller.updateImage 호출)"
          data-testid="load-selected-fixture"
          disabled={!canLoadFixture}
          onClick={handleLoadFixture}
          style={canLoadFixture ? styles.primaryButton : styles.disabledButton}
          type="button"
        >
          Load selected fixture
        </button>
        <button
          aria-label="Apply 외부 버튼 (controller.requestImageResult 호출)"
          data-testid="external-apply"
          disabled={!canApply}
          onClick={handleRequestImageResult}
          style={canApply ? styles.primaryButton : styles.disabledButton}
          type="button"
        >
          Apply
        </button>
        <button
          aria-label="Cancel 외부 버튼 (controller.cancel 호출)"
          data-testid="external-cancel"
          disabled={!canRunCommand}
          onClick={handleCancel}
          style={
            canRunCommand
              ? styles.secondaryButton
              : styles.disabledSecondaryButton
          }
          type="button"
        >
          Cancel
        </button>
      </div>
      {inFlightCommand ? (
        <p data-testid="command-in-flight" style={styles.statusDetail}>
          실행 중: {inFlightCommand}
        </p>
      ) : null}
      {lastCommand ? (
        <p data-testid="last-command" style={styles.statusDetail}>
          마지막 command: {lastCommand.name} /{" "}
          {lastCommand.status === "ok" ? "성공" : "실패"}
          {lastCommand.message ? ` / ${lastCommand.message}` : ""} (
          {formatTimestamp(lastCommand.ts)})
        </p>
      ) : null}
      {/* last-command-fixture 라인은 lastCommand.name === "requestImageResult"인 경우에만 노출한다.
          updateImage 흐름에서는 last-fixture-summary가 같은 fixture 메타를 이미 보여주고 있으므로 중복 노출을 피하고,
          Apply 흐름에서는 "Apply가 어느 fixture를 대상으로 보낸 명령인지"를 한 줄로 따로 짚어 e2e가 응답 경로를 식별할 수 있게 한다. */}
      {lastCommand?.fixture && lastCommand.name === "requestImageResult" ? (
        <p data-testid="last-command-fixture" style={styles.statusDetail}>
          마지막 command 대상 fixture: {lastCommand.fixture.label} (id:{" "}
          {lastCommand.fixture.id}) ·{" "}
          {FIXTURE_CATEGORY_LABEL[lastCommand.fixture.category]} ·{" "}
          {FIXTURE_EXPECTED_LABEL[lastCommand.fixture.expected]}
        </p>
      ) : null}
      {/* 마지막으로 editor에 들어간 fixture metadata와 load outcome을 한 dl로 묶는다.
          data URL 본문은 절대 노출하지 않는다. status="ok"이면 Apply로 export metadata를 확인할 수 있음을,
          status="error"이면 어느 error code/message로 실패했는지를 같은 블록에서 따라갈 수 있게 한다.
          broken fixture는 expected가 load-failure로 라벨링되어 "의도된 실패 입력"임이 자연스럽게 드러난다.
          e2e가 fixture/load 결과를 추적할 단일 진실 원천은 이 testid("last-fixture-summary") 한 곳이다. */}
      {lastFixture ? (
        <dl
          data-testid="last-fixture-summary"
          style={styles.fixtureSummaryGrid}
        >
          <dt style={styles.stateKey}>fixture</dt>
          <dd style={styles.stateValue}>
            {lastFixture.label} (id: {lastFixture.id})
          </dd>
          <dt style={styles.stateKey}>category</dt>
          <dd style={styles.stateValue}>
            {FIXTURE_CATEGORY_LABEL[lastFixture.category]}
          </dd>
          <dt style={styles.stateKey}>expected</dt>
          <dd style={styles.stateValue}>
            {FIXTURE_EXPECTED_LABEL[lastFixture.expected]}
          </dd>
          <dt style={styles.stateKey}>load 결과</dt>
          <dd data-testid="last-fixture-outcome" style={styles.stateValue}>
            {lastFixture.status === "ok"
              ? "성공 · Apply로 export metadata 확인 가능 (stateChanged.canApply 기준)"
              : `실패${
                  lastFixture.errorSummary
                    ? `: ${lastFixture.errorSummary}`
                    : ""
                }`}
            {lastFixture.expected === "load-failure"
              ? " · 의도된 실패 입력"
              : ""}
          </dd>
          <dt style={styles.stateKey}>received</dt>
          <dd style={styles.stateValue}>{formatTimestamp(lastFixture.ts)}</dd>
        </dl>
      ) : null}
      {/* local file picker. fixture와 동일한 in-flight 채널을 공유하므로 command 실행 중에는 자동 비활성화된다.
          data URL 본문은 화면/콘솔 어디에도 노출하지 않으며, helper가 만든 summary 메타만 보여 준다.
          testid: local-file-input/last-local-image-summary/local-image-outcome은 e2e가 안정적으로 잡을 수 있도록 고정한다. */}
      <div style={styles.selectorRow}>
        <label htmlFor="local-file-input" style={styles.selectorLabel}>
          local image
        </label>
        <input
          accept="image/*"
          data-testid="local-file-input"
          disabled={!canLoadLocalImage}
          id="local-file-input"
          onChange={handleLocalFileChange}
          style={styles.selectorInput}
          type="file"
        />
      </div>
      {/* drag and drop 입력 영역. file picker와 같은 in-flight 채널을 공유하므로
          command 실행 중에는 시각적으로 dim되고 drop도 무시된다.
          drop된 첫 번째 image file만 readLocalImageFile helper로 넘기고, 나머지 입력(다중 파일/non-file/directory)은
          host-visible note로만 안내해 editor로 보내지 않는다.
          testid: local-drop-zone, local-drop-note는 e2e가 잡을 수 있도록 고정한다.
          local-drop-note는 다중 파일/non-file/empty drop 안내를 모두 같은 슬롯에서 보여 주며, e2e가 메시지 본문으로 케이스를 구분한다. */}
      <section
        aria-label="이미지 파일 drop 영역"
        data-testid="local-drop-zone"
        onDragEnter={handleDragEnter}
        onDragLeave={handleDragLeave}
        onDragOver={handleDragOver}
        onDrop={handleDrop}
        style={
          !canLoadLocalImage
            ? styles.dropZoneDisabled
            : isDraggingOver
              ? styles.dropZoneActive
              : styles.dropZone
        }
      >
        <p style={styles.dropZoneText}>
          {canLoadLocalImage
            ? "이미지 파일을 여기로 드롭하세요"
            : "command 실행 중에는 drop을 받지 않습니다"}
        </p>
      </section>
      {lastDropNote ? (
        <p data-testid="local-drop-note" style={styles.statusDetail}>
          drop 안내: {lastDropNote}
        </p>
      ) : null}
      {lastLocalImage ? (
        <dl
          data-testid="last-local-image-summary"
          style={styles.fixtureSummaryGrid}
        >
          <dt style={styles.stateKey}>file</dt>
          <dd style={styles.stateValue}>
            {lastLocalImage.fileName.length > 0
              ? lastLocalImage.fileName
              : "(이름 없음)"}
          </dd>
          <dt style={styles.stateKey}>source</dt>
          <dd style={styles.stateValue}>{lastLocalImage.source}</dd>
          <dt style={styles.stateKey}>mimeType</dt>
          <dd style={styles.stateValue}>
            {lastLocalImage.mimeType.length > 0
              ? lastLocalImage.mimeType
              : "(빈 문자열)"}
          </dd>
          <dt style={styles.stateKey}>byteSize</dt>
          <dd style={styles.stateValue}>{lastLocalImage.byteSize}</dd>
          <dt style={styles.stateKey}>load 결과</dt>
          <dd data-testid="local-image-outcome" style={styles.stateValue}>
            {lastLocalImage.status === "ok"
              ? "성공 · Apply로 export metadata 확인 가능 (stateChanged.canApply 기준)"
              : `실패${
                  lastLocalImage.errorSummary
                    ? `: ${lastLocalImage.errorSummary}`
                    : ""
                }`}
          </dd>
          <dt style={styles.stateKey}>received</dt>
          <dd style={styles.stateValue}>
            {formatTimestamp(lastLocalImage.loadedAt)}
          </dd>
        </dl>
      ) : null}
    </section>
  );
}

type ImageResultPanelProps = PanelProps & {
  lastImageResult: ImageResultEntry | null;
};

export function ImageResultPanel({
  lastImageResult,
  styles,
}: ImageResultPanelProps) {
  return (
    <section
      aria-label="Image result panel"
      data-testid="image-result-panel"
      style={styles.status}
    >
      <div style={styles.statusRow}>
        <span style={styles.statusLabel}>image result</span>
        <span style={styles.statusValue}>
          {lastImageResult
            ? lastImageResult.source === "response"
              ? "command response"
              : "iframe notification"
            : "결과 대기 중"}
        </span>
      </div>
      {/* image result 패널은 두 경로(response/notification)에서 도착한 결과를 한 자리에 모은다.
          fixture/local context 라인은 "직전 load 성공 입력"을 단순 안내로 보여 주는 목적이다.
          notification은 어느 입력과도 무관하게 push될 수 있으므로 두 컨텍스트가 모두 비어 있을 수 있다.
          fixture/local 두 흐름은 시작 시점에 서로의 snapshot을 비우므로 동시에 노출되지 않는다. */}
      {lastImageResult?.fixtureContext ? (
        <p data-testid="image-result-fixture" style={styles.statusDetail}>
          최근 load fixture: {lastImageResult.fixtureContext.label} (id:{" "}
          {lastImageResult.fixtureContext.id}) ·{" "}
          {FIXTURE_CATEGORY_LABEL[lastImageResult.fixtureContext.category]} ·{" "}
          {FIXTURE_EXPECTED_LABEL[lastImageResult.fixtureContext.expected]}
        </p>
      ) : null}
      {lastImageResult?.localContext ? (
        <p data-testid="image-result-local" style={styles.statusDetail}>
          최근 load local image:{" "}
          {lastImageResult.localContext.fileName.length > 0
            ? lastImageResult.localContext.fileName
            : "(이름 없음)"}{" "}
          · {lastImageResult.localContext.source} ·{" "}
          {lastImageResult.localContext.mimeType.length > 0
            ? lastImageResult.localContext.mimeType
            : "(빈 MIME)"}{" "}
          · {lastImageResult.localContext.byteSize} bytes
        </p>
      ) : null}
      {lastImageResult ? (
        lastImageResult.kind === "ok" ? (
          <>
            <dl data-testid="image-result-meta" style={styles.stateGrid}>
              <dt style={styles.stateKey}>source</dt>
              <dd style={styles.stateValue}>{lastImageResult.source}</dd>
              <dt style={styles.stateKey}>width</dt>
              <dd style={styles.stateValue}>{lastImageResult.width}</dd>
              <dt style={styles.stateKey}>height</dt>
              <dd style={styles.stateValue}>{lastImageResult.height}</dd>
              <dt style={styles.stateKey}>mimeType</dt>
              <dd style={styles.stateValue}>{lastImageResult.mimeType}</dd>
              <dt style={styles.stateKey}>value preview</dt>
              <dd style={styles.stateValue}>{lastImageResult.value.preview}</dd>
              <dt style={styles.stateKey}>value length</dt>
              <dd style={styles.stateValue}>
                {lastImageResult.value.lengthChars} chars
              </dd>
              <dt style={styles.stateKey}>received</dt>
              <dd style={styles.stateValue}>
                {formatTimestamp(lastImageResult.ts)}
              </dd>
            </dl>
            {/* data URL은 외부 요청이나 최적화 과정이 필요 없으므로 일반 img로 결과를 미리본다. */}
            <img
              alt="외부 Apply 결과 미리보기"
              data-testid="image-result-preview"
              src={lastImageResult.rawValue}
              style={styles.imagePreview}
            />
          </>
        ) : (
          <p data-testid="image-result-error" style={styles.statusDetail}>
            마지막 image result error: {lastImageResult.error.code} /{" "}
            {lastImageResult.error.message} (
            {formatTimestamp(lastImageResult.error.ts)})
          </p>
        )
      ) : null}
    </section>
  );
}

type EditorStatePanelProps = PanelProps & {
  editorState: EditorStateChangedPayload | null;
};

export function EditorStatePanel({
  editorState,
  styles,
}: EditorStatePanelProps) {
  return (
    <section
      aria-label="Editor state from stateChanged notification"
      style={styles.status}
    >
      <div style={styles.statusRow}>
        <span style={styles.statusLabel}>editor state</span>
        <span style={styles.statusValue}>
          {editorState ? "수신됨" : "stateChanged 대기 중"}
        </span>
      </div>
      {editorState ? (
        <dl data-testid="editor-state" style={styles.stateGrid}>
          <dt style={styles.stateKey}>mode</dt>
          <dd style={styles.stateValue}>{editorState.mode}</dd>
          <dt style={styles.stateKey}>hasImage</dt>
          <dd style={styles.stateValue}>{String(editorState.hasImage)}</dd>
          <dt style={styles.stateKey}>isDirty</dt>
          <dd style={styles.stateValue}>{String(editorState.isDirty)}</dd>
          <dt style={styles.stateKey}>isLoading</dt>
          <dd style={styles.stateValue}>{String(editorState.isLoading)}</dd>
          <dt style={styles.stateKey}>canApply</dt>
          <dd style={styles.stateValue}>{String(editorState.canApply)}</dd>
          <dt style={styles.stateKey}>canCancelCrop</dt>
          <dd style={styles.stateValue}>{String(editorState.canCancelCrop)}</dd>
          <dt style={styles.stateKey}>errorCode</dt>
          <dd style={styles.stateValue}>{editorState.errorCode ?? "null"}</dd>
        </dl>
      ) : null}
    </section>
  );
}

type NotificationLogPanelProps = PanelProps & {
  lastCancelTs: number | null;
  lastError: FormattedErrorEntry | null;
};

export function NotificationLogPanel({
  lastCancelTs,
  lastError,
  styles,
}: NotificationLogPanelProps) {
  return (
    <section aria-label="Notification log summary" style={styles.status}>
      <div style={styles.statusRow}>
        <span style={styles.statusLabel}>notification log</span>
      </div>
      <p data-testid="last-error" style={styles.statusDetail}>
        마지막 error:{" "}
        {lastError
          ? `${lastError.code} / ${lastError.message} (${formatTimestamp(lastError.ts)})`
          : "없음"}
      </p>
      <p data-testid="last-cancel" style={styles.statusDetail}>
        마지막 cancel: {lastCancelTs ? formatTimestamp(lastCancelTs) : "없음"}
      </p>
    </section>
  );
}

type DebugInfoPanelProps = PanelProps & {
  iframeUrl: string;
  targetOrigin: string;
};

export function DebugInfoPanel({
  iframeUrl,
  styles,
  targetOrigin,
}: DebugInfoPanelProps) {
  return (
    <>
      <section aria-label="Iframe URL debug" style={styles.debugRow}>
        <span style={styles.debugLabel}>iframe src</span>
        <input
          aria-label="Image Editor iframe URL"
          data-testid="iframe-src"
          readOnly
          style={styles.debugInput}
          value={iframeUrl}
        />
      </section>
      <section aria-label="Target origin debug" style={styles.debugRow}>
        <span style={styles.debugLabel}>target origin</span>
        <input
          aria-label="Resolved postMessage target origin"
          data-testid="target-origin"
          readOnly
          style={styles.debugInput}
          value={targetOrigin}
        />
      </section>
    </>
  );
}
