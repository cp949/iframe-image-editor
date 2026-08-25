import type { CSSProperties } from "react";
import {
  DEFAULT_EDITOR_IFRAME_URL,
  resolveEditorIframeUrl,
} from "./config/editorIframeUrl";
import { useHostTestShell } from "./useHostTestShell";
import { useImageEditorController } from "./useImageEditorController";
import {
  ControllerLifecyclePanel,
  DebugInfoPanel,
  EditorStatePanel,
  ExternalActionsPanel,
  type ExternalActionsPanelViewModel,
  type HostTestStyles,
  ImageResultPanel,
  NotificationLogPanel,
} from "./HostTestPanels";

const iframeUrl = resolveEditorIframeUrl(
  import.meta.env.VITE_EDITOR_IFRAME_URL,
);

/**
 * editor iframe의 public protocol을 실제 host shell UI에서 검증하는 Vite 진입 컴포넌트다.
 */
export function HostTestApp() {
  const {
    iframeRef,
    controller,
    status,
    readyError,
    terminationError,
    targetOrigin,
    iframeSrc,
    loadEditorIframe,
  } = useImageEditorController({
    iframeUrl,
    fallbackUrl: DEFAULT_EDITOR_IFRAME_URL,
  });

  const shellState = useHostTestShell({
    controller,
    status,
    readyError,
    terminationError,
    loadEditorIframe,
  });

  const externalActions = {
    canApply: shellState.canApply,
    canLoadFixture: shellState.canLoadFixture,
    canLoadLocalImage: shellState.canLoadLocalImage,
    canRunCommand: shellState.canRunCommand,
    fixtureSummaries: shellState.fixtureSummaries,
    handleCancel: shellState.handleCancel,
    handleDragEnter: shellState.handleDragEnter,
    handleDragLeave: shellState.handleDragLeave,
    handleDragOver: shellState.handleDragOver,
    handleDrop: shellState.handleDrop,
    handleLoadFixture: shellState.handleLoadFixture,
    handleLocalFileChange: shellState.handleLocalFileChange,
    handleRequestImageResult: shellState.handleRequestImageResult,
    inFlightCommand: shellState.inFlightCommand,
    isDraggingOver: shellState.isDraggingOver,
    lastCommand: shellState.lastCommand,
    lastDropNote: shellState.lastDropNote,
    lastFixture: shellState.lastFixture,
    lastLocalImage: shellState.lastLocalImage,
    selectedFixtureId: shellState.selectedFixtureId,
    selectedFixtureSummary: shellState.selectedFixtureSummary,
    setSelectedFixtureId: shellState.setSelectedFixtureId,
  } satisfies ExternalActionsPanelViewModel;

  return (
    <main style={styles.page}>
      {/* host가 소유하는 dialog-like shell. editor iframe은 stage 영역에 URL로만 삽입된다. */}
      <section aria-label="Image Editor host shell" style={styles.shell}>
        <header style={styles.header}>
          <h1 style={styles.title}>Image Editor host test app</h1>
          <p style={styles.description}>
            Fixture selector, local file picker, drag-drop 입력으로 updateImage
            command와 외부 Apply 흐름을 host shell에서 재현한다.
          </p>
        </header>

        <div style={styles.stage}>
          <iframe
            data-testid="host-editor-frame"
            ref={iframeRef}
            src={iframeSrc ?? "about:blank"}
            // allow-same-origin: iframe origin을 null 대신 실제 origin으로 유지해 origin 검증과 ready notify가 정상 동작하게 한다
            sandbox="allow-scripts allow-same-origin"
            style={styles.iframe}
            title="Image Editor preview"
          />
        </div>

        {/* controller lifecycle 상태. data URL이나 raw payload는 노출하지 않는다. */}
        <ControllerLifecyclePanel
          readyErrorDetail={shellState.readyErrorDetail}
          status={status}
          styles={styles}
          terminationDetail={shellState.terminationDetail}
        />

        {/* 외부 action 영역. fixture selector + Load/Apply/Cancel이 모두 controller command에 연결된다.
            Cancel은 controller.invoke("cancel", [])를 호출하고, iframe → host cancel notify는 last-cancel 라인에서 별도로 따라간다. */}
        <ExternalActionsPanel actions={externalActions} styles={styles} />

        {/* requestImageResult response와 imageResult notification 결과를 같은 패널에 표시한다.
            source로 어느 경로인지 구분하고, value 본문은 prefix + 길이로만 노출한다. */}
        <ImageResultPanel
          lastImageResult={shellState.lastImageResult}
          styles={styles}
        />

        {/* stateChanged notify 표시. canApply, isLoading은 외부 Apply 버튼 활성화 규칙에 직접 사용된다. */}
        <EditorStatePanel
          editorState={shellState.editorState}
          styles={styles}
        />

        {/* error / cancel notification 요약. payload 본문은 노출하지 않고 code/message/timestamp만 남긴다. */}
        <NotificationLogPanel
          lastCancelTs={shellState.lastCancelTs}
          lastError={shellState.lastError}
          styles={styles}
        />

        {/* 디버깅 편의: 현재 사용 중인 iframe src와 추출된 targetOrigin을 노출한다. */}
        <DebugInfoPanel
          iframeUrl={iframeUrl}
          styles={styles}
          targetOrigin={targetOrigin}
        />
      </section>
    </main>
  );
}

