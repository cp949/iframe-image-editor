import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  build: { outDir: "dist", target: "chrome75" },
  plugins: [react()],
  preview: { port: 3320, strictPort: true },
  server: { port: 3320, strictPort: true },
});
