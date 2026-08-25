// 사용자가 file picker나 drag-drop으로 제공한 `File`을 editor의 updateImage payload string으로 변환한다.
// 호출자(useHostLocalImageInput hook)는 helper 결과의 dataUrl을 controller.invoke("updateImage", [dataUrl]) 직전에만 사용하고
// 즉시 폐기한다. summary는 화면/state에 그대로 보관해도 안전하다 (data URL 본문이 들어 있지 않다).
//
// 정책 요약:
// - helper는 reject하지 않는다. 모든 실패 경로를 ReadLocalImageError로 묶어 항상 resolve한다.
//   호출자는 try/catch 대신 result.kind discriminator로 분기한다.
// - obvious non-image (image/* 도 아니고 확장자도 이미지 후보가 아님), 빈 파일, FileReader 실패/abort,
//   결과가 string 타입이 아닌 비정상 응답을 host-side에서 거절한다.
// - 최종 decode 정책은 editor 측에 맡긴다. 여기서는 editor로 보낼 가치가 없는 입력만 사전에 막는다.

import type {
  LocalImageSource,
  LocalImageSummary,
  ReadLocalImageError,
  ReadLocalImageOk,
  ReadLocalImageResult,
} from "./types";

// MIME이 image/*가 아닐 때 확장자 기반으로 이미지 후보 여부를 판단할 때 쓸 화이트리스트.
// 일반 사용자 환경에서 자주 노출되는 raster/vector 포맷만 등록한다. heic/heif처럼 brower decode 보장이 약한
// 포맷은 의도적으로 빼둔다 — 잘못된 확신을 주기보다 host UI에서 명시적으로 거절하는 편이 안전하다.
// MIME이 빈 문자열인 케이스(브라우저가 type을 못 채움)와, Windows/일부 업로드 경로에서 PNG/JPG가
// `application/octet-stream`으로 들어오는 케이스 모두 이 화이트리스트로 구제한다.
const IMAGE_EXTENSION_WHITELIST: ReadonlySet<string> = new Set([
  "png",
  "jpg",
  "jpeg",
  "webp",
  "gif",
  "svg",
  "avif",
]);

// fileName에서 마지막 확장자만 소문자로 뽑는다. 점이 없거나 확장자만 있으면 null.
// helper는 사용자 제공 fileName을 신뢰하지 않으므로 단순한 split 기반으로 충분하다.
const extractExtension = (fileName: string): string | null => {
  const dotIndex = fileName.lastIndexOf(".");
  if (dotIndex <= 0 || dotIndex === fileName.length - 1) return null;
  return fileName.slice(dotIndex + 1).toLowerCase();
};

// host-side guard. obvious non-image만 거절한다.
// - mimeType이 image/*로 시작하면 즉시 통과.
// - 그 외(빈 문자열이거나 image/*가 아닌 MIME)에서는 확장자 화이트리스트로 한 번 더 구제한다.
//   특히 Windows/일부 업로드 경로에서 PNG/JPG가 `application/octet-stream`으로 들어오는 경우를 살린다.
// - MIME도 image/*가 아니고 확장자도 화이트리스트에 없으면 거절. 거절 사유는 errorSummary에 짧은 한국어로 남긴다.
const validateImageLike = (
  mimeType: string,
  fileName: string,
): { ok: true } | { ok: false; reason: string } => {
  if (mimeType.startsWith("image/")) return { ok: true };
  const extension = extractExtension(fileName);
  if (extension && IMAGE_EXTENSION_WHITELIST.has(extension)) {
    return { ok: true };
  }
  // 거절 사유는 두 갈래를 합쳐서 만든다: MIME이 비어 있을 땐 확장자 단서가 없다는 사실만,
  // MIME이 비어 있지 않을 땐 어떤 MIME이 들어왔는지까지 함께 표시해 디버깅을 돕는다.
  const reason =
    mimeType === ""
      ? "MIME이 비어 있고 확장자도 이미지 후보가 아니라 editor로 보내지 않았다."
      : `이미지가 아닌 MIME(${mimeType})이고 확장자도 이미지 후보가 아니라 editor로 보내지 않았다.`;
  return { ok: false, reason };
};

