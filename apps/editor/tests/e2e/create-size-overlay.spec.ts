/**
 * /create 라우트의 image size overlay와 crop size overlay 표시 계약을 검증한다.
 */
import { expect, test } from "@playwright/test";
import {
  getCropRatioButton,
  getPngDataUrlSize,
  readCropOverlaySize,
  WIDE_IMAGE_BUFFER,
  wheelZoomAtViewportCenter,
  openRotatePanel,
} from "./helpers/editorCreate";

test("직접 create는 edit 모드에서 image size overlay에 image bounds 크기를 표시한다", async ({
  page,
}) => {
  // RM-025: WIDE_IMAGE_BUFFER(200x100 SVG)를 로드하면 overlay가 같은 정수
  // 크기를 표시해야 한다. 표시값은 viewport CSS pixel이 아니라 fabric
  // bounds 정수화 결과이므로 fixture 자연 크기와 정확히 일치한다.
  await page.goto("/create");

  await page.locator("#editor-drop-file-picker").setInputFiles({
    buffer: WIDE_IMAGE_BUFFER,
    mimeType: "image/svg+xml",
    name: "wide.svg",
  });

  await expect(page.getByTestId("fabric-active-image")).toBeVisible();
  const overlay = page.getByTestId("fabric-image-size-overlay");
  await expect(overlay).toBeVisible();
  await expect(overlay).toHaveText("200 × 100");
});

test("직접 create는 wheel zoom 후에도 image size overlay 값을 유지한다", async ({
  page,
}) => {
  // RM-025 핵심 계약: wheel zoom은 viewport display transform만 바꾸고
  // image object bounds를 건드리지 않으므로 overlay 표시값도 변하지 않는다.
  await page.goto("/create");

  await page.locator("#editor-drop-file-picker").setInputFiles({
    buffer: WIDE_IMAGE_BUFFER,
    mimeType: "image/svg+xml",
    name: "wide.svg",
  });

  await expect(page.getByTestId("fabric-active-image")).toBeVisible();
  const overlay = page.getByTestId("fabric-image-size-overlay");
  await expect(overlay).toHaveText("200 × 100");

  await wheelZoomAtViewportCenter(page, "in", { times: 4 });
  await expect(overlay).toHaveText("200 × 100");

  await wheelZoomAtViewportCenter(page, "out", { times: 8 });
  await expect(overlay).toHaveText("200 × 100");
});

test("직접 create는 viewport resize 후에도 image size overlay 값을 유지한다", async ({
  page,
}) => {
  // viewport resize는 contain fit display transform만 다시 계산하므로
  // image object bounds가 그대로다. overlay 값도 동일하게 유지되어야 한다.
  await page.setViewportSize({ width: 900, height: 700 });
  await page.goto("/create");

  await page.locator("#editor-drop-file-picker").setInputFiles({
    buffer: WIDE_IMAGE_BUFFER,
    mimeType: "image/svg+xml",
    name: "wide.svg",
  });

  await expect(page.getByTestId("fabric-active-image")).toBeVisible();
  const overlay = page.getByTestId("fabric-image-size-overlay");
  await expect(overlay).toHaveText("200 × 100");

  await page.setViewportSize({ width: 420, height: 700 });
  await expect(overlay).toHaveText("200 × 100");
});

test("직접 create는 active image rotate 후 image size overlay가 회전된 bounds로 갱신된다", async ({
  page,
}) => {
  // 200x100 fixture를 90도 회전하면 fabric `getBoundingRect()` 결과가
  // (대략) 100x200 이 되어야 하고 overlay 값이 그에 맞춰 갱신된다.
  await page.goto("/create");

  await page.locator("#editor-drop-file-picker").setInputFiles({
    buffer: WIDE_IMAGE_BUFFER,
    mimeType: "image/svg+xml",
    name: "wide.svg",
  });

  await expect(page.getByTestId("fabric-active-image")).toBeVisible();
  const overlay = page.getByTestId("fabric-image-size-overlay");
  await expect(overlay).toHaveText("200 × 100");

  // toolbar의 Rotate right 버튼은 90도 회전을 보장하는 결정적 조작이다.
  await openRotatePanel(page);
  await page.getByRole("button", { name: "오른쪽으로 회전" }).click();
  await expect(overlay).toHaveText("100 × 200");
});

