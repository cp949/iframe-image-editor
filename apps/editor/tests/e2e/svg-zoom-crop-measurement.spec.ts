/**
 * SVG zoom crop 화질 회귀를 위한 evidence 수집용 측정 spec이다.
 *
 * 사용자 제공 회귀 fixture codiny.svg와 기존 mock-parent e2e에서 통과한
 * HIGH_DETAIL_SVG fixture를 동일한 zoom/Apply crop 절차로 흘려 metadata, decoded
 * raster size, dark detail pixel count, pre-crop/post-crop DOM box를 한 번에 측정해
 * docs/svg-zoom-crop-measurement.md로 기록한다.
 *
 * - 회귀 게이트가 아니다. expect 단언은 디코드 실패만 가드하고 결과는 파일에 남겨
 *   사용자가 두 fixture의 차이와 zoom 강도별 변화를 비교 분석할 수 있게 한다.
 * - /create 라우트는 mock-parent를 거치지 않지만 fabricSvgCrop 경로(useFabricCropMode.applyCrop)는
 *   동일하므로 SVG vector crop 분기 측정에 충분하다.
 * - codiny.svg는 사용자 제공 승인 회귀 fixture로
 *   `apps/editor/tests/e2e/fixtures/codiny.svg`에서 직접 읽으며, fixture가 부재하면
 *   skip하지 않고 측정이 실패하도록 둔다.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, type Page, test } from "@playwright/test";
import {
  countPngDarkDetailPixels,
  getPngDataUrlSize,
  wheelZoomAtViewportCenter,
} from "./helpers/editorCreate";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
// apps/editor/tests/e2e/ → repo root는 4 level 위. 측정 결과 markdown은 docs/에 쓴다.
const REPO_ROOT = join(__dirname, "..", "..", "..", "..");
// 사용자 제공 회귀 fixture는 editor e2e file-picker fixture 디렉터리에 둔다.
const CODINY_SVG_PATH = join(__dirname, "fixtures", "codiny.svg");
const DIAGNOSTIC_OUTPUT_DIR = join(REPO_ROOT, "docs", "svg-crop-diagnostics");
const MEASUREMENT_OUTPUT_PATH = join(
  REPO_ROOT,
  "docs",
  "svg-zoom-crop-measurement.md",
);

// mock-parent의 HIGH_DETAIL_SVG_DATA_URL과 동일 구조.
// intrinsic 16×16, viewBox 0 0 160 160, stroke-width 0.35의 얇은 path 40개.
const HIGH_DETAIL_LINES = Array.from(
  { length: 40 },
  (_, index) =>
    `<path d="M${2 + index * 4} 0 V160" stroke="#000000" stroke-width="0.35"/>`,
).join("");
const HIGH_DETAIL_SVG_BODY = `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 160 160"><rect width="160" height="160" fill="#ffffff"/>${HIGH_DETAIL_LINES}<rect x="20" y="20" width="20" height="20" fill="#ef4444"/><rect x="120" y="120" width="20" height="20" fill="#2563eb"/></svg>`;

// applyCrop 직전 fabric 입력 스냅샷.
// useFabricCropMode 가 hidden span 으로 노출하는 JSON 과 동일 shape 이며,
// e2e 가 read 한 뒤 모든 필드가 finite 한지 단언한다.
type CropApplyInputSnapshot = {
  readonly imageObject: {
    readonly left: number;
    readonly top: number;
    readonly scaleX: number;
    readonly scaleY: number;
    readonly originX: string;
    readonly originY: string;
    readonly width: number;
    readonly height: number;
  };
  readonly imageBoundingRect: {
    readonly left: number;
    readonly top: number;
    readonly width: number;
    readonly height: number;
  };
  readonly cropInnerBounds: {
    readonly left: number;
    readonly top: number;
    readonly width: number;
    readonly height: number;
  };
  readonly cropRegion: {
    readonly left: number;
    readonly top: number;
    readonly width: number;
    readonly height: number;
  };
  readonly canvasZoom: number;
  readonly viewportTransform: readonly [
    number,
    number,
    number,
    number,
    number,
    number,
  ];
  readonly outputScale: number;
  readonly recordedAt: string;
};

// 결과 SVG 의 outer 구조 파싱 결과.
// 측정 spec 이 직접 fullSrc 를 파싱해서 채우며, viewBox / outer transform 이
// 비어 있으면 측정이 실패하도록 단언한다.
type ParsedResultSvg = {
  readonly outerWidth: string;
  readonly outerHeight: string;
  readonly outerViewBox: string;
  readonly outerGroupTransform: string;
};

type MeasurementSnapshot = {
  readonly label: string;
  readonly fixtureKind: "codiny" | "high-detail";
  readonly zoomTimes: number;
  readonly inputBytes: number;
  readonly outputFormat: "svg" | "png" | "other";
  readonly metadataSize: { readonly width: number; readonly height: number };
  readonly decodedSize: { readonly width: number; readonly height: number };
  readonly preCropImageBox: {
    readonly width: number;
    readonly height: number;
  };
  readonly postCropImageBox: {
    readonly width: number;
    readonly height: number;
  };
  readonly darkPixels: number;
  readonly srcSnippet: string;
  readonly fullSrc: string;
  readonly cropApplyInput: CropApplyInputSnapshot;
  readonly parsedResultSvg: ParsedResultSvg;
};

/**
 * 단일 SVG buffer를 /create file picker로 업로드한 뒤 wheel zoom n회 + Apply crop을
 * 실행하고, fabricSvgCrop 경로가 만든 결과 image의 raster/픽셀/DOM 표면을 한 번에
 * 측정한다. zoom 횟수는 호출자가 지정해 zoom 강도가 metadata size와 detail 보존에
 * 어떤 영향을 주는지 비교할 수 있게 한다.
 */
