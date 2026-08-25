/**
 * host-test shell hook의 입력/command orchestration 회귀를 검증한다.
 * stale Apply 방지, 다중 파일 drop 안내, 새 updateImage 시작 시 이전 표시 상태 정리를 다룬다.
 */

import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LocalImageSummary } from "../../src/localImages/types";
import type {
  EditorImageResult,
  EditorStateChangedPayload,
  ImageEditorNotifications,
} from "../../src/imageEditorProtocol";
import {
  type UseHostTestShellOptions,
  type UseHostTestShellResult,
  useHostTestShell,
} from "../../src/useHostTestShell";
import type { ImageEditorControllerHandle } from "../../src/useImageEditorController";

const mocks = vi.hoisted(() => ({
  readLocalImageFile: vi.fn(),
}));

vi.mock("../../src/localImages/readLocalImageFile", () => ({
  readLocalImageFile: mocks.readLocalImageFile,
}));

type FakeController = NonNullable<ImageEditorControllerHandle["controller"]>;
type NotificationName = keyof ImageEditorNotifications;
type NotificationHandlers = Partial<
  Record<NotificationName, (payload: unknown) => void>
>;

/**
 * promise를 원하는 시점에 완료해 in-flight 중간 상태를 검증한다.
 * updateImage 호출이 끝나기 전 hook state를 확인해야 하는 테스트에서 사용한다.
 */
function createDeferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((nextResolve, nextReject) => {
    resolve = nextResolve;
    reject = nextReject;
  });
  return { promise, resolve, reject };
}

/**
 * hook이 controller notification을 구독하고 command를 호출하는 흐름을 흉내 낸다.
 * 테스트는 저장된 notification handler를 직접 호출해 iframe notify 도착을 재현한다.
 */
function createFakeController(options: { eventLog?: string[] } = {}) {
  const handlers: NotificationHandlers = {};
  let updateImageImplementation = async () => {};

  const invoke = vi.fn(
    async (name: string, args: readonly unknown[]): Promise<unknown> => {
      if (name === "updateImage") {
        await updateImageImplementation();
        return undefined;
      }
      if (name === "requestImageResult") {
        return {
          value: "data:image/png;base64,result",
          width: 10,
          height: 10,
          mimeType: "image/png",
        } satisfies EditorImageResult;
      }
      if (name === "cancel") return undefined;
      throw new Error(`unexpected command: ${name}(${args.length})`);
    },
  );

  const controller = {
    invoke,
    onNotificationFromIframe: (
      name: NotificationName,
      handler: (payload: never) => void,
    ) => {
      options.eventLog?.push(`subscribe:${name}`);
      handlers[name] = handler as (payload: unknown) => void;
      return () => {
        delete handlers[name];
      };
    },
  } as unknown as FakeController;

  return {
    controller,
    invoke,
    handlers,
    setUpdateImageImplementation(next: () => Promise<void>) {
      updateImageImplementation = next;
    },
  };
}

/**
 * 테스트 컴포넌트가 hook 반환값을 외부로 노출하기 위한 저장소다.
 * React render와 state update가 끝난 뒤 최신 shell state를 읽는다.
 */
function createResultStore() {
  let latest: UseHostTestShellResult | null = null;
  return {
    capture(result: UseHostTestShellResult) {
      latest = result;
    },
    get current() {
      if (latest === null) throw new Error("hook result not captured yet");
      return latest;
    },
  };
}

/**
 * useHostTestShell을 렌더링하는 최소 컴포넌트를 만든다.
 * controller는 기본 ready 상태로 두되, lifecycle 표시 테스트는 status/error를 오버라이드한다.
 * 대부분의 테스트는 command 활성화 조건을 테스트별 입력 상태에 집중시킨다.
 */
