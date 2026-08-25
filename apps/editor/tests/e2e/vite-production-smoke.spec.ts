/**
 * Vite production 산출물의 route, asset base, mock-parent protocol 기동을 검증한다.
 */
import { expect, type Page, test } from "@playwright/test";

const EDITOR_BASE_PATH = process.env.PLAYWRIGHT_EDITOR_BASE_PATH ?? "";

/**
 * 배포 base 아래의 editor route URL을 만든다.
 */
function editorRouteUrl(route: "create" | "edit" | "mock-parent") {
  return `${EDITOR_BASE_PATH}/${route}`;
}

/**
 * production page가 요청한 생성 asset 중 404 응답 URL을 수집한다.
 */
function collectGeneratedAsset404s(page: Page): string[] {
  const asset404Urls: string[] = [];
  page.on("response", (response) => {
    const resourceType = response.request().resourceType();
    if (
      response.status() === 404 &&
      ["font", "image", "script", "stylesheet"].includes(resourceType)
    ) {
      asset404Urls.push(response.url());
    }
  });
  return asset404Urls;
}

test("create와 edit route는 각 editor shell을 시작한다", async ({ page }) => {
  const asset404Urls = collectGeneratedAsset404s(page);
  for (const route of ["create", "edit"] as const) {
    const response = await page.goto(editorRouteUrl(route));
    expect(response?.ok()).toBe(true);
    await expect(page.locator(`main[data-route="${route}"]`)).toBeVisible();
  }
  expect(asset404Urls).toEqual([]);
});

test("mock-parent route는 protocol control 화면을 시작한다", async ({
  page,
}) => {
  const asset404Urls = collectGeneratedAsset404s(page);
  const response = await page.goto(editorRouteUrl("mock-parent"));
  expect(response?.ok()).toBe(true);
  await expect(page.getByTestId("protocol-status")).toHaveText("ready");

  const iframe = page.getByTestId("editor-frame");
  const createSrc = new URL(
    (await iframe.getAttribute("src")) ?? "",
    page.url(),
  );
  expect({
    origin: createSrc.origin,
    pathname: createSrc.pathname,
    iframeToken: createSrc.searchParams.get("iframeToken"),
    parentOrigin: createSrc.searchParams.get("parentOrigin"),
  }).toEqual({
    origin: "http://localhost:3310",
    pathname: editorRouteUrl("create"),
    iframeToken: "_standalone",
    parentOrigin: "http://localhost:3310",
  });

  await page.getByTestId("mode-edit").click();
  await expect(page.getByTestId("active-mode")).toHaveText("Edit");
  await expect
    .poll(async () => {
      const src = (await iframe.getAttribute("src")) ?? "";
      return new URL(src, page.url()).pathname;
    })
    .toBe(editorRouteUrl("edit"));
  await expect(page.getByTestId("protocol-status")).toHaveText("ready");
  const editSrc = new URL((await iframe.getAttribute("src")) ?? "", page.url());
  expect(editSrc.pathname).toBe(editorRouteUrl("edit"));
  expect(asset404Urls).toEqual([]);
});
