/**
 * editor MPA 정적 산출물의 route와 base 경로가 실제 asset 파일에 대응하는지 검증한다.
 */
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import process from "node:process";
import { fileURLToPath, URL } from "node:url";

const outputDir = fileURLToPath(new URL("../dist/", import.meta.url));
const rawBase = process.argv[2] ?? "/";
const path = rawBase.trim().replace(/^\/+|\/+$/g, "");
const base = path ? `/${path}/` : "/";
const routes = ["create", "edit", "mock-parent"];

for (const route of routes) {
  const htmlPath = resolve(outputDir, route, "index.html");
  if (!existsSync(htmlPath)) {
    throw new Error(`정적 route가 없습니다: ${route}/index.html`);
  }

  const html = readFileSync(htmlPath, "utf8");
  const assetUrls = [...html.matchAll(/(?:src|href)="([^"]+)"/g)]
    .map((match) => match[1])
    .filter((value) => value?.includes("/assets/"));
  if (assetUrls.length === 0) {
    throw new Error(`generated asset URL이 없습니다: ${route}/index.html`);
  }

  for (const assetUrl of assetUrls) {
    if (!assetUrl?.startsWith(`${base}assets/`)) {
      throw new Error(`base가 다른 asset URL입니다: ${assetUrl}`);
    }
    const assetPath = assetUrl.slice(base.length).split(/[?#]/, 1)[0];
    if (!assetPath || !existsSync(resolve(outputDir, assetPath))) {
      throw new Error(`asset 파일이 없습니다: ${assetUrl}`);
    }
  }
}
