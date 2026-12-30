import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: { "@": path.resolve(__dirname, "src") }
  },
  test: {
    projects: [
      {
        extends: true,
        test: {
          name: "unit",
          include: ["tests/unit/**/*.test.ts"],
          environment: "node"
        }
      },
      {
        // 실제 Postgres + 실제 앱 컨테이너를 상대로 HTTP로 검증한다. scripts/test-stack.sh up 이 먼저 필요하다.
        extends: true,
        test: {
          name: "integration",
          include: ["tests/integration/**/*.test.ts"],
          environment: "node",
          globalSetup: ["tests/helpers/integration-global-setup.ts"],
          // 번역본 노출 설정처럼 전역 상태를 바꾸는 테스트가 있어 파일을 순서대로 실행한다.
          pool: "forks",
          poolOptions: { forks: { singleFork: true } },
          testTimeout: 30_000,
          hookTimeout: 60_000
        }
      }
    ]
  }
});
