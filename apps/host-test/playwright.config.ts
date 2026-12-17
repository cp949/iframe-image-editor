import { defineConfig, devices } from "@playwright/test";

const usePreview = process.env.PLAYWRIGHT_SERVER_MODE === "preview";

// host-test e2e는 editor dev server(3310)와 host shell dev server(3320)를 동시에 띄워
// host shell이 실제 editor iframe을 마운트한 상태를 cross-browser로 검증한다.
// dev는 기존 서버를 재사용할 수 있지만 preview는 산출물 검증을 위해 절대 재사용하지 않는다.
// RM-081: chromium(데스크톱) 외에 webkit(Desktop Safari), mobile(Pixel 7 Chromium),
// mobile-webkit(iPhone 14 Safari) project를 추가해 host integration 흐름이
// WebKit과 모바일 viewport에서도 회귀 없이 유지되는지 잠근다.
export default defineConfig({
  testDir: "./tests/e2e",
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  webServer: [
    {
      command: usePreview
        ? "pnpm --filter @iframe-image-editor/editor build && pnpm --filter @iframe-image-editor/editor preview"
        : "pnpm --filter @iframe-image-editor/editor dev",
      url: "http://localhost:3310/create?ui=embedded",
      reuseExistingServer: !usePreview,
    },
    {
      command: usePreview
        ? "pnpm --filter @iframe-image-editor/host-test build && pnpm --filter @iframe-image-editor/host-test preview"
        : "pnpm --filter @iframe-image-editor/host-test dev",
      url: "http://localhost:3320",
      reuseExistingServer: !usePreview,
    },
  ],
  use: {
    baseURL: "http://localhost:3320",
    trace: "retain-on-failure",
  },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] } },
    { name: "webkit", use: { ...devices["Desktop Safari"] } },
    { name: "mobile", use: { ...devices["Pixel 7"] } },
    { name: "mobile-webkit", use: { ...devices["iPhone 14"] } },
  ],
});
