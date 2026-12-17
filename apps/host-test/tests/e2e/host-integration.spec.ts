/**
 * host-test 앱의 e2e baseline.
 * host shell(http://localhost:3320)이 editor iframe(http://localhost:3310/create?ui=embedded)을
 * 마운트하고 ready 신호까지 끝나는 controller lifecycle을 검증한다.
 * 후속 TASK(fixture 흐름, local input, error flow)도 같은 파일에 추가될 예정이므로
 * 공통 helper는 이 파일 안에 둔다.
 */
import { expect, type Locator, type Page, test } from "@playwright/test";

/**
 * controller-status testid가 ready 라벨로 안정화될 때까지 기다린다.
 * 기본 default fixture가 자동 적용되더라도 ready notify 자체는 image load와 무관하게 도달해야 하므로,
 * baseline smoke와 후속 fixture/local 흐름 모두 이 helper로 ready 동기화 시점을 통일한다.
 */
async function waitForControllerReady(page: Page) {
  await expect(page.getByTestId("controller-status")).toHaveText("ready 완료");
}

/**
 * editor-state dl에서 dt 라벨에 대응하는 dd 텍스트를 읽는다.
 * dl 자체가 아직 mount되지 않았다면 caller가 dl 가시성을 먼저 보장해야 한다.
 * boolean 값(canApply/isLoading/hasImage 등)은 host UI가 String(...)으로 직렬화하므로
 * 호출자는 "true"/"false" 문자열로 비교한다.
 */
async function readEditorStateValue(page: Page, label: string) {
  return page
    .getByTestId("editor-state")
    .locator(`dt:has-text("${label}") + dd`)
    .innerText();
}

/**
 * image-result-meta dl에서 dt 라벨에 대응하는 dd 텍스트를 읽는다.
 * 라벨은 HostTestPanels가 사용하는 영문 라벨(source/width/height/mimeType/value preview/value length/received) 그대로 넘긴다.
 * 호출자는 width/height 같은 숫자 비교가 필요하면 본 helper의 결과를 Number로 변환해 사용한다.
 */
async function readResultMetaValue(page: Page, label: string) {
  return page
    .getByTestId("image-result-meta")
    .locator(`dt:has-text("${label}") + dd`)
    .innerText();
}

/**
 * fixture selector에서 id를 골라 Load selected fixture 버튼을 누르는 시퀀스.
 * TASK-03도 같은 spec 파일에 들어와 같은 시퀀스를 재사용할 예정이라 helper로 둔다.
 * load 결과 검증(last-fixture-outcome 등)은 호출자에 남겨 두어 helper가 단일 책임을 유지하게 한다.
 */
async function loadFixture(page: Page, fixtureId: string) {
  await page.getByTestId("fixture-selector").selectOption(fixtureId);
  await page.getByTestId("load-selected-fixture").click();
}

/**
 * preview <img>를 브라우저 컨텍스트 안에서 디코드해 naturalWidth/Height만 Node로 돌려준다.
 * data URL 본문을 테스트 runner 인자나 실패 메시지로 끌어올리지 않기 위해 element locator에서 직접 읽는다.
 */
async function decodePreviewNaturalSize(preview: Locator) {
  return preview.evaluate(
    async (element) =>
      new Promise<{ width: number; height: number }>((resolve, reject) => {
        if (!(element instanceof HTMLImageElement)) {
          reject(new Error("preview 요소가 image가 아니다."));
          return;
        }
        const image = new Image();
        image.onload = () =>
          resolve({ width: image.naturalWidth, height: image.naturalHeight });
        image.onerror = () => reject(new Error("preview data URL decode 실패"));
        image.src = element.src;
      }),
  );
}

/**
 * 1×1 transparent greyscale+alpha PNG (host-side guard만 통과시키기 위한 최소 PNG) byte buffer.
 * setInputFiles/DataTransfer 양쪽이 같은 buffer를 사용해 host helper가
 * "image/* MIME 통과 + byteSize > 0" guard를 그대로 넘기게 한다.
 * base64 본문은 testid 캡처/메시지에 노출되지 않도록 helper 내부에서만 디코드한다.
 */
function buildSyntheticPngBuffer(): Buffer {
  const base64 =
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkAAIAAAoAAv/lxKUAAAAASUVORK5CYII=";
  return Buffer.from(base64, "base64");
}

/**
 * synthetic File buffer를 local-drop-zone에 drop event로 떨어뜨린다.
 * Playwright는 native OS drag&drop을 직접 지원하지 않아서 page 내부에서
 * DataTransfer/File을 만든 뒤 dispatchEvent로 dragenter→dragover→drop을 흘려 준다.
 * Buffer는 number[]로 변환해 evaluateHandle 직렬화 경로를 통과시킨다.
 */
async function dropImageFileOnZone(
  page: Page,
  buffer: Buffer,
  fileName: string,
  mimeType: string,
) {
  const dataTransfer = await page.evaluateHandle(
    ({ data, fileName: name, mimeType: type }) => {
      const dt = new DataTransfer();
      const file = new File([new Uint8Array(data)], name, { type });
      dt.items.add(file);
      return dt;
    },
    { data: Array.from(buffer), fileName, mimeType },
  );
  const zone = page.getByTestId("local-drop-zone");
  await zone.dispatchEvent("dragenter", { dataTransfer });
  await zone.dispatchEvent("dragover", { dataTransfer });
  await zone.dispatchEvent("drop", { dataTransfer });
  await dataTransfer.dispose();
}

