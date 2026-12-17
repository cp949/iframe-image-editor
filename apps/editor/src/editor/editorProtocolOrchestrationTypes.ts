import type {
  FabricExportOptions,
  FabricImageResult,
} from "../fabric/fabricTypes";
import type {
  ImagePipelineInput,
  PreparedImageSource,
} from "../image/imagePipeline";
import type {
  ImageEditorProtocolCommands,
  ImageEditorProtocolHandle,
} from "../protocol/useImageEditorProtocol";
import type { EditorAction } from "../state/editorReducer";
import type { EditorStateSnapshot, ImageRequest } from "../state/editorState";
import type { ExportGuard } from "./exportGuard";
import type { ImageWorkCoordinator } from "./imageWorkCoordinator";

export type OrchestrationDeps = {
  // protocol updateImage 입력 문자열을 image pipeline adapter로 정규화한다.
  // decode/format detection/error mapping은 adapter가 담당하고 orchestration은 결과만 사용한다.
  prepareImageSource: (
    input: Extract<ImagePipelineInput, { kind: "dataUrl" }>,
  ) => Promise<PreparedImageSource>;
  // Fabric canvas 기준 preferred export. canvas가 준비되지 않았으면 reject한다.
  // SVG-safe vector source가 살아 있으면 SVG, 그 외는 PNG로 응답하는 union을 그대로 받는다.
  exportResult: (options: FabricExportOptions) => Promise<FabricImageResult>;
  // reducer action을 발행한다.
  dispatch: (action: EditorAction) => void;
  // 현재 state snapshot을 동기로 조회한다.
  getSnapshot: () => EditorStateSnapshot;
  getCurrentImage?: () => ImageRequest | null;
  getCurrentCleanImage?: () => ImageRequest | null;
  getCurrentDirty?: () => boolean;
  // export 시 사용할 imageMaxLength를 동기로 조회한다.
  // EditorState.imageMaxLength는 snapshot에 없으므로 별도 dep으로 분리한다.
  getImageMaxLength: () => number;
  // UI 경로와 public command 경로가 서로의 pending 작업을 stale 처리하도록 공유한다.
  imageWork: ImageWorkCoordinator;
  // shell이 함께 정리해야 할 상태가 있으면 imageWork.invalidate 대신 호출한다.
  invalidateEditorWork?: () => void;
  // export-in-flight mutex와 그에 따른 reducer dispatch를 함께 소유한다.
  exportGuard: ExportGuard;
  isImageReadyForExport?: (loadKey: string) => boolean;
  waitForImageReadyForExport?: (loadKey: string) => Promise<boolean>;
  setImageMaxLengthForProtocol?: (maxLength: number) => void;
  // protocol notify/error 전송 handle. 매 render마다 ref를 통해 최신값을 참조한다.
  protocolHandle: ImageEditorProtocolHandle;
  // cancel command에서 protocol 내부 stale 처리 후 실행할 UI adapter side effect.
  // reducer 보정처럼 shell 경계에 남아야 하는 작업만 맡긴다.
  onCancel?: () => void;
};

export type OrchestrationCommands = ImageEditorProtocolCommands;
