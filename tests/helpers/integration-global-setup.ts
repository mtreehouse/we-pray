import { PrismaClient } from "@prisma/client";
import { integrationEnv } from "./integration-env";

export default async function setup() {
  const { baseUrl, databaseUrl } = integrationEnv();

  const response = await fetch(baseUrl + "/login", { redirect: "manual" }).catch(() => null);
  if (!response || response.status !== 200) {
    throw new Error(`테스트 앱(${baseUrl})이 응답하지 않습니다. scripts/test-stack.sh up 을 먼저 실행해주세요.`);
  }

  const prisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
  try {
    const verseCount = await prisma.bibleVerse.count();
    if (verseCount === 0) throw new Error("테스트 DB에 성경 본문이 없습니다. scripts/test-stack.sh up 으로 seed를 다시 실행해주세요.");
  } finally {
    await prisma.$disconnect();
  }
}
