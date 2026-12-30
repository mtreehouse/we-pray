// 통독 방식별 읽는 순서. Prisma 에 의존하지 않으므로 서버(플랜 생성)와 클라이언트(생성 전 미리보기)가 함께 쓴다.

import { MCHEYNE_DAYS } from "@/lib/mcheyne-table";

/** 하루에 읽는 한 구간. startVerse 는 startChapter 에, endVerse 는 endChapter 에 적용된다(없으면 장 전체). */
export type BiblePlanSegment = {
  bookCode: string;
  startChapter: number;
  endChapter: number;
  startVerse?: number;
  endVerse?: number;
};

/**
 * 역사순: 사건이 일어난 흐름을 따라 읽는다. 책을 통째로 옮기는 연대기순과 달리,
 * 역사서 사이사이에 그 시대의 시편·예언서·서신서를 끼워 넣는다.
 * 표기는 "책코드"(책 전체), "책코드 장", "책코드 장-장" 이다.
 * 기록 시기가 분명하지 않은 책(욥기, 요엘, 오바댜 등)은 널리 쓰이는 견해를 따랐다.
 */
export const HISTORICAL_READING_ORDER: readonly string[] = [
  // 태초와 족장들
  "GEN 1-11", "JOB", "GEN 12-50",
  // 출애굽과 광야
  "EXO", "LEV", "NUM", "PSA 90", "DEU",
  // 가나안 정착과 사사 시대
  "JOS", "JDG", "RUT",
  // 사무엘과 사울, 쫓기는 다윗
  "1SA 1-20", "PSA 59", "1SA 21-24", "PSA 34", "PSA 52", "PSA 54", "PSA 56-57", "PSA 142", "1SA 25-31", "1CH 1-10",
  // 다윗 왕
  "2SA 1-5", "1CH 11-12", "PSA 1-2", "PSA 4-17",
  "2SA 6", "1CH 13-16", "PSA 19-33", "PSA 91-106",
  "2SA 7", "1CH 17", "PSA 35-41",
  "2SA 8-10", "1CH 18-19", "PSA 60", "PSA 42-50",
  "2SA 11-12", "1CH 20", "PSA 51", "PSA 53", "PSA 55", "PSA 58", "PSA 61-62", "PSA 64-71",
  "2SA 13-18", "PSA 3", "PSA 63",
  "2SA 19-24", "PSA 18", "1CH 21",
  "1CH 22-29", "PSA 73", "PSA 75-78", "PSA 80-89", "PSA 138-141", "PSA 143-145",
  // 솔로몬
  "1KI 1-2", "PSA 72", "1KI 3-4", "2CH 1", "PSA 127", "PRO", "SNG",
  "1KI 5-9", "2CH 2-7", "1KI 10-11", "2CH 8-9", "ECC",
  // 분열 왕국
  "1KI 12-14", "2CH 10-12", "1KI 15-16", "2CH 13-16", "1KI 17-22", "2CH 17-20",
  "2KI 1-8", "2CH 21", "OBA", "2KI 9-12", "2CH 22-24", "JOL",
  "2KI 13-14", "2CH 25", "JON", "AMO", "2KI 15", "2CH 26-27", "HOS", "ISA 1-12", "MIC",
  "2KI 16-17", "2CH 28", "ISA 13-35", "2KI 18-20", "2CH 29-32", "ISA 36-66",
  // 유다의 마지막과 포로기
  "2KI 21", "2CH 33", "NAH", "2KI 22-23", "2CH 34-35", "ZEP", "HAB", "JER",
  "2KI 24-25", "2CH 36", "LAM", "PSA 74", "PSA 79", "PSA 137", "EZK", "DAN",
  // 귀환과 재건
  "EZR 1-4", "HAG", "ZEC", "EZR 5-6", "PSA 107-126", "PSA 128-136", "EST",
  "EZR 7-10", "NEH", "PSA 146-150", "MAL",
  // 예수님의 생애
  "MAT", "MRK", "JHN", "LUK",
  // 초대 교회와 서신서
  "ACT 1-14", "JAS", "GAL", "ACT 15-18", "1TH", "2TH", "ACT 19", "1CO", "2CO", "ROM", "ACT 20-28",
  "EPH", "PHP", "COL", "PHM", "1TI", "TIT", "1PE", "HEB", "2TI", "2PE", "JUD", "1JN", "2JN", "3JN", "REV"
];

/** 역사순 표를 [책코드, 시작 장, 끝 장] 으로 푼다. 책 전체는 끝 장이 Infinity 다. */
export function historicalBlocks(): Array<{ bookCode: string; startChapter: number; endChapter: number }> {
  return HISTORICAL_READING_ORDER.map((entry) => {
    const [bookCode, range] = entry.split(" ");
    if (!range) return { bookCode, startChapter: 1, endChapter: Infinity };
    const [start, end] = range.split("-").map(Number);
    return { bookCode, startChapter: start, endChapter: end ?? start };
  });
}

/** 장 목록을 역사순으로 다시 늘어놓는다. 표에 없는 장은 원래 순서대로 맨 뒤에 붙인다. */
export function orderHistorically<T extends { bookCode: string; chapter: number }>(chapters: T[]): T[] {
  const byBook = new Map<string, T[]>();
  for (const chapter of chapters) byBook.set(chapter.bookCode, [...(byBook.get(chapter.bookCode) ?? []), chapter]);

  const used = new Set<T>();
  const ordered: T[] = [];
  for (const block of historicalBlocks()) {
    for (const chapter of byBook.get(block.bookCode) ?? []) {
      if (chapter.chapter < block.startChapter || chapter.chapter > block.endChapter || used.has(chapter)) continue;
      used.add(chapter);
      ordered.push(chapter);
    }
  }

  return [...ordered, ...chapters.filter((chapter) => !used.has(chapter))];
}