test("직접 create는 image scale 후 image size overlay가 갱신된다", async ({
  page,
}) => {
  // RM-081: (b) helper-spec 좌표 — webkit/mobile-webkit project에서 skip한다.
  // 사유: Fabric image scale handle drag가 WebKit pointer event hit-testing 차이로 실패한다. 후속: 위임 없음.
  test.skip(
    ["webkit", "mobile-webkit"].includes(test.info().project.name),
    "Fabric image scale handle drag는 WebKit pointer event hit-testing 차이로 검증 불가",
  );
  // Fabric handle drag로 image를 비균등 scale하면 bounds도 같이 늘어나
  // overlay 값이 초기값과 달라야 한다. 정확한 픽셀값은 viewport/scale 입력에
  // 따라 흔들리므로 "초기 200 × 100과 다르다"만 단언해 회귀를 보호한다.
  await page.goto("/create");

  await page.locator("#editor-drop-file-picker").setInputFiles({
    buffer: WIDE_IMAGE_BUFFER,
    mimeType: "image/svg+xml",
    name: "wide.svg",
  });

  await expect(page.getByTestId("fabric-active-image")).toBeVisible();
  const overlay = page.getByTestId("fabric-image-size-overlay");
  await expect(overlay).toHaveText("200 × 100");

  const image = page.getByTestId("fabric-active-image");
  const before = await image.boundingBox();
  if (!before) throw new Error("Expected active image bounds.");

  // 우측 가운데 handle 을 바깥으로 끌어 비균등 scale을 만든다.
  await page.mouse.move(before.x + before.width, before.y + before.height / 2);
  await page.mouse.down();
  await page.mouse.move(
    before.x + before.width + 120,
    before.y + before.height / 2,
  );
  await page.mouse.up();

  await expect(overlay).not.toHaveText("200 × 100");
});

test("image size overlay는 canvas pointer 조작을 가로채지 않는다", async ({
  page,
}) => {
  // overlay에 `pointer-events: none` 이 적용되어 canvas/toolbar 조작을
  // 가로채지 않는지 computed style 로 직접 확인한다.
  await page.goto("/create");

  await page.locator("#editor-drop-file-picker").setInputFiles({
    buffer: WIDE_IMAGE_BUFFER,
    mimeType: "image/svg+xml",
    name: "wide.svg",
  });

  await expect(page.getByTestId("fabric-active-image")).toBeVisible();
  const overlay = page.getByTestId("fabric-image-size-overlay");
  await expect(overlay).toBeVisible();

  const pointerEvents = await overlay.evaluate(
    (element) => window.getComputedStyle(element).pointerEvents,
  );
  expect(pointerEvents).toBe("none");
});

test("직접 create는 crop 모드 진입 시 crop size overlay에 결과 크기를 표시한다", async ({
  page,
}) => {
  // RM-025: crop 모드에서만 crop size overlay 가 보이고, 표시값은 fabric
  // bounds 정수화 결과이므로 자릿수 텍스트가 비어 있지 않아야 한다.
  // 정확한 초기 크기는 viewport contain fit과 RM-024A initial bounds에 따라
  // 흔들리므로 "W × H" 형태인지만 단언하고, 정확한 metadata 일치는 별도
  // Apply crop 테스트에서 검증한다.
  await page.goto("/create");

  await page.locator("#editor-drop-file-picker").setInputFiles({
    buffer: WIDE_IMAGE_BUFFER,
    mimeType: "image/svg+xml",
    name: "wide.svg",
  });

  await expect(page.getByTestId("fabric-active-image")).toBeVisible();
  await page.getByRole("button", { name: "자르기" }).click();
  await expect(page.getByTestId("fabric-mode")).toHaveText("crop");

  const overlay = page.getByTestId("fabric-crop-size-overlay");
  await expect(overlay).toBeVisible();
  await expect(overlay).toHaveText(/^\d+\s*×\s*\d+$/);
});

