/**
 * /create e2e spec들이 공유하는 fixture, PNG 디코드, crop 조작 helper를 제공한다.
 */
import {
  expect,
  type Frame,
  type FrameLocator,
  type Page,
} from "@playwright/test";

export const WIDE_IMAGE_BUFFER = Buffer.from(
  '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100"><rect width="200" height="100" fill="white"/><rect x="80" y="30" width="40" height="40" fill="black"/></svg>',
);

export const LARGE_IMAGE_BUFFER = Buffer.from(
  '<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="800"><rect width="1200" height="800" fill="white"/><rect x="0" y="0" width="600" height="800" fill="#ef4444"/><rect x="600" y="0" width="600" height="800" fill="#2563eb"/><rect x="450" y="300" width="300" height="200" fill="#111827"/></svg>',
);

/**
 * Done 또는 requestImageResult 이후 mock-parent의 latest-image-result output에
 * 기대하는 MIME prefix의 data URL이 반영될 때까지 기다린다. preferred export 정책
 * 도입 이후 결과는 PNG와 SVG 둘 다 가능하므로 호출부가 어떤 응답을 기다리는지
 * 명시한다(예: PNG fallback을 강제한 spec은 "data:image/png", SVG-safe 결과를
 * 검증하는 spec은 "data:image/svg+xml"). 기본값을 두지 않는 이유는 새 정책 이후
 * 무변형 SVG fixture가 silently SVG로 응답되어 PNG 디코더가 깨지는 회귀를 컴파일
 * 단계에서 막기 위함이다.
 */
export async function waitForLatestImageResult(
  page: Page,
  expectedPrefix: "data:image/png" | "data:image/svg+xml",
): Promise<string> {
  await expect
    .poll(async () =>
      (
        (await page.getByTestId("latest-image-result").textContent()) ?? ""
      ).startsWith(expectedPrefix),
    )
    .toBe(true);
  return (await page.getByTestId("latest-image-result").textContent()) ?? "";
}

/**
 * export 결과 data URL의 PNG natural size를 브라우저 이미지 디코더 기준으로 확인한다.
 */
export async function getPngDataUrlSize(page: Page, dataUrl: string) {
  return page.evaluate(
    async (src) =>
      new Promise<{ width: number; height: number }>((resolve, reject) => {
        const image = new Image();
        image.onload = () =>
          resolve({ width: image.naturalWidth, height: image.naturalHeight });
        image.onerror = () => reject(new Error("Could not decode PNG result."));
        image.src = src;
      }),
    dataUrl,
  );
}

/**
 * export 결과의 특정 비율 지점 픽셀을 샘플링한다.
 * 회전, flip, crop 테스트가 실제 렌더링 픽셀을 검증할 때 사용한다.
 */
export async function samplePngDataUrlPixel(
  page: Page,
  dataUrl: string,
  xRatio: number,
  yRatio: number,
) {
  return page.evaluate(
    async ({ src, xRatio, yRatio }) =>
      new Promise<{ r: number; g: number; b: number; a: number }>(
        (resolve, reject) => {
          const image = new Image();
          image.onload = () => {
            const canvas = document.createElement("canvas");
            canvas.width = image.naturalWidth;
            canvas.height = image.naturalHeight;
            const context = canvas.getContext("2d");
            if (!context) {
              reject(new Error("Could not create canvas context."));
              return;
            }
            context.drawImage(image, 0, 0);
            const x = Math.min(
              image.naturalWidth - 1,
              Math.max(0, Math.round(image.naturalWidth * xRatio)),
            );
            const y = Math.min(
              image.naturalHeight - 1,
              Math.max(0, Math.round(image.naturalHeight * yRatio)),
            );
            const data = context.getImageData(x, y, 1, 1).data;
            resolve({
              r: data[0] ?? 0,
              g: data[1] ?? 0,
              b: data[2] ?? 0,
              a: data[3] ?? 0,
            });
          };
          image.onerror = () =>
            reject(new Error("Could not decode PNG result."));
          image.src = src;
        },
      ),
    { src: dataUrl, xRatio, yRatio },
  );
}

/**
 * export 결과에 특정 UI 색상이 섞였는지 검사한다.
 * crop overlay DOM이 canvas export에 포함되지 않는다는 회귀를 잡는다.
 */
