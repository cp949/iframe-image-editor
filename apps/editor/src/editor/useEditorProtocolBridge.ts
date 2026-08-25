// iframecall protocol wiring을 한 곳에서 관리한다.
// EditorShell은 이 hook이 반환하는 cancel 실행 함수만 사용하고, notify/command 세부 흐름은 여기서 닫는다.

import { type RefObject, useCallback, useEffect, useRef } from "react";
import type { FabricEditorHandle } from "../fabric/fabricTypes";
import { prepareImageSource } from "../image/imagePipeline";
import { createStateChangedPayload } from "../protocol/messages";
import {
  type ImageEditorProtocolHandle,
  useImageEditorProtocol,
} from "../protocol/useImageEditorProtocol";
import type { EditorAction } from "../state/editorReducer";
import type { EditorState, EditorStateSnapshot } from "../state/editorState";
import {
  createEditorProtocolOrchestration,
  type OrchestrationDeps,
} from "./editorProtocolOrchestration";
import type { ExportGuard } from "./exportGuard";

type UseEditorProtocolBridgeInput = {
  dispatch: (action: EditorAction) => void;
  exportGuard: ExportGuard;
  fabricEditorRef: RefObject<FabricEditorHandle | null>;
  generationSeqRef: RefObject<number>;
  invalidateEditorWork: () => void;
  protocolHandleRef: RefObject<ImageEditorProtocolHandle>;
  snapshot: EditorStateSnapshot;
  snapshotRef: RefObject<EditorStateSnapshot>;
  state: EditorState;
  stateRef: RefObject<EditorState>;
  waitForImageReadyForExport: (loadKey: string) => Promise<boolean>;
};

/**
 * host command 수신, stateChanged notify, cancel command orchestration을 연결한다.
 * refs를 통해 async callback이 최신 editor state와 protocol handle을 읽도록 보장한다.
 */
export function useEditorProtocolBridge({
  dispatch,
  exportGuard,
  fabricEditorRef,
  generationSeqRef,
  invalidateEditorWork,
  protocolHandleRef,
  snapshot,
  snapshotRef,
  state,
  stateRef,
  waitForImageReadyForExport,
}: UseEditorProtocolBridgeInput) {
  const protocolImageMaxLengthRef = useRef(state.imageMaxLength);
  protocolImageMaxLengthRef.current = state.imageMaxLength;

  // orchestration deps: useRef initialValue는 첫 render에만 사용된다.
  // protocolHandle은 매 render마다 아래서 갱신한다.
  const orchestrationDepsRef = useRef<OrchestrationDeps>({
    prepareImageSource: (input) => prepareImageSource(input),
    exportResult: (options) => {
      if (!fabricEditorRef.current) {
        throw new Error("Editor canvas is not ready.");
      }
      // host 주도 requestImageResult command response도 preferred export 정책을 공유한다.
      // SVG-safe면 SVG, 아니면 PNG fallback이 같은 호출 안에서 닫힌다.
      return fabricEditorRef.current.exportPreferredResult(options);
    },
    dispatch,
    getSnapshot: () => snapshotRef.current,
    getCurrentImage: () => stateRef.current.image,
    getCurrentCleanImage: () => stateRef.current.cleanImage,
    getCurrentDirty: () => stateRef.current.dirty,
    getImageMaxLength: () => protocolImageMaxLengthRef.current,
    getEditorGeneration: () => generationSeqRef.current,
    invalidateEditorWork,
    exportGuard,
    isImageReadyForExport: (loadKey) =>
      fabricEditorRef.current?.isImageReadyFor(loadKey) ?? false,
    waitForImageReadyForExport,
    setImageMaxLengthForProtocol: (maxLength) => {
      protocolImageMaxLengthRef.current = maxLength;
    },
    protocolHandle: protocolHandleRef.current,
    onCancel: () => {
      if (stateRef.current.operation === "exporting") {
        dispatch({ type: "export/aborted" });
      }
    },
  });

  // orchestration commands: useRef initialValue 방식으로 mount 시 1회 생성
  const orchestrationCommandsRef = useRef(
    createEditorProtocolOrchestration(orchestrationDepsRef.current),
  );

  const protocolHandle = useImageEditorProtocol(
    orchestrationCommandsRef.current,
  );

  // 매 render마다 최신 handle로 갱신한다.
  protocolHandleRef.current = protocolHandle;
  orchestrationDepsRef.current.protocolHandle = protocolHandle;

  // stateChanged notify는 payload 내용 동등성 기준으로 중복 전송을 막는다.
  const prevStateChangedKeyRef = useRef<string>("");
  useEffect(() => {
    if (!protocolHandle.isActive) return;
    const payload = createStateChangedPayload(snapshot);
    const key = JSON.stringify(payload);
    if (prevStateChangedKeyRef.current === "") return;
    if (key === prevStateChangedKeyRef.current) return;
    prevStateChangedKeyRef.current = key;
    protocolHandle.sendStateChanged(payload);
  }, [protocolHandle, snapshot]);

  // handle이 활성화될 때 최초 1회 initial state + ready 전송 순서를 보장한다.
  useEffect(() => {
    if (!protocolHandle.isActive) return;
    const payload = createStateChangedPayload(snapshotRef.current);
    prevStateChangedKeyRef.current = JSON.stringify(payload);
    protocolHandle.sendInitialStateThenReady(payload);
  }, [protocolHandle, snapshotRef]);

  const runCancelEditing = useCallback(() => {
    void orchestrationCommandsRef.current.cancel();
  }, []);

  return {
    runCancelEditing,
  };
}
