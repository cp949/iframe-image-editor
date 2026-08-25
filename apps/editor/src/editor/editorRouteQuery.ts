import type { UiMode } from "../state/editorState";

export type EditorRouteQuery = {
  title: string | undefined;
  uiMode: UiMode;
};

export function parseEditorRouteQuery(search: string): EditorRouteQuery {
  const searchParams = new URLSearchParams(search);
  const title = searchParams.get("title")?.trim();
  return {
    title: title || undefined,
    uiMode: searchParams.get("ui") === "embedded" ? "embedded" : "standalone",
  };
}
