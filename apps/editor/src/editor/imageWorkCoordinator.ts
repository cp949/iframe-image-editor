/**
 * 이미지 load와 export가 공유하는 작업 세대를 관리한다.
 *
 * UI 입력, host command, cancel은 모두 invalidate로 이전 작업을 끝낸다.
 * 작업은 시작할 때 받은 ticket으로 자신이 아직 최신인지 판정한다.
 */

export type ImageWorkTicket = {
  /** invalidate 시점에 즉시 abort되는 신호 */
  readonly signal: AbortSignal;

  /** 더 새로운 작업이나 취소가 이 작업을 대체했는지 여부 */
  readonly isStale: () => boolean;
};

export type ImageWorkCoordinator = {
  /** 진행 중인 모든 작업을 stale로 만든다. */
  readonly invalidate: () => void;

  /** 현재 세대의 ticket을 만든다. 다른 작업에는 영향이 없다. */
  readonly observe: () => ImageWorkTicket;

  /** reducer와 Fabric이 이미지를 식별할 고유 key를 만든다. */
  readonly nextLoadKey: (
    prefix: "crop" | "paste" | "protocol" | "ui",
  ) => string;
};

/**
 * editor instance마다 하나씩 쓰는 코디네이터를 만든다.
 */
export function createImageWorkCoordinator(): ImageWorkCoordinator {
  let controller = new AbortController();
  let loadKeySeq = 0;

  return {
    invalidate() {
      const previous = controller;
      controller = new AbortController();
      previous.abort();
    },
    observe() {
      const { signal } = controller;
      return { signal, isStale: () => signal.aborted };
    },
    nextLoadKey(prefix) {
      loadKeySeq += 1;
      return `${prefix}:${loadKeySeq}`;
    },
  };
}

/**
 * 작업을 실행하되 그사이 stale이 되면 성공과 실패를 모두 버리고 null을 반환한다.
 * 지나간 요청의 실패가 최신 상태를 덮어쓰지 않게 한다.
 */
export async function runUnlessStale<T>(
  ticket: ImageWorkTicket,
  run: () => Promise<T>,
): Promise<T | null> {
  try {
    const result = await run();
    return ticket.isStale() ? null : result;
  } catch (error) {
    if (ticket.isStale()) return null;
    throw error;
  }
}
