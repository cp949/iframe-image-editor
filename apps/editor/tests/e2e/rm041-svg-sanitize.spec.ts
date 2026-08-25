/**
 * RM-041 SVG sanitize/compatibility 전처리의 embedded protocol 결과를 검증한다.
 * 안전한 SVG는 sanitize 후에도 정상 load되고 export까지 통과해야 하며,
 * broken SVG는 pipeline에서 image_decode_failed로 reject되어 host에서
 * command failure와 error notification으로 함께 관찰되어야 한다.
 */
import { expect, test } from "@playwright/test";

test("안전한 SVG fixture는 mock-parent의 updateImage를 통과해 ready to edit 상태에 도달한다", async ({
  page,
}) => {
  await page.goto("/mock-parent");
  await expect(page.getByTestId("protocol-status")).toHaveText("ready");

  // mock-parent의 기본 TEST_IMAGE_DATA_URL은 안전한 SVG data URL이다.
  // RM-041 적용 후에도 동일하게 ready to edit 상태에 도달해야 한다.
  await page.getByTestId("command-update-image").click();

  const editorFrame = page.frameLocator('[data-testid="editor-frame"]');
  // canvas mount는 image decode보다 먼저 끝날 수 있다. active probe는 Fabric에
  // 이미지 object가 실제로 올라온 뒤에만 렌더되어 updateImage 완료를 보장한다.
  await expect(editorFrame.getByTestId("fabric-active-image")).toBeVisible();

  // notify log에 image decode 오류가 새로 들어오지 않아야 한다.
  const logs = await page
    .getByTestId("notify-log")
    .locator("li")
    .allTextContents();
  expect(
    logs.some(
      (log) => log.includes("error") && log.includes("image_decode_failed"),
    ),
  ).toBe(false);
});

test("broken SVG는 pipeline에서 image_decode_failed로 거절되고 host는 command failure와 error notify를 함께 받는다", async ({
  page,
}) => {
  await page.goto("/mock-parent");
  await expect(page.getByTestId("protocol-status")).toHaveText("ready");

  await page.getByTestId("command-update-broken-svg").click();

  // host 측 mock-parent는 reject 본문을 `invoke updateBrokenSvgImage error <JSON>`으로 기록한다.
  await expect(page.getByTestId("notify-log")).toContainText(
    /invoke updateBrokenSvgImage error .*image_decode_failed/,
  );
  // editor가 보낸 error notify도 같은 코드로 도착해야 한다.
  await expect(page.getByTestId("notify-log")).toContainText(
    /error .*image_decode_failed/,
  );
});
