import {
  type FocusEvent,
  type FormEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type {
  FabricScaleTransform,
  FabricTransformSnapshot,
} from "../fabric/fabricTypes";
import {
  createScaleDraft,
  isSameScaleDraft,
  normalizeAngle,
  roundDisplayNumber,
  type ScaleDraftSource,
} from "./toolbarTransformMath";

export type TransformPopoverKind = "scale" | "rotate";

type UseToolbarTransformPopoverInput = {
  /** canvas의 현재 회전각. 0 이상 360 미만의 정수 */
  readonly angle: number;
  readonly debounceMs: number;
  readonly onApplyAngle?: (angle: number) => void;
  readonly onApplyScale?: (transform: FabricScaleTransform) => void;
  readonly onPreviewAngle?: (angle: number) => void;
  readonly onReadTransform?: () => FabricTransformSnapshot | null;
  readonly transform: FabricTransformSnapshot | null;
};

/**
 * toolbar의 scale/rotate popover 상태와 지연 적용 흐름을 관리한다.
 * 렌더링 markup과 분리해 draft 계산, outside click, Escape, debounce commit 계약을 한곳에 모은다.
 */
export function useToolbarTransformPopover({
  angle,
  debounceMs,
  onApplyAngle,
  onApplyScale,
  onPreviewAngle,
  onReadTransform,
  transform,
}: UseToolbarTransformPopoverInput) {
  const [openPopover, setOpenPopover] = useState<TransformPopoverKind | null>(
    null,
  );
  const [activeTransform, setActiveTransform] =
    useState<FabricTransformSnapshot | null>(transform);
  const [scaleDraft, setScaleDraft] = useState<FabricScaleTransform | null>(
    transform,
  );
  const [angleDraft, setAngleDraft] = useState(
    transform ? String(roundDisplayNumber(transform.angle)) : "",
  );
  const [angleApplyDraft, setAngleApplyDraft] = useState<string | null>(null);
  const scaleAnchorRef = useRef<HTMLSpanElement>(null);
  const rotateAnchorRef = useRef<HTMLSpanElement>(null);
  const syncedAngleRef = useRef(angle);

  const currentTransform = activeTransform ?? transform;

  useEffect(() => {
    setActiveTransform(transform);
    setScaleDraft(transform);
    setAngleDraft(transform ? String(roundDisplayNumber(transform.angle)) : "");
    setAngleApplyDraft(null);
  }, [transform]);

  useEffect(() => {
    if (openPopover !== "scale" || !scaleDraft) return;
    if (isSameScaleDraft(scaleDraft, currentTransform)) return;
    const timer = window.setTimeout(() => {
      onApplyScale?.(scaleDraft);
    }, debounceMs);
    return () => {
      window.clearTimeout(timer);
    };
  }, [currentTransform, debounceMs, openPopover, onApplyScale, scaleDraft]);

  useEffect(() => {
    if (openPopover !== "rotate") return;
    if (angleApplyDraft === null) return;
    const parsedAngle = Number(angleApplyDraft);
    if (!Number.isFinite(parsedAngle)) return;
    const timer = window.setTimeout(() => {
      onApplyAngle?.(normalizeAngle(parsedAngle));
    }, debounceMs);
    return () => {
      window.clearTimeout(timer);
    };
  }, [angleApplyDraft, debounceMs, onApplyAngle, openPopover]);

  // 패널이 열린 동안 90도 회전처럼 밖에서 각도가 바뀌면 입력값을 따라 맞춘다.
  // 대기 중인 입력 적용을 남기면 방금 바뀐 각도를 덮어쓰므로 함께 버린다.
  useEffect(() => {
    const previousAngle = syncedAngleRef.current;
    syncedAngleRef.current = angle;
    if (openPopover !== "rotate" || previousAngle === angle) return;
    // 직접 입력이나 slider가 만든 변화는 draft와 같으므로 건드리지 않는다.
    if (Math.round(normalizeAngle(Number(angleDraft))) === angle) return;
    setAngleDraft(String(angle));
    setAngleApplyDraft(null);
  }, [angle, angleDraft, openPopover]);

  const sizeDraft = useMemo(
    () => scaleDraft ?? currentTransform,
    [currentTransform, scaleDraft],
  );

  const commitPendingPopover = useCallback(
    (popover: TransformPopoverKind) => {
      if (
        popover === "scale" &&
        scaleDraft &&
        !isSameScaleDraft(scaleDraft, currentTransform)
      ) {
        onApplyScale?.(scaleDraft);
      }
      if (popover === "rotate" && angleApplyDraft !== null) {
        const parsedAngle = Number(angleApplyDraft);
        if (Number.isFinite(parsedAngle)) {
          onApplyAngle?.(normalizeAngle(parsedAngle));
        }
      }
    },
    [angleApplyDraft, currentTransform, onApplyAngle, onApplyScale, scaleDraft],
  );

  // 대기 중인 입력을 적용하고 패널을 닫는다. focus는 옮기지 않는다.
  const closeTransformPopover = useCallback(() => {
    if (!openPopover) return;
    commitPendingPopover(openPopover);
    setOpenPopover(null);
  }, [commitPendingPopover, openPopover]);

  // 패널 안에서 닫으면 focus가 문서 처음으로 떨어지므로 연 버튼에 돌려준다.
  const dismissTransformPopover = useCallback(() => {
    const anchor = openPopover === "rotate" ? rotateAnchorRef : scaleAnchorRef;
    closeTransformPopover();
    anchor.current
      ?.querySelector<HTMLButtonElement>("button[aria-expanded]")
      ?.focus();
  }, [closeTransformPopover, openPopover]);

  const openTransformPopover = useCallback(
    (popover: TransformPopoverKind) => {
      const nextTransform = onReadTransform?.() ?? transform;
      if (openPopover === popover) {
        dismissTransformPopover();
        return;
      }
      setActiveTransform(nextTransform);
      setScaleDraft(nextTransform);
      setAngleDraft(
        nextTransform ? String(roundDisplayNumber(nextTransform.angle)) : "",
      );
      setAngleApplyDraft(null);
      setOpenPopover(popover);
    },
    [dismissTransformPopover, onReadTransform, openPopover, transform],
  );

  const selectInputValue = useCallback(
    (event: FocusEvent<HTMLInputElement>) => {
      event.currentTarget.select();
    },
    [],
  );

  const updateScaleDraft = useCallback(
    (source: ScaleDraftSource, event: FormEvent<HTMLInputElement>) => {
      const nextDraft = createScaleDraft(
        source,
        event.currentTarget.value,
        currentTransform,
      );
      if (!nextDraft) return;
      setScaleDraft(nextDraft);
    },
    [currentTransform],
  );

  const updateAngleDraft = useCallback((event: FormEvent<HTMLInputElement>) => {
    const nextValue = event.currentTarget.value;
    setAngleDraft(nextValue);
    setAngleApplyDraft(nextValue);
  }, []);

  const previewAngle = useCallback(
    (event: FormEvent<HTMLInputElement>) => {
      const angle = Number(event.currentTarget.value);
      if (!Number.isFinite(angle)) return;
      setAngleDraft(String(angle));
      // slider 값이 최신이다. 앞서 입력한 각도가 닫을 때 다시 적용되지 않게 버린다.
      setAngleApplyDraft(null);
      onPreviewAngle?.(angle);
    },
    [onPreviewAngle],
  );

  useEffect(() => {
    if (!openPopover) return;

    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (scaleAnchorRef.current?.contains(target)) return;
      if (rotateAnchorRef.current?.contains(target)) return;
      closeTransformPopover();
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      event.preventDefault();
      dismissTransformPopover();
    };

    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [closeTransformPopover, dismissTransformPopover, openPopover]);

  return {
    angleDraft,
    closeTransformPopover,
    currentTransform,
    openPopover,
    openTransformPopover,
    previewAngle,
    rotateAnchorRef,
    scaleAnchorRef,
    selectInputValue,
    sizeDraft,
    updateAngleDraft,
    updateScaleDraft,
  };
}
