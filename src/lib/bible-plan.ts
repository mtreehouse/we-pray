import { BiblePlanType, BibleScope, Prisma } from "@prisma/client";

import { createReadingDates, dailySliceRange } from "@/lib/bible-plan-dates";
import {
  MCHEYNE_DAY_COUNT,
  mcheyneDaySegments,
  orderHistorically,
  PLAN_EMPTY_DAY_ERROR,
  validatePlanOptions,
  type BiblePlanSegment
} from "@/lib/bible-plan-orders";

export {
  createReadingDates,
  parseDateKey,
  startOfUtcDay,
  toDateKey,
  todayDateKey,
  todayUtcDate
} from "@/lib/bible-plan-dates";

const MCHEYNE_PLAN_TYPE = "MCHEYNE" as BiblePlanType;

export type BibleChapterRef = {
  bookNumber: number;
  bookCode: string;
  bookName: string;
  chapter: number;
};

type BiblePlanCreateRow = {
  roomId: string;
  readingDate: Date;
  bookCode: string;
  startChapter: number;
  endChapter: number;
  /** 장의 일부만 읽을 때의 절 범위. startVerse 는 startChapter 에, endVerse 는 endChapter 에 적용된다. */
  startVerse: number | null;
  endVerse: number | null;
  /** 그날 읽는 순서. */
  sortOrder: number;
};

const CHRONOLOGICAL_BOOK_ORDER = [
  "GEN",
  "JOB",
  "EXO",
  "LEV",
  "NUM",
  "DEU",
  "JOS",
  "JDG",
  "RUT",
  "1SA",
  "2SA",
  "1CH",
  "PSA",
  "1KI",
  "PRO",
  "ECC",
  "SNG",
  "2CH",
  "2KI",
  "OBA",
  "JOL",
  "JON",
  "AMO",
  "HOS",
  "ISA",
  "MIC",
  "NAH",
  "ZEP",
  "HAB",
  "JER",
  "LAM",
  "EZK",
  "DAN",
  "EZR",
  "EST",
  "HAG",
  "ZEC",
  "NEH",
  "MAL",
  "MAT",
  "MRK",
  "LUK",
  "JHN",
  "ACT",
  "JAS",
  "GAL",
  "1TH",
  "2TH",
  "1CO",
  "2CO",
  "ROM",
  "EPH",
  "PHP",
  "COL",
  "PHM",
  "HEB",
  "1TI",
  "TIT",
  "1PE",
  "2TI",
  "2PE",
  "JUD",
  "1JN",
  "2JN",
  "3JN",
  "REV"
];

const chronologicalRank = new Map(
  CHRONOLOGICAL_BOOK_ORDER.map((bookCode, index) => [bookCode, index])
);

function scopeWhere(scope: BibleScope): Prisma.BibleVerseWhereInput {
  if (scope === BibleScope.OLD_TESTAMENT) return { bookNumber: { lte: 39 } };
  if (scope === BibleScope.NEW_TESTAMENT) return { bookNumber: { gte: 40 } };
  return {};
}

function orderChapters(chapters: BibleChapterRef[], planType: BiblePlanType) {
  const canonical = [...chapters].sort(
    (a, b) => a.bookNumber - b.bookNumber || a.chapter - b.chapter
  );

  if (planType === BiblePlanType.CHRONOLOGICAL) {
    return canonical.sort((a, b) => {
      const aRank = chronologicalRank.get(a.bookCode) ?? a.bookNumber + 1000;
      const bRank = chronologicalRank.get(b.bookCode) ?? b.bookNumber + 1000;
      return aRank - bRank || a.chapter - b.chapter;
    });
  }

  if (planType === BiblePlanType.HISTORICAL) return orderHistorically(canonical);

  // 병행의 날짜별 배정은 buildBiblePlanRows 가 구약·신약을 따로 나눠서 한다. 여기서는 정경 순서만 돌려준다.
  return canonical;
}

function toRows(roomId: string, readingDate: Date, segments: BiblePlanSegment[]): BiblePlanCreateRow[] {
  return segments.map((segment, index) => ({
    roomId,
    readingDate,
    bookCode: segment.bookCode,
    startChapter: segment.startChapter,
    endChapter: segment.endChapter,
    startVerse: segment.startVerse ?? null,
    endVerse: segment.endVerse ?? null,
    sortOrder: index
  }));
}