async function measureSvgZoomCrop(
  page: Page,
  buffer: Buffer,
  fileName: string,
  fixtureKind: MeasurementSnapshot["fixtureKind"],
  label: string,
  zoomTimes: number,
): Promise<MeasurementSnapshot> {
  await page.goto("/create");
  // /create 초기 진입 시 file 입구는 EditorShellSections의 drop zone input이다.
  // edit 모드 진입 후 교체용 input(`#editor-replace-file-picker`)과는 분리되어 있다.
  await page.locator("#editor-drop-file-picker").setInputFiles({
    buffer,
    mimeType: "image/svg+xml",
    name: fileName,
  });
  await expect(page.getByTestId("fabric-editor-canvas")).toBeVisible();
  await wheelZoomAtViewportCenter(page, "in", { times: zoomTimes });

  // crop 진입 직전, viewport zoom이 적용된 image의 화면 표시 크기를 기록한다.
  // pre-crop pixel 영역과 post-crop raster 사이 비율을 비교할 때 필요하다.
  const preCropImageBox = await page
    .getByTestId("fabric-active-image")
    .boundingBox();
  if (!preCropImageBox)
    throw new Error("pre-crop fabric-active-image bounding box missing");

  await page.getByRole("button", { name: "Crop" }).click();
  await expect(page.getByTestId("fabric-mode")).toHaveText("crop");
  await page.getByRole("button", { name: "Apply crop" }).click();
  await expect(page.getByTestId("fabric-mode")).toHaveText("edit");

  // applyCrop 직전에 fabric 입력값이 hidden span 으로 노출된다.
  // 측정 spec 은 mode === "edit" 으로 돌아온 직후 textContent 를 읽어
  // createCroppedSvgImageRequest 가 받은 cropRegion / outputScale / imageObject 를 그대로 본다.
  const cropApplyInput = await readCropApplySnapshot(page);

  const metadataText =
    (await page.getByTestId("current-image-metadata").textContent()) ?? "{}";
  const metadata = JSON.parse(metadataText) as {
    src: string;
    width: number;
    height: number;
    vectorSource?: { kind: string; src: string } | null;
  };
  const decoded = await getPngDataUrlSize(page, metadata.src);
  const darkPixels = await countPngDarkDetailPixels(page, metadata.src);
  const postCropImageBox = await page
    .getByTestId("fabric-active-image")
    .boundingBox();
  if (!postCropImageBox)
    throw new Error("post-crop fabric-active-image bounding box missing");

  const outputFormat: MeasurementSnapshot["outputFormat"] =
    metadata.src.startsWith("data:image/svg+xml")
      ? "svg"
      : metadata.src.startsWith("data:image/png")
        ? "png"
        : "other";

  // partial crop 회귀 fix 이후 active image 의 src 는 PNG 로 raster 되지만
  // vectorSource 에는 createCroppedSvgImageRequest 의 결과 SVG 가 그대로 보존된다.
  // 측정 spec 의 outer SVG 구조 단언은 vectorSource SVG 를 기준으로 한다.
  // vectorSource 가 없는 경우(원본이 SVG 가 아니거나 fallback)에만 src 자체를
  // 파싱한다.
  const sourceForStructureParse = metadata.vectorSource?.src
    ? metadata.vectorSource.src
    : metadata.src;
  const parsedResultSvg = parseResultSvgStructure(sourceForStructureParse);

  return {
    label,
    fixtureKind,
    zoomTimes,
    inputBytes: buffer.length,
    outputFormat,
    metadataSize: { width: metadata.width, height: metadata.height },
    decodedSize: { width: decoded.width, height: decoded.height },
    preCropImageBox: {
      width: preCropImageBox.width,
      height: preCropImageBox.height,
    },
    postCropImageBox: {
      width: postCropImageBox.width,
      height: postCropImageBox.height,
    },
    darkPixels,
    srcSnippet: metadata.src.slice(0, 80),
    fullSrc: metadata.src,
    cropApplyInput,
    parsedResultSvg,
  };
}