function buildTestComponent(params: {
  controller: FakeController;
  loadEditorIframe: () => void;
  store: ReturnType<typeof createResultStore>;
  status?: UseHostTestShellOptions["status"];
  readyError?: unknown;
  terminationError?: UseHostTestShellOptions["terminationError"];
}) {
  function TestComponent() {
    const result = useHostTestShell({
      controller: params.controller,
      status: params.status ?? "ready",
      readyError: params.readyError ?? null,
      terminationError: params.terminationError ?? null,
      loadEditorIframe: params.loadEditorIframe,
    });
    params.store.capture(result);
    return null;
  }

  return TestComponent;
}

/**
 * hook을 React root에 mount하고 최신 반환값을 읽을 수 있는 store를 돌려준다.
 * effect가 notification 구독과 iframe load 호출까지 마치도록 act로 감싼다.
 */
function renderShell(params: {
  controller: FakeController;
  loadEditorIframe: () => void;
  root: ReturnType<typeof createRoot>;
  status?: UseHostTestShellOptions["status"];
  readyError?: unknown;
  terminationError?: UseHostTestShellOptions["terminationError"];
}) {
  const store = createResultStore();
  const TestComponent = buildTestComponent({
    controller: params.controller,
    loadEditorIframe: params.loadEditorIframe,
    store,
    status: params.status,
    readyError: params.readyError,
    terminationError: params.terminationError,
  });

  act(() => {
    params.root.render(<TestComponent />);
  });

  return store;
}

/**
 * editor가 Apply 가능한 정상 이미지 상태를 보냈다는 notify를 발생시킨다.
 * 테스트마다 동일한 editorState 조건에서 host-side 입력 snapshot만 바꿔 검증한다.
 */
function emitApplyReadyState(handlers: NotificationHandlers) {
  const payload: EditorStateChangedPayload = {
    mode: "edit",
    hasImage: true,
    isDirty: true,
    isLoading: false,
    canApply: true,
    canCancelCrop: false,
    errorCode: null,
  };

  act(() => {
    handlers.stateChanged?.(payload);
  });
}

/**
 * hook drop handler가 사용하는 DragEvent 표면만 갖춘 테스트용 event를 만든다.
 * files가 비어 있고 includeStringItem이 true이면 non-file drop을 재현한다.
 */
function createDropEvent(
  files: readonly File[],
  options: { includeStringItem?: boolean } = {},
) {
  const items: Array<{ kind: string; getAsFile: () => File | null }> =
    files.map((file) => ({
      kind: "file",
      getAsFile: () => file,
    }));
  if (options.includeStringItem === true) {
    items.push({
      kind: "string",
      getAsFile: () => null,
    });
  }

  return {
    preventDefault: vi.fn(),
    stopPropagation: vi.fn(),
    dataTransfer: {
      items,
      files,
    },
  };
}

/**
 * local image helper가 성공했을 때 hook state에 남길 안전한 summary를 만든다.
 * data URL 본문은 별도 mock 반환값에만 두고 summary에는 표시용 메타만 담는다.
 */
function createLocalImageSummary(file: File): LocalImageSummary {
  return {
    id: `local-${file.name}`,
    source: "drag-drop",
    fileName: file.name,
    mimeType: file.type,
    byteSize: file.size,
    loadedAt: Date.now(),
    status: "ok",
  };
}