/**
 * last-local-image-summary dl에서 dt 라벨에 대응하는 dd 텍스트를 읽는다.
 * fixture summary와 dt 라벨 셋이 다르므로 editor-state/result-meta helper와는 별도로 두어
 * 호출자가 어느 dl을 읽고 있는지 명시적으로 드러나게 한다.
 */
async function readLocalImageSummaryValue(page: Page, label: string) {
  return page
    .getByTestId("last-local-image-summary")
    .locator(`dt:has-text("${label}") + dd`)
    .innerText();
}

// host shell 진입 시 controller-status가 ready로 안정화될 때까지 한 곳에서 동기화한다.
// 모든 e2e가 같은 진입 조건에서 출발해 fixture/local snapshot이 이전 테스트에 오염되지 않게 한다.
test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await expect(page.getByTestId("host-editor-frame")).toBeVisible();
  await waitForControllerReady(page);
});

test("host shell이 editor iframe을 띄우고 controller-status가 ready 완료가 된다", async ({
  page,
}) => {
  // beforeEach에서 host-editor-frame 가시성과 controller-status ready 완료를 이미 검증했다.
  // 이 테스트는 진입 baseline을 대표하는 자리이므로 같은 단언을 명시적으로 한 번 더 굳혀 둔다.
  await expect(page.getByTestId("host-editor-frame")).toBeVisible();
  await expect(page.getByTestId("controller-status")).toHaveText("ready 완료");
});

test("RM-063: host-editor-frame의 sandbox attribute는 권장 token 셋 allow-scripts allow-same-origin이다", async ({
  page,
}) => {
  // sandbox attribute 정확값을 단언한다.
  // allow-same-origin이 빠지면 iframe origin이 null이 되어 postMessage targetOrigin 검사가
  // 실패하고 ready notify가 host에 도달하지 못해 controller lifecycle 전체가 깨진다.
  // token 순서(allow-scripts → allow-same-origin)도 고정해 무의식적 변경을 즉시 포착한다.
  const sandboxValue = await page
    .getByTestId("host-editor-frame")
    .getAttribute("sandbox");
  expect(sandboxValue).toBe("allow-scripts allow-same-origin");
});

test("RM-060 첫 진입 baseline: editor-state는 canApply=false/isLoading=false/errorCode=null이고 외부 Apply는 비활성화된다", async ({
  page,
}) => {
  // controller-status가 ready 완료에 도달했다는 사실은 editor가 initial stateChanged를
  // 이미 보냈다는 뜻이다 (editor 쪽 sendInitialStateThenReady가 stateChanged → ready 순서를 강제한다).
  // 따라서 editor-state dl은 fixture를 한 번도 load하지 않은 진입 baseline에서도 mount되어 있어야 한다.
  await expect(page.getByTestId("editor-state")).toBeVisible();

  // baseline 신호 셋: 이미지가 없는 editor가 host에 약속하는 최소 상태.
  // 어느 한 항목이라도 빠지면 host의 외부 Apply gating 규칙(stateChanged 의존)이 실제와 어긋난다.
  expect(await readEditorStateValue(page, "hasImage")).toBe("false");
  expect(await readEditorStateValue(page, "canApply")).toBe("false");
  expect(await readEditorStateValue(page, "isLoading")).toBe("false");
  expect(await readEditorStateValue(page, "errorCode")).toBe("null");

  // 성공 입력 컨텍스트가 없고 editor-state.canApply=false이므로 외부 Apply는 disabled여야 한다.
  // 이 단언은 RM-060 완료 기준의 "host는 stateChanged 신호로 외부 액션을 잠근다" 규칙을 e2e에서 굳힌다.
  await expect(page.getByTestId("external-apply")).toBeDisabled();
});

test("host iframe 내부는 header/file picker 없이 embedded 편집 toolbar를 렌더한다", async ({
  page,
}) => {
  // host shell의 기본 iframe URL은 /create?ui=embedded다.
  // RM-020 이후 iframe 내부는 main[data-ui="embedded"][data-route="create"]를 노출하고
  // editor의 host 중복 chrome(header, file picker, drop file picker)이 DOM에서 사라진다.
  // crop 같은 canvas 편집 도구는 iframe 내부 책임이므로 footer toolbar에 남아야 한다.
  // host shell의 외부 액션/입력(local-file-input, local-drop-zone, external-apply 등)은 iframe 바깥에서 그대로 유지되므로
  // 이 단언은 iframe frame locator로 좁혀 host DOM과 충돌하지 않게 한다.
  const editorFrame = page.frameLocator('[data-testid="host-editor-frame"]');

  await expect(
    editorFrame.locator('main[data-ui="embedded"][data-route="create"]'),
  ).toBeVisible();
  await expect(editorFrame.locator("header")).toHaveCount(0);
  await expect(editorFrame.locator("footer")).toHaveCount(1);
  await expect(
    editorFrame.getByRole("button", { name: "자르기" }),
  ).toBeVisible();
  await expect(editorFrame.locator("#editor-replace-file-picker")).toHaveCount(
    0,
  );
  await expect(editorFrame.locator("#editor-drop-file-picker")).toHaveCount(0);
});

test("host iframe embedded toolbar의 Crop 버튼은 crop mode action을 연다", async ({
  page,
}) => {
  await loadFixture(page, "basic-png");

  const editorFrame = page.frameLocator('[data-testid="host-editor-frame"]');
  await expect(
    editorFrame.getByRole("button", { name: "자르기" }),
  ).toBeEnabled();
  await editorFrame.getByRole("button", { name: "자르기" }).click();

  await expect(editorFrame.getByTestId("fabric-mode")).toHaveText("crop");
  const cropActions = editorFrame.getByRole("region", { name: "자르기 작업" });
  await expect(cropActions).toBeVisible();
  await expect(
    cropActions.getByRole("button", { name: "자르기 적용" }),
  ).toBeVisible();
  await expect(
    cropActions.getByRole("button", { name: "취소", exact: true }),
  ).toBeVisible();
});