/**
 * useFabricCropMode 가 노출하는 hidden span 텍스트를 읽어 입력 스냅샷으로 파싱한다.
 * span 이 비어 있거나 JSON 이 아니면 측정이 실패하도록 throw 한다.
 */
async function readCropApplySnapshot(
  page: Page,
): Promise<CropApplyInputSnapshot> {
  const text =
    (await page.getByTestId("fabric-last-crop-apply-snapshot").textContent()) ??
    "";
  if (!text.trim()) {
    throw new Error(
      "fabric-last-crop-apply-snapshot is empty — useFabricCropMode did not record applyCrop input",
    );
  }
  return JSON.parse(text) as CropApplyInputSnapshot;
}

/**
 * 결과 SVG 의 outer 구조(width/height/viewBox + 첫 transform <g>) 를
 * 정규식 기반으로 추출한다. outer SVG 에는 clipPath 를 담은 defs 가 먼저 올 수
 * 있으므로 첫 번째 g 가 아니라 transform 이 있는 g 를 찾는다.
 * 비SVG 결과거나 outer 구조가 없으면 빈 문자열로 두어 단언이 fail 하도록 한다.
 */
function parseResultSvgStructure(src: string): ParsedResultSvg {
  if (!src.startsWith("data:image/svg+xml")) {
    return {
      outerWidth: "",
      outerHeight: "",
      outerViewBox: "",
      outerGroupTransform: "",
    };
  }
  const xml = decodeSvgDataUrl(src);
  const outerSvgMatch = xml.match(/<svg\b([^>]*)>/i);
  const attrs = outerSvgMatch?.[1] ?? "";
  const widthMatch = attrs.match(/\bwidth\s*=\s*"([^"]*)"/i);
  const heightMatch = attrs.match(/\bheight\s*=\s*"([^"]*)"/i);
  const viewBoxMatch = attrs.match(/\bviewBox\s*=\s*"([^"]*)"/i);
  const outerGroupMatch = xml.match(/<g\b[^>]*\btransform\s*=\s*"([^"]*)"/i);
  return {
    outerWidth: widthMatch?.[1] ?? "",
    outerHeight: heightMatch?.[1] ?? "",
    outerViewBox: viewBoxMatch?.[1] ?? "",
    outerGroupTransform: outerGroupMatch?.[1] ?? "",
  };
}

