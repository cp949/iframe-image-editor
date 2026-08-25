// paste event 입력에서 이미지 교체용 file 만 안전하게 골라내는 순수 helper.
// DOM 부수효과 없이 EventTarget, DataTransfer 만 본다. UI listener (EditorShell)
// 와 hook 은 이 helper 를 통해 paste 를 image/loaded 로 잇는다.

/**
 * paste 이벤트가 텍스트 입력 표면에서 발생했는지 판별한다.
 * 전역 paste listener 가 input/textarea/select/button/contenteditable 표면에서는
 * 이미지 교체 흐름을 가로채지 않도록 하기 위한 가드다.
 */
export function isEditablePasteTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const editableElement = target.closest(
    "input,select,textarea,button,[contenteditable=''],[contenteditable='true']",
  );
  return editableElement !== null;
}

/**
 * clipboard 데이터에서 이미지 교체 후보 file 하나를 추출한다.
 * items 우선으로 image/* file 을 찾고, 없으면 files 목록에서 fallback 한다.
 * size 0 인 비정상 entry 는 무시해 빈 paste 가 잘못된 image/loaded 로 이어지지 않게 한다.
 */
export function getImageFileFromClipboardData(
  data: DataTransfer | null,
): File | null {
  if (!data) return null;

  for (const item of Array.from(data.items)) {
    if (item.kind !== "file") continue;
    if (!item.type.toLowerCase().startsWith("image/")) continue;
    const file = item.getAsFile();
    if (file && file.size > 0) return file;
  }

  for (const file of Array.from(data.files)) {
    if (file.size > 0 && file.type.toLowerCase().startsWith("image/")) {
      return file;
    }
  }

  return null;
}