/**
 * RM-024 wheel zoom 회귀를 host-test 에서 잡는 이유:
 * editor 앱의 `/mock-parent` 는 iframe 을 `?iframeToken=_standalone` 로 띄워
 * standalone shell 만 노출하므로, embedded shell 안에서 wheel zoom 이 host
 * chrome 을 다시 끼워 넣지 않는지 검증할 수 없다. 반면 host-test 앱은 실제로
 * `http://localhost:3310/create?ui=embedded` 를 iframe 에 마운트하고 fixture
 * 흐름까지 갖추고 있어, 이미지가 로드된 embedded shell 에 대해 wheel zoom 을
 * 실행한 뒤 image 표시 크기 증가와 host chrome 부재를 동시에 확인할 수 있는
 * 유일한 자리이다.
 */
test("host iframe 내부 wheel zoom은 image 표시 크기를 키우고 host chrome을 다시 만들지 않는다", async ({
  page,
}) => {
  await loadFixture(page, "basic-png");

  const editorFrame = page.frameLocator('[data-testid="host-editor-frame"]');
  const image = editorFrame.getByTestId("fabric-active-image");
  await expect(image).toBeVisible();

  const before = await image.boundingBox();
  if (!before) throw new Error("Expected embedded active image bounds.");

  // iframe 내부 viewport 위에서 native wheel listener 가 두 번 호출되도록 하여
  // 충분히 큰 표시 배율 변화를 만든다. boundary 규칙상 editor 측 helper 를
  // import 하지 않고 dispatchEvent 시퀀스를 인라인으로 둔다.
  const canvasInFrame = editorFrame.locator(
    '[data-testid="fabric-editor-canvas"]',
  );
  await canvasInFrame.evaluate((canvasEl) => {
    const viewport = canvasEl.parentElement ?? canvasEl;
    const rect = viewport.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    for (let i = 0; i < 2; i += 1) {
      viewport.dispatchEvent(
        new WheelEvent("wheel", {
          bubbles: true,
          cancelable: true,
          deltaY: -120,
          clientX: cx,
          clientY: cy,
        }),
      );
    }
  });

  const after = await image.boundingBox();
  if (!after)
    throw new Error("Expected embedded active image bounds after wheel zoom.");
  expect(after.width).toBeGreaterThan(before.width + 10);
  expect(after.height).toBeGreaterThan(before.height + 5);

  // wheel zoom 이후에도 embedded iframe 내부는 host 중복 chrome 을 새로 만들지
  // 않아야 하고, image scale 자체는 변하지 않아야 한다 (zoom 은 viewport
  // 표시 배율만 바꾼다는 RM-024 계약).
  await expect(editorFrame.locator("header")).toHaveCount(0);
  await expect(editorFrame.locator("footer")).toHaveCount(1);
  await expect(editorFrame.locator("#editor-replace-file-picker")).toHaveCount(
    0,
  );
  await expect(editorFrame.locator("#editor-drop-file-picker")).toHaveCount(0);
  await expect(
    editorFrame.getByRole("region", { name: "자르기 작업" }),
  ).toHaveCount(0);
  expect(Number(await image.getAttribute("data-scale-x"))).toBeCloseTo(1, 3);
  expect(Number(await image.getAttribute("data-scale-y"))).toBeCloseTo(1, 3);

  // wheel zoom 은 viewport 표시 배율만 바꾸므로 외부 Apply 결과 PNG 크기는
  // Basic PNG fixture의 원본 8x8 metadata/decoded size를 그대로 유지해야 한다.
  await expect(page.getByTestId("external-apply")).toBeEnabled();
  await page.getByTestId("external-apply").click();
  await expect(page.getByTestId("image-result-meta")).toBeVisible();
  await expect(page.getByTestId("image-result-preview")).toBeVisible();

  const metaWidth = Number(await readResultMetaValue(page, "width"));
  const metaHeight = Number(await readResultMetaValue(page, "height"));
  expect(metaWidth).toBe(8);
  expect(metaHeight).toBe(8);

  const decoded = await decodePreviewNaturalSize(
    page.getByTestId("image-result-preview"),
  );
  expect(decoded).toEqual({ width: 8, height: 8 });
});

