/**
 * 키보드만으로 자르기를 마치는 흐름을 실제 canvas에서 검증한다.
 * focus 이동, 크기 조절, 이미지 경계, Enter 적용과 Escape 취소를 확인한다.
 * SVG는 자른 뒤 크기가 다시 계산되므로, overlay 값과 비교할 수 있게 PNG를 쓴다.
 */
import { expect, type Page, test } from "@playwright/test";

/**
 * 브라우저 canvas로 200×100 PNG를 만든다.
 */
async function createPngBuffer(page: Page): Promise<Buffer> {
  const dataUrl = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 200;
    canvas.height = 100;
    canvas.getContext("2d")?.fillRect(0, 0, 200, 100);
    return canvas.toDataURL("image/png");
  });
  return Buffer.from(dataUrl.split(",")[1] ?? "", "base64");
}

/**
 * standalone editor에 이미지를 올리고 키보드로 crop 모드에 들어간다.
 */
async function enterCropByKeyboard(page: Page) {
  await page.goto("/create");
  await page.locator("#editor-drop-file-picker").setInputFiles({
    buffer: await createPngBuffer(page),
    mimeType: "image/png",
    name: "wide.png",
  });
  await expect(page.getByTestId("fabric-active-image")).toBeVisible();
  await page.getByRole("button", { name: "자르기", exact: true }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("crop-keyboard-area")).toBeFocused();
}

/**
 * crop 결과 크기 overlay의 "W × H" 문자열을 숫자로 읽는다.
 */
async function readCropSize(page: Page) {
  const text = await page.getByTestId("fabric-crop-size-overlay").textContent();
  const [width = 0, height = 0] = (text ?? "").split("×").map(Number);
  return { width, height };
}

test("키보드만으로 자르기 크기를 줄이고 Enter로 적용한다", async ({ page }) => {
  await enterCropByKeyboard(page);
  const before = await readCropSize(page);

  await page.keyboard.press("Shift+ArrowLeft");
  await page.keyboard.press("Shift+ArrowLeft");
  await page.keyboard.press("Shift+ArrowUp");

  await expect
    .poll(() => readCropSize(page))
    .toEqual({ width: before.width - 2, height: before.height - 1 });
  await expect(
    page.getByRole("status").filter({ hasText: "너비" }),
  ).toContainText(`너비 ${before.width - 2}, 높이 ${before.height - 1}`);

  await page.keyboard.press("Enter");

  await expect(page.getByTestId("crop-keyboard-area")).toBeHidden();
  await expect(page.getByTestId("fabric-image-size-overlay")).toHaveText(
    `${before.width - 2} × ${before.height - 1}`,
  );
});

test("자르기 영역은 이미지보다 커지지 않고 Escape로 취소할 수 있다", async ({
  page,
}) => {
  await enterCropByKeyboard(page);

  for (let i = 0; i < 5; i += 1) {
    await page.keyboard.press("Shift+ArrowRight");
  }

  const size = await readCropSize(page);
  expect(size.width).toBeLessThanOrEqual(200);

  await page.keyboard.press("Escape");

  await expect(page.getByTestId("crop-keyboard-area")).toBeHidden();
  await expect(page.getByTestId("fabric-mode")).toHaveText("edit");
});