test("직접 create는 crop size overlay를 crop rect 상단 근처에 표시한다", async ({
  page,
}) => {
  // RM-025 UX 계약: crop 결과 크기는 사용자가 조작 중인 crop rect 근처에서
  // 보여야 시선 이동이 적다. 좌우는 rect 중심에 맞추고, 세로 위치는 rect
  // 상단 바로 위 또는 위쪽 공간이 부족할 때 rect 안쪽 상단에 둔다.
  await page.goto("/create");

  await page.locator("#editor-drop-file-picker").setInputFiles({
    buffer: WIDE_IMAGE_BUFFER,
    mimeType: "image/svg+xml",
    name: "wide.svg",
  });

  await expect(page.getByTestId("fabric-active-image")).toBeVisible();
  await page.getByRole("button", { name: "자르기" }).click();

  const cropRect = page.getByTestId("fabric-crop-rect");
  const overlay = page.getByTestId("fabric-crop-size-overlay");
  await expect(overlay).toBeVisible();

  const cropBox = await cropRect.boundingBox();
  const overlayBox = await overlay.boundingBox();
  if (!cropBox || !overlayBox) {
    throw new Error("Expected crop rect and size overlay bounds.");
  }

  const cropCenterX = cropBox.x + cropBox.width / 2;
  const overlayCenterX = overlayBox.x + overlayBox.width / 2;
  expect(Math.abs(overlayCenterX - cropCenterX)).toBeLessThanOrEqual(12);

  const overlayBottom = overlayBox.y + overlayBox.height;
  const isAboveCropRect = overlayBottom <= cropBox.y + 2;
  const isInsideCropRectTop =
    overlayBox.y >= cropBox.y &&
    overlayBox.y <= cropBox.y + Math.min(40, cropBox.height);
  expect(isAboveCropRect || isInsideCropRectTop).toBe(true);
});

test("직접 create는 crop rect resize 후 crop size overlay 값이 갱신된다", async ({
  page,
}) => {
  // crop rect 핸들을 드래그해 크기를 줄이면 overlay 표시값도 즉시 줄어들어야
  // 한다. 정확한 픽셀값은 viewport에 따라 흔들리므로 width/height 가 모두
  // 초기값보다 작아졌는지로 검증한다.
  await page.goto("/create");

  await page.locator("#editor-drop-file-picker").setInputFiles({
    buffer: WIDE_IMAGE_BUFFER,
    mimeType: "image/svg+xml",
    name: "wide.svg",
  });

  await expect(page.getByTestId("fabric-active-image")).toBeVisible();
  await page.getByRole("button", { name: "자르기" }).click();

  const overlay = page.getByTestId("fabric-crop-size-overlay");
  await expect(overlay).toBeVisible();
  const beforeText = (await overlay.textContent()) ?? "";
  const before = await readCropOverlaySize(beforeText);

  const cropRect = page.getByTestId("fabric-crop-rect");
  const cropBox = await cropRect.boundingBox();
  if (!cropBox) throw new Error("Expected crop rect bounds.");

  // 우하단 코너 핸들을 좌상단으로 끌어 width/height 모두 줄인다.
  await page.mouse.move(cropBox.x + cropBox.width, cropBox.y + cropBox.height);
  await page.mouse.down();
  await page.mouse.move(
    cropBox.x + cropBox.width - 60,
    cropBox.y + cropBox.height - 30,
  );
  await page.mouse.up();

  const afterText = (await overlay.textContent()) ?? "";
  const after = await readCropOverlaySize(afterText);
  expect(after.width).toBeLessThan(before.width);
  expect(after.height).toBeLessThan(before.height);
});

test("직접 create는 crop ratio 변경 후 crop size overlay 값이 갱신된다", async ({
  page,
}) => {
  // Free 비율로 시작한 crop rect 에서 1:1 ratio button 을 누르면 width/height
  // 가 같아져 overlay 표시값도 정사각형으로 바뀐다. 초기값과 텍스트가
  // 달라졌는지 + width === height 를 모두 단언해 회귀를 좁힌다.
  await page.goto("/create");

  await page.locator("#editor-drop-file-picker").setInputFiles({
    buffer: WIDE_IMAGE_BUFFER,
    mimeType: "image/svg+xml",
    name: "wide.svg",
  });

  await expect(page.getByTestId("fabric-active-image")).toBeVisible();
  await page.getByRole("button", { name: "자르기" }).click();

  const overlay = page.getByTestId("fabric-crop-size-overlay");
  await expect(overlay).toBeVisible();
  const beforeText = (await overlay.textContent()) ?? "";

  await getCropRatioButton(page, "1:1").click();
  await expect(getCropRatioButton(page, "1:1")).toHaveAttribute(
    "aria-pressed",
    "true",
  );

  await expect(overlay).not.toHaveText(beforeText);
  const after = await readCropOverlaySize((await overlay.textContent()) ?? "");
  // 1:1 lock 후 정수 반올림 차이는 ±1px 이내로 허용한다.
  expect(Math.abs(after.width - after.height)).toBeLessThanOrEqual(1);
});

