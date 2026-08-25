import type { RouteMode } from "../state/editorState";
import { EditorShell } from "./EditorShell";
import { parseEditorRouteQuery } from "./editorRouteQuery";

type EditorRouteShellProps = {
  routeMode: RouteMode;
};

/**
 * Vite browser entry의 URL query를 읽어 editor shell에 전달한다.
 */
export function EditorRouteShell({ routeMode }: EditorRouteShellProps) {
  const routeQuery = parseEditorRouteQuery(window.location.search);
  return (
    <EditorShell
      routeMode={routeMode}
      title={routeQuery.title}
      uiMode={routeQuery.uiMode}
    />
  );
}
