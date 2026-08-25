// public/external/ 정적 자산을 같은 origin에서 fetch해 data URL로 변환한다.
// bundled source kind의 build() 구현이 이 helper를 사용한다. webpack/Turbopack 양쪽 모두
// 별도 loader 설정 없이 동작하도록 정적 path 기반 fetch를 쓴다.
// browser-only. SSR/Node 환경에서는 fetch/FileReader가 없으므로 즉시 거절한다.

export async function loadBundledImageAsDataUrl(url: string): Promise<string> {
  if (typeof window === "undefined" || typeof fetch === "undefined") {
    throw new Error(
      "loadBundledImageAsDataUrl은 브라우저 환경에서만 호출할 수 있다.",
    );
  }
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(
      `번들 이미지 fetch 실패: ${response.status} ${response.statusText}`,
    );
  }
  const blob = await response.blob();
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      resolve(reader.result as string);
    };
    reader.onerror = () => {
      reject(new Error("FileReader로 data URL 변환 실패"));
    };
    reader.readAsDataURL(blob);
  });
}
