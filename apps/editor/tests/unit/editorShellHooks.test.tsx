/**
 * EditorShell에서 분리한 이미지 준비 hook과 UI export hook의 경계 동작을 검증한다.
 * React 컴포넌트 없이 hook만 렌더링해 stale guard, fallback 복구, protocol notify 계약을 확인한다.
 */

import { act, useRef } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useEditorImageDownload } from "../../src/editor/useEditorImageDownload";
import { useEditorImageExport } from "../../src/editor/useEditorImageExport";
import { createImageWorkCoordinator } from "../../src/editor/imageWorkCoordinator";
import { useEditorImagePreparation } from "../../src/editor/useEditorImagePreparation";
import { useEditorProtocolBridge } from "../../src/editor/useEditorProtocolBridge";
import { createExportGuard } from "../../src/editor/exportGuard";
import type {
  FabricEditorHandle,
  FabricImageResult,
} from "../../src/fabric/fabricTypes";
import {
  createImagePipelineError,
  prepareImageSource,
} from "../../src/image/imagePipeline";
import type {
  ImageEditorProtocolCommands,
  ImageEditorProtocolHandle,
} from "../../src/protocol/useImageEditorProtocol";
import type { EditorAction } from "../../src/state/editorReducer";
import {
  createEditorStateSnapshot,
  createInitialEditorState,
  type EditorState,
  type EditorStateSnapshot,
  type ImageRequest,
} from "../../src/state/editorState";

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("../../src/image/imagePipeline", async () => {
  // adapter의 error helper는 실제 구현을 그대로 노출하고 prepareImageSource만 mock으로 교체한다.
  // 호출자(hook)가 isImagePipelineError로 catch 분기를 정확히 타도록 brand 정보를 보존하기 위함이다.
  const actual = await vi.importActual<
    typeof import("../../src/image/imagePipeline")
  >("../../src/image/imagePipeline");
  return {
    ...actual,
    prepareImageSource: vi.fn(),
  };
});

const protocolBridgeMocks = vi.hoisted(() => ({
  latestCommands: null as ImageEditorProtocolCommands | null,
  protocolHandle: {
    dispose: vi.fn(),
    isActive: true,
    sendCancel: vi.fn(),
    sendError: vi.fn(),
    sendImageResult: vi.fn(),
    sendInitialStateThenReady: vi.fn(),
    sendStateChanged: vi.fn(),
    terminated: vi.fn(),
  } as ImageEditorProtocolHandle,
}));

vi.mock("../../src/protocol/useImageEditorProtocol", () => ({
  useImageEditorProtocol: vi.fn((commands: ImageEditorProtocolCommands) => {
    protocolBridgeMocks.latestCommands = commands;
    return protocolBridgeMocks.protocolHandle;
  }),
}));

type PreparationHookResult = ReturnType<typeof useEditorImagePreparation>;
type DownloadHookResult = ReturnType<typeof useEditorImageDownload>;
type ExportHookResult = ReturnType<typeof useEditorImageExport>;
type ProtocolBridgeHookResult = ReturnType<typeof useEditorProtocolBridge>;

/**
 * 테스트에서 관찰할 수 있는 protocol handle mock을 만든다.
 * hook은 에러와 결과 notify만 사용하지만 전체 타입을 만족하도록 나머지 메서드도 채운다.
 */
function createMockProtocolHandle(): ImageEditorProtocolHandle {
  return {
    isActive: true,
    sendCancel: vi.fn(),
    sendError: vi.fn(),
    sendImageResult: vi.fn(),
    sendInitialStateThenReady: vi.fn(),
    sendStateChanged: vi.fn(),
  };
}

/**
 * ready 상태의 이미지 fixture를 만든다.
 * fallback 복구 테스트는 같은 구조에서 src와 loadKey만 바꿔 이전 이미지를 표현한다.
 */
function createImage(overrides: Partial<ImageRequest> = {}): ImageRequest {
  return {
    format: "png",
    height: 80,
    loadKey: "image:1",
    src: "data:image/png;base64,abc",
    width: 100,
    ...overrides,
  };
}

/**
 * 기본 editor 상태를 ready image 상태로 확장한다.
 * export hook 테스트는 imageMaxLength 같은 관심 필드만 덮어써서 사용한다.
 */
function createReadyState(overrides: Partial<EditorState> = {}): EditorState {
  const image = createImage();
  return {
    ...createInitialEditorState({ routeMode: "edit" }),
    cleanImage: image,
    image,
    status: "ready",
    ...overrides,
  };
}

/**
 * protocol bridge hook을 실제 React lifecycle로 실행한다.
 * iframe bridge mock에 전달된 command callback과 iframecall command 묶음을 함께 검증한다.
 */
