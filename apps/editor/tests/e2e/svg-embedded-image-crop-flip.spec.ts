/**
 * embedded <image> 를 포함한 SVG가 crop 후 좌우 방향을 유지하는지 검증한다.
 *
 * path 기반 SVG(codiny2.svg)는 정상 crop 되지만, Fabric 이 만든 outer matrix와
 * nested SVG image 조합에서 crop 후 좌우가 뒤집히는 사용자 재현을 고정한다.
 */
import { expect, type Page, test } from "@playwright/test";
import {
  waitForLatestImageResult,
  openRotatePanel,
} from "./helpers/editorCreate";

type Pixel = { r: number; g: number; b: number; a: number };

type ColorName = "red" | "blue" | "other";

const EMBEDDED_IMAGE_FLIP_MARKER_SVG = Buffer.from(
  createEmbeddedImageFlipMarkerSvg(),
);

test("직접 create는 embedded image SVG를 원본 크기로 crop해도 좌우 색상 방향을 유지한다", async ({
  page,
}) => {
  await page.goto("/create");
  await page.locator("#editor-drop-file-picker").setInputFiles({
    buffer: EMBEDDED_IMAGE_FLIP_MARKER_SVG,
    mimeType: "image/svg+xml",
    name: "embedded-image-flip-marker.svg",
  });
  await expect(page.getByTestId("fabric-active-image")).toBeVisible();

  const initialImageBox = await page
    .getByTestId("fabric-active-image")
    .boundingBox();
  if (!initialImageBox) throw new Error("초기 active image bounds 없음");
  const initialLeft = classifyRedBlue(
    await samplePageRegionPixel(page, initialImageBox, 0.25, 0.5),
  );
  const initialRight = classifyRedBlue(
    await samplePageRegionPixel(page, initialImageBox, 0.75, 0.5),
  );
  expect({ initialLeft, initialRight }).toEqual({
    initialLeft: "blue",
    initialRight: "red",
  });

  await page.getByRole("button", { name: "자르기" }).click();
  await expect(page.getByTestId("fabric-mode")).toHaveText("crop");
  await page.getByRole("button", { name: "자르기 적용" }).click();
  await expect(page.getByTestId("fabric-mode")).toHaveText("edit");

  const postImageBox = await page
    .getByTestId("fabric-active-image")
    .boundingBox();
  if (!postImageBox) throw new Error("crop 후 active image bounds 없음");
  const postDisplayLeft = classifyRedBlue(
    await samplePageRegionPixel(page, postImageBox, 0.25, 0.5),
  );
  const postDisplayRight = classifyRedBlue(
    await samplePageRegionPixel(page, postImageBox, 0.75, 0.5),
  );

  const metadata = JSON.parse(
    (await page.getByTestId("current-image-metadata").textContent()) ?? "{}",
  ) as { src: string; width: number; height: number };
  const postSourceLeft = classifyRedBlue(
    await sampleImageSourcePixel(page, metadata.src, 0.25, 0.5),
  );
  const postSourceRight = classifyRedBlue(
    await sampleImageSourcePixel(page, metadata.src, 0.75, 0.5),
  );

  expect({
    initialLeft,
    initialRight,
    postDisplayLeft,
    postDisplayRight,
    postSourceLeft,
    postSourceRight,
  }).toEqual({
    initialLeft: "blue",
    initialRight: "red",
    postDisplayLeft: "blue",
    postDisplayRight: "red",
    postSourceLeft: "blue",
    postSourceRight: "red",
  });
});

test("host edit는 embedded image SVG를 좌우 flip한 뒤 결과 PNG의 좌우도 뒤집는다", async ({
  page,
}) => {
  await page.goto("/mock-parent");
  await page.getByTestId("mode-edit").click();
  await expect(page.getByTestId("protocol-status")).toHaveText("ready");

  const editorFrame = page.frameLocator('[data-testid="editor-frame"]');
  await expect(editorFrame.locator('main[data-route="edit"]')).toBeVisible();
  await page.getByTestId("command-update-image").click();
  await expect(
    editorFrame.getByRole("button", { name: "다른 이미지" }),
  ).toBeVisible();
  await editorFrame.locator("#editor-replace-file-picker").setInputFiles({
    buffer: EMBEDDED_IMAGE_FLIP_MARKER_SVG,
    mimeType: "image/svg+xml",
    name: "embedded-image-flip-marker.svg",
  });
  await expect(editorFrame.getByTestId("fabric-active-image")).toBeVisible();

  // mobile-webkit page screenshot clip은 iframe 밖으로 나온 Fabric display box를
  // 캡처하지 못한다. 이 test의 계약은 화면 좌표가 아니라 host edit의 source와
  // Done PNG 결과의 방향이므로, 현재 image source를 직접 decode해 좌우를 읽는다.
  const initialMetadata = JSON.parse(
    (await editorFrame.getByTestId("current-image-metadata").textContent()) ??
      "{}",
  ) as { src: string };
  const initialLeft = classifyRedBlue(
    await sampleImageSourcePixel(page, initialMetadata.src, 0.25, 0.5),
  );
  const initialRight = classifyRedBlue(
    await sampleImageSourcePixel(page, initialMetadata.src, 0.75, 0.5),
  );
  expect({ initialLeft, initialRight }).toEqual({
    initialLeft: "blue",
    initialRight: "red",
  });

  await openRotatePanel(editorFrame);
  await editorFrame.getByRole("button", { name: "좌우 반전" }).click();
  await editorFrame
    .locator("header")
    .getByRole("button", { name: "완료", exact: true })
    .click();

  const result = await waitForLatestImageResult(page, "data:image/png");
  const resultLeft = classifyRedBlue(
    await sampleImageSourcePixel(page, result, 0.25, 0.5),
  );
  const resultRight = classifyRedBlue(
    await sampleImageSourcePixel(page, result, 0.75, 0.5),
  );

  expect({ resultLeft, resultRight }).toEqual({
    resultLeft: "red",
    resultRight: "blue",
  });
});

