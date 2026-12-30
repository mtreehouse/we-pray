import type { BibleChapterRef } from "@/lib/bible-plan";
import type { BibleBookChapterCount } from "@/lib/bible-plan-dates";

// 실제 성경보다 작은 고정 데이터. 정경 순서와 연대기 순서가 다르도록(EXO/JOB) 골랐다.
export const FIXTURE_BOOKS: Array<BibleBookChapterCount & { bookName: string }> = [
  { bookNumber: 1, bookCode: "GEN", bookName: "창세기", chapterCount: 50 },
  { bookNumber: 2, bookCode: "EXO", bookName: "출애굽기", chapterCount: 40 },
  { bookNumber: 18, bookCode: "JOB", bookName: "욥기", chapterCount: 42 },
  { bookNumber: 19, bookCode: "PSA", bookName: "시편", chapterCount: 150 },
  { bookNumber: 40, bookCode: "MAT", bookName: "마태복음", chapterCount: 28 },
  { bookNumber: 44, bookCode: "ACT", bookName: "사도행전", chapterCount: 28 },
  { bookNumber: 66, bookCode: "REV", bookName: "요한계시록", chapterCount: 22 }
];

export const FIXTURE_OLD_TESTAMENT_CHAPTERS = 50 + 40 + 42 + 150;
export const FIXTURE_NEW_TESTAMENT_CHAPTERS = 28 + 28 + 22;
export const FIXTURE_TOTAL_CHAPTERS = FIXTURE_OLD_TESTAMENT_CHAPTERS + FIXTURE_NEW_TESTAMENT_CHAPTERS;

export function fixtureChapters(books = FIXTURE_BOOKS): BibleChapterRef[] {
  return books.flatMap((book) =>
    Array.from({ length: book.chapterCount }, (_, index) => ({
      bookNumber: book.bookNumber,
      bookCode: book.bookCode,
      bookName: book.bookName,
      chapter: index + 1
    }))
  );
}

type GroupByArgs = { where?: { bookNumber?: { lte?: number; gte?: number } } };

/** buildBiblePlanRows가 쓰는 bibleVerse.groupBy만 흉내 내는 가짜 Prisma 클라이언트. */
export function fakeBibleClient(chapters = fixtureChapters()) {
  return {
    bibleVerse: {
      groupBy: async (args: GroupByArgs) => {
        const range = args.where?.bookNumber;
        return chapters.filter((chapter) => {
          if (range?.lte !== undefined && chapter.bookNumber > range.lte) return false;
          if (range?.gte !== undefined && chapter.bookNumber < range.gte) return false;
          return true;
        });
      }
    }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  } as any;
}
