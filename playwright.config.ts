import { defineConfig } from "@playwright/test";

// 브라우저(E2E) 테스트. 통합 테스트와 같은 일회용 스택(scripts/test-stack.sh)을 대상으로 한다.
// PLAYWRIGHT_CHROMIUM_PATH 를 주면 내려받은 브라우저 대신 설치된 Chromium 을 쓴다.
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined;

export default defineConfig({
  testDir: "tests/e2e",
  testMatch: "**/*.spec.ts",
  // 한 DB를 같이 쓰므로 순서대로 실행한다.
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 45_000,
  expect: { timeout: 8_000 },
  reporter: [["list"]],
  outputDir: "test-results",
  use: {
    baseURL: process.env.TEST_BASE_URL,
    locale: "ko-KR",
    timezoneId: "Asia/Seoul",
    viewport: { width: 420, height: 900 },
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    launchOptions: { executablePath, args: ["--no-sandbox"] }
  }
});
