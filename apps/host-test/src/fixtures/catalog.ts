// host-test가 사용자에게 노출하는 fixture catalog를 정의한다.
// PNG/SVG/large/broken/EXIF 입력을 다양하게 제공해 host shell에서
// load → state → export → error flow를 반복 재현할 수 있게 한다.
//
// 원칙:
// - data URL/base64 raw 본문은 UI 표시용 타입(FixtureSummary)에 노출하지 않는다.
// - 큰 이미지는 거대한 base64 literal을 소스에 박지 않고 런타임 생성기로 만든다.
// - broken fixture는 의도된 실패 입력임을 notes에 명시한다.
// - EXIF JPEG는 mock-parent의 fixture builder와 동일한 패턴을 host-test 안에서 재구성한다
//   (apps/host-test/README.md의 import 경계 원칙상 editor 앱 source를 직접 import하지 않는다).

import { createExifOrientationJpegDataUrl } from "./createExifOrientationJpeg";
import { createLargePngDataUrl } from "./createLargePngDataUrl";
import { loadBundledImageAsDataUrl } from "./loadBundledImage";
import type { FixtureEntry } from "./types";

// 외부 공개 fixture는 Vite public 자산(`apps/host-test/public/external/`)으로 둔다.
// Vite가 public/*을 root 경로에 그대로 제공하므로, host-test 실행 시 같은 origin의
// `/external/<filename>`으로 fetch할 수 있다. 번들 import가 아닌 정적 path를 써서
// fixture URL과 배포 결과의 자산 책임을 분리한다.
const WMC_PHOTO_URL = "/external/wmc-signac-still-life-thumb400.jpg";
const WMC_SVG_URL = "/external/wmc-monitor-icon.svg";

// 8x8 단색 PNG. 가장 작은 정상 입력으로 load/export smoke 기준이 된다.
const BASIC_PNG_DATA_URL =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAgAAAAIAQMAAAD+wSzIAAAABlBMVEX///+/v7+jQ3Y5AAAADklEQVQI12P4AIX8EAgALgAD/aNpbtEAAAAASUVORK5CYII=";

// 4x4 alpha channel 포함 PNG. RGBA 픽셀이 섞여 있어 editor의 alpha 처리/합성을
// smoke로 확인할 수 있다. 직접 작성한 작은 base64이며 외부 자산이 아니다.
// pixel layout: 좌상단 반투명 teal, 우상단 완전 투명, 하단 두 줄 불투명 흰색.
const TRANSPARENT_PNG_DATA_URL =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAYAAACp8Z5+AAAAIUlEQVQYV2NkYGD4z4AEGBkYGBig+D8+RoYBkYHRkAYAAGCQA/3X3+NnAAAAAElFTkSuQmCC";

// 정적 SVG 마크업. script 태그나 외부 reference가 없어 sanitize 정책 적용 후에도
// 정상 load fixture로 유지된다.
const SIMPLE_SVG_TEXT = `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32"><rect width="32" height="32" fill="#0f766e"/><circle cx="16" cy="16" r="8" fill="white"/></svg>`;

// script/event handler/외부 reference/foreignObject가 섞여 있는 SVG.
// sanitize 정책에 따라 위험 요소는 제거된 뒤 load-success로 마무리된다.
// 호스트는 sanitize 결과를 직접 검사하지 않고, fixture flow가 깨지지 않는지만 확인한다.
const UNSAFE_SVG_TEXT = `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32" onload="alert(1)"><script>alert(2)</script><foreignObject width="32" height="32"><div xmlns="http://www.w3.org/1999/xhtml">html</div></foreignObject><image href="https://evil.example/x.png" width="32" height="32"/><rect width="32" height="32" fill="#0f766e"/></svg>`;

// 의도적으로 sanitize/compat preprocess에서 실패할 broken SVG.
// open tag만 있고 닫히지 않아 DOMParser가 parser error를 만든다.
// editor가 image_decode_failed로 보고하는지 host에서 관찰한다.
const BROKEN_SVG_TEXT = `<svg><rect>`;