const styles = {
  page: {
    display: "flex",
    justifyContent: "center",
    minHeight: "100vh",
    padding: 24,
  },
  shell: {
    background: "#ffffff",
    border: "1px solid #d8dde2",
    borderRadius: 6,
    boxShadow: "0 1px 2px rgba(15, 23, 42, 0.04)",
    display: "grid",
    gap: 16,
    maxWidth: 960,
    padding: 20,
    width: "100%",
  },
  header: {
    borderBottom: "1px solid #e2e6ea",
    paddingBottom: 12,
  },
  title: {
    fontSize: 20,
    lineHeight: 1.2,
    margin: 0,
  },
  description: {
    color: "#52606d",
    fontSize: 14,
    margin: "6px 0 0",
  },
  stage: {
    background: "#f5f7f8",
    border: "1px solid #d8dde2",
    borderRadius: 4,
    padding: 8,
  },
  iframe: {
    background: "#ffffff",
    border: "1px solid #d8dde2",
    display: "block",
    height: 540,
    minHeight: 360,
    width: "100%",
  },
  status: {
    border: "1px solid #d8dde2",
    borderRadius: 4,
    display: "grid",
    gap: 6,
    padding: "10px 12px",
  },
  statusRow: {
    alignItems: "center",
    display: "flex",
    gap: 8,
  },
  statusLabel: {
    color: "#66717d",
    fontSize: 12,
    fontWeight: 700,
    textTransform: "uppercase" as const,
  },
  statusValue: {
    color: "#1f2933",
    fontSize: 14,
    fontWeight: 600,
  },
  statusDetail: {
    color: "#52606d",
    fontSize: 13,
    margin: 0,
  },
  actions: {
    borderTop: "1px solid #e2e6ea",
    display: "grid",
    gap: 8,
    paddingTop: 12,
  },
  actionsHint: {
    color: "#66717d",
    display: "grid",
    fontSize: 13,
    gap: 4,
    margin: 0,
    paddingLeft: 18,
  },
  actionRow: {
    display: "flex",
    flexWrap: "wrap" as const,
    gap: 8,
  },
  selectorRow: {
    alignItems: "center",
    display: "flex",
    flexWrap: "wrap" as const,
    gap: 8,
  },
  selectorLabel: {
    color: "#66717d",
    fontSize: 12,
    fontWeight: 700,
    textTransform: "uppercase" as const,
  },
  selectorInput: {
    background: "#ffffff",
    border: "1px solid #b7c0c8",
    borderRadius: 4,
    color: "#1f2933",
    flex: 1,
    font: "inherit",
    minHeight: 36,
    minWidth: 240,
    padding: "0 8px",
  },
  primaryButton: {
    background: "#0f766e",
    border: "1px solid #0f766e",
    borderRadius: 4,
    color: "#ffffff",
    cursor: "pointer",
    font: "inherit",
    fontWeight: 700,
    minHeight: 36,
    padding: "0 14px",
  },
  disabledButton: {
    background: "#0f766e",
    border: "1px solid #0f766e",
    borderRadius: 4,
    color: "#ffffff",
    cursor: "not-allowed",
    font: "inherit",
    fontWeight: 700,
    minHeight: 36,
    opacity: 0.6,
    padding: "0 14px",
  },
  disabledSecondaryButton: {
    background: "#ffffff",
    border: "1px solid #b7c0c8",
    borderRadius: 4,
    color: "#1f2933",
    cursor: "not-allowed",
    font: "inherit",
    fontWeight: 700,
    minHeight: 36,
    opacity: 0.6,
    padding: "0 14px",
  },
  // Apply(primary)와 시각 위계가 다른 secondary 톤. cancel처럼 결과를 만들지 않는 액션이
  // primary와 같은 색으로 강조되지 않도록 흰 배경 + 회색 테두리 조합을 활성 변형으로 사용한다.
  secondaryButton: {
    background: "#ffffff",
    border: "1px solid #b7c0c8",
    borderRadius: 4,
    color: "#1f2933",
    cursor: "pointer",
    font: "inherit",
    fontWeight: 700,
    minHeight: 36,
    padding: "0 14px",
  },
  stateGrid: {
    columnGap: 12,
    display: "grid",
    gridTemplateColumns: "max-content 1fr",
    margin: 0,
    rowGap: 4,
  },
  fixtureSummaryGrid: {
    border: "1px solid #e2e6ea",
    borderRadius: 4,
    columnGap: 12,
    display: "grid",
    gridTemplateColumns: "max-content 1fr",
    margin: 0,
    padding: "8px 10px",
    rowGap: 4,
  },
  stateKey: {
    color: "#66717d",
    fontSize: 12,
    fontWeight: 700,
    margin: 0,
    textTransform: "uppercase" as const,
  },
  stateValue: {
    color: "#1f2933",
    fontFamily:
      'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace',
    fontSize: 13,
    margin: 0,
  },
  imagePreview: {
    background: "#f5f7f8",
    border: "1px solid #d8dde2",
    borderRadius: 4,
    height: "auto",
    maxHeight: 96,
    maxWidth: 96,
    objectFit: "contain" as const,
    padding: 4,
    width: "auto",
  },
  dropZone: {
    alignItems: "center",
    background: "#f5f7f8",
    border: "1px dashed #b7c0c8",
    borderRadius: 4,
    color: "#52606d",
    display: "flex",
    justifyContent: "center",
    minHeight: 80,
    padding: "12px 16px",
    textAlign: "center" as const,
  },
  dropZoneActive: {
    alignItems: "center",
    background: "#ffffff",
    border: "1px dashed #0f766e",
    borderRadius: 4,
    color: "#0f766e",
    display: "flex",
    justifyContent: "center",
    minHeight: 80,
    padding: "12px 16px",
    textAlign: "center" as const,
  },
  dropZoneDisabled: {
    alignItems: "center",
    background: "#f5f7f8",
    border: "1px dashed #d8dde2",
    borderRadius: 4,
    color: "#66717d",
    display: "flex",
    justifyContent: "center",
    minHeight: 80,
    opacity: 0.6,
    padding: "12px 16px",
    textAlign: "center" as const,
  },
  dropZoneText: {
    fontSize: 13,
    fontWeight: 600,
    margin: 0,
  },
  debugRow: {
    alignItems: "center",
    display: "flex",
    gap: 8,
  },
  debugLabel: {
    color: "#66717d",
    fontSize: 12,
    fontWeight: 700,
    textTransform: "uppercase" as const,
  },
  debugInput: {
    background: "#f5f7f8",
    border: "1px solid #d8dde2",
    borderRadius: 4,
    color: "#1f2933",
    flex: 1,
    fontFamily:
      'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace',
    fontSize: 12,
    minHeight: 32,
    padding: "0 8px",
  },
} satisfies HostTestStyles & Record<string, CSSProperties>;
