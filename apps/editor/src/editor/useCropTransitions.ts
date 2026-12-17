/**
 * crop 진입, 적용, 취소 세 전이의 가드와 dispatch를 한곳에서 소유한다.
 * Fabric adapter(enterCropMode/applyCrop/cancelCropMode)는 명령 실행만 담당하고
 * 언제 전이할지는 항상 이 hook을 거쳐야 한다 — 버튼, 키보드 단축키, paste 교체 등
 * 어떤 입력 경로로 들어오든 같은 가드를 통과한다.
 */

import { type RefObject, useCallback, useRef } from "react";
import type { FabricEditorHandle } from "../fabric/fabricTypes";
import type { ImageEditorProtocolHandle } from "../protocol/useImageEditorProtocol";
import type { EditorAction } from "../state/editorReducer";
import {
  createEditorStateSnapshot,
  type EditorState,
} from "../state/editorState";
import type { ExportGuard } from "./exportGuard";
import {
  type ImageWorkCoordinator,
  runUnlessStale,
} from "./imageWorkCoordinator";

type UseCropTransitionsInput = {
  imageWork: ImageWorkCoordinator;
  dispatch: (action: EditorAction) => void;
  exportGuard: Pick<ExportGuard, "isInFlight">;
  fabricEditorRef: RefObject<FabricEditorHandle | null>;
  protocolHandleRef: RefObject<ImageEditorProtocolHandle>;
  stateRef: RefObject<EditorState>;
};

/**
 * crop 전이 세 개(enter/apply/cancel)를 위한 명령형 handler를 조립한다.
 * 각 handler는 호출 시점의 stateRef를 다시 읽어 stale closure 없이 최신 가드를 적용한다.
 */
export function useCropTransitions({
  imageWork,
  dispatch,
  exportGuard,
  fabricEditorRef,
  protocolHandleRef,
  stateRef,
}: UseCropTransitionsInput) {
  // crop 적용이 fabric export와 dispatch를 동시에 일으키는 동안 같은 호출이 또 들어와
  // 두 번의 export가 겹치지 않도록 동기 mutex를 둔다. UI click, 키보드 단축키, 향후 추가될
  // 입력 경로가 모두 같은 ref를 통과한다.
  const cropApplyInFlightRef = useRef(false);

  const handleEnterCrop = useCallback(() => {
    if (!createEditorStateSnapshot(stateRef.current).canEnterCrop) return;
    // enterCropMode는 canvas/image ref가 비어 있으면 false를 반환한다.
    // 그 경우 crop rect가 실제로 만들어지지 않았으므로 domain도 crop 모드로
    // 넘어가서는 안 된다 — Apply 시 "crop area가 없다" 오류로 이어지기 때문이다.
    if (!fabricEditorRef.current?.enterCropMode()) return;
    dispatch({ type: "crop/entered" });
  }, [dispatch, fabricEditorRef, stateRef]);

  const handleApplyCrop = useCallback(async () => {
    if (cropApplyInFlightRef.current) return;
    if (
      stateRef.current.editorMode !== "crop" ||
      stateRef.current.status !== "ready" ||
      exportGuard.isInFlight()
    ) {
      return;
    }
    cropApplyInFlightRef.current = true;
    // apply를 기다리는 사이 새 이미지가 들어오면 crop 결과로 덮어쓰지 않는다.
    const ticket = imageWork.observe();
    try {
      const result = await runUnlessStale(ticket, async () => {
        const applied = await fabricEditorRef.current?.applyCrop();
        if (!applied) throw new Error("Editor canvas is not ready.");
        return applied;
      });
      if (!result) return;
      dispatch({
        type: "crop/applied",
        image: {
          ...result.image,
          loadKey: imageWork.nextLoadKey("crop"),
        },
      });
    } catch {
      const message = "The edited image could not be generated.";
      dispatch({ type: "crop/failed", message });
      protocolHandleRef.current.sendError({
        code: "export_failed",
        message,
      });
    } finally {
      cropApplyInFlightRef.current = false;
    }
  }, [
    imageWork,
    dispatch,
    exportGuard,
    fabricEditorRef,
    protocolHandleRef,
    stateRef,
  ]);

  // crop 모드가 아니면 조용히 무시한다 — 버튼 클릭, Escape, paste 교체 등
  // 어떤 호출자도 자기 쪽에서 editorMode를 먼저 확인할 필요가 없다.
  // apply가 in flight인 동안에도 무시한다 — apply가 뒤늦게 resolve되면서
  // dispatch하는 crop/applied가 취소를 덮어써 사용자가 취소한 이미지가
  // 되살아나는 것을 막는다.
  const handleCancelCrop = useCallback(() => {
    if (stateRef.current.editorMode !== "crop") return;
    if (cropApplyInFlightRef.current) return;
    fabricEditorRef.current?.cancelCropMode();
    dispatch({ type: "crop/canceled" });
  }, [dispatch, fabricEditorRef, stateRef]);

  return { handleApplyCrop, handleCancelCrop, handleEnterCrop };
}