test("직접 create는 crop 모드 wheel zoom에서 화면 crop 영역을 유지하고 output crop 크기를 재계산한다", async ({
  page,
}) => {
  // 6469adf 이후 wheel zoom은 crop rect의 CSS 화면 위치/크기를 보존하도록
  // fabric 좌표계 width/height를 1/zoom으로 재계산한다. 따라서 overlay의
  // output crop 크기는 바뀌되, 사용자가 보는 crop 영역은 고정돼야 한다.
  await page.goto("/create");

  await page.locator("#editor-drop-file-picker").setInputFiles({
    buffer: WIDE_IMAGE_BUFFER,
    mimeType: "image/svg+xml",
    name: "wide.svg",
  });

  await expect(page.getByTestId("fabric-active-image")).toBeVisible();
  await page.getByRole("button", { name: "자르기" }).click();

  const overlay = page.getByTestId("fabric-crop-size-overlay");
  await expect(overlay).toBeVisible();
  await expect(overlay).toHaveText("200 × 100");
  const cropRect = page.getByTestId("fabric-crop-rect");
  const baselineBox = await cropRect.boundingBox();
  if (!baselineBox) throw new Error("Expected initial crop rect bounds.");

  await wheelZoomAtViewportCenter(page, "in", { times: 4 });
  const zoomedInOverlay = await readCropOverlaySize(
    (await overlay.textContent()) ?? "",
  );
  // zoom 후에도 화면 crop 영역은 유지하지만 output 좌표계는 1/zoom으로
  // 재계산된다. exp 구현식을 복제하지 않고 fixture의 2:1 관계만 사용한다.
  expect(
    Math.abs(zoomedInOverlay.width / zoomedInOverlay.height - 2),
  ).toBeLessThan(0.02);
  expect(zoomedInOverlay.width).toBeLessThan(200);
  const zoomedInBox = await cropRect.boundingBox();
  if (!zoomedInBox) throw new Error("Expected zoomed-in crop rect bounds.");
  // CSS 중심은 wheel 기준점 보정 뒤 유지된다. probe는 Fabric의
  // getBoundingRect() outer stroke를 포함하므로 너비/높이는 최대 4.9375px
  // 반올림 차이가 날 수 있다. 5px 이내의 outer-box 차이는 동일한 화면 crop이다.
  const baselineCenter = {
    x: baselineBox.x + baselineBox.width / 2,
    y: baselineBox.y + baselineBox.height / 2,
  };
  const zoomedInCenter = {
    x: zoomedInBox.x + zoomedInBox.width / 2,
    y: zoomedInBox.y + zoomedInBox.height / 2,
  };
  expect(Math.abs(zoomedInCenter.x - baselineCenter.x)).toBeLessThanOrEqual(2);
  expect(Math.abs(zoomedInCenter.y - baselineCenter.y)).toBeLessThanOrEqual(2);
  expect(Math.abs(zoomedInBox.width - baselineBox.width)).toBeLessThanOrEqual(
    5,
  );
  expect(Math.abs(zoomedInBox.height - baselineBox.height)).toBeLessThanOrEqual(
    5,
  );

  await wheelZoomAtViewportCenter(page, "out", { times: 8 });
  const zoomedOutOverlay = await readCropOverlaySize(
    (await overlay.textContent()) ?? "",
  );
  expect(
    Math.abs(zoomedOutOverlay.width / zoomedOutOverlay.height - 2),
  ).toBeLessThan(0.02);
  expect(zoomedOutOverlay.width).toBeGreaterThan(zoomedInOverlay.width);
  const zoomedOutBox = await cropRect.boundingBox();
  if (!zoomedOutBox) throw new Error("Expected zoomed-out crop rect bounds.");
  const zoomedOutCenter = {
    x: zoomedOutBox.x + zoomedOutBox.width / 2,
    y: zoomedOutBox.y + zoomedOutBox.height / 2,
  };
  expect(Math.abs(zoomedOutCenter.x - baselineCenter.x)).toBeLessThanOrEqual(2);
  expect(Math.abs(zoomedOutCenter.y - baselineCenter.y)).toBeLessThanOrEqual(2);
  expect(Math.abs(zoomedOutBox.width - baselineBox.width)).toBeLessThanOrEqual(
    5,
  );
  expect(
    Math.abs(zoomedOutBox.height - baselineBox.height),
  ).toBeLessThanOrEqual(5);
});

