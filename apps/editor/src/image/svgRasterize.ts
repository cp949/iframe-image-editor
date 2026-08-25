// SVG 원본을 출력 직전에 PNG로 rasterize하는 helper.
//
// late rasterize 정책에 따라 SVG는 편집 단계에서는 정제된 SVG data URL을
// 그대로 유지하고, crop/export가 실제 출력 크기를 결정한 시점에 한 번만
// 목표 width/height로 PNG를 만든다. 이 helper는 그 단일 변환 지점이다.
//
// 구현은 `@cp949/web-image-util`의 public root API만 사용한다.
// `processImage(src).resize({ fit: "fill", width, height }).toDataURL({ format: "png" })`로
// 정확한 출력 크기를 강제하고, 결과 dataURL을 그대로 반환한다.
// `unsafe_processImage`는 사용하지 않는다.
//
// 실패는 일반 Error로 다시 던진다. 호출자는 export catch 정책에서
// 이 Error를 잡아 EditorErrorCode.export_failed로 매핑한다.
// helper 자체는 image pipeline error code 정책을 변경하지 않는다.

import { processImage } from "@cp949/web-image-util";

const RASTERIZE_FAILED_MESSAGE = "SVG could not be rasterized for export.";

export type SvgRasterizeInput = {
  readonly src: string;
  readonly width: number;
  readonly height: number;
  readonly mimeType?: "image/png";
};

export type SvgRasterizeResult = {
  readonly src: string;
  readonly width: number;
  readonly height: number;
  readonly mimeType: "image/png";
};

// 단위 테스트가 실제 라이브러리 호출 없이 입력/출력 invariant만 검증할 수 있도록
// imagePipeline 패턴과 동일하게 deps 주입을 허용한다.
export type SvgRasterizeDeps = {
  readonly processImage?: typeof processImage;
};

/**
 * 정제된 SVG data URL을 목표 width/height의 PNG data URL로 변환한다.
 *
 * - width/height는 호출자가 결정한 실제 출력 픽셀 크기로 그대로 강제한다 (fit: "fill").
 *   late rasterize 정책상 SVG의 본 viewBox 비율은 호출자가 이미 반영한 상태다.
 * - 출력 mimeType은 image/png만 지원한다. PNG 외 포맷은 아직 지원하지 않는다.
 * - 라이브러리 실패는 일반 Error로 wrap해 호출자가 export_failed로 매핑하도록 한다.
 */
export async function rasterizeSvgForOutput(
  input: SvgRasterizeInput,
  deps?: SvgRasterizeDeps,
): Promise<SvgRasterizeResult> {
  const run = deps?.processImage ?? processImage;

  let dataURL: string;
  try {
    const result = await run(input.src)
      .resize({ fit: "fill", width: input.width, height: input.height })
      .toDataURL({ format: "png" });
    dataURL = result.dataURL;
  } catch (error) {
    // ImageProcessError를 포함한 어떤 라이브러리 예외도 동일한 메시지로 통일한다.
    // 원본 cause를 보존해 호출자가 telemetry에서 추적할 수 있게 한다.
    throw new Error(RASTERIZE_FAILED_MESSAGE, { cause: error });
  }

  if (typeof dataURL !== "string" || dataURL.length === 0) {
    throw new Error(RASTERIZE_FAILED_MESSAGE);
  }

  return {
    src: dataURL,
    width: input.width,
    height: input.height,
    mimeType: "image/png",
  };
}