test("Basic PNG fixture를 load한 뒤 외부 Apply가 export metadata를 반환한다", async ({
  page,
}) => {
  // 첫 진입 시점에는 아직 fixture를 load하지 않았으므로 hasCurrentSuccessfulInput=false라
  // editor-state.canApply와 무관하게 external-apply는 disabled 상태여야 한다.
  // 이 단언은 "Apply 활성화는 host의 입력 컨텍스트와 stateChanged의 교차 결과"라는 규칙을 e2e에서 한 번 잡아 준다.
  await expect(page.getByTestId("external-apply")).toBeDisabled();

  await loadFixture(page, "basic-png");

  // load가 끝나면 last-command/last-fixture-outcome 두 라인이 같은 시점에 정상 케이스로 갱신된다.
  // last-command는 timestamp가 매번 달라지므로 contain 매처로 핵심 라벨만 검증한다.
  await expect(page.getByTestId("last-command")).toContainText(
    "마지막 command: updateImage / 성공",
  );
  await expect(page.getByTestId("last-fixture-outcome")).toContainText(
    "성공 · Apply로 export metadata 확인 가능",
  );

  // editor가 stateChanged로 canApply=true, hasImage=true를 알리면 host가 dl에 그대로 반영한다.
  // dl 자체가 아직 mount되지 않은 race를 피하기 위해 dl 가시성을 먼저 polling 한다.
  await expect(page.getByTestId("editor-state")).toBeVisible();
  await expect.poll(() => readEditorStateValue(page, "canApply")).toBe("true");
  expect(await readEditorStateValue(page, "hasImage")).toBe("true");
  // RM-060: external-apply 활성화는 stateChanged.canApply=true 단독이 아니라 isLoading=false,
  // errorCode=null 신호도 동시에 만족해야 한다. 정상 load 직후 세 신호가 모두 정상 라벨로 정착했는지 함께 굳혀 둔다.
  expect(await readEditorStateValue(page, "isLoading")).toBe("false");
  expect(await readEditorStateValue(page, "errorCode")).toBe("null");

  // canApply=true가 도착해야 external-apply가 enabled로 전환된다.
  await expect(page.getByTestId("external-apply")).toBeEnabled();

  await page.getByTestId("external-apply").click();

  // Apply가 끝나면 image-result-panel과 그 안의 meta dl, preview img가 모두 채워진다.
  await expect(page.getByTestId("image-result-panel")).toBeVisible();
  await expect(page.getByTestId("image-result-meta")).toBeVisible();
  await expect(page.getByTestId("image-result-preview")).toBeVisible();

  // RM-061: 외부 Apply 응답으로 들어온 결과는 source="response" 라벨로 굳어져 있어야
  // notification 채널에서 push된 결과와 host UI에서 명확히 구분된다.
  expect(await readResultMetaValue(page, "source")).toBe("response");

  // metadata는 mimeType=image/png 이고 Basic PNG fixture의 export 결과인 8x8을 정확히 보고해야 한다.
  // dt 라벨(영문)은 HostTestPanels의 image-result-meta dl 정의와 같은 키로 읽는다.
  expect(await readResultMetaValue(page, "mimeType")).toBe("image/png");
  const metaWidth = Number(await readResultMetaValue(page, "width"));
  const metaHeight = Number(await readResultMetaValue(page, "height"));
  expect(metaWidth).toBe(8);
  expect(metaHeight).toBe(8);

  // preview img의 src(dataUrl)을 브라우저 안에서 디코드해 host가 보고한 width/height와
  // 실제 PNG 자연 크기가 일치하는지 확인한다. dataUrl 본문은 Node 측으로 가져오지 않는다.
  const decoded = await decodePreviewNaturalSize(
    page.getByTestId("image-result-preview"),
  );
  expect(decoded).toEqual({ width: 8, height: 8 });

  // fixture context 라인은 Basic PNG load의 흔적을 그대로 보존해야 하고
  // 같은 시점에 local context 라인은 노출되지 않아야 한다 (두 입력 채널이 동시 표시되지 않는다는 contract).
  const fixtureContextLine = page.getByTestId("image-result-fixture");
  await expect(fixtureContextLine).toBeVisible();
  await expect(fixtureContextLine).toContainText("Basic PNG");
  await expect(fixtureContextLine).toContainText("basic-png");
  await expect(page.getByTestId("image-result-local")).toHaveCount(0);

  // value preview dd는 prefix 라벨만 노출돼야 한다.
  // 200자 sanity 상한으로 dataUrl 본문 전체가 통째로 흘러나오지 않는지 가드한다.
  const valuePreview = await readResultMetaValue(page, "value preview");
  expect(valuePreview.length).toBeLessThanOrEqual(200);

  // panel 전체 innerText에도 dataUrl 본문이 길게 노출되지 않아야 한다.
  // base64 prefix가 등장하더라도 짧은 미리보기 길이(100자 미만) 이내여야 한다.
  const panelText = await page.getByTestId("image-result-panel").innerText();
  const prefixIndex = panelText.indexOf("data:image/png;base64,");
  if (prefixIndex >= 0) {
    // prefix 직후에 등장하는 base64 본문 길이만 추출한다. 다음 공백/줄바꿈/괄호로 종료된다고 가정한다.
    const tail = panelText.slice(prefixIndex);
    const match = tail.match(/^data:image\/png;base64,([A-Za-z0-9+/=]*)/);
    const base64Length = match?.[1]?.length ?? 0;
    expect(base64Length).toBeLessThan(100);
  }
});

test("SVG fixture의 외부 Apply는 SVG-safe 결과 metadata와 SVG data URL을 host에 표시한다", async ({
  page,
}) => {
  // preferred export 정책에서 vectorSource가 살아 있고 transform이 무변형인 SVG는
  // host에 image/svg+xml MIME과 SVG data URL로 응답된다. 이 테스트는 그 흐름이
  // host shell의 image-result-panel까지 그대로 도달하는지 끝단에서 굳혀 둔다.
  await expect(page.getByTestId("external-apply")).toBeDisabled();

  await loadFixture(page, "external-wmc-svg");

  await expect(page.getByTestId("editor-state")).toBeVisible();
  await expect.poll(() => readEditorStateValue(page, "canApply")).toBe("true");
  await expect(page.getByTestId("external-apply")).toBeEnabled();

  await page.getByTestId("external-apply").click();

  await expect(page.getByTestId("image-result-panel")).toBeVisible();
  await expect(page.getByTestId("image-result-meta")).toBeVisible();

  expect(await readResultMetaValue(page, "source")).toBe("response");
  expect(await readResultMetaValue(page, "mimeType")).toBe("image/svg+xml");
  // value preview는 panel 텍스트 노출 정책상 dataUrl 본문 전체가 아니라
  // 짧은 prefix-only 미리보기로 굳어져 있어야 한다.
  const valuePreview = await readResultMetaValue(page, "value preview");
  expect(valuePreview).toContain("data:image/svg+xml");
  expect(valuePreview.length).toBeLessThanOrEqual(200);
});

