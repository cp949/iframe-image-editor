/**
 * /create 라우트의 wheel zoom 표시 배율 계약과 zoom 후 crop rect 가시성을 검증한다.
 */
import { expect, test } from "@playwright/test";
import {
  expectRectInsideViewport,
  expectRectInsideViewportWithControlMargin,
  getCropRatioButton,
  getPngDataUrlSize,
  intersectRects,
  LARGE_IMAGE_BUFFER,
  WIDE_IMAGE_BUFFER,
  waitForLatestImageResult,
  wheelZoomAtViewportCenter,
  openRotatePanel,
} from "./helpers/editorCreate";

/**
 * 화면 zoom control을 사용해 WebKit synthetic wheel의 입력 해석 차이와 무관하게
 * RM-024A의 이미지-viewport 초과 precondition을 만든다.
 */
async function enlargeImageUntilItExceedsViewport(
  page: import("@playwright/test").Page,
) {
  const canvas = page.getByTestId("fabric-editor-canvas");
  const image = page.getByTestId("fabric-active-image");
  await page.getByTestId("fabric-display-zoom-button").click();
  const zoomIn = page.getByTestId("fabric-display-zoom-in");

  for (let attempt = 0; attempt < 12; attempt += 1) {
    const viewportBounds = await canvas.boundingBox();
    const imageBounds = await image.boundingBox();
    if (!viewportBounds || !imageBounds) {
      throw new Error("Expected viewport and active image bounds.");
    }
    if (imageBounds.width > viewportBounds.width) return;
    await zoomIn.click();
  }

  const viewportBounds = await canvas.boundingBox();
  const imageBounds = await image.boundingBox();
  if (!viewportBounds || !imageBounds) {
    throw new Error("Expected viewport and active image bounds after zoom.");
  }
  expect(imageBounds.width).toBeGreaterThan(viewportBounds.width);
}

test("직접 create는 wheel zoom이 표시 배율만 바꾸고 이미지 transform은 바꾸지 않는다", async ({
  page,
}) => {
  await page.goto("/create");

  await page.locator("#editor-drop-file-picker").setInputFiles({
    buffer: WIDE_IMAGE_BUFFER,
    mimeType: "image/svg+xml",
    name: "wide.svg",
  });

  await expect(page.getByTestId("fabric-active-image")).toBeVisible();
  await expect(page.locator('main[data-dirty="false"]')).toBeVisible();
  const image = page.getByTestId("fabric-active-image");
  const initialBox = await image.boundingBox();
  if (!initialBox) throw new Error("Expected initial active image bounds.");
  const scaleXBefore = await image.getAttribute("data-scale-x");
  const scaleYBefore = await image.getAttribute("data-scale-y");

  // 두 번 zoom in 하면 배율 변화가 충분히 커서 DOM 너비/높이가 명확히 증가해야 한다.
  await wheelZoomAtViewportCenter(page, "in", { times: 2 });
  const zoomedBox = await image.boundingBox();
  if (!zoomedBox) throw new Error("Expected zoomed active image bounds.");
  expect(zoomedBox.width).toBeGreaterThan(initialBox.width + 10);
  expect(zoomedBox.height).toBeGreaterThan(initialBox.height + 10);

  // wheel zoom은 viewport transform만 바꾸므로 image object scale은 그대로다.
  expect(await image.getAttribute("data-scale-x")).toBe(scaleXBefore);
  expect(await image.getAttribute("data-scale-y")).toBe(scaleYBefore);
  await expect(page.locator('main[data-dirty="false"]')).toBeVisible();

  // zoom out 하한은 0.1이라 최초 fit bounds 아래까지 줄일 수 있다.
  await wheelZoomAtViewportCenter(page, "out", { times: 8 });
  const clampedBox = await image.boundingBox();
  if (!clampedBox) throw new Error("Expected zoomed out active image bounds.");
  expect(clampedBox.width).toBeLessThan(initialBox.width);
  expect(clampedBox.height).toBeLessThan(initialBox.height);
  expect(await image.getAttribute("data-scale-x")).toBe(scaleXBefore);
  expect(await image.getAttribute("data-scale-y")).toBe(scaleYBefore);
  await expect(page.locator('main[data-dirty="false"]')).toBeVisible();
});

