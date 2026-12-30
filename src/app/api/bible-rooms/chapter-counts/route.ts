import { NextResponse } from "next/server";
import { requireNickname } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";

// 성경방 생성 팝업의 플랜 미리보기용: 본문 데이터에 실제로 들어 있는 책별 장 수.
export async function GET() {
  await requireNickname();

  const chapters = await prisma.bibleVerse.groupBy({
    by: ["bookNumber", "bookCode", "chapter"],
    orderBy: [{ bookNumber: "asc" }, { chapter: "asc" }]
  });

  const books = new Map<string, { bookNumber: number; bookCode: string; chapterCount: number }>();
  for (const chapter of chapters) {
    const book = books.get(chapter.bookCode) ?? { bookNumber: chapter.bookNumber, bookCode: chapter.bookCode, chapterCount: 0 };
    book.chapterCount += 1;
    books.set(chapter.bookCode, book);
  }

  return NextResponse.json({ books: [...books.values()] });
}