test("Broken fixture를 load하면 host-visible 실패 표면 중 하나가 갱신되고 정상 fixture 재load로 stale 결과가 가려지지 않는다", async ({
  page,
}) => {
  await loadFixture(page, "broken-image");

  // editor 구현에 따라 broken fixture 실패 신호가 어느 표면(command failure / fixture outcome / editor errorCode / notification error)으로 드러날지
  // 사전에 단정할 수 없다. 4개 표면 중 적어도 하나가 실패로 갱신되면 host가 broken 입력을 정상으로 가리지 않는다는 사실이 검증된다.
  // expect.poll로 OR 조건을 묶어 strict 매칭 brittleness를 피한다.
  await expect
    .poll(
      async () => {
        const lastCommandText = (
          await page
            .getByTestId("last-command")
            .innerText()
            .catch(() => "")
        ).trim();
        const lastFixtureOutcomeText = (
          await page
            .getByTestId("last-fixture-outcome")
            .innerText()
            .catch(() => "")
        ).trim();
        const lastErrorText = (
          await page
            .getByTestId("last-error")
            .innerText()
            .catch(() => "")
        ).trim();
        const editorStateVisible = await page
          .getByTestId("editor-state")
          .isVisible()
          .catch(() => false);
        const errorCodeText = editorStateVisible
          ? await readEditorStateValue(page, "errorCode").catch(() => "")
          : "";

        const commandFailed = lastCommandText.includes(
          "마지막 command: updateImage / 실패",
        );
        const fixtureOutcomeFailed = lastFixtureOutcomeText.startsWith("실패");
        const editorErrorCodeSet =
          errorCodeText.trim().length > 0 && errorCodeText.trim() !== "null";
        // baseline 진입 시 last-error는 "마지막 error: 없음"으로 노출되므로 "없음"이 사라졌는지 본다.
        const lastErrorUpdated =
          lastErrorText.length > 0 && !lastErrorText.includes("없음");

        return (
          commandFailed ||
          fixtureOutcomeFailed ||
          editorErrorCodeSet ||
          lastErrorUpdated
        );
      },
      { timeout: 10_000 },
    )
    .toBe(true);

  // broken 직후 정상 fixture를 다시 load해 stale 실패가 현재 성공 결과처럼 보이지 않는지 확인한다.
  // beginUpdateImage가 fixture/local snapshot/imageResult/lastError를 새 시도 시작 시점에 비우므로
  // last-command가 성공 라벨로 갱신된다. polling으로 비동기 update 시점을 흡수한다.
  await loadFixture(page, "basic-png");
  await expect(page.getByTestId("last-command")).toContainText(
    "마지막 command: updateImage / 성공",
  );
  await expect(page.getByTestId("last-fixture-outcome")).toContainText(
    "성공 · Apply로 export metadata 확인 가능",
  );
  // editor가 다시 정상 상태로 돌아왔으면 errorCode dd는 "null"로 정리되어 stale broken error를 가리키지 않아야 한다.
  await expect(page.getByTestId("editor-state")).toBeVisible();
  await expect.poll(() => readEditorStateValue(page, "errorCode")).toBe("null");
  await expect.poll(() => readEditorStateValue(page, "canApply")).toBe("true");
  // last-error 패널도 새 입력 시작 시점에 reset되어야 한다.
  // clearCurrentInputContext가 setLastError(null)을 호출하지 않으면 stale "마지막 error" 라인이
  // 정상 fixture 결과 옆에 남아 "현재 성공처럼 안 보이게" stale guard 정책이 깨지므로 함께 본다.
  await expect
    .poll(() => page.getByTestId("last-error").innerText())
    .toContain("마지막 error: 없음");
  // RM-060: errorCode=null + canApply=true 복구가 끝나면 외부 Apply가 다시 enabled로 돌아와야 한다.
  await expect(page.getByTestId("external-apply")).toBeEnabled();
});