function renderProtocolBridgeHook(input: {
  state?: EditorState;
  snapshot?: EditorStateSnapshot;
  waitForImageReadyForExport?: (loadKey: string) => Promise<boolean>;
}) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  const state = input.state ?? createReadyState({ imageMaxLength: 960 });
  const snapshot = input.snapshot ?? createEditorStateSnapshot(state);
  const dispatchCalls: EditorAction[] = [];
  const dispatch = vi.fn((action: EditorAction) => {
    dispatchCalls.push(action);
  });
  const invalidateEditorWork = vi.fn();
  const waitForImageReadyForExport =
    input.waitForImageReadyForExport ?? vi.fn().mockResolvedValue(true);
  const exportGuardForTest = createExportGuard({ dispatch });
  const imageWorkForTest = createImageWorkCoordinator();
  const protocolHandleRefForTest: { current: ImageEditorProtocolHandle } = {
    current: protocolBridgeMocks.protocolHandle,
  };
  const stateRefForTest: { current: EditorState } = { current: state };
  const snapshotRefForTest: { current: EditorStateSnapshot } = {
    current: snapshot,
  };
  // bridge가 호출하는 단일 진입점은 preferred export이고, legacy export mock은
  // "직접 호출되지 않는다"는 음성 회귀로만 쓴다. 둘을 같은 함수로 묶지 않는다.
  const exportResultMock = vi.fn().mockResolvedValue({
    height: 80,
    mimeType: "image/png" as const,
    value: "data:image/png;base64,bridge-legacy",
    width: 100,
  });
  const exportPreferredResultMock = vi.fn().mockResolvedValue({
    height: 80,
    mimeType: "image/png" as const,
    value: "data:image/png;base64,bridge-result",
    width: 100,
  });
  const fabricHandle = {
    exportPreferredResult: exportPreferredResultMock,
    exportResult: exportResultMock,
    isImageReadyFor: vi.fn(() => true),
  } as unknown as FabricEditorHandle;
  const resultRef: { current: ProtocolBridgeHookResult | null } = {
    current: null,
  };

  function Harness(props: {
    currentSnapshot: EditorStateSnapshot;
    currentState: EditorState;
  }) {
    const fabricEditorRef = useRef<FabricEditorHandle | null>(fabricHandle);
    const protocolHandleRef = useRef(protocolHandleRefForTest.current);
    const stateRef = useRef(props.currentState);
    const snapshotRef = useRef(props.currentSnapshot);
    stateRef.current = stateRefForTest.current;
    snapshotRef.current = snapshotRefForTest.current;
    resultRef.current = useEditorProtocolBridge({
      dispatch,
      exportGuard: exportGuardForTest,
      fabricEditorRef,
      imageWork: imageWorkForTest,
      invalidateEditorWork,
      protocolHandleRef,
      snapshot: props.currentSnapshot,
      snapshotRef,
      state: props.currentState,
      stateRef,
      waitForImageReadyForExport,
    });
    protocolHandleRefForTest.current = protocolHandleRef.current;
    return null;
  }

  const rerender = (
    nextState = stateRefForTest.current,
    nextSnapshot = snapshotRefForTest.current,
  ) => {
    stateRefForTest.current = nextState;
    snapshotRefForTest.current = nextSnapshot;
    act(() => {
      root.render(
        <Harness currentSnapshot={nextSnapshot} currentState={nextState} />,
      );
    });
  };

  rerender(state, snapshot);

  return {
    container,
    dispatch,
    dispatchCalls,
    exportGuardForTest,
    exportPreferredResultMock,
    exportResultMock,
    fabricHandle,
    imageWorkForTest,
    invalidateEditorWork,
    protocolHandleRefForTest,
    rerender,
    resultRef,
    root,
    snapshotRefForTest,
    stateRefForTest,
    waitForImageReadyForExport,
  };
}

/**
 * hook을 실제 React lifecycle로 실행하고 현재 반환값과 mock dispatch를 노출한다.
 * stateRef는 테스트 중 직접 교체해 Fabric callback이 최신 상태를 읽는 상황을 재현한다.
 */
function renderPreparationHook(initialState: EditorState) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  const dispatchCalls: EditorAction[] = [];
  const dispatch = vi.fn((action: EditorAction) => {
    dispatchCalls.push(action);
  });
  const protocolHandle = createMockProtocolHandle();
  const fabricHandle = {
    isImageReadyFor: vi.fn(() => false),
  } as unknown as FabricEditorHandle;
  const resultRef: { current: PreparationHookResult | null } = {
    current: null,
  };
  const stateRefForTest: { current: EditorState } = { current: initialState };
  // invalidateEditorWork이 실제로 exportGuard.invalidate()를 호출하는지
  // 테스트에서 관찰할 수 있도록 Harness 밖에서 참조를 고정해 둔다.
  const exportGuardForTest = createExportGuard({ dispatch });

  const imageWorkForTest = createImageWorkCoordinator();

  function Harness() {
    const fabricEditorRef = useRef<FabricEditorHandle | null>(fabricHandle);
    const protocolHandleRef = useRef(protocolHandle);
    resultRef.current = useEditorImagePreparation({
      imageWork: imageWorkForTest,
      dispatch,
      exportGuard: exportGuardForTest,
      fabricEditorRef,
      protocolHandleRef,
      stateRef: stateRefForTest,
    });
    return null;
  }

  act(() => {
    root.render(<Harness />);
  });

  return {
    container,
    dispatch,
    dispatchCalls,
    exportGuardForTest,
    fabricHandle,
    imageWorkForTest,
    protocolHandle,
    resultRef,
    root,
    stateRefForTest,
  };
}

/**
 * export hook을 실제 React lifecycle로 실행하고 반환 callback을 노출한다.
 * Fabric handle과 protocol handle mock을 함께 주입해 결과 전송 계약을 확인한다.
 */
