/**
 * RM-045 paste replace 흐름을 browser paste event 표면에서 검증한다.
 *
 * paste는 레이어 추가가 아니라 현재 편집 이미지를 교체하는 입력이다.
 * 기존 이미지가 없으면 첫 load로 clean 상태가 되고, 기존 이미지가 있으면
 * replacement로 간주해 dirty 상태가 된다. clipboard image는 file 입력과
 * 같은 image pipeline을 사용하므로 invalid/too-large 실패도 같은 error code로
 * 관찰되어야 한다.
 */

import { expect, type Frame, type Page, test } from "@playwright/test";
import {
  dispatchImagePasteInFrame,
  LARGE_IMAGE_BUFFER,
  WIDE_IMAGE_BUFFER,
} from "./helpers/editorCreate";

/**
 * mock-parent의 editor iframe에 해당하는 Frame 객체를 돌려준다.
 *
 * dispatchImagePasteInFrame은 Frame.evaluate가 필요한 반면, mock-parent의 다른
 * 단언은 FrameLocator(`page.frameLocator(...)`)로 짧게 쓸 수 있다. 이 helper는
 * Frame 컨텍스트가 필요한 호출에서만 elementHandle/contentFrame을 한 번 더 거쳐
 * 같은 iframe을 가리키는 Frame을 얻어낸다. iframe이 mount 전이면 명시적인
 * 한국어 메시지로 빠르게 실패시켜 디버깅을 쉽게 한다.
 */
async function getEditorContentFrame(page: Page): Promise<Frame> {
  const iframeHandle = await page.getByTestId("editor-frame").elementHandle();
  const frame = await iframeHandle?.contentFrame();
  if (!frame) throw new Error("editor iframe을 찾지 못했다.");
  return frame;
}

/**
 * editor iframe의 current-image-metadata output에서 width/height를 파싱한다.
 *
 * output은 hidden 속성이 붙어 있어 단순 textContent로 읽고, EditorShell이
 * `state.image`가 있을 때만 JSON.stringify({src,width,height})를 출력하므로
 * 비어 있을 수 있다. 호출 측이 이미지 mount 후에만 사용하도록 하고, 형식이
 * 깨지면 한국어 메시지로 명시적으로 실패시킨다.
 */
async function readCurrentImageSize(
  frame: Frame,
): Promise<{ width: number; height: number }> {
  const text = await frame
    .locator('[data-testid="current-image-metadata"]')
    .textContent();
  if (!text) throw new Error("current-image-metadata가 비어 있다.");
  const parsed = JSON.parse(text) as { width?: unknown; height?: unknown };
  if (typeof parsed.width !== "number" || typeof parsed.height !== "number") {
    throw new Error(`current-image-metadata 형식이 예상과 다르다: ${text}`);
  }
  return { width: parsed.width, height: parsed.height };
}

test("이미지가 없는 create iframe에서 image paste는 첫 이미지로 clean load된다", async ({
  page,
}) => {
  await page.goto("/mock-parent");
  await expect(page.getByTestId("protocol-status")).toHaveText("ready");

  const frame = await getEditorContentFrame(page);
  await dispatchImagePasteInFrame({
    frame,
    buffer: WIDE_IMAGE_BUFFER,
    fileName: "pasted.svg",
    mimeType: "image/svg+xml",
  });

  const editorFrame = page.frameLocator('[data-testid="editor-frame"]');
  await expect(editorFrame.getByTestId("fabric-active-image")).toBeVisible();
  // 첫 paste는 기존 이미지가 없으므로 replacement가 아닌 새 load이고 dirty=false여야 한다.
  await expect(editorFrame.locator('main[data-dirty="false"]')).toBeVisible();

  const size = await readCurrentImageSize(frame);
  expect(size.width).toBe(200);
  expect(size.height).toBe(100);
});

test("기존 이미지가 있는 상태의 image paste는 현재 이미지를 교체하고 dirty 상태로 남긴다", async ({
  page,
}) => {
  await page.goto("/mock-parent");
  await expect(page.getByTestId("protocol-status")).toHaveText("ready");

  await page.getByTestId("command-update-image").click();

  const editorFrame = page.frameLocator('[data-testid="editor-frame"]');
  await expect(editorFrame.getByTestId("fabric-active-image")).toBeVisible();
  await expect(editorFrame.locator('main[data-dirty="false"]')).toBeVisible();

  const frame = await getEditorContentFrame(page);
  await dispatchImagePasteInFrame({
    frame,
    buffer: LARGE_IMAGE_BUFFER,
    fileName: "replacement.svg",
    mimeType: "image/svg+xml",
  });

  // paste replace는 비동기 image pipeline을 거치므로 metadata가 새 크기로
  // 갱신될 때까지 polling으로 기다린다. JSON 본문에 "width":1200, "height":800이
  // 들어 있어야 하고, 동시에 dirty=true로 전이되어야 한다.
  await expect
    .poll(async () => {
      const text = await frame
        .locator('[data-testid="current-image-metadata"]')
        .textContent();
      return text ?? "";
    })
    .toContain('"width":1200');
  const size = await readCurrentImageSize(frame);
  expect(size.width).toBe(1200);
  expect(size.height).toBe(800);

  await expect(editorFrame.locator('main[data-dirty="true"]')).toBeVisible();
  await expect(editorFrame.getByTestId("fabric-active-image")).toBeVisible();

  // host의 stateChanged notify에도 isDirty:true가 보여야 한다 — paste replace가
  // protocol 표면까지 dirty 전이를 흘려 보내는지 확인하는 표면이다.
  await expect(page.getByTestId("notify-log")).toContainText(
    /stateChanged .*"isDirty":true/,
  );

  // request로 export까지 도달해 latest-image-result-metadata가 채워지는지도 본다.
  await page.getByTestId("command-request-result").click();
  await expect
    .poll(
      async () =>
        (
          (await page
            .getByTestId("latest-image-result-metadata")
            .textContent()) ?? ""
        ).length,
    )
    .toBeGreaterThan(0);
});

