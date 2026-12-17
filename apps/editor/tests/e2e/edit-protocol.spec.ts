/**
 * /edit iframe이 host command로 이미지를 받고, standalone 선택 버튼과 결과 notify를 유지하는지 검증한다.
 */
import { expect, test } from "@playwright/test";
import { LARGE_IMAGE_BUFFER } from "./helpers/editorCreate";

test("edit iframe은 이미지 command를 받고 Fabric 이미지 결과를 notify한다", async ({
  page,
}) => {
  await page.goto("/mock-parent");
  await page.getByTestId("mode-edit").click();

  const editorFrame = page.frameLocator('[data-testid="editor-frame"]');
  await expect(editorFrame.locator('main[data-route="edit"]')).toBeVisible();
  await expect(page.getByTestId("protocol-status")).toHaveText("ready");

  await page.getByTestId("command-update-image").click();

  await expect(editorFrame.getByTestId("fabric-editor-canvas")).toBeVisible();
  await expect(editorFrame.getByTestId("fabric-mode")).toHaveText("edit");
  await expect(
    editorFrame.getByRole("button", { name: "다른 이미지" }),
  ).toBeVisible();

  await editorFrame.locator("#editor-replace-file-picker").setInputFiles({
    buffer: LARGE_IMAGE_BUFFER,
    mimeType: "image/svg+xml",
    name: "large.svg",
  });
  await expect(editorFrame.getByTestId("current-image-metadata")).toContainText(
    '"width":1200',
  );

  await editorFrame
    .locator("header")
    .getByRole("button", { name: "완료", exact: true })
    .click();

  // LARGE_IMAGE_BUFFER도 SVG fixture고 변형 없이 Done을 누르므로 preferred export는
  // SVG-safe 결과로 응답한다. PNG가 들어오면 preferred 분기가 회귀한 신호다.
  await expect(page.getByTestId("notify-log")).toContainText(
    /imageResult data:image\/svg\+xml/,
  );
});

test("/edit에 SVG command를 받은 뒤 바로 Done을 누르면 SVG 결과를 notify한다", async ({
  page,
}) => {
  await page.goto("/mock-parent");
  await page.getByTestId("mode-edit").click();

  const editorFrame = page.frameLocator('[data-testid="editor-frame"]');
  await expect(editorFrame.locator('main[data-route="edit"]')).toBeVisible();
  await expect(page.getByTestId("protocol-status")).toHaveText("ready");

  await page.getByTestId("command-update-image").click();

  await expect(editorFrame.getByTestId("fabric-editor-canvas")).toBeVisible();
  await expect(editorFrame.getByTestId("fabric-mode")).toHaveText("edit");
  await expect(editorFrame.getByTestId("current-image-metadata")).toContainText(
    '"vectorSource":{"kind":"svg"',
  );

  // host가 /edit에 넘긴 SVG를 아무 조작 없이 완료하는 경로를 고정한다.
  // 이 경로에서 PNG가 오면 초기 SVG transform 판정이나 SVG export 분기가 깨진 것이다.
  await editorFrame
    .locator("header")
    .getByRole("button", { name: "완료", exact: true })
    .click();

  await expect(page.getByTestId("notify-log")).toContainText(
    /imageResult data:image\/svg\+xml/,
  );
});

test("ready 이후 현재 상태를 조회하고 Apply와 Cancel 명령을 수행한다", async ({
  page,
}) => {
  await page.goto("/mock-parent");

  // 기존 create iframe이 ready가 된 뒤 mode를 바꿔 새 iframe lifecycle을 시작한다.
  await expect(page.getByTestId("protocol-status")).toHaveText("ready");
  await page.getByTestId("mode-edit").click();
  await expect(page.getByTestId("command-get-state-snapshot")).toBeDisabled();
  await expect(page.getByTestId("protocol-status")).toHaveText("ready");

  await page.getByTestId("command-get-state-snapshot").click();
  const snapshotLogs = page
    .getByTestId("notify-log")
    .locator("li")
    .filter({ hasText: "getStateSnapshot" });
  await expect(snapshotLogs).toHaveText(
    'getStateSnapshot {"mode":"edit","hasImage":false,"isDirty":false,"isLoading":false,"canApply":false,"canCancelCrop":false,"errorCode":null}',
  );

  await page.getByTestId("command-update-image").click();
  await page.getByTestId("command-get-state-snapshot").click();
  await expect(snapshotLogs).toHaveCount(2);
  await expect(snapshotLogs.nth(1)).toHaveText(
    'getStateSnapshot {"mode":"edit","hasImage":true,"isDirty":false,"isLoading":false,"canApply":true,"canCancelCrop":false,"errorCode":null}',
  );

  await page.getByTestId("command-request-result").click();
  await expect(page.getByTestId("latest-image-result-metadata")).toHaveText(
    '{"width":320,"height":180,"mimeType":"image/svg+xml"}',
  );
  await expect(
    page
      .getByTestId("notify-log")
      .locator("li")
      .filter({ hasText: /^requestImageResult / }),
  ).toHaveText(/^requestImageResult data:image\/svg\+xml/);

  // command 완료 log와 iframe notify를 분리해 cancel 관련 substring false-positive를 막는다.
  const logsBeforeCancel = await page
    .getByTestId("notify-log")
    .locator("li")
    .allTextContents();
  await page.getByTestId("command-cancel").click();
  await expect(page.getByTestId("notify-log")).toContainText(
    "invoke cancel ok",
  );
  await expect
    .poll(async () => {
      const logs = await page
        .getByTestId("notify-log")
        .locator("li")
        .allTextContents();
      return logs
        .slice(logsBeforeCancel.length)
        .some((line) => line === "cancel");
    })
    .toBe(true);
});
