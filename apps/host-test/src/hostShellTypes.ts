import type { FixtureCategory, FixtureExpectedOutcome } from "./fixtures/types";
import type { FormattedErrorEntry, ImageValueSummary } from "./formatHostError";
import type { LocalImageSource } from "./localImages/types";
import type { EditorImageResult } from "./imageEditorProtocol";
import type { ControllerStatus } from "./useImageEditorController";

// 사용자에게 보여줄 status label. 내부 식별자는 ControllerStatus 그대로 두되,
// 한국어 표시 라벨은 한 곳에서만 관리한다.
export const STATUS_LABEL: Record<ControllerStatus, string> = {
  pending: "ready 신호 대기 중",
  ready: "ready 완료",
  failed: "ready 실패",
  terminated: "controller 종료",
};

// host UI가 추적하는 in-flight command 종류. updateImage/requestImageResult/cancel을 동시에
// 누르지 못하도록 같은 단일 채널로 둔다. cancel도 같은 in-flight 가드를 공유해
// load/apply 도중 취소 요청이 끼어들어 이중 호출이 발생하는 것을 막는다.
export type InFlightCommand = "updateImage" | "requestImageResult" | "cancel";

// fixture selector 초기값. 가장 작은 정상 입력을 기본값으로 두어
// host shell을 처음 띄운 사용자도 곧바로 load smoke를 재현할 수 있게 한다.
export const DEFAULT_FIXTURE_ID = "basic-png";

// host UI가 카테고리/기대결과를 한국어로 노출하기 위한 라벨.
// fixture catalog의 enum과 1:1로 짝을 맞추고, 새 enum이 늘면 이 표도 함께 갱신해야 한다.
export const FIXTURE_CATEGORY_LABEL: Record<FixtureCategory, string> = {
  basic: "기본",
  transparent: "투명도",
  vector: "벡터",
  large: "대용량",
  broken: "깨진 이미지",
  exif: "EXIF",
};

export const FIXTURE_EXPECTED_LABEL: Record<FixtureExpectedOutcome, string> = {
  "load-success": "정상 load 기대",
  "load-failure": "의도된 실패 입력",
};

// 마지막 fixture load 시도에 함께 실린 컨텍스트. command/error/result 패널이 공통으로 참조해
// "어느 fixture가 어떤 결과를 냈는지"를 단일 진실 원천에서 가져갈 수 있게 한다.
// data URL 본문은 절대 담지 않는다.
export type FixtureContext = {
  id: string;
  label: string;
  category: FixtureCategory;
  expected: FixtureExpectedOutcome;
};

// host UI 전반에서 fixture load/command outcome을 한 단어로 표현하는 union.
// LastFixtureSnapshot, LastCommandOutcome 두 곳이 같은 의미를 다른 이름으로 들고 가던 것을 일원화해
// 코드 리뷰와 e2e가 한 단어("status")만 기억하면 되도록 한다.
export type CommandStatus = "ok" | "error";

// 마지막으로 editor에 전달한 fixture snapshot. fixture 컨텍스트에 status와
// 실패 시 error 요약을 합쳐, last-fixture-summary 패널 한 곳에서 load 결과까지 따라갈 수 있게 한다.
export type LastFixtureSnapshot = FixtureContext & {
  ts: number;
  status: CommandStatus;
  errorSummary?: string;
};

// 마지막으로 실행한 host command 결과 요약. fixture load 흐름이면 fixture 컨텍스트도 함께 보관해
// command 패널만 보고도 "어느 fixture에 무엇을 했고 어떻게 끝났는지"를 추적할 수 있게 한다.
// data URL이나 raw payload 본문은 담지 않는다.
export type LastCommandOutcome = {
  name: InFlightCommand;
  status: CommandStatus;
  message?: string;
  ts: number;
  fixture?: FixtureContext;
};

// imageResult 패널에서 보여 줄 fixture 컨텍스트. command response 경로에서는 직전 load 컨텍스트를
// 그대로 끌어다 쓰고, notification 경로는 iframe push라서 fixture와 무관할 수 있다.
// source는 현재 "load-success" 단일 값이지만, 추후 notification 경로에서 별도 컨텍스트(예: editor가 push한 결과의 trigger)를
// 분기 표시할 가능성을 위해 discriminator 자리만 남겨 둔다. 단순 안내 라인 용도이며 디버깅 편의에 한정한다.
export type ImageResultFixtureContext = FixtureContext & {
  source: "load-success";
};

// imageResult 패널에서 보여 줄 local image 컨텍스트. fixture context와 동일한 자리에서
// "어느 local 파일이 직전 load의 입력이었는지"만 짚어 준다. data URL 본문은 절대 담지 않는다.
// fixtureContext와 동시에 채워질 일이 없도록 호출자(handleRequestImageResult)가 둘 중 하나만 선택해 보낸다.
export type ImageResultLocalContext = {
  fileName: string;
  mimeType: string;
  byteSize: number;
  loadedAt: number;
  source: LocalImageSource;
};

// requestImageResult response와 imageResult notification 두 경로에서 도착한 결과를
// 같은 패널에 표시한다. source로 어느 경로인지 구분하고, error는 response 경로에서만 발생한다.
// notification 경로는 iframe이 push한 metadata이므로 error 형태가 따로 들어오지 않는다.
//
// rawValue는 <img> src로만 쓰는 data URL 본문이다. 화면에 텍스트로 출력하면 안 되며,
// 사용자가 시각으로 결과를 확인할 수 있도록 작은 preview img 한 곳에서만 사용한다.
//
// fixtureContext/localContext는 "직전 load 입력"을 디버깅 편의용으로 함께 보여 주기 위한 옵션 필드.
// fixture load 흐름과 local file load 흐름은 시작 시점에 서로의 snapshot을 비워 두므로,
// 두 컨텍스트가 동시에 채워지는 일은 없다. notification 경로는 어느 입력과도 무관하게 push될 수 있어 둘 다 비어 있을 수 있다.
export type ImageResultEntry =
  | {
      source: "response";
      kind: "ok";
      width: number;
      height: number;
      mimeType: EditorImageResult["mimeType"];
      value: ImageValueSummary;
      rawValue: string;
      ts: number;
      fixtureContext?: ImageResultFixtureContext;
      localContext?: ImageResultLocalContext;
    }
  | {
      source: "response";
      kind: "error";
      error: FormattedErrorEntry;
      ts: number;
      fixtureContext?: ImageResultFixtureContext;
      localContext?: ImageResultLocalContext;
    }
  | {
      source: "notification";
      kind: "ok";
      width: number;
      height: number;
      mimeType: EditorImageResult["mimeType"];
      value: ImageValueSummary;
      rawValue: string;
      ts: number;
      fixtureContext?: ImageResultFixtureContext;
      localContext?: ImageResultLocalContext;
    };
