// protocol wire에서 사용하는 crop aspect ratio.
// domain 타입과 구조는 같지만 mutable로 두어 외부 입력을 그대로 받는다.
export type ProtocolCropAspectRatio = {
  key: string;
  ratio: number;
};

// requestImageResult 응답과 imageResult notify에서 host로 전달하는 이미지 MIME.
// SVG vector source가 살아 있고 SVG-safe transform이면 "image/svg+xml",
// 그 외 모든 경우는 "image/png"로 fallback한다.
export type EditorImageResultMimeType = "image/png" | "image/svg+xml";

// requestImageResult 성공 시 host에게 전달하는 이미지 결과.
// mimeType은 PNG와 SVG union이며, 필드 집합(value/width/height/mimeType)은 public 계약상 유지한다.
export type EditorImageResult = {
  readonly value: string;
  readonly width: number;
  readonly height: number;
  readonly mimeType: EditorImageResultMimeType;
};

// stateChanged notify payload. 내부 구현 세부사항(routeMode, uiMode, editorMode, isExporting)은
// public wire 경계에 노출하지 않는다.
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

// public protocol 에러 코드.
// not_applicable: 현재 상태에서 불가능한 작업 요청.
// invalid_args: 잘못된 인자 형식 또는 값.
// image_too_large: imageSizePolicy의 byte/pixel 상한을 초과한 입력.
export type EditorProtocolErrorCode =
  | "invalid_image"
  | "image_decode_failed"
  | "image_too_large"
  | "export_failed"
  | "not_applicable"
  | "invalid_args";

// iframecall runner에 등록할 editor command 목록.
// 각 command는 host가 controller.invoke()로 호출하는 public API 계약이다.
// 와이어 시그니처는 모두 async이므로 setter류도 Promise<void>로 통일해 다른 메서드와 일관성을 유지한다.
export type ImageEditorCommands = {
  updateImage(image?: string): Promise<void>;
  setCropAspectRatios(ratios: ProtocolCropAspectRatio[]): Promise<void>;
  setImageMaxLength(maxLength: number): Promise<void>;
  requestImageResult(): Promise<EditorImageResult>;
  getStateSnapshot(): Promise<EditorStateChangedPayload>;
  // host → iframe 취소 의사 전달. iframe은 standalone Cancel 버튼과 같은 invalidation 경로를 실행하고
  // 별도로 iframe → host `cancel` notify를 보낸다. command 자체는 결과 데이터를 만들지 않으므로 void.
  cancel(): Promise<void>;
};

// Image Editor iframe이 host로 보내는 notification 목록.
// controller.onNotificationFromIframe의 두 번째 generic으로 사용한다.
export type ImageEditorNotifications = {
  stateChanged: EditorStateChangedPayload;
  imageResult: EditorImageResult;
  error: unknown;
  cancel: undefined;
};
