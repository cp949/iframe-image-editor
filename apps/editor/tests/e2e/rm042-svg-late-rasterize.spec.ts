/**
 * RM-042 SVG late rasterize 정책의 관찰 가능한 기준을 고정한다.
 * 작은 intrinsic size(16×16) SVG를 큰 imageMaxLength(512)로 export할 때
 * 결과 PNG 해상도와 픽셀 디테일이 초기 SVG raster 크기에 묶이지 않아야 한다는
 * 기대를 e2e로 표현하며, RM-042 구현 전 기준선으로 사용한다.
 */
import { expect, test } from "@playwright/test";
import {
  countPngPixelsNearColor,
  getPngDataUrlSize,
  openRotatePanel,
} from "./helpers/editorCreate";

/**
 * mock-parent에서 latest-image-result-metadata output에 직렬화된 JSON을 파싱한다.
 * width/height/mimeType 세 필드만 노출되도록 mock-parent 계약이 고정돼 있어
 * 테스트 측에서도 동일한 shape으로 unwrap한다.
 */
async function readImageResultMetadata(text: string | null): Promise<{
  width: number;
  height: number;
  mimeType: string;
}> {
  if (!text) throw new Error("Expected latest-image-result-metadata text.");
  const parsed = JSON.parse(text) as {
    width: number;
    height: number;
    mimeType: string;
  };
  return parsed;
}

test("작은 intrinsic size SVG는 큰 imageMaxLength(512) export에서 long-edge가 512에 도달한다", async ({
  page,
}) => {
  await page.goto("/mock-parent");
  await expect(page.getByTestId("protocol-status")).toHaveText("ready");

  // 작은 SVG load 직후 큰 maxLength를 적용해 export 정책이 초기 raster
  // 크기가 아니라 출력 목표 크기에 묶이도록 유도한다.
  await page.getByTestId("command-update-tiny-svg").click();
  const editorFrame = page.frameLocator('[data-testid="editor-frame"]');
  await expect(editorFrame.getByTestId("fabric-active-image")).toBeVisible();
  await page.getByTestId("command-set-max-length-512").click();

  // preferred export 정책 도입 후 vectorSource가 살아 있는 SVG fixture는
  // 무변형이면 SVG-safe로 응답해 maxLength 검증이 의미를 잃는다. RM-042 PNG
  // late-rasterize 품질이 본 테스트의 표면이므로, bounds-preserving flip을
  // 한 번 적용해 PNG fallback을 명시적으로 만든다.
  await openRotatePanel(editorFrame);
  await editorFrame.getByRole("button", { name: "좌우 반전" }).click();

  await page.getByTestId("command-request-result").click();
  // requestImageResult는 비동기 promise이고 mock-parent는 결과 도착 후
  // latest-image-result/-metadata output을 채운다. textContent가 빈 문자열이
  // 아니게 될 때까지 polling 해 race를 제거한다.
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

  const metadataText = await page
    .getByTestId("latest-image-result-metadata")
    .textContent();
  const metadata = await readImageResultMetadata(metadataText);
  expect(metadata.mimeType).toBe("image/png");
  expect(Math.max(metadata.width, metadata.height)).toBe(512);

  const dataUrl =
    (await page.getByTestId("latest-image-result").textContent()) ?? "";
  expect(dataUrl).toMatch(/^data:image\/png/);
  const decoded = await getPngDataUrlSize(page, dataUrl);
  expect(decoded.width).toBe(metadata.width);
  expect(decoded.height).toBe(metadata.height);
});

test("작은 intrinsic size SVG의 큰 export 결과는 16×16 raster 격자가 아니라 vector 디테일 픽셀을 보존한다", async ({
  page,
}) => {
  await page.goto("/mock-parent");
  await expect(page.getByTestId("protocol-status")).toHaveText("ready");

  await page.getByTestId("command-update-tiny-svg").click();
  const editorFrame = page.frameLocator('[data-testid="editor-frame"]');
  await expect(editorFrame.getByTestId("fabric-active-image")).toBeVisible();
  await page.getByTestId("command-set-max-length-512").click();

  // PNG late-rasterize 품질을 검증하는 표면이므로 SVG-safe 응답 대신
  // PNG fallback이 들어오도록 bounds-preserving flip을 한 번 적용한다.
  await openRotatePanel(editorFrame);
  await editorFrame.getByRole("button", { name: "좌우 반전" }).click();

  await page.getByTestId("command-request-result").click();
  await expect
    .poll(async () =>
      (
        (await page.getByTestId("latest-image-result").textContent()) ?? ""
      ).startsWith("data:image/png"),
    )
    .toBe(true);

  const dataUrl =
    (await page.getByTestId("latest-image-result").textContent()) ?? "";
  expect(dataUrl).toMatch(/^data:image\/png/);

  // 작은 16×16 raster를 단순 확대하면 강한 anti-alias 블록이 생기고
  // 색 조합도 두 단계로만 나타난다. late rasterize는 vector를 출력 크기 기준으로
  // 다시 그리므로, fixture가 정의한 빨강(#ef4444)과 파랑(#2563eb) 셀이
  // 결과 PNG 안에 충분한 픽셀 수로 식별 가능해야 한다.
  // 픽셀 수 임계값은 16×16 → 512×512 naive scaling이 만들 안티알리아스
  // 흐림(셀당 약 1024 픽셀)에 비해 보수적으로 잡아 회귀 신호만 잡는다.
  const redPixels = await countPngPixelsNearColor(
    page,
    dataUrl,
    { r: 0xef, g: 0x44, b: 0x44 },
    24,
  );
  const bluePixels = await countPngPixelsNearColor(
    page,
    dataUrl,
    { r: 0x25, g: 0x63, b: 0xeb },
    24,
  );
  expect(redPixels).toBeGreaterThan(200);
  expect(bluePixels).toBeGreaterThan(200);

  // 검정 대각선이 결과에 남아 있는지도 확인한다. 두꺼운 anti-alias 블록만
  // 남는 raster scale 결과는 검정 픽셀 수가 매우 적게 나오기 쉽다.
  const blackPixels = await countPngPixelsNearColor(
    page,
    dataUrl,
    { r: 0, g: 0, b: 0 },
    24,
  );
  expect(blackPixels).toBeGreaterThan(200);
});
