/**
 * 이미지 입력과 Fabric 준비 완료 사이의 비동기 lifecycle을 관리한다.
 * EditorShell은 이 hook을 통해 stale 요청, 준비 실패 복구, export 무효화를 한 경로로 처리한다.
 */

import { type RefObject, useCallback, useRef } from "react";
import type { FabricEditorHandle } from "../fabric/fabricTypes";
import {
  getImageFileInputError,
  type ImagePipelineInput,
  isImagePipelineError,
  prepareImageSource,
} from "../image/imagePipeline";
import type { ImageEditorProtocolHandle } from "../protocol/useImageEditorProtocol";
import type { EditorAction } from "../state/editorReducer";
import type { EditorState, ImageRequest } from "../state/editorState";
import { createEditorImagePreparationLifecycle } from "./editorImagePreparationLifecycle";
import type { ExportGuard } from "./exportGuard";

type UseEditorImagePreparationInput = {
  dispatch: (action: EditorAction) => void;
  exportGuard: Pick<ExportGuard, "invalidate">;
  fabricEditorRef: RefObject<FabricEditorHandle | null>;
  protocolHandleRef: RefObject<ImageEditorProtocolHandle>;
  stateRef: RefObject<EditorState>;
};

type ImagePrepareRunOptions = {
  input: ImagePipelineInput;
  getDirty?: () => boolean;
  loadKeyPrefix: "paste" | "ui";
  mapError: (err: unknown) => MappedImageError;
  validateBeforeLoading?: () => MappedImageError | null;
};

/**
 * UI와 protocol 이미지 교체가 공유하는 준비 상태를 관리한다.
 * decode 성공 후 Fabric 객체 준비가 끝날 때까지 loadKey 단위로 stale 여부와 fallback을 추적한다.
 */
export function useEditorImagePreparation({
  dispatch,
  exportGuard,
  fabricEditorRef,
  protocolHandleRef,
  stateRef,
}: UseEditorImagePreparationInput) {
  const imageRequestSeqRef = useRef(0);
  const generationSeqRef = useRef(0);
  const lifecycleRef = useRef(createEditorImagePreparationLifecycle());

  const invalidateGeneration = useCallback(() => {
    const currentLoadKey =
      stateRef.current.image?.loadKey ?? stateRef.current.image?.src;
    generationSeqRef.current += 1;
    exportGuard.invalidate();
    lifecycleRef.current.invalidateGeneration(currentLoadKey);
  }, [exportGuard, stateRef]);

  const invalidateEditorWork = useCallback(() => {
    imageRequestSeqRef.current += 1;
    invalidateGeneration();
  }, [invalidateGeneration]);

  const waitForImageReadyForExport = useCallback(
    (loadKey: string) => {
      if (fabricEditorRef.current?.isImageReadyFor(loadKey)) {
        return Promise.resolve(true);
      }
      return lifecycleRef.current.waitForImageReady(loadKey);
    },
    [fabricEditorRef],
  );

  const rememberPrepareFallback = useCallback(
    (loadKey: string) => {
      const previousState = stateRef.current;
      lifecycleRef.current.rememberFallback(loadKey, {
        previousImage: previousState.image,
        previousCleanImage: previousState.cleanImage,
        previousDirty: previousState.dirty,
      });
    },
    [stateRef],
  );

  const clearImage = useCallback(() => {
    invalidateEditorWork();
    dispatch({ type: "image/cleared" });
  }, [dispatch, invalidateEditorWork]);

  const sendMappedImageError = useCallback(
    (mapped: MappedImageError) => {
      dispatch({
        type: "image/error",
        code: mapped.code,
        message: mapped.message,
      });
      // UI 입력 경로의 lifecycle notify는 특정 public command 실패가 아니므로 command를 붙이지 않는다.
      protocolHandleRef.current.sendError({
        code: mapped.code,
        message: mapped.message,
      });
    },
    [dispatch, protocolHandleRef],
  );

  const runImagePrepare = useCallback(
    async ({
      input,
      getDirty,
      loadKeyPrefix,
      mapError,
      validateBeforeLoading,
    }: ImagePrepareRunOptions) => {
      const requestSeq = imageRequestSeqRef.current + 1;
      imageRequestSeqRef.current = requestSeq;
      // paste 교체 여부처럼 현재 generation을 무효화하기 전에 읽어야 하는 값을 먼저 고정한다.
      const dirty = getDirty?.();
      invalidateGeneration();

      // non-image File은 기존처럼 loading 상태를 만들지 않고 즉시 거절한다.
      const inputError = validateBeforeLoading?.();
      if (inputError) {
        sendMappedImageError(inputError);
        return;
      }

      dispatch({ type: "image/loading" });

      try {
        const prepared = await prepareImageSource(input);
        if (imageRequestSeqRef.current !== requestSeq) return;
        const loadKey = `${loadKeyPrefix}:${requestSeq}`;
        const loadedImage: ImageRequest = {
          ...prepared,
          loadKey,
        };
        rememberPrepareFallback(loadKey);
        const loadedAction: Extract<EditorAction, { type: "image/loaded" }> = {
          type: "image/loaded",
          image: loadedImage,
        };
        if (dirty !== undefined) loadedAction.dirty = dirty;
        dispatch(loadedAction);
      } catch (err) {
        if (imageRequestSeqRef.current !== requestSeq) return;
        sendMappedImageError(mapError(err));
      }
    },
    [
      dispatch,
      invalidateGeneration,
      rememberPrepareFallback,
      sendMappedImageError,
    ],
  );

  const loadImage = useCallback(
    async (src: string) => {
      // image pipeline adapter가 decode/format detection/오류 매핑을 책임진다.
      // hook은 stale guard와 loadKey 부여만 담당한다.
      await runImagePrepare({
        input: {
          kind: "dataUrl",
          source: "ui",
          src,
        },
        loadKeyPrefix: "ui",
        mapError: mapLoadImageError,
      });
    },
    [runImagePrepare],
  );

  const loadFile = useCallback(
    async (file: File | null) => {
      if (!file) return;
      await runImagePrepare({
        input: {
          file,
          kind: "file",
          source: "ui",
        },
        loadKeyPrefix: "ui",
        mapError: mapLoadFileError,
        validateBeforeLoading: () => getImageFileInputError(file),
      });
    },
    [runImagePrepare],
  );

  const loadPastedFile = useCallback(
    async (file: File) => {
      // paste 교체는 loadFile과 동일한 file 입력 pipeline을 사용하되,
      // 기존 이미지를 새 이미지로 갈아끼우는 행위 자체가 dirty 변화이므로
      // image=null이 아닌 상태에서 들어왔다면 image/loaded를 dirty=true로 표시해야 한다.
      // 또한 loadKey prefix를 paste:로 분리해 ui 입력과 추적/디버깅 시 구분한다.
      await runImagePrepare({
        getDirty: () => stateRef.current.image !== null,
        input: {
          file,
          kind: "file",
          source: "ui",
        },
        loadKeyPrefix: "paste",
        mapError: mapLoadFileError,
        validateBeforeLoading: () => getImageFileInputError(file),
      });
    },
    [runImagePrepare, stateRef],
  );

  const handleFabricImageReady = useCallback(
    (loadKey: string) => {
      const result = lifecycleRef.current.resolveFabricImageReady(loadKey);
      if (result.kind === "invalidated") return;
      const currentImage = stateRef.current.image;
      const currentLoadKey = currentImage?.loadKey ?? currentImage?.src;
      if (currentLoadKey !== loadKey) return;
      dispatch({ type: "image/prepared", loadKey });
    },
    [dispatch, stateRef],
  );

  const handleFabricImageLoadFailed = useCallback(
    (loadKey: string) => {
      const result = lifecycleRef.current.resolveFabricImageLoadFailed(loadKey);
      if (result.kind !== "fallback") return;
      const currentImage = stateRef.current.image;
      const currentLoadKey = currentImage?.loadKey ?? currentImage?.src;
      if (currentLoadKey !== loadKey) return;
      const { fallback } = result;
      const previousLoadKey =
        fallback.previousImage?.loadKey ?? fallback.previousImage?.src;
      lifecycleRef.current.invalidateLoadKey(previousLoadKey);
      dispatch({
        type: "image/prepareFailed",
        code: "image_decode_failed",
        message: "The image could not be read.",
        ...fallback,
      });
      protocolHandleRef.current.sendError({
        code: "image_decode_failed",
        message: "The image could not be read.",
      });
    },
    [dispatch, protocolHandleRef, stateRef],
  );

  const createCropLoadKey = useCallback(() => {
    imageRequestSeqRef.current += 1;
    return `crop:${imageRequestSeqRef.current}`;
  }, []);

  return {
    clearImage,
    createCropLoadKey,
    generationSeqRef,
    handleFabricImageLoadFailed,
    handleFabricImageReady,
    imageRequestSeqRef,
    invalidateEditorWork,
    invalidateGeneration,
    loadFile,
    loadImage,
    loadPastedFile,
    waitForImageReadyForExport,
  };
}

