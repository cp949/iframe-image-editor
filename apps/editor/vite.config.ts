import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";
import { normalizeViteBasePath } from "./src/config/viteBasePath.ts";
import { rewriteEditorRouteRequest } from "./src/config/viteRouteFallback.ts";

/**
 * Vite MPA entry의 절대 파일 경로를 만든다.
 */
const entry = (path: string) => fileURLToPath(new URL(path, import.meta.url));

const base = normalizeViteBasePath(process.env.IFRAME_PATH);

/**
 * Vite server와 preview에서 배포 URL과 같은 slash 없는 MPA route를 제공한다.
 */
function editorRouteFallback(): Plugin {
  return {
    name: "editor-route-fallback",
    configureServer(server) {
      server.middlewares.use((request, _response, next) => {
        if (!request.url) return next();

        const rewrittenUrl = rewriteEditorRouteRequest(request.url, base);
        if (!rewrittenUrl) return next();

        request.url = rewrittenUrl;
        next();
      });
    },
    configurePreviewServer(server) {
      server.middlewares.use((request, _response, next) => {
        if (!request.url) return next();

        const rewrittenUrl = rewriteEditorRouteRequest(request.url, base);
        if (!rewrittenUrl) return next();

        request.url = rewrittenUrl;
        next();
      });
    },
  };
}

export default defineConfig({
  base,
  build: {
    outDir: "dist",
    rollupOptions: {
      input: {
        create: entry("./create/index.html"),
        edit: entry("./edit/index.html"),
        mockParent: entry("./mock-parent/index.html"),
      },
    },
    target: "chrome75",
  },
  plugins: [editorRouteFallback(), react()],
  preview: { port: 3310, strictPort: true },
  server: { port: 3310, strictPort: true },
});
