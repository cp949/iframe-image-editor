// host-test가 사용자 로컬 입력(`File`)을 editor의 updateImage payload로 변환할 때 들고 다닐
// 안전한 메타 타입을 모은다. fixture catalog와 마찬가지로, data URL 본문은 이 타입군의 어느 필드에도
// 포함되지 않는다. data URL은 helper 반환에서 dataUrl 필드로만 노출하고 호출자가 즉시 폐기한다.
//
// 주의:
// - 이 모듈은 editor 구현 파일이나 iframecall 내부 helper를 import하지 않는다.
// - LocalImageSummary는 React state, props, console log 어디에 흘러도 raw payload가 새지 않도록 설계한다.

// 사용자가 어떤 입력 방식으로 파일을 제공했는지 식별한다.
// file-picker는 <input type="file">, drag-drop은 dragover/drop 핸들러 경로다.
// 같은 helper가 두 경로를 모두 처리하므로 표면 상의 출처만 구분한다.
export type LocalImageSource = "file-picker" | "drag-drop";

// 단일 local image 입력의 처리 결과 라벨.
// fixture 흐름의 CommandStatus와 같은 의미를 host UI에서 일관되게 쓰기 위해 같은 단어를 채택한다.
export type LocalImageStatus = "ok" | "error";

// host UI/state/result 패널이 공유할 안전한 표시용 summary.
// data URL 본문이나 File 참조는 절대 담지 않는다. 화면에 노출해도 무해한 메타만 보관한다.
//
// 필드 의도:
// - id: host-side에서 부여한 입력 식별자. 같은 파일이 두 번 들어와도 별도 instance로 추적할 수 있게 unique.
// - source: 어느 UI 경로에서 들어왔는지 (file-picker/drag-drop).
// - fileName: 사용자에게 보여줄 원본 파일 이름. 빈 문자열일 수 있어 상위 UI에서 fallback을 둔다.
// - mimeType: File.type 값. 비어 있을 수 있다 (확장자 기반 fallback 검사를 거친 후 이 값에 그대로 둔다).
// - byteSize: File.size. 0인 경우는 helper guard에서 거절되므로 status="error"로만 남는다.
// - loadedAt: helper가 결과를 만든 시점(epoch ms). UI 정렬/디버깅 편의용.
// - status: 정상 변환 성공/실패 라벨.
// - errorSummary: status="error"일 때만 채운다. fixture의 errorSummary와 동일한 짧은 한국어 메시지.
export type LocalImageSummary = {
  readonly id: string;
  readonly source: LocalImageSource;
  readonly fileName: string;
  readonly mimeType: string;
  readonly byteSize: number;
  readonly loadedAt: number;
  readonly status: LocalImageStatus;
  readonly errorSummary?: string;
};

// helper의 성공 반환. summary는 화면/state에 보관 가능하고, dataUrl은 호출자가 command 호출 직전
// 지역 변수로만 다룬 뒤 폐기해야 한다. dataUrl을 별도 필드로 분리한 이유가 바로 이 사용 흐름이다.
export type ReadLocalImageOk = {
  readonly kind: "ok";
  readonly summary: LocalImageSummary;
  readonly dataUrl: string;
};

// helper의 실패 반환. summary.status="error"이고 errorSummary가 채워져 있어
// "어느 파일이 왜 실패했는지" UI가 곧바로 표시할 수 있다. 호출자는 try/catch 없이 분기만 하면 된다.
export type ReadLocalImageError = {
  readonly kind: "error";
  readonly summary: LocalImageSummary;
};

// helper 반환의 합집합. 호출자는 kind discriminator로 분기한다.
export type ReadLocalImageResult = ReadLocalImageOk | ReadLocalImageError;