/**
 * 실제 문제 SVG처럼 outer matrix 안에 nested data:image/svg+xml image를 넣는다.
 * nested SVG는 좌우 반쪽 색상이 달라 crop 후 방향 변화를 픽셀로 확인할 수 있다.
 */
function createEmbeddedImageFlipMarkerSvg(): string {
  const nestedSvg = [
    '<svg xmlns="http://www.w3.org/2000/svg" width="81" height="114" viewBox="0 0 81 114">',
    '<rect x="0" y="0" width="40.5" height="114" fill="#ff0000"/>',
    '<rect x="40.5" y="0" width="40.5" height="114" fill="#0000ff"/>',
    "</svg>",
  ].join("");
  const nestedBase64 = Buffer.from(nestedSvg, "utf-8").toString("base64");
  return [
    '<svg xmlns="http://www.w3.org/2000/svg" width="81px" height="114px" viewBox="0 0 81 114">',
    '<g transform="matrix(-1 0 0 1 40.5 57)">',
    `<image href="data:image/svg+xml;base64,${nestedBase64}" x="-40.5" y="-57" width="81" height="114"/>`,
    "</g>",
    "</svg>",
  ].join("");
}

/**
 * 페이지 screenshot clip을 브라우저 canvas에서 디코드해 특정 비율 지점 픽셀을 읽는다.
 */
async function samplePageRegionPixel(
  page: Page,
  region: { x: number; y: number; width: number; height: number },
  xRatio: number,
  yRatio: number,
): Promise<Pixel> {
  const png = await page.screenshot({
    clip: {
      x: region.x,
      y: region.y,
      width: region.width,
      height: region.height,
    },
  });
  return await sampleImageSourcePixel(
    page,
    `data:image/png;base64,${png.toString("base64")}`,
    xRatio,
    yRatio,
  );
}

/**
 * PNG 또는 SVG data URL을 브라우저 이미지 디코더로 그린 뒤 특정 비율 지점 픽셀을 읽는다.
 */
async function sampleImageSourcePixel(
  page: Page,
  src: string,
  xRatio: number,
  yRatio: number,
): Promise<Pixel> {
  return await page.evaluate(
    async ({ src, xRatio, yRatio }) =>
      await new Promise<Pixel>((resolve, reject) => {
        const image = new Image();
        image.onload = () => {
          const canvas = document.createElement("canvas");
          canvas.width = image.naturalWidth;
          canvas.height = image.naturalHeight;
          const context = canvas.getContext("2d");
          if (!context) {
            reject(new Error("canvas context 생성 실패"));
            return;
          }
          context.drawImage(image, 0, 0);
          const x = Math.min(
            image.naturalWidth - 1,
            Math.max(0, Math.floor(image.naturalWidth * xRatio)),
          );
          const y = Math.min(
            image.naturalHeight - 1,
            Math.max(0, Math.floor(image.naturalHeight * yRatio)),
          );
          const data = context.getImageData(x, y, 1, 1).data;
          resolve({
            r: data[0] ?? 0,
            g: data[1] ?? 0,
            b: data[2] ?? 0,
            a: data[3] ?? 0,
          });
        };
        image.onerror = () => reject(new Error("이미지 디코드 실패"));
        image.src = src;
      }),
    { src, xRatio, yRatio },
  );
}

/**
 * 샘플 픽셀이 fixture의 빨강/파랑 반쪽 중 어디에 속하는지 분류한다.
 */
function classifyRedBlue(pixel: Pixel): ColorName {
  if (pixel.a > 200 && pixel.r > 180 && pixel.g < 100 && pixel.b < 100) {
    return "red";
  }
  if (pixel.a > 200 && pixel.r < 100 && pixel.g < 100 && pixel.b > 180) {
    return "blue";
  }
  return "other";
}
