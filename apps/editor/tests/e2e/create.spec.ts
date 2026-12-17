/**
 * /create 라우트의 기본 이미지 로드와 crop 모드 전환 흐름을 검증한다.
 */
import { expect, type Locator, type Page, test } from "@playwright/test";
import { LARGE_IMAGE_BUFFER, WIDE_IMAGE_BUFFER } from "./helpers/editorCreate";

test("모의 parent create iframe은 결정적인 이미지를 반환한다", async ({
  page,
}) => {
  await page.goto("/mock-parent");

  await expect(page.getByTestId("active-mode")).toHaveText("Create");
  await expect(page.getByTestId("protocol-status")).toHaveText("ready");

  const editorFrame = page.frameLocator('[data-testid="editor-frame"]');
  await expect(editorFrame.getByText("편집할 이미지를 놓으세요")).toBeVisible();

  await page.getByTestId("command-update-image").click();
  await expect(editorFrame.getByTestId("fabric-active-image")).toBeVisible();

  await page.getByTestId("command-request-result").click();
  // mock-parent fixture는 SVG이고 변형 없이 즉시 request하므로 preferred export는
  // SVG-safe 결과로 응답한다. PNG fallback이 끼면 회귀이므로 SVG prefix를 명시한다.
  await expect(page.getByTestId("notify-log")).toContainText(
    /requestImageResult data:image\/svg\+xml/,
  );
});

test("직접 create는 이미지를 선택된 Fabric canvas object로 로드한다", async ({
  page,
}) => {
  await page.goto("/create");

  await page.locator("#editor-drop-file-picker").setInputFiles({
    buffer: WIDE_IMAGE_BUFFER,
    mimeType: "image/svg+xml",
    name: "wide.svg",
  });

  await expect(page.getByTestId("fabric-editor-canvas")).toBeVisible();
  await expect(page.getByTestId("fabric-mode")).toHaveText("edit");
});

test("직접 create는 topbar 선택과 삭제 없이 workspace에서 이미지를 교체한다", async ({
  page,
}) => {
  await page.goto("/create");

  await expect(page.getByRole("button", { name: "다른 이미지" })).toHaveCount(
    0,
  );
  await expect(page.getByRole("button", { name: "Clear" })).toHaveCount(0);

  await page.locator("#editor-drop-file-picker").setInputFiles({
    buffer: WIDE_IMAGE_BUFFER,
    mimeType: "image/svg+xml",
    name: "wide.svg",
  });

  await expect(page.getByTestId("fabric-editor-canvas")).toBeVisible();
  await expect(page.getByRole("button", { name: "다른 이미지" })).toBeVisible();

  await page.locator("#editor-replace-file-picker").setInputFiles({
    buffer: LARGE_IMAGE_BUFFER,
    mimeType: "image/svg+xml",
    name: "large.svg",
  });

  await expect(page.getByTestId("current-image-metadata")).toContainText(
    '"width":1200',
  );
});

test("직접 create는 다운로드 아이콘으로 현재 SVG 상태를 파일로 저장한다", async ({
  page,
}) => {
  await page.goto("/create");

  await page.locator("#editor-drop-file-picker").setInputFiles({
    buffer: WIDE_IMAGE_BUFFER,
    mimeType: "image/svg+xml",
    name: "wide.svg",
  });
  await expect(page.getByTestId("fabric-editor-canvas")).toBeVisible();

  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "내 컴퓨터에 저장" }).click();
  const download = await downloadPromise;

  expect(download.suggestedFilename()).toBe("iframe-image-editor-image.svg");
});

test("직접 create는 crop 적용 후 edit mode로 돌아간다", async ({ page }) => {
  await page.goto("/create");

  await page.locator("#editor-drop-file-picker").setInputFiles({
    buffer: WIDE_IMAGE_BUFFER,
    mimeType: "image/svg+xml",
    name: "wide.svg",
  });

  await page.getByRole("button", { name: "자르기" }).click();
  await expect(page.getByTestId("fabric-mode")).toHaveText("crop");

  await page.getByRole("button", { name: "자르기 적용" }).click();

  await expect(page.getByTestId("fabric-mode")).toHaveText("edit");
  await expect(
    page.getByRole("button", { name: "완료", exact: true }),
  ).toBeEnabled();
});

test("직접 create는 crop 중 cancel crop과 apply crop action만 노출한다", async ({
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
  await expect(
    page.getByRole("button", { name: "취소", exact: true }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "자르기 적용" })).toBeVisible();
  await expect(
    page.getByRole("button", { name: "다른 이미지" }),
  ).toBeDisabled();
  await expect(page.getByRole("button", { name: "Clear" })).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "편집 취소", exact: true }),
  ).toBeDisabled();
  await expect(
    page.getByRole("button", { name: "완료", exact: true }),
  ).toBeDisabled();
});

test("직접 create 모바일 footer는 초기화 없이 도구를 한 줄로 유지한다", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/create");

  await page.locator("#editor-drop-file-picker").setInputFiles({
    buffer: WIDE_IMAGE_BUFFER,
    mimeType: "image/svg+xml",
    name: "wide.svg",
  });

  await expect(page.getByTestId("fabric-editor-canvas")).toBeVisible();

  await expect(page.locator("[data-toolbar-zone='reset']")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "원래대로" })).toBeVisible();

  const toolTabRects = await getEditorToolTabRects(page);
  expect(toolTabRects).toHaveLength(3);
  expect(new Set(toolTabRects.map((rect) => Math.round(rect.top))).size).toBe(
    1,
  );
});

test("모의 parent iframe은 crop 취소 후 내부 문서 높이가 늘어나지 않는다", async ({
  page,
}) => {
  await page.goto("/mock-parent");
  await page.getByTestId("command-update-image").click();

  const editorFrameElement = page.getByTestId("editor-frame");
  const editorFrame = page.frameLocator('[data-testid="editor-frame"]');
  await expect(editorFrame.getByTestId("fabric-editor-canvas")).toBeVisible();

  const before = await getEditorFrameViewportHeight(editorFrameElement);

  await editorFrame.getByRole("button", { name: "자르기" }).click();
  await expect(editorFrame.getByTestId("fabric-mode")).toHaveText("crop");
  await editorFrame.getByRole("button", { name: "취소", exact: true }).click();
  await expect(editorFrame.getByTestId("fabric-mode")).toHaveText("edit");

  const after = await getEditorFrameViewportHeight(editorFrameElement);

  expect(after.scrollHeight).toBe(before.scrollHeight);
  expect(after.scrollHeight).toBe(after.clientHeight);
});

/**
 * same-origin mock parent에서 iframe 내부 문서의 viewport 높이 계약을 확인한다.
 */
async function getEditorFrameViewportHeight(editorFrameElement: Locator) {
  return editorFrameElement.evaluate((iframe) => {
    if (!(iframe instanceof HTMLIFrameElement) || !iframe.contentDocument) {
      throw new Error("Editor iframe document is not available.");
    }
    return {
      clientHeight: iframe.contentDocument.documentElement.clientHeight,
      scrollHeight: iframe.contentDocument.documentElement.scrollHeight,
    };
  });
}

/**
 * 모바일 footer의 도구 탭들이 한 row에 남아 있는지 확인하기 위한 위치를 읽는다.
 */
async function getEditorToolTabRects(page: Page) {
  return page
    .locator("[data-toolbar-zone='center'] button")
    .evaluateAll((groups) =>
      groups.map((group) => {
        const rect = group.getBoundingClientRect();
        return {
          left: rect.left,
          top: rect.top,
        };
      }),
    );
}
