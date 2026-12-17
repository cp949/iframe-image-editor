import {
  type CropAspectRatio,
  defaultCropAspectRatios,
  type EditorErrorCode,
  type EditorState,
  type ImageRequest,
} from "./editorState";

// editor domain lifecycle 의 단일 출처.
// Fabric, DOM, postMessage transport 의존성 없이 image, cleanImage, dirty 보존 정책과
// load/edit/crop/export/error 전이를 한 곳에서 관리한다. UI 와 protocol adapter 는
// 이 reducer 의 결과를 selector 로만 소비한다.

// editor domain lifecycle action.
// load 와 update-image 같은 입력 실패는 image/error 가 받고, crop/export 결과 생성 실패는
// 별도 crop/failed, export/failed 로 분리해 image, cleanImage, dirty 보존 정책을 강제한다.
export type EditorAction =
  | { type: "image/loading" }
  // dirty override 는 paste 교체처럼 새 이미지지만 즉시 dirty 로 들어가야 하는 경로를 위한 옵션.
  // 생략 시 기존 호출자처럼 clean 기준으로 로드된다.
  | { type: "image/loaded"; image: ImageRequest; dirty?: boolean }
  | { type: "image/prepared"; loadKey?: string }
  | {
      type: "image/prepareFailed";
      code: Exclude<EditorErrorCode, "export_failed">;
      message: string;
      previousImage: ImageRequest | null;
      previousCleanImage: ImageRequest | null;
      previousDirty: boolean;
    }
  | { type: "image/cleared" }
  | { type: "image/reset" }
  | {
      type: "image/error";
      code: Exclude<EditorErrorCode, "export_failed">;
      message: string;
    }
  | { type: "edit/touched" }
  | { type: "cropRatios/set"; ratios: readonly CropAspectRatio[] }
  | { type: "cropRatio/select"; key: string | null }
  | { type: "crop/entered" }
  | { type: "crop/canceled" }
  | { type: "crop/applied"; image: ImageRequest }
  | { type: "crop/failed"; message: string }
  | { type: "imageMaxLength/set"; maxLength: number }
  | { type: "export/requested" }
  | { type: "export/succeeded" }
  | { type: "export/failed"; message: string }
  | { type: "export/aborted" };