function renderExportHook(input: {
  canApply?: boolean;
  exportPreferredResult?: FabricEditorHandle["exportPreferredResult"];
  exportResult?: FabricEditorHandle["exportResult"];
  isExporting?: boolean;
  state?: EditorState;
}) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  const dispatchCalls: EditorAction[] = [];
  const dispatch = vi.fn((action: EditorAction) => {
    dispatchCalls.push(action);
  });
  const protocolHandle = createMockProtocolHandle();
  const exportResultMock =
    input.exportResult ??
    vi.fn().mockResolvedValue({
      height: 80,
      mimeType: "image/png" as const,
      value: "data:image/png;base64,result",
      width: 100,
    });
  const exportSvgResultMock = vi.fn().mockResolvedValue({
    height: 80,
    mimeType: "image/svg+xml" as const,
    value: "data:image/svg+xml;charset=utf-8,%3Csvg%2F%3E",
    width: 100,
  });
  // preferred export는 UI Done 경로의 단일 진입점이므로 legacy export와 별도 함수로 둔다.
  // 두 mock을 같은 함수로 묶으면 "Done이 legacy exportResult를 호출하지 않는다"는 회귀가 무력화된다.
  const exportPreferredResultMock =
    input.exportPreferredResult ??
    vi.fn().mockResolvedValue({
      height: 80,
      mimeType: "image/png" as const,
      value: "data:image/png;base64,result",
      width: 100,
    });
  const fabricHandle = {
    exportPreferredResult: exportPreferredResultMock,
    exportResult: exportResultMock,
    exportSvgResult: exportSvgResultMock,
    isImageReadyFor: vi.fn(() => true),
  } as unknown as FabricEditorHandle;
  const state = input.state ?? createReadyState({ imageMaxLength: 640 });
  const resultRef: { current: ExportHookResult | null } = { current: null };
  const exportGuardForTest = createExportGuard({ dispatch });
  // 테스트가 hook 내부의 stale guard를 직접 조작할 수 있도록 useRef 대신 일반 객체로 둔다.
  // RefObject<number>는 구조적으로 { current } 형태만 요구하므로 React ref가 아니어도 된다.
  const imageWorkForTest = createImageWorkCoordinator();

  function Harness() {
    const fabricEditorRef = useRef<FabricEditorHandle | null>(fabricHandle);
    const protocolHandleRef = useRef(protocolHandle);
    resultRef.current = useEditorImageExport({
      canApply: input.canApply ?? true,
      exportGuard: exportGuardForTest,
      fabricEditorRef,
      imageWork: imageWorkForTest,
      isExporting: input.isExporting ?? false,
      protocolHandleRef,
      state,
    });
    return null;
  }

  act(() => {
    root.render(<Harness />);
  });

  return {
    container,
    dispatchCalls,
    exportGuardForTest,
    exportPreferredResultMock,
    exportResultMock,
    fabricHandle,
    imageWorkForTest,
    protocolHandle,
    resultRef,
    root,
  };
}

/**
 * download hook을 실제 React lifecycle로 실행하고 브라우저 저장 adapter 호출을 관찰한다.
 * protocol notify 없이 로컬 다운로드만 수행해야 하므로 downloadImage mock을 별도로 주입한다.
 */
function renderDownloadHook(input: {
  canApply?: boolean;
  exportPreferredResult?: FabricEditorHandle["exportPreferredResult"];
  exportResult?: FabricEditorHandle["exportResult"];
  isExporting?: boolean;
  useDefaultDownload?: boolean;
  state?: EditorState;
}) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  const dispatchCalls: EditorAction[] = [];
  const dispatch = vi.fn((action: EditorAction) => {
    dispatchCalls.push(action);
  });
  const downloadImage = vi.fn();
  const exportResultMock =
    input.exportResult ??
    vi.fn().mockResolvedValue({
      height: 80,
      mimeType: "image/png" as const,
      value: "data:image/png;base64,result",
      width: 100,
    });
  const exportSvgResultMock = vi.fn().mockResolvedValue({
    height: 80,
    mimeType: "image/svg+xml" as const,
    value: "data:image/svg+xml;charset=utf-8,%3Csvg%2F%3E",
    width: 100,
  });
  const exportPreferredResultMock =
    input.exportPreferredResult ??
    vi.fn().mockResolvedValue({
      height: 80,
      mimeType: "image/png" as const,
      value: "data:image/png;base64,result",
      width: 100,
    });
  const fabricHandle = {
    exportPreferredResult: exportPreferredResultMock,
    exportResult: exportResultMock,
    exportSvgResult: exportSvgResultMock,
    isImageReadyFor: vi.fn(() => true),
  } as unknown as FabricEditorHandle;
  const state = input.state ?? createReadyState({ imageMaxLength: 640 });
  const resultRef: { current: DownloadHookResult | null } = { current: null };
  const exportGuardForTest = createExportGuard({ dispatch });
  // 테스트가 hook 내부의 stale guard를 직접 조작할 수 있도록 useRef 대신 일반 객체로 둔다.
  const imageWorkForTest = createImageWorkCoordinator();

  function Harness() {
    const fabricEditorRef = useRef<FabricEditorHandle | null>(fabricHandle);
    resultRef.current = useEditorImageDownload({
      canApply: input.canApply ?? true,
      downloadImage: input.useDefaultDownload ? undefined : downloadImage,
      exportGuard: exportGuardForTest,
      fabricEditorRef,
      imageWork: imageWorkForTest,
      isExporting: input.isExporting ?? false,
      state,
    });
    return null;
  }

  act(() => {
    root.render(<Harness />);
  });

  return {
    container,
    dispatchCalls,
    downloadImage,
    exportGuardForTest,
    exportPreferredResultMock,
    exportResultMock,
    exportSvgResultMock,
    fabricHandle,
    imageWorkForTest,
    resultRef,
    root,
  };
}

/**
 * React root와 DOM container를 함께 정리한다.
 * hook effect cleanup이 필요한 테스트에서 동일한 순서를 보장한다.
 */
function unmountHook(rendered: {
  container: HTMLDivElement;
  root: ReturnType<typeof createRoot>;
}) {
  act(() => {
    rendered.root.unmount();
  });
  rendered.container.remove();
}

