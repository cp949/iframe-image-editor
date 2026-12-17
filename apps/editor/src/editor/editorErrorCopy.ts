// editor 화면에 보여줄 오류·한도 문구.
// protocol의 error message는 host 계약이라 영어로 두고, 화면은 code로만 문구를 고른다.

import {
  MAX_IMAGE_INPUT_MEGABYTES,
  MAX_IMAGE_INPUT_MEGAPIXELS,
} from "../image/imageSizePolicy";
import type { EditorErrorCode } from "../state/editorState";

export type EditorErrorCopy = {
  readonly title: string;
  readonly body: string;
};

// 한도 숫자는 크기 정책 상수에서 만들어 정책과 문구가 어긋나지 않게 한다.
const MEGABYTES_TEXT = `${MAX_IMAGE_INPUT_MEGABYTES}MB`;
const PIXELS_TEXT = `${(MAX_IMAGE_INPUT_MEGAPIXELS * 100).toLocaleString("en-US")}만 화소`;

export const IMAGE_INPUT_LIMIT_SUMMARY = `JPG, PNG, SVG 등 이미지 파일. 최대 ${MEGABYTES_TEXT}, ${PIXELS_TEXT}`;

// export_failed는 상태가 error로 남아 완료를 다시 누를 수 없다.
// 그래서 실제로 가능한 행동(교체, 취소)만 안내한다.
const ERROR_COPY: Record<EditorErrorCode, EditorErrorCopy> = {
  image_too_large: {
    title: "이미지가 너무 커요",
    body: `${MEGABYTES_TEXT}, ${PIXELS_TEXT} 이하 이미지를 선택하세요.`,
  },
  invalid_image: {
    title: "이미지 파일이 아니에요",
    body: "JPG, PNG, SVG 같은 이미지 파일을 선택하세요.",
  },
  image_decode_failed: {
    title: "이미지를 열 수 없어요",
    body: "파일이 손상되었거나 지원하지 않는 형식이에요. 다른 파일을 선택하세요.",
  },
  export_failed: {
    title: "편집한 이미지를 만들지 못했어요",
    body: "다른 이미지를 선택하거나 취소하세요.",
  },
};

export function getEditorErrorCopy(code: EditorErrorCode): EditorErrorCopy {
  return ERROR_COPY[code];
}
