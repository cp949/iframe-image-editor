import { defineConfig, devices } from "@playwright/test";

const usePreview = process.env.PLAYWRIGHT_SERVER_MODE === "preview";
const editorBasePath = process.env.PLAYWRIGHT_EDITOR_BASE_PATH ?? "";

export default defineConfig({
  testDir: "./tests/e2e",
  // 진단 spec은 docs/의 측정 기록을 다시 쓰므로 명시적으로 요청할 때만 돌린다.
  testIgnore: process.env.DIAGNOSTICS
    ? []
    : [
        "**/svg-zoom-crop-measurement.spec.ts",
        "**/svg-partial-crop-diagnosis.spec.ts",
      ],
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  // WebKit same-origin iframe의 postMessage 핸드셰이크가 Chromium보다 느려
  // expect 기본값(5s)으로는 protocol-status "ready" 단언이 타임아웃된다.
  // Playwright는 project-level expect.timeout을 지원하지 않아 chromium에도 같이 적용되며,
  // 그로 인해 chromium baseline의 잠재적 slowness가 가려질 수 있다는 점은 의도된 trade-off다.
  expect: { timeout: 15000 },
  webServer: {
    command: usePreview
      ? "pnpm --filter @iframe-image-editor/editor build && pnpm --filter @iframe-image-editor/editor preview"
      : "pnpm --filter @iframe-image-editor/editor dev",
    url: `http://localhost:3310${editorBasePath}/mock-parent`,
    reuseExistingServer: !usePreview,
  },
  use: {
    baseURL: "http://localhost:3310",
    trace: "retain-on-failure",
  },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] } },
    { name: "mobile", use: { ...devices["Pixel 7"] } },
    // RM-081: WebKit 전체 실행이 Chromium보다 오래 걸려 기본 30s 테스트 timeout을 늘린다.
    { name: "webkit", use: { ...devices["Desktop Safari"] }, timeout: 60000 },
    {
      name: "mobile-webkit",
      use: { ...devices["iPhone 14"] },
      timeout: 60000,
    },
  ],
});