describe("useEditorImagePreparation", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("Fabric 준비 실패 시 이전 이미지와 dirty 상태로 복구하고 protocol error를 전송한다", async () => {
    vi.mocked(prepareImageSource).mockResolvedValue({
      format: "png",
      height: 120,
      src: "data:image/png;base64,next",
      width: 160,
    });
    const previousImage = createImage({ loadKey: "previous" });
    const rendered = renderPreparationHook(
      createReadyState({
        cleanImage: previousImage,
        dirty: true,
        image: previousImage,
      }),
    );

    await act(async () => {
      await rendered.resultRef.current?.loadImage("data:image/png;base64,next");
    });

    const loadedAction = rendered.dispatchCalls.find(
      (action) => action.type === "image/loaded",
    );
    expect(loadedAction).toMatchObject({
      image: { loadKey: "ui:1", width: 160, height: 120 },
      type: "image/loaded",
    });

    rendered.stateRefForTest.current = {
      ...createReadyState(),
      image: createImage({
        height: 120,
        loadKey: "ui:1",
        src: "data:image/png;base64,next",
        width: 160,
      }),
      status: "loading",
    };
    act(() => {
      rendered.resultRef.current?.handleFabricImageLoadFailed("ui:1");
    });

    expect(rendered.dispatch).toHaveBeenCalledWith({
      code: "image_decode_failed",
      message: "The image could not be read.",
      previousCleanImage: previousImage,
      previousDirty: true,
      previousImage,
      type: "image/prepareFailed",
    });
    expect(rendered.protocolHandle.sendError).toHaveBeenCalledWith({
      code: "image_decode_failed",
      message: "The image could not be read.",
    });

    unmountHook(rendered);
  });

  it("loadImage(data URL)는 prepareImageSource를 dataUrl 입력으로 호출한다", async () => {
    vi.mocked(prepareImageSource).mockResolvedValue({
      format: "png",
      height: 64,
      src: "data:image/png;base64,xyz",
      width: 48,
    });
    const rendered = renderPreparationHook(createReadyState());

    await act(async () => {
      await rendered.resultRef.current?.loadImage("data:image/png;base64,xyz");
    });

    expect(prepareImageSource).toHaveBeenCalledWith({
      kind: "dataUrl",
      source: "ui",
      src: "data:image/png;base64,xyz",
    });
    const loadedAction = rendered.dispatchCalls.find(
      (action) => action.type === "image/loaded",
    );
    expect(loadedAction).toMatchObject({
      image: {
        format: "png",
        height: 64,
        loadKey: "ui:1",
        src: "data:image/png;base64,xyz",
        width: 48,
      },
      type: "image/loaded",
    });

    unmountHook(rendered);
  });

  it("loadFile(image File)은 prepareImageSource를 file 입력으로 호출한다", async () => {
    vi.mocked(prepareImageSource).mockResolvedValue({
      format: "jpeg",
      height: 200,
      src: "data:image/jpeg;base64,zzz",
      width: 300,
    });
    const rendered = renderPreparationHook(createReadyState());
    const file = new File([new Uint8Array([0])], "photo.jpg", {
      type: "image/jpeg",
    });

    await act(async () => {
      await rendered.resultRef.current?.loadFile(file);
    });

    expect(prepareImageSource).toHaveBeenCalledWith({
      file,
      kind: "file",
      source: "ui",
    });
    const loadedAction = rendered.dispatchCalls.find(
      (action) => action.type === "image/loaded",
    );
    expect(loadedAction).toMatchObject({
      image: {
        format: "jpeg",
        height: 200,
        loadKey: "ui:1",
        src: "data:image/jpeg;base64,zzz",
        width: 300,
      },
      type: "image/loaded",
    });

    unmountHook(rendered);
  });

  it("loadPastedFile은 prepareImageSource를 file 입력으로 호출하고 기존 이미지가 있으면 dirty image/loaded를 dispatch한다", async () => {
    // paste 교체는 기존 이미지를 새 이미지로 갈아끼우는 행위이므로
    // dispatch된 image/loaded action에는 dirty=true가 함께 실려야 한다.
    // 또한 loadKey prefix는 ui 입력과 구분되도록 paste:로 지정되어야 한다.
    vi.mocked(prepareImageSource).mockResolvedValue({
      format: "png",
      height: 200,
      src: "data:image/png;base64,pasted",
      width: 300,
    });
    const rendered = renderPreparationHook(createReadyState());
    const file = new File([new Uint8Array([0])], "pasted.png", {
      type: "image/png",
    });

    await act(async () => {
      await rendered.resultRef.current?.loadPastedFile(file);
    });

    expect(prepareImageSource).toHaveBeenCalledWith({
      file,
      kind: "file",
      source: "ui",
    });
    const loadedAction = rendered.dispatchCalls.find(
      (action) => action.type === "image/loaded",
    );
    expect(loadedAction).toMatchObject({
      dirty: true,
      image: { loadKey: "paste:1" },
      type: "image/loaded",
    });

    unmountHook(rendered);
  });

  it("이미지가 없는 상태의 loadPastedFile은 clean image/loaded를 dispatch한다", async () => {
    // image=null 상태에서 들어온 paste는 첫 입력에 해당하므로
    // dirty=true가 아닌 false로 image/loaded가 dispatch되어야 한다.
    vi.mocked(prepareImageSource).mockResolvedValue({
      format: "png",
      height: 64,
      src: "data:image/png;base64,first",
      width: 96,
    });
    const rendered = renderPreparationHook(
      createInitialEditorState({ routeMode: "edit" }),
    );
    const file = new File([new Uint8Array([0])], "first.png", {
      type: "image/png",
    });

    await act(async () => {
      await rendered.resultRef.current?.loadPastedFile(file);
    });

    const loadedAction = rendered.dispatchCalls.find(
      (action) => action.type === "image/loaded",
    );
    expect(loadedAction).toMatchObject({
      dirty: false,
      image: { loadKey: "paste:1" },
      type: "image/loaded",
    });

    unmountHook(rendered);
  });

  it("paste pipeline 실패는 기존 이미지와 dirty 보존을 위해 image/error와 protocol error만 남긴다", async () => {
    // pipeline adapter가 image_too_large를 던진 경우 hook은 image/error로 매핑해야 한다.
    // image/prepareFailed가 아니라 image/error 경로로 가야 reducer가 기존 image와 dirty를 그대로 유지한다.
    vi.mocked(prepareImageSource).mockRejectedValue(
      createImagePipelineError(
        "image_too_large",
        "Image is too large. Choose an image up to 24 megapixels.",
      ),
    );
    const rendered = renderPreparationHook(createReadyState());
    const file = new File([new Uint8Array([0])], "huge.png", {
      type: "image/png",
    });

    await act(async () => {
      await rendered.resultRef.current?.loadPastedFile(file);
    });

    expect(rendered.dispatch).toHaveBeenCalledWith({
      code: "image_too_large",
      message: "Image is too large. Choose an image up to 24 megapixels.",
      type: "image/error",
    });
    expect(rendered.protocolHandle.sendError).toHaveBeenCalledWith({
      code: "image_too_large",
      message: "Image is too large. Choose an image up to 24 megapixels.",
    });
    // image/prepareFailed 같은 fallback 복구 경로는 paste 실패에서 사용되지 않는다.
    const prepareFailedAction = rendered.dispatchCalls.find(
      (action) => action.type === "image/prepareFailed",
    );
    expect(prepareFailedAction).toBeUndefined();

    unmountHook(rendered);
  });

  it("pipeline invalid_image는 reducer image/error와 protocol sendError에 같은 invalid_image 코드와 메시지로 전달된다", async () => {
    // pipeline adapter가 던진 invalid_image error는 message 그대로 reducer/protocol에 전달되어야 한다.
    vi.mocked(prepareImageSource).mockRejectedValue(
      createImagePipelineError(
        "invalid_image",
        "Choose an image file to continue.",
      ),
    );
    const rendered = renderPreparationHook(createReadyState());

    await act(async () => {
      await rendered.resultRef.current?.loadImage("data:image/png;base64,bad");
    });

    expect(rendered.dispatch).toHaveBeenCalledWith({
      code: "invalid_image",
      message: "Choose an image file to continue.",
      type: "image/error",
    });
    expect(rendered.protocolHandle.sendError).toHaveBeenCalledWith({
      code: "invalid_image",
      message: "Choose an image file to continue.",
    });

    unmountHook(rendered);
  });

  it("pipeline image_too_large는 reducer image/error와 protocol sendError에 같은 image_too_large 코드와 메시지로 전달된다", async () => {
    // imageSizePolicy 상한을 초과한 입력은 adapter가 image_too_large 메시지를 그대로 던진다.
    // 이 경로에서 UI는 host와 동일한 메시지를 사용해야 24MP 안내가 한 출처로 유지된다.
    vi.mocked(prepareImageSource).mockRejectedValue(
      createImagePipelineError(
        "image_too_large",
        "Image is too large. Choose an image up to 24 megapixels.",
      ),
    );
    const rendered = renderPreparationHook(createReadyState());

    await act(async () => {
      await rendered.resultRef.current?.loadImage("data:image/png;base64,big");
    });

    expect(rendered.dispatch).toHaveBeenCalledWith({
      code: "image_too_large",
      message: "Image is too large. Choose an image up to 24 megapixels.",
      type: "image/error",
    });
    expect(rendered.protocolHandle.sendError).toHaveBeenCalledWith({
      code: "image_too_large",
      message: "Image is too large. Choose an image up to 24 megapixels.",
    });

    unmountHook(rendered);
  });

  it("pipeline image_decode_failed는 reducer image/error와 protocol sendError에 같은 image_decode_failed 코드와 메시지로 전달된다", async () => {
    // loadImage 경로는 image_decode_failed에 대해 사용자 메시지 "Choose a valid image file and try again." 을 유지한다.
    vi.mocked(prepareImageSource).mockRejectedValue(
      createImagePipelineError(
        "image_decode_failed",
        "Image could not be decoded.",
      ),
    );
    const rendered = renderPreparationHook(createReadyState());

    await act(async () => {
      await rendered.resultRef.current?.loadImage("data:image/png;base64,bad");
    });

    expect(rendered.dispatch).toHaveBeenCalledWith({
      code: "image_decode_failed",
      message: "Choose a valid image file and try again.",
      type: "image/error",
    });
    expect(rendered.protocolHandle.sendError).toHaveBeenCalledWith({
      code: "image_decode_failed",
      message: "Choose a valid image file and try again.",
    });

    unmountHook(rendered);
  });

  it("stale된 첫 요청의 pipeline 실패는 lifecycle error notify를 보내지 않는다", async () => {
    // 첫 호출이 await 중일 때 두 번째 호출이 작업 세대를 올리면
    // 첫 호출의 catch는 stale로 판정되어 reducer/protocol error를 보내선 안 된다.
    let resolveSecond: (() => void) | null = null;
    vi.mocked(prepareImageSource)
      .mockImplementationOnce(() =>
        Promise.reject(
          createImagePipelineError(
            "image_decode_failed",
            "Image could not be decoded.",
          ),
        ),
      )
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            // 두 번째 요청이 stale guard를 만들 수 있도록 첫 요청의 catch가 실행될 때까지 보류한다.
            resolveSecond = () =>
              resolve({
                format: "png",
                height: 1,
                src: "data:image/png;base64,second",
                width: 1,
              });
          }),
      );
    const rendered = renderPreparationHook(createReadyState());

    await act(async () => {
      const firstCall = rendered.resultRef.current?.loadImage(
        "data:image/png;base64,first",
      );
      // 두 번째 호출로 작업 세대를 올린 뒤 첫 호출의 catch가 stale guard를 타도록 한다.
      const secondCall = rendered.resultRef.current?.loadImage(
        "data:image/png;base64,second",
      );
      await firstCall;
      resolveSecond?.();
      await secondCall;
    });

    // stale로 판정된 첫 호출의 image_decode_failed catch는 reducer error도 protocol error도 만들면 안 된다.
    const errorAction = rendered.dispatchCalls.find(
      (action) => action.type === "image/error",
    );
    expect(errorAction).toBeUndefined();
    expect(rendered.protocolHandle.sendError).not.toHaveBeenCalled();

    unmountHook(rendered);
  });

  it("invalidateEditorWork을 호출하면 exportGuard도 invalidate되어 in-flight 상태가 해제된다", () => {
    // stale export가 나중에 끝나며 새 export의 in-flight 상태를 지우는 race를 막는 것이
    // ExportGuard 통합의 핵심 목적이다. invalidateEditorWork은 그 유일한 프로덕션 진입점이므로
    // exportGuard.invalidate() 호출이 실제로 연결되어 있는지 여기서 직접 확인해야 한다.
    const rendered = renderPreparationHook(createReadyState());
    rendered.exportGuardForTest.tryBeginExport();
    expect(rendered.exportGuardForTest.isInFlight()).toBe(true);

    act(() => {
      rendered.resultRef.current?.invalidateEditorWork();
    });

    expect(rendered.exportGuardForTest.isInFlight()).toBe(false);

    unmountHook(rendered);
  });
});