test("자르기 모드에서는 wheel zoom 후에도 crop rect와 ratio overlay가 유지된다", async ({
  page,
}) => {
  // crop mode wheel zoom은 viewport 표시 배율만 키우고 crop UI 자체는
  // 그대로 유지해야 한다. crop rect 표시 크기가 같이 커지면서도 ratio overlay,
  // Apply/Cancel crop 버튼이 사라지거나 가려지지 않는지 회귀 보호한다.
  await page.goto("/create");

  await page.locator("#editor-drop-file-picker").setInputFiles({
    buffer: WIDE_IMAGE_BUFFER,
    mimeType: "image/svg+xml",
    name: "wide.svg",
  });

  await page.getByRole("button", { name: "자르기" }).click();
  await expect(page.getByTestId("fabric-mode")).toHaveText("crop");

  const cropArea = page.getByTestId("fabric-crop-rect");
  const beforeCrop = await cropArea.boundingBox();
  if (!beforeCrop) throw new Error("Expected crop rect bounds before zoom.");

  // zoom 뒤에도 crop rect의 선택 표면은 canvas viewport 밖으로 밀려나지 않아야 한다.
  await wheelZoomAtViewportCenter(page, "in", { times: 2 });

  const afterCrop = await cropArea.boundingBox();
  if (!afterCrop) throw new Error("Expected crop rect bounds after zoom.");
  const canvas = page.getByTestId("fabric-editor-canvas");
  const viewportBounds = await canvas.boundingBox();
  if (!viewportBounds) throw new Error("Expected canvas viewport bounds.");
  expectRectInsideViewport(afterCrop, viewportBounds);

  // ratio overlay 와 crop action 버튼은 zoom 후에도 계속 visible 이어야 한다.
  await expect(page.getByRole("group", { name: "자르기 비율" })).toBeVisible();
  await expect(page.getByRole("button", { name: "자르기 적용" })).toBeVisible();
  await expect(
    page.getByRole("button", { name: "취소", exact: true }),
  ).toBeVisible();
});

test("자르기 적용 결과는 wheel zoom과 독립적이다", async ({ page }) => {
  // RM-081: (b) helper-spec 좌표 — webkit project에서 skip한다.
  // 사유: wheel zoom + crop canvas handle drag 조합이 WebKit pointer event hit-testing 차이로 실패한다. 후속: 위임 없음.
  test.skip(
    test.info().project.name === "webkit",
    "wheel zoom + crop drag 조합은 Desktop WebKit pointer event hit-testing 차이로 검증 불가",
  );
  // crop mode wheel zoom 은 viewport 표시 배율만 바꾸고 crop apply 결과인
  // decoded PNG size 에 영향을 주면 안 된다. baseline 과 동일 fixture · 동일
  // 초기 crop rect 에서 wheel zoom 만 차이 나는 두 시나리오의 export size 가
  // 정확히 일치하는지 비교해 회귀 보호한다.
  //
  // RM-024A 호환 메모: RM-024A 는 wheel zoom 이후 Crop 진입 직후 보이는
  // 초기 crop rect 위치/크기를 visible viewport 기준으로 보정한다. 이 보정이
  // 적용된 뒤에도 zoom 시나리오의 crop rect 는 baseline 과 동일한 편집 좌표계
  // rect 로 Apply 되어 같은 decoded PNG size 를 만들어야 한다. 즉 RM-024A 가
  // 보이게 하는 crop rect 와 RM-024 wheel zoom display transform 은 export
  // 좌표계를 오염시키지 않는다는 같은 계약 안에 있다. 두 시나리오 모두 ratio
  // 변경이나 crop rect drag 없이 진입 직후 즉시 Apply 하므로 "visible initial
  // crop rect → 즉시 Apply" 분기까지 함께 회귀 보호한다.
  await page.setViewportSize({ width: 900, height: 700 });
  await page.goto("/mock-parent");
  await expect(page.getByTestId("protocol-status")).toHaveText("ready");
  await page.getByTestId("command-update-image").click();

  const editorFrame = page.frameLocator('[data-testid="editor-frame"]');
  await expect(editorFrame.getByTestId("fabric-active-image")).toBeVisible();
  await editorFrame.getByRole("button", { name: "자르기" }).click();
  await expect(editorFrame.getByTestId("fabric-mode")).toHaveText("crop");
  await editorFrame.getByRole("button", { name: "자르기 적용" }).click();
  await expect(editorFrame.getByTestId("fabric-mode")).toHaveText("edit");
  const baselineMetadata = JSON.parse(
    (await editorFrame.getByTestId("current-image-metadata").textContent()) ??
      "{}",
  ) as { src: string };
  const baselineSize = await getPngDataUrlSize(page, baselineMetadata.src);

  await page.reload();
  await expect(page.getByTestId("protocol-status")).toHaveText("ready");
  await page.getByTestId("command-update-image").click();
  await expect(editorFrame.getByTestId("fabric-active-image")).toBeVisible();
  await editorFrame.getByRole("button", { name: "자르기" }).click();
  await expect(editorFrame.getByTestId("fabric-mode")).toHaveText("crop");

  // crop rect 자체는 건드리지 않고 viewport 표시 배율만 바꾼다.
  await wheelZoomAtViewportCenter(page, "in", {
    times: 2,
    frame: editorFrame,
  });

  await editorFrame.getByRole("button", { name: "자르기 적용" }).click();
  await expect(editorFrame.getByTestId("fabric-mode")).toHaveText("edit");
  const zoomedMetadata = JSON.parse(
    (await editorFrame.getByTestId("current-image-metadata").textContent()) ??
      "{}",
  ) as { src: string };
  const zoomedSize = await getPngDataUrlSize(page, zoomedMetadata.src);

  expect(zoomedSize).toEqual(baselineSize);
});

