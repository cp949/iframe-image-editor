import { normalizeViteBasePath } from "./viteBasePath.ts";

const editorRoutePaths = new Set(["/create", "/edit", "/mock-parent"]);

/**
 * requestUrl은 항상 origin 없는 request-target이므로 WHATWG URL로 파싱하면
 * `//`로 시작하는 입력을 protocol-relative URL로 오인해 앞부분이 host로
 * 흡수되고 남은 조각이 실제 route path와 우연히 일치할 수 있다. 이를 피하기
 * 위해 query string만 문자열로 분리해 pathname을 다룬다.
 */
function splitRequestUrl(requestUrl: string): {
  pathname: string;
  search: string;
} {
  const queryIndex = requestUrl.indexOf("?");
  if (queryIndex === -1) {
    return { pathname: requestUrl, search: "" };
  }
  return {
    pathname: requestUrl.slice(0, queryIndex),
    search: requestUrl.slice(queryIndex),
  };
}

/**
 * Vite public base 안의 slash 없는 editor route를 directory index 경로로 바꾼다.
 */
export function rewriteEditorRouteRequest(
  requestUrl: string,
  basePath: string,
): string | undefined {
  const { pathname, search } = splitRequestUrl(requestUrl);
  const normalizedBasePath = normalizeViteBasePath(basePath);
  const basePrefix =
    normalizedBasePath === "/" ? "" : normalizedBasePath.slice(0, -1);
  const routePath = pathname.slice(basePrefix.length);

  if (!pathname.startsWith(basePrefix) || !editorRoutePaths.has(routePath)) {
    return undefined;
  }

  return `${pathname}/${search}`;
}
