/**
 * /create 라우트의 crop ratio, crop rect 조작, crop 적용 결과를 검증한다.
 */
import { expect, test } from "@playwright/test";
import {
  countPngNeutralDetailPixels,
  getCropRatioButton,
  getPngDataUrlSize,
  samplePngDataUrlPixel,
  WIDE_IMAGE_BUFFER,
  wheelZoomAtViewportCenter,
} from "./helpers/editorCreate";

test("자르기 모드의 비율 버튼은 접근 가능하고 화면 폭에 맞는 높이를 가진다", async ({
  page,
}) => {
  await page.goto("/create");

  await page.locator("#editor-drop-file-picker").setInputFiles({
    buffer: WIDE_IMAGE_BUFFER,
    mimeType: "image/svg+xml",
    name: "wide.svg",
  });

  await page.getByRole("button", { name: "자르기" }).click();
  await expect(page.getByTestId("fabric-mode")).toHaveText("crop");

  // overlay는 role="group" + accessible name="자르기 비율"로 노출된다.
  const overlay = page.getByRole("group", { name: "자르기 비율" });
  await expect(overlay).toBeVisible();

  // 680px 미만은 터치 대상 44px, 그 이상은 toolbar 버튼과 맞춘 38px이다.
  const isNarrow = (page.viewportSize()?.width ?? 0) < 680;

  // 기본 옵션이 모두 접근 가능한 button이어야 한다.
  const labels = ["자유", "3:4", "9:16", "1:1", "16:9", "4:3"] as const;
  for (const label of labels) {
    const button = getCropRatioButton(page, label);
    await expect(button).toBeVisible();
    const box = await button.boundingBox();
    if (!box)
      throw new Error(`crop ratio button ${label} bounding box missing`);
    expect(box.width).toBeGreaterThanOrEqual(38);
    expect(box.height).toBe(isNarrow ? 44 : 38);
  }

  // 초기 selected state: Free만 aria-pressed=true.
  await expect(getCropRatioButton(page, "자유")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  for (const label of ["3:4", "9:16", "1:1", "16:9", "4:3"] as const) {
    await expect(getCropRatioButton(page, label)).toHaveAttribute(
      "aria-pressed",
      "false",
    );
  }
});

test("직접 create는 portrait crop ratio를 선택하면 세로형 crop rect로 보정한다", async ({
  page,
}) => {
  await page.goto("/create");

  await page.locator("#editor-drop-file-picker").setInputFiles({
    buffer: WIDE_IMAGE_BUFFER,
    mimeType: "image/svg+xml",
    name: "wide.svg",
  });

  await page.getByRole("button", { name: "자르기" }).click();
  await getCropRatioButton(page, "9:16").click();
  await expect(getCropRatioButton(page, "9:16")).toHaveAttribute(
    "aria-pressed",
    "true",
  );

  const cropArea = page.getByTestId("fabric-crop-rect");
  const portraitBounds = await cropArea.boundingBox();
  if (!portraitBounds) {
    throw new Error("Expected portrait crop bounds.");
  }
  expect(portraitBounds.height).toBeGreaterThan(portraitBounds.width);
  expect(
    Math.abs(portraitBounds.width / portraitBounds.height - 9 / 16),
  ).toBeLessThan(0.02);
});

test("직접 create는 고정 비율 corner drag와 Free edge drag를 구분한다", async ({
  page,
}) => {
  // RM-081: (b) helper-spec 좌표 — webkit/mobile-webkit project에서 skip한다.
  // 사유: Fabric/crop canvas handle drag가 WebKit pointer event hit-testing 차이로 실패한다. 후속: 위임 없음.
  test.skip(
    ["webkit", "mobile-webkit"].includes(test.info().project.name),
    "crop canvas handle drag는 WebKit pointer event hit-testing 차이로 검증 불가",
  );
  await page.goto("/create");

  await page.locator("#editor-drop-file-picker").setInputFiles({
    buffer: WIDE_IMAGE_BUFFER,
    mimeType: "image/svg+xml",
    name: "wide.svg",
  });

  await page.getByRole("button", { name: "자르기" }).click();
  await getCropRatioButton(page, "1:1").click();
  await expect(getCropRatioButton(page, "1:1")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  const cropArea = page.getByTestId("fabric-crop-rect");
  const squareInitial = await cropArea.boundingBox();
  if (!squareInitial) throw new Error("Expected square crop bounds.");

  await page.mouse.move(
    squareInitial.x + squareInitial.width,
    squareInitial.y + squareInitial.height,
  );
  await page.mouse.down();
  await page.mouse.move(
    squareInitial.x + squareInitial.width - 40,
    squareInitial.y + squareInitial.height - 40,
  );
  await page.mouse.up();

  const squareBefore = await cropArea.boundingBox();
  if (!squareBefore) throw new Error("Expected shrunken square crop bounds.");
  expect(Math.abs(squareBefore.width - squareBefore.height)).toBeLessThan(2);

  await page.mouse.move(
    squareBefore.x + squareBefore.width,
    squareBefore.y + squareBefore.height,
  );
  await page.mouse.down();
  await page.mouse.move(
    squareBefore.x + squareBefore.width + 10,
    squareBefore.y + squareBefore.height + 25,
  );
  await page.mouse.up();

  const squareAfter = await cropArea.boundingBox();
  if (!squareAfter) throw new Error("Expected resized square crop bounds.");
  expect(Math.abs(squareAfter.width - squareAfter.height)).toBeLessThan(2);

  await getCropRatioButton(page, "자유").click();
  await expect(getCropRatioButton(page, "자유")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  const freeBefore = await cropArea.boundingBox();
  if (!freeBefore) throw new Error("Expected free crop bounds.");

  // `uniformScaling: true`는 corner drag에만 적용된다. Free handler가 실제로
  // ratio lock을 해제했는지는 오른쪽 edge를 수평으로 움직여 검증한다.
  await page.mouse.move(
    freeBefore.x + freeBefore.width,
    freeBefore.y + freeBefore.height / 2,
  );
  await page.mouse.down();
  await page.mouse.move(
    freeBefore.x + freeBefore.width + 80,
    freeBefore.y + freeBefore.height / 2,
  );
  await page.mouse.up();

  const freeAfter = await cropArea.boundingBox();
  if (!freeAfter) throw new Error("Expected resized free crop bounds.");
  expect(freeAfter.width - freeBefore.width).toBeGreaterThan(40);
  expect(Math.abs(freeAfter.height - freeBefore.height)).toBeLessThan(2);
  expect(Math.abs(freeAfter.width / freeAfter.height - 1)).toBeGreaterThan(0.1);
});

test("직접 create는 이미지를 축소한 뒤에도 crop을 적용할 수 있다", async ({
  page,
}) => {
  // RM-081: (b) helper-spec 좌표 — webkit/mobile-webkit project에서 skip한다.
  // 사유: Fabric image scale handle drag가 WebKit pointer event hit-testing 차이로 실패한다. 후속: 위임 없음.
  test.skip(
    ["webkit", "mobile-webkit"].includes(test.info().project.name),
    "Fabric image scale handle drag는 WebKit pointer event hit-testing 차이로 검증 불가",
  );
  await page.goto("/create");

  await page.locator("#editor-drop-file-picker").setInputFiles({
    buffer: WIDE_IMAGE_BUFFER,
    mimeType: "image/svg+xml",
    name: "wide.svg",
  });

  const fabricImage = page.getByTestId("fabric-active-image");
  const before = await fabricImage.boundingBox();
  if (!before) throw new Error("Expected active image bounds.");

  await page.mouse.move(before.x + before.width, before.y + before.height);
  await page.mouse.down();
  await page.mouse.move(
    before.x + before.width - 80,
    before.y + before.height - 40,
  );
  await page.mouse.up();

  const after = await fabricImage.boundingBox();
  if (!after) throw new Error("Expected scaled active image bounds.");
  expect(after.width).toBeLessThan(before.width);

  await page.getByRole("button", { name: "자르기" }).click();
  await expect(page.getByTestId("fabric-crop-rect")).toBeVisible();
  await page.getByRole("button", { name: "자르기 완료" }).click();
  await expect(page.getByTestId("fabric-mode")).toHaveText("edit");
});

test("직접 create는 이미지 bounds 밖 crop 영역을 투명 PNG로 만든다", async ({
  page,
}) => {
  // RM-081: (b) helper-spec 좌표 — webkit/mobile-webkit project에서 skip한다.
  // 사유: Fabric/crop canvas handle drag가 WebKit pointer event hit-testing 차이로 실패한다. 후속: 위임 없음.
  test.skip(
    ["webkit", "mobile-webkit"].includes(test.info().project.name),
    "crop canvas handle drag는 WebKit pointer event hit-testing 차이로 검증 불가",
  );
  await page.goto("/create");

  await page.locator("#editor-drop-file-picker").setInputFiles({
    buffer: WIDE_IMAGE_BUFFER,
    mimeType: "image/svg+xml",
    name: "wide.svg",
  });

  await page.getByRole("button", { name: "자르기" }).click();
  const cropArea = page.getByTestId("fabric-crop-rect");
  const imageArea = page.getByTestId("fabric-active-image");
  const cropInitial = await cropArea.boundingBox();
  const imageBefore = await imageArea.boundingBox();
  if (!cropInitial || !imageBefore)
    throw new Error("Expected crop and image bounds.");

  await page.mouse.move(
    cropInitial.x + cropInitial.width,
    cropInitial.y + cropInitial.height,
  );
  await page.mouse.down();
  await page.mouse.move(
    cropInitial.x + cropInitial.width - 60,
    cropInitial.y + cropInitial.height - 25,
  );
  await page.mouse.up();

  const cropBefore = await cropArea.boundingBox();
  if (!cropBefore) throw new Error("Expected shrunken crop bounds.");
  expect(cropBefore.width).toBeLessThan(imageBefore.width - 20);

  await page.mouse.move(
    cropBefore.x + cropBefore.width / 2,
    cropBefore.y + cropBefore.height / 2,
  );
  await page.mouse.down();
  await page.mouse.move(imageBefore.x + imageBefore.width + 120, cropBefore.y);
  await page.mouse.up();

  const cropAfter = await cropArea.boundingBox();
  if (!cropAfter) throw new Error("Expected moved crop bounds.");
  expect(cropAfter.x).toBeGreaterThan(cropBefore.x);
  expect(cropAfter.x + cropAfter.width).toBeGreaterThan(
    imageBefore.x + imageBefore.width + 40,
  );

  await page.getByRole("button", { name: "자르기 완료" }).click();
  await expect(page.getByTestId("fabric-mode")).toHaveText("edit");

  const metadata = JSON.parse(
    (await page.getByTestId("current-image-metadata").textContent()) ?? "{}",
  ) as { src: string; width: number; height: number };
  const rightEdge = await samplePngDataUrlPixel(page, metadata.src, 0.98, 0.5);
  expect(rightEdge.a).toBe(0);
});

test("모의 parent setCropAspectRatios는 active crop rect를 즉시 갱신한다", async ({
  page,
}) => {
  // RM-081: (b) helper-spec 좌표 — webkit/mobile-webkit project에서 skip한다.
  // 사유: Fabric/crop canvas handle drag가 WebKit pointer event hit-testing 차이로 실패한다. 후속: 위임 없음.
  test.skip(
    ["webkit", "mobile-webkit"].includes(test.info().project.name),
    "crop canvas handle drag는 WebKit pointer event hit-testing 차이로 검증 불가",
  );
  await page.goto("/mock-parent");
  await expect(page.getByTestId("protocol-status")).toHaveText("ready");
  await page.getByTestId("command-update-image").click();

  const editorFrame = page.frameLocator('[data-testid="editor-frame"]');
  await expect(editorFrame.getByTestId("fabric-editor-canvas")).toBeVisible();
  await editorFrame.getByRole("button", { name: "자르기" }).click();
  await expect(editorFrame.getByTestId("fabric-mode")).toHaveText("crop");

  // command 전 overlay에는 landscape/portrait 기본 목록 + Free가 표시된다.
  await expect(
    editorFrame.getByRole("button", { name: "1:1", exact: true }),
  ).toBeVisible();

  const cropArea = editorFrame.getByTestId("fabric-crop-rect");
  const before = await cropArea.boundingBox();
  if (!before) throw new Error("Expected crop rect before ratio command.");

  await page.getByTestId("command-set-ratios").click();
  // mock-parent payload의 첫 비율 `3:4`가 자동으로 선택된 상태로 갱신된다.
  await expect(
    editorFrame.getByRole("button", { name: "3:4", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");

  const after = await cropArea.boundingBox();
  if (!after) throw new Error("Expected crop rect after ratio command.");
  expect(Math.abs(after.width / after.height - 3 / 4)).toBeLessThan(0.02);
  expect(
    Math.abs(before.width - after.width) +
      Math.abs(before.height - after.height),
  ).toBeGreaterThan(4);
  // 비율을 지정하면 "자유" 선택지는 사라진다.
  await expect(editorFrame.getByTestId("crop-ratio-option-Free")).toHaveCount(
    0,
  );
});

test("모의 parent가 정사각형만 지정하면 자유 비율이 사라지고 해제하면 기본 비율이 돌아온다", async ({
  page,
}) => {
  await page.goto("/mock-parent");
  await expect(page.getByTestId("protocol-status")).toHaveText("ready");
  await page.getByTestId("command-update-image").click();

  const editorFrame = page.frameLocator('[data-testid="editor-frame"]');
  await expect(editorFrame.getByTestId("fabric-editor-canvas")).toBeVisible();
  await editorFrame.getByRole("button", { name: "자르기" }).click();
  await expect(editorFrame.getByTestId("fabric-mode")).toHaveText("crop");

  await page.getByTestId("command-set-square-ratio").click();
  const ratioButtons = editorFrame.locator(
    '[data-testid^="crop-ratio-option-"]',
  );
  await expect(ratioButtons).toHaveCount(1);
  await expect(
    editorFrame.getByTestId("crop-ratio-option-1:1"),
  ).toHaveAttribute("aria-pressed", "true");
  const square = await editorFrame
    .getByTestId("fabric-crop-rect")
    .boundingBox();
  if (!square) throw new Error("Expected crop rect after square command.");
  expect(Math.abs(square.width / square.height - 1)).toBeLessThan(0.02);

  // 빈 목록은 제한 해제다. 자유와 기본 비율 5개가 돌아오고 자유가 선택된다.
  await page.getByTestId("command-reset-ratios").click();
  await expect(ratioButtons).toHaveCount(6);
  await expect(
    editorFrame.getByTestId("crop-ratio-option-Free"),
  ).toHaveAttribute("aria-pressed", "true");
});

test("모의 parent setCropAspectRatios의 긴 목록은 iframe 폭 안에서 가로로 스크롤해 선택할 수 있다", async ({
  page,
}) => {
  // RM-081: (b) helper-spec 좌표 — webkit/mobile-webkit project에서 skip한다.
  // 사유: Fabric/crop canvas handle drag가 WebKit pointer event hit-testing 차이로 실패한다. 후속: 위임 없음.
  test.skip(
    ["webkit", "mobile-webkit"].includes(test.info().project.name),
    "crop canvas handle drag는 WebKit pointer event hit-testing 차이로 검증 불가",
  );
  await page.setViewportSize({ width: 420, height: 700 });
  await page.goto("/mock-parent");
  await expect(page.getByTestId("protocol-status")).toHaveText("ready");
  await page.getByTestId("command-update-image").click();

  const editorFrame = page.frameLocator('[data-testid="editor-frame"]');
  await expect(editorFrame.getByTestId("fabric-editor-canvas")).toBeVisible();
  await editorFrame.getByRole("button", { name: "자르기" }).click();
  await page.getByTestId("command-set-ratios").click();

  const overlay = editorFrame.getByTestId("crop-ratio-overlay");
  await expect(overlay).toBeVisible();
  const lastRatio = editorFrame.getByRole("button", {
    name: "Very wide custom crop",
    exact: true,
  });
  await expect(lastRatio).toBeVisible();

  const overlayBox = await overlay.boundingBox();
  const frameBox = await page.getByTestId("editor-frame").boundingBox();
  if (!overlayBox || !frameBox) {
    throw new Error("Expected overlay and iframe bounds.");
  }
  expect(overlayBox.x).toBeGreaterThanOrEqual(frameBox.x);
  expect(overlayBox.x + overlayBox.width).toBeLessThanOrEqual(
    frameBox.x + frameBox.width,
  );

  // 목록은 줄을 늘리지 않고 스크롤하므로, 마지막 항목도 끌어와 선택할 수 있어야 한다.
  await lastRatio.click();
  await expect(lastRatio).toHaveAttribute("aria-pressed", "true");
  const lastBox = await lastRatio.boundingBox();
  if (!lastBox) throw new Error("Expected last ratio bounds.");
  expect(lastBox.x).toBeGreaterThanOrEqual(frameBox.x);
  expect(lastBox.x + lastBox.width).toBeLessThanOrEqual(
    frameBox.x + frameBox.width,
  );
});

test("모의 parent Apply crop metadata는 디코드된 crop 이미지 size와 일치한다", async ({
  page,
}) => {
  // RM-081: (b) helper-spec 좌표 — webkit/mobile-webkit project에서 skip한다.
  // 사유: Fabric/crop canvas handle drag가 WebKit pointer event hit-testing 차이로 실패한다. 후속: 위임 없음.
  test.skip(
    ["webkit", "mobile-webkit"].includes(test.info().project.name),
    "crop canvas handle drag는 WebKit pointer event hit-testing 차이로 검증 불가",
  );
  await page.goto("/mock-parent");
  await expect(page.getByTestId("protocol-status")).toHaveText("ready");
  await page.getByTestId("command-update-image").click();

  const editorFrame = page.frameLocator('[data-testid="editor-frame"]');
  await expect(editorFrame.getByTestId("fabric-editor-canvas")).toBeVisible();
  await editorFrame.getByRole("button", { name: "자르기" }).click();
  const cropArea = editorFrame.getByTestId("fabric-crop-rect");
  const before = await cropArea.boundingBox();
  if (!before) throw new Error("Expected crop rect before resize.");

  await page.mouse.move(before.x + before.width, before.y + before.height);
  await page.mouse.down();
  await page.mouse.move(
    before.x + before.width - 37,
    before.y + before.height - 21,
  );
  await page.mouse.up();
  await editorFrame.getByRole("button", { name: "자르기 완료" }).click();
  await expect(editorFrame.getByTestId("fabric-mode")).toHaveText("edit");

  const metadata = JSON.parse(
    (await editorFrame.getByTestId("current-image-metadata").textContent()) ??
      "{}",
  ) as { src: string; width: number; height: number };
  const decoded = await getPngDataUrlSize(page, metadata.src);
  expect(metadata.width).toBe(decoded.width);
  expect(metadata.height).toBe(decoded.height);
});

test("모의 parent SVG zoom crop 결과는 적용 직후 화면 fit 크기보다 작아지지 않는다", async ({
  page,
}) => {
  await page.goto("/mock-parent");
  await expect(page.getByTestId("protocol-status")).toHaveText("ready");
  await page.getByTestId("command-update-image").click();

  const editorFrame = page.frameLocator('[data-testid="editor-frame"]');
  await expect(editorFrame.getByTestId("fabric-active-image")).toBeVisible();
  await wheelZoomAtViewportCenter(page, "in", {
    frame: editorFrame,
    times: 16,
  });

  await editorFrame.getByRole("button", { name: "자르기" }).click();
  await expect(editorFrame.getByTestId("fabric-mode")).toHaveText("crop");
  await editorFrame.getByRole("button", { name: "자르기 완료" }).click();
  await expect(editorFrame.getByTestId("fabric-mode")).toHaveText("edit");

  const metadata = JSON.parse(
    (await editorFrame.getByTestId("current-image-metadata").textContent()) ??
      "{}",
  ) as {
    src: string;
    width: number;
    height: number;
    vectorSource?: { kind: string; src: string } | null;
  };
  // partial crop 좌표 drift 회귀 fix 이후 active image 의 src 는 PNG 로 raster
  // 되지만, SVG vector 보존 의도는 vectorSource 에 그대로 살아 있다. export
  // 경로가 vectorSource 를 다시 raster 하므로 zoom 품질 의도가 깨지지 않는다.
  expect(
    metadata.src.startsWith("data:image/svg+xml") ||
      (metadata.vectorSource?.src.startsWith("data:image/svg+xml") ?? false),
  ).toBe(true);
  const decoded = await getPngDataUrlSize(page, metadata.src);
  const imageBox = await editorFrame
    .getByTestId("fabric-active-image")
    .boundingBox();
  if (!imageBox) throw new Error("Expected active image bounds after crop.");

  expect(decoded.width).toBe(metadata.width);
  expect(decoded.height).toBe(metadata.height);
  expect(decoded.width).toBeGreaterThanOrEqual(Math.floor(imageBox.width) - 1);
  expect(decoded.height).toBeGreaterThanOrEqual(
    Math.floor(imageBox.height) - 1,
  );
});

test("모의 parent의 고주파 SVG zoom crop 결과는 얇은 선 디테일을 보존한다", async ({
  page,
}) => {
  await page.goto("/mock-parent");
  await expect(page.getByTestId("protocol-status")).toHaveText("ready");
  await page.getByTestId("command-update-high-detail-svg").click();

  const editorFrame = page.frameLocator('[data-testid="editor-frame"]');
  await expect(editorFrame.getByTestId("fabric-editor-canvas")).toBeVisible();
  await wheelZoomAtViewportCenter(page, "in", {
    frame: editorFrame,
    times: 16,
  });

  await editorFrame.getByRole("button", { name: "자르기" }).click();
  await expect(editorFrame.getByTestId("fabric-mode")).toHaveText("crop");
  await editorFrame.getByRole("button", { name: "자르기 완료" }).click();
  await expect(editorFrame.getByTestId("fabric-mode")).toHaveText("edit");

  const metadata = JSON.parse(
    (await editorFrame.getByTestId("current-image-metadata").textContent()) ??
      "{}",
  ) as { src: string; width: number; height: number };
  const decoded = await getPngDataUrlSize(page, metadata.src);
  const detailPixels = await countPngNeutralDetailPixels(page, metadata.src);

  expect(decoded.width).toBe(metadata.width);
  expect(decoded.height).toBe(metadata.height);
  // high-detail fixture는 16회 zoom 뒤에도 crop 직후 현재 viewport fit보다
  // 작아지면 안 된다. mobile-webkit의 좁은 canvas는 346px이 정상이라 절대 450px
  // 값 대신 보이는 image bounds와의 보존 관계를 검증한다.
  const imageBox = await editorFrame
    .getByTestId("fabric-active-image")
    .boundingBox();
  if (!imageBox) throw new Error("Expected active image bounds after crop.");
  expect(decoded.width).toBeGreaterThanOrEqual(Math.floor(imageBox.width) - 1);
  expect(decoded.height).toBeGreaterThanOrEqual(
    Math.floor(imageBox.height) - 1,
  );
  // Chromium은 원색에 가까운 검정을, WebKit은 같은 stroke를 anti-aliasing된
  // 중성 회색으로 rasterize한다. 색 자체가 아니라 1,500개 이상 선 detail이
  // 남는지를 확인해 browser renderer 차이와 실제 detail 소실을 분리한다.
  expect(detailPixels).toBeGreaterThan(1500);
});
