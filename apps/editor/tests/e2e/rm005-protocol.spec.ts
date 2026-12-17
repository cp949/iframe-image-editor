/**
 * RM-005 iframecall 기반 Image Editor protocol adapter의 embedded 통합 흐름을 검증한다.
 * mock parent에서 ready/stateChanged 순서, command response, metadata, error/cancel notify를 확인한다.
 */
import { expect, type Frame, type Page, test } from "@playwright/test";
import { openRotatePanel } from "./helpers/editorCreate";

declare global {
  interface Window {
    __rm005IframecallEvents: string[];
  }
}

/**
 * 페이지 로드 전 raw postMessage tap을 설치한다.
 * mock-parent UI 상태가 아니라 실제 iframecall notify 도착 순서를 검증하기 위해 사용한다.
 */
async function installRawIframecallTap(page: Page) {
  await page.addInitScript(() => {
    Object.defineProperty(window, "__rm005IframecallEvents", {
      configurable: true,
      value: [],
    });
    window.addEventListener("message", (event) => {
      const data = event.data as { protocol?: unknown; event?: unknown };
      if (data?.protocol === "iframecall" && typeof data.event === "string") {
        (window.__rm005IframecallEvents as string[]).push(data.event);
      }
    });
  });
}

/**
 * raw postMessage tap에 쌓인 iframecall notify event 이름을 읽는다.
 * initial stateChanged와 ready ordering처럼 UI log가 끼면 안 되는 검증에 사용한다.
 */
async function getRawIframecallEvents(page: Page) {
  return page.evaluate(() => window.__rm005IframecallEvents as string[]);
}

/**
 * mock-parent 안의 editor iframe content frame을 얻는다.
 * 브라우저 API를 monkey patch하는 failure fixture에서 iframe 내부 window에 접근할 때 사용한다.
 */
async function getEditorContentFrame(page: Page): Promise<Frame> {
  const iframeHandle = await page.getByTestId("editor-frame").elementHandle();
  const frame = await iframeHandle?.contentFrame();
  if (!frame) throw new Error("editor iframe을 찾지 못했다.");
  return frame;
}

test("초기 stateChanged가 ready보다 먼저 기록된다", async ({ page }) => {
  await installRawIframecallTap(page);
  await page.goto("/mock-parent");

  await expect(page.getByTestId("protocol-status")).toHaveText("ready");
  await expect(page.getByTestId("notify-log")).toContainText("stateChanged");
  await expect(page.getByTestId("notify-log")).toContainText("ready");

  const events = await getRawIframecallEvents(page);
  const stateIndex = events.indexOf("stateChanged");
  const readyIndex = events.indexOf("ready");

  expect(stateIndex).toBeGreaterThanOrEqual(0);
  expect(readyIndex).toBeGreaterThan(stateIndex);
});

test("모드 전환 후 이전 iframe의 terminated가 새 controller를 종료하지 않는다", async ({
  page,
}) => {
  await page.goto("/mock-parent");
  await expect(page.getByTestId("protocol-status")).toHaveText("ready");

  await page.getByTestId("mode-edit").click();
  await expect(page.getByTestId("protocol-status")).toHaveText("ready");

  const editorFrame = page.frameLocator('[data-testid="editor-frame"]');
  await expect(editorFrame.locator('main[data-route="edit"]')).toBeVisible();

  await page.getByTestId("command-update-image").click();
  await expect(editorFrame.getByTestId("fabric-active-image")).toBeVisible();
  await expect(page.getByTestId("protocol-status")).toHaveText("ready");

  const logs = await page
    .getByTestId("notify-log")
    .locator("li")
    .allTextContents();
  expect(logs.some((log) => log.includes("invoke updateImage error"))).toBe(
    false,
  );
});

