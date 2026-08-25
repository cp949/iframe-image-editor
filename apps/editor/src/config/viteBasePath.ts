/**
 * iframe 배포 경로를 Vite public base 형식으로 정규화한다.
 */
export function normalizeViteBasePath(value: string | undefined): string {
  const path = value?.trim().replace(/^\/+|\/+$/g, "") ?? "";
  return path ? `/${path}/` : "/";
}