test("RM-062: broken fixture는 last-command 실패와 last-error에 image_decode_failed code를 동시에 노출하고 정상 fixture로 복구된다", async ({
  page,
}) => {
  // RM-062 host-visible error 정책: editor가 image_decode_failed로 실패한 입력은
  // command response error(reject)와 lifecycle error notify 두 채널을 모두 사용한다.
  // host UI는 두 채널을 last-command(failure)와 last-error(notification log)로 분리해 표시한다.
  // 위 두 표면 모두에서 같은 도메인 코드(image_decode_failed)가 짧은 문자열로 보존되는지 잠근다.
  // editor 구현이 broken-image와 broken-svg 중 어느 쪽에 image_decode_failed를 더 안정적으로 노출하든 똑같이 잡히도록
  // broken-image fixture(PNG signature 위반)를 기준으로 검증한다.
  await loadFixture(page, "broken-image");

  // command response error 채널: last-command가 실패 라벨로 갱신되고 message에 image_decode_failed 코드가 그대로 보존된다.
  await expect(page.getByTestId("last-command")).toContainText(
    "마지막 command: updateImage / 실패",
    { timeout: 10_000 },
  );
  await expect(page.getByTestId("last-command")).toContainText(
    "image_decode_failed",
  );

  // error notify 채널: last-error가 baseline "없음" 표시에서 image_decode_failed code/message 라인으로 전환된다.
  await expect(page.getByTestId("last-error")).toContainText(
    "image_decode_failed",
    { timeout: 10_000 },
  );
  await expect
    .poll(() => readEditorStateValue(page, "errorCode"))
    .toBe("image_decode_failed");

  // RM-062 raw payload guard: command/error 두 표면 모두 stack trace나 raw object JSON,
  // data URL 본문이 길게 흘러나오면 안 된다. 각 라인은 code/message 중심의 짧은 한 줄이어야 한다.
  // last-command/last-error는 timestamp/라벨 포함해도 200자 sanity 상한 안에 머물러야 하고,
  // data URL prefix가 등장하면 안 된다 (broken 입력은 export 결과를 만들지 않으므로 더더욱).
  const lastCommandText = await page.getByTestId("last-command").innerText();
  expect(lastCommandText.length).toBeLessThanOrEqual(200);
  expect(lastCommandText).not.toContain("data:image/");
  expect(lastCommandText).not.toMatch(/\bat\s+\S+:\d+:\d+/);
  const lastErrorText = await page.getByTestId("last-error").innerText();
  expect(lastErrorText.length).toBeLessThanOrEqual(200);
  expect(lastErrorText).not.toContain("data:image/");
  expect(lastErrorText).not.toMatch(/\bat\s+\S+:\d+:\d+/);

  // broken 입력은 export 결과를 만들지 않으므로 image-result-meta/preview는 mount되지 않아야 한다.
  // beginUpdateImage가 직전 결과를 비웠고 실패 분기에서 새로 채우지 않는다.
  await expect(page.getByTestId("image-result-meta")).toHaveCount(0);
  await expect(page.getByTestId("image-result-preview")).toHaveCount(0);

  // 외부 Apply는 host의 입력 컨텍스트 status="error" + editor canApply 신호 미충족으로 disabled여야 한다.
  await expect(page.getByTestId("external-apply")).toBeDisabled();

  // 정상 fixture로 재load하면 errorCode=null/canApply=true로 복구되고, last-error도 "없음"으로 reset된다.
  await loadFixture(page, "basic-png");
  await expect(page.getByTestId("last-command")).toContainText(
    "마지막 command: updateImage / 성공",
  );
  await expect(page.getByTestId("editor-state")).toBeVisible();
  await expect.poll(() => readEditorStateValue(page, "errorCode")).toBe("null");
  await expect.poll(() => readEditorStateValue(page, "canApply")).toBe("true");
  await expect
    .poll(() => page.getByTestId("last-error").innerText())
    .toContain("마지막 error: 없음");
  await expect(page.getByTestId("external-apply")).toBeEnabled();
});

test("too-large fixture는 image_too_large 실패를 host UI에 표시하고 이전 결과를 만들지 않는다", async ({
  page,
}) => {
  // 6000×4001 canvas의 toDataURL과 editor pipeline 검사가 headless chromium에서
  // 두루 시간을 잡아먹는다. default timeout(30s) 안에 끝날 가능성이 높지만
  // 안전 폭을 두기 위해 slow로 표시해 3배 timeout을 받는다.
  test.slow();

  await loadFixture(page, "too-large-generated-png");

  // RM-044는 command response error, stateChanged.errorCode, error notify 세 표면에서
  // 같은 image_too_large code를 보존해야 한다. host UI가 각 채널을 놓치면 바로 드러나도록
  // OR 조건 대신 표면별 단언을 분리한다.
  await expect(page.getByTestId("last-command")).toContainText(
    "마지막 command: updateImage / 실패",
    { timeout: 15_000 },
  );
  await expect(page.getByTestId("last-command")).toContainText(
    "image_too_large",
  );
  await expect
    .poll(() => readEditorStateValue(page, "errorCode"))
    .toBe("image_too_large");
  await expect(page.getByTestId("last-error")).toContainText("image_too_large");

  // RM-062 raw payload guard: 같은 코드를 노출하는 두 표면이 raw object JSON, stack trace,
  // data URL 본문 같은 긴 페이로드를 흘리지 않아야 한다. last-command/last-error는 짧은 한 줄로만 표시된다.
  const lastCommandText = await page.getByTestId("last-command").innerText();
  expect(lastCommandText.length).toBeLessThanOrEqual(200);
  expect(lastCommandText).not.toContain("data:image/");
  expect(lastCommandText).not.toMatch(/\bat\s+\S+:\d+:\d+/);
  const lastErrorText = await page.getByTestId("last-error").innerText();
  expect(lastErrorText.length).toBeLessThanOrEqual(200);
  expect(lastErrorText).not.toContain("data:image/");
  expect(lastErrorText).not.toMatch(/\bat\s+\S+:\d+:\d+/);

  // too-large fixture는 export 결과 metadata를 만들지 않아야 한다.
  // beginUpdateImage가 직전 결과를 정리한 뒤 실패 분기로 가므로 image-result-meta는 새로 생성되지 않는다.
  await expect(page.getByTestId("image-result-meta")).toHaveCount(0);
  await expect(page.getByTestId("image-result-preview")).toHaveCount(0);

  // RM-060: stateChanged.errorCode가 실패 code로 채워진 시점에는 외부 Apply가 비활성화되어
  // host가 stale 입력을 export 시도로 흘려보내지 않는다. host 입력 컨텍스트도 status="error"로 잡혀 있어야 한다.
  await expect(page.getByTestId("external-apply")).toBeDisabled();

  // 같은 host 세션에서 정상 fixture를 다시 load 하면 stale error가 정리되고 정상 흐름이 살아 있어야 한다.
  await loadFixture(page, "basic-png");
  await expect(page.getByTestId("last-command")).toContainText(
    "마지막 command: updateImage / 성공",
  );
  await expect(page.getByTestId("last-fixture-outcome")).toContainText(
    "성공 · Apply로 export metadata 확인 가능",
  );
  await expect(page.getByTestId("editor-state")).toBeVisible();
  await expect.poll(() => readEditorStateValue(page, "errorCode")).toBe("null");
  await expect.poll(() => readEditorStateValue(page, "canApply")).toBe("true");
  await expect
    .poll(() => page.getByTestId("last-error").innerText())
    .toContain("마지막 error: 없음");
  // RM-060 recovery: errorCode=null + canApply=true가 함께 도착하면 외부 Apply도 enabled로 복구된다.
  await expect(page.getByTestId("external-apply")).toBeEnabled();
});

