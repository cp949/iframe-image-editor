/**
 * host-test hook 단위 테스트의 React act 환경 플래그를 설정한다.
 * React 19 테스트에서 act 경고 없이 state update를 검증하기 위한 공통 준비 파일이다.
 */

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean;
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

export {};