export async function countPngPixelsNearColor(
  page: Page,
  dataUrl: string,
  target: { r: number; g: number; b: number },
  tolerance = 8,
) {
  return page.evaluate(
    async ({ src, target, tolerance }) =>
      new Promise<number>((resolve, reject) => {
        const image = new Image();
        image.onload = () => {
          const canvas = document.createElement("canvas");
          canvas.width = image.naturalWidth;
          canvas.height = image.naturalHeight;
          const context = canvas.getContext("2d");
          if (!context) {
            reject(new Error("Could not create canvas context."));
            return;
          }
          context.drawImage(image, 0, 0);
          const data = context.getImageData(
            0,
            0,
            canvas.width,
            canvas.height,
          ).data;
          let count = 0;
          for (let index = 0; index < data.length; index += 4) {
            const r = data[index] ?? 0;
            const g = data[index + 1] ?? 0;
            const b = data[index + 2] ?? 0;
            const a = data[index + 3] ?? 0;
            if (
              a > 0 &&
              Math.abs(r - target.r) <= tolerance &&
              Math.abs(g - target.g) <= tolerance &&
              Math.abs(b - target.b) <= tolerance
            ) {
              count += 1;
            }
          }
          resolve(count);
        };
        image.onerror = () => reject(new Error("Could not decode PNG result."));
        image.src = src;
      }),
    { src: dataUrl, target, tolerance },
  );
}

/**
 * export 결과에서 진한 검은색 픽셀 수를 센다.
 * 작은 intrinsic SVG가 먼저 저해상도 bitmap으로 굳으면 얇은 선이 회색으로
 * 퍼지거나 사라지므로, zoom crop 품질 회귀를 픽셀 단위로 관찰할 때 사용한다.
 */
export async function countPngDarkDetailPixels(page: Page, dataUrl: string) {
  return page.evaluate(
    async (src) =>
      new Promise<number>((resolve, reject) => {
        const image = new Image();
        image.onload = () => {
          const canvas = document.createElement("canvas");
          canvas.width = image.naturalWidth;
          canvas.height = image.naturalHeight;
          const context = canvas.getContext("2d");
          if (!context) {
            reject(new Error("Could not create canvas context."));
            return;
          }
          context.drawImage(image, 0, 0);
          const data = context.getImageData(
            0,
            0,
            canvas.width,
            canvas.height,
          ).data;
          let count = 0;
          for (let index = 0; index < data.length; index += 4) {
            const r = data[index] ?? 0;
            const g = data[index + 1] ?? 0;
            const b = data[index + 2] ?? 0;
            const a = data[index + 3] ?? 0;
            if (a > 0 && r < 64 && g < 64 && b < 64) count += 1;
          }
          resolve(count);
        };
        image.onerror = () => reject(new Error("Could not decode PNG result."));
        image.src = src;
      }),
    dataUrl,
  );
}

/**
 * SVG rasterizer가 anti-aliasing으로 검은 선을 회색으로 낼 때도 얇은 선 detail을 센다.
 * 채도가 낮고 200 미만인 픽셀만 세므로 fixture의 빨강/파랑 marker는 포함하지 않는다.
 */
export async function countPngNeutralDetailPixels(page: Page, dataUrl: string) {
  return page.evaluate(
    async (src) =>
      new Promise<number>((resolve, reject) => {
        const image = new Image();
        image.onload = () => {
          const canvas = document.createElement("canvas");
          canvas.width = image.naturalWidth;
          canvas.height = image.naturalHeight;
          const context = canvas.getContext("2d");
          if (!context) {
            reject(new Error("Could not create canvas context."));
            return;
          }
          context.drawImage(image, 0, 0);
          const data = context.getImageData(
            0,
            0,
            canvas.width,
            canvas.height,
          ).data;
          let count = 0;
          for (let index = 0; index < data.length; index += 4) {
            const r = data[index] ?? 0;
            const g = data[index + 1] ?? 0;
            const b = data[index + 2] ?? 0;
            const a = data[index + 3] ?? 0;
            const brightest = Math.max(r, g, b);
            const darkest = Math.min(r, g, b);
            if (a > 0 && brightest < 200 && brightest - darkest <= 10) {
              count += 1;
            }
          }
          resolve(count);
        };
        image.onerror = () => reject(new Error("Could not decode PNG result."));
        image.src = src;
      }),
    dataUrl,
  );
}