// 새 입력 instance마다 부여할 id. 최신 브라우저에서는 crypto.randomUUID()를 우선 사용하고,
// 구형 브라우저 대비로 epoch ms + 짧은 랜덤 suffix fallback을 둔다. 이 host-test가 브라우저에서만
// helper를 호출한다는 전제이지만 fallback 비용이 거의 없으므로 안전망으로 유지한다.
const createLocalImageId = (): string => {
  if (
    typeof crypto !== "undefined" &&
    typeof crypto.randomUUID === "function"
  ) {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
};

// FileReader.readAsDataURL 결과를 Promise로 감싼다.
// onload/onerror/onabort를 모두 처리해, 셋 중 어느 경로로 끝나도 단일 Promise로 귀결한다.
// resolve/reject는 모두 string 또는 짧은 사유로 환원되어 상위 helper가 result kind만 결정하면 되게 한다.
const readDataUrlFromFile = (
  file: File,
): Promise<{ ok: true; dataUrl: string } | { ok: false; reason: string }> =>
  new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result;
      if (typeof result === "string" && result.length > 0) {
        resolve({ ok: true, dataUrl: result });
        return;
      }
      // ArrayBuffer 또는 빈 문자열은 readAsDataURL 정상 경로에서 거의 발생하지 않지만,
      // 환경이 비정상일 때 대비해 명시적으로 실패로 환원한다.
      resolve({
        ok: false,
        reason: "FileReader가 data URL 문자열이 아닌 결과를 반환했다.",
      });
    };
    reader.onerror = () => {
      const message = reader.error?.message;
      resolve({
        ok: false,
        reason:
          message && message.length > 0
            ? `파일 읽기 오류: ${message}`
            : "파일 읽기 중 오류가 발생했다.",
      });
    };
    reader.onabort = () => {
      resolve({ ok: false, reason: "파일 읽기가 중단되었다." });
    };
    reader.readAsDataURL(file);
  });

// 실패 결과를 만들 때 summary 공통 필드를 한 곳에서만 채워, 성공 분기와 모양이 어긋나지 않게 한다.
// loadedAt은 helper가 결과를 만들어내는 시점 기준으로 한 번만 찍는다.
const buildErrorResult = (params: {
  source: LocalImageSource;
  fileName: string;
  mimeType: string;
  byteSize: number;
  reason: string;
}): ReadLocalImageError => {
  const summary: LocalImageSummary = {
    id: createLocalImageId(),
    source: params.source,
    fileName: params.fileName,
    mimeType: params.mimeType,
    byteSize: params.byteSize,
    loadedAt: Date.now(),
    status: "error",
    errorSummary: params.reason,
  };
  return { kind: "error", summary };
};

// File을 host UI 표시용 summary와 updateImage payload string으로 함께 변환한다.
//
// 반환 정책:
// - 성공: { kind: "ok", summary, dataUrl }. summary는 state에 보관 가능하고, dataUrl은 호출자가
//   command 호출 직전 지역 변수로만 사용한다. summary 자체에는 dataUrl 본문이 들어가지 않는다.
// - 실패: { kind: "error", summary }. summary.status="error"이고 errorSummary에 짧은 한국어 사유가 담긴다.
//   helper는 reject하지 않으므로 호출자는 try/catch가 필요 없다.
//
// guard 순서:
// 1. byteSize === 0이면 즉시 거절. 빈 파일은 의미 없는 입력이고 FileReader가 빈 문자열을 반환할 수도 있다.
// 2. validateImageLike로 MIME/확장자 점검. obvious non-image는 editor로 보내지 않는다.
// 3. FileReader.readAsDataURL 결과를 받아 string이면 성공, 그 외(에러/abort/비string)는 실패로 환원한다.
export const readLocalImageFile = async (
  file: File,
  source: LocalImageSource,
): Promise<ReadLocalImageResult> => {
  const fileName = file.name;
  const mimeType = file.type;
  const byteSize = file.size;

  if (byteSize === 0) {
    return buildErrorResult({
      source,
      fileName,
      mimeType,
      byteSize,
      reason: "빈 파일이라 editor로 보내지 않았다.",
    });
  }

  const validation = validateImageLike(mimeType, fileName);
  if (!validation.ok) {
    return buildErrorResult({
      source,
      fileName,
      mimeType,
      byteSize,
      reason: validation.reason,
    });
  }

  const readResult = await readDataUrlFromFile(file);
  if (!readResult.ok) {
    return buildErrorResult({
      source,
      fileName,
      mimeType,
      byteSize,
      reason: readResult.reason,
    });
  }

  const summary: LocalImageSummary = {
    id: createLocalImageId(),
    source,
    fileName,
    mimeType,
    byteSize,
    loadedAt: Date.now(),
    status: "ok",
  };
  const ok: ReadLocalImageOk = {
    kind: "ok",
    summary,
    dataUrl: readResult.dataUrl,
  };
  return ok;
};