test("모의 parent Done export size는 wheel zoom과 독립적이다", async ({
  page,
}) => {
  // Done export size가 viewport 표시 배율과 독립이라는 RM-024 회귀를 PNG 픽셀로 본다.
  // preferred export 정책 도입 후 무변형 SVG fixture는 SVG-safe로 응답하므로,
  // bounds-preserving flip을 한 번 적용해 PNG fallback 경로를 명시적으로 만든다.
  // wheel zoom은 image transform을 건드리지 않으므로 SVG-safe 판정에는 영향이 없다.
  await page.setViewportSize({ width: 900, height: 700 });
  await page.goto("/mock-parent");
  await expect(page.getByTestId("protocol-status")).toHaveText("ready");
  await page.getByTestId("command-update-image").click();

  const editorFrame = page.frameLocator('[data-testid="editor-frame"]');
  await expect(editorFrame.getByTestId("fabric-active-image")).toBeVisible();
  await openRotatePanel(editorFrame);
  await editorFrame.getByRole("button", { name: "좌우 반전" }).click();
  await editorFrame
    .locator("header")
    .getByRole("button", { name: "완료", exact: true })
    .click();
  const baselineResult = await waitForLatestImageResult(page, "data:image/png");
  const baselineSize = await getPngDataUrlSize(page, baselineResult);

  // 같은 viewport에서 reload 후 wheel zoom in/out을 섞어도 export size는 baseline과 같아야 한다.
  await page.reload();
  await expect(page.getByTestId("protocol-status")).toHaveText("ready");
  await page.getByTestId("command-update-image").click();
  await expect(editorFrame.getByTestId("fabric-active-image")).toBeVisible();
  await openRotatePanel(editorFrame);
  await editorFrame.getByRole("button", { name: "좌우 반전" }).click();

  await wheelZoomAtViewportCenter(page, "in", {
    times: 2,
    frame: editorFrame,
  });
  await wheelZoomAtViewportCenter(page, "out", {
    times: 4,
    frame: editorFrame,
  });

  await editorFrame
    .locator("header")
    .getByRole("button", { name: "완료", exact: true })
    .click();
  // 페이지 reload 후 새 export가 들어올 때까지 대기. reload 직후 latest-image-result는
  // 비어 있다가 Done이 비동기 export 파이프라인을 거쳐 데이터를 채운다.
  const zoomedResult = await waitForLatestImageResult(page, "data:image/png");
  const zoomedSize = await getPngDataUrlSize(page, zoomedResult);

  expect(zoomedSize).toEqual(baselineSize);
});

