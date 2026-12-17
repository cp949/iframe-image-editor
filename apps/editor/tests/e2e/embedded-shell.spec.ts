/**
 * RM-020 `ui=embedded` shell 계약을 검증한다.
 *
 * 검증 범위는 네 가지다.
 *  1. embedded 계약: `/create?ui=embedded`와 `/edit?ui=embedded`는 최초 렌더부터
 *     `main[data-ui="embedded"]`로 표시되고 iframe 내부 header/file picker
 *     /drop file picker가 DOM에 존재하지 않는다. canvas 편집 toolbar는
 *     embedded에서도 iframe 내부에 남는다. embedded create의 경우 host가
 *     이미지를 보낼 때까지 한국어 안내 문구만 노출한다.
 *  2. standalone 회귀: `/create`, `/edit`(쿼리 미지정)은 기존 standalone chrome
 *     (header, footer, create 시 file picker / drop file picker)을 유지한다.
 *  3. layout shift guard: `/create?ui=embedded` 진입 직후와 두 번의 rAF 이후
 *     main과 workspace의 bounding box top 좌표가 동일하고, 그 사이 header가
 *     뒤늦게 삽입되지 않는다. embedded shell이 처음부터 toolbar 포함 grid로 잡혀야
 *     한다는 RM-020 layout shift 회피 요구를 회귀 보호한다.
 *  4. RM-023 회귀: embedded에서도 crop 진입 버튼과 crop mode action이
 *     iframe 내부 편집 도구로 렌더되는지 회귀 보호한다.
 *
 * 이 파일은 TASK-01에서 실패하는 spec으로 먼저 추가되고 TASK-02 구현 이후
 * 통과한다.
 */
import { expect, type Page, test } from "@playwright/test";
import { WIDE_IMAGE_BUFFER } from "./helpers/editorCreate";

/**
 * embedded create의 host 입력 대기 안내 문구.
 * EditorShell embedded 분기 구현(TASK-02)에서 동일한 문자열을 노출하므로,
 * spec과 구현 양쪽이 같은 한국어 카피를 공유하도록 상수로 묶어 둔다.
 */
const EMBEDDED_WAITING_TEXT = "이미지를 불러오는 중";

/**
 * embedded shell 계약을 한 번에 검증하는 helper.
 * route 진입 후 main 표시, header count=0, 편집 toolbar 표시, create 전용 file picker 부재,
 * waiting 안내 노출까지 같은 단언 셋을 두 route(create/edit)에서 공유한다.
 */
async function expectEmbeddedShellContract(
  page: Page,
  route: "create" | "edit",
) {
  await page.goto(`/${route}?ui=embedded`);
  await expect(
    page.locator(`main[data-route="${route}"][data-ui="embedded"]`),
  ).toBeVisible();
  await expect(page.locator("header")).toHaveCount(0);
  await expect(page.locator("footer")).toHaveCount(1);
  await expect(page.getByRole("button", { name: "자르기" })).toBeVisible();
  await expect(page.locator("#editor-replace-file-picker")).toHaveCount(0);
  await expect(page.locator("#editor-drop-file-picker")).toHaveCount(0);
  await expect(page.getByText(EMBEDDED_WAITING_TEXT)).toBeVisible();
}

/**
 * 두 번의 requestAnimationFrame이 끝날 때까지 기다린다.
 * 한 번만 기다리면 늦게 들어온 layout job이 다음 paint에서 헤더를 끼워 넣는
 * 회귀를 잡지 못하므로, RM-020 layout shift guard는 명시적으로 두 번을 기다린다.
 */
async function waitForTwoAnimationFrames(page: Page) {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() =>
          requestAnimationFrame(() => {
            resolve();
          }),
        ),
      ),
  );
}

test("embedded create는 header/file picker 없이 편집 toolbar를 노출한다", async ({
  page,
}) => {
  await expectEmbeddedShellContract(page, "create");
});

test("embedded edit는 편집 toolbar와 host 입력 대기 안내가 함께 보인다", async ({
  page,
}) => {
  await expectEmbeddedShellContract(page, "edit");
});

