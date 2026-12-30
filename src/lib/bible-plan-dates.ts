// Prisma에 의존하지 않는 통독 플랜 날짜/분량 계산. 서버(플랜 생성)와 클라이언트(생성 전 미리보기)가 함께 사용한다.

import { MCHEYNE_DAY_COUNT, mcheyneDaySegments } from "@/lib/bible-plan-orders";

export const MAX_START_DATE_OFFSET_DAYS = 365;

export function startOfUtcDay(date: Date) {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

export function parseDateKey(dateKey: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return null;
  const date = new Date(`${dateKey}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime())) return null;
  // 2027-02-31처럼 존재하지 않는 날짜가 다음 달로 넘어가는 것을 막는다.
  return date.toISOString().slice(0, 10) === dateKey ? date : null;
}

export function toDateKey(date: Date) {
  return startOfUtcDay(date).toISOString().slice(0, 10);
}

export function todayDateKey(timeZone = "Asia/Seoul") {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));

  return `${values.year}-${values.month}-${values.day}`;
}

export function todayUtcDate(timeZone = "Asia/Seoul") {
  return parseDateKey(todayDateKey(timeZone)) ?? startOfUtcDay(new Date());
}

export function addUtcDays(date: Date, days: number) {
  const next = new Date(date);
  next.setUTCDate(next.getUTCDate() + days);
  return next;
}

/** 달을 더한다. 그 달에 같은 날짜가 없으면 말일로 맞춘다(1월 31일 + 1개월 = 2월 28일). */
export function addUtcMonths(date: Date, months: number) {
  const monthIndex = date.getUTCMonth() + months;
  const lastDay = new Date(Date.UTC(date.getUTCFullYear(), monthIndex + 1, 0)).getUTCDate();
  return new Date(Date.UTC(date.getUTCFullYear(), monthIndex, Math.min(date.getUTCDate(), lastDay)));
}

function isSundayUtc(date: Date) {
  return date.getUTCDay() === 0;
}

export function createReadingDates(startDate: Date, durationMonths: number, excludeSunday: boolean) {
  const start = startOfUtcDay(startDate);
  const endExclusive = addUtcMonths(start, durationMonths);
  const dates: Date[] = [];

  for (let cursor = start; cursor < endExclusive; cursor = addUtcDays(cursor, 1)) {
    if (excludeSunday && isSundayUtc(cursor)) continue;
    dates.push(new Date(cursor));
  }

  return dates;
}

/** 시작 날짜가 선택 가능한 범위(오늘 ~ 1년 뒤)인지 검사하고, 문제가 있으면 안내 문구를 돌려준다. */
export function validatePlanStartDate(startDate: Date | null) {
  if (!startDate) return "시작 날짜를 선택해주세요.";
  const today = todayUtcDate();
  if (startDate < today) return "시작 날짜는 오늘 이후로 선택해주세요.";
  if (startDate > addUtcDays(today, MAX_START_DATE_OFFSET_DAYS)) return "시작 날짜는 1년 이내로 선택해주세요.";
  return null;
}

/** dayIndex번째 날에 배정되는 구간 [start, end). 전체 분량을 날짜 수에 균등하게 나눈다. */
export function dailySliceRange(dayIndex: number, totalCount: number, dayCount: number) {
  return {
    start: Math.floor((dayIndex * totalCount) / dayCount),
    end: Math.floor(((dayIndex + 1) * totalCount) / dayCount)
  };
}

export const OLD_TESTAMENT_LAST_BOOK_NUMBER = 39;

export type BibleBookChapterCount = {
  bookNumber: number;
  bookCode: string;
  chapterCount: number;
};

export type BiblePlanPreview = {
  startDateKey: string;
  endDateKey: string;
  readingDayCount: number;
  /** 책별 장 수를 아직 모르면 null. */
  chapters: {
    total: number;
    minPerDay: number;
    maxPerDay: number;
  } | null;
};

/**
 * 방 생성 전에 플랜의 시작/종료일과 하루 분량을 계산한다. buildBiblePlanRows와 같은 분배 규칙을 따른다.
 * books는 DB에 실제로 들어 있는 책별 장 수여야 한다 (본문 데이터에 없는 책은 플랜에도 배정되지 않는다).
 */
export function previewBiblePlan(input: {
  scope: string;
  planType: string;
  durationMonths: number;
  excludeSunday: boolean;
  startDateKey: string;
  books: BibleBookChapterCount[] | null;
}): BiblePlanPreview | null {
  const startDate = parseDateKey(input.startDateKey);
  if (!startDate || !Number.isInteger(input.durationMonths) || input.durationMonths < 1) return null;

  const readingDates = createReadingDates(startDate, input.durationMonths, input.excludeSunday);
  if (readingDates.length === 0) return null;

  const dates = {
    startDateKey: toDateKey(readingDates[0]),
    endDateKey: toDateKey(readingDates[readingDates.length - 1]),
    readingDayCount: readingDates.length
  };
  if (!input.books) return { ...dates, chapters: null };

  const scopeBooks = input.books.filter((book) => {
    if (input.scope === "OLD_TESTAMENT") return book.bookNumber <= OLD_TESTAMENT_LAST_BOOK_NUMBER;
    if (input.scope === "NEW_TESTAMENT") return book.bookNumber > OLD_TESTAMENT_LAST_BOOK_NUMBER;
    return true;
  });
  if (input.planType === "MCHEYNE") {
    // 맥체인은 정해진 표대로 365일을 읽는다. 윤년이 끼어 날짜가 하루 남으면 그날은 비워 둔다.
    const dayCount = Math.min(readingDates.length, MCHEYNE_DAY_COUNT);
    const perDay = Array.from({ length: dayCount }, (_, dayIndex) =>
      mcheyneDaySegments(dayIndex).reduce((sum, segment) => sum + (segment.endChapter - segment.startChapter + 1), 0)
    );
    return {
      startDateKey: dates.startDateKey,
      endDateKey: toDateKey(readingDates[dayCount - 1]),
      readingDayCount: dayCount,
      chapters: {
        total: perDay.reduce((sum, count) => sum + count, 0),
        minPerDay: Math.min(...perDay),
        maxPerDay: Math.max(...perDay)
      }
    };
  }

  // 병행은 구약과 신약을 따로 나눠 날마다 함께 읽고, 그 외 방식은 순서만 다를 뿐 전체 장을 한 줄로 나눈다.
  const sumBooks = (books: BibleBookChapterCount[]) => books.reduce((sum, book) => sum + book.chapterCount, 0);
  const trackLengths = (
    input.planType === "PARALLEL"
      ? [
          sumBooks(scopeBooks.filter((book) => book.bookNumber <= OLD_TESTAMENT_LAST_BOOK_NUMBER)),
          sumBooks(scopeBooks.filter((book) => book.bookNumber > OLD_TESTAMENT_LAST_BOOK_NUMBER))
        ]
      : [sumBooks(scopeBooks)]
  ).filter((length) => length > 0);
  if (trackLengths.length === 0) return { ...dates, chapters: null };

  let minPerDay = Infinity;
  let maxPerDay = 0;

  for (let dayIndex = 0; dayIndex < readingDates.length; dayIndex += 1) {
    const count = trackLengths.reduce((sum, length) => {
      const { start, end } = dailySliceRange(dayIndex, length, readingDates.length);
      return sum + (end - start);
    }, 0);
    minPerDay = Math.min(minPerDay, count);
    maxPerDay = Math.max(maxPerDay, count);
  }

  return {
    ...dates,
    chapters: {
      total: trackLengths.reduce((sum, length) => sum + length, 0),
      minPerDay,
      maxPerDay
    }
  };
}