type MappedImageError = {
  code: "image_decode_failed" | "invalid_image" | "image_too_large";
  message: string;
};

/**
 * loadImage catch에서 reducer/protocol에 같이 보낼 code/message를 결정한다.
 * pipeline invalid_image와 image_too_large는 adapter가 준 메시지를 그대로 전달해
 * 정책별 사용자 안내(예: 24MP 상한 안내)를 host와 UI에 동일하게 노출한다.
 * image_decode_failed와 unknown 예외만 loadImage 전용 사용자 메시지로 통일한다.
 */
function mapLoadImageError(err: unknown): MappedImageError {
  if (isImagePipelineError(err)) {
    if (err.code === "invalid_image") {
      return { code: "invalid_image", message: err.message };
    }
    if (err.code === "image_too_large") {
      return { code: "image_too_large", message: err.message };
    }
    if (err.code === "image_decode_failed") {
      return {
        code: "image_decode_failed",
        message: "Choose a valid image file and try again.",
      };
    }
  }
  return {
    code: "image_decode_failed",
    message: "Choose a valid image file and try again.",
  };
}

/**
 * loadFile catch에서 reducer/protocol에 같이 보낼 code/message를 결정한다.
 * pipeline invalid_image와 image_too_large는 adapter 메시지를 유지하고,
 * 그 외(image_decode_failed, unknown) 실패는 file 경로 사용자 메시지로 통일한다.
 */
function mapLoadFileError(err: unknown): MappedImageError {
  if (isImagePipelineError(err)) {
    if (err.code === "invalid_image") {
      return { code: "invalid_image", message: err.message };
    }
    if (err.code === "image_too_large") {
      return { code: "image_too_large", message: err.message };
    }
    if (err.code === "image_decode_failed") {
      return {
        code: "image_decode_failed",
        message: "The image could not be read.",
      };
    }
  }
  return {
    code: "image_decode_failed",
    message: "The image could not be read.",
  };
}