test("컨트롤러 command 호출은 이미지 결과 metadata를 response로 반환한다", async ({
  page,
}) => {
  await page.goto("/mock-parent");
  await expect(page.getByTestId("protocol-status")).toHaveText("ready");

  await page.getByTestId("command-update-image").click();
  const editorFrame = page.frameLocator('[data-testid="editor-frame"]');
  await expect(editorFrame.getByTestId("fabric-active-image")).toBeVisible();

  const logsBeforeExport = await page
    .getByTestId("notify-log")
    .locator("li")
    .count();
  await page.getByTestId("command-request-result").click();
  // mock-parent 기본 fixture는 SVG이고 변형이 없으므로 preferred export는 SVG-safe 결과로 응답한다.
  // 이 테스트는 preferred 정책이 command response까지 그대로 흐르는지를 검증하는 표면이라
  // PNG metadata 보존을 위해 fallback transform을 추가하지 않는다.
  await expect(page.getByTestId("notify-log")).toContainText(
    /requestImageResult data:image\/svg\+xml/,
  );

  const result = await page.getByTestId("latest-image-result").textContent();
  const metadataText = await page
    .getByTestId("latest-image-result-metadata")
    .textContent();
  expect(result).toMatch(/^data:image\/svg\+xml/);
  expect(metadataText).not.toBe("");

  const metadata = JSON.parse(metadataText ?? "{}") as {
    width: number;
    height: number;
    mimeType: string;
  };
  expect(metadata.mimeType).toBe("image/svg+xml");
  expect(metadata.width).toBeGreaterThan(0);
  expect(metadata.height).toBeGreaterThan(0);

  const logs = await page
    .getByTestId("notify-log")
    .locator("li")
    .allTextContents();
  const exportLogs = logs.slice(logsBeforeExport);
  const busyIndex = exportLogs.findIndex(
    (log) => log.includes("stateChanged") && log.includes('"isLoading":true'),
  );
  expect(busyIndex).toBeGreaterThanOrEqual(0);
  const idleIndex =
    busyIndex +
    1 +
    exportLogs
      .slice(busyIndex + 1)
      .findIndex(
        (log) =>
          log.includes("stateChanged") && log.includes('"isLoading":false'),
      );
  expect(idleIndex).toBeGreaterThan(busyIndex);
  // imageResult notify는 host 주도 command response가 닫는 경로에서 추가되어선 안 된다.
  // preferred 정책 도입 후에도 command response/notify 중복 방지 정책은 유지되어야 한다.
  expect(logs.some((log) => log.startsWith("imageResult "))).toBe(false);
});

test("자르기 진입 직후 stateChanged payload는 mode=crop, canApply=false, canCancelCrop=true 로 노출된다", async ({
  page,
}) => {
  // RM-060: crop 진입 시 host shell 이 외부 Apply 를 비활성화하고 Cancel 만 노출하려면
  // protocol payload 자체에서 mode/canApply/canCancelCrop 세 값이 한 라인에서 함께 관찰되어야 한다.
  // reducer 단언은 editorReducer.test.ts, mapper 단언은 protocol.test.ts 가 담당하고,
  // 이 e2e 는 실제 iframe → host notify 라인까지 동일한 계약이 도달하는지 끝단에서 본다.
  await page.goto("/mock-parent");
  await expect(page.getByTestId("protocol-status")).toHaveText("ready");

  await page.getByTestId("command-update-image").click();
  const editorFrame = page.frameLocator('[data-testid="editor-frame"]');
  await expect(editorFrame.getByTestId("fabric-active-image")).toBeVisible();

  const logsBeforeCrop = await page
    .getByTestId("notify-log")
    .locator("li")
    .allTextContents();

  await editorFrame.getByRole("button", { name: "자르기" }).click();
  await expect(editorFrame.getByTestId("fabric-mode")).toHaveText("crop");

  await expect
    .poll(async () => {
      const logs = await page
        .getByTestId("notify-log")
        .locator("li")
        .allTextContents();
      const newLogs = logs.slice(logsBeforeCrop.length);
      return newLogs.some(
        (line) =>
          line.includes("stateChanged") &&
          line.includes('"mode":"crop"') &&
          line.includes('"canApply":false') &&
          line.includes('"canCancelCrop":true'),
      );
    })
    .toBe(true);
});