test("standalone create는 빈 화면에서 header와 drop file picker를 보이고 이미지를 열면 footer가 나타난다", async ({
  page,
}) => {
  await page.goto("/create");
  await expect(
    page.locator('main[data-route="create"][data-ui="standalone"]'),
  ).toBeVisible();
  await expect(page.locator("header")).toHaveCount(1);
  await expect(page.locator("footer")).toHaveCount(0);
  // standalone create는 image 없음 상태에서 drop picker를 제공하고,
  // 이미지를 로드하면 workspace에서 replacement picker로 전환한다.
  await expect(page.locator("#editor-drop-file-picker")).toHaveCount(1);
  await page.locator("#editor-drop-file-picker").setInputFiles({
    buffer: WIDE_IMAGE_BUFFER,
    mimeType: "image/svg+xml",
    name: "wide.svg",
  });
  await expect(page.getByTestId("fabric-editor-canvas")).toBeVisible();
  await expect(page.locator("#editor-replace-file-picker")).toHaveCount(1);
  await expect(page.locator("footer")).toHaveCount(1);
});

test("standalone edit는 이미지가 없으면 header만 보이고 footer는 없다", async ({
  page,
}) => {
  await page.goto("/edit");
  await expect(
    page.locator('main[data-route="edit"][data-ui="standalone"]'),
  ).toBeVisible();
  await expect(page.locator("header")).toHaveCount(1);
  await expect(page.locator("footer")).toHaveCount(0);
});

test("embedded create는 host 이미지 대기 중에도 Crop 버튼 위치를 유지한다", async ({
  page,
}) => {
  // embedded 최초 진입에는 아직 이미지가 없으므로 버튼은 disabled 이지만,
  // host가 이미지를 보낸 뒤 사용자가 찾을 위치는 iframe 내부에 미리 유지한다.
  await page.goto("/create?ui=embedded");
  await expect(page.locator('main[data-ui="embedded"]')).toBeVisible();
  await expect(page.getByRole("button", { name: "자르기" })).toBeVisible();
  await expect(page.getByRole("button", { name: "자르기" })).toBeDisabled();
});

test("embedded create에는 footer toolbar의 Crop ratio combobox가 노출되지 않는다", async ({
  page,
}) => {
  // RM-022 이후 ratio 선택은 canvas 내부 overlay button group이 담당하고,
  // embedded mode는 ratio 선택을 footer combobox로 되돌리지 않으므로 어떤
  // 진입 경로에서도 보이지 않아야 한다. host shell이 iframe 내부 shell chrome을
  // 다시 끼워 넣는 회귀를 막는다.
  await page.goto("/create?ui=embedded");
  await expect(page.locator('main[data-ui="embedded"]')).toBeVisible();
  await expect(page.getByRole("combobox", { name: "자르기 비율" })).toHaveCount(
    0,
  );
});

test("embedded create는 두 번의 rAF 동안 header가 끼어들지 않고 workspace top이 흔들리지 않는다", async ({
  page,
}) => {
  await page.goto("/create?ui=embedded");
  const main = page.locator('main[data-ui="embedded"]');
  const workspace = page.getByTestId("editor-workspace");
  await expect(main).toBeVisible();
  await expect(workspace).toBeVisible();

  // 진입 직후 main과 workspace bounding box top을 한 번 측정한다.
  const initialBox = await main.boundingBox();
  const initialWorkspaceBox = await workspace.boundingBox();
  expect(initialBox).not.toBeNull();
  expect(initialWorkspaceBox).not.toBeNull();

  // 두 번의 rAF 동안 추가 layout이 끼어드는지 확인한다.
  await waitForTwoAnimationFrames(page);

  // 같은 main과 workspace의 top 좌표가 두 번째 측정에서도 동일해야 한다.
  const settledBox = await main.boundingBox();
  const settledWorkspaceBox = await workspace.boundingBox();
  expect(settledBox).not.toBeNull();
  expect(settledWorkspaceBox).not.toBeNull();
  expect(settledBox?.y).toBe(initialBox?.y);
  expect(settledWorkspaceBox?.y).toBe(initialWorkspaceBox?.y);

  // 그 사이 header가 새로 삽입되지 않고 footer는 기존 편집 toolbar 하나만 유지되어야 한다.
  await expect(page.locator("header")).toHaveCount(0);
  await expect(page.locator("footer")).toHaveCount(1);
});

test("embedded query 진입은 hydration 오류 없이 초기 shell을 완성한다", async ({
  page,
}) => {
  const browserErrors: string[] = [];
  page.on("pageerror", (error) => browserErrors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") browserErrors.push(message.text());
  });

  await page.goto("/create?ui=embedded");
  await expect(page.locator('main[data-ui="embedded"]')).toBeVisible();

  // SSR과 첫 client render가 달라질 때 발생하는 hydration 오류를 회귀 보호한다.
  expect(
    browserErrors.filter((message) =>
      /hydration failed|window is not defined/i.test(message),
    ),
  ).toEqual([]);
});
