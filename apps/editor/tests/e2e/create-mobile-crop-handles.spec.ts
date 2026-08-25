/**
 * 모바일 viewport에서 crop handle visual ring과 hit 영역 분리 계약을 검증한다.
 */
import { expect, test } from "@playwright/test";
import {
  activateCropRectAndGetBox,
  enterMobileCropMode,
  getCropRatioButton,
  pointInsideHitOutsideRing,
  readCropOverlaySize,
  wheelZoomAtViewportCenter,
} from "./helpers/editorCreate";

test("모바일 viewport에서 corner handle 의 hit 영역 안쪽이지만 visual ring 밖에서 잡아도 corner resize 가 시작된다", async ({
  page,
}) => {
  // RM-026: cornerSize(36) > visual ring(지름 12) 분리 계약을 모바일 viewport
  // 기준 mouse drag 로 직접 검증한다. ring 바깥이지만 hit 영역 안쪽에서 잡아도
  // corner resize 가 동작해 width/height 모두 의미 있게 줄어들어야 한다.
  await enterMobileCropMode(page);

  const cropArea = page.getByTestId("fabric-crop-rect");
  const cropBefore = await activateCropRectAndGetBox(page);

  // 우하단(br) corner 중심에서 ring 바깥(>6px) 이지만 hit 영역 안쪽(<18px) 인
  // (-12, -12) 지점을 잡는다. 거리 √288 ≈ 16.97px.
  const cornerX = cropBefore.x + cropBefore.width;
  const cornerY = cropBefore.y + cropBefore.height;
  const grab = pointInsideHitOutsideRing(cornerX, cornerY, -12, -12);

  await page.mouse.move(grab.x, grab.y);
  await page.mouse.down();
  await page.mouse.move(grab.x - 30, grab.y - 30, { steps: 8 });
  await page.mouse.up();

  const cropAfter = await cropArea.boundingBox();
  if (!cropAfter) throw new Error("Expected resized crop bounds.");
  expect(cropBefore.width - cropAfter.width).toBeGreaterThanOrEqual(25);
  expect(cropBefore.height - cropAfter.height).toBeGreaterThanOrEqual(25);
});

test("모바일 viewport에서 edge handle 을 드래그하면 한 축만 resize 된다", async ({
  page,
}) => {
  // RM-026: edge(mr) handle 도 hit 영역이 모바일 친화적으로 커졌는지를
  // 검증한다. ring 밖이지만 hit 안쪽인 점에서 좌측으로 드래그하면 width 만
  // 줄고 height 는 거의 그대로여야 한다.
  await enterMobileCropMode(page);

  const cropArea = page.getByTestId("fabric-crop-rect");
  const cropBefore = await activateCropRectAndGetBox(page);

  // 우측 edge(mr) 중점에서 ring 바깥/hit 안쪽인 (-12, 0) 지점을 잡는다.
  const edgeX = cropBefore.x + cropBefore.width;
  const edgeY = cropBefore.y + cropBefore.height / 2;
  const grab = pointInsideHitOutsideRing(edgeX, edgeY, -12, 0);

  await page.mouse.move(grab.x, grab.y);
  await page.mouse.down();
  await page.mouse.move(grab.x - 40, grab.y, { steps: 8 });
  await page.mouse.up();

  const cropAfter = await cropArea.boundingBox();
  if (!cropAfter) throw new Error("Expected resized crop bounds.");
  expect(cropBefore.width - cropAfter.width).toBeGreaterThanOrEqual(25);
  // 한 축 resize 가 다른 축을 흔들지 않는지 확인.
  expect(Math.abs(cropAfter.height - cropBefore.height)).toBeLessThan(2);
});

test("모바일 viewport에서 1:1 ratio 가 잠긴 상태에서 corner drag 가 ratio lock 을 유지한다", async ({
  page,
}) => {
  // RM-026: fixed ratio 와 새 hit 영역이 함께 정상 동작하는지 검증한다.
  // 비대칭 mouse delta(-50, -10)를 줘도 결과 width/height 차이가 1px 미만이면
  // ratio lock 이 유지된 것이다.
  await enterMobileCropMode(page);
  await getCropRatioButton(page, "1:1").click();
  await expect(getCropRatioButton(page, "1:1")).toHaveAttribute(
    "aria-pressed",
    "true",
  );

  const cropArea = page.getByTestId("fabric-crop-rect");
  const cropBefore = await activateCropRectAndGetBox(page);

  const cornerX = cropBefore.x + cropBefore.width;
  const cornerY = cropBefore.y + cropBefore.height;
  const grab = pointInsideHitOutsideRing(cornerX, cornerY, -12, -12);

  await page.mouse.move(grab.x, grab.y);
  await page.mouse.down();
  // 비대칭 delta 를 줘도 1:1 lock 이 유지되는지 확인한다.
  await page.mouse.move(grab.x - 50, grab.y - 10, { steps: 8 });
  await page.mouse.up();

  const cropAfter = await cropArea.boundingBox();
  if (!cropAfter) throw new Error("Expected resized 1:1 crop bounds.");
  expect(cropAfter.width).toBeLessThan(cropBefore.width);
  expect(Math.abs(cropAfter.width - cropAfter.height)).toBeLessThan(3);
});

test("모바일 viewport에서 wheel zoom in 후에도 crop handle resize 가 동작하고 size overlay 가 갱신된다", async ({
  page,
}) => {
  // RM-026 + RM-024 + RM-025: wheel zoom 으로 viewport display transform 이
  // 바뀐 후에도 hit 영역이 Fabric 좌표계 기준으로 정상 동작하는지, 그리고
  // crop size overlay 가 drag 결과를 따라 갱신되는지를 함께 보호한다.
  await enterMobileCropMode(page);

  await wheelZoomAtViewportCenter(page, "in", { times: 2 });

  const cropArea = page.getByTestId("fabric-crop-rect");
  const overlay = page.getByTestId("fabric-crop-size-overlay");
  await expect(overlay).toBeVisible();
  const overlayBefore = (await overlay.textContent()) ?? "";
  const sizeBefore = await readCropOverlaySize(overlayBefore);

  const cropBefore = await activateCropRectAndGetBox(page);

  // zoom 후에도 우하단 corner 중심에서 ring 바깥/hit 안쪽인 (-12, -12) 지점이
  // 그대로 hit 영역으로 잡혀야 한다.
  const cornerX = cropBefore.x + cropBefore.width;
  const cornerY = cropBefore.y + cropBefore.height;
  const grab = pointInsideHitOutsideRing(cornerX, cornerY, -12, -12);

  await page.mouse.move(grab.x, grab.y);
  await page.mouse.down();
  await page.mouse.move(grab.x - 50, grab.y - 50, { steps: 8 });
  await page.mouse.up();

  const cropAfter = await cropArea.boundingBox();
  if (!cropAfter) throw new Error("Expected resized crop bounds after zoom.");
  expect(cropBefore.width - cropAfter.width).toBeGreaterThanOrEqual(25);
  expect(cropBefore.height - cropAfter.height).toBeGreaterThanOrEqual(25);

  const overlayAfter = (await overlay.textContent()) ?? "";
  expect(overlayAfter).not.toBe(overlayBefore);
  const sizeAfter = await readCropOverlaySize(overlayAfter);
  expect(sizeAfter.width).toBeLessThan(sizeBefore.width);
  expect(sizeAfter.height).toBeLessThan(sizeBefore.height);
});