/**
 * SVG data URL을 디코드해 사람이 읽을 수 있는 SVG XML로 변환한다.
 * crop SVG의 transform/viewBox 본문을 파일에 그대로 저장해 zoom별 차이를
 * 사용자가 diff할 수 있게 한다.
 */
function decodeSvgDataUrl(dataUrl: string): string {
  const commaIndex = dataUrl.indexOf(",");
  if (commaIndex < 0) return dataUrl;
  const header = dataUrl.slice(0, commaIndex);
  const payload = dataUrl.slice(commaIndex + 1);
  if (header.includes(";base64")) {
    return Buffer.from(payload, "base64").toString("utf-8");
  }
  try {
    return decodeURIComponent(payload);
  } catch {
    return payload;
  }
}

function formatSnapshotRow(snapshot: MeasurementSnapshot): string {
  // raster:display 비율은 화면 표시 크기 대비 raster 해상도가 충분한지 한눈에
  // 보여주는 핵심 지표다. SVG가 fit으로 표시될 때 이 값이 1 미만이면 흐려진다.
  const rasterDisplayRatio =
    snapshot.postCropImageBox.width > 0
      ? (snapshot.decodedSize.width / snapshot.postCropImageBox.width).toFixed(
          2,
        )
      : "n/a";
  return [
    `| ${snapshot.fixtureKind} | ${snapshot.zoomTimes} | ${snapshot.outputFormat} | ${snapshot.metadataSize.width}×${snapshot.metadataSize.height} | ${snapshot.decodedSize.width}×${snapshot.decodedSize.height} | ${snapshot.preCropImageBox.width.toFixed(0)}×${snapshot.preCropImageBox.height.toFixed(0)} | ${snapshot.postCropImageBox.width.toFixed(0)}×${snapshot.postCropImageBox.height.toFixed(0)} | ${rasterDisplayRatio} | ${snapshot.darkPixels} |`,
  ].join("\n");
}

/**
 * 단일 measurement snapshot 의 raw fabric 입력값과 파싱된 SVG outer 구조를
 * 사람이 diff 하기 쉬운 형태로 직렬화한다. 각 fixture × zoom 조합마다 한 블록을
 * 만들고, root cause 진단 시 입력값 별 어긋남을 직접 비교할 수 있게 한다.
 */
function formatRawInputBlock(snapshot: MeasurementSnapshot): string {
  const input = snapshot.cropApplyInput;
  const parsed = snapshot.parsedResultSvg;
  const fixed = (value: number) => value.toFixed(4);
  return [
    `### ${snapshot.fixtureKind} zoom ${snapshot.zoomTimes}`,
    "",
    `- imageObject: left=${fixed(input.imageObject.left)} top=${fixed(input.imageObject.top)} scaleX=${fixed(input.imageObject.scaleX)} scaleY=${fixed(input.imageObject.scaleY)} originX=${input.imageObject.originX} originY=${input.imageObject.originY} width=${fixed(input.imageObject.width)} height=${fixed(input.imageObject.height)}`,
    `- imageBoundingRect: left=${fixed(input.imageBoundingRect.left)} top=${fixed(input.imageBoundingRect.top)} width=${fixed(input.imageBoundingRect.width)} height=${fixed(input.imageBoundingRect.height)}`,
    `- cropInnerBounds (raw): left=${fixed(input.cropInnerBounds.left)} top=${fixed(input.cropInnerBounds.top)} width=${fixed(input.cropInnerBounds.width)} height=${fixed(input.cropInnerBounds.height)}`,
    `- cropRegion (createCroppedSvgImageRequest 인자): left=${input.cropRegion.left} top=${input.cropRegion.top} width=${input.cropRegion.width} height=${input.cropRegion.height}`,
    `- canvasZoom=${fixed(input.canvasZoom)}, viewportTransform=[${input.viewportTransform.map(fixed).join(", ")}]`,
    `- outputScale=${fixed(input.outputScale)}`,
    `- parsed result SVG: width=${parsed.outerWidth} height=${parsed.outerHeight} viewBox="${parsed.outerViewBox}"`,
    `- outer <g> transform: ${parsed.outerGroupTransform}`,
    "",
  ].join("\n");
}