test("직접 create는 wheel zoom 후 Crop 진입 시 crop rect를 viewport 안에 만든다", async ({
  page,
}) => {
  // RM-024A 회귀 보호: wheel zoom으로 이미지가 viewport보다 커진 상태에서
  // Crop 버튼을 누르면 기존 enterCropMode가 full image bounds 기준으로 초기
  // crop rect를 만들기 때문에 crop rect의 grabbable border가 viewport 밖에
  // 생길 수 있다. 이 테스트는 crop 진입 직후 crop rect가 canvas viewport와
  // image visible bounds 교집합 안에 들어와 있는지 단언한다.
  await page.goto("/create");

  await page.locator("#editor-drop-file-picker").setInputFiles({
    buffer: LARGE_IMAGE_BUFFER,
    mimeType: "image/svg+xml",
    name: "large.svg",
  });

  await expect(page.getByTestId("fabric-active-image")).toBeVisible();

  const canvas = page.getByTestId("fabric-editor-canvas");
  const image = page.getByTestId("fabric-active-image");
  await expect(canvas).toBeVisible();
  await expect(image).toBeVisible();

  // wheel zoom 직전 viewport와 image 기준 좌표를 기록한다. zoom 이후 image
  // probe가 viewport보다 충분히 커져야 RM-024A 시나리오가 성립한다.
  // contain fit 이미지가 viewport 폭을 넘을 때까지 화면 zoom control을
  // 최대 12회 누르며, 조건을 만족하면 즉시 멈춘다.
  await enlargeImageUntilItExceedsViewport(page);

  const viewportBounds = await canvas.boundingBox();
  if (!viewportBounds) throw new Error("Expected canvas viewport bounds.");
  const zoomedImageBounds = await image.boundingBox();
  if (!zoomedImageBounds) {
    throw new Error("Expected zoomed image bounds.");
  }
  // zoom 이후 image probe가 viewport보다 커서 visible image bounds가
  // viewport 안쪽 일부로 잘리는 RM-024A 시나리오인지 확인한다.
  expect(zoomedImageBounds.width).toBeGreaterThan(viewportBounds.width);

  // RM-024 계약: wheel zoom 자체는 image object scale/angle/flip을 건드리지
  // 않으므로 도메인 dirty 신호를 만들지 않아야 한다. crop 진입 전 시점에서
  // 한 번 단언해 zoom-only 단계의 dirty 회귀를 별도로 보호한다.
  await expect(page.locator('main[data-dirty="false"]')).toBeVisible();

  await page.getByRole("button", { name: "자르기" }).click();
  await expect(page.getByTestId("fabric-mode")).toHaveText("crop");

  const cropRect = page.getByTestId("fabric-crop-rect");
  await expect(cropRect).toBeVisible();
  const cropBounds = await cropRect.boundingBox();
  if (!cropBounds) throw new Error("Expected crop rect bounds after enter.");

  // RM-024A: viewport transform 기반 가시성 보정은 image object scale,
  // angle, flip을 건드리지 않으므로 crop 진입 직후에도 dirty 상태가 유지되지
  // 않아야 한다. wheel zoom 후 crop 진입이 도메인 dirty 신호를 만들지 않는지
  // 함께 단언해 RM-024 wheel zoom 회귀와 같은 계약 안에 있음을 보호한다.
  await expect(page.locator('main[data-dirty="false"]')).toBeVisible();

  // RM-024A 1차 기대치: crop rect와 control point가 canvas viewport 안에
  // 들어와야 사용자가 어느 테두리에서도 crop 영역을 잡고 조작할 수 있다.
  expectRectInsideViewport(cropBounds, viewportBounds);
  expectRectInsideViewportWithControlMargin(cropBounds, viewportBounds);

  // RM-024A 2차 기대치: crop rect 중심이 image visible 영역과 viewport의
  // 교집합 안에 있어야 한다. 교집합 자체가 없으면 fixture 환경 문제이므로
  // 별도로 단언해 회귀 원인을 분리한다.
  const visibleImageRect = intersectRects(zoomedImageBounds, viewportBounds);
  expect(visibleImageRect).not.toBeNull();
  if (!visibleImageRect) return;
  const cropCenter = {
    x: cropBounds.x + cropBounds.width / 2,
    y: cropBounds.y + cropBounds.height / 2,
  };
  expect(cropCenter.x).toBeGreaterThanOrEqual(visibleImageRect.x);
  expect(cropCenter.x).toBeLessThanOrEqual(
    visibleImageRect.x + visibleImageRect.width,
  );
  expect(cropCenter.y).toBeGreaterThanOrEqual(visibleImageRect.y);
  expect(cropCenter.y).toBeLessThanOrEqual(
    visibleImageRect.y + visibleImageRect.height,
  );
});

