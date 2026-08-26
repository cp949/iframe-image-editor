/**
 * host에서 들어오는 Image Editor command를 검증하고 editor callback으로 연결한다.
 * iframe runner에 등록되는 command class와 테스트용 wrapper factory를 함께 둔다.
 */

import type { IframeHelper } from "@cp949/iframecall/iframe";
import { validateImageEditorCommandArgs } from "./imageEditorIframecallAdapter";
import type {
  EditorImageResult,
  EditorStateChangedPayload,
  ImageEditorCommands,
  ImageEditorNotifications,
  ProtocolCropAspectRatio,
} from "./types";

/**
 * host command가 호출할 editor orchestration callback 모음.
 * runner command instance는 이 타입의 ref를 통해 최신 render의 callback을 호출한다.
 */
export type ImageEditorProtocolCommands = {
  readonly updateImage: (image?: string) => Promise<void>;
  readonly setCropAspectRatios: (ratios: ProtocolCropAspectRatio[]) => void;
  readonly setImageMaxLength: (maxLength: number) => void;
  readonly requestImageResult: () => Promise<EditorImageResult>;
  readonly getStateSnapshot: () => Promise<EditorStateChangedPayload>;
  // host의 외부 Cancel 버튼이 호출하는 cancel command callback.
  // standalone Cancel 버튼과 같은 invalidation helper를 공유하도록 EditorShell이 주입한다.
  readonly cancel: () => Promise<void>;
};

const DEFAULT_IMAGE_EDITOR_PROTOCOL_COMMANDS: ImageEditorProtocolCommands = {
  updateImage: async () => {},
  setCropAspectRatios: () => {},
  setImageMaxLength: () => {},
  requestImageResult: async () => ({
    value: "",
    width: 0,
    height: 0,
    mimeType: "image/png",
  }),
  getStateSnapshot: async () => ({
    mode: "edit",
    hasImage: false,
    isDirty: false,
    isLoading: false,
    canApply: false,
    canCancelCrop: false,
    errorCode: null,
  }),
  // 주입 전 noop. EditorShell이 mount되면 실제 cancel helper로 교체된다.
  cancel: async () => {},
};

/**
 * raw unknown[] args를 검증한 뒤 typed editor callback을 호출하는 command wrapper factory.
 * 실제 runner 등록에는 ImageEditorCommandsImpl class를 사용한다.
 * 기존 테스트가 이 함수를 직접 import하므로 export를 유지한다.
 */
export function createValidatedImageEditorCommands(
  callbacks: ImageEditorProtocolCommands,
): ImageEditorCommands {
  function makeWrapper<K extends keyof ImageEditorCommands>(command: K) {
    return async (...args: unknown[]): Promise<unknown> => {
      const validationError = validateImageEditorCommandArgs(
        command as string,
        args as unknown[],
      );
      if (validationError !== null) {
        throw validationError;
      }
      if (command === "updateImage") {
        return (callbacks.updateImage as (image?: string) => Promise<void>)(
          args[0] as string | undefined,
        );
      }
      if (command === "setCropAspectRatios") {
        return callbacks.setCropAspectRatios(
          args[0] as ProtocolCropAspectRatio[],
        );
      }
      if (command === "setImageMaxLength") {
        return callbacks.setImageMaxLength(args[0] as number);
      }
      if (command === "requestImageResult") {
        return callbacks.requestImageResult();
      }
      if (command === "getStateSnapshot") {
        return callbacks.getStateSnapshot();
      }
      if (command === "cancel") {
        return callbacks.cancel();
      }
    };
  }

  return {
    updateImage: makeWrapper(
      "updateImage",
    ) as ImageEditorCommands["updateImage"],
    setCropAspectRatios: makeWrapper(
      "setCropAspectRatios",
    ) as ImageEditorCommands["setCropAspectRatios"],
    setImageMaxLength: makeWrapper(
      "setImageMaxLength",
    ) as ImageEditorCommands["setImageMaxLength"],
    requestImageResult: makeWrapper(
      "requestImageResult",
    ) as ImageEditorCommands["requestImageResult"],
    getStateSnapshot: makeWrapper(
      "getStateSnapshot",
    ) as ImageEditorCommands["getStateSnapshot"],
    cancel: makeWrapper("cancel") as ImageEditorCommands["cancel"],
  };
}

/**
 * runner에 등록되는 Commands class.
 * callbacksRef instance field를 통해 render cycle과 분리된 최신 callback을 참조한다.
 * setCallbacks 같은 public prototype setter를 두지 않아 host가 dispatch 대상으로 인식하지 못한다.
 */
export class ImageEditorCommandsImpl implements ImageEditorCommands {
  /**
   * 최신 editor callback을 가리키는 ref.
   * hook이 mount 후 직접 instance field를 교체한다 (prototype setter 없음).
   * default noop을 두어 callbacks 주입 전 call이 들어와도 안전하다.
   */
  public callbacksRef: { current: ImageEditorProtocolCommands } = {
    current: DEFAULT_IMAGE_EDITOR_PROTOCOL_COMMANDS,
  };

  // CommandsConstructor 시그니처를 만족하기 위해 constructor를 명시한다.
  // Image Editor는 host로 직접 notify를 보내지 않으므로 iframeHelper를 저장하지 않는다.
  // sendNotificationToHost/sendReadyToHost는 createActiveHandle을 통해 runner handle에서 호출한다.
  constructor(_iframeHelper: IframeHelper<ImageEditorNotifications>) {}

  async updateImage(...args: unknown[]): Promise<void> {
    const validationError = validateImageEditorCommandArgs("updateImage", args);
    if (validationError !== null) throw validationError;
    return this.callbacksRef.current.updateImage(args[0] as string | undefined);
  }

  async setCropAspectRatios(...args: unknown[]): Promise<void> {
    const validationError = validateImageEditorCommandArgs(
      "setCropAspectRatios",
      args,
    );
    if (validationError !== null) throw validationError;
    this.callbacksRef.current.setCropAspectRatios(
      args[0] as ProtocolCropAspectRatio[],
    );
  }

  async setImageMaxLength(...args: unknown[]): Promise<void> {
    const validationError = validateImageEditorCommandArgs(
      "setImageMaxLength",
      args,
    );
    if (validationError !== null) throw validationError;
    this.callbacksRef.current.setImageMaxLength(args[0] as number);
  }

  async requestImageResult(...args: unknown[]): Promise<EditorImageResult> {
    const validationError = validateImageEditorCommandArgs(
      "requestImageResult",
      args,
    );
    if (validationError !== null) throw validationError;
    return this.callbacksRef.current.requestImageResult();
  }

  async getStateSnapshot(
    ...args: unknown[]
  ): Promise<EditorStateChangedPayload> {
    const validationError = validateImageEditorCommandArgs(
      "getStateSnapshot",
      args,
    );
    if (validationError !== null) throw validationError;
    return this.callbacksRef.current.getStateSnapshot();
  }

  async cancel(...args: unknown[]): Promise<void> {
    const validationError = validateImageEditorCommandArgs("cancel", args);
    if (validationError !== null) throw validationError;
    return this.callbacksRef.current.cancel();
  }
}
