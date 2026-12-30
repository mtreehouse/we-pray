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

/** 성경 66권 전체의 책별 장 수(총 1,189장). 정해진 읽기표(맥체인, 역사순)가 빠짐없이 덮는지 볼 때 쓴다. */
export const FULL_BIBLE_BOOKS: Array<BibleBookChapterCount & { bookName: string }> = [
  { bookNumber: 1, bookCode: "GEN", bookName: "창세기", chapterCount: 50 },
  { bookNumber: 2, bookCode: "EXO", bookName: "출애굽기", chapterCount: 40 },
  { bookNumber: 3, bookCode: "LEV", bookName: "레위기", chapterCount: 27 },
  { bookNumber: 4, bookCode: "NUM", bookName: "민수기", chapterCount: 36 },
  { bookNumber: 5, bookCode: "DEU", bookName: "신명기", chapterCount: 34 },
  { bookNumber: 6, bookCode: "JOS", bookName: "여호수아", chapterCount: 24 },
  { bookNumber: 7, bookCode: "JDG", bookName: "사사기", chapterCount: 21 },
  { bookNumber: 8, bookCode: "RUT", bookName: "룻기", chapterCount: 4 },
  { bookNumber: 9, bookCode: "1SA", bookName: "사무엘상", chapterCount: 31 },
  { bookNumber: 10, bookCode: "2SA", bookName: "사무엘하", chapterCount: 24 },
  { bookNumber: 11, bookCode: "1KI", bookName: "열왕기상", chapterCount: 22 },
  { bookNumber: 12, bookCode: "2KI", bookName: "열왕기하", chapterCount: 25 },
  { bookNumber: 13, bookCode: "1CH", bookName: "역대상", chapterCount: 29 },
  { bookNumber: 14, bookCode: "2CH", bookName: "역대하", chapterCount: 36 },
  { bookNumber: 15, bookCode: "EZR", bookName: "에스라", chapterCount: 10 },
  { bookNumber: 16, bookCode: "NEH", bookName: "느헤미야", chapterCount: 13 },
  { bookNumber: 17, bookCode: "EST", bookName: "에스더", chapterCount: 10 },
  { bookNumber: 18, bookCode: "JOB", bookName: "욥기", chapterCount: 42 },
  { bookNumber: 19, bookCode: "PSA", bookName: "시편", chapterCount: 150 },
  { bookNumber: 20, bookCode: "PRO", bookName: "잠언", chapterCount: 31 },
  { bookNumber: 21, bookCode: "ECC", bookName: "전도서", chapterCount: 12 },
  { bookNumber: 22, bookCode: "SNG", bookName: "아가", chapterCount: 8 },
  { bookNumber: 23, bookCode: "ISA", bookName: "이사야", chapterCount: 66 },
  { bookNumber: 24, bookCode: "JER", bookName: "예레미야", chapterCount: 52 },
  { bookNumber: 25, bookCode: "LAM", bookName: "예레미야애가", chapterCount: 5 },
  { bookNumber: 26, bookCode: "EZK", bookName: "에스겔", chapterCount: 48 },
  { bookNumber: 27, bookCode: "DAN", bookName: "다니엘", chapterCount: 12 },
  { bookNumber: 28, bookCode: "HOS", bookName: "호세아", chapterCount: 14 },
  { bookNumber: 29, bookCode: "JOL", bookName: "요엘", chapterCount: 3 },
  { bookNumber: 30, bookCode: "AMO", bookName: "아모스", chapterCount: 9 },
  { bookNumber: 31, bookCode: "OBA", bookName: "오바댜", chapterCount: 1 },
  { bookNumber: 32, bookCode: "JON", bookName: "요나", chapterCount: 4 },
  { bookNumber: 33, bookCode: "MIC", bookName: "미가", chapterCount: 7 },
  { bookNumber: 34, bookCode: "NAH", bookName: "나훔", chapterCount: 3 },
  { bookNumber: 35, bookCode: "HAB", bookName: "하박국", chapterCount: 3 },
  { bookNumber: 36, bookCode: "ZEP", bookName: "스바냐", chapterCount: 3 },
  { bookNumber: 37, bookCode: "HAG", bookName: "학개", chapterCount: 2 },
  { bookNumber: 38, bookCode: "ZEC", bookName: "스가랴", chapterCount: 14 },
  { bookNumber: 39, bookCode: "MAL", bookName: "말라기", chapterCount: 4 },
  { bookNumber: 40, bookCode: "MAT", bookName: "마태복음", chapterCount: 28 },
  { bookNumber: 41, bookCode: "MRK", bookName: "마가복음", chapterCount: 16 },
  { bookNumber: 42, bookCode: "LUK", bookName: "누가복음", chapterCount: 24 },
  { bookNumber: 43, bookCode: "JHN", bookName: "요한복음", chapterCount: 21 },
  { bookNumber: 44, bookCode: "ACT", bookName: "사도행전", chapterCount: 28 },
  { bookNumber: 45, bookCode: "ROM", bookName: "로마서", chapterCount: 16 },
  { bookNumber: 46, bookCode: "1CO", bookName: "고린도전서", chapterCount: 16 },
  { bookNumber: 47, bookCode: "2CO", bookName: "고린도후서", chapterCount: 13 },
  { bookNumber: 48, bookCode: "GAL", bookName: "갈라디아서", chapterCount: 6 },
  { bookNumber: 49, bookCode: "EPH", bookName: "에베소서", chapterCount: 6 },
  { bookNumber: 50, bookCode: "PHP", bookName: "빌립보서", chapterCount: 4 },
  { bookNumber: 51, bookCode: "COL", bookName: "골로새서", chapterCount: 4 },
  { bookNumber: 52, bookCode: "1TH", bookName: "데살로니가전서", chapterCount: 5 },
  { bookNumber: 53, bookCode: "2TH", bookName: "데살로니가후서", chapterCount: 3 },
  { bookNumber: 54, bookCode: "1TI", bookName: "디모데전서", chapterCount: 6 },
  { bookNumber: 55, bookCode: "2TI", bookName: "디모데후서", chapterCount: 4 },
  { bookNumber: 56, bookCode: "TIT", bookName: "디도서", chapterCount: 3 },
  { bookNumber: 57, bookCode: "PHM", bookName: "빌레몬서", chapterCount: 1 },
  { bookNumber: 58, bookCode: "HEB", bookName: "히브리서", chapterCount: 13 },
  { bookNumber: 59, bookCode: "JAS", bookName: "야고보서", chapterCount: 5 },
  { bookNumber: 60, bookCode: "1PE", bookName: "베드로전서", chapterCount: 5 },
  { bookNumber: 61, bookCode: "2PE", bookName: "베드로후서", chapterCount: 3 },
  { bookNumber: 62, bookCode: "1JN", bookName: "요한일서", chapterCount: 5 },
  { bookNumber: 63, bookCode: "2JN", bookName: "요한이서", chapterCount: 1 },
  { bookNumber: 64, bookCode: "3JN", bookName: "요한삼서", chapterCount: 1 },
  { bookNumber: 65, bookCode: "JUD", bookName: "유다서", chapterCount: 1 },
  { bookNumber: 66, bookCode: "REV", bookName: "요한계시록", chapterCount: 22 },
];

export const FULL_BIBLE_TOTAL_CHAPTERS = 1189;
export const FULL_OLD_TESTAMENT_CHAPTERS = 929;
export const FULL_NEW_TESTAMENT_CHAPTERS = 260;
