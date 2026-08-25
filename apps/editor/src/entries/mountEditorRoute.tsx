import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { EditorRouteShell } from "../editor/EditorRouteShell";
import type { RouteMode } from "../state/editorState";
import "../globals.css";

/**
 * route별 HTML entry의 root에 editor shell을 mount한다.
 */
export function mountEditorRoute(routeMode: RouteMode): void {
  const rootElement = document.getElementById("root");
  if (!rootElement) throw new Error("editor root element가 없습니다.");
  createRoot(rootElement).render(
    <StrictMode>
      <EditorRouteShell routeMode={routeMode} />
    </StrictMode>,
  );
}