test("Local file picker로 정상 PNG를 올리면 last-local-image-summary가 success로 채워지고 Apply가 image-result-local 컨텍스트와 함께 결과를 낸다", async ({
  page,
}) => {
  // 첫 진입 시 external-apply는 disabled 상태여야 한다 (성공 입력 컨텍스트 없음).
  await expect(page.getByTestId("external-apply")).toBeDisabled();

  await page.getByTestId("local-file-input").setInputFiles({
    name: "local-test.png",
    mimeType: "image/png",
    buffer: buildSyntheticPngBuffer(),
  });

  // helper가 image/* MIME과 byteSize > 0 guard를 통과하고 controller.invoke 성공 분기로 떨어지면
  // last-local-image-summary가 mount되고 outcome dd가 성공 변형으로 채워진다.
  await expect(page.getByTestId("last-local-image-summary")).toBeVisible();
  await expect(page.getByTestId("local-image-outcome")).toContainText("성공");

  // file/source/mimeType/byteSize dd가 helper에서 옮긴 메타와 일치해야 한다.
  expect(await readLocalImageSummaryValue(page, "file")).toBe("local-test.png");
  expect(await readLocalImageSummaryValue(page, "source")).toBe("file-picker");
  expect(await readLocalImageSummaryValue(page, "mimeType")).toBe("image/png");
  // byteSize는 buffer 그대로의 길이 (89 bytes의 1x1 PNG)를 반영한다. 정확 매치 대신 양수 sanity로 둔다.
  const byteSizeText = await readLocalImageSummaryValue(page, "byteSize");
  expect(Number(byteSizeText)).toBeGreaterThan(0);

  // last-command도 동시에 updateImage / 성공으로 갱신된다.
  await expect(page.getByTestId("last-command")).toContainText(
    "마지막 command: updateImage / 성공",
  );

  // editor stateChanged가 canApply=true를 알리면 external-apply가 enabled로 전환된다.
  await expect(page.getByTestId("editor-state")).toBeVisible();
  await expect.poll(() => readEditorStateValue(page, "canApply")).toBe("true");
  await expect(page.getByTestId("external-apply")).toBeEnabled();

  await page.getByTestId("external-apply").click();

  // image-result-panel과 meta dl, preview img가 채워지고 image-result-local 컨텍스트 라인이 노출된다.
  await expect(page.getByTestId("image-result-panel")).toBeVisible();
  await expect(page.getByTestId("image-result-meta")).toBeVisible();
  await expect(page.getByTestId("image-result-preview")).toBeVisible();

  // RM-061: 외부 Apply 응답 결과이므로 source=response 라벨이 굳어져 있어야 한다.
  expect(await readResultMetaValue(page, "source")).toBe("response");

  // synthetic 1×1 PNG 입력은 export 단계에서도 1×1 image/png로 보존되어야 한다.
  // metadata가 입력과 어긋나면 host가 결과 dataURL을 다시 decode하지 않고도 신뢰할 수 있다는 RM-061 약속이 깨진다.
  expect(await readResultMetaValue(page, "mimeType")).toBe("image/png");
  const metaWidth = Number(await readResultMetaValue(page, "width"));
  const metaHeight = Number(await readResultMetaValue(page, "height"));
  expect(metaWidth).toBe(1);
  expect(metaHeight).toBe(1);

  // preview img의 자연 크기도 metadata와 같은 1×1로 디코드되어야 한다.
  // helper가 element locator에서 직접 디코드하므로 dataURL 본문이 Node 측으로 노출되지 않는다.
  const decoded = await decodePreviewNaturalSize(
    page.getByTestId("image-result-preview"),
  );
  expect(decoded).toEqual({ width: 1, height: 1 });

  // image-result-local 라인은 직전 local 입력 컨텍스트(파일명, source=file-picker, mimeType, byteSize)를 짚어 준다.
  const localContextLine = page.getByTestId("image-result-local");
  await expect(localContextLine).toBeVisible();
  await expect(localContextLine).toContainText("local-test.png");
  await expect(localContextLine).toContainText("file-picker");
  await expect(localContextLine).toContainText("image/png");

  // local 입력으로 들어온 결과 옆에 stale fixture 라인이 함께 노출되지 않아야 한다.
  // 두 입력 채널은 시작 시점에 서로의 snapshot을 비운다는 contract를 host UI에서 한 번 더 굳혀 둔다.
  await expect(page.getByTestId("image-result-fixture")).toHaveCount(0);

  // value preview 길이는 dataUrl 본문이 통째로 흘러나오지 않게 short prefix만 노출되어야 한다.
  const valuePreview = await readResultMetaValue(page, "value preview");
  expect(valuePreview.length).toBeLessThanOrEqual(200);
});

