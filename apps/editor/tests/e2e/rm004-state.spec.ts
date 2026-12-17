/**
 * RM-004 editor domain core 상태 모델이 UI 까지 연결되었는지 e2e 로 관찰한다.
 * - /create?ui=embedded, /edit?ui=embedded 가 state.uiMode 를 초기화하는지 확인한다.
 * - crop 모드에서 최종 Apply/Done 이 비활성/숨김이고 crop 전용 버튼만 노출되는지 확인한다.
 * - toolbar rotate/flip imperative edit 와 Fabric handle 직접 조작이 dirty selector
 *   값을 main[data-dirty] probe 로 노출하는지 확인한다.
 *
 * 기존 create.spec.ts/edit-protocol.spec.ts 는 이번 RM 에서 수정하지 않으므로
 * RM-004 전용 보강 검증은 모두 이 파일에 모은다.
 *
 * RM-023 추가 검증:
 * - crop 모드 footer toolbar 가 "자르기 작업" accessible region 으로 노출되고
 *   Apply crop 은 primary, Cancel crop 은 secondary action affordance 를 갖는다.
 * - crop 모드에서 Enter 는 crop apply, Escape 는 crop cancel 로 동작하며
 *   둘 다 같은 reducer 경로를 거쳐 edit 모드로 복귀한다.
 * - crop 단축키는 input/contenteditable 같은 편집 가능 포커스에서는 가로채지 않고,
 *   crop 모드 밖에서는 동작하지 않는다.
 */

import { expect, test } from "@playwright/test";
import { openRotatePanel } from "./helpers/editorCreate";

const WIDE_IMAGE_BUFFER = Buffer.from(
  '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100"><rect width="200" height="100" fill="white"/><rect x="80" y="30" width="40" height="40" fill="black"/></svg>',
);

test("생성 경로의 임베디드 쿼리는 편집기 UI 모드를 초기화한다", async ({
  page,
}) => {
  await page.goto("/create?ui=embedded");

  await expect(page.locator('main[data-route="create"]')).toBeVisible();
  await expect(page.locator('main[data-ui="embedded"]')).toBeVisible();
});

test("편집 경로의 임베디드 쿼리는 편집기 UI 모드를 초기화한다", async ({
  page,
}) => {
  await page.goto("/edit?ui=embedded");

  await expect(page.locator('main[data-route="edit"]')).toBeVisible();
  await expect(page.locator('main[data-ui="embedded"]')).toBeVisible();
});

test("기본 standalone UI 모드는 main[data-ui]에 standalone으로 표시된다", async ({
  page,
}) => {
  await page.goto("/create");

  await expect(page.locator('main[data-route="create"]')).toBeVisible();
  await expect(page.locator('main[data-ui="standalone"]')).toBeVisible();
});

test("이미지 로드 직후에는 dirty가 false이고 헤더 Done이 활성화된다", async ({
  page,
}) => {
  await page.goto("/create");

  await page.locator("#editor-drop-file-picker").setInputFiles({
    buffer: WIDE_IMAGE_BUFFER,
    mimeType: "image/svg+xml",
    name: "wide.svg",
  });

  await expect(page.getByTestId("fabric-active-image")).toBeVisible();
  await expect(page.locator('main[data-dirty="false"]')).toBeVisible();
  await expect(
    page.getByRole("button", { name: "완료", exact: true }),
  ).toBeEnabled();
});

