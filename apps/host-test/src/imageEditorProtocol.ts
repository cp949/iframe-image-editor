// host-test 앱이 editor iframe과 주고받을 public protocol shape를 host 시점으로 정의한다.
// editor 내부 모듈을 직접 import하면 host shell이 editor 구현 세부사항에 결합되므로,
// 같은 wire shape를 host 쪽에 별도로 둔다.
// editor 쪽 정의가 바뀌면 두 정의의 shape mismatch가 typecheck나 런타임 에러로 드러난다.

// crop aspect ratio의 wire 표현. 외부 host가 받아온 값을 그대로 넘기기 위해 mutable로 둔다.
export type ProtocolCropAspectRatio = {
  key: string;
  ratio: number;
};

// requestImageResult 응답과 imageResult notify에서 host로 도착하는 이미지 MIME.
// SVG-safe 상태는 "image/svg+xml", 그 외는 "image/png"로 응답된다.
// editor 쪽 EditorImageResultMimeType과 wire shape이 일치해야 host가 분기를 잘못 잡지 않는다.
export type EditorImageResultMimeType = "image/png" | "image/svg+xml";

// requestImageResult 성공 응답. host UI는 metadata만 노출하고 value 본문은 표시하지 않는다.
export type EditorImageResult = {
  readonly value: string;
  readonly width: number;
  readonly height: number;
  readonly mimeType: EditorImageResultMimeType;
};

// stateChanged notify payload. routeMode/uiMode/editorMode 등 내부 상태는 wire 경계에 노출하지 않으므로
// host도 같은 최소 표면만 본다.
export type EditorStateChangedPayload = {
  readonly mode: "edit" | "crop";
  readonly hasImage: boolean;
  readonly isDirty: boolean;
  readonly isLoading: boolean;
  readonly canApply: boolean;
  readonly canCancelCrop: boolean;
  readonly errorCode:
    | "invalid_image"
    | "image_decode_failed"
    | "image_too_large"
    | "export_failed"
    | null;
};

// host가 controller.invoke()로 호출하는 Image Editor command 계약.
// 시그니처는 editor 쪽 ImageEditorCommands와 일치해야 하며, 모두 async이므로 setter도 Promise<void>로 둔다.
export type ImageEditorCommands = {
  updateImage(image?: string): Promise<void>;
  setCropAspectRatios(ratios: ProtocolCropAspectRatio[]): Promise<void>;
  setImageMaxLength(maxLength: number): Promise<void>;
  requestImageResult(): Promise<EditorImageResult>;
  // transport ready 뒤 stateChanged 반영의 기준이 되는 권위 초기 상태를 조회한다.
  getStateSnapshot(): Promise<EditorStateChangedPayload>;
  // host → iframe 취소 command. iframe → host `cancel` notify와는 방향과 의미가 다르다.
  // host가 외부 Cancel 버튼으로 취소를 요청하고, iframe은 invalidation 후 cancel notify로 결과를 알린다.
  cancel(): Promise<void>;
};

// iframe → host notification 목록.
// `error`는 직렬화된 도메인 에러를 그대로 받기 위해 unknown으로 두고, 표시 시점에 안전하게 추출한다.
export type ImageEditorNotifications = {
  stateChanged: EditorStateChangedPayload;
  imageResult: EditorImageResult;
  error: unknown;
  cancel: undefined;
};