test("[측정] codiny.svg vs HIGH_DETAIL_SVG zoom crop 결과", async ({
  page,
}) => {
  // evidence 수집 목적. docs/svg-zoom-crop-measurement.md 출력이 목적이며
  // 회귀 단언은 디코드 실패가 아닌지만 가드한다.
  mkdirSync(DIAGNOSTIC_OUTPUT_DIR, { recursive: true });
  const codinyBuffer = readFileSync(CODINY_SVG_PATH);
  const highDetailBuffer = Buffer.from(HIGH_DETAIL_SVG_BODY, "utf-8");

  const zoomLevels = [8, 16, 24, 32] as const;
  const fixtures = [
    {
      kind: "codiny" as const,
      buffer: codinyBuffer,
      name: "codiny.svg",
      label: "codiny.svg (intrinsic 91×114, viewBox 91×114, pure path)",
    },
    {
      kind: "high-detail" as const,
      buffer: highDetailBuffer,
      name: "high-detail.svg",
      label:
        "HIGH_DETAIL_SVG (intrinsic 16×16, viewBox 160×160, 40 thin paths)",
    },
  ];

  const snapshots: MeasurementSnapshot[] = [];
  for (const fixture of fixtures) {
    for (const zoomTimes of zoomLevels) {
      const snapshot = await measureSvgZoomCrop(
        page,
        fixture.buffer,
        fixture.name,
        fixture.kind,
        fixture.label,
        zoomTimes,
      );
      snapshots.push(snapshot);
    }
  }

  const tableHeader = [
    "| fixture | zoomN | format | metadata | decoded raster | pre-crop DOM | post-crop DOM | raster/post DOM | dark px |",
    "| --- | --- | --- | --- | --- | --- | --- | --- | --- |",
  ].join("\n");
  const tableRows = snapshots.map(formatSnapshotRow).join("\n");

  const fixtureNotes = fixtures
    .map((fixture) => `- **${fixture.kind}**: ${fixture.label}`)
    .join("\n");

  // 진단용 raw 입력 블록은 fixture × zoom 별로 한 덩어리로 출력한다.
  // 사용자가 codiny zoom 16(정상) 과 zoom 24/32(회귀) 의 cropRegion / outputScale /
  // outer transform 을 직접 비교할 수 있게 하는 것이 목적이다.
  const rawInputBlocks = snapshots.map(formatRawInputBlock).join("\n");

  const markdown = [
    "# SVG zoom crop 화질 측정",
    "",
    "각 fixture를 /create file picker로 업로드 → wheel zoom n회 → Apply crop을 수행한 결과.",
    "측정 절차는 svg-zoom-crop-measurement.spec.ts에 들어 있다.",
    "",
    "## fixture",
    "",
    fixtureNotes,
    "",
    "## 측정 표",
    "",
    "raster/post DOM은 crop 결과 raster 가로 픽셀 / crop 후 화면 표시 가로 px이다.",
    "1 이상이면 화면 표시에서 다운스케일이라 sharp, 1 미만이면 업스케일이라 흐려진다.",
    "",
    tableHeader,
    tableRows,
    "",
    "## raw fabric 입력 / 결과 SVG 구조",
    "",
    "useFabricCropMode 가 createCroppedSvgImageRequest 를 호출하기 직전 입력값과,",
    "그 결과로 만들어진 outer SVG 의 viewBox / 첫 <g> transform 을 같이 기록한다.",
    "회귀 발생 시 cropRegion / outputScale / outer transform 을 직접 diff 한다.",
    "",
    rawInputBlocks,
  ].join("\n");

  writeFileSync(MEASUREMENT_OUTPUT_PATH, markdown, "utf-8");

  // codiny zoom 16(정상)과 zoom 24(detail 0)의 SVG 본문을 사람이 diff할 수 있도록
  // 별도 파일로 저장한다. zoom 32까지 함께 두어 zoom 24/32가 같은 SVG인지도 확인한다.
  for (const snapshot of snapshots) {
    if (snapshot.fixtureKind !== "codiny") continue;
    const decoded = decodeSvgDataUrl(snapshot.fullSrc);
    const outputPath = join(
      DIAGNOSTIC_OUTPUT_DIR,
      `codiny-crop-zoom${snapshot.zoomTimes}.svg`,
    );
    writeFileSync(outputPath, decoded, "utf-8");
  }

  // snapshot completeness 단언.
  // 모든 입력 필드가 finite 하고 viewportTransform 이 6 원소이며 parsed outer
  // viewBox / outer <g> transform 이 비어 있지 않아야 한다. 이 단언이 fail 하면
  // probe 자체가 망가진 것이며, 후속 가설 진단을 진행하지 않는다.
  for (const snapshot of snapshots) {
    const input = snapshot.cropApplyInput;
    const parsed = snapshot.parsedResultSvg;
    const finiteFields: Record<string, number> = {
      "imageObject.left": input.imageObject.left,
      "imageObject.top": input.imageObject.top,
      "imageObject.scaleX": input.imageObject.scaleX,
      "imageObject.scaleY": input.imageObject.scaleY,
      "imageObject.width": input.imageObject.width,
      "imageObject.height": input.imageObject.height,
      "imageBoundingRect.left": input.imageBoundingRect.left,
      "imageBoundingRect.top": input.imageBoundingRect.top,
      "imageBoundingRect.width": input.imageBoundingRect.width,
      "imageBoundingRect.height": input.imageBoundingRect.height,
      "cropInnerBounds.left": input.cropInnerBounds.left,
      "cropInnerBounds.top": input.cropInnerBounds.top,
      "cropInnerBounds.width": input.cropInnerBounds.width,
      "cropInnerBounds.height": input.cropInnerBounds.height,
      "cropRegion.left": input.cropRegion.left,
      "cropRegion.top": input.cropRegion.top,
      "cropRegion.width": input.cropRegion.width,
      "cropRegion.height": input.cropRegion.height,
      canvasZoom: input.canvasZoom,
      outputScale: input.outputScale,
    };
    for (const [field, value] of Object.entries(finiteFields)) {
      expect(
        Number.isFinite(value),
        `${snapshot.fixtureKind} zoom ${snapshot.zoomTimes} field ${field} must be finite (got ${value})`,
      ).toBe(true);
    }
    expect(input.viewportTransform.length, "viewportTransform 은 6 원소").toBe(
      6,
    );
    for (let index = 0; index < input.viewportTransform.length; index += 1) {
      expect(
        Number.isFinite(input.viewportTransform[index]),
        `${snapshot.fixtureKind} zoom ${snapshot.zoomTimes} viewportTransform[${index}] must be finite`,
      ).toBe(true);
    }
    expect(input.imageObject.originX.length).toBeGreaterThan(0);
    expect(input.imageObject.originY.length).toBeGreaterThan(0);
    expect(input.recordedAt.length).toBeGreaterThan(0);
    expect(parsed.outerViewBox.length).toBeGreaterThan(0);
    expect(parsed.outerGroupTransform.length).toBeGreaterThan(0);
    expect(parsed.outerWidth.length).toBeGreaterThan(0);
    expect(parsed.outerHeight.length).toBeGreaterThan(0);
  }

  // 디코드 실패 자체도 측정 회귀 신호이므로 함께 가드한다.
  for (const snapshot of snapshots) {
    expect(snapshot.decodedSize.width).toBeGreaterThan(0);
    expect(snapshot.decodedSize.height).toBeGreaterThan(0);
  }
});