// 의도적으로 디코드에 실패하는 PNG data URL.
// base64 본문은 'not-a-png-image'를 인코딩한 값이라 PNG signature를 만족하지 않는다.
// editor가 invalid_image 또는 image_decode_failed 흐름을 어떻게 노출하는지 host에서 관찰하기 위한 입력이다.
const BROKEN_IMAGE_DATA_URL = "data:image/png;base64,bm90LWEtcG5nLWltYWdl";

// fixture 카탈로그 본체.
// 순서는 host UI에서 그대로 렌더된다. 가장 단순한 정상 입력이 먼저 오도록 정렬해 두었다.
export const FIXTURE_CATALOG: readonly FixtureEntry[] = [
  {
    id: "basic-png",
    label: "Basic PNG (8x8)",
    category: "basic",
    expected: "load-success",
    source: {
      kind: "dataUrl",
      build: () => BASIC_PNG_DATA_URL,
    },
    notes: "8x8 단색 PNG. 정상 load 기준 fixture.",
  },
  {
    id: "transparent-png",
    label: "Transparent PNG (4x4)",
    category: "transparent",
    expected: "load-success",
    source: {
      kind: "dataUrl",
      build: () => TRANSPARENT_PNG_DATA_URL,
    },
    notes:
      "alpha channel 픽셀이 섞인 작은 PNG. editor의 alpha 처리 smoke 입력.",
  },
  {
    id: "simple-svg",
    label: "Simple SVG (32x32)",
    category: "vector",
    expected: "load-success",
    source: {
      kind: "svgText",
      build: () => SIMPLE_SVG_TEXT,
    },
    notes:
      "script 없는 정적 SVG. sanitize 정책 적용 후에도 정상 load fixture로 유지된다.",
  },
  {
    id: "unsafe-svg",
    label: "Unsafe SVG (sanitize 후 load)",
    category: "vector",
    expected: "load-success",
    source: {
      kind: "svgText",
      build: () => UNSAFE_SVG_TEXT,
    },
    notes:
      "script/event handler/foreignObject/외부 reference가 섞인 SVG. SVG wrapper가 위험 요소만 제거하고 load-success로 이어진다.",
  },
  {
    id: "broken-svg",
    label: "Broken SVG (XML parse 실패)",
    category: "broken",
    expected: "load-failure",
    source: {
      kind: "svgText",
      build: () => BROKEN_SVG_TEXT,
    },
    notes:
      "SVG preprocess가 XML parse 실패로 fail-closed 한다. host에서는 image_decode_failed command failure와 error notify로 관찰된다.",
  },
  {
    id: "large-generated-png",
    label: "Large generated PNG (1024x1024)",
    category: "large",
    expected: "load-success",
    source: {
      kind: "generated",
      build: () => createLargePngDataUrl(1024),
    },
    notes:
      "canvas 그라데이션으로 host에서 생성하는 큰 PNG. base64 literal을 커밋하지 않기 위해 런타임 생성한다.",
  },
  {
    id: "too-large-generated-png",
    label: "Too large generated PNG (6000x4001)",
    category: "large",
    expected: "load-failure",
    source: {
      kind: "generated",
      build: () => createLargePngDataUrl({ width: 6000, height: 4001 }),
    },
    notes: "pixel 제한(24MP)을 초과하므로 image_too_large로 거절된다.",
  },
  {
    id: "broken-image",
    label: "Broken image (invalid PNG)",
    category: "broken",
    expected: "load-failure",
    source: {
      kind: "broken",
      build: () => BROKEN_IMAGE_DATA_URL,
    },
    notes:
      "의도된 실패 입력. PNG signature를 만족하지 않으므로 editor가 invalid_image 또는 image_decode_failed로 보고할 것을 기대한다.",
  },
  {
    id: "exif-orientation-1-jpeg",
    label: "EXIF orientation 1 JPEG (identity)",
    category: "exif",
    expected: "load-success",
    source: {
      kind: "generated",
      build: () => createExifOrientationJpegDataUrl(1),
    },
    notes:
      "stored 120x80, orientation 1 (identity, no-op). displayed 120x80. 정규화 후에도 크기/방향이 유지된다.",
  },
  {
    id: "exif-orientation-2-jpeg",
    label: "EXIF orientation 2 JPEG (flip horizontal)",
    category: "exif",
    expected: "load-success",
    source: {
      kind: "generated",
      build: () => createExifOrientationJpegDataUrl(2),
    },
    notes: "stored 120x80, orientation 2 (flip horizontal). displayed 120x80.",
  },
  {
    id: "exif-orientation-3-jpeg",
    label: "EXIF orientation 3 JPEG (rotate 180°)",
    category: "exif",
    expected: "load-success",
    source: {
      kind: "generated",
      build: () => createExifOrientationJpegDataUrl(3),
    },
    notes: "stored 120x80, orientation 3 (rotate 180°). displayed 120x80.",
  },
  {
    id: "exif-orientation-4-jpeg",
    label: "EXIF orientation 4 JPEG (flip vertical)",
    category: "exif",
    expected: "load-success",
    source: {
      kind: "generated",
      build: () => createExifOrientationJpegDataUrl(4),
    },
    notes: "stored 120x80, orientation 4 (flip vertical). displayed 120x80.",
  },
  {
    id: "exif-orientation-5-jpeg",
    label: "EXIF orientation 5 JPEG (transpose)",
    category: "exif",
    expected: "load-success",
    source: {
      kind: "generated",
      build: () => createExifOrientationJpegDataUrl(5),
    },
    notes:
      "stored 120x80, orientation 5 (transpose). displayed 80x120. swap 동작.",
  },
  {
    id: "exif-orientation-6-jpeg",
    label: "EXIF orientation 6 JPEG (정규화 후 load)",
    category: "exif",
    expected: "load-success",
    source: {
      kind: "generated",
      build: () => createExifOrientationJpegDataUrl(6),
    },
    notes:
      "stored 120x80, orientation 6 (시계 방향 90°) EXIF JPEG. EXIF 정규화로 보이는 방향(80x120)으로 load/export되며, 외부 Apply 결과 metadata도 정규화된 80x120을 보고한다.",
  },
  {
    id: "exif-orientation-7-jpeg",
    label: "EXIF orientation 7 JPEG (transverse)",
    category: "exif",
    expected: "load-success",
    source: {
      kind: "generated",
      build: () => createExifOrientationJpegDataUrl(7),
    },
    notes:
      "stored 120x80, orientation 7 (transverse). displayed 80x120. swap 동작.",
  },
  {
    id: "exif-orientation-8-jpeg",
    label: "EXIF orientation 8 JPEG (rotate 90° CCW)",
    category: "exif",
    expected: "load-success",
    source: {
      kind: "generated",
      build: () => createExifOrientationJpegDataUrl(8),
    },
    notes:
      "stored 120x80, orientation 8 (rotate 90° CCW). displayed 80x120. swap 동작.",
  },
  {
    id: "external-wmc-photo-jpeg",
    label: "External WMC CC0 photo (JPEG)",
    category: "basic",
    expected: "load-success",
    source: {
      kind: "bundled",
      build: () => loadBundledImageAsDataUrl(WMC_PHOTO_URL),
    },
    notes:
      "Wikimedia Commons CC0 1.0 사진(Paul Signac, MET 디지털화). 라이선스 evidence는 public/external/SOURCES.md에 보존. 외부 도구가 만든 실제 JPEG의 pipeline smoke.",
  },
  {
    id: "external-wmc-svg",
    label: "External WMC CC0 SVG",
    category: "vector",
    expected: "load-success",
    source: {
      kind: "bundled",
      build: () => loadBundledImageAsDataUrl(WMC_SVG_URL),
    },
    notes:
      "Wikimedia Commons CC0 SVG(모니터 아이콘). 라이선스 evidence는 public/external/SOURCES.md에 보존. base64 SVG data URL이 editor svgPreprocess의 base64 분기를 거쳐 sanitize/compat 단계까지 정상 통과한다.",
  },
];

// id로 fixture를 조회한다. UI에서 선택된 id 문자열을 다시 entry로 매핑할 때 사용한다.
export const findFixtureById = (id: string): FixtureEntry | undefined =>
  FIXTURE_CATALOG.find((entry) => entry.id === id);
