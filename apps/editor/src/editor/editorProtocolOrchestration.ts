// editor protocol command 실행 로직을 React/DOM 없이 테스트할 수 있는 순수 factory.
// EditorShell은 이 factory를 refs로 연결해 사용하며, 단위 테스트는 deps를 mock으로 주입한다.

import type { ProtocolCropAspectRatio } from "../protocol/types";
import { createStateChangedPayload } from "../protocol/messages";
import type {
  OrchestrationCommands,
  OrchestrationDeps,
} from "./editorProtocolOrchestrationTypes";
import { createProtocolExporter } from "./protocolExporter";
import { createProtocolImageLoader } from "./protocolImageLoader";

export type {
  OrchestrationCommands,
  OrchestrationDeps,
} from "./editorProtocolOrchestrationTypes";

export function createEditorProtocolOrchestration(
  deps: OrchestrationDeps,
): OrchestrationCommands {
  const imageLoader = createProtocolImageLoader(deps);
  const exporter = createProtocolExporter({ deps, imageLoader });

  // 새 command는 진행 중인 load와 export를 모두 끝낸다.
  const invalidatePendingWork = (): void => {
    if (deps.invalidateEditorWork) {
      deps.invalidateEditorWork();
      return;
    }
    deps.imageWork.invalidate();
  };

  const updateImage = async (image?: string): Promise<void> => {
    invalidatePendingWork();
    await imageLoader.updateImage(image);
  };

  const setCropAspectRatios = (ratios: ProtocolCropAspectRatio[]): void => {
    deps.dispatch({ type: "cropRatios/set", ratios });
  };

  const setImageMaxLength = (maxLength: number): void => {
    deps.setImageMaxLengthForProtocol?.(maxLength);
    deps.dispatch({ type: "imageMaxLength/set", maxLength });
  };

  const cancel = async (): Promise<void> => {
    invalidatePendingWork();
    deps.onCancel?.();
    deps.protocolHandle.sendCancel();
  };

  return {
    updateImage,
    setCropAspectRatios,
    setImageMaxLength,
    requestImageResult: exporter.requestImageResult,
    getStateSnapshot: async () => createStateChangedPayload(deps.getSnapshot()),
    cancel,
  };
}