describe("useEditorImageExport", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("UI export 성공 시 reducer 상태를 갱신하고 protocol notify를 보낸다", async () => {
    const rendered = renderExportHook({});

    await act(async () => {
      await rendered.resultRef.current?.requestResultFromUi();
    });

    expect(rendered.exportPreferredResultMock).toHaveBeenCalledWith({
      maxLength: 640,
      mimeType: "image/png",
    });
    // legacy exportResult는 preferred 분기 안쪽에서만 호출되므로 mock 단위에서는 호출되지 않는다.
    expect(rendered.exportResultMock).not.toHaveBeenCalled();
    expect(rendered.dispatchCalls).toEqual([
      { type: "export/requested" },
      { type: "export/succeeded" },
    ]);
    expect(rendered.protocolHandle.sendImageResult).toHaveBeenCalledWith({
      height: 80,
      mimeType: "image/png",
      value: "data:image/png;base64,result",
      width: 100,
    });

    unmountHook(rendered);
  });

  it("UI export 실패 시 reducer error와 protocol error를 남기고 in-flight를 해제한다", async () => {
    const rendered = renderExportHook({
      exportPreferredResult: vi.fn().mockRejectedValue(new Error("boom")),
    });

    await act(async () => {
      await rendered.resultRef.current?.requestResultFromUi();
    });

    expect(rendered.dispatchCalls).toEqual([
      { type: "export/requested" },
      {
        message: "The edited image could not be generated.",
        type: "export/failed",
      },
    ]);
    expect(rendered.protocolHandle.sendError).toHaveBeenCalledWith({
      code: "export_failed",
      message: "The edited image could not be generated.",
    });
    expect(rendered.protocolHandle.sendImageResult).not.toHaveBeenCalled();
    expect(rendered.exportGuardForTest.isInFlight()).toBe(false);

    unmountHook(rendered);
  });

  it("UI export가 불가능한 상태에서는 Fabric export를 시작하지 않는다", async () => {
    const rendered = renderExportHook({ canApply: false });

    await act(async () => {
      await rendered.resultRef.current?.requestResultFromUi();
    });

    expect(rendered.exportPreferredResultMock).not.toHaveBeenCalled();
    expect(rendered.exportResultMock).not.toHaveBeenCalled();
    expect(rendered.dispatchCalls).toEqual([]);
    expect(rendered.protocolHandle.sendImageResult).not.toHaveBeenCalled();

    unmountHook(rendered);
  });

  it("SVG 결과를 받은 UI Done export는 imageResult notification도 SVG로 보낸다", async () => {
    // preferred export 정책이 UI Done 경로까지 그대로 흐르는지 확인한다.
    // sendImageResult가 mimeType을 PNG로 덮어쓰면 이 단언이 깨진다.
    const svgResult = {
      value: "data:image/svg+xml;charset=utf-8,%3Csvg/%3E",
      width: 120,
      height: 80,
      mimeType: "image/svg+xml" as const,
    };
    const rendered = renderExportHook({
      exportPreferredResult: vi.fn().mockResolvedValue(svgResult),
    });

    await act(async () => {
      await rendered.resultRef.current?.requestResultFromUi();
    });

    expect(rendered.protocolHandle.sendImageResult).toHaveBeenCalledWith(
      svgResult,
    );
    expect(rendered.exportPreferredResultMock).toHaveBeenCalledWith({
      maxLength: 640,
      mimeType: "image/png",
    });
    expect(rendered.exportResultMock).not.toHaveBeenCalled();

    unmountHook(rendered);
  });

  it("stale된 export의 실패는 reducer error도 protocol error도 만들지 않는다", async () => {
    // exportPreferredResult가 pending인 동안 작업 세대가 바뀐 뒤(예: 새 이미지 교체)
    // 뒤늦게 실패하면, 이 실패는 이미 지나간 요청의 것이므로 최신 상태를 건드리면 안 된다.
    let rejectExport: ((error: unknown) => void) | null = null;
    const pendingExport = new Promise<never>((_, reject) => {
      rejectExport = reject;
    });
    const rendered = renderExportHook({
      exportPreferredResult: vi.fn().mockReturnValueOnce(pendingExport),
    });

    await act(async () => {
      const requestPromise = rendered.resultRef.current?.requestResultFromUi();
      rendered.imageWorkForTest.invalidate();
      rejectExport?.(new Error("stale failure"));
      await requestPromise;
    });

    expect(rendered.dispatchCalls).toEqual([{ type: "export/requested" }]);
    expect(rendered.protocolHandle.sendError).not.toHaveBeenCalled();
    expect(rendered.exportGuardForTest.isInFlight()).toBe(false);

    unmountHook(rendered);
  });
});