export function editorReducer(
  state: EditorState,
  action: EditorAction,
): EditorState {
  switch (action.type) {
    case "image/loading":
      // 교체 로드 진행 중에는 사용자가 작업하던 image, cleanImage, dirty 를 그대로 둔다.
      // decode 가 실패해도 기존 편집 결과로 계속 작업할 수 있어야 한다.
      return {
        ...state,
        editorMode: "edit",
        status: "loading",
        operation: "idle",
        error: null,
      };
    case "image/loaded":
      // 새 이미지를 clean 기준으로 잡는 기본 경로.
      // paste 교체처럼 즉시 dirty 가 필요한 호출자는 action.dirty=true 로 override 한다.
      return {
        ...state,
        editorMode: "edit",
        image: action.image,
        cleanImage: action.image,
        status: action.image.loadKey ? "loading" : "ready",
        operation: "idle",
        error: null,
        dirty: action.dirty ?? false,
      };
    case "image/prepared":
      if (
        action.loadKey &&
        (state.image?.loadKey ?? state.image?.src) !== action.loadKey
      ) {
        return state;
      }
      if (state.image === null) {
        return state;
      }
      return {
        ...state,
        status: "ready",
        operation: "idle",
        error: null,
      };
    case "image/prepareFailed":
      return {
        ...state,
        editorMode: "edit",
        image: action.previousImage,
        cleanImage: action.previousCleanImage,
        status: "error",
        operation: "idle",
        error: { code: action.code, message: action.message },
        dirty: action.previousDirty,
      };
    case "image/cleared":
      return {
        ...state,
        editorMode: "edit",
        image: null,
        cleanImage: null,
        status: "empty",
        operation: "idle",
        error: null,
        dirty: false,
      };
    case "image/reset": {
      // cleanImage 가 남아 있으면 마지막 로드 기준으로 되돌린다.
      // 없으면 image/cleared 와 같은 empty 상태로 정리한다.
      if (state.cleanImage) {
        return {
          ...state,
          editorMode: "edit",
          image: state.cleanImage,
          status: "ready",
          operation: "idle",
          error: null,
          dirty: false,
        };
      }
      return {
        ...state,
        editorMode: "edit",
        image: null,
        cleanImage: null,
        status: "empty",
        operation: "idle",
        error: null,
        dirty: false,
      };
    }
    case "image/error":
      // 교체 로드 실패는 사용자 작업물을 보존한 채 typed error 만 남긴다.
      // export_failed 는 export/failed, crop/failed 가 처리하므로 여기서는 받지 않는다.
      return {
        ...state,
        editorMode: "edit",
        status: "error",
        operation: "idle",
        error: { code: action.code, message: action.message },
      };
    case "edit/touched":
      // ready image 가 없을 때는 dirty 토글이 의미가 없으므로 무시한다.
      if (state.image === null || state.status !== "ready") {
        return state;
      }
      // 이미 dirty 면 새 객체를 만들지 않아 selector 메모이제이션과 ref 동등성을 보존한다.
      if (state.dirty) {
        return state;
      }
      return { ...state, dirty: true };
    case "crop/entered":
      return { ...state, editorMode: "crop" };
    case "cropRatios/set": {
      // 지정 여부로 "자유" 허용을 정한다. 빈 목록은 제한 해제다.
      const firstRatio = action.ratios[0];
      if (!firstRatio) {
        return {
          ...state,
          cropAspectRatios: defaultCropAspectRatios,
          cropAllowFree: true,
          selectedCropAspectRatioKey: null,
        };
      }
      return {
        ...state,
        cropAspectRatios: action.ratios,
        cropAllowFree: false,
        selectedCropAspectRatioKey: firstRatio.key,
      };
    }
    case "cropRatio/select":
      // 입력 경로와 무관하게 막힌 "자유" 선택이 상태에 들어오지 않게 한다.
      if (action.key === null && !state.cropAllowFree) return state;
      return { ...state, selectedCropAspectRatioKey: action.key };
    case "crop/canceled":
      return { ...state, editorMode: "edit" };
    case "crop/applied":
      // 새 이미지로 교체하지만 cleanImage 는 그대로 둔다.
      // image/reset 으로 마지막 로드 기준에 다시 돌아갈 수 있어야 한다.
      return {
        ...state,
        editorMode: "edit",
        image: action.image,
        status: action.image.loadKey ? "loading" : "ready",
        operation: "idle",
        error: null,
        dirty: true,
      };
    case "crop/failed":
      // crop 결과 생성 실패는 export 계열 오류로 분류해 export_failed code 를 남긴다.
      // image, cleanImage, dirty 는 보존해 사용자가 다시 시도할 수 있게 한다.
      return {
        ...state,
        editorMode: "edit",
        status: "error",
        operation: "idle",
        error: { code: "export_failed", message: action.message },
      };
    case "imageMaxLength/set":
      return { ...state, imageMaxLength: Math.max(0, action.maxLength) };
    case "export/requested":
      // ready image 가 없으면 export 가 의미가 없으므로 상태를 바꾸지 않는다.
      if (state.image === null || state.status !== "ready") {
        return state;
      }
      return { ...state, operation: "exporting", error: null };
    case "export/succeeded":
      // dirty, status, image 는 모두 유지한다. export 성공이 dirty 를 해소하지 않는다.
      return { ...state, operation: "idle" };
    case "export/failed":
      return {
        ...state,
        editorMode: "edit",
        status: "error",
        operation: "idle",
        error: { code: "export_failed", message: action.message },
      };
    case "export/aborted":
      // 사용자 Cancel 이 호출하는 경로. operation 만 풀고 dirty, image, status, error 는 손대지 않는다.
      return { ...state, operation: "idle" };
  }
}
