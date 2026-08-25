import {
  createContext,
  type Dispatch,
  type ReactNode,
  useContext,
  useReducer,
} from "react";
import { type EditorAction, editorReducer } from "./editorReducer";
import {
  createInitialEditorState,
  type EditorState,
  type RouteMode,
  type UiMode,
} from "./editorState";

type EditorContextValue = {
  state: EditorState;
  dispatch: Dispatch<EditorAction>;
};

const EditorContext = createContext<EditorContextValue | null>(null);

type EditorProviderProps = {
  routeMode: RouteMode;
  uiMode?: UiMode;
  children: ReactNode;
};

export function EditorProvider({
  routeMode,
  uiMode = "standalone",
  children,
}: EditorProviderProps) {
  const [state, dispatch] = useReducer(
    editorReducer,
    { routeMode, uiMode },
    createInitialEditorState,
  );

  return (
    <EditorContext.Provider value={{ state, dispatch }}>
      {children}
    </EditorContext.Provider>
  );
}

export function useEditorState() {
  const context = useContext(EditorContext);

  if (context == null) {
    throw new Error("useEditorState must be used within an EditorProvider.");
  }

  return context;
}