/**
 * teal 계열 픽셀을 넓게 세어 crop overlay accent 색상 누출을 보조 검증한다.
 */
export async function countPngTealGreenPixels(page: Page, dataUrl: string) {
  return page.evaluate(
    async (src) =>
      new Promise<number>((resolve, reject) => {
        const image = new Image();
        image.onload = () => {
          const canvas = document.createElement("canvas");
          canvas.width = image.naturalWidth;
          canvas.height = image.naturalHeight;
          const context = canvas.getContext("2d");
          if (!context) {
            reject(new Error("Could not create canvas context."));
            return;
          }
          context.drawImage(image, 0, 0);
          const data = context.getImageData(
            0,
            0,
            canvas.width,
            canvas.height,
          ).data;
          let count = 0;
          for (let index = 0; index < data.length; index += 4) {
            const r = data[index] ?? 0;
            const g = data[index + 1] ?? 0;
            const b = data[index + 2] ?? 0;
            const a = data[index + 3] ?? 0;
            if (a > 0 && r < 80 && g > 80 && b > 70 && b < 170 && g > r + 35) {
              count += 1;
            }
          }
          resolve(count);
        };
        image.onerror = () => reject(new Error("Could not decode PNG result."));
        image.src = src;
      }),
    dataUrl,
  );
}

/**
 * 샘플 픽셀이 테스트 fixture의 붉은 영역으로 디코드됐는지 확인한다.
 */
export function expectMostlyRed(pixel: {
  r: number;
  g: number;
  b: number;
  a: number;
}) {
  expect(pixel.r).toBeGreaterThan(180);
  expect(pixel.g).toBeLessThan(120);
  expect(pixel.b).toBeLessThan(120);
  expect(pixel.a).toBe(255);
}

/**
 * 샘플 픽셀이 테스트 fixture의 파란 영역으로 디코드됐는지 확인한다.
 */
export function expectMostlyBlue(pixel: {
  r: number;
  g: number;
  b: number;
  a: number;
}) {
  expect(pixel.r).toBeLessThan(120);
  expect(pixel.g).toBeLessThan(140);
  expect(pixel.b).toBeGreaterThan(160);
  expect(pixel.a).toBe(255);
}

/**
 * 샘플 픽셀이 테스트 fixture의 어두운 중앙 마커로 디코드됐는지 확인한다.
 */
export function expectDark(pixel: {
  r: number;
  g: number;
  b: number;
  a: number;
}) {
  expect(pixel.r).toBeLessThan(80);
  expect(pixel.g).toBeLessThan(80);
  expect(pixel.b).toBeLessThan(80);
  expect(pixel.a).toBe(255);
}

/**
 * crop ratio overlay button을 role/name 기반으로 찾는 helper.
 *
 * RM-022 overlay는 standalone과 mock-parent iframe 양쪽에서 같은
 * `role="button" + accessible name(label)` 계약을 노출한다. 테스트는 DOM
 * 구조나 `data-testid`가 아니라 사용자 접근성 표면(role/name/aria-pressed)을
 * 통해 button을 잡아 RM-022 이후의 구현 변경에 견디게 한다.
 */
export function getCropRatioButton(page: Page, label: string) {
  return page.getByRole("button", { name: label, exact: true });
}

/**
 * canvas viewport 중앙에서 wheel zoom 입력을 한 번 발생시킨다.
 *
 * direction "in"은 deltaY<0(확대), "out"은 deltaY>0(축소)에 해당한다.
 * native wheel listener에 도달하도록 dispatchEvent + cancelable/bubbles 옵션을
 * 사용하고, viewport DIV(canvas의 부모)에서 이벤트를 발생시킨다.
 * standalone Page와 mock-parent iframe 양쪽에서 사용할 수 있도록 frame
 * 컨텍스트를 옵션으로 받는다.
 */
