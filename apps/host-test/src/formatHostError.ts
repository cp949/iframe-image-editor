// host UI에서 controller call/notify의 결과를 안전하게 표시하기 위한 형식 변환 helper.
// editor 내부 모듈을 import하지 않고, wire shape만 보고 필요한 필드를 꺼낸다.
// raw payload를 그대로 출력하지 않도록 출력 길이/형식을 명시적으로 제한한다.

// SerializedIframeCallError shape를 안전하게 인식하기 위한 좁은 type guard.
// host app은 @cp949/iframecall 내부 helper를 직접 import하지 않고, 노출된 wire shape를
// 보고 필요한 필드만 꺼낸다.
const isErrorLike = (
  value: unknown,
): value is { code?: unknown; message?: unknown } =>
  typeof value === "object" && value !== null;

const MAX_ERROR_MESSAGE_LENGTH = 120;
const REDACTED_PAYLOAD_MESSAGE = "[redacted payload]";
const REDACTED_STACK_MESSAGE = "[redacted stack trace]";
const DISPLAY_CODE_PATTERN = /^[a-z][a-z0-9_:-]{0,63}$/i;
const DATA_URL_PATTERN = /(?:^|[^A-Za-z0-9_-])data:(?:[^,\s]*)?,/i;
const V8_STACK_TRACE_PATTERN =
  /\bat\s+(?:(?:async|new)\s+)?(?:(?:[^\s(]+\s+)|(?:\[[^\]]+\]\s+))*\(?(?:(?:[A-Za-z][A-Za-z+.-]*:\/\/.*)|(?:node:[^\s]*)|(?:(?:[A-Za-z]:)?[./\\].*)|(?:[^()\s]*\.[cm]?[jt]sx?[^()\s]*)):\d+:\d+\)?/;
const BROWSER_STACK_TRACE_PATTERN =
  /(?:^|\s)(?:[^\s@]+)?@(?:(?:[A-Za-z][A-Za-z+.-]*:\/\/.*)|(?:node:[^\s]*)|(?:(?:[A-Za-z]:)?[./\\].*)|(?:[^\s@]*\.[cm]?[jt]sx?[^\s@]*)):\d+:\d+/;

/**
 * 표시용 error code는 짧은 식별자만 허용한다.
 * code 자리로 payload 본문이 들어오면 unknown으로 낮춰 message redaction과 같은 원칙을 지킨다.
 */
const sanitizeErrorCode = (code: unknown): string | null => {
  if (typeof code !== "string") return null;
  const trimmed = code.trim();
  if (!DISPLAY_CODE_PATTERN.test(trimmed)) return null;
  if (/^data:/i.test(trimmed)) return null;
  return trimmed;
};

/**
 * host UI에 표시할 error message를 짧은 단일 라인으로 제한한다.
 * data URL이나 stack trace 같은 본문성 payload는 code 중심 UI에 필요 없으므로 숨긴다.
 */
const sanitizeErrorMessage = (message: string): string => {
  const singleLine = message.replace(/\s+/g, " ").trim();
  if (singleLine.length === 0) return "(no message)";
  if (DATA_URL_PATTERN.test(singleLine)) return REDACTED_PAYLOAD_MESSAGE;
  if (
    V8_STACK_TRACE_PATTERN.test(singleLine) ||
    BROWSER_STACK_TRACE_PATTERN.test(singleLine)
  ) {
    return REDACTED_STACK_MESSAGE;
  }
  if (singleLine.length <= MAX_ERROR_MESSAGE_LENGTH) return singleLine;
  return `${singleLine.slice(0, MAX_ERROR_MESSAGE_LENGTH)}...`;
};

// error notification 또는 ready 실패 reason에서 표시용 code/message를 뽑은 결과.
// timestamp는 호출 시점에 기록해 사용자에게 가장 최근 발생 시각을 보여 준다.
export type FormattedErrorEntry = {
  code: string;
  message: string;
  ts: number;
};

// error notification payload에서 표시용 code/message를 추출한다.
// 지정한 shape가 아니면 짧은 문자열 fallback으로 떨어뜨려 raw payload를 그대로 흘리지 않는다.
export const summarizeErrorPayload = (
  payload: unknown,
): FormattedErrorEntry => {
  if (isErrorLike(payload)) {
    const code = sanitizeErrorCode(payload.code) ?? "unknown";
    const message =
      typeof payload.message === "string" && payload.message.length > 0
        ? sanitizeErrorMessage(payload.message)
        : "(no message)";
    return { code, message, ts: Date.now() };
  }
  return {
    code: "unknown",
    message: sanitizeErrorMessage(
      typeof payload === "string" ? payload : String(payload),
    ),
    ts: Date.now(),
  };
};

// command 호출 중 발생한 예외에서 사용자에게 보여줄 짧은 메시지를 뽑는다.
// SerializedIframeCallError shape이면 code/message를 합쳐 반환하고, 그 외에는 Error.message
// 또는 String fallback을 사용한다.
export const summarizeCommandError = (error: unknown): string => {
  if (isErrorLike(error)) {
    const code = sanitizeErrorCode(error.code);
    const message =
      typeof error.message === "string" && error.message.length > 0
        ? sanitizeErrorMessage(error.message)
        : null;
    if (code && message) return `${code} / ${message}`;
    if (code) return code;
    if (message) return message;
  }
  if (error instanceof Error && error.message.length > 0) {
    return sanitizeErrorMessage(error.message);
  }
  return "알 수 없는 오류";
};

// 시각 표시용 짧은 시간 포맷. 절대 시각은 디버깅 편의용이며 분/초 단위 정도면 충분하다.
export const formatTimestamp = (ts: number): string => {
  const date = new Date(ts);
  return date.toLocaleTimeString("ko-KR", { hour12: false });
};

// requestImageResult 응답이나 imageResult notification의 value를 그대로 노출하면
// data URL 본문 전체가 화면/콘솔에 흘러간다. 길이 정보와 짧은 prefix만 남겨
// 사용자가 결과가 도착했음을 확인할 수 있을 정도로만 축약한다.
export type ImageValueSummary = {
  // 24자 prefix + 말줄임. 임계값보다 짧으면 원문을 그대로 보여 준다.
  preview: string;
  // 문자 수. data URL은 base64이므로 byte 수와 정확히 일치하지는 않지만,
  // 결과 크기를 가늠하기에는 충분한 지표다.
  lengthChars: number;
};

// 24자 prefix는 `data:image/png;base64,` (22자) 다음 두 글자 정도까지 보여 주어
// 사용자에게 "PNG data URL이 도착했다"는 신호를 준다. 24를 넘기지 않는다.
const PREVIEW_PREFIX_LEN = 24;

// data URL을 화면 표시용으로 축약한다. 임계값보다 길면 prefix + "..."로 자르고,
// 짧으면 원문을 그대로 둔다. 결과 객체에 길이도 함께 담아 사용자에게 데이터 크기를 보여 준다.
export const summarizeImageValue = (value: string): ImageValueSummary => {
  const lengthChars = value.length;
  if (lengthChars <= PREVIEW_PREFIX_LEN) {
    return { preview: value, lengthChars };
  }
  return {
    preview: `${value.slice(0, PREVIEW_PREFIX_LEN)}...`,
    lengthChars,
  };
};
