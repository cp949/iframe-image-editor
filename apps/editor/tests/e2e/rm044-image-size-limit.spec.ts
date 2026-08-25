/**
 * RM-044 이미지 크기 한계 정책의 embedded protocol 결과를 검증한다.
 *
 * 6000×4001 PNG처럼 pixel 상한(24MP)을 초과하는 입력이 들어오면
 * imagePipeline의 assertDecodedImagePixelSize가 image_too_large로 거절하고,
 * 그 코드가 다음 세 표면에 모두 노출돼야 한다:
 *  - mock-parent host의 controller.invoke("updateImage", ...) reject 본문
 *  - editor가 보내는 error notify payload (`code: "image_too_large"`)
 *  - editor가 보내는 stateChanged payload (`errorCode: "image_too_large"`)
 *
 * 같은 페이지에서 정상 입력을 다시 load 했을 때 stateChanged.errorCode가
 * null로 복구되고 export 흐름이 다시 metadata를 돌려주는지도 함께 본다.
 * editor는 protocol-status=ready 시점에 이미 errorCode:null인 stateChanged를
 * 한 번 흘려 두므로, 단순 toContainText("errorCode":null)만으로는
 * 복구 전이가 검증되지 않는다. 복구/성공 케이스에서는 트리거 직전의
 * stateChanged 라인 수를 스냅샷으로 잡고, 트리거 이후에 라인 수가 늘어나야만
 * 통과하도록 polling으로 사후 전이만 단언한다.
 *
 * 두 번째 테스트는 24MP 경계 바로 아래(6000×4000)인 PNG를 그대로 흘려 보내
 * `<=` 비교가 통과해야 하는 성공 경계에서 ready → requestImageResult metadata
 * 흐름이 깨지지 않는지 굳혀 둔다. mock-parent는 6000×4001과 6000×4000 두 fixture를
 * mount 시 함께 빌드해 두므로 두 테스트 모두 비싼 toDataURL을 거쳐 간다.
 *
 * 6000×4001 / 6000×4000 canvas는 headless chromium에서 toDataURL/decode 모두
 * 비교적 비싸므로 두 테스트 모두 test.slow()로 default timeout의 3배를 받아 둔다.
 */
import { expect, type Page, test } from "@playwright/test";

/**
 * notify-log 안에서 stateChanged 본문에 `errorCode:null`이 박힌 li 개수를 센다.
 * editor는 ready 진입 시점에 이미 errorCode:null인 stateChanged를 한 번 남기므로,
 * 트리거 직전 baseline 카운트를 잡고 트리거 이후에 카운트가 늘었는지로
 * "사후에 새로 도착한 errorCode:null 전이"만 따로 분리해 단언하기 위한 helper.
 */
async function countErrorCodeNullStateChanges(page: Page): Promise<number> {
  return await page
    .getByTestId("notify-log")
    .locator("li")
    .filter({ hasText: /stateChanged .*"errorCode":null/ })
    .count();
}