test("crop 모드 중 image paste는 crop을 종료하고 새 이미지 edit mode로 전환한다", async ({
  page,
}) => {
  await page.goto("/mock-parent");
  await expect(page.getByTestId("protocol-status")).toHaveText("ready");

  await page.getByTestId("command-update-image").click();

  const editorFrame = page.frameLocator('[data-testid="editor-frame"]');
  await expect(editorFrame.getByTestId("fabric-active-image")).toBeVisible();

  await editorFrame.getByRole("button", { name: "Crop" }).click();
  await expect(editorFrame.getByTestId("fabric-mode")).toHaveText("crop");
  await expect(editorFrame.getByTestId("fabric-crop-rect")).toBeVisible();

  const frame = await getEditorContentFrame(page);
  await dispatchImagePasteInFrame({
    frame,
    buffer: WIDE_IMAGE_BUFFER,
    fileName: "crop-replacement.svg",
    mimeType: "image/svg+xml",
  });

  // paste는 crop을 cancel하고 새 이미지가 edit 모드로 들어와야 한다. crop overlay
  // DOM이 사라지고 fabric-mode가 edit으로 전이됐는지 polling으로 확인한다.
  await expect(editorFrame.getByTestId("fabric-mode")).toHaveText("edit");
  await expect(editorFrame.getByTestId("fabric-crop-rect")).toHaveCount(0);
  await expect(editorFrame.getByTestId("fabric-active-image")).toBeVisible();
  // replacement이므로 dirty=true가 유지되어야 한다.
  await expect(editorFrame.locator('main[data-dirty="true"]')).toBeVisible();
});

test("pixel 제한을 넘는 pasted image는 image_too_large로 실패하고 기존 이미지를 보존한다", async ({
  page,
}) => {
  // 6000×4001 canvas의 toBlob은 headless chromium에서 측정 가능한 시간을
  // 잡아먹으므로 default timeout(30s)에 안전 폭을 두기 위해 slow로 표시한다.
  test.slow();

  await page.goto("/mock-parent");
  await expect(page.getByTestId("protocol-status")).toHaveText("ready");

  await page.getByTestId("command-update-image").click();

  const editorFrame = page.frameLocator('[data-testid="editor-frame"]');
  await expect(editorFrame.getByTestId("fabric-active-image")).toBeVisible();
  await expect(editorFrame.locator('main[data-dirty="false"]')).toBeVisible();

  const frame = await getEditorContentFrame(page);
  // paste 실패 후에도 기존 이미지가 그대로 남아 있는지 비교하려면 paste 직전 크기를 먼저 읽어 둔다.
  const sizeBefore = await readCurrentImageSize(frame);

  // 24MP 상한을 초과하는 PNG를 frame context 안에서 직접 만들어 paste한다.
  // base64 본문이 호스트 page에 흘러가지 않도록 frame.evaluate 안에서만 처리한다.
  await frame.evaluate(async () => {
    const canvas = document.createElement("canvas");
    canvas.width = 6000;
    canvas.height = 4001;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("canvas context를 만들지 못했다.");
    const gradient = context.createLinearGradient(
      0,
      0,
      canvas.width,
      canvas.height,
    );
    gradient.addColorStop(0, "#0f766e");
    gradient.addColorStop(1, "#082f49");
    context.fillStyle = gradient;
    context.fillRect(0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((value) => {
        if (value) resolve(value);
        else reject(new Error("큰 PNG blob을 만들지 못했다."));
      }, "image/png");
    });
    const file = new File([blob], "too-large-paste.png", {
      type: "image/png",
    });
    const dataTransfer = new DataTransfer();
    dataTransfer.items.add(file);
    document.body.dispatchEvent(
      new ClipboardEvent("paste", {
        bubbles: true,
        cancelable: true,
        clipboardData: dataTransfer,
      }),
    );
  });

  // editor는 hasImage 상태에서 status=error가 되면 errorMessage <p>를 노출한다.
  // assertDecodedImagePixelSize의 메시지 prefix("Image is too large")를 그대로 잡는다.
  await expect(editorFrame.getByText(/Image is too large/)).toBeVisible();

  // 기존 이미지가 보존되어야 한다 — dirty=false 유지, metadata 크기도 paste 전과 같다.
  await expect(editorFrame.locator('main[data-dirty="false"]')).toBeVisible();
  const sizeAfter = await readCurrentImageSize(frame);
  expect(sizeAfter.width).toBe(sizeBefore.width);
  expect(sizeAfter.height).toBe(sizeBefore.height);

  // host notify-log에 errorCode/error 두 채널 모두 같은 image_too_large 코드가 떠야 한다.
  await expect(page.getByTestId("notify-log")).toContainText(
    /stateChanged .*"errorCode":"image_too_large"/,
  );
  await expect(page.getByTestId("notify-log")).toContainText(
    /error .*"code":"image_too_large"/,
  );
});
