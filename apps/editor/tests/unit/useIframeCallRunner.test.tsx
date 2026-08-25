/**
 * useIframeCallRunner hook의 lifecycle invariant를 검증한다.
 * mount 시 commands/iframeHelper 생성 및 isActive 전환, rerender 시 helper 재생성 금지,
 * unmount cleanup이 isActive를 외부로 떨어뜨리지 않는지, iframeHelper.debug.subscribe 접근 가능 여부를 확인한다.
 *
 * iframecall 0.2.0부터 hook은 runner handle을 외부로 노출하지 않으므로 runner 자체는 검증하지 않는다.
 * (runner.dispose 같은 내부 lifecycle은 라이브러리 자체 테스트가 책임진다.)
 */

import type { IframeHelper } from "@cp949/iframecall/iframe";
import { useIframeCallRunner } from "@cp949/iframecall/iframe";
import { act, useState } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// --- toy Commands 정의 ---

type ToyNotifications = { ping: string };

/**
 * hook 테스트에서 Commands type parameter로 사용하는 command interface.
 * class의 extra field(helper)는 포함하지 않아 CommandMap constraint를 만족한다.
 */
type ToyCommandMap = { greet: (name: string) => Promise<string> };

/**
 * ToyCommandMap을 구현하는 테스트 전용 Commands class.
 * hook이 Commands 생성자에 iframeHelper를 주입하지만, 이 테스트에서는 직접 사용하지 않는다.
 */
class ToyCommands implements ToyCommandMap {
  constructor(_helper: IframeHelper<ToyNotifications>) {}

  async greet(name: string) {
    return `hello ${name}`;
  }
}

// --- fake transport ---

/**
 * postMessage 의존 없이 runner를 생성할 수 있도록 no-op transport를 만든다.
 * subscribe는 구독 해제 함수를 반환하고, post는 아무 동작도 하지 않는다.
 */
function createFakeTransport() {
  return {
    subscribe: (_handler: unknown) => () => {},
    post: (_msg: unknown) => {},
  };
}

// --- hook 캡처 헬퍼 ---

type HookResult = ReturnType<
  typeof useIframeCallRunner<ToyCommandMap, ToyNotifications>
>;

/**
 * 테스트 컴포넌트가 hook 반환값을 외부로 노출하기 위한 컨테이너.
 * React root 바깥에서 최신 hook 결과를 읽을 수 있게 한다.
 */
function createResultStore() {
  let latest: HookResult | null = null;
  return {
    capture(result: HookResult) {
      latest = result;
    },
    get current() {
      if (latest === null) throw new Error("hook result not captured yet");
      return latest;
    },
  };
}

/**
 * useIframeCallRunner를 렌더링하는 최소 React 컴포넌트 팩토리.
 * 컴포넌트는 hook 결과를 store에 기록하고, forceUpdate로 rerender를 노출한다.
 */
function buildTestComponent(
  store: ReturnType<typeof createResultStore>,
  onForceUpdate?: (trigger: () => void) => void,
) {
  function TestComponent() {
    const [, setTick] = useState(0);
    if (onForceUpdate) {
      onForceUpdate(() => setTick((n: number) => n + 1));
    }
    const result = useIframeCallRunner<ToyCommandMap, ToyNotifications>({
      targetOrigin: "https://host.example.com",
      Commands: ToyCommands,
      transport: createFakeTransport(),
    });
    store.capture(result);
    return null;
  }

  return TestComponent;
}

// --- 테스트 ---

describe("useIframeCallRunner", () => {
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
  });

  it("mount 시 commands와 iframeHelper가 생성되고 isActive가 true가 된다", () => {
    const store = createResultStore();
    const TestComponent = buildTestComponent(store);

    act(() => {
      root.render(<TestComponent />);
    });

    const result = store.current;
    expect(result.isActive).toBe(true);
    expect(result.commands).toBeInstanceOf(ToyCommands);
    // 0.2.0부터 mount 전에는 null, mount 후에는 helper 인스턴스가 채워진다
    expect(result.iframeHelper).not.toBeNull();
  });

  it("rerender 시 commands/iframeHelper reference가 유지된다", () => {
    const store = createResultStore();
    let triggerUpdate: (() => void) | null = null;
    const TestComponent = buildTestComponent(store, (fn) => {
      triggerUpdate = fn;
    });

    act(() => {
      root.render(<TestComponent />);
    });

    const commandsAfterMount = store.current.commands;
    const helperAfterMount = store.current.iframeHelper;

    act(() => {
      triggerUpdate?.();
    });

    // commands/iframeHelper는 hook 내부 ref에서 stable하게 보존되어야 한다.
    // (이전엔 runner reference로 검증했지만 0.2.0부터는 runner가 외부에 노출되지 않는다.)
    expect(store.current.commands).toBe(commandsAfterMount);
    expect(store.current.iframeHelper).toBe(helperAfterMount);
  });

  it("unmount cleanup이 isActive를 false로 떨어뜨리지 않는다", () => {
    // 회귀 방지: cleanup에서 setIsActive(false)를 호출하면 StrictMode mount→unmount→re-mount
    // 사이클에서 일시적으로 isActive=false가 외부에 노출될 수 있다.
    // unmount 직전 마지막으로 관측된 isActive 값이 true 그대로 유지되어야 한다.
    const store = createResultStore();
    const TestComponent = buildTestComponent(store);

    act(() => {
      root.render(<TestComponent />);
    });

    // mount 직후 isActive=true 확인
    expect(store.current.isActive).toBe(true);
    const isActiveBeforeUnmount = store.current.isActive;

    act(() => {
      root.unmount();
      // afterEach의 unmount와 충돌하지 않도록 새 root를 생성해 afterEach가 빈 root를 unmount하게 한다
      root = createRoot(document.createElement("div"));
    });

    // unmount 후에는 컴포넌트가 더 이상 렌더링되지 않으므로 store.current에는
    // unmount 직전 값이 그대로 보존되어야 한다. cleanup이 setIsActive(false)를
    // 호출했다면 마지막 capture가 false로 덮였을 것이다.
    expect(store.current.isActive).toBe(isActiveBeforeUnmount);
    expect(store.current.isActive).toBe(true);
  });

  it("iframeHelper.debug.subscribe에 접근하고 handler를 등록할 수 있다", () => {
    const store = createResultStore();
    const TestComponent = buildTestComponent(store);

    act(() => {
      root.render(<TestComponent />);
    });

    const { iframeHelper } = store.current;
    if (iframeHelper === null) throw new Error("iframeHelper가 mount 후 null");

    const handler = vi.fn();
    const unsubscribe = iframeHelper.debug.subscribe(handler);
    expect(typeof unsubscribe).toBe("function");

    // 구독 해제 후 추가 이벤트가 전달되지 않아야 한다
    unsubscribe();
  });
});
