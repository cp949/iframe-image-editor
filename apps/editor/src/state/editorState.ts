// editor domain core 상태 모델.
// Fabric, DOM, protocol transport 의존성 없이 현재 편집 상태를 표현하고
// host 통합에서 재사용할 수 있는 snapshot selector를 제공한다.

export type RouteMode = "create" | "edit";
export type UiMode = "standalone" | "embedded";
export type EditorMode = "edit" | "crop";
export type EditorStatus = "empty" | "loading" | "ready" | "error";
export type EditorOperation = "idle" | "exporting";

export type CropAspectRatio = {
  readonly key: string;
  readonly ratio: number;
};

export type EditorErrorCode =
  | "invalid_image"
  | "image_decode_failed"
  | "image_too_large"
  | "export_failed";

export type EditorError = {
  readonly code: EditorErrorCode;
  readonly message: string;
};

// 정제된 SVG data URL은 출력 직전에 PNG로 rasterize한다.
// 그 시점에 사용할 SVG 원본을 잃어버리지 않도록 ImageRequest에 보존한다.
// .svg URL처럼 원본 URL을 Fabric이 직접 로드하는 SVG에는 set하지 않는다.
export type ImageVectorSource = {
  readonly kind: "svg";
  readonly src: string;
};

export type ImageRequest = {
  readonly src: string;
  readonly format: "png" | "jpeg" | "jpg" | "webp" | "svg" | "gif" | "unknown";
  readonly width: number;
  readonly height: number;
  readonly loadKey?: string;
  readonly vectorSource?: ImageVectorSource;
};

export type EditorState = {
  readonly routeMode: RouteMode;
  readonly uiMode: UiMode;
  readonly editorMode: EditorMode;
  readonly image: ImageRequest | null;
  // 마지막으로 깨끗하게 로드된 이미지. dirty 토글과 export 기준으로 사용한다.
  readonly cleanImage: ImageRequest | null;
  readonly cropAspectRatios: readonly CropAspectRatio[];
  readonly selectedCropAspectRatioKey: string | null;
  // host가 비율을 지정하면 false가 되어 "자유" 선택지를 막는다.
  readonly cropAllowFree: boolean;
  readonly imageMaxLength: number;
  readonly status: EditorStatus;
  readonly operation: EditorOperation;
  readonly error: EditorError | null;
  readonly dirty: boolean;
};

// 기본 crop 비율 목록.
// `Free`는 selected key === null로 표현되므로 배열에 포함하지 않는다.
// host가 `setCropAspectRatios`로 목록을 지정하면 그 목록만 쓰고 `Free`를 막는다.
// 빈 목록을 보내면 이 기본 목록과 `Free`로 돌아간다.
export const defaultCropAspectRatios: readonly CropAspectRatio[] = [
  { key: "3:4", ratio: 3 / 4 },
  { key: "9:16", ratio: 9 / 16 },
  { key: "1:1", ratio: 1 },
  { key: "16:9", ratio: 16 / 9 },
  { key: "4:3", ratio: 4 / 3 },
];

export function createInitialEditorState(input: {
  readonly routeMode: RouteMode;
  readonly uiMode?: UiMode;
}): EditorState {
  return {
    routeMode: input.routeMode,
    uiMode: input.uiMode ?? "standalone",
    editorMode: "edit",
    image: null,
    cleanImage: null,
    cropAspectRatios: defaultCropAspectRatios,
    selectedCropAspectRatioKey: null,
    cropAllowFree: true,
    imageMaxLength: 0,
    status: "empty",
    operation: "idle",
    error: null,
    dirty: false,
  };
}

// host 통합용 상태 snapshot.
// protocol adapter는 이 값을 기준 입력으로 삼되, public wire payload는
// protocol 문서와 테스트에서 확정한 필드만 골라 노출한다.
export type EditorStateSnapshot = {
  readonly routeMode: RouteMode;
  readonly uiMode: UiMode;
  readonly mode: EditorMode;
  readonly editorMode: EditorMode;
  readonly hasImage: boolean;
  readonly isDirty: boolean;
  readonly isLoading: boolean;
  readonly isExporting: boolean;
  readonly canApply: boolean;
  readonly canCancelCrop: boolean;
  readonly canEnterCrop: boolean;
  readonly errorCode: EditorErrorCode | null;
};

export function createEditorStateSnapshot(
  state: EditorState,
): EditorStateSnapshot {
  const hasImage = state.image !== null;
  const isLoading = state.status === "loading";
  const isExporting = state.operation === "exporting";
  const canApply =
    hasImage &&
    state.status === "ready" &&
    state.editorMode === "edit" &&
    !isExporting;
  const canCancelCrop =
    hasImage &&
    state.status === "ready" &&
    state.editorMode === "crop" &&
    !isExporting;
  // canApply와 판정 조건은 같지만, host의 Apply 가능 여부와
  // crop 진입 가능 여부는 별개 도메인 사실이라 필드를 분리해 둔다.
  // 이후 둘 중 하나만 조건이 바뀌어도 서로 영향받지 않는다.
  const canEnterCrop =
    hasImage &&
    state.status === "ready" &&
    state.editorMode === "edit" &&
    !isExporting;

  return {
    routeMode: state.routeMode,
    uiMode: state.uiMode,
    mode: state.editorMode,
    editorMode: state.editorMode,
    hasImage,
    isDirty: state.dirty,
    isLoading,
    isExporting,
    canApply,
    canCancelCrop,
    canEnterCrop,
    errorCode: state.error?.code ?? null,
  };
}
