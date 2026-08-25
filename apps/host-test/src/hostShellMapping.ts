import type { FixtureEntry } from "./fixtures/types";
import { summarizeImageValue } from "./formatHostError";
import type {
  FixtureContext,
  ImageResultEntry,
  ImageResultFixtureContext,
  ImageResultLocalContext,
} from "./hostShellTypes";
import type { LocalImageSummary } from "./localImages/types";
import type { EditorImageResult } from "./imageEditorProtocol";

// EditorImageResult를 화면 표시용 entry로 변환한다. value 본문은 텍스트 노출용으로는
// preview/length만 남기고, 시각 확인용 <img> src로만 쓰일 rawValue를 별도 필드에 보관한다.
// fixtureContext/localContext는 호출자가 "최근 load 컨텍스트"를 알고 있을 때만 전달한다.
// 둘은 상호 배타적으로 채워진다 (handleLoadFixture/handleLocalFileChange가 시작 시 서로 비워 둔다).
export const toImageResultEntry = (
  result: EditorImageResult,
  source: "response" | "notification",
  contexts: {
    fixtureContext?: ImageResultFixtureContext;
    localContext?: ImageResultLocalContext;
  } = {},
): ImageResultEntry => ({
  source,
  kind: "ok",
  width: result.width,
  height: result.height,
  mimeType: result.mimeType,
  value: summarizeImageValue(result.value),
  rawValue: result.value,
  ts: Date.now(),
  fixtureContext: contexts.fixtureContext,
  localContext: contexts.localContext,
});

// LocalImageSummary에서 imageResult 패널 컨텍스트로 옮길 메타만 추린다.
// id/status/errorSummary는 패널에 노출하지 않으므로 제외한다.
export const toLocalContext = (
  summary: LocalImageSummary,
): ImageResultLocalContext => ({
  fileName: summary.fileName,
  mimeType: summary.mimeType,
  byteSize: summary.byteSize,
  loadedAt: summary.loadedAt,
  source: summary.source,
});

// FixtureEntry에서 패널 공유용 컨텍스트를 추출한다.
// data URL 본문이나 builder 참조는 담지 않고, 사용자에게 노출할 메타만 옮긴다.
export const toFixtureContext = (entry: FixtureEntry): FixtureContext => ({
  id: entry.id,
  label: entry.label,
  category: entry.category,
  expected: entry.expected,
});