export async function wheelZoomAtViewportCenter(
  page: Page,
  direction: "in" | "out",
  options?: { times?: number; frame?: FrameLocator },
) {
  const times = options?.times ?? 1;
  const deltaY = direction === "in" ? -120 : 120;
  const root = options?.frame ?? page;
  const canvasLocator = root.locator('[data-testid="fabric-editor-canvas"]');
  await canvasLocator.waitFor({ state: "visible" });
  for (let index = 0; index < times; index += 1) {
    await canvasLocator.evaluate((element, eventDeltaY) => {
      // viewport DIV는 canvas의 부모이며 native wheel listener가 붙어 있다.
      const viewport = element.parentElement ?? element;
      const rect = viewport.getBoundingClientRect();
      const event = new WheelEvent("wheel", {
        bubbles: true,
        cancelable: true,
        deltaY: eventDeltaY,
        clientX: rect.left + rect.width / 2,
        clientY: rect.top + rect.height / 2,
      });
      viewport.dispatchEvent(event);
    }, deltaY);
  }
  // overlay 값은 이벤트 처리 뒤 React가 다시 그려야 바뀐다.
  // 호출부가 textContent를 한 번만 읽어도 이전 값을 받지 않게 두 프레임을 기다린다.
  await canvasLocator.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ),
  );
}

/**
 * RM-024A 회귀 검증용 사각형 표현.
 * Playwright `boundingBox`가 반환하는 viewport 좌표 기준 left/top/width/height
 * 형식을 그대로 받아 right/bottom 비교를 짧게 쓰기 위한 보조 타입이다.
 */
export type ProbeRect = { x: number; y: number; width: number; height: number };

const CROP_RECT_CONTROL_RADIUS_PX = 7;

/**
 * 자식 rect가 부모 rect 안에 들어와 있는지 확인하는 보조 단언.
 * crop rect가 wheel zoom 이후에도 canvas viewport 안에 보이는지 검증할 때
 * 서브픽셀 layout 오차를 흡수하기 위해 작은 margin을 허용한다.
 */
export function expectRectInsideViewport(
  child: ProbeRect,
  parent: ProbeRect,
  margin = 1,
) {
  expect(child.x).toBeGreaterThanOrEqual(parent.x - margin);
  expect(child.y).toBeGreaterThanOrEqual(parent.y - margin);
  expect(child.x + child.width).toBeLessThanOrEqual(
    parent.x + parent.width + margin,
  );
  expect(child.y + child.height).toBeLessThanOrEqual(
    parent.y + parent.height + margin,
  );
}

/**
 * crop rect의 control point가 잘리지 않을 만큼 viewport 안쪽에 있는지 확인한다.
 * probe는 control DOM을 직접 표현하지 않으므로 Fabric cornerSize의 절반만큼
 * rect 외곽에 여유가 있는지를 단언해 실제 조작 가능한 모서리 노출을 보호한다.
 */
export function expectRectInsideViewportWithControlMargin(
  child: ProbeRect,
  parent: ProbeRect,
  margin = CROP_RECT_CONTROL_RADIUS_PX,
  tolerance = 1,
) {
  expect(child.x).toBeGreaterThanOrEqual(parent.x + margin - tolerance);
  expect(child.y).toBeGreaterThanOrEqual(parent.y + margin - tolerance);
  expect(child.x + child.width).toBeLessThanOrEqual(
    parent.x + parent.width - margin + tolerance,
  );
  expect(child.y + child.height).toBeLessThanOrEqual(
    parent.y + parent.height - margin + tolerance,
  );
}

/**
 * 두 rect의 교집합을 구한다.
 * RM-024A는 image visible bounds(zoom 후 image probe)와 viewport bounds의
 * 교집합 안에서 초기 crop rect가 만들어져야 한다는 계약을 검증한다. 교집합이
 * 없으면 `null`을 반환해 호출 측에서 fixture 환경 자체를 의심할 수 있게 한다.
 */
export function intersectRects(a: ProbeRect, b: ProbeRect): ProbeRect | null {
  const left = Math.max(a.x, b.x);
  const top = Math.max(a.y, b.y);
  const right = Math.min(a.x + a.width, b.x + b.width);
  const bottom = Math.min(a.y + a.height, b.y + b.height);
  if (right <= left || bottom <= top) return null;
  return { x: left, y: top, width: right - left, height: bottom - top };
}

/**
 * RM-026 모바일 회귀 보호용 viewport 크기 (모바일 폭 기준).
 * 좁은 폭에서도 LARGE_IMAGE_BUFFER 가 viewport contain fit 후 충분한 crop rect
 * 크기를 갖도록 420 x 720 을 사용한다. (390 x 700 도 비슷한 결과를 보장한다.)
 */
export const MOBILE_VIEWPORT_WIDTH = 420;
export const MOBILE_VIEWPORT_HEIGHT = 720;

