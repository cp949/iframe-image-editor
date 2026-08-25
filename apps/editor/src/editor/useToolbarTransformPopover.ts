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
  readonly debounceMs: number;
  readonly onApplyAngle?: (angle: number) => void;
  readonly onApplyScale?: (transform: FabricScaleTransform) => void;
  readonly onPreviewAngle?: (angle: number) => void;
  readonly onReadTransform?: () => FabricTransformSnapshot | null;
  readonly transform: FabricTransformSnapshot | null;
};

/**
 * toolbar의 scale/rotate popover 상태와 지연 적용 흐름을 관리한다.
 * 렌더링 markup과 분리해 draft 계산, outside click, debounce commit 계약을 한곳에 모은다.
 */
export function useToolbarTransformPopover({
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

  const openTransformPopover = useCallback(
    (popover: TransformPopoverKind) => {
      const nextTransform = onReadTransform?.() ?? transform;
      if (openPopover === popover) {
        commitPendingPopover(popover);
        setOpenPopover(null);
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
    [commitPendingPopover, onReadTransform, openPopover, transform],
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
      commitPendingPopover(openPopover);
      setOpenPopover(null);
    };

    document.addEventListener("pointerdown", handlePointerDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
    };
  }, [commitPendingPopover, openPopover]);

  return {
    angleDraft,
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
