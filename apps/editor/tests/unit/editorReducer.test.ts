/**
 * editor domain reducer의 상태 모델과 selector를 검증한다.
 * 이미지 로드, 편집, crop, export, error 상태 전이가 host 통합에 필요한 snapshot으로 계산되는지 확인한다.
 */
import { describe, expect, it } from "vitest";
import { editorReducer } from "../../src/state/editorReducer";
import {
  createEditorStateSnapshot,
  createInitialEditorState,
  defaultCropAspectRatios,
  type ImageRequest,
} from "../../src/state/editorState";

/**
 * reducer 전이 테스트에서 반복 사용하는 로드 완료 상태를 만든다.
 * 각 테스트는 이 상태에서 편집, crop, export action만 바꿔 검증한다.
 */
function createReadyState() {
  return editorReducer(
    createInitialEditorState({ routeMode: "create", uiMode: "standalone" }),
    {
      type: "image/loaded",
      image: {
        src: "data:image/png;base64,original",
        format: "png",
        width: 200,
        height: 100,
      },
    },
  );
}

/**
 * dirty override 테스트에서 paste 교체로 들어오는 새 이미지를 만들기 위한 헬퍼.
 * src/format/width/height 만 바꿔도 같은 ImageRequest 모양을 일관되게 만든다.
 */
function createImage(input: {
  src: string;
  width: number;
  height: number;
  loadKey?: string;
}): ImageRequest {
  return {
    src: input.src,
    format: "png",
    width: input.width,
    height: input.height,
    loadKey: input.loadKey,
  };
}

