/**
 * 하단 편집 바의 실제 브라우저 layout 계약을 검증한다.
 * 모드가 바뀌어도 하단 바 높이가 유지되는지, 좁은 화면의 터치 영역, 입력 패널 위치, 상태 표시 연동을 다룬다.
 */
import { expect, type Locator, type Page, test } from "@playwright/test";
import { openRotatePanel, WIDE_IMAGE_BUFFER } from "./helpers/editorCreate";

const MOBILE_VIEWPORT = { width: 390, height: 720 };
const NARROW_VIEWPORT = { width: 320, height: 568 };
const DESKTOP_VIEWPORT = { width: 892, height: 700 };
const TOOL_NAMES = ["자르기", "회전", "크기"];

/**
 * 지정한 viewport에서 embedded editor 대신 standalone create에 이미지를 올린다.
 * 하단 바는 두 mode가 같은 컴포넌트를 쓰므로 파일 입력이 있는 route에서 확인한다.
 */
async function openEditorWithImage(
  page: Page,
  viewport: { width: number; height: number },
) {
  await page.setViewportSize(viewport);
  await page.goto("/create");
  await page.locator("#editor-drop-file-picker").setInputFiles({
    buffer: WIDE_IMAGE_BUFFER,
    mimeType: "image/svg+xml",
    name: "wide.svg",
  });
  await expect(page.getByTestId("fabric-active-image")).toBeVisible();
}

/**
 * 화면에 그려진 요소의 크기와 위치를 읽는다.
 * 보이지 않는 요소면 원인을 알 수 있게 즉시 실패한다.
 */
async function readBox(locator: Locator) {
  const box = await locator.boundingBox();
  if (!box) throw new Error("Expected a visible element.");
  return box;
}

for (const [name, viewport, barHeight] of [
  ["모바일", MOBILE_VIEWPORT, 117],
  ["데스크톱", DESKTOP_VIEWPORT, 64],
] as const) {
  test(`${name} 하단 바는 편집과 자르기 모드에서 높이가 같다`, async ({
    page,
  }) => {
    await openEditorWithImage(page, viewport);
    const footer = page.locator("footer");
    const editFooter = await readBox(footer);

    await page.getByRole("button", { name: "자르기", exact: true }).click();
    await expect(page.getByTestId("fabric-mode")).toHaveText("crop");

    expect(Math.round(editFooter.height)).toBe(barHeight);
    expect(Math.round((await readBox(footer)).height)).toBe(barHeight);
    expect((await readBox(footer)).y).toBe(editFooter.y);
  });
}

test("320px 화면에서도 도구 탭 3개가 한 줄에 있고 터치 영역이 44px 이상이다", async ({
  page,
}) => {
  await openEditorWithImage(page, NARROW_VIEWPORT);

  const boxes = [];
  for (const toolName of TOOL_NAMES) {
    boxes.push(
      await readBox(page.getByRole("button", { name: toolName, exact: true })),
    );
  }

  expect(new Set(boxes.map((box) => Math.round(box.y))).size).toBe(1);
  for (const box of boxes) {
    expect(box.width).toBeGreaterThanOrEqual(44);
    expect(box.height).toBeGreaterThanOrEqual(44);
  }
  const rightEdge = Math.max(...boxes.map((box) => box.x + box.width));
  expect(rightEdge).toBeLessThanOrEqual(NARROW_VIEWPORT.width);
});

test("320px 화면의 크기 입력 패널은 하단 바 윗줄 안에 들어온다", async ({
  page,
}) => {
  await openEditorWithImage(page, NARROW_VIEWPORT);
  const footer = await readBox(page.locator("footer"));

  await page.getByRole("button", { name: "크기", exact: true }).click();
  const panel = await readBox(page.getByRole("dialog"));
  const close = await readBox(page.getByRole("button", { name: "닫기" }));

  expect(panel.y).toBeGreaterThanOrEqual(footer.y);
  expect(panel.y + panel.height).toBeLessThanOrEqual(footer.y + 53);
  expect(close.x + close.width).toBeLessThanOrEqual(NARROW_VIEWPORT.width);
});

test("320px 화면의 회전 패널은 도구 탭 위 두 줄에 들어오고 버튼이 44px 이상이다", async ({
  page,
}) => {
  await openEditorWithImage(page, NARROW_VIEWPORT);
  const footer = await readBox(page.locator("footer"));

  await openRotatePanel(page);
  const panel = await readBox(page.getByRole("dialog"));
  const close = await readBox(page.getByRole("button", { name: "닫기" }));

  expect(Math.round(panel.height)).toBe(104);
  expect(panel.y).toBeGreaterThanOrEqual(footer.y - 52);
  expect(panel.y + panel.height).toBeLessThanOrEqual(footer.y + 53);
  expect(close.x + close.width).toBeLessThanOrEqual(NARROW_VIEWPORT.width);
  for (const name of [
    "왼쪽으로 회전",
    "오른쪽으로 회전",
    "좌우 반전",
    "상하 반전",
  ]) {
    const box = await readBox(page.getByRole("button", { name }));
    expect(box.height).toBeGreaterThanOrEqual(44);
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(NARROW_VIEWPORT.width);
  }
});