test("직접 create는 fixed ratio 상태에서도 zoom 후 crop rect를 viewport 안에 만든다", async ({
  page,
}) => {
  // RM-024A 회귀 보호: fixed crop ratio (예: 9:16) 가 선택된 상태에서 crop 을
  // 일단 취소하고 wheel zoom 으로 이미지를 viewport 보다 크게 키운 뒤 다시
  // Crop 에 진입했을 때, RM-024A 의 visible viewport 기반 초기 crop rect 가
  // ratio lock 을 깨지 않고 viewport 안에서 같은 비율 rect 를 만들어 주는지
  // 단언한다. ratio 선택은 selectedCropAspectRatioKey 로 reducer 에 보존되어
  // crop/canceled 이후에도 유지되므로 ratio 를 한 번만 고른 뒤 재진입한다.
  await page.goto("/create");

  await page.locator("#editor-drop-file-picker").setInputFiles({
    buffer: LARGE_IMAGE_BUFFER,
    mimeType: "image/svg+xml",
    name: "large.svg",
  });

  await expect(page.getByTestId("fabric-active-image")).toBeVisible();

  // 첫 crop 진입: 9:16 ratio 를 선택해 selectedCropAspectRatioKey 를 굳힌다.
  await page.getByRole("button", { name: "자르기" }).click();
  await expect(page.getByTestId("fabric-mode")).toHaveText("crop");
  await getCropRatioButton(page, "9:16").click();
  await expect(getCropRatioButton(page, "9:16")).toHaveAttribute(
    "aria-pressed",
    "true",
  );

  // crop 취소 후 edit 모드로 돌아간다. RM-023 단축키 Escape 는 BUTTON 포커스
  // 위에서는 의도적으로 가로채지 않으므로 ratio 버튼 클릭으로 포커스가 옮겨간
  // 직후에는 사용자도 화면의 Cancel crop 버튼을 누르게 된다. 같은 분기를
  // 그대로 따라가 cancel 후 ratio key 가 보존되는지 검증한다.
  await page.getByRole("button", { name: "취소", exact: true }).click();
  await expect(page.getByTestId("fabric-mode")).toHaveText("edit");

  const canvas = page.getByTestId("fabric-editor-canvas");
  const image = page.getByTestId("fabric-active-image");
  await expect(canvas).toBeVisible();
  await expect(image).toBeVisible();

  // visible viewport 기반 보정 시나리오를 만들기 위해 충분히 zoom in 한다.
  await wheelZoomAtViewportCenter(page, "in", { times: 16 });

  const zoomedViewportBounds = await canvas.boundingBox();
  if (!zoomedViewportBounds)
    throw new Error("Expected canvas viewport bounds.");
  const zoomedImageBounds = await image.boundingBox();
  if (!zoomedImageBounds) throw new Error("Expected zoomed image bounds.");
  expect(zoomedImageBounds.width).toBeGreaterThan(zoomedViewportBounds.width);

  // 재진입: ratio key 가 보존됐다는 가정 하에 9:16 button 이 그대로 pressed
  // 상태로 노출되어야 한다. 이 단언이 깨지면 fixed ratio 보존 가정이
  // 무너졌다는 신호이므로 본 테스트가 무엇을 검증하고 있는지 명확히 드러난다.
  await page.getByRole("button", { name: "자르기" }).click();
  await expect(page.getByTestId("fabric-mode")).toHaveText("crop");
  await expect(getCropRatioButton(page, "9:16")).toHaveAttribute(
    "aria-pressed",
    "true",
  );

  // 모바일 standalone shell은 crop 모드 진입 시 header/footer action 구성이
  // 달라질 수 있으므로, 실제 crop rect와 비교할 viewport는 진입 후 좌표로
  // 다시 읽는다. 이 테스트는 layout 고정이 아니라 현재 viewport 안쪽 생성
  // 계약을 검증한다.
  const viewportBounds = await canvas.boundingBox();
  if (!viewportBounds) throw new Error("Expected crop viewport bounds.");

  const cropRect = page.getByTestId("fabric-crop-rect");
  await expect(cropRect).toBeVisible();
  const cropBounds = await cropRect.boundingBox();
  if (!cropBounds) throw new Error("Expected crop rect bounds after re-enter.");

  // RM-024A 1차 기대치: fixed ratio 상태에서도 초기 crop rect와 control
  // point가 canvas viewport 안에 들어와야 사용자가 모든 테두리를 잡을 수 있다.
  expectRectInsideViewport(cropBounds, viewportBounds);
  expectRectInsideViewportWithControlMargin(cropBounds, viewportBounds);

  // RM-024A 2차 기대치: 보정된 초기 crop rect 가 9:16 ratio 를 유지한다.
  // 기존 portrait 회귀 테스트와 같은 0.02 epsilon 으로 부동소수점 오차를
  // 허용하면서도 ratio drift 가 들어오면 잡아낸다.
  expect(Math.abs(cropBounds.width / cropBounds.height - 9 / 16)).toBeLessThan(
    0.02,
  );
});

