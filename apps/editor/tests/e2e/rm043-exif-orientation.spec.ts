/**
 * RM-043 EXIF orientation 정규화 흐름의 관찰 가능한 기준을 고정한다.
 *
 * orientation 6 EXIF가 들어 있는 JPEG fixture를 mock-parent에서 editor pipeline으로
 * 보내고, 다음 두 단계가 실제로 정규화된 방향으로 동작하는지 e2e가 잡는다.
 *
 *  1) load 직후 editor가 노출하는 current-image-metadata는 stored width/height가
 *     아니라 swap된 display width/height(80×120)를 보고해야 한다.
 *  2) requestImageResult export PNG의 metadata와 decoded 자연 크기가 같고,
 *     픽셀 위치 기준 빨강(우상), 파랑(우하), 검정(좌상)이 명확히 잡혀야 한다.
 *
 * fixture 구조: stored 120×80, 좌상 빨강, 우상 파랑, 좌하 검정. orientation 6
 * (90° 시계 방향 회전) 적용 후 display 좌표계 80×120에서 위치는 다음과 같이 옮겨간다.
 *   - 빨강 (stored col 0..39, row 0..39)  → display 우상 (xRatio≈0.83, yRatio≈0.17)
 *   - 파랑 (stored col 80..119, row 0..39) → display 우하 (xRatio≈0.83, yRatio≈0.83)
 *   - 검정 (stored col 0..39, row 40..79)  → display 좌상 (xRatio≈0.17, yRatio≈0.17)
 */
import { expect, test } from "@playwright/test";
import {
  expectDark,
  expectMostlyBlue,
  expectMostlyRed,
  getPngDataUrlSize,
  samplePngDataUrlPixel,
  waitForLatestImageResult,
} from "./helpers/editorCreate";

/**
 * mock-parent의 latest-image-result-metadata output JSON을 풀어 width/height/mimeType
 * shape으로 돌려준다. 다른 spec(rm042 등)도 동일 helper를 두고 있으므로 작은 inline
 * helper로 두고 helpers 모듈 표면을 굳이 더 늘리지 않는다.
 */
async function readImageResultMetadata(text: string | null): Promise<{
  width: number;
  height: number;
  mimeType: string;
}> {
  if (!text) throw new Error("Expected latest-image-result-metadata text.");
  const parsed = JSON.parse(text) as {
    width: number;
    height: number;
    mimeType: string;
  };
  return parsed;
}

/**
 * editor frame이 expose한 current-image-metadata JSON을 풀어 width/height/src를 돌려준다.
 * orientation 정규화 후 editor가 보고하는 "보이는" 크기를 검증할 때 사용한다.
 */
async function readCurrentImageMetadata(text: string | null): Promise<{
  width: number;
  height: number;
  src: string;
}> {
  if (!text) throw new Error("Expected current-image-metadata text.");
  return JSON.parse(text) as { width: number; height: number; src: string };
}

test("EXIF orientation 6 JPEG는 swap된 width/height로 editor에 로드된다", async ({
  page,
}) => {
  await page.goto("/mock-parent");
  await expect(page.getByTestId("protocol-status")).toHaveText("ready");

  await page.getByTestId("command-update-exif-orientation").click();
  const editorFrame = page.frameLocator('[data-testid="editor-frame"]');
  await expect(editorFrame.getByTestId("fabric-active-image")).toBeVisible();

  // current-image-metadata가 비어 있지 않게 채워질 때까지 polling 한다.
  // updateImage promise가 resolve되기 전에 textContent를 한 번만 읽으면 race가
  // 발생할 수 있어 길이 기반 polling으로 우회한다.
  await expect
    .poll(
      async () =>
        (
          (await editorFrame
            .getByTestId("current-image-metadata")
            .textContent()) ?? ""
        ).length,
    )
    .toBeGreaterThan(0);

  const metadataText = await editorFrame
    .getByTestId("current-image-metadata")
    .textContent();
  const metadata = await readCurrentImageMetadata(metadataText);

  // stored 120×80이지만 orientation 6 정규화로 80×120이 보고돼야 한다.
  expect(metadata.width).toBe(80);
  expect(metadata.height).toBe(120);
});

test("EXIF orientation 6 JPEG export 결과는 정규화된 픽셀 위치를 담는다", async ({
  page,
}) => {
  await page.goto("/mock-parent");
  await expect(page.getByTestId("protocol-status")).toHaveText("ready");

  await page.getByTestId("command-update-exif-orientation").click();
  const editorFrame = page.frameLocator('[data-testid="editor-frame"]');
  await expect(editorFrame.getByTestId("fabric-active-image")).toBeVisible();

  await page.getByTestId("command-request-result").click();
  // raster JPEG 입력은 vectorSource가 없어 preferred export가 항상 PNG로 응답한다.
  const dataUrl = await waitForLatestImageResult(page, "data:image/png");
  expect(dataUrl).toMatch(/^data:image\/png/);

  const metadataText = await page
    .getByTestId("latest-image-result-metadata")
    .textContent();
  const metadata = await readImageResultMetadata(metadataText);
  expect(metadata.mimeType).toBe("image/png");

  // export 결과의 metadata 크기와 PNG decoded 크기가 일치해야 한다.
  const decoded = await getPngDataUrlSize(page, dataUrl);
  expect(decoded.width).toBe(metadata.width);
  expect(decoded.height).toBe(metadata.height);

  // orientation 6 정규화가 적용되면 long edge가 height(세로)다. stored가
  // 120×80이라 가로 long edge처럼 보일 수 있어 이 단언이 회귀를 잡는다.
  expect(metadata.height).toBeGreaterThan(metadata.width);

  // 정규화 후 display 좌표계 기준 sampling. JPEG → PNG 재인코딩과 export 단계의
  // 보간이 섞여 있어 corner는 0.17/0.83 비율로 sampling 해 cell 내부 안전 지점을 짚는다.
  const topRight = await samplePngDataUrlPixel(page, dataUrl, 0.83, 0.17);
  expectMostlyRed(topRight);

  const bottomRight = await samplePngDataUrlPixel(page, dataUrl, 0.83, 0.83);
  expectMostlyBlue(bottomRight);

  const topLeft = await samplePngDataUrlPixel(page, dataUrl, 0.17, 0.17);
  expectDark(topLeft);
});
