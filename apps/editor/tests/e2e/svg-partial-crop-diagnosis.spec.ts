/**
 * SVG partial crop 좌표 drift 가설 진단용 e2e.
 *
 * 사용자 관찰: zoom 후 partial crop 영역을 잡고 Apply 하면, 사용자가 기대한
 * 영역(원본 viewBox 기준)과 실제로 화면에 다시 표시되는 영역이 어긋난다.
 * 기존 e2e 들은 zoom 후 "cropRect 가 이미지 전체" 인 상태로만 측정해 회귀를
 * 잡지 못했다. 이 spec 은 cropRect 를 mouse drag 로 partial 영역으로 줄인 뒤
 * 두 가지 표면을 한꺼번에 dump 한다.
 *
 *  - A: 결과 metadata.src 를 브라우저 `<img>` 로 raster 한 픽셀 bbox.
 *       (= 결과 SVG 만 보면 path 가 어떤 영역에 그려지는지)
 *  - B: post-crop 시점의 fabric-active-image probe 영역과 같은 좌표를
 *       page.screenshot 으로 캡처해 raster 한 픽셀 bbox.
 *       (= Fabric 으로 다시 로드한 active image 가 화면에서 차지하는 영역)
 *
 * 두 bbox 의 raster 대비 비율을 비교해 다음 가설을 분리한다.
 *
 *  1. 결과 SVG 자체가 잘못된 영역을 잡는다. → A 의 bbox 가 viewport 전체에
 *     걸치지 않거나 잘못된 위치에 있다. root cause 는 createCroppedSvgImageRequest.
 *  2. 결과 SVG 는 맞지만 Fabric 재로드 단계에서 영역이 다르게 해석된다.
 *     → A 와 B 의 bbox 가 다르다. root cause 는 fabricImage.createFabricSvgObject
 *     또는 group / clipPath 처리.
 *  3. 둘 다 같은데 사용자가 보는 결과가 어긋난다. → 사용자 환경 또는 다른
 *     하위 흐름에서 추가 변환이 끼어든다.
 *
 * 회귀 게이트는 아니다. 진단 결과는 `docs/svg-crop-diagnostics/partial-crop/` 에 dump 되며,
 * 이 spec 의 expect 는 fixture 가 정상 로드되었는지와 dump 가 비어있지
 * 않은지만 가드한다. fix 가 들어가면 별도 회귀 e2e 를 작성한다.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, type Page, test } from "@playwright/test";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
// apps/editor/tests/e2e/ → repo root 는 4 level 위.
const REPO_ROOT = join(__dirname, "..", "..", "..", "..");
const CODINY_SVG_PATH = join(__dirname, "fixtures", "codiny.svg");
const OUT_DIR = join(REPO_ROOT, "docs", "svg-crop-diagnostics", "partial-crop");

// dump 디렉터리는 장기 보존용 docs 진단 산출물 위치에 둔다.
if (!existsSync(OUT_DIR)) mkdirSync(OUT_DIR, { recursive: true });

// raster bbox 측정 결과.
// width × height 픽셀 raster 안에서 측정 모드별 픽셀의 외곽 사각형이다.
// bboxRatio 는 width/height 로 정규화한 비율로, 두 raster 크기가 달라도
// "전체 영역의 어디에 path 가 있는가" 를 비교할 수 있게 한다.
type RasterBbox = {
  width: number;
  height: number;
  bbox: { x0: number; y0: number; x1: number; y1: number } | null;
  bboxRatio: { x0: number; y0: number; x1: number; y1: number } | null;
};

// raster 픽셀 측정 모드.
// alpha 모드는 transparent 영역과 그려진 영역을 구분 (SVG <img> 결과처럼
// 배경이 투명할 때 의미). dark 모드는 r/g/b 모두 64 미만인 픽셀의 외곽
// (path stroke 위치). canvas screenshot 처럼 fabric 이 흰 배경을 그려
// alpha 가 무의미할 때 dark 모드로 path 위치만 잡는다.
type RasterMode = "alpha" | "dark";

/**
 * 주어진 image source(svg data URL 또는 png data URL) 를 브라우저 canvas 에
 * 그려 mode 별 외곽 bbox 를 잰다. alpha 는 transparent vs opaque 분리,
 * dark 는 검은 픽셀(stroke) 위치 분리.
 */
