/**
 * 자르기 영역 위에 겹치는 키보드 조작 표면이다.
 * canvas에 그린 crop rect는 focus를 받을 수 없어 같은 위치에 DOM 요소를 둔다.
 */
import { type KeyboardEvent, useEffect, useId, useRef, useState } from "react";
import styles from "./FabricEditorCanvas.module.css";
import type { CropNudge } from "./fabricCrop";
import type { Rect } from "./fabricGeometry";

/** 누르고 있을 때의 이동 폭(px). 한 번 누르면 1px */
const REPEAT_STEP_PX = 10;

const ARROW_DIRECTIONS: Record<string, readonly [number, number]> = {
  ArrowDown: [0, 1],
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
};

type CropKeyboardAreaProps = {
  /** viewport 좌표의 crop rect */
  rect: Rect;

  /** 조작을 반영하고 이미지 기준 위치와 크기를 돌려주는 함수. 반영하지 못하면 null */
  onNudge(
    nudge: CropNudge,
  ): { x: number; y: number; width: number; height: number } | null;
};

/**
 * 방향키로 자르기 영역을 옮기고 Shift+방향키로 크기를 바꾼다.
 * Enter 적용과 Escape 취소는 editor의 crop 단축키가 처리하도록 그대로 흘려 보낸다.
 */
export function CropKeyboardArea({ rect, onNudge }: CropKeyboardAreaProps) {
  const areaRef = useRef<HTMLDivElement>(null);
  const hintId = useId();
  const [announcement, setAnnouncement] = useState("");

  // crop 모드 진입 직후 바로 조작하고 Enter로 적용할 수 있게 한다.
  useEffect(() => {
    areaRef.current?.focus({ preventScroll: true });
  }, []);

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    // browser와 OS의 조합 단축키는 건드리지 않는다.
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const direction = ARROW_DIRECTIONS[event.key];
    if (!direction) return;

    // host 페이지가 방향키로 scroll되지 않게 한다.
    event.preventDefault();
    const step = event.repeat ? REPEAT_STEP_PX : 1;
    const next = onNudge({
      kind: event.shiftKey ? "resize" : "move",
      dx: direction[0] * step,
      dy: direction[1] * step,
    });
    if (!next) return;
    setAnnouncement(
      `너비 ${next.width}, 높이 ${next.height}, 왼쪽 ${next.x}, 위 ${next.y}`,
    );
  };

  return (
    <>
      {/* role="application"은 screen reader가 방향키를 가로채지 않게 한다.
          lint는 이 role을 비대화형으로 보지만 여기서는 방향키를 직접 받는다. */}
      {/* oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions */}
      <div
        aria-describedby={hintId}
        aria-label="자르기 영역"
        className={styles.cropKeyboardArea}
        data-testid="crop-keyboard-area"
        onKeyDown={handleKeyDown}
        ref={areaRef}
        role="application"
        style={{
          height: rect.height,
          left: rect.left,
          top: rect.top,
          width: rect.width,
        }}
        // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex
        tabIndex={0}
      />
      <span className={styles.srOnly} id={hintId}>
        방향키로 이동, Shift와 방향키로 크기 조절, Enter로 적용
      </span>
      <span className={styles.srOnly} role="status">
        {announcement}
      </span>
    </>
  );
}
