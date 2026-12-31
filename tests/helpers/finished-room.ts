import { prisma } from "./integration";

/** 방의 플랜을 통째로 과거로 옮겨, 통독이 끝난 방으로 만든다. */
export async function finishRoom(roomId: string, daysBack = 60) {
  await prisma.$executeRaw`UPDATE "BiblePlan" SET "readingDate" = "readingDate" - (${daysBack}::int * interval '1 day') WHERE "roomId" = ${roomId}`;
}

async function planRows(roomId: string) {
  return prisma.biblePlan.findMany({
    where: { roomId },
    select: { readingDate: true, bookCode: true, startChapter: true },
    orderBy: [{ readingDate: "asc" }, { sortOrder: "asc" }]
  });
}

/** 플랜의 모든 날(또는 앞에서 count 일)을 읽기 완료로 표시한다. */
export async function readAllDays(roomId: string, userId: string, count?: number) {
  const dates = [...new Map((await planRows(roomId)).map((row) => [row.readingDate.getTime(), row.readingDate])).values()];
  await prisma.bibleProgress.createMany({
    data: dates.slice(0, count ?? dates.length).map((readingDate) => ({ roomId, userId, readingDate, isCompleted: true })),
    skipDuplicates: true
  });
  return dates.length;
}

/** 플랜의 모든 날에 그날 첫 장 1절로 나눔을 하나씩 남긴다. */
export async function shareAllDays(roomId: string, userId: string) {
  const firstOfDay = new Map<number, { bookCode: string; startChapter: number }>();
  for (const row of await planRows(roomId)) {
    if (!firstOfDay.has(row.readingDate.getTime())) firstOfDay.set(row.readingDate.getTime(), row);
  }
  await prisma.bibleReflection.createMany({
    data: [...firstOfDay.values()].map((row) => ({
      roomId,
      userId,
      bookCode: row.bookCode,
      chapter: row.startChapter,
      verse: 1,
      verses: [1],
      content: "오늘의 묵상"
    }))
  });
}