async function rasterizeImageInBrowser(
  page: Page,
  imgSrc: string,
  mode: RasterMode,
): Promise<RasterBbox> {
  return await page.evaluate(
    async ({ imgSrc, mode }) =>
      await new Promise<RasterBbox>((resolve) => {
        const img = new Image();
        img.onload = () => {
          const w = img.naturalWidth || 0;
          const h = img.naturalHeight || 0;
          const canvas = document.createElement("canvas");
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext("2d");
          if (!ctx || w === 0 || h === 0) {
            resolve({ width: w, height: h, bbox: null, bboxRatio: null });
            return;
          }
          ctx.clearRect(0, 0, w, h);
          ctx.drawImage(img, 0, 0, w, h);
          const data = ctx.getImageData(0, 0, w, h).data;
          let x0 = w;
          let y0 = h;
          let x1 = -1;
          let y1 = -1;
          let has = false;
          for (let y = 0; y < h; y += 1) {
            for (let x = 0; x < w; x += 1) {
              const i = (y * w + x) * 4;
              const r = data[i] ?? 0;
              const g = data[i + 1] ?? 0;
              const b = data[i + 2] ?? 0;
              const a = data[i + 3] ?? 0;
              const hit =
                mode === "alpha" ? a > 16 : a > 0 && r < 64 && g < 64 && b < 64;
              if (hit) {
                has = true;
                if (x < x0) x0 = x;
                if (y < y0) y0 = y;
                if (x > x1) x1 = x;
                if (y > y1) y1 = y;
              }
            }
          }
          const bbox = has ? { x0, y0, x1, y1 } : null;
          const bboxRatio =
            bbox && w > 0 && h > 0
              ? {
                  x0: bbox.x0 / w,
                  y0: bbox.y0 / h,
                  x1: bbox.x1 / w,
                  y1: bbox.y1 / h,
                }
              : null;
          resolve({ width: w, height: h, bbox, bboxRatio });
        };
        img.onerror = () =>
          resolve({ width: 0, height: 0, bbox: null, bboxRatio: null });
        img.src = imgSrc;
      }),
    { imgSrc, mode },
  );
}

/**
 * page.screenshot 으로 받은 PNG buffer 를 브라우저 canvas 에서 다시 디코드해
 * mode 별 bbox 를 측정한다.
 */
async function rasterizePngBufferInBrowser(
  page: Page,
  png: Buffer,
  mode: RasterMode,
): Promise<RasterBbox> {
  const dataUrl = `data:image/png;base64,${png.toString("base64")}`;
  return await rasterizeImageInBrowser(page, dataUrl, mode);
}

/**
 * SVG data URL 을 사람이 읽을 수 있는 XML 로 디코드한다.
 * dump 파일에 그대로 저장해 사용자가 사용자 expected 샘플과 직접 diff 할 수 있게 한다.
 */
function decodeSvgDataUrl(src: string): string {
  const i = src.indexOf(",");
  if (i < 0) return src;
  const header = src.slice(0, i);
  const payload = src.slice(i + 1);
  if (header.includes(";base64"))
    return Buffer.from(payload, "base64").toString("utf-8");
  try {
    return decodeURIComponent(payload);
  } catch {
    return payload;
  }
}