/** 그날 읽을 장들을 이어진 구간끼리 묶는다(창 1, 창 2, 창 3 → 창 1-3). */
function compactDailyChapters(chapters: BibleChapterRef[]) {
  const segments: BiblePlanSegment[] = [];

  for (const chapter of chapters) {
    const previous = segments[segments.length - 1];
    if (previous?.bookCode === chapter.bookCode && previous.endChapter + 1 === chapter.chapter) {
      previous.endChapter = chapter.chapter;
      continue;
    }

    segments.push({ bookCode: chapter.bookCode, startChapter: chapter.chapter, endChapter: chapter.chapter });
  }

  return segments;
}

/** 맥체인: 정해진 읽기표를 시작일부터 하루씩 배정한다. 본문 데이터에 없는 장은 뺀다. */
function buildMcheynePlanRows(roomId: string, readingDates: Date[], chapters: BibleChapterRef[]) {
  const available = new Set(chapters.map((chapter) => `${chapter.bookCode}:${chapter.chapter}`));
  const rows: BiblePlanCreateRow[] = [];

  for (let dayIndex = 0; dayIndex < Math.min(readingDates.length, MCHEYNE_DAY_COUNT); dayIndex += 1) {
    const segments = mcheyneDaySegments(dayIndex).filter(
      (segment) => available.has(`${segment.bookCode}:${segment.startChapter}`) && available.has(`${segment.bookCode}:${segment.endChapter}`)
    );
    rows.push(...toRows(roomId, readingDates[dayIndex], segments));
  }

  return rows;
}

export async function getBibleChapters(
  client: Prisma.TransactionClient | PrismaClientLike,
  scope: BibleScope,
  planType: BiblePlanType
) {
  const chapters = await client.bibleVerse.groupBy({
    by: ["bookNumber", "bookCode", "bookName", "chapter"],
    where: scopeWhere(scope),
    orderBy: [{ bookNumber: "asc" }, { chapter: "asc" }]
  });

  return orderChapters(chapters, planType);
}

export async function buildBiblePlanRows(
  client: Prisma.TransactionClient | PrismaClientLike,
  input: {
    roomId: string;
    scope: BibleScope;
    durationMonths: number;
    excludeSunday: boolean;
    planType: BiblePlanType;
    startDate?: Date;
  }
) {
  const optionError = validatePlanOptions(input);
  if (optionError) throw new Error(optionError);

  const readingDates = createReadingDates(
    input.startDate ?? new Date(),
    input.durationMonths,
    input.excludeSunday
  );
  const chapters = await getBibleChapters(client, input.scope, input.planType);

  if (chapters.length === 0) {
    throw new Error("성경 본문 데이터가 없어 통독 플랜을 생성할 수 없습니다. seed를 먼저 실행해주세요.");
  }

  if (readingDates.length === 0) {
    throw new Error("통독 기간에 배정 가능한 날짜가 없습니다.");
  }

  if (input.planType === MCHEYNE_PLAN_TYPE) {
    return buildMcheynePlanRows(input.roomId, readingDates, chapters);
  }

  // 병행은 구약과 신약을 각각 기간 전체에 고르게 나눠 날마다 함께 읽는다. 그 외 방식은 한 줄로 나눈다.
  const tracks = (
    input.planType === BiblePlanType.PARALLEL
      ? [chapters.filter((chapter) => chapter.bookNumber <= 39), chapters.filter((chapter) => chapter.bookNumber >= 40)]
      : [chapters]
  ).filter((track) => track.length > 0);
  const rows: BiblePlanCreateRow[] = [];

  for (let dayIndex = 0; dayIndex < readingDates.length; dayIndex += 1) {
    const segments = tracks.flatMap((track) => {
      const { start, end } = dailySliceRange(dayIndex, track.length, readingDates.length);
      return compactDailyChapters(track.slice(start, end));
    });

    // 장 수보다 날짜가 많으면 읽을 본문이 없는 날이 생긴다. 그런 기간은 받지 않는다.
    if (segments.length === 0) throw new Error(PLAN_EMPTY_DAY_ERROR);
    rows.push(...toRows(input.roomId, readingDates[dayIndex], segments));
  }

  return rows;
}

type PrismaClientLike = {
  bibleVerse: {
    groupBy: Prisma.BibleVerseDelegate["groupBy"];
  };
};
