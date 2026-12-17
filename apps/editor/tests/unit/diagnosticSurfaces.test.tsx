/**
 * 테스트·진단용 DOM 표면이 production 빌드에서 만들어지지 않는지 검증한다.
 * data URL 직렬화 비용이 사용자 화면에 얹히지 않게 고정한다.
 */

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CurrentImageMetadata } from "../../src/editor/CurrentImageMetadata";
import { FabricEditorOverlays } from "../../src/fabric/FabricEditorOverlays";

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let mounted: { container: HTMLDivElement; root: Root } | null = null;

/**
 * 요소를 DOM에 렌더링하고 afterEach에서 정리할 수 있게 보관한다.
 */
function render(element: React.ReactElement): HTMLDivElement {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => root.render(element));
  mounted = { container, root };
  return container;
}

/**
 * 진단 표면만 확인하면 되므로 나머지 overlay 값은 비운 채 만든다.
 */
function overlaysElement() {
  return (
    <FabricEditorOverlays
      activeImageDebugProbe={null}
      activeImageOverlaySize={null}
      activeImageProbe={null}
      activeImageRawProbe={null}
      activeImageTransform={null}
      cropOverlaySize={null}
      cropRectProbe={null}
      cropSizeOverlayPosition={null}
      displayZoom={null}
      displayZoomSlot={null}
      lastCropApplySnapshot={null}
      mode="edit"
    />
  );
}

const image = {
  src: "data:image/png;base64,abc",
  width: 10,
  height: 20,
  format: "png" as const,
};

afterEach(() => {
  const current = mounted;
  if (current) {
    act(() => current.root.unmount());
    current.container.remove();
    mounted = null;
  }
  vi.unstubAllEnvs();
});

describe("진단 표면", () => {
  it("개발 빌드에서는 현재 이미지 metadata를 JSON으로 노출한다", () => {
    const container = render(<CurrentImageMetadata image={image} />);
    expect(
      container.querySelector('[data-testid="current-image-metadata"]')
        ?.textContent,
    ).toContain("data:image/png;base64,abc");
  });

  it("production 빌드에서는 현재 이미지 metadata를 렌더링하지 않는다", () => {
    vi.stubEnv("DEV", false);
    const container = render(<CurrentImageMetadata image={image} />);
    expect(container.innerHTML).toBe("");
  });

  it("production 빌드에서는 raw probe와 crop snapshot span을 렌더링하지 않는다", () => {
    vi.stubEnv("DEV", false);
    const container = render(overlaysElement());
    expect(
      container.querySelector('[data-testid="fabric-active-image-raw-probe"]'),
    ).toBeNull();
    expect(
      container.querySelector(
        '[data-testid="fabric-last-crop-apply-snapshot"]',
      ),
    ).toBeNull();
  });

  it("숨은 상태 text는 접근성 트리에 노출하지 않는다", () => {
    const container = render(overlaysElement());
    expect(
      container
        .querySelector('[data-testid="fabric-mode"]')
        ?.getAttribute("aria-hidden"),
    ).toBe("true");
  });
});