test("좁은 viewport에서도 zoom 후 Crop 진입 시 crop rect가 보인다", async ({
  page,
}) => {
  // RM-024A 회귀 보호: embedded iframe 에 준하는 좁은 viewport (모바일
  // portrait 폭) 에서도 wheel zoom 이후 Crop 에 진입하면 초기 crop rect 가
  // viewport 안에 보여야 한다. host-test 는 editor 내부에 crop 진입 public
  // command 를 노출하지 않아 host iframe 에서 직접 검증할 수 없으므로,
  // editor direct route 에 좁은 viewport 를 주입해 같은 계약을 검증한다.
  await page.setViewportSize({ width: 420, height: 700 });
  await page.goto("/create");

  await page.locator("#editor-drop-file-picker").setInputFiles({
    buffer: LARGE_IMAGE_BUFFER,
    mimeType: "image/svg+xml",
    name: "large.svg",
  });

  await expect(page.getByTestId("fabric-active-image")).toBeVisible();

  const canvas = page.getByTestId("fabric-editor-canvas");
  const image = page.getByTestId("fabric-active-image");
  await expect(canvas).toBeVisible();
  await expect(image).toBeVisible();

  // 좁은 viewport에서도 같은 helper가 화면 zoom control을 최대 12회 누르며
  // contain fit보다 큰 image probe를 만든다.
  await enlargeImageUntilItExceedsViewport(page);

  const viewportBounds = await canvas.boundingBox();
  if (!viewportBounds) throw new Error("Expected canvas viewport bounds.");
  const zoomedImageBounds = await image.boundingBox();
  if (!zoomedImageBounds) throw new Error("Expected zoomed image bounds.");
  expect(zoomedImageBounds.width).toBeGreaterThan(viewportBounds.width);

  await page.getByRole("button", { name: "자르기" }).click();
  await expect(page.getByTestId("fabric-mode")).toHaveText("crop");

  const cropRect = page.getByTestId("fabric-crop-rect");
  await expect(cropRect).toBeVisible();
  const cropBounds = await cropRect.boundingBox();
  if (!cropBounds) throw new Error("Expected crop rect bounds after enter.");

  // 좁은 viewport 에서도 RM-024A 의 visible viewport 기반 보정이 적용되어
  // crop rect와 control point 전체가 viewport 안에 들어와야 한다.
  expectRectInsideViewport(cropBounds, viewportBounds);
  expectRectInsideViewportWithControlMargin(cropBounds, viewportBounds);

  // 보이는 image 영역과 viewport 의 교집합 안에 crop rect 중심이 있는지도
  // 함께 확인해, 좁은 viewport 에서 image probe 일부가 잘렸을 때도 보정이
  // 잘 동작하는지 보호한다.
  const visibleImageRect = intersectRects(zoomedImageBounds, viewportBounds);
  expect(visibleImageRect).not.toBeNull();
  if (!visibleImageRect) return;
  const cropCenter = {
    x: cropBounds.x + cropBounds.width / 2,
    y: cropBounds.y + cropBounds.height / 2,
  };
  expect(cropCenter.x).toBeGreaterThanOrEqual(visibleImageRect.x);
  expect(cropCenter.x).toBeLessThanOrEqual(
    visibleImageRect.x + visibleImageRect.width,
  );
  expect(cropCenter.y).toBeGreaterThanOrEqual(visibleImageRect.y);
  expect(cropCenter.y).toBeLessThanOrEqual(
    visibleImageRect.y + visibleImageRect.height,
  );
});