test("자르기 모드 중 host requestImageResult는 not_applicable로 거부되고 imageResult를 만들지 않는다", async ({
  page,
}) => {
  // RM-023: crop 모드는 final export 가능 상태가 아니므로 host external Apply 가
  // 실수로 requestImageResult 를 호출해도 not_applicable 로 reject 되어야 한다.
  // 또한 crop 모드를 그대로 유지하고 imageResult notify 도 추가되지 않아야 한다.
  await page.goto("/mock-parent");
  await expect(page.getByTestId("protocol-status")).toHaveText("ready");

  await page.getByTestId("command-update-image").click();
  const editorFrame = page.frameLocator('[data-testid="editor-frame"]');
  await expect(editorFrame.getByTestId("fabric-active-image")).toBeVisible();

  await editorFrame.getByRole("button", { name: "자르기" }).click();
  await expect(editorFrame.getByTestId("fabric-mode")).toHaveText("crop");

  const logsBeforeRequest = await page
    .getByTestId("notify-log")
    .locator("li")
    .allTextContents();

  await page.getByTestId("command-request-result").click();

  // mock-parent는 reject 사유를 `invoke requestImageResult error <JSON>`로 기록한다.
  await expect(page.getByTestId("notify-log")).toContainText(
    /invoke requestImageResult error .*not_applicable/,
  );
  await expect(page.getByTestId("notify-log")).toContainText(
    /invoke requestImageResult error .*Cannot export while in crop mode/,
  );

  // crop 모드 자체는 그대로 유지된다.
  await expect(editorFrame.getByTestId("fabric-mode")).toHaveText("crop");
  await expect(editorFrame.getByTestId("fabric-crop-rect")).toBeVisible();

  // imageResult notify 도, requestImageResult 성공 라인도 새로 들어와선 안 된다.
  // preferred 정책에서는 PNG/SVG 둘 다 가능하므로 prefix가 아니라 success label로 판정한다.
  const logsAfterRequest = await page
    .getByTestId("notify-log")
    .locator("li")
    .allTextContents();
  const newLogs = logsAfterRequest.slice(logsBeforeRequest.length);
  expect(
    newLogs.some((line) => line.startsWith("requestImageResult data:")),
  ).toBe(false);
  // RM-062: not_applicable은 command response error로만 끝나야 한다.
  // lifecycle error notify(`error <payload>`)가 새로 추가되면 host가 두 표면을
  // 분리해 처리할 수 없으므로 음성 회귀 표면으로 함께 잠근다.
  expect(
    newLogs.some(
      (line) => line.startsWith("error ") && line.includes("not_applicable"),
    ),
  ).toBe(false);
});

test("자르기 적용 실패는 export_failed stateChanged와 error notify를 함께 보낸다", async ({
  page,
}) => {
  await page.goto("/mock-parent");
  await expect(page.getByTestId("protocol-status")).toHaveText("ready");

  await page.getByTestId("command-update-image").click();
  const editorFrame = page.frameLocator('[data-testid="editor-frame"]');
  await expect(editorFrame.getByTestId("fabric-active-image")).toBeVisible();

  // 회전한 SVG는 vector crop으로 표현할 수 없어 raster export 경로를 탄다.
  // 이 경로의 최종 Fabric toDataURL 실패가 protocol export_failed로 전이돼야 한다.
  await openRotatePanel(editorFrame);
  await editorFrame.getByRole("button", { name: "오른쪽으로 회전" }).click();
  await editorFrame.getByRole("button", { name: "자르기" }).click();
  await expect(editorFrame.getByTestId("fabric-mode")).toHaveText("crop");

  const frame = await getEditorContentFrame(page);
  await frame.evaluate(() => {
    HTMLCanvasElement.prototype.toDataURL = function toDataURL(): string {
      throw new Error("forced crop export failure");
    };
  });

  await editorFrame.getByRole("button", { name: "자르기 적용" }).click();

  await expect(
    editorFrame.getByTestId("editor-error-alert"),
  ).toContainText("편집한 이미지를 만들지 못했어요");
  await expect(page.getByTestId("notify-log")).toContainText(
    /stateChanged .*"errorCode":"export_failed"/,
  );
  await expect(page.getByTestId("notify-log")).toContainText(
    /error .*export_failed/,
  );
});