test("Local file picker가 비이미지 입력을 받으면 host helper guard가 거절해 editor command가 실패로 기록된다", async ({
  page,
}) => {
  await page.getByTestId("local-file-input").setInputFiles({
    name: "not-an-image.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("plain text payload, not an image", "utf-8"),
  });

  // helper는 image/* 접두사도 아니고 확장자 화이트리스트(png/jpg/...)에도 맞지 않으면 거절한다.
  // host UI는 last-local-image-summary outcome과 last-command 두 곳에 동일한 실패 사유를 남긴다.
  await expect(page.getByTestId("last-local-image-summary")).toBeVisible();
  await expect(page.getByTestId("local-image-outcome")).toContainText("실패");
  await expect(page.getByTestId("last-command")).toContainText(
    "마지막 command: updateImage / 실패",
  );

  // helper가 editor로 command를 보내지 않으므로 image-result panel은 빈 상태("결과 대기 중")로 유지된다.
  // image-result-meta가 새로 mount되거나 이전 결과로 갱신되지 않아야 한다.
  await expect(page.getByTestId("image-result-meta")).toHaveCount(0);
  await expect(page.getByTestId("image-result-preview")).toHaveCount(0);

  // host guard가 막은 입력은 editor canApply 여부와 무관하게 external-apply가 disabled여야 한다.
  await expect(page.getByTestId("external-apply")).toBeDisabled();
});

test("외부 Cancel 버튼은 ready 상태에서 활성화되고 클릭 시 cancel command와 cancel notify가 모두 갱신된다", async ({
  page,
}) => {
  // ready 진입 직후에는 external-cancel이 enabled여야 한다 (in-flight command 없음, controller ready).
  await expect(page.getByTestId("external-cancel")).toBeEnabled();

  // baseline 진입 시 last-cancel 라인은 "마지막 cancel: 없음"으로 노출된다.
  await expect(page.getByTestId("last-cancel")).toContainText("없음");

  await page.getByTestId("external-cancel").click();

  // last-command 라인이 cancel / 성공으로 갱신된다.
  await expect(page.getByTestId("last-command")).toContainText(
    "마지막 command: cancel / 성공",
  );

  // iframe → host cancel notify가 도착하면 last-cancel 라인에서 "없음"이 사라지고 timestamp가 채워진다.
  await expect
    .poll(() => page.getByTestId("last-cancel").innerText())
    .not.toContain("없음");

  // controller는 살아 있어야 한다. cancel은 terminated를 일으키지 않는다.
  await expect(page.getByTestId("controller-status")).toHaveText("ready 완료");

  // cancel은 image result panel을 새로 만들지 않는다.
  await expect(page.getByTestId("image-result-meta")).toHaveCount(0);
  await expect(page.getByTestId("image-result-preview")).toHaveCount(0);
});

test("Basic PNG load 후 외부 Cancel 클릭은 image-result-panel을 새로 만들지 않고 controller가 ready를 유지한다", async ({
  page,
}) => {
  // fixture를 먼저 load해 editor에 이미지가 들어간 상태로 만든다.
  await loadFixture(page, "basic-png");
  await expect(page.getByTestId("last-fixture-outcome")).toContainText(
    "성공 · Apply로 export metadata 확인 가능",
  );

  // load 직후에도 external-cancel은 enabled여야 한다 (in-flight command가 정리된 ready 상태).
  await expect(page.getByTestId("external-cancel")).toBeEnabled();

  await page.getByTestId("external-cancel").click();

  // cancel command success가 last-command에 기록된다.
  await expect(page.getByTestId("last-command")).toContainText(
    "마지막 command: cancel / 성공",
  );
  await expect
    .poll(() => page.getByTestId("last-cancel").innerText())
    .not.toContain("없음");

  // cancel은 image result를 만들지 않으므로 panel이 새로 생기지 않는다.
  // 이전 fixture load 흐름에서도 Apply를 누르지 않았으므로 image-result-meta는 생성되지 않은 상태다.
  await expect(page.getByTestId("image-result-meta")).toHaveCount(0);
  await expect(page.getByTestId("image-result-preview")).toHaveCount(0);

  // controller는 살아 있고 ready 상태를 유지한다.
  await expect(page.getByTestId("controller-status")).toHaveText("ready 완료");
});

test("Drag-drop으로 정상 PNG를 떨어뜨리면 last-local-image-summary.source가 drag-drop으로 갱신된다", async ({
  page,
}) => {
  await dropImageFileOnZone(
    page,
    buildSyntheticPngBuffer(),
    "dropped-test.png",
    "image/png",
  );

  // drag-drop 경로도 file picker와 같은 runLocalImageLoad helper를 통과하므로 outcome dd 표면은 동일하다.
  // source dd만 "drag-drop"으로 달라야 한다 — 두 경로가 같은 단일 채널을 공유한다는 사실을 한 번 더 굳혀 둔다.
  await expect(page.getByTestId("last-local-image-summary")).toBeVisible();
  await expect(page.getByTestId("local-image-outcome")).toContainText("성공");
  expect(await readLocalImageSummaryValue(page, "source")).toBe("drag-drop");
  expect(await readLocalImageSummaryValue(page, "file")).toBe(
    "dropped-test.png",
  );
  expect(await readLocalImageSummaryValue(page, "mimeType")).toBe("image/png");
  await expect(page.getByTestId("last-command")).toContainText(
    "마지막 command: updateImage / 성공",
  );
  // drag-drop도 file-picker와 동일한 canApply boundary를 통과해야 같은 단일 채널이라는 contract가 굳어진다.
  // Apply 클릭/result 검증까지는 spec Step 7 정상 흐름 범위를 넘어가므로 enabled 단언만 둔다.
  await expect(page.getByTestId("external-apply")).toBeEnabled();
});