test("글꼴 폭이 넓어도 320px 화면의 회전 버튼은 화면 밖으로 나가지 않는다", async ({
  page,
}) => {
  await openEditorWithImage(page, NARROW_VIEWPORT);
  // 한글 fallback 글꼴은 환경마다 폭이 달라, 자간을 넓혀 같은 조건을 만든다.
  await page.addStyleTag({ content: "* { letter-spacing: 1px !important; }" });

  await openRotatePanel(page);

  for (const name of ["왼쪽으로 회전", "상하 반전"]) {
    const box = await readBox(page.getByRole("button", { name }));
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(NARROW_VIEWPORT.width);
  }
});

for (const [toolName, inputName] of [
  ["크기", "너비(px)"],
  ["회전", "회전 각도 슬라이더"],
] as const) {
  test(`320px 화면의 ${toolName} 입력 패널은 다른 요소에 가려지지 않는다`, async ({
    page,
  }) => {
    await openEditorWithImage(page, NARROW_VIEWPORT);
    await page.getByRole("button", { name: toolName, exact: true }).click();

    // 왼쪽 끝 입력의 시작 지점에서 실제로 눌리는 요소가 그 입력인지 확인한다.
    const isOnTop = await page.getByLabel(inputName).evaluate((input) => {
      const box = input.getBoundingClientRect();
      return (
        document.elementFromPoint(box.left + 4, box.top + box.height / 2) ===
        input
      );
    });

    expect(isOnTop).toBe(true);
  });
}

test("320px 화면의 크기 입력칸은 네 자리 값을 잘리지 않게 보여준다", async ({
  page,
}) => {
  await openEditorWithImage(page, NARROW_VIEWPORT);
  await page.getByRole("button", { name: "크기", exact: true }).click();

  for (const inputName of ["너비(px)", "높이(px)", "비율(%)"]) {
    // 숫자 입력의 증감 화살표는 글자 자리를 차지해, 좁은 화면에서는 없어야 한다.
    // 남는 폭은 clientWidth 대신 실제 상자 폭에서 border와 padding을 빼서 구한다.
    const { appearance, overflow } = await page
      .getByLabel(inputName)
      .evaluate((element) => {
        const style = getComputedStyle(element);
        const context = document.createElement("canvas").getContext("2d");
        if (!context) throw new Error("Expected 2d context.");
        context.font = `${style.fontSize} ${style.fontFamily}`;
        const used = [
          style.borderLeftWidth,
          style.borderRightWidth,
          style.paddingLeft,
          style.paddingRight,
        ].reduce((sum, value) => sum + Number.parseFloat(value), 0);
        return {
          appearance: style.getPropertyValue("appearance"),
          overflow:
            context.measureText("1920").width -
            (element.getBoundingClientRect().width - used),
        };
      });

    expect(appearance).toBe("textfield");
    expect(overflow).toBeLessThanOrEqual(0);
  }
});

test("모바일 자르기 취소와 적용 버튼은 높이가 44px 이상이다", async ({
  page,
}) => {
  await openEditorWithImage(page, MOBILE_VIEWPORT);
  await page.getByRole("button", { name: "자르기", exact: true }).click();

  for (const actionName of ["취소", "자르기 적용"]) {
    const box = await readBox(
      page.getByRole("button", { name: actionName, exact: true }),
    );
    expect(box.height).toBeGreaterThanOrEqual(44);
  }
});

test("자르기 비율 버튼은 canvas를 가리지 않고 하단 바 안에 있다", async ({
  page,
}) => {
  await openEditorWithImage(page, MOBILE_VIEWPORT);
  await page.getByRole("button", { name: "자르기", exact: true }).click();

  const ratios = await readBox(
    page.getByRole("group", { name: "자르기 비율" }),
  );
  const footer = await readBox(page.locator("footer"));

  expect(ratios.y).toBeGreaterThanOrEqual(footer.y);
});