describe("이미지 편집 도메인 reducer 상태 전이", () => {
  it("이미지를 로드하면 ready 상태가 되고 clean 문서로 저장한다", () => {
    const state = createInitialEditorState({ routeMode: "create" });
    const next = editorReducer(state, {
      type: "image/loaded",
      image: {
        src: "data:image/png;base64,a",
        format: "png",
        width: 1,
        height: 1,
      },
    });
    expect(next.status).toBe("ready");
    expect(next.image?.format).toBe("png");
  });

  it("자르기 비율 목록을 교체하면 첫 비율을 선택한다", () => {
    const state = createInitialEditorState({ routeMode: "edit" });
    const next = editorReducer(state, {
      type: "cropRatios/set",
      ratios: [{ key: "1:1", ratio: 1 }],
    });
    expect(next.selectedCropAspectRatioKey).toBe("1:1");
  });

  it("이미지 로드 직후에는 edit 모드로 진입한다", () => {
    const state = createInitialEditorState({ routeMode: "create" });
    const next = editorReducer(state, {
      type: "image/loaded",
      image: {
        src: "data:image/png;base64,test",
        format: "png",
        width: 100,
        height: 80,
      },
    });

    expect(next.editorMode).toBe("edit");
    expect(next.image?.src).toBe("data:image/png;base64,test");
  });

  it("자르기 모드에 들어갔다 나와도 편집을 끝내지 않는다", () => {
    const state = editorReducer(
      createInitialEditorState({ routeMode: "create" }),
      {
        type: "image/loaded",
        image: {
          src: "data:image/png;base64,test",
          format: "png",
          width: 100,
          height: 80,
        },
      },
    );

    const cropping = editorReducer(state, { type: "crop/entered" });
    expect(cropping.editorMode).toBe("crop");

    const editing = editorReducer(cropping, { type: "crop/canceled" });
    expect(editing.editorMode).toBe("edit");
  });

  it("자르기 결과 이미지는 새 편집 대상으로 저장된다", () => {
    const state = editorReducer(
      createInitialEditorState({ routeMode: "create" }),
      {
        type: "image/loaded",
        image: {
          src: "data:image/png;base64,original",
          format: "png",
          width: 200,
          height: 100,
        },
      },
    );

    const next = editorReducer(state, {
      type: "crop/applied",
      image: {
        src: "data:image/png;base64,cropped",
        format: "png",
        width: 80,
        height: 80,
      },
    });

    expect(next.image).toEqual({
      src: "data:image/png;base64,cropped",
      format: "png",
      width: 80,
      height: 80,
    });
    expect(next.editorMode).toBe("edit");
  });

  it("비율 목록을 지정하면 자유 비율을 막고 첫 비율을 선택한다", () => {
    const state = createInitialEditorState({ routeMode: "edit" });
    const next = editorReducer(state, {
      type: "cropRatios/set",
      ratios: [
        { key: "4:3", ratio: 4 / 3 },
        { key: "16:9", ratio: 16 / 9 },
      ],
    });

    expect(next.cropAllowFree).toBe(false);
    expect(next.cropAspectRatios.map((ratio) => ratio.key)).toEqual([
      "4:3",
      "16:9",
    ]);
    expect(next.selectedCropAspectRatioKey).toBe("4:3");
  });

  it("빈 비율 목록을 지정하면 기본 비율과 자유 비율로 돌아간다", () => {
    const restricted = editorReducer(
      createInitialEditorState({ routeMode: "edit" }),
      { type: "cropRatios/set", ratios: [{ key: "1:1", ratio: 1 }] },
    );
    const next = editorReducer(restricted, {
      type: "cropRatios/set",
      ratios: [],
    });

    expect(next.cropAllowFree).toBe(true);
    expect(next.cropAspectRatios).toBe(defaultCropAspectRatios);
    expect(next.selectedCropAspectRatioKey).toBeNull();
  });

  it("제한 목록을 다른 제한 목록으로 바꾸면 자유 비율은 계속 막히고 새 첫 비율을 선택한다", () => {
    const first = editorReducer(
      createInitialEditorState({ routeMode: "edit" }),
      {
        type: "cropRatios/set",
        ratios: [{ key: "1:1", ratio: 1 }],
      },
    );
    const next = editorReducer(first, {
      type: "cropRatios/set",
      ratios: [{ key: "16:9", ratio: 16 / 9 }],
    });

    expect(next.cropAllowFree).toBe(false);
    expect(next.selectedCropAspectRatioKey).toBe("16:9");
  });

  it("자유 비율이 막힌 상태에서 자유 선택 요청은 상태를 바꾸지 않는다", () => {
    const restricted = editorReducer(
      createInitialEditorState({ routeMode: "edit" }),
      { type: "cropRatios/set", ratios: [{ key: "1:1", ratio: 1 }] },
    );
    const next = editorReducer(restricted, {
      type: "cropRatio/select",
      key: null,
    });

    expect(next).toBe(restricted);
  });

  it("초기 상태는 자유 비율을 허용한다", () => {
    expect(
      createInitialEditorState({ routeMode: "create" }).cropAllowFree,
    ).toBe(true);
  });

  it("음수 imageMaxLength 는 0으로 보정된다", () => {
    const state = createInitialEditorState({ routeMode: "create" });
    const next = editorReducer(state, {
      type: "imageMaxLength/set",
      maxLength: -10,
    });

    expect(next.imageMaxLength).toBe(0);
  });

  it("초기 상태 snapshot은 host가 Apply를 비활성화할 값을 제공한다", () => {
    const state = createInitialEditorState({
      routeMode: "create",
      uiMode: "standalone",
    });

    expect(createEditorStateSnapshot(state)).toEqual({
      routeMode: "create",
      uiMode: "standalone",
      mode: "edit",
      editorMode: "edit",
      hasImage: false,
      isDirty: false,
      isLoading: false,
      isExporting: false,
      canApply: false,
      canCancelCrop: false,
      canEnterCrop: false,
      errorCode: null,
    });
  });

  it("준비 상태의 clean 이미지는 Apply 가능하지만 dirty는 false로 유지한다", () => {
    const state = editorReducer(
      createInitialEditorState({ routeMode: "edit", uiMode: "embedded" }),
      {
        type: "image/loaded",
        image: {
          src: "data:image/png;base64,ready",
          format: "png",
          width: 100,
          height: 80,
        },
      },
    );

    expect(createEditorStateSnapshot(state)).toMatchObject({
      routeMode: "edit",
      uiMode: "embedded",
      mode: "edit",
      hasImage: true,
      isDirty: false,
      canApply: true,
      canEnterCrop: true,
    });
  });

  it("자르기 진행 중에는 crop 재진입이 불가능하다", () => {
    const cropping = editorReducer(createReadyState(), {
      type: "crop/entered",
    });

    expect(createEditorStateSnapshot(cropping).canEnterCrop).toBe(false);
  });

  it("내보내기 진행 중에는 crop 진입이 불가능하다", () => {
    const exporting = editorReducer(createReadyState(), {
      type: "export/requested",
    });

    expect(createEditorStateSnapshot(exporting).canEnterCrop).toBe(false);
  });

  it("사용자 편집이 발생하면 dirty가 true가 된다", () => {
    const next = editorReducer(createReadyState(), { type: "edit/touched" });

    expect(next.dirty).toBe(true);
    expect(createEditorStateSnapshot(next).isDirty).toBe(true);
  });

  it("이미지를 지우면 clean 기준과 dirty와 진행 중 작업을 모두 비운다", () => {
    const dirty = editorReducer(createReadyState(), { type: "edit/touched" });
    const exporting = editorReducer(dirty, { type: "export/requested" });
    const next = editorReducer(exporting, { type: "image/cleared" });

    expect(next.image).toBeNull();
    expect(next.cleanImage).toBeNull();
    expect(next.status).toBe("empty");
    expect(next.operation).toBe("idle");
    expect(next.error).toBeNull();
    expect(next.dirty).toBe(false);
    expect(createEditorStateSnapshot(next)).toMatchObject({
      hasImage: false,
      isDirty: false,
      canApply: false,
    });
  });

  it("기존 이미지 교체 로딩 중에는 이미지를 보존하되 Apply를 비활성화한다", () => {
    const dirty = editorReducer(createReadyState(), { type: "edit/touched" });
    const loading = editorReducer(dirty, { type: "image/loading" });

    expect(loading.image?.src).toBe("data:image/png;base64,original");
    expect(loading.cleanImage?.src).toBe("data:image/png;base64,original");
    expect(loading.dirty).toBe(true);
    expect(createEditorStateSnapshot(loading)).toMatchObject({
      hasImage: true,
      isDirty: true,
      isLoading: true,
      canApply: false,
    });
  });

  it("로드 키가 있는 이미지 로드는 Fabric 준비 전까지 Apply를 비활성화한다", () => {
    const state = createInitialEditorState({ routeMode: "create" });
    const loading = editorReducer(state, {
      type: "image/loaded",
      image: {
        src: "data:image/png;base64:next",
        loadKey: "ui:1",
        format: "png",
        width: 100,
        height: 80,
      },
    });

    expect(loading.status).toBe("loading");
    expect(createEditorStateSnapshot(loading)).toMatchObject({
      hasImage: true,
      isLoading: true,
      canApply: false,
    });
  });

  it("일치하는 loadKey의 image/prepared만 ready 상태로 전환한다", () => {
    const state = createInitialEditorState({ routeMode: "create" });
    const loading = editorReducer(state, {
      type: "image/loaded",
      image: {
        src: "data:image/png;base64:next",
        loadKey: "ui:1",
        format: "png",
        width: 100,
        height: 80,
      },
    });
    const stalePrepared = editorReducer(loading, {
      type: "image/prepared",
      loadKey: "ui:stale",
    });
    const prepared = editorReducer(stalePrepared, {
      type: "image/prepared",
      loadKey: "ui:1",
    });

    expect(stalePrepared.status).toBe("loading");
    expect(prepared.status).toBe("ready");
    expect(createEditorStateSnapshot(prepared).canApply).toBe(true);
  });

  it("이미지 준비 실패는 이전 이미지와 dirty 상태를 복원하고 error를 남긴다", () => {
    const dirty = editorReducer(createReadyState(), { type: "edit/touched" });
    const loading = editorReducer(dirty, {
      type: "image/loaded",
      image: {
        src: "data:image/png;base64:next",
        loadKey: "ui:1",
        format: "png",
        width: 100,
        height: 80,
      },
    });
    const failed = editorReducer(loading, {
      type: "image/prepareFailed",
      code: "image_decode_failed",
      message: "The image could not be read.",
      previousImage: dirty.image,
      previousCleanImage: dirty.cleanImage,
      previousDirty: dirty.dirty,
    });

    expect(failed.image?.src).toBe("data:image/png;base64,original");
    expect(failed.cleanImage?.src).toBe("data:image/png;base64,original");
    expect(failed.dirty).toBe(true);
    expect(failed.status).toBe("error");
    expect(createEditorStateSnapshot(failed)).toMatchObject({
      canApply: false,
      errorCode: "image_decode_failed",
    });
  });

  it("자르기 모드 취소는 edit 모드로 돌아가고 dirty를 바꾸지 않는다", () => {
    const cropping = editorReducer(createReadyState(), {
      type: "crop/entered",
    });
    const next = editorReducer(cropping, { type: "crop/canceled" });

    expect(next.editorMode).toBe("edit");
    expect(next.dirty).toBe(false);
    expect(createEditorStateSnapshot(next).canCancelCrop).toBe(false);
  });

  it("이미 dirty 한 상태에서 자르기 취소는 dirty를 그대로 유지한다", () => {
    const dirty = editorReducer(createReadyState(), { type: "edit/touched" });
    const cropping = editorReducer(dirty, {
      type: "crop/entered",
    });
    const next = editorReducer(cropping, { type: "crop/canceled" });

    expect(next.editorMode).toBe("edit");
    expect(next.dirty).toBe(true);
    expect(createEditorStateSnapshot(next).isDirty).toBe(true);
  });

  it("자르기 모드에서는 Apply가 비활성화되고 crop 취소만 가능하다", () => {
    const cropping = editorReducer(createReadyState(), {
      type: "crop/entered",
    });

    expect(createEditorStateSnapshot(cropping)).toMatchObject({
      mode: "crop",
      canApply: false,
      canCancelCrop: true,
    });
  });

  it("자르기 적용은 새 이미지를 저장하고 dirty 상태로 edit 모드에 돌아간다", () => {
    const cropping = editorReducer(createReadyState(), {
      type: "crop/entered",
    });
    const next = editorReducer(cropping, {
      type: "crop/applied",
      image: {
        src: "data:image/png;base64,cropped",
        format: "png",
        width: 80,
        height: 80,
      },
    });

    expect(next.image?.src).toBe("data:image/png;base64,cropped");
    expect(next.cleanImage?.src).toBe("data:image/png;base64,original");
    expect(next.editorMode).toBe("edit");
    expect(next.dirty).toBe(true);
  });

  it("로드 키가 있는 자르기 결과는 Fabric 준비 전까지 Apply를 비활성화한다", () => {
    const cropping = editorReducer(createReadyState(), {
      type: "crop/entered",
    });
    const loading = editorReducer(cropping, {
      type: "crop/applied",
      image: {
        src: "data:image/png;base64,cropped",
        loadKey: "crop:1",
        format: "png",
        width: 80,
        height: 80,
      },
    });
    const prepared = editorReducer(loading, {
      type: "image/prepared",
      loadKey: "crop:1",
    });

    expect(loading.status).toBe("loading");
    expect(createEditorStateSnapshot(loading).canApply).toBe(false);
    expect(prepared.status).toBe("ready");
    expect(createEditorStateSnapshot(prepared).canApply).toBe(true);
  });

  it("초기화는 마지막 로드 기준 이미지로 돌아가고 clean 상태가 된다", () => {
    const dirty = editorReducer(createReadyState(), {
      type: "crop/applied",
      image: {
        src: "data:image/png;base64,cropped",
        format: "png",
        width: 80,
        height: 80,
      },
    });
    const next = editorReducer(dirty, { type: "image/reset" });

    expect(next.image?.src).toBe("data:image/png;base64,original");
    expect(next.editorMode).toBe("edit");
    expect(next.dirty).toBe(false);
  });

  it("내보내기 요청 중에는 exporting 상태가 되고 Apply가 비활성화된다", () => {
    const next = editorReducer(createReadyState(), {
      type: "export/requested",
    });

    expect(next.operation).toBe("exporting");
    expect(createEditorStateSnapshot(next)).toMatchObject({
      isExporting: true,
      canApply: false,
    });
  });

  it("내보내기 성공은 편집 dirty 상태를 유지하고 exporting만 해제한다", () => {
    const dirty = editorReducer(createReadyState(), { type: "edit/touched" });
    const exporting = editorReducer(dirty, { type: "export/requested" });
    const next = editorReducer(exporting, { type: "export/succeeded" });

    expect(next.operation).toBe("idle");
    expect(next.dirty).toBe(true);
    expect(createEditorStateSnapshot(next).canApply).toBe(true);
  });

  it("내보내기 실패는 export_failed error를 남기고 Apply를 비활성화한다", () => {
    const exporting = editorReducer(createReadyState(), {
      type: "export/requested",
    });
    const next = editorReducer(exporting, {
      type: "export/failed",
      message: "The edited image could not be generated.",
    });

    expect(next.status).toBe("error");
    expect(next.operation).toBe("idle");
    expect(next.error).toEqual({
      code: "export_failed",
      message: "The edited image could not be generated.",
    });
    expect(createEditorStateSnapshot(next)).toMatchObject({
      canApply: false,
      errorCode: "export_failed",
    });
  });

  it("이미지 오류는 typed error를 남기고 Apply를 비활성화한다", () => {
    const next = editorReducer(createReadyState(), {
      type: "image/error",
      code: "image_decode_failed",
      message: "The image could not be read.",
    });

    expect(next.status).toBe("error");
    expect(next.operation).toBe("idle");
    expect(next.error).toEqual({
      code: "image_decode_failed",
      message: "The image could not be read.",
    });
    expect(createEditorStateSnapshot(next)).toMatchObject({
      canApply: false,
      errorCode: "image_decode_failed",
    });
  });

  it("크기 초과 이미지 오류는 image_too_large 코드를 그대로 snapshot에 노출한다", () => {
    // image/error는 Exclude<EditorErrorCode, "export_failed">를 받으므로
    // RM-044에서 추가된 image_too_large도 reducer 변경 없이 그대로 dispatch될 수 있다.
    const next = editorReducer(createReadyState(), {
      type: "image/error",
      code: "image_too_large",
      message: "Image is too large. Choose an image up to 24 megapixels.",
    });

    expect(next.error).toEqual({
      code: "image_too_large",
      message: "Image is too large. Choose an image up to 24 megapixels.",
    });
    expect(createEditorStateSnapshot(next).errorCode).toBe("image_too_large");
  });

  it("자르기 결과 생성 실패는 edit 모드로 돌아가 복구 경로를 남긴다", () => {
    const cropping = editorReducer(createReadyState(), {
      type: "crop/entered",
    });
    const next = editorReducer(cropping, {
      type: "crop/failed",
      message: "The edited image could not be generated.",
    });

    expect(next.editorMode).toBe("edit");
    expect(next.status).toBe("error");
    expect(next.image?.src).toBe("data:image/png;base64,original");
    expect(createEditorStateSnapshot(next)).toMatchObject({
      mode: "edit",
      canApply: false,
      canCancelCrop: false,
      errorCode: "export_failed",
    });
  });

  it("기존 이미지가 있는 상태에서 교체 로드가 실패하면 이미지와 dirty를 보존한다", () => {
    const dirty = editorReducer(createReadyState(), { type: "edit/touched" });
    const loading = editorReducer(dirty, { type: "image/loading" });
    const next = editorReducer(loading, {
      type: "image/error",
      code: "image_decode_failed",
      message: "The image could not be read.",
    });

    expect(next.image?.src).toBe("data:image/png;base64,original");
    expect(next.cleanImage?.src).toBe("data:image/png;base64,original");
    expect(next.dirty).toBe(true);
    expect(createEditorStateSnapshot(next)).toMatchObject({
      hasImage: true,
      canApply: false,
      errorCode: "image_decode_failed",
    });
  });

  it("이미지 디코드 실패 후 정상 이미지 로드가 성공하면 errorCode 가 null 로 회복된다", () => {
    // RM-060: host UI 가 stateChanged.errorCode 로 보여주던 에러는
    // 정상 이미지 reload 가 성공하는 즉시 사라져야 하고 Apply 도 다시 활성화되어야 한다.
    const failed = editorReducer(createReadyState(), {
      type: "image/error",
      code: "image_decode_failed",
      message: "The image could not be read.",
    });
    expect(createEditorStateSnapshot(failed).errorCode).toBe(
      "image_decode_failed",
    );

    const recovered = editorReducer(failed, {
      type: "image/loaded",
      image: createImage({
        src: "data:image/png;base64,recovered",
        width: 120,
        height: 90,
      }),
    });

    expect(recovered.error).toBeNull();
    expect(recovered.status).toBe("ready");
    expect(createEditorStateSnapshot(recovered)).toMatchObject({
      hasImage: true,
      isLoading: false,
      canApply: true,
      errorCode: null,
    });
  });

  it("내보내기 중 Cancel은 operation만 해제하고 image와 dirty는 유지한다", () => {
    const dirty = editorReducer(createReadyState(), { type: "edit/touched" });
    const exporting = editorReducer(dirty, { type: "export/requested" });
    const next = editorReducer(exporting, { type: "export/aborted" });

    expect(next.operation).toBe("idle");
    expect(next.status).toBe("ready");
    expect(next.dirty).toBe(true);
    expect(next.image?.src).toBe("data:image/png;base64,original");
    expect(createEditorStateSnapshot(next).canApply).toBe(true);
  });

  it("붙여넣기 교체 로드는 새 이미지를 clean 기준으로 삼고 dirty 상태로 남긴다", () => {
    // RM-045 paste 교체 경로는 dirty: true 로 image/loaded 를 dispatch 한다.
    // 새 이미지를 cleanImage 로 잡되, host 가 unsaved 표시를 유지할 수 있도록 dirty 도 true 다.
    const pastedImage = createImage({
      loadKey: "paste:2",
      src: "data:image/png;base64,pasted",
      width: 240,
      height: 180,
    });
    const next = editorReducer(createReadyState(), {
      type: "image/loaded",
      image: pastedImage,
      dirty: true,
    });

    expect(next.image).toBe(pastedImage);
    expect(next.cleanImage).toBe(pastedImage);
    expect(next.dirty).toBe(true);
    expect(next.editorMode).toBe("edit");
    expect(next.status).toBe("loading");
  });

  it("붙여넣기 교체 후 reset은 붙여넣은 이미지를 유지하고 dirty만 해소한다", () => {
    const pastedImage = createImage({
      loadKey: "paste:2",
      src: "data:image/png;base64,pasted",
      width: 240,
      height: 180,
    });
    const pasted = editorReducer(createReadyState(), {
      type: "image/loaded",
      image: pastedImage,
      dirty: true,
    });
    const prepared = editorReducer(pasted, {
      type: "image/prepared",
      loadKey: pastedImage.loadKey,
    });
    const next = editorReducer(prepared, { type: "image/reset" });

    expect(next.image).toBe(pastedImage);
    expect(next.cleanImage).toBe(pastedImage);
    expect(next.dirty).toBe(false);
    expect(next.status).toBe("ready");
  });

  it("dirty override가 없는 기존 이미지 로드는 clean 상태를 유지한다", () => {
    // 기존 host 호출자는 dirty 를 생략한다. 이 경로에서는 dirty 가 false 로 떨어져야 한다.
    const dirty = editorReducer(createReadyState(), { type: "edit/touched" });
    const fresh = createImage({
      src: "data:image/png;base64,fresh",
      width: 120,
      height: 90,
    });
    const next = editorReducer(dirty, {
      type: "image/loaded",
      image: fresh,
    });

    expect(next.image).toBe(fresh);
    expect(next.cleanImage).toBe(fresh);
    expect(next.dirty).toBe(false);
    expect(next.status).toBe("ready");
  });
});
