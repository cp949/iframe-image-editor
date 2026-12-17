/**
 * e2e가 현재 이미지 source와 크기를 읽는 hidden 진단 표면이다.
 */
import { isDiagnosticsEnabled } from "../config/diagnostics";
import type { EditorState } from "../state/editorState";

/**
 * 현재 이미지를 JSON으로 직렬화한다. production 빌드에서는 아무것도 렌더링하지 않는다.
 */
export function CurrentImageMetadata({
  image,
}: {
  image: EditorState["image"];
}) {
  if (!isDiagnosticsEnabled()) return null;

  return (
    <output data-testid="current-image-metadata" hidden>
      {image
        ? JSON.stringify({
            src: image.src,
            width: image.width,
            height: image.height,
            vectorSource: image.vectorSource ?? null,
          })
        : ""}
    </output>
  );
}
