const JPEG_DATA_URL_PREFIXES = ["data:image/jpeg", "data:image/jpg"] as const;

/**
 * src가 허용된 JPEG data URL prefix로 시작하는지 검사한다.
 * jpg/jpeg media type만 허용하고 그 외는 호출자가 source 그대로 통과시키도록 한다.
 */
export function isJpegDataUrl(src: string): boolean {
  const lowered = src.toLowerCase();
  return JPEG_DATA_URL_PREFIXES.some((prefix) => lowered.startsWith(prefix));
}

/**
 * data URL 본문을 Uint8Array로 복원한다.
 *
 * JPEG data URL은 사실상 항상 base64로 들어온다. URL-encoded 형식은 multi-byte UTF-8을
 * 안전하게 복원하지 못하므로 의도적으로 지원하지 않고, base64가 아니면 null을 돌려주어
 * 호출자가 source를 그대로 통과시키도록 한다.
 */
export function decodeJpegDataUrlBytes(src: string): Uint8Array | null {
  const commaIndex = src.indexOf(",");
  if (commaIndex < 0) return null;
  const header = src.slice(0, commaIndex).toLowerCase();
  if (!header.includes(";base64")) return null;
  const body = src.slice(commaIndex + 1);
  try {
    const binary = atob(body);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  } catch {
    return null;
  }
}
