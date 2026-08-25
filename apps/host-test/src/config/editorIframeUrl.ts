/**
 * host-test가 editor iframe을 시작할 때 사용하는 URL 선택 정책을 모은다.
 */

export const DEFAULT_EDITOR_IFRAME_URL =
  "http://localhost:3310/create?ui=embedded";

/**
 * 미설정 환경변수만 local editor URL로 대체하고, 명시된 값은 controller에 그대로 전달한다.
 */
export function resolveEditorIframeUrl(value: string | undefined): string {
  return value ?? DEFAULT_EDITOR_IFRAME_URL;
}
