import { describe, expect, it } from "vitest";
import {
  findReflectionPlanDate,
  formatPlanSegment,
  mcheyneDaySegments,
  orderHistorically,
  parseMcheyneReading,
  segmentIncludesVerse,
  validatePlanOptions
} from "@/lib/bible-plan-orders";
import { parseDateKey, toDateKey } from "@/lib/bible-plan-dates";
import { MCHEYNE_DAYS } from "@/lib/mcheyne-table";

describe("parseMcheyneReading", () => {
  it.each([
    ["GEN 1", [{ bookCode: "GEN", startChapter: 1, endChapter: 1 }]],
    ["GEN 9-10", [{ bookCode: "GEN", startChapter: 9, endChapter: 10 }]],
    ["JER 36,45", [{ bookCode: "JER", startChapter: 36, endChapter: 36 }, { bookCode: "JER", startChapter: 45, endChapter: 45 }]],
    ["PSA 119:25-48", [{ bookCode: "PSA", startChapter: 119, endChapter: 119, startVerse: 25, endVerse: 48 }]],
    ["EXO 11:1-12:21", [{ bookCode: "EXO", startChapter: 11, endChapter: 12, startVerse: 1, endVerse: 21 }]],
    ["ISA 9:8-10:4", [{ bookCode: "ISA", startChapter: 9, endChapter: 10, startVerse: 8, endVerse: 4 }]]
  ])("%s", (reading, expected) => {
    expect(parseMcheyneReading(reading)).toEqual(expected);
  });

  it("읽기표의 모든 칸을 읽을 수 있고 장·절 범위가 뒤집히지 않는다", () => {
    for (const [index, day] of MCHEYNE_DAYS.entries()) {
      for (const reading of day) {
        for (const segment of parseMcheyneReading(reading)) {
          expect(/^[1-3]?[A-Z]{2,3}$/.test(segment.bookCode), reading).toBe(true);
          expect(segment.startChapter >= 1 && segment.endChapter >= segment.startChapter, `${index + 1}일째 ${reading}`).toBe(true);
          if (segment.startChapter === segment.endChapter && segment.startVerse && segment.endVerse) {
            expect(segment.endVerse, reading).toBeGreaterThanOrEqual(segment.startVerse);
          }
        }
      }
    }
    expect(mcheyneDaySegments(219).map((segment) => segment.bookCode)).toEqual(["RUT", "ACT", "JER", "JER", "PSA"]);
    expect(mcheyneDaySegments(365)).toEqual([]);
  });
});

describe("formatPlanSegment", () => {
  it.each([
    [{ startChapter: 3, endChapter: 3 }, "3장"],
    [{ startChapter: 3, endChapter: 5 }, "3-5장"],
    [{ startChapter: 3, endChapter: 5, startVerse: null, endVerse: null }, "3-5장"],
    [{ startChapter: 119, endChapter: 119, startVerse: 1, endVerse: 24 }, "119:1-24"],
    [{ startChapter: 11, endChapter: 12, startVerse: 1, endVerse: 21 }, "11:1-12:21"],
    [{ startChapter: 28, endChapter: 28, startVerse: 20, endVerse: null }, "28:20-끝"],
    [{ startChapter: 9, endChapter: 10, startVerse: null, endVerse: 4 }, "9:1-10:4"]
  ])("%j → %s", (segment, expected) => {
    expect(formatPlanSegment(segment)).toBe(expected);
  });
});

describe("segmentIncludesVerse", () => {
  const segment = { startChapter: 9, endChapter: 10, startVerse: 8, endVerse: 4 };

  it.each([
    [9, 7, false],
    [9, 8, true],
    [9, 21, true],
    [10, 1, true],
    [10, 4, true],
    [10, 5, false],
    [8, 10, false],
    [11, 1, false]
  ])("이사야 9:8-10:4 에 %d:%d 포함 여부 %s", (chapter, verse, expected) => {
    expect(segmentIncludesVerse(segment, chapter, verse)).toBe(expected);
  });

  it("절 범위가 없으면 그 장 범위의 모든 절을 읽는다", () => {
    expect(segmentIncludesVerse({ startChapter: 1, endChapter: 3, startVerse: null, endVerse: null }, 2, 999)).toBe(true);
    expect(segmentIncludesVerse({ startChapter: 1, endChapter: 3 }, 4, 1)).toBe(false);
  });
});