/**
 * corner/edge handle 중심에서 ring(반경 6px) 바깥이지만 hit 영역(반경 18px)
 * 안쪽인 좌표를 만든다. RM-026 의 visual/hit 분리 계약을 mouse drag 로 직접
 * 짚어보기 위한 helper. dx/dy 는 corner 중심으로부터의 offset(px) 이며,
 * 절댓값이 ring 반경(6) 보다 크고 hit 반경(18) 보다 작아야 한다.
 */
export function pointInsideHitOutsideRing(
  centerX: number,
  centerY: number,
  dx: number,
  dy: number,
) {
  const distance = Math.sqrt(dx * dx + dy * dy);
  if (distance <= 6 || distance >= 18) {
    throw new Error(
      `pointInsideHitOutsideRing: distance ${distance.toFixed(2)}px is not in (6, 18) range.`,
    );
  }
  return { x: centerX + dx, y: centerY + dy };
}

/**
 * 같은 worker 안에서 직전 desktop 테스트가 viewport 를 1280×720 으로 둔 채
 * 끝난 뒤 새 모바일 테스트가 setViewportSize 만으로 모바일 모드를 시작하면,
 * Fabric ResizeObserver -> resizeCanvas -> applyDisplayViewportFit 가 끝나기
 * 전에 첫 mousedown 좌표가 hit 영역을 벗어나 flake 가 발생한다.
 *
 * 단순 sleep 대신 fabric-active-image 와 fabric-crop-rect 의 boundingBox 가
 * 두 번 연속 같은 값을 돌려줄 때까지 polling 해, ResizeObserver 가 fit 을 다시
 * 잡았다는 readiness signal 로 사용한다. 두 testId 모두 본 spec 에서만 호출되며
 * crop 모드 진입 후라는 전제이므로, 둘 중 하나만 mount 된 시점이라도 mount 된
 * 쪽만 검사한다.
 */
export async function waitForFabricLayoutSettled(page: Page) {
  // 같은 page 안에서 helper 가 여러 번 호출될 때 직전 호출이 남긴 sample 이
  // 새 호출의 첫 tick 에서 즉시 stable 로 판정되지 않도록 cache 를 reset 한다.
  // 현재 모바일 테스트들은 page.goto 로 새 navigation 을 거쳐 누수가 없지만,
  // 같은 page 에서 helper 를 두 번 호출하는 미래 테스트의 회귀를 막아 둔다.
  await page.evaluate(() => {
    delete (window as unknown as { __fabricLayoutSettleCache?: unknown })
      .__fabricLayoutSettleCache;
  });
  await page.waitForFunction(() => {
    type Sample = { x: number; y: number; w: number; h: number } | null;
    const sample = (selector: string): Sample => {
      const element = document.querySelector(selector);
      if (!element) return null;
      const rect = element.getBoundingClientRect();
      // 정수 단위로 비교해 sub-pixel 진동으로 인한 무한 polling 을 막는다.
      return {
        x: Math.round(rect.x),
        y: Math.round(rect.y),
        w: Math.round(rect.width),
        h: Math.round(rect.height),
      };
    };
    const cache = window as unknown as {
      __fabricLayoutSettleCache?: Record<string, Sample>;
    };
    if (!cache.__fabricLayoutSettleCache) cache.__fabricLayoutSettleCache = {};
    const previous = cache.__fabricLayoutSettleCache;
    const selectors = [
      '[data-testid="fabric-active-image"]',
      '[data-testid="fabric-crop-rect"]',
    ];
    let stableCount = 0;
    let presentCount = 0;
    for (const selector of selectors) {
      const current = sample(selector);
      if (!current) {
        previous[selector] = null;
        continue;
      }
      presentCount += 1;
      const last = previous[selector];
      if (
        last &&
        last.x === current.x &&
        last.y === current.y &&
        last.w === current.w &&
        last.h === current.h
      ) {
        stableCount += 1;
      }
      previous[selector] = current;
    }
    // mount 된 testId 중 적어도 하나가 두 tick 연속 같은 box 를 보고해야 안정.
    return presentCount > 0 && stableCount === presentCount;
  });
}

/**
 * 모바일 viewport(420×720) 에서 LARGE_IMAGE_BUFFER 로 이미지를 로드하고
 * crop mode 까지 진입한다. RM-026 모바일 e2e 들이 동일한 setup 을 반복
 * 작성하지 않게 setup 표면을 한 곳에 모은다.
 */