test("pixel 제한을 넘는 protocol updateImage는 image_too_large command failure와 error notify를 보낸다", async ({
  page,
}) => {
  // 6000×4001 canvas의 toDataURL과 editor 측 decode/pipeline 검사가 모두
  // headless chromium에서 측정 가능한 시간을 잡아먹는다. default timeout(30s)
  // 안에 끝날 가능성이 높지만, 안전 폭을 두기 위해 slow로 표시해 3배 timeout을 받는다.
  test.slow();

  await page.goto("/mock-parent");
  await expect(page.getByTestId("protocol-status")).toHaveText("ready");

  await page.getByTestId("command-update-too-large-png").click();

  // mock-parent host 측 controller.invoke reject 로깅 라인.
  // catch가 받은 error 객체는 orchestration이 만든 { code, message, command } shape이므로
  // base64 본문이 직렬화에 섞이지 않는다.
  await expect(page.getByTestId("notify-log")).toContainText(
    /invoke updateTooLargePng error .*"code":"image_too_large"/,
  );

  // editor 측 lifecycle error notify가 같은 코드로 도착한다.
  await expect(page.getByTestId("notify-log")).toContainText(
    /error .*"code":"image_too_large"/,
  );

  // stateChanged payload에도 errorCode가 image_too_large로 박혀야 한다.
  // host UI는 editor state union 그대로를 직렬화해 log에 남기므로 정규식으로 잡는다.
  await expect(page.getByTestId("notify-log")).toContainText(
    /stateChanged .*"errorCode":"image_too_large"/,
  );

  // 같은 mock-parent 세션에서 정상 SVG를 다시 보낸다.
  // beginUpdateImage가 errorCode를 정리하면 stateChanged에 errorCode:null이 다시 흘러야 하고,
  // editor frame은 Ready to edit 상태로 들어와 Apply 가능 상태가 된다.
  // editor는 ready 진입 시점에도 errorCode:null stateChanged를 한 번 남기므로,
  // 단순 toContainText로는 복구 전이를 검증할 수 없다. 트리거 직전 카운트를 스냅샷한 뒤
  // polling으로 카운트가 늘어나는지를 확인해 "복구 click 이후에 새로 도착한"
  // errorCode:null 전이가 실제로 emit 됐는지만 단언한다.
  const recoveryBaseline = await countErrorCodeNullStateChanges(page);

  await page.getByTestId("command-update-image").click();

  await expect
    .poll(() => countErrorCodeNullStateChanges(page))
    .toBeGreaterThan(recoveryBaseline);

  const editorFrame = page.frameLocator('[data-testid="editor-frame"]');
  await expect(editorFrame.getByTestId("fabric-active-image")).toBeVisible();
});

test("제한 이하 large PNG는 load 후 requestImageResult metadata를 반환한다", async ({
  page,
}) => {
  // RM-044 정책의 성공 경계(6000×4000 = 정확히 24MP)에서 pipeline이 그대로
  // 통과해 ready → requestImageResult 흐름이 metadata를 돌려주는지 본다.
  // 6000×4001 실패 fixture와 같은 그리기 절차에 행 한 줄만 줄여 둔 것이라
  // assertDecodedImagePixelSize의 `<=` 비교 경계에 정확히 닿는다.
  // 해당 canvas도 mount 시 한 번 더 toDataURL을 돌리므로 slow timeout을 받는다.
  test.slow();

  await page.goto("/mock-parent");
  await expect(page.getByTestId("protocol-status")).toHaveText("ready");

  // ready 진입 시점에 흘러간 errorCode:null stateChanged 라인을 baseline으로 잡는다.
  // load 트리거 이후 카운트가 늘어야만 RM-044 정책이 6000×4000을 정상 입력으로
  // 통과시키고 새로운 stateChanged를 emit 했다고 단언할 수 있다.
  const successBaseline = await countErrorCodeNullStateChanges(page);

  await page.getByTestId("command-update-max-edge-png").click();

  const editorFrame = page.frameLocator('[data-testid="editor-frame"]');
  await expect(editorFrame.getByTestId("fabric-active-image")).toBeVisible();

  // 정상 입력 처리 직후에는 stateChanged.errorCode가 null이어야 한다.
  // baseline 대비 카운트가 증가했는지로 사후 전이만 분리해서 본다. 또한 같은 흐름에서
  // image_too_large가 단 한 번도 등장하지 않아야 한다 (RM-044 정책이 6000×4000 경계를
  // 잘못 거절하지 않는다는 음성 회귀 표면).
  await expect
    .poll(() => countErrorCodeNullStateChanges(page))
    .toBeGreaterThan(successBaseline);
  await expect(page.getByTestId("notify-log")).not.toContainText(
    /"errorCode":"image_too_large"/,
  );

  await page.getByTestId("command-request-result").click();

  // requestImageResult 응답은 mock-parent helper formatImageResult가
  // `requestImageResult <prefix> WxH image/png` 패턴으로 남긴다.
  // metadata가 도착했다는 사실만 잡고 정확한 width/height는 다른 spec이 검증한다.
  await expect(page.getByTestId("notify-log")).toContainText(
    /requestImageResult .* \d+x\d+ image\/png/,
  );
});
