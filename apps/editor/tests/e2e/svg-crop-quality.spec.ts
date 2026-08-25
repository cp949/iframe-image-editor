/**
 * SVG fixture의 zoom-dependent crop 화질 회귀를 막는 게이트 spec이다.
 *
 * 사용자 시각 회귀 ("zoom 후 crop 결과가 깍두기처럼 보인다")는 zoom이 충분히
 * 크면 crop 결과 raster의 검은 detail이 사라지는 형태로 재현된다.
 * codiny.svg(intrinsic 91×114 + viewBox 91×114)가 zoom 24+에서 raster detail이
 * 0으로 떨어졌던 배경은 docs/svg-crop-regression-history.md에 보존되어 있다.
 *
 * 회귀가 fix된 후 같은 zoom에서 raster detail이 다시 사라지지 않도록 보호한다.
 * codiny.svg는 사용자 제공 승인 회귀 fixture로 `apps/editor/tests/e2e/fixtures/codiny.svg`에
 * 편입되어 있다. fixture가 부재하면 skip하지 않고 테스트가 실패하도록 둔다.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import {
  countPngDarkDetailPixels,
  wheelZoomAtViewportCenter,
} from "./helpers/editorCreate";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
// 사용자 제공 회귀 fixture는 editor e2e file-picker fixture 디렉터리에 둔다.
const CODINY_SVG_PATH = join(__dirname, "fixtures", "codiny.svg");

// raster의 dark detail이 완전히 사라지면 사용자 회귀 재현이다.
// zoom 16 baseline에서 5만 픽셀 이상이라 임계값 500은 매우 보수적이다.
const MIN_CODINY_DARK_DETAIL_PIXELS = 500;

test("codiny.svg는 zoom 16, zoom 24, zoom 32에서 모두 crop 결과 raster detail을 보존한다", async ({
  page,
}) => {
  const buffer = readFileSync(CODINY_SVG_PATH);
  for (const zoomTimes of [16, 24, 32] as const) {
    await page.goto("/create");
    // /create 초기 진입 시 파일 입구는 EditorShellSections의 drop zone input이다.
    await page.locator("#editor-drop-file-picker").setInputFiles({
      buffer,
      mimeType: "image/svg+xml",
      name: "codiny.svg",
    });
    await expect(page.getByTestId("fabric-active-image")).toBeVisible();
    await wheelZoomAtViewportCenter(page, "in", { times: zoomTimes });

    await page.getByRole("button", { name: "Crop" }).click();
    await expect(page.getByTestId("fabric-mode")).toHaveText("crop");
    await page.getByRole("button", { name: "Apply crop" }).click();
    await expect(page.getByTestId("fabric-mode")).toHaveText("edit");

    const metadataText =
      (await page.getByTestId("current-image-metadata").textContent()) ?? "{}";
    const metadata = JSON.parse(metadataText) as { src: string };
    const darkPixels = await countPngDarkDetailPixels(page, metadata.src);
    expect
      .soft(
        darkPixels,
        `zoom ${zoomTimes}회 후 codiny crop의 dark detail pixel이 임계값 미만이면 회귀 재현`,
      )
      .toBeGreaterThan(MIN_CODINY_DARK_DETAIL_PIXELS);
  }
});