export async function enterMobileCropMode(page: Page) {
  await page.setViewportSize({
    width: MOBILE_VIEWPORT_WIDTH,
    height: MOBILE_VIEWPORT_HEIGHT,
  });
  await page.goto("/create");
  await page.locator("#editor-drop-file-picker").setInputFiles({
    buffer: LARGE_IMAGE_BUFFER,
    mimeType: "image/svg+xml",
    name: "large.svg",
  });
  // canvas mount만으로는 image preparation 완료를 뜻하지 않는다.
  await expect(page.getByTestId("fabric-active-image")).toBeVisible();
  await page.getByRole("button", { name: "자르기" }).click();
  await expect(page.getByTestId("fabric-mode")).toHaveText("crop");
}

/**
 * crop rect 를 fabric active object 로 활성화한 뒤 갱신된 boundingBox 를 반환한다.
 * 모바일 viewport 에서 corner/edge handle drag 좌표를 안정적으로 산출할 때 사용한다.
 */
export async function activateCropRectAndGetBox(page: Page) {
  const cropArea = page.getByTestId("fabric-crop-rect");
  await waitForFabricLayoutSettled(page);
  const initial = await cropArea.boundingBox();
  if (!initial) throw new Error("Expected initial crop bounds.");
  await page.mouse.click(
    initial.x + initial.width / 2,
    initial.y + initial.height / 2,
  );
  await waitForFabricLayoutSettled(page);
  const active = await cropArea.boundingBox();
  if (!active) throw new Error("Expected active crop bounds.");
  return active;
}

/**
 * crop size overlay의 "W × H" 텍스트에서 정수 두 개를 파싱한다.
 * 표시 포맷이 image size overlay와 같은 "{w} × {h}" 라는 계약을 따른다는 것을
 * 전제로 하며, 포맷이 흔들리면 즉시 테스트가 깨져 회귀를 잡는다.
 */
export async function readCropOverlaySize(
  overlayText: string,
): Promise<{ width: number; height: number }> {
  const match = overlayText.match(/^(\d+)\s*×\s*(\d+)$/);
  if (!match) throw new Error(`Unexpected crop overlay text: ${overlayText}`);
  return {
    width: Number(match[1]),
    height: Number(match[2]),
  };
}

/**
 * editor iframe 내부에서 합성된 paste ClipboardEvent를 dispatch한다.
 *
 * RM-045 paste replace e2e는 실제 OS clipboard 권한에 의존하지 않고도
 * "이미지 file이 paste되는" 경로를 재현해야 한다. 이 helper는 frame context
 * 안에서 buffer로부터 File과 DataTransfer를 만들고, document.body에 paste
 * 이벤트를 직접 발생시켜 EditorShell의 전역 paste listener를 그대로 통과시킨다.
 * Page 대신 Frame을 받는 이유는 listener가 editor iframe의 window/document에
 * 붙어 있어 호스트 page 레벨 dispatch로는 도달하지 못하기 때문이다.
 */
export async function dispatchImagePasteInFrame(input: {
  readonly frame: Frame;
  readonly buffer: Buffer;
  readonly fileName: string;
  readonly mimeType: string;
}) {
  await input.frame.evaluate(
    async ({ bytes, fileName, mimeType }) => {
      const file = new File([new Uint8Array(bytes)], fileName, {
        type: mimeType,
      });
      const dataTransfer = new DataTransfer();
      dataTransfer.items.add(file);
      const event = new ClipboardEvent("paste", {
        bubbles: true,
        cancelable: true,
        clipboardData: dataTransfer,
      });
      document.body.dispatchEvent(event);
    },
    {
      bytes: Array.from(input.buffer),
      fileName: input.fileName,
      mimeType: input.mimeType,
    },
  );
}

/**
 * 90도 회전과 반전 버튼이 있는 회전 패널을 연다.
 * 이미 열려 있으면 다시 누르지 않아 여러 번 호출해도 패널이 닫히지 않는다.
 */
export async function openRotatePanel(scope: Page | FrameLocator) {
  const tab = scope.getByRole("button", { name: "회전", exact: true });
  if ((await tab.getAttribute("aria-expanded")) !== "true") {
    await tab.click();
  }
}