test("모의 parent Apply crop은 raw crop 영역을 viewport outputScale PNG로 만든다", async ({
  page,
}) => {
  // 320×180 fixture는 crop 진입 직후 contain viewport 안에 전부 들어간다.
  // 따라서 overlay는 raw fixture 영역과 같고, crop rect의 CSS 종횡비도 16:9를
  // 유지해야 한다. handle drag 좌표에 의존하지 않아 네 project에서 같다.
  await page.goto("/mock-parent");
  await expect(page.getByTestId("protocol-status")).toHaveText("ready");
  await page.getByTestId("command-update-image").click();

  const editorFrame = page.frameLocator('[data-testid="editor-frame"]');
  await expect(editorFrame.getByTestId("fabric-active-image")).toBeVisible();
  await editorFrame.getByRole("button", { name: "자르기" }).click();

  const overlay = editorFrame.getByTestId("fabric-crop-size-overlay");
  await expect(overlay).toBeVisible();
  await expect(overlay).toHaveText("320 × 180");
  const rawOverlay = await readCropOverlaySize(
    (await overlay.textContent()) ?? "",
  );
  const cropBox = await editorFrame
    .getByTestId("fabric-crop-rect")
    .boundingBox();
  if (!cropBox) throw new Error("Expected crop rect before apply.");
  expect(Math.abs(cropBox.width / cropBox.height - 16 / 9)).toBeLessThan(0.03);

  await editorFrame.getByRole("button", { name: "자르기 적용" }).click();
  await expect(editorFrame.getByTestId("fabric-mode")).toHaveText("edit");

  const metadata = JSON.parse(
    (await editorFrame.getByTestId("current-image-metadata").textContent()) ??
      "{}",
  ) as { src: string; width: number; height: number };
  const decoded = await getPngDataUrlSize(page, metadata.src);

  // overlay는 raw crop 좌표, metadata/PNG는 viewport outputScale 좌표다.
  // 두 출력은 같은 16:9 영역을 유지한다. CSS crop rect에서 decoded output으로
  // 갈 때 width/height에 같은 outputScale이 적용되어야 한다.
  expect({ width: metadata.width, height: metadata.height }).toEqual(decoded);
  expect(Math.abs(metadata.width / metadata.height - 16 / 9)).toBeLessThan(
    0.01,
  );
  // full-fixture crop에서는 raw overlay가 fixture intrinsic region과 같아야 한다.
  // CSS probe는 border stroke를 포함하므로 outputScale의 절대값 대신 두 축의
  // 동일 비율만 비교한다.
  expect(rawOverlay).toEqual({
    width: 320,
    height: 180,
  });
  const widthScale = metadata.width / cropBox.width;
  const heightScale = metadata.height / cropBox.height;
  expect(Math.abs(widthScale - heightScale)).toBeLessThan(0.02);
});

test("crop size overlay와 image size overlay는 모드별로 한쪽만 노출된다", async ({
  page,
}) => {
  // 두 overlay 가 같은 viewport에 동시에 보이지 않도록 mode gating 이 정확히
  // 동작하는지 보호한다. edit 모드에서는 image overlay만, crop 모드에서는
  // crop overlay만 visible 이어야 한다.
  await page.goto("/create");

  await page.locator("#editor-drop-file-picker").setInputFiles({
    buffer: WIDE_IMAGE_BUFFER,
    mimeType: "image/svg+xml",
    name: "wide.svg",
  });

  await expect(page.getByTestId("fabric-active-image")).toBeVisible();
  await expect(page.getByTestId("fabric-image-size-overlay")).toBeVisible();
  await expect(page.getByTestId("fabric-crop-size-overlay")).toHaveCount(0);

  await page.getByRole("button", { name: "자르기" }).click();
  await expect(page.getByTestId("fabric-mode")).toHaveText("crop");
  await expect(page.getByTestId("fabric-crop-size-overlay")).toBeVisible();
  await expect(page.getByTestId("fabric-image-size-overlay")).toHaveCount(0);
});

test("crop size overlay는 canvas pointer 조작을 가로채지 않는다", async ({
  page,
}) => {
  // overlay 에 `pointer-events: none` 이 적용되어 crop rect drag 나 ratio
  // overlay 클릭을 방해하지 않는지 computed style 로 직접 확인한다.
  await page.goto("/create");

  await page.locator("#editor-drop-file-picker").setInputFiles({
    buffer: WIDE_IMAGE_BUFFER,
    mimeType: "image/svg+xml",
    name: "wide.svg",
  });

  await expect(page.getByTestId("fabric-active-image")).toBeVisible();
  await page.getByRole("button", { name: "자르기" }).click();

  const overlay = page.getByTestId("fabric-crop-size-overlay");
  await expect(overlay).toBeVisible();
  const pointerEvents = await overlay.evaluate(
    (element) => window.getComputedStyle(element).pointerEvents,
  );
  expect(pointerEvents).toBe("none");
});