test("디코드 실패와 cancel 동작이 public notify로 관찰된다", async ({
  page,
}) => {
  await page.goto("/mock-parent");
  await expect(page.getByTestId("protocol-status")).toHaveText("ready");

  await page.getByTestId("command-update-invalid-image").click();
  await expect(page.getByTestId("notify-log")).toContainText(
    /error .*image_decode_failed/,
  );
  await expect(page.getByTestId("notify-log")).toContainText(
    /invoke updateInvalidImage error .*image_decode_failed/,
  );

  await page.getByTestId("command-update-image").click();
  const editorFrame = page.frameLocator('[data-testid="editor-frame"]');
  await expect(editorFrame.getByTestId("fabric-active-image")).toBeVisible();
  await editorFrame.getByRole("button", { name: "편집 취소" }).click();

  await expect(page.getByTestId("notify-log")).toContainText("cancel");
});

test("host cancel command 호출은 cancel notify를 보내고 imageResult를 만들지 않는다", async ({
  page,
}) => {
  // host의 외부 Cancel은 standalone Cancel 버튼과 같은 invalidation helper를 공유한다.
  // mock-parent의 command-cancel 버튼은 controller.invoke("cancel", [])를 그대로 호출하므로
  // iframe → host cancel notify와 command success log가 함께 기록되고, imageResult는 새로 생기지 않아야 한다.
  await page.goto("/mock-parent");
  await expect(page.getByTestId("protocol-status")).toHaveText("ready");

  await page.getByTestId("command-update-image").click();
  const editorFrame = page.frameLocator('[data-testid="editor-frame"]');
  await expect(editorFrame.getByTestId("fabric-active-image")).toBeVisible();

  // cancel 직전 log snapshot. cancel 이후 추가된 라인만 imageResult 부재 검증에 사용한다.
  const logsBeforeCancel = await page
    .getByTestId("notify-log")
    .locator("li")
    .allTextContents();

  await page.getByTestId("command-cancel").click();

  // 두 라인이 추가된다: iframe → host의 raw "cancel" notify와, mock-parent의 "invoke cancel ok" log.
  await expect(page.getByTestId("notify-log")).toContainText(
    "invoke cancel ok",
  );
  // exact "cancel" 라벨 라인이 추가되었는지(다른 cancel 관련 라인과 헷갈리지 않게) 직접 확인한다.
  await expect
    .poll(async () => {
      const logs = await page
        .getByTestId("notify-log")
        .locator("li")
        .allTextContents();
      const newLogs = logs.slice(logsBeforeCancel.length);
      return newLogs.some((line) => line.trim() === "cancel");
    })
    .toBe(true);

  // controller가 살아 있어야 한다. cancel은 terminated를 일으키지 않는다.
  await expect(page.getByTestId("protocol-status")).toHaveText("ready");

  // cancel은 image result를 만들지 않는다. snapshot 이후 추가된 라인 중 imageResult prefix가 없어야 한다.
  const logsAfterCancel = await page
    .getByTestId("notify-log")
    .locator("li")
    .allTextContents();
  const exportLogs = logsAfterCancel.slice(logsBeforeCancel.length);
  expect(exportLogs.some((line) => line.startsWith("imageResult "))).toBe(
    false,
  );
});
