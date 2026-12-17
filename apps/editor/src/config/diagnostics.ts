/**
 * 테스트·진단용 DOM 표면의 노출 여부를 판정한다.
 */

/**
 * 진단 표면은 dev server와 unit test에서만 만든다.
 * production 빌드에서는 data URL 직렬화와 after:render마다의 probe 갱신 비용을 없앤다.
 */
export function isDiagnosticsEnabled(): boolean {
  return import.meta.env.DEV;
}