test("[진단] partial crop 영역: <img> raster bbox 와 Fabric 재로드 표시 bbox 를 함께 dump", async ({
  page,
}) => {
  const buffer = readFileSync(CODINY_SVG_PATH);
  await page.goto("/create");
  await page.locator("#editor-drop-file-picker").setInputFiles({
    buffer,
    mimeType: "image/svg+xml",
    name: "codiny.svg",
  });
  await expect(page.getByTestId("fabric-editor-canvas")).toBeVisible();

  await page.getByRole("button", { name: "Crop" }).click();
  await expect(page.getByTestId("fabric-mode")).toHaveText("crop");

  // partial 영역을 만들기 위해 cropRect 의 mr (middle-right), mb (middle-bottom)
  // edge handle 을 안쪽으로 drag 한다. handle hit area 는 fabric cornerSize
  // 기본값 (8~13 px) 이라 box edge 정확한 위치에서 mousedown 하면 잡힌다.
  // free ratio 는 selectedCropAspectRatioKey 가 null 인 기본 상태에서
  // useFabricCropMode 가 lockCropRectAspectRatio(ratio: null) 로 호출하므로
  // width/height 를 독립적으로 줄일 수 있다.
  const cropProbeBeforeShrink = await page
    .getByTestId("fabric-crop-rect")
    .boundingBox();
  if (!cropProbeBeforeShrink) throw new Error("crop probe missing");

  const mrStart = {
    x: cropProbeBeforeShrink.x + cropProbeBeforeShrink.width,
    y: cropProbeBeforeShrink.y + cropProbeBeforeShrink.height / 2,
  };
  const mrEnd = {
    x: cropProbeBeforeShrink.x + cropProbeBeforeShrink.width * 0.5,
    y: mrStart.y,
  };
  await page.mouse.move(mrStart.x, mrStart.y);
  await page.mouse.down();
  await page.mouse.move(mrEnd.x, mrEnd.y, { steps: 12 });
  await page.mouse.up();
  await page.waitForTimeout(80);

  const cropProbeAfterMr = await page
    .getByTestId("fabric-crop-rect")
    .boundingBox();
  if (!cropProbeAfterMr) throw new Error("crop probe missing after mr drag");

  const mbStart = {
    x: cropProbeAfterMr.x + cropProbeAfterMr.width / 2,
    y: cropProbeAfterMr.y + cropProbeAfterMr.height,
  };
  const mbEnd = {
    x: mbStart.x,
    y: cropProbeAfterMr.y + cropProbeAfterMr.height * 0.5,
  };
  await page.mouse.move(mbStart.x, mbStart.y);
  await page.mouse.down();
  await page.mouse.move(mbEnd.x, mbEnd.y, { steps: 12 });
  await page.mouse.up();
  await page.waitForTimeout(80);

  const cropProbeAfterShrink = await page
    .getByTestId("fabric-crop-rect")
    .boundingBox();
  const imageProbeBeforeApply = await page
    .getByTestId("fabric-active-image")
    .boundingBox();

  await page.getByRole("button", { name: "Apply crop" }).click();
  await expect(page.getByTestId("fabric-mode")).toHaveText("edit");

  const snapshotText =
    (await page.getByTestId("fabric-last-crop-apply-snapshot").textContent()) ??
    "";
  const snapshot = snapshotText.trim() ? JSON.parse(snapshotText) : null;

  // post-crop fabric Group / clipPath 의 raw 정보를 읽는다.
  // group bbox 어긋남 가설을 path bbox 비교 외 fabric internal 좌표로 직접 검증.
  const rawProbeText =
    (
      await page.getByTestId("fabric-active-image-raw-probe").textContent()
    )?.trim() ?? "";
  const rawProbe = rawProbeText ? JSON.parse(rawProbeText) : null;

  const metaText =
    (await page.getByTestId("current-image-metadata").textContent()) ?? "{}";
  const meta = JSON.parse(metaText) as {
    src: string;
    width: number;
    height: number;
  };

  // A. 결과 SVG 를 <img> 로 라스터 → bbox.
  // alpha 모드는 transparent 영역과 path 영역을 분리한다 (background 가 투명).
  // dark 모드는 stroke 픽셀 위치만 잡아 canvasRaster 와 같은 기준으로 비교한다.
  const imgRasterAlpha = await rasterizeImageInBrowser(page, meta.src, "alpha");
  const imgRasterDark = await rasterizeImageInBrowser(page, meta.src, "dark");

  // B. post-crop active image 영역을 page.screenshot 으로 잡는다. fabric canvas
  // 는 흰 배경 픽셀을 alpha=255 로 그리므로 alpha 측정은 active image 박스
  // 전체로 잡혀 무의미하다. dark 픽셀 (path stroke) 의 bbox 만 path 위치
  // 신호로 쓴다.
  const imageProbeAfterApply = await page
    .getByTestId("fabric-active-image")
    .boundingBox();
  let canvasRasterDark: RasterBbox | null = null;
  if (imageProbeAfterApply) {
    const png = await page.screenshot({
      clip: {
        x: imageProbeAfterApply.x,
        y: imageProbeAfterApply.y,
        width: imageProbeAfterApply.width,
        height: imageProbeAfterApply.height,
      },
    });
    canvasRasterDark = await rasterizePngBufferInBrowser(page, png, "dark");
  }

  // C. fabric lower canvas 의 toDataURL 결과를 그대로 raster 한다.
  // testid="fabric-editor-canvas" 는 canvas element 자체에 부착돼 있고
  // fabric Canvas 가 이 element 를 lower canvas (실제 렌더링) 로 사용한다.
  // background 가 transparent 인 native canvas 라 alpha 채널로 active image
  // 영역과 빈 픽셀을 분리할 수 있다.
  const canvasDataUrl = await page.evaluate(() => {
    const lower = document.querySelector(
      '[data-testid="fabric-editor-canvas"]',
    );
    if (!lower) return null;
    return (lower as HTMLCanvasElement).toDataURL("image/png");
  });
  let lowerCanvasRasterAlpha: RasterBbox | null = null;
  let lowerCanvasRasterDark: RasterBbox | null = null;
  if (canvasDataUrl) {
    lowerCanvasRasterAlpha = await rasterizeImageInBrowser(
      page,
      canvasDataUrl,
      "alpha",
    );
    lowerCanvasRasterDark = await rasterizeImageInBrowser(
      page,
      canvasDataUrl,
      "dark",
    );
  }

  // 결과 SVG 와 진단 dump 저장.
  const decodedSvg = decodeSvgDataUrl(meta.src);
  writeFileSync(join(OUT_DIR, "partial-crop-result.svg"), decodedSvg, "utf-8");

  const dump = {
    cropProbeBeforeShrink,
    cropProbeAfterMr,
    cropProbeAfterShrink,
    imageProbeBeforeApply,
    imageProbeAfterApply,
    metadataSize: { width: meta.width, height: meta.height },
    snapshot,
    rawProbe,
    imgRasterAlpha,
    imgRasterDark,
    canvasRasterDark,
    lowerCanvasRasterAlpha,
    lowerCanvasRasterDark,
  };
  writeFileSync(
    join(OUT_DIR, "partial-crop-diagnosis.json"),
    JSON.stringify(dump, null, 2),
    "utf-8",
  );

  // dump 자체가 비어 있으면 cropRect drag 가 통과되지 않았다는 신호.
  expect(snapshot).not.toBeNull();
  expect(meta.src.length).toBeGreaterThan(64);
  expect(imgRasterAlpha.width).toBeGreaterThan(0);
  expect(imgRasterAlpha.height).toBeGreaterThan(0);
});