describe("useEditorImageDownload", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("PNG 상태 다운로드는 Fabric export 결과를 png 파일로 저장한다", async () => {
    const rendered = renderDownloadHook({});

    await act(async () => {
      await rendered.resultRef.current?.requestDownloadFromUi();
    });

    expect(rendered.exportPreferredResultMock).toHaveBeenCalledWith({
      maxLength: 640,
      mimeType: "image/png",
    });
    expect(rendered.exportResultMock).not.toHaveBeenCalled();
    expect(rendered.exportSvgResultMock).not.toHaveBeenCalled();
    expect(rendered.downloadImage).toHaveBeenCalledWith({
      filename: "iframe-image-editor-image.png",
      mimeType: "image/png",
      value: "data:image/png;base64,result",
    });
    expect(rendered.dispatchCalls).toEqual([
      { type: "export/requested" },
      { type: "export/succeeded" },
    ]);

    unmountHook(rendered);
  });

  it("기본 다운로드 adapter는 data URL을 Blob URL로 바꿔 브라우저 다운로드를 시작한다", async () => {
    vi.useFakeTimers();
    const createObjectURL = vi
      .spyOn(URL, "createObjectURL")
      .mockReturnValue("blob:https://editor.example/download");
    const revokeObjectURL = vi.spyOn(URL, "revokeObjectURL").mockReturnValue();
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => undefined);
    const rendered = renderDownloadHook({ useDefaultDownload: true });

    await act(async () => {
      await rendered.resultRef.current?.requestDownloadFromUi();
    });

    expect(createObjectURL).toHaveBeenCalledWith(expect.any(Blob));
    const anchor = rendered.container.ownerDocument.body.querySelector(
      'a[download="iframe-image-editor-image.png"]',
    );
    expect(anchor).toBeNull();
    expect(click).toHaveBeenCalledTimes(1);
    expect(revokeObjectURL).not.toHaveBeenCalled();

    vi.runOnlyPendingTimers();
    expect(revokeObjectURL).toHaveBeenCalledWith(
      "blob:https://editor.example/download",
    );
    vi.useRealTimers();

    unmountHook(rendered);
  });

  it("SVG 상태 다운로드는 현재 Fabric SVG 상태를 svg 파일로 저장한다", async () => {
    const svgSrc = "data:image/svg+xml;charset=utf-8,%3Csvg/%3E";
    const svgImage = createImage({
      format: "svg",
      src: svgSrc,
      vectorSource: { kind: "svg", src: svgSrc },
    });
    const rendered = renderDownloadHook({
      exportPreferredResult: vi.fn().mockResolvedValue({
        height: 80,
        mimeType: "image/svg+xml" as const,
        value: "data:image/svg+xml;charset=utf-8,%3Csvg%2F%3E",
        width: 100,
      }),
      state: createReadyState({
        cleanImage: svgImage,
        image: svgImage,
        imageMaxLength: 640,
      }),
    });

    await act(async () => {
      await rendered.resultRef.current?.requestDownloadFromUi();
    });

    expect(rendered.exportPreferredResultMock).toHaveBeenCalledWith({
      maxLength: 640,
      mimeType: "image/png",
    });
    expect(rendered.exportResultMock).not.toHaveBeenCalled();
    expect(rendered.exportSvgResultMock).not.toHaveBeenCalled();
    expect(rendered.downloadImage).toHaveBeenCalledWith({
      filename: "iframe-image-editor-image.svg",
      mimeType: "image/svg+xml",
      value: "data:image/svg+xml;charset=utf-8,%3Csvg%2F%3E",
    });
    expect(rendered.dispatchCalls).toEqual([
      { type: "export/requested" },
      { type: "export/succeeded" },
    ]);

    unmountHook(rendered);
  });

  it("회전된 SVG의 preferred PNG 결과는 png 파일로 저장한다", async () => {
    const svgSrc = "data:image/svg+xml;charset=utf-8,%3Csvg/%3E";
    const svgImage = createImage({
      format: "svg",
      src: svgSrc,
      vectorSource: { kind: "svg", src: svgSrc },
    });
    const rendered = renderDownloadHook({
      exportPreferredResult: vi.fn().mockResolvedValue({
        height: 100,
        mimeType: "image/png" as const,
        value: "data:image/png;base64,rotated",
        width: 80,
      }),
      state: createReadyState({ cleanImage: svgImage, image: svgImage }),
    });

    await act(async () => {
      await rendered.resultRef.current?.requestDownloadFromUi();
    });

    expect(rendered.exportPreferredResultMock).toHaveBeenCalledWith({
      maxLength: 0,
      mimeType: "image/png",
    });
    expect(rendered.exportSvgResultMock).not.toHaveBeenCalled();
    expect(rendered.downloadImage).toHaveBeenCalledWith({
      filename: "iframe-image-editor-image.png",
      mimeType: "image/png",
      value: "data:image/png;base64,rotated",
    });

    unmountHook(rendered);
  });

  it("Download export 실패는 실패 상태를 남기고 원본 오류를 다시 던진다", async () => {
    const originalError = new Error("download failed");
    const rendered = renderDownloadHook({
      exportPreferredResult: vi.fn().mockRejectedValue(originalError),
    });

    await expect(
      rendered.resultRef.current?.requestDownloadFromUi(),
    ).rejects.toBe(originalError);
    expect(rendered.dispatchCalls).toEqual([
      { type: "export/requested" },
      {
        message: "The edited image could not be downloaded.",
        type: "export/failed",
      },
    ]);
    expect(rendered.exportGuardForTest.isInFlight()).toBe(false);

    unmountHook(rendered);
  });

  it("다운로드 도중 새 이미지가 로드돼 stale해진 성공 결과는 파일을 저장하지 않는다", async () => {
    // exportPreferredResult가 pending인 동안 사용자가 새 이미지를 붙여넣으면(imageRequestSeq 증가)
    // 뒤늦게 성공해도 이미 지나간 요청의 결과이므로 다운로드를 트리거하면 안 된다.
    let resolveExport: ((value: FabricImageResult) => void) | null = null;
    const pendingExport = new Promise<FabricImageResult>((resolve) => {
      resolveExport = resolve;
    });
    const rendered = renderDownloadHook({
      exportPreferredResult: vi.fn().mockReturnValueOnce(pendingExport),
    });

    await act(async () => {
      const requestPromise =
        rendered.resultRef.current?.requestDownloadFromUi();
      rendered.imageWorkForTest.invalidate();
      resolveExport?.({
        height: 80,
        mimeType: "image/png",
        value: "data:image/png;base64,result",
        width: 100,
      });
      await requestPromise;
    });

    expect(rendered.downloadImage).not.toHaveBeenCalled();
    expect(rendered.dispatchCalls).toEqual([{ type: "export/requested" }]);
    expect(rendered.exportGuardForTest.isInFlight()).toBe(false);

    unmountHook(rendered);
  });

  it("stale된 다운로드의 실패는 실패 상태를 남기지 않고 조용히 끝난다", async () => {
    // Export의 stale-실패 처리와 동일한 규칙 — 이미 지나간 요청의 실패는
    // 최신 상태를 덮어쓰면 안 되므로 실패 상태도, 재던지기도 하지 않는다.
    let rejectExport: ((error: unknown) => void) | null = null;
    const pendingExport = new Promise<never>((_, reject) => {
      rejectExport = reject;
    });
    const rendered = renderDownloadHook({
      exportPreferredResult: vi.fn().mockReturnValueOnce(pendingExport),
    });

    await act(async () => {
      const requestPromise =
        rendered.resultRef.current?.requestDownloadFromUi();
      rendered.imageWorkForTest.invalidate();
      rejectExport?.(new Error("stale failure"));
      await requestPromise;
    });

    expect(rendered.downloadImage).not.toHaveBeenCalled();
    expect(rendered.dispatchCalls).toEqual([{ type: "export/requested" }]);
    expect(rendered.exportGuardForTest.isInFlight()).toBe(false);

    unmountHook(rendered);
  });
});