test("자르기 모드에서는 Done이 사라지고 crop 전용 버튼만 활성화된다", async ({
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
  // crop 진입은 새 이미지 로드 직후이므로 dirty 는 false 가 유지되어야 한다.
  await expect(page.locator('main[data-dirty="false"]')).toBeVisible();

  // RM-023: crop action surface 는 "자르기 작업" accessible name 을 가진 region 으로 노출된다.
  // section[aria-label] 은 implicit role="region" 을 갖는다.
  const cropActions = page.getByRole("region", { name: "자르기 작업" });
  await expect(cropActions).toBeVisible();

  // RM-023: Apply crop 은 primary, Cancel crop 은 secondary 의도를 stable data-action-intent
  // 로 식별한다. CSS class 와 직접 결합하지 않고 의도(intent) 만 검증한다.
  const applyCrop = cropActions.getByRole("button", { name: "자르기 적용" });
  const cancelCrop = cropActions.getByRole("button", {
    name: "취소",
    exact: true,
  });
  await expect(applyCrop).toBeVisible();
  await expect(cancelCrop).toBeVisible();
  await expect(applyCrop).toHaveAttribute("data-action-intent", "primary");
  await expect(cancelCrop).toHaveAttribute("data-action-intent", "secondary");
  await expect(
    page.getByRole("button", { name: "완료", exact: true }),
  ).toBeDisabled();
});

test("자르기 모드에서 Enter는 crop을 적용하고 edit 모드로 돌아간다", async ({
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
  await expect(page.getByTestId("fabric-crop-rect")).toBeVisible();

  // 키보드 단축키 동작을 검증하기 위해 활성 포커스를 button 이 아닌 곳으로 옮긴다.
  // body 가 포커스 대상이면 input/select/textarea/contenteditable guard 와 button
  // 기본 click 두 경로 모두 회피해 전역 keydown listener 가 단독으로 처리한다.
  await page.evaluate(() => {
    document.body.tabIndex = -1;
    document.body.focus();
  });

  await page.keyboard.press("Enter");

  await expect(page.getByTestId("fabric-mode")).toHaveText("edit");
  await expect(
    page.getByRole("button", { name: "완료", exact: true }),
  ).toBeEnabled();
});

test("자르기 모드에서 Escape는 crop을 취소하고 edit 모드로 돌아간다", async ({
  page,
}) => {
  await page.goto("/create");

  await page.locator("#editor-drop-file-picker").setInputFiles({
    buffer: WIDE_IMAGE_BUFFER,
    mimeType: "image/svg+xml",
    name: "wide.svg",
  });

  // crop 진입 직전 dirty 는 false 여야 cancel 후 dirty 복원을 비교할 수 있다.
  await expect(page.locator('main[data-dirty="false"]')).toBeVisible();

  await page.getByRole("button", { name: "자르기" }).click();
  await expect(page.getByTestId("fabric-mode")).toHaveText("crop");
  await expect(page.getByTestId("fabric-crop-rect")).toBeVisible();

  // ratio 를 바꿔 crop rect 형태가 달라지더라도 cancel 이 dirty 를 그대로 유지하는지 본다.
  await page.getByRole("button", { name: "1:1", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "1:1", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");

  await page.evaluate(() => {
    document.body.tabIndex = -1;
    document.body.focus();
  });

  await page.keyboard.press("Escape");

  await expect(page.getByTestId("fabric-mode")).toHaveText("edit");
  await expect(page.getByTestId("fabric-crop-rect")).toHaveCount(0);
  // crop 적용이 일어나지 않았으므로 진입 전과 동일한 dirty=false 상태가 유지되어야 한다.
  await expect(page.locator('main[data-dirty="false"]')).toBeVisible();
});

test("자르기 단축키는 contenteditable과 input 포커스에서는 crop action을 가로채지 않는다", async ({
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

  // contenteditable 과 input 두 종류의 편집 표면을 임시로 삽입한다.
  // 전역 keydown listener 는 두 surface 위에서 모두 사용자의 텍스트 입력을 가로채면 안 된다.
  await page.evaluate(() => {
    const editable = document.createElement("div");
    editable.id = "rm023-keyboard-guard-editable";
    editable.contentEditable = "true";
    editable.setAttribute("data-testid", "rm023-keyboard-guard-editable");
    editable.style.position = "fixed";
    editable.style.left = "8px";
    editable.style.top = "8px";
    editable.style.padding = "4px";
    document.body.appendChild(editable);

    const text = document.createElement("input");
    text.id = "rm023-keyboard-guard-input";
    text.type = "text";
    text.setAttribute("data-testid", "rm023-keyboard-guard-input");
    text.style.position = "fixed";
    text.style.left = "8px";
    text.style.top = "60px";
    document.body.appendChild(text);

    editable.focus();
  });

  // 1) contenteditable 포커스: Enter/Escape 가 crop apply/cancel 을 일으키면 안 된다.
  await page.keyboard.press("Enter");
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("fabric-mode")).toHaveText("crop");
  await expect(page.getByTestId("fabric-crop-rect")).toBeVisible();

  // 2) <input> 포커스: 일반 텍스트 입력이 가능한 상태에서도 crop 모드가 유지되어야 한다.
  await page.getByTestId("rm023-keyboard-guard-input").focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("fabric-mode")).toHaveText("crop");
  await expect(page.getByTestId("fabric-crop-rect")).toBeVisible();

  // 정리: 다른 테스트와 격리되도록 생성한 fixture 를 제거한다.
  await page.evaluate(() => {
    document.getElementById("rm023-keyboard-guard-editable")?.remove();
    document.getElementById("rm023-keyboard-guard-input")?.remove();
  });
});

test("Cancel crop 버튼 포커스에서 Enter는 전역 단축키에 가로채이지 않고 브라우저 기본 click을 한 번 발생시킨다", async ({
  page,
}) => {
  // RM-023: BUTTON 가드 분기 회귀 보호.
  // 전역 keydown listener 가 BUTTON 포커스에서 preventDefault 를 호출하지 않아야
  // 브라우저가 Enter 에 대한 기본 click 을 그대로 발생시킨다. 가드가 빠져 listener 가
  // preventDefault 를 호출해 버리면 click 이벤트가 아예 일어나지 않으므로,
  // "click 이벤트가 정확히 한 번 발생" 을 직접 카운트해 가드 분기를 결과로 구분한다.
  await page.goto("/create");

  await page.locator("#editor-drop-file-picker").setInputFiles({
    buffer: WIDE_IMAGE_BUFFER,
    mimeType: "image/svg+xml",
    name: "wide.svg",
  });

  await page.getByRole("button", { name: "자르기" }).click();
  await expect(page.getByTestId("fabric-mode")).toHaveText("crop");

  await expect(page.locator('main[data-dirty="false"]')).toBeVisible();

  const cancelButton = page.getByRole("button", { name: "취소", exact: true });

  // Cancel crop 버튼이 cancel 직후 DOM 에서 사라지므로 카운트는 `window` 에 보관해
  // 노드 제거 후에도 읽을 수 있게 한다. capture phase 로 등록해 React onClick 이
  // 노드를 떼어내기 전에 정확히 한 번 카운트한다.
  await cancelButton.evaluate((node) => {
    const w = window as typeof window & { __rm023CancelClicks?: number };
    w.__rm023CancelClicks = 0;
    node.addEventListener(
      "click",
      () => {
        w.__rm023CancelClicks = (w.__rm023CancelClicks ?? 0) + 1;
      },
      true,
    );
  });

  await cancelButton.focus();
  await page.keyboard.press("Enter");

  // 브라우저 기본 click 이 한 번 발생해야 한다. BUTTON 가드가 빠져 listener 가
  // preventDefault 를 호출했다면 click 이 0 번이 되어 이 단언이 깨진다.
  const clickCount = await page.evaluate(
    () =>
      (window as typeof window & { __rm023CancelClicks?: number })
        .__rm023CancelClicks ?? -1,
  );
  expect(clickCount).toBe(1);

  // 결과적으로 edit 모드 복귀와 dirty 미변경 계약도 함께 유지된다.
  await expect(page.getByTestId("fabric-mode")).toHaveText("edit");
  await expect(page.getByTestId("fabric-crop-rect")).toHaveCount(0);
  await expect(page.locator('main[data-dirty="false"]')).toBeVisible();
});

test("자르기 모드 밖에서는 Enter와 Escape가 crop apply/cancel을 호출하지 않는다", async ({
  page,
}) => {
  await page.goto("/create");

  await page.locator("#editor-drop-file-picker").setInputFiles({
    buffer: WIDE_IMAGE_BUFFER,
    mimeType: "image/svg+xml",
    name: "wide.svg",
  });

  // 처음부터 edit 모드인 상태에서 단축키가 mode 전이를 일으키지 않아야 한다.
  await expect(page.getByTestId("fabric-mode")).toHaveText("edit");

  await page.evaluate(() => {
    document.body.tabIndex = -1;
    document.body.focus();
  });
  await page.keyboard.press("Enter");
  await page.keyboard.press("Escape");

  // edit 모드 그대로이고 Done 버튼은 활성화 상태로 남아 있어야 한다.
  await expect(page.getByTestId("fabric-mode")).toHaveText("edit");
  await expect(
    page.getByRole("button", { name: "완료", exact: true }),
  ).toBeEnabled();
});

test("자르기 적용 실패는 crop overlay를 제거하고 edit 모드 오류로 복구한다", async ({
  page,
}) => {
  await page.goto("/create");

  await page.locator("#editor-drop-file-picker").setInputFiles({
    buffer: WIDE_IMAGE_BUFFER,
    mimeType: "image/svg+xml",
    name: "wide.svg",
  });

  // 회전한 SVG는 vector crop으로 표현할 수 없어 raster export 경로를 탄다.
  // 이 경로의 최종 Fabric toDataURL 실패가 public export_failed로 전이돼야 한다.
  await openRotatePanel(page);
  await page.getByRole("button", { name: "오른쪽으로 회전" }).click();
  await page.getByRole("button", { name: "자르기" }).click();
  await expect(page.getByTestId("fabric-mode")).toHaveText("crop");
  await expect(page.getByTestId("fabric-crop-rect")).toBeVisible();

  await page.evaluate(() => {
    // RM-042 SVG late rasterize 도입 이후 SVG 입력 crop apply는 fabric의 toDataURL이
    // 아니라 raster 라이브러리 내부의 canvas API도 거친다. 한번만 throw하면 라이브러리의
    // feature detection에서 소비되어 실제 export 단계 실패를 만들지 못하므로 override를
    // 유지해 SVG raster와 fabric export 양쪽 어디서 호출하든 강제로 실패시킨다.
    HTMLCanvasElement.prototype.toDataURL = function toDataURL() {
      throw new Error("forced crop export failure");
    };
  });

  await page.getByRole("button", { name: "자르기 적용" }).click();

  await expect(page.getByTestId("fabric-mode")).toHaveText("edit");
  await expect(page.getByTestId("fabric-crop-rect")).toHaveCount(0);
  await expect(page.getByTestId("editor-error-alert")).toContainText(
    "편집한 이미지를 만들지 못했어요",
  );
});

test("도구 모음의 rotate와 flip이 성공하면 dirty가 true로 바뀐다", async ({
  page,
}) => {
  await page.goto("/create");

  await page.locator("#editor-drop-file-picker").setInputFiles({
    buffer: WIDE_IMAGE_BUFFER,
    mimeType: "image/svg+xml",
    name: "wide.svg",
  });

  await expect(page.locator('main[data-dirty="false"]')).toBeVisible();

  await openRotatePanel(page);
  await page.getByRole("button", { name: "오른쪽으로 회전" }).click();
  await expect(page.getByTestId("fabric-active-image")).toHaveAttribute(
    "data-angle",
    "90",
  );
  await expect(page.locator('main[data-dirty="true"]')).toBeVisible();

  // 좁은 화면의 회전 패널은 `원래대로`가 있는 윗줄을 덮으므로 탭을 다시 눌러 닫는다.
  await page.getByRole("button", { name: "회전", exact: true }).click();
  await page.getByRole("button", { name: "원래대로" }).click();
  await expect(page.locator('main[data-dirty="false"]')).toBeVisible();

  await openRotatePanel(page);
  await page.getByRole("button", { name: "좌우 반전" }).click();
  await expect(page.getByTestId("fabric-active-image")).toHaveAttribute(
    "data-flip-x",
    "true",
  );
  await expect(page.locator('main[data-dirty="true"]')).toBeVisible();
});

test("캔버스 Fabric 핸들로 이미지를 이동하면 dirty가 true가 된다", async ({
  page,
}) => {
  await page.goto("/create");

  await page.locator("#editor-drop-file-picker").setInputFiles({
    buffer: WIDE_IMAGE_BUFFER,
    mimeType: "image/svg+xml",
    name: "wide.svg",
  });

  const image = page.getByTestId("fabric-active-image");
  await expect(image).toBeVisible();
  await expect(page.locator('main[data-dirty="false"]')).toBeVisible();

  const before = await image.boundingBox();
  if (!before) throw new Error("Expected active image bounds.");
  const beforeLeft = Math.round(before.x).toString();

  await page.mouse.move(
    before.x + before.width / 2,
    before.y + before.height / 2,
  );
  await page.mouse.down();
  await page.mouse.move(
    before.x + before.width / 2 + 70,
    before.y + before.height / 2 + 20,
  );
  await page.mouse.up();

  await expect
    .poll(async () => {
      const moved = await image.boundingBox();
      return moved ? Math.round(moved.x).toString() : beforeLeft;
    })
    .not.toBe(beforeLeft);
  await expect(page.locator('main[data-dirty="true"]')).toBeVisible();
});

test("캔버스 Fabric 핸들로 이미지 크기를 조절하면 dirty가 true가 된다", async ({
  page,
}) => {
  // RM-081: (b) helper-spec 좌표 — webkit project에서 skip한다.
  // 사유: Fabric scale handle drag가 WebKit pointer event hit-testing 차이로 실패한다. 후속: 위임 없음.
  test.skip(
    test.info().project.name === "webkit",
    "Fabric scale handle drag는 Desktop WebKit pointer event hit-testing 차이로 검증 불가",
  );
  await page.goto("/create");

  await page.locator("#editor-drop-file-picker").setInputFiles({
    buffer: WIDE_IMAGE_BUFFER,
    mimeType: "image/svg+xml",
    name: "wide.svg",
  });

  const image = page.getByTestId("fabric-active-image");
  await expect(image).toBeVisible();
  await expect(page.locator('main[data-dirty="false"]')).toBeVisible();

  const before = await image.boundingBox();
  if (!before) throw new Error("Expected active image bounds.");
  const beforeScaleX = await image.getAttribute("data-scale-x");

  await page.mouse.move(before.x + before.width, before.y + before.height / 2);
  await page.mouse.down();
  await page.mouse.move(
    before.x + before.width + 80,
    before.y + before.height / 2,
  );
  await page.mouse.up();

  if (!beforeScaleX) throw new Error("Expected active image scale probe.");
  await expect(image).not.toHaveAttribute("data-scale-x", beforeScaleX);
  await expect(page.locator('main[data-dirty="true"]')).toBeVisible();
});
