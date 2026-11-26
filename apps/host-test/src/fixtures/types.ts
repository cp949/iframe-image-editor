// host-test fixture catalog의 타입 계약을 모은다.
// 카탈로그 항목은 host UI가 사용자에게 노출할 메타와, 실제 updateImage 호출 시
// editor가 받을 string payload를 만들어내는 빌더를 함께 보관한다.
//
// 주의: data URL 본문이나 base64 raw 문자열은 화면/콘솔에 직접 노출하면 안 된다.
// UI는 `FixtureSummary` 형태만 들고 가도록 설계해, payload 빌더가 helper 안에서만 호출되게 한다.

// fixture 분류. host UI는 카테고리별로 fixture를 묶어 보여줄 수 있다.
// 새 분류를 늘릴 때는 README의 fixture 표도 함께 갱신한다.
export type FixtureCategory =
  | "basic"
  | "transparent"
  | "vector"
  | "large"
  | "broken"
  | "exif";

// fixture가 editor 쪽에서 어떻게 동작할 것으로 기대되는지를 표현한다.
// - load-success: updateImage 호출이 성공하고 editor가 정상 디코드한다.
// - load-failure: updateImage 흐름이 의도된 실패로 끝난다 (decode 실패 등).
// "후보지만 실행 불가능"한 fixture 상태는 두지 않는다.
// 새로 후보 상태가 필요해지면 그 시점에 union을 확장한다.
export type FixtureExpectedOutcome = "load-success" | "load-failure";

// fixture가 보유한 source 종류. 카탈로그는 문자열 data URL을 직접 들고 있지 않고
// build()를 통해 필요한 시점에만 payload를 만든다. 이렇게 하면 catalog import 비용이
// 거대한 base64 literal로 부풀지 않고, generated/svgText/broken을 같은 union으로 다룰 수 있다.
//
// - dataUrl: 사전에 작성된 짧은 data URL을 sync로 반환.
// - svgText: 정적 SVG 마크업. resolveFixtureImage가 data URL로 인코딩한다.
// - generated: 런타임 생성이 필요한 큰 이미지 또는 EXIF JPEG. canvas/encoding이 필요해 async 허용.
// - broken: 의도적으로 디코드에 실패하는 입력. 빌더가 던지면 안 되고, 잘못된 payload만 반환한다.
// - bundled: public/external/* 정적 자산을 fetch → data URL로 변환.
export type FixtureSource =
  | { kind: "dataUrl"; build: () => string }
  | { kind: "svgText"; build: () => string }
  | { kind: "generated"; build: () => Promise<string> }
  | { kind: "broken"; build: () => string }
  | { kind: "bundled"; build: () => Promise<string> };

// 카탈로그에 등록되는 단일 fixture entry.
// id는 host UI testid와 README 표 키로 동시에 쓰이므로 슬러그 형태를 유지한다.
export type FixtureEntry = {
  readonly id: string;
  readonly label: string;
  readonly category: FixtureCategory;
  readonly expected: FixtureExpectedOutcome;
  readonly source: FixtureSource;
  readonly notes: string;
};

// host UI가 카탈로그를 렌더할 때 들고 다니는 요약 타입.
// data URL 본문이나 builder 함수 참조 같은 위험한 필드는 포함하지 않는다.
// 이 타입을 통해 fixture 메타가 React state, props, console log 등에 새지 않게 한다.
export type FixtureSummary = {
  readonly id: string;
  readonly label: string;
  readonly category: FixtureCategory;
  readonly expected: FixtureExpectedOutcome;
  readonly notes: string;
};

// FixtureEntry에서 UI 노출용 요약만 추출한다.
// builder 참조는 의도적으로 떼어내 raw payload가 React tree에 흘러가지 않게 한다.
export const toFixtureSummary = (entry: FixtureEntry): FixtureSummary => ({
  id: entry.id,
  label: entry.label,
  category: entry.category,
  expected: entry.expected,
  notes: entry.notes,
});