describe("useEditorProtocolBridge", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    protocolBridgeMocks.latestCommands = null;
    protocolBridgeMocks.protocolHandle = createMockProtocolHandle();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    protocolBridgeMocks.latestCommands = null;
  });

  it("stateChanged notify는 snapshot 내용이 바뀔 때만 전송한다", () => {
    const rendered = renderProtocolBridgeHook({});
    expect(
      protocolBridgeMocks.protocolHandle.sendInitialStateThenReady,
    ).toHaveBeenCalledTimes(1);

    rendered.rerender(
      rendered.stateRefForTest.current,
      rendered.snapshotRefForTest.current,
    );
    expect(
      protocolBridgeMocks.protocolHandle.sendStateChanged,
    ).toHaveBeenCalledTimes(0);

    const nextState = {
      ...rendered.stateRefForTest.current,
      dirty: true,
    };
    const nextSnapshot = createEditorStateSnapshot(nextState);
    rendered.rerender(nextState, nextSnapshot);

    expect(
      protocolBridgeMocks.protocolHandle.sendStateChanged,
    ).toHaveBeenCalledTimes(1);
    expect(
      protocolBridgeMocks.protocolHandle.sendStateChanged,
    ).toHaveBeenCalledWith(expect.objectContaining({ isDirty: true }));

    unmountHook(rendered);
  });

  it("command가 이미 보낸 stateChanged는 state가 반영돼도 다시 보내지 않는다", async () => {
    const rendered = renderProtocolBridgeHook({});
    let resolveExport: (value: unknown) => void = () => {};
    rendered.exportPreferredResultMock.mockReturnValue(
      new Promise((resolve) => {
        resolveExport = resolve;
      }),
    );

    const pending = protocolBridgeMocks.latestCommands?.requestImageResult();
    const exportingState: EditorState = {
      ...rendered.stateRefForTest.current,
      operation: "exporting",
    };
    rendered.rerender(
      exportingState,
      createEditorStateSnapshot(exportingState),
    );

    expect(
      protocolBridgeMocks.protocolHandle.sendStateChanged,
    ).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolveExport({
        height: 80,
        mimeType: "image/png",
        value: "data:image/png;base64,bridge-result",
        width: 100,
      });
      await pending;
    });
    unmountHook(rendered);
  });

  it("protocol handle이 교체되면 orchestration command가 최신 handle로 notify를 보낸다", async () => {
    const firstHandle = protocolBridgeMocks.protocolHandle;
    const rendered = renderProtocolBridgeHook({});
    const nextHandle = createMockProtocolHandle();
    protocolBridgeMocks.protocolHandle = nextHandle;

    rendered.rerender(
      rendered.stateRefForTest.current,
      rendered.snapshotRefForTest.current,
    );

    await act(async () => {
      await protocolBridgeMocks.latestCommands?.requestImageResult();
    });

    expect(firstHandle.sendStateChanged).not.toHaveBeenCalled();
    expect(nextHandle.sendStateChanged).toHaveBeenCalledWith(
      expect.objectContaining({ isLoading: false }),
    );
    // bridge가 더 이상 legacy exportResult를 직접 호출하지 않고 preferred export로만 위임한다.
    expect(rendered.exportPreferredResultMock).toHaveBeenCalledWith({
      maxLength: 960,
      mimeType: "image/png",
    });
    expect(rendered.exportResultMock).not.toHaveBeenCalled();

    protocolBridgeMocks.protocolHandle = firstHandle;
    unmountHook(rendered);
  });
});