/** 맥체인 표의 한 칸("EXO 11:1-12:21", "JER 36,45" 등)을 구간 목록으로 푼다. */
export function parseMcheyneReading(reading: string): BiblePlanSegment[] {
  const [bookCode, reference] = reading.split(" ");

  if (reference.includes(":")) {
    const match = /^(\d+):(\d+)-(?:(\d+):)?(\d+)$/.exec(reference);
    if (!match) throw new Error("맥체인 표를 읽을 수 없습니다: " + reading);
    const startChapter = Number(match[1]);
    return [{
      bookCode,
      startChapter,
      endChapter: match[3] ? Number(match[3]) : startChapter,
      startVerse: Number(match[2]),
      endVerse: Number(match[4])
    }];
  }

  if (reference.includes(",")) {
    return reference.split(",").map((chapter) => ({ bookCode, startChapter: Number(chapter), endChapter: Number(chapter) }));
  }

  const [start, end] = reference.split("-").map(Number);
  return [{ bookCode, startChapter: start, endChapter: end ?? start }];
}

export const MCHEYNE_DAY_COUNT = MCHEYNE_DAYS.length;
export const MCHEYNE_DURATION_MONTHS = 12;

/** 맥체인 n번째 날(0부터)의 구간 목록. 표 순서 그대로다. */
export function mcheyneDaySegments(dayIndex: number): BiblePlanSegment[] {
  return (MCHEYNE_DAYS[dayIndex] ?? []).flatMap(parseMcheyneReading);
}

/** 범위·기간·주일 제외 조합이 그 통독 방식에서 가능한지 검사하고, 안 되면 안내 문구를 돌려준다. */
export function validatePlanOptions(input: { scope: string; planType: string; durationMonths: number; excludeSunday: boolean }) {
  if (input.planType === "MCHEYNE") {
    if (input.scope !== "ALL") return "맥체인은 통독 범위를 전체로만 선택할 수 있습니다.";
    if (input.durationMonths !== MCHEYNE_DURATION_MONTHS) return "맥체인은 12개월로만 선택할 수 있습니다.";
    if (input.excludeSunday) return "맥체인은 매일 읽는 방식이라 주일을 제외할 수 없습니다.";
  }
  if (input.planType === "PARALLEL" && input.scope !== "ALL") {
    return "병행은 구약과 신약을 함께 읽는 방식이라 통독 범위를 전체로만 선택할 수 있습니다.";
  }
  return null;
}

export const PLAN_EMPTY_DAY_ERROR = "선택한 기간이 길어 읽을 본문이 없는 날이 생깁니다. 통독 기간을 줄여주세요.";

/** 구간 표기: "3장", "3-5장", "119:1-24", "11:1-12:21". */
export function formatPlanSegment(segment: { startChapter: number; endChapter: number; startVerse?: number | null; endVerse?: number | null }) {
  const { startChapter, endChapter, startVerse, endVerse } = segment;
  if (startVerse == null && endVerse == null) {
    return startChapter === endChapter ? `${startChapter}장` : `${startChapter}-${endChapter}장`;
  }
  const from = `${startChapter}:${startVerse ?? 1}`;
  if (startChapter === endChapter) return endVerse == null ? `${from}-끝` : `${from}-${endVerse}`;
  return `${from}-${endChapter}:${endVerse ?? "끝"}`;
}

/** 이 구간에서 그 장의 그 절을 읽는지. */
export function segmentIncludesVerse(
  segment: { startChapter: number; endChapter: number; startVerse?: number | null; endVerse?: number | null },
  chapter: number,
  verse: number
) {
  if (chapter < segment.startChapter || chapter > segment.endChapter) return false;
  if (chapter === segment.startChapter && segment.startVerse != null && verse < segment.startVerse) return false;
  if (chapter === segment.endChapter && segment.endVerse != null && verse > segment.endVerse) return false;
  return true;
}

const KST_OFFSET_MS = 9 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * 묵상이 어느 플랜 날짜의 것인지 찾는다. 같은 장을 두 번 읽는 방식(맥체인)에서는
 * 그 장이 들어 있는 날 가운데 묵상을 쓴 날(한국 시간)과 가장 가까운 날을 고른다.
 */
export function findReflectionPlanDate<T extends { readingDate: Date; bookCode: string; startChapter: number; endChapter: number }>(
  plans: T[],
  reflection: { bookCode: string; chapter: number; createdAt: Date }
): Date | null {
  const writtenDay = Math.floor((reflection.createdAt.getTime() + KST_OFFSET_MS) / DAY_MS) * DAY_MS;
  let best: Date | null = null;
  let bestDistance = Infinity;

  for (const plan of plans) {
    if (plan.bookCode !== reflection.bookCode || plan.startChapter > reflection.chapter || plan.endChapter < reflection.chapter) continue;
    const distance = Math.abs(plan.readingDate.getTime() - writtenDay);
    if (distance < bestDistance || (distance === bestDistance && best && plan.readingDate < best)) {
      best = plan.readingDate;
      bestDistance = distance;
    }
  }

  return best;
}