describe("useHostTestShell 입력 orchestration", () => {
  let container: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    mocks.readLocalImageFile.mockImplementation(async (file: File) => ({
      kind: "ok",
      summary: createLocalImageSummary(file),
      dataUrl: `data:${file.type};base64,${file.name}`,
    }));
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    vi.clearAllMocks();
  });

  it("notification 구독을 모두 붙인 뒤 iframe load를 시작한다", () => {
    const eventLog: string[] = [];
    const fake = createFakeController({ eventLog });
    const loadEditorIframe = vi.fn(() => {
      eventLog.push("loadEditorIframe");
    });

    renderShell({
      controller: fake.controller,
      loadEditorIframe,
      root,
    });

    expect(loadEditorIframe).toHaveBeenCalledTimes(1);
    expect(eventLog).toEqual([
      "subscribe:stateChanged",
      "subscribe:error",
      "subscribe:cancel",
      "subscribe:imageResult",
      "loadEditorIframe",
    ]);
  });

  it("host에서 거절한 drop 뒤에는 이전 성공 입력이 있어도 Apply를 비활성화한다", async () => {
    const fake = createFakeController();
    const store = renderShell({
      controller: fake.controller,
      loadEditorIframe: vi.fn(),
      root,
    });
    const firstFile = new File(["first"], "first.png", { type: "image/png" });
    await act(async () => {
      await store.current.handleDrop(createDropEvent([firstFile]) as never);
    });
    emitApplyReadyState(fake.handlers);
    expect(store.current.canApply).toBe(true);

    await act(async () => {
      await store.current.handleDrop(
        createDropEvent([], { includeStringItem: true }) as never,
      );
    });

    expect(store.current.canApply).toBe(false);
    expect(store.current.lastLocalImage).toBeNull();
    expect(store.current.lastFixture).toBeNull();
    expect(store.current.lastCommand).toBeNull();
    expect(store.current.lastDropNote).toContain("파일을 찾지 못해");
  });

  it("여러 파일을 drop하면 첫 번째 파일만 load하고 완료 뒤 안내를 남긴다", async () => {
    const fake = createFakeController();
    const store = renderShell({
      controller: fake.controller,
      loadEditorIframe: vi.fn(),
      root,
    });
    const firstFile = new File(["first"], "first.png", { type: "image/png" });
    const secondFile = new File(["second"], "second.png", {
      type: "image/png",
    });

    await act(async () => {
      await store.current.handleDrop(
        createDropEvent([firstFile, secondFile]) as never,
      );
    });

    expect(mocks.readLocalImageFile).toHaveBeenCalledTimes(1);
    expect(mocks.readLocalImageFile).toHaveBeenCalledWith(
      firstFile,
      "drag-drop",
    );
    expect(fake.invoke).toHaveBeenCalledWith("updateImage", [
      "data:image/png;base64,first.png",
    ]);
    expect(store.current.lastLocalImage?.fileName).toBe("first.png");
    expect(store.current.lastDropNote).toContain("총 2개");
  });

  it("stateChanged가 아직 없으면 성공 입력이 있어도 외부 Apply를 비활성화한다", async () => {
    const fake = createFakeController();
    const store = renderShell({
      controller: fake.controller,
      loadEditorIframe: vi.fn(),
      root,
    });

    // 성공 입력 컨텍스트는 drop 경로로 만든다. emitApplyReadyState는 의도적으로 호출하지 않아
    // editor 쪽에서 stateChanged notify가 한 번도 도달하지 않은 진입 직후 상태를 재현한다.
    const file = new File(["only"], "only.png", { type: "image/png" });
    await act(async () => {
      await store.current.handleDrop(createDropEvent([file]) as never);
    });

    expect(store.current.editorState).toBeNull();
    expect(store.current.lastLocalImage?.status).toBe("ok");
    expect(store.current.canApply).toBe(false);
  });

  it("stateChanged.canApply=false이면 성공 입력이 있어도 외부 Apply를 비활성화한다", async () => {
    const fake = createFakeController();
    const store = renderShell({
      controller: fake.controller,
      loadEditorIframe: vi.fn(),
      root,
    });

    const file = new File(["only"], "only.png", { type: "image/png" });
    await act(async () => {
      await store.current.handleDrop(createDropEvent([file]) as never);
    });

    // editor가 hasImage=true는 알리지만 canApply=false를 강조한 상태를 재현한다.
    // host의 입력 snapshot은 ok지만 editor 쪽이 아직 결과를 줄 준비가 아니라는 신호이므로
    // 외부 Apply는 비활성화 상태를 유지해야 한다.
    act(() => {
      fake.handlers.stateChanged?.({
        mode: "edit",
        hasImage: true,
        isDirty: false,
        isLoading: false,
        canApply: false,
        canCancelCrop: false,
        errorCode: null,
      });
    });

    expect(store.current.editorState?.canApply).toBe(false);
    expect(store.current.lastLocalImage?.status).toBe("ok");
    expect(store.current.canApply).toBe(false);
  });

  it("stateChanged.isLoading=true이면 canApply=true여도 외부 Apply를 비활성화한다", async () => {
    const fake = createFakeController();
    const store = renderShell({
      controller: fake.controller,
      loadEditorIframe: vi.fn(),
      root,
    });

    const file = new File(["only"], "only.png", { type: "image/png" });
    await act(async () => {
      await store.current.handleDrop(createDropEvent([file]) as never);
    });

    // export 중인 editor가 canApply=true를 유지한 채 isLoading=true로 전환한 상황을 재현한다.
    // 두 신호가 충돌할 때 host는 isLoading을 우선해 외부 Apply를 잠가야 한다.
    act(() => {
      fake.handlers.stateChanged?.({
        mode: "edit",
        hasImage: true,
        isDirty: true,
        isLoading: true,
        canApply: true,
        canCancelCrop: false,
        errorCode: null,
      });
    });

    expect(store.current.editorState?.canApply).toBe(true);
    expect(store.current.editorState?.isLoading).toBe(true);
    expect(store.current.canApply).toBe(false);
  });

  it("성공 입력과 stateChanged.canApply=true/isLoading=false가 모두 맞으면 외부 Apply를 활성화한다", async () => {
    const fake = createFakeController();
    const store = renderShell({
      controller: fake.controller,
      loadEditorIframe: vi.fn(),
      root,
    });

    const file = new File(["only"], "only.png", { type: "image/png" });
    await act(async () => {
      await store.current.handleDrop(createDropEvent([file]) as never);
    });
    emitApplyReadyState(fake.handlers);

    // 매트릭스의 positive 케이스. 세 조건(성공 입력, canApply=true, isLoading=false)이 한꺼번에 모이면
    // 외부 Apply가 활성화되어야 RM-060의 "stateChanged 기반 외부 액션 게이팅" 약속이 성립한다.
    expect(store.current.editorState?.canApply).toBe(true);
    expect(store.current.editorState?.isLoading).toBe(false);
    expect(store.current.lastLocalImage?.status).toBe("ok");
    expect(store.current.canApply).toBe(true);
  });

  it("host-side에서 실패한 local 입력은 이전 stateChanged.canApply=true가 남아도 외부 Apply를 비활성화한다", async () => {
    const fake = createFakeController();
    const store = renderShell({
      controller: fake.controller,
      loadEditorIframe: vi.fn(),
      root,
    });

    // 첫 단계: 정상 입력으로 editor가 canApply=true로 갔고 host도 ok 입력 컨텍스트를 보유한 베이스라인.
    const okFile = new File(["ok"], "ok.png", { type: "image/png" });
    await act(async () => {
      await store.current.handleDrop(createDropEvent([okFile]) as never);
    });
    emitApplyReadyState(fake.handlers);
    expect(store.current.canApply).toBe(true);

    // 두 번째 입력은 host helper guard에서 거절된다. helper 자체는 reject하지 않고 kind=error summary를 돌려준다.
    // editor에는 어떤 command도 보내지지 않으므로 editor는 이전 stateChanged.canApply=true를 그대로 유지한다.
    const rejectedSummary: LocalImageSummary = {
      id: "local-rejected",
      source: "drag-drop",
      fileName: "rejected.bin",
      mimeType: "application/octet-stream",
      byteSize: 0,
      loadedAt: Date.now(),
      status: "error",
      errorSummary: "image MIME 또는 확장자가 아니다",
    };
    mocks.readLocalImageFile.mockImplementationOnce(async () => ({
      kind: "error",
      summary: rejectedSummary,
    }));

    const rejectedFile = new File(["x"], "rejected.bin", {
      type: "application/octet-stream",
    });
    await act(async () => {
      await store.current.handleDrop(createDropEvent([rejectedFile]) as never);
    });

    // host-side 거절도 새 입력 시도이므로 이전 stateChanged를 비운다.
    // 거절 입력에 대한 fresh stateChanged가 없으면 stale canApply=true를 재사용하면 안 된다.
    expect(store.current.editorState).toBeNull();
    // host는 마지막으로 거절된 local 입력을 status="error"로 보유하고 있어 hasCurrentSuccessfulInput=false다.
    expect(store.current.lastLocalImage?.status).toBe("error");
    expect(store.current.lastFixture).toBeNull();
    // 두 신호가 어긋날 때 host는 stale editor 신호로 export하지 않도록 외부 Apply를 잠가야 한다.
    expect(store.current.canApply).toBe(false);
  });

  it("새 updateImage가 성공해도 fresh stateChanged가 오기 전에는 외부 Apply를 다시 열지 않는다", async () => {
    const fake = createFakeController();
    const store = renderShell({
      controller: fake.controller,
      loadEditorIframe: vi.fn(),
      root,
    });

    const firstFile = new File(["first"], "first.png", { type: "image/png" });
    await act(async () => {
      await store.current.handleDrop(createDropEvent([firstFile]) as never);
    });
    emitApplyReadyState(fake.handlers);
    expect(store.current.canApply).toBe(true);

    // 두 번째 updateImage command가 성공해 host 입력 context는 ok가 되었지만,
    // editor가 새 이미지 기준 stateChanged를 아직 보내지 않은 사이를 재현한다.
    const secondFile = new File(["second"], "second.png", {
      type: "image/png",
    });
    await act(async () => {
      await store.current.handleDrop(createDropEvent([secondFile]) as never);
    });

    expect(store.current.lastLocalImage?.fileName).toBe("second.png");
    expect(store.current.lastLocalImage?.status).toBe("ok");
    expect(store.current.editorState).toBeNull();
    expect(store.current.canApply).toBe(false);

    emitApplyReadyState(fake.handlers);
    expect(store.current.canApply).toBe(true);
  });

  it("imageResult notification은 metadata만 포함한 entry를 만들고 source를 notification으로 표시한다", () => {
    // RM-061 contract: notification 경로는 editor가 push한 결과이므로 fixture/local 컨텍스트 없이
    // value summary와 metadata만 보유한 entry가 만들어진다. 또한 panel 텍스트 노출용 value는
    // data URL 본문 전체가 아닌 짧은 preview로 축약되어 있어야 한다.
    const fake = createFakeController();
    const store = renderShell({
      controller: fake.controller,
      loadEditorIframe: vi.fn(),
      root,
    });

    const longDataUrl = `data:image/png;base64,${"a".repeat(200)}`;
    act(() => {
      fake.handlers.imageResult?.({
        value: longDataUrl,
        width: 33,
        height: 44,
        mimeType: "image/png",
      });
    });

    const entry = store.current.lastImageResult;
    expect(entry).not.toBeNull();
    if (entry === null || entry.kind !== "ok") throw new Error("ok entry 기대");
    expect(entry.source).toBe("notification");
    expect(entry.width).toBe(33);
    expect(entry.height).toBe(44);
    expect(entry.mimeType).toBe("image/png");
    expect(entry.value.lengthChars).toBe(longDataUrl.length);
    expect(entry.value.preview.length).toBeLessThan(longDataUrl.length);
    expect(entry.value.preview).not.toBe(longDataUrl);
    expect(entry.fixtureContext).toBeUndefined();
    expect(entry.localContext).toBeUndefined();
  });

  it("SVG 결과 notification은 MIME과 value preview를 SVG로 기록한다", () => {
    // preferred export 정책으로 들어온 SVG 결과가 host entry에 그대로 보존되는지 확인한다.
    // mimeType이 PNG로 덮이거나 preview가 raw 본문을 통째로 노출하면 회귀이므로 함께 잠근다.
    const fake = createFakeController();
    const store = renderShell({
      controller: fake.controller,
      loadEditorIframe: vi.fn(),
      root,
    });

    const svgValue = "data:image/svg+xml;charset=utf-8,%3Csvg/%3E";
    act(() => {
      fake.handlers.imageResult?.({
        value: svgValue,
        width: 120,
        height: 80,
        mimeType: "image/svg+xml",
      });
    });

    const entry = store.current.lastImageResult;
    expect(entry).not.toBeNull();
    if (entry === null || entry.kind !== "ok") throw new Error("ok entry 기대");
    expect(entry.source).toBe("notification");
    expect(entry.mimeType).toBe("image/svg+xml");
    expect(entry.value.preview).toContain("data:image/svg+xml");
    expect(entry.rawValue).toBe(svgValue);
  });

  it("requestImageResult response는 직전 local 입력 context를 보존하면서 value preview만 노출한다", async () => {
    // local file을 통해 만들어진 정상 입력이 있을 때 requestImageResult를 호출하면,
    // response entry에는 source=response, kind=ok, localContext가 직전 summary와 일치해야 하고,
    // fixtureContext는 비어 있어야 한다. value 본문은 rawValue에만 보관되고 panel 텍스트용
    // value.preview는 짧은 summary로 축약되어 있어야 한다.
    const fake = createFakeController();
    const store = renderShell({
      controller: fake.controller,
      loadEditorIframe: vi.fn(),
      root,
    });

    const file = new File(["only"], "only.png", { type: "image/png" });
    await act(async () => {
      await store.current.handleDrop(createDropEvent([file]) as never);
    });
    emitApplyReadyState(fake.handlers);
    const localSummary = store.current.lastLocalImage;
    if (!localSummary || localSummary.status !== "ok") {
      throw new Error("local ok summary 기대");
    }

    await act(async () => {
      await store.current.handleRequestImageResult();
    });

    const entry = store.current.lastImageResult;
    expect(entry).not.toBeNull();
    if (entry === null || entry.kind !== "ok") throw new Error("ok entry 기대");
    expect(entry.source).toBe("response");
    expect(entry.mimeType).toBe("image/png");
    expect(entry.fixtureContext).toBeUndefined();
    expect(entry.localContext?.fileName).toBe(localSummary.fileName);
    expect(entry.localContext?.source).toBe(localSummary.source);
    expect(entry.localContext?.mimeType).toBe(localSummary.mimeType);
    expect(entry.localContext?.byteSize).toBe(localSummary.byteSize);
    // controller mock은 짧은 dataUrl을 반환하므로 rawValue는 그대로 보존되지만,
    // value.preview는 panel 텍스트 노출 정책에 따라 raw 본문을 통째로 다시 노출하지 않아야 한다.
    expect(entry.rawValue).toBe("data:image/png;base64,result");
    expect(entry.value.lengthChars).toBe("data:image/png;base64,result".length);
  });

  it("fixture load 직후 requestImageResult response는 fixtureContext만 채우고 localContext는 비운다", async () => {
    // basic-png는 dataUrl kind이므로 resolveFixtureImage가 동기적으로 build()를 부른다.
    // 추가 mock 없이도 fixture 흐름이 통과하므로 이 테스트는 catalog를 그대로 사용한다.
    const fake = createFakeController();
    const store = renderShell({
      controller: fake.controller,
      loadEditorIframe: vi.fn(),
      root,
    });

    act(() => {
      store.current.setSelectedFixtureId("basic-png");
    });
    await act(async () => {
      await store.current.handleLoadFixture();
    });
    emitApplyReadyState(fake.handlers);
    expect(store.current.lastFixture?.status).toBe("ok");

    await act(async () => {
      await store.current.handleRequestImageResult();
    });

    const entry = store.current.lastImageResult;
    expect(entry).not.toBeNull();
    if (entry === null || entry.kind !== "ok") throw new Error("ok entry 기대");
    expect(entry.source).toBe("response");
    expect(entry.fixtureContext?.id).toBe("basic-png");
    expect(entry.fixtureContext?.source).toBe("load-success");
    expect(entry.localContext).toBeUndefined();
  });

  it("serialized error notify는 lastError에 code/message만 보존하고 lastCommand를 덮어쓰지 않는다", async () => {
    // RM-062: editor가 보낸 직렬화된 error notify는 host의 NotificationLogPanel(lastError) 표면만
    // 갱신해야 한다. 같은 시점에 진행 중이거나 직전에 끝난 command 결과(lastCommand)는 별도 표면이므로
    // error notify가 끼어들어도 덮이지 않아야 두 표면이 서로 다른 의미를 유지한다.
    const fake = createFakeController();
    const store = renderShell({
      controller: fake.controller,
      loadEditorIframe: vi.fn(),
      root,
    });

    // 직전 command 흔적을 만들어 두기 위해 cancel을 한 번 성공시킨다. cancel은 image result를 만들지 않으면서
    // lastCommand만 갱신해 "command 표면이 이미 차 있다"는 베이스라인을 만든다.
    await act(async () => {
      await store.current.handleCancel();
    });
    expect(store.current.lastCommand?.name).toBe("cancel");
    expect(store.current.lastCommand?.status).toBe("ok");

    // RM-062 직렬화된 error notify는 code/message/(option) command을 가진 plain object로 도착한다.
    // host는 raw object를 그대로 흘리지 않고 code/message만 추출해 보존해야 한다.
    act(() => {
      fake.handlers.error?.({
        code: "image_decode_failed",
        message: "Image could not be decoded.",
        command: "updateImage",
      });
    });

    expect(store.current.lastError?.code).toBe("image_decode_failed");
    expect(store.current.lastError?.message).toBe(
      "Image could not be decoded.",
    );
    // error notify는 lastCommand를 갱신하지 않는다. 직전 cancel 성공 흔적이 그대로 남아 있어야
    // host UI가 두 표면을 분리해 표시한다는 RM-062 약속이 성립한다.
    expect(store.current.lastCommand?.name).toBe("cancel");
    expect(store.current.lastCommand?.status).toBe("ok");
  });

  it("broken fixture load 실패는 lastCommand/lastFixture에 serialized code를 기록하고 imageResult는 비워진 채 유지된다", async () => {
    // RM-062 broken 입력: controller.invoke("updateImage", ...)가 SerializedIframeCallError로 reject된다.
    // 같은 시점 editor가 별도 error notify를 push하면 host는 두 표면을 분리해 갱신해야 한다.
    // - lastCommand: name=updateImage, status=error, message에 serialized code(image_decode_failed) 포함
    // - lastFixture: status=error + errorSummary
    // - lastImageResult: 새 시도 시작 시점에 비워진 채 유지
    // - lastError: 별도 panel 값으로 채워짐
    const fake = createFakeController();
    const store = renderShell({
      controller: fake.controller,
      loadEditorIframe: vi.fn(),
      root,
    });

    // 직전 imageResult를 깔아 두어 broken load 시작 시점에 stale 결과가 비워지는지를 함께 본다.
    act(() => {
      fake.handlers.imageResult?.({
        value: "data:image/png;base64,prior",
        width: 8,
        height: 8,
        mimeType: "image/png",
      });
    });
    expect(store.current.lastImageResult).not.toBeNull();

    // controller가 SerializedIframeCallError 모양으로 reject하도록 흉내 낸다. helper는 wire shape만 보고
    // code/message를 꺼내야 하므로 plain object를 throw해도 동일하게 동작해야 한다.
    fake.setUpdateImageImplementation(async () => {
      throw {
        code: "image_decode_failed",
        message: "Image could not be decoded.",
      };
    });

    act(() => {
      store.current.setSelectedFixtureId("broken-image");
    });
    await act(async () => {
      await store.current.handleLoadFixture();
    });

    // command 표면: 직렬화된 code가 message 라인에 포함되어 사용자가 어떤 도메인 코드로 실패했는지 식별할 수 있어야 한다.
    expect(store.current.lastCommand?.name).toBe("updateImage");
    expect(store.current.lastCommand?.status).toBe("error");
    expect(store.current.lastCommand?.message).toContain("image_decode_failed");
    expect(store.current.lastCommand?.fixture?.id).toBe("broken-image");

    // fixture 표면: status=error + errorSummary로 어떤 fixture가 어떤 사유로 실패했는지 단일 진실 원천에서 드러나야 한다.
    expect(store.current.lastFixture?.id).toBe("broken-image");
    expect(store.current.lastFixture?.status).toBe("error");
    expect(store.current.lastFixture?.errorSummary).toContain(
      "image_decode_failed",
    );

    // image result 표면: beginUpdateImage가 직전 stale 결과를 비웠고, 실패 분기에서 새로 채우지 않으므로 그대로 null이어야 한다.
    expect(store.current.lastImageResult).toBeNull();

    // error notify가 별도 채널로 도착하면 lastError가 별도 panel 값으로 채워진다.
    // command 표면(lastCommand)은 update 직후 잡힌 상태 그대로 유지되어 두 표면이 서로 다른 의미를 보존한다.
    act(() => {
      fake.handlers.error?.({
        code: "image_decode_failed",
        message: "Image could not be decoded.",
        command: "updateImage",
      });
    });
    expect(store.current.lastError?.code).toBe("image_decode_failed");
    expect(store.current.lastCommand?.status).toBe("error");
    expect(store.current.lastCommand?.message).toContain("image_decode_failed");
  });

  it("새 updateImage가 시작되면 완료 전에도 이전 imageResult와 error와 입력 context를 지운다", async () => {
    const fake = createFakeController();
    const store = renderShell({
      controller: fake.controller,
      loadEditorIframe: vi.fn(),
      root,
    });
    emitApplyReadyState(fake.handlers);

    const firstFile = new File(["first"], "first.png", { type: "image/png" });
    await act(async () => {
      await store.current.handleDrop(createDropEvent([firstFile]) as never);
    });
    act(() => {
      fake.handlers.imageResult?.({
        value: "data:image/png;base64,old-result",
        width: 10,
        height: 10,
        mimeType: "image/png",
      });
      fake.handlers.error?.({ code: "old_error", message: "old error" });
    });
    expect(store.current.lastImageResult).not.toBeNull();
    expect(store.current.lastError).not.toBeNull();
    expect(store.current.lastLocalImage?.status).toBe("ok");

    const deferredUpdate = createDeferred<void>();
    fake.setUpdateImageImplementation(() => deferredUpdate.promise);
    const secondFile = new File(["second"], "second.png", {
      type: "image/png",
    });
    let pendingDrop!: Promise<void>;
    await act(async () => {
      pendingDrop = store.current.handleDrop(
        createDropEvent([secondFile]) as never,
      );
      await Promise.resolve();
    });

    expect(store.current.inFlightCommand).toBe("updateImage");
    expect(store.current.lastImageResult).toBeNull();
    expect(store.current.lastError).toBeNull();
    expect(store.current.lastLocalImage).toBeNull();
    expect(store.current.canApply).toBe(false);

    deferredUpdate.resolve();
    await act(async () => {
      await pendingDrop;
    });
    expect(store.current.lastLocalImage?.fileName).toBe("second.png");
  });
});

describe("검증: version_mismatch lifecycle terminated 표면", () => {
  let container: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    vi.clearAllMocks();
  });

  it("controller가 version_mismatch로 종료되면 lifecycle 패널이 짧은 code/message 라인을 노출하고 외부 Apply/load 표면이 비활성화된다", () => {
    const fake = createFakeController();
    const terminationError = {
      code: "version_mismatch",
      message: "Unsupported iframecall protocol version.",
      details: { protocolVersion: 2 },
    };

    const store = renderShell({
      controller: fake.controller,
      loadEditorIframe: vi.fn(),
      root,
      status: "terminated",
      terminationError,
    });

    // lifecycle terminated가 command 실패와 무관함을 확인한다.
    // version_mismatch는 프로토콜 협상 단계에서 발생하므로 command 흔적이 없어야 한다.
    expect(store.current.terminationDetail).toBe(
      "version_mismatch / Unsupported iframecall protocol version.",
    );
    expect(store.current.canRunCommand).toBe(false);
    expect(store.current.canApply).toBe(false);
    expect(store.current.canLoadFixture).toBe(false);
    expect(store.current.canLoadLocalImage).toBe(false);
    expect(store.current.lastCommand).toBeNull();
    expect(store.current.lastError).toBeNull();
  });
});