describe("validatePlanOptions", () => {
  const ok = { scope: "ALL", planType: "SEQUENTIAL", durationMonths: 12, excludeSunday: false };

  it.each([
    [ok],
    [{ ...ok, scope: "NEW_TESTAMENT", durationMonths: 1, excludeSunday: true }],
    [{ ...ok, planType: "CHRONOLOGICAL", scope: "OLD_TESTAMENT" }],
    [{ ...ok, planType: "HISTORICAL", scope: "NEW_TESTAMENT", durationMonths: 6 }],
    [{ ...ok, planType: "PARALLEL", durationMonths: 3, excludeSunday: true }],
    [{ ...ok, planType: "MCHEYNE" }]
  ])("가능한 조합 %j", (input) => {
    expect(validatePlanOptions(input)).toBeNull();
  });

  it.each([
    [{ ...ok, planType: "MCHEYNE", scope: "OLD_TESTAMENT" }, "맥체인은 통독 범위를 전체로만 선택할 수 있습니다."],
    [{ ...ok, planType: "MCHEYNE", durationMonths: 6 }, "맥체인은 12개월로만 선택할 수 있습니다."],
    [{ ...ok, planType: "MCHEYNE", durationMonths: 24 }, "맥체인은 12개월로만 선택할 수 있습니다."],
    [{ ...ok, planType: "MCHEYNE", excludeSunday: true }, "맥체인은 매일 읽는 방식이라 주일을 제외할 수 없습니다."],
    [{ ...ok, planType: "PARALLEL", scope: "NEW_TESTAMENT" }, "병행은 구약과 신약을 함께 읽는 방식이라 통독 범위를 전체로만 선택할 수 있습니다."]
  ])("안 되는 조합 %j", (input, message) => {
    expect(validatePlanOptions(input)).toBe(message);
  });
});

describe("orderHistorically", () => {
  it("표에 있는 장을 표 순서로, 없는 장은 뒤에 원래 순서로 둔다", () => {
    const chapters = [
      { bookCode: "GEN", chapter: 11 },
      { bookCode: "GEN", chapter: 12 },
      { bookCode: "JOB", chapter: 1 },
      { bookCode: "XXX", chapter: 2 },
      { bookCode: "XXX", chapter: 1 }
    ];
    expect(orderHistorically(chapters).map((item) => `${item.bookCode}:${item.chapter}`)).toEqual(["GEN:11", "JOB:1", "GEN:12", "XXX:2", "XXX:1"]);
  });
});

describe("findReflectionPlanDate", () => {
  const plan = (date: string, bookCode: string, startChapter: number, endChapter = startChapter) => ({
    readingDate: parseDateKey(date)!,
    bookCode,
    startChapter,
    endChapter
  });
  // 맥체인처럼 마태복음 1장을 두 번 읽는 플랜
  const plans = [plan("2027-01-01", "MAT", 1), plan("2027-01-02", "GEN", 2, 4), plan("2027-06-21", "MAT", 1), plan("2027-06-22", "MAT", 2)];
  const find = (bookCode: string, chapter: number, createdAt: string) => {
    const date = findReflectionPlanDate(plans, { bookCode, chapter, createdAt: new Date(createdAt) });
    return date ? toDateKey(date) : null;
  };

  it("한 번만 읽는 장은 쓴 날짜와 상관없이 그 날이다", () => {
    expect(find("GEN", 3, "2027-01-02T03:00:00Z")).toBe("2027-01-02");
    expect(find("GEN", 3, "2027-09-09T03:00:00Z")).toBe("2027-01-02");
  });

  it("두 번 읽는 장은 묵상을 쓴 날과 가까운 날로 본다", () => {
    expect(find("MAT", 1, "2027-01-01T03:00:00Z")).toBe("2027-01-01");
    expect(find("MAT", 1, "2027-01-20T03:00:00Z")).toBe("2027-01-01");
    expect(find("MAT", 1, "2027-06-21T03:00:00Z")).toBe("2027-06-21");
    expect(find("MAT", 1, "2027-06-25T03:00:00Z")).toBe("2027-06-21");
  });

  it("쓴 날은 한국 시간으로 본다", () => {
    // UTC 6월 20일 15:30 = 한국 6월 21일 00:30
    expect(find("MAT", 1, "2027-06-20T15:30:00Z")).toBe("2027-06-21");
    // 두 날의 한가운데(3월 27일)보다 하루 뒤 한국 시간 00:30 이면 두 번째 날이 더 가깝다.
    expect(find("MAT", 1, "2027-03-27T15:30:00Z")).toBe("2027-06-21");
    expect(find("MAT", 1, "2027-03-26T03:00:00Z")).toBe("2027-01-01");
  });

  it("거리가 같으면 앞 날짜, 플랜에 없는 장은 null", () => {
    const tie = [plan("2027-01-01", "MAT", 1), plan("2027-01-03", "MAT", 1)];
    expect(toDateKey(findReflectionPlanDate(tie, { bookCode: "MAT", chapter: 1, createdAt: new Date("2027-01-02T03:00:00Z") })!)).toBe("2027-01-01");
    expect(toDateKey(findReflectionPlanDate([...tie].reverse(), { bookCode: "MAT", chapter: 1, createdAt: new Date("2027-01-02T03:00:00Z") })!)).toBe("2027-01-01");
    expect(find("MAT", 3, "2027-01-01T03:00:00Z")).toBeNull();
    expect(find("REV", 1, "2027-01-01T03:00:00Z")).toBeNull();
  });
});