test("화면 배율 메뉴는 하단 바 위로 열리고 화면 안에 머문다", async ({
  page,
}) => {
  await openEditorWithImage(page, NARROW_VIEWPORT);
  const zoomButton = page.getByRole("button", { name: "화면 배율" });
  const before = await zoomButton.textContent();

  await zoomButton.click();
  const menu = await readBox(page.getByTestId("fabric-display-zoom-controls"));
  const button = await readBox(zoomButton);
  expect(menu.y + menu.height).toBeLessThanOrEqual(button.y);
  expect(menu.x).toBeGreaterThanOrEqual(0);

  await page.getByRole("button", { name: "확대" }).click();
  await expect(zoomButton).not.toHaveText(before ?? "");
});

test("화면 배율 메뉴는 Escape로 닫으면 배율 버튼에 focus를 돌려준다", async ({
  page,
}) => {
  await openEditorWithImage(page, DESKTOP_VIEWPORT);
  const zoomButton = page.getByRole("button", { name: "화면 배율" });
  const menu = page.getByTestId("fabric-display-zoom-controls");

  await zoomButton.focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "확대" })).toBeFocused();

  await page.keyboard.press("Escape");

  await expect(menu).toBeHidden();
  await expect(zoomButton).toBeFocused();
});

test("회전 탭은 회전과 원래대로를 따라 값을 갱신한다", async ({ page }) => {
  await openEditorWithImage(page, DESKTOP_VIEWPORT);
  const angle = page.getByRole("button", { name: "회전", exact: true });
  const reset = page.getByRole("button", { name: "원래대로" });
  await expect(angle).toContainText("0°");
  await expect(reset).toBeDisabled();

  await openRotatePanel(page);
  await page.getByRole("button", { name: "왼쪽으로 회전" }).click();
  await expect(angle).toContainText("270°");

  await reset.click();
  await expect(angle).toContainText("0°");
  await expect(reset).toBeDisabled();
});

test("크기 탭은 크기 패널에서 바꾼 배율을 표시한다", async ({ page }) => {
  await openEditorWithImage(page, DESKTOP_VIEWPORT);
  const scale = page.getByRole("button", { name: "크기", exact: true });
  await expect(scale).toContainText("100%");

  await scale.click();
  await page.getByLabel("비율(%)").fill("50");

  await expect(scale).toContainText("50%");
});

test("회전 패널의 각도 입력값은 90도 회전 버튼을 따라간다", async ({
  page,
}) => {
  await openEditorWithImage(page, DESKTOP_VIEWPORT);
  await openRotatePanel(page);
  const angleInput = page.getByLabel("회전 각도", { exact: true });
  await expect(angleInput).toHaveValue("0");

  await page.getByRole("button", { name: "오른쪽으로 회전" }).click();

  await expect(angleInput).toHaveValue("90");
  await expect(
    page.getByRole("button", { name: "회전", exact: true }),
  ).toContainText("90°");
});

test("원래대로 직후 되돌리기를 누르면 자르기와 회전이 살아난다", async ({
  page,
}) => {
  await openEditorWithImage(page, DESKTOP_VIEWPORT);
  const angle = page.getByRole("button", { name: "회전", exact: true });
  const reset = page.getByRole("button", { name: "원래대로" });
  const undo = page.getByRole("button", { name: "되돌리기" });
  const imageSize = page.getByTestId("fabric-image-size-overlay");
  const originalSize = await imageSize.textContent();

  await page.getByRole("button", { name: "자르기", exact: true }).click();
  await page.getByTestId("crop-ratio-option-1:1").click();
  await page.getByRole("button", { name: "자르기 적용" }).click();
  await expect(imageSize).not.toHaveText(originalSize ?? "");
  const croppedSize = await imageSize.textContent();
  await openRotatePanel(page);
  await page.getByRole("button", { name: "오른쪽으로 회전" }).click();
  await expect(angle).toContainText("90°");

  await reset.click();
  await expect(angle).toContainText("0°");
  await expect(imageSize).toHaveText(originalSize ?? "");

  await undo.click();

  await expect(angle).toContainText("90°");
  await expect(imageSize).toHaveText(croppedSize ?? "");
  await expect(undo).toBeHidden();
  await expect(reset).toBeEnabled();
});

for (const tabName of ["회전", "크기"]) {
  test(`${tabName} 패널은 키보드로 열면 focus를 받고 Escape로 닫으면 탭에 돌려준다`, async ({
    page,
  }) => {
    await openEditorWithImage(page, DESKTOP_VIEWPORT);
    const tab = page.getByRole("button", { name: tabName, exact: true });
    const panel = page.getByRole("dialog", { name: `${tabName} 설정` });

    await tab.focus();
    await page.keyboard.press("Enter");
    await expect(panel).toBeFocused();

    await page.keyboard.press("Escape");

    await expect(panel).toBeHidden();
    await expect(tab).toBeFocused();
  });
}
