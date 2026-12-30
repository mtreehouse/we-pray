import { afterEach, describe, expect, it, vi } from "vitest";
import {
  addUtcDays,
  createReadingDates,
  dailySliceRange,
  MAX_START_DATE_OFFSET_DAYS,
  addUtcMonths,
  parseDateKey,
  previewBiblePlan,
  startOfUtcDay,
  toDateKey,
  todayDateKey,
  todayUtcDate,
  validatePlanStartDate
} from "@/lib/bible-plan-dates";
import {
  FIXTURE_BOOKS,
  FIXTURE_NEW_TESTAMENT_CHAPTERS,
  FIXTURE_OLD_TESTAMENT_CHAPTERS,
  FIXTURE_TOTAL_CHAPTERS,
  FULL_BIBLE_BOOKS
} from "../helpers/bible-fixture";

afterEach(() => {
  vi.useRealTimers();
});

describe("parseDateKey / toDateKey", () => {
  it("YYYY-MM-DD를 UTC 자정 Date로 바꾸고 다시 같은 키로 되돌린다", () => {
    const date = parseDateKey("2027-01-01");
    expect(date?.toISOString()).toBe("2027-01-01T00:00:00.000Z");
    expect(toDateKey(date!)).toBe("2027-01-01");
  });

  it.each(["", "2027-1-1", "20270101", "2027/01/01", "2027-01-01T00:00:00Z", "abcd-ef-gh", "2027-13-01"])(
    "형식이 틀린 값 %j 은 null",
    (value) => {
      expect(parseDateKey(value)).toBeNull();
    }
  );

  it.each(["2027-02-29", "2027-02-31", "2027-04-31", "2027-00-10", "2027-01-00"])(
    "달력에 없는 날짜 %s 는 다음 달로 넘기지 않고 null",
    (value) => {
      expect(parseDateKey(value)).toBeNull();
    }
  );

  it("윤년 2월 29일은 유효하다", () => {
    expect(parseDateKey("2028-02-29")?.toISOString()).toBe("2028-02-29T00:00:00.000Z");
  });

  it("toDateKey / startOfUtcDay는 시각을 버리고 UTC 날짜만 남긴다", () => {
    const date = new Date("2027-03-05T23:59:59.999Z");
    expect(toDateKey(date)).toBe("2027-03-05");
    expect(startOfUtcDay(date).toISOString()).toBe("2027-03-05T00:00:00.000Z");
  });

  it("addUtcDays는 월·연도 경계를 넘기고 원본을 바꾸지 않는다", () => {
    const base = parseDateKey("2026-12-31")!;
    expect(toDateKey(addUtcDays(base, 1))).toBe("2027-01-01");
    expect(toDateKey(addUtcDays(base, -31))).toBe("2026-11-30");
    expect(toDateKey(base)).toBe("2026-12-31");
  });
});

describe("todayDateKey / todayUtcDate", () => {
  it("기본값은 한국 시간 기준 날짜다 (UTC로는 아직 전날이어도)", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-30T15:30:00.000Z")); // KST 12-31 00:30
    expect(todayDateKey()).toBe("2026-12-31");
    expect(todayUtcDate().toISOString()).toBe("2026-12-31T00:00:00.000Z");
  });

  it("타임존을 넘기면 그 지역 날짜를 돌려준다", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-30T15:30:00.000Z"));
    expect(todayDateKey("UTC")).toBe("2026-12-30");
    expect(todayDateKey("America/Los_Angeles")).toBe("2026-12-30");
  });
});

describe("createReadingDates", () => {
  it("시작일부터 N개월 뒤 같은 날 전날까지 매일 만든다", () => {
    const dates = createReadingDates(parseDateKey("2027-01-01")!, 1, false).map(toDateKey);
    expect(dates).toHaveLength(31);
    expect(dates[0]).toBe("2027-01-01");
    expect(dates.at(-1)).toBe("2027-01-31");
  });

  it("12개월이면 평년 365일, 윤일을 포함하면 366일", () => {
    expect(createReadingDates(parseDateKey("2027-01-01")!, 12, false)).toHaveLength(365);
    expect(createReadingDates(parseDateKey("2028-01-01")!, 12, false)).toHaveLength(366);
  });

  it.each([
    ["2027-01-31", 1, "2027-02-28"],
    ["2027-01-30", 1, "2027-02-28"],
    ["2027-01-29", 1, "2027-02-28"],
    ["2027-01-28", 1, "2027-02-28"],
    ["2028-01-31", 1, "2028-02-29"],
    ["2027-08-31", 6, "2028-02-29"],
    ["2027-03-31", 1, "2027-04-30"],
    ["2027-12-15", 2, "2028-02-15"],
    ["2028-02-29", 12, "2029-02-28"],
    ["2027-01-15", 1, "2027-02-15"]
  ])("addUtcMonths: %s + %d개월 = %s (없는 날짜는 말일로 맞춘다)", (start, months, expected) => {
    expect(toDateKey(addUtcMonths(parseDateKey(start)!, months))).toBe(expected);
  });

  it("월말에 시작해도 종료일이 다음다음 달로 넘어가지 않는다", () => {
    const dates = createReadingDates(parseDateKey("2027-01-31")!, 1, false);
    expect(toDateKey(dates[0])).toBe("2027-01-31");
    expect(toDateKey(dates.at(-1)!)).toBe("2027-02-27");
  });

  it("달 중간에서 시작해도 다음 달 같은 날 전날에 끝난다", () => {
    const dates = createReadingDates(parseDateKey("2027-03-15")!, 2, false).map(toDateKey);
    expect(dates[0]).toBe("2027-03-15");
    expect(dates.at(-1)).toBe("2027-05-14");
  });

  it("주일 제외를 켜면 일요일이 하나도 없고, 그만큼 날짜 수가 줄어든다", () => {
    const start = parseDateKey("2027-01-01")!;
    const all = createReadingDates(start, 1, false);
    const withoutSunday = createReadingDates(start, 1, true);
    const sundays = all.filter((date) => date.getUTCDay() === 0).length;

    expect(sundays).toBe(5); // 2027년 1월의 일요일: 3, 10, 17, 24, 31
    expect(withoutSunday.every((date) => date.getUTCDay() !== 0)).toBe(true);
    expect(withoutSunday).toHaveLength(all.length - sundays);
  });

  it("시작일이 일요일이고 주일 제외면 첫 읽기 날짜는 월요일", () => {
    const dates = createReadingDates(parseDateKey("2027-01-03")!, 1, true).map(toDateKey);
    expect(dates[0]).toBe("2027-01-04");
  });

  it("시각이 섞인 시작일도 날짜 단위로 맞춘다", () => {
    const dates = createReadingDates(new Date("2027-01-01T13:45:00.000Z"), 1, false);
    expect(dates[0].toISOString()).toBe("2027-01-01T00:00:00.000Z");
  });

  it("날짜는 오름차순이고 중복이 없다", () => {
    const keys = createReadingDates(parseDateKey("2027-06-10")!, 6, true).map(toDateKey);
    expect([...keys].sort()).toEqual(keys);
    expect(new Set(keys).size).toBe(keys.length);
  });
});

describe("validatePlanStartDate", () => {
  function at(isoNow: string) {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(isoNow));
  }

  it("날짜가 없으면 선택하라고 안내한다", () => {
    expect(validatePlanStartDate(null)).toBe("시작 날짜를 선택해주세요.");
  });

  it("오늘(한국 시간)과 미래 날짜는 통과", () => {
    at("2026-12-30T03:00:00.000Z");
    expect(validatePlanStartDate(parseDateKey("2026-12-30"))).toBeNull();
    expect(validatePlanStartDate(parseDateKey("2027-01-01"))).toBeNull();
  });

  it("어제는 거부", () => {
    at("2026-12-30T03:00:00.000Z");
    expect(validatePlanStartDate(parseDateKey("2026-12-29"))).toBe("시작 날짜는 오늘 이후로 선택해주세요.");
  });

  it("'오늘'은 UTC가 아니라 한국 시간으로 판단한다", () => {
    at("2026-12-30T15:30:00.000Z"); // KST 12-31 00:30
    expect(validatePlanStartDate(parseDateKey("2026-12-30"))).toBe("시작 날짜는 오늘 이후로 선택해주세요.");
    expect(validatePlanStartDate(parseDateKey("2026-12-31"))).toBeNull();
  });

  it("오늘부터 정확히 365일 뒤까지 허용하고 그 다음 날은 거부", () => {
    at("2026-12-30T03:00:00.000Z");
    const today = parseDateKey("2026-12-30")!;
    expect(validatePlanStartDate(addUtcDays(today, MAX_START_DATE_OFFSET_DAYS))).toBeNull();
    expect(validatePlanStartDate(addUtcDays(today, MAX_START_DATE_OFFSET_DAYS + 1))).toBe(
      "시작 날짜는 1년 이내로 선택해주세요."
    );
  });
});

describe("dailySliceRange", () => {
  it.each([
    [1189, 365],
    [260, 365],
    [7, 7],
    [1, 30],
    [100, 3]
  ])("전체 %i개를 %i일로 나누면 빈틈·겹침 없이 전부 배정된다", (total, days) => {
    let cursor = 0;
    let max = 0;
    let min = Infinity;

    for (let day = 0; day < days; day += 1) {
      const { start, end } = dailySliceRange(day, total, days);
      expect(start).toBe(cursor);
      expect(end).toBeGreaterThanOrEqual(start);
      cursor = end;
      max = Math.max(max, end - start);
      min = Math.min(min, end - start);
    }

    expect(cursor).toBe(total);
    // 균등 분배: 하루 분량 차이는 최대 1
    expect(max - min).toBeLessThanOrEqual(1);
  });

  it("마지막 날에는 항상 분량이 있다", () => {
    const { start, end } = dailySliceRange(364, 260, 365);
    expect(end - start).toBe(1);
  });
});

describe("previewBiblePlan", () => {
  const base = {
    scope: "ALL",
    planType: "SEQUENTIAL",
    durationMonths: 12,
    excludeSunday: false,
    startDateKey: "2027-01-01",
    books: FIXTURE_BOOKS
  };

  it("시작일·종료일·읽는 날 수·하루 분량을 계산한다", () => {
    expect(previewBiblePlan({ ...base, durationMonths: 1 })).toEqual({
      startDateKey: "2027-01-01",
      endDateKey: "2027-01-31",
      readingDayCount: 31,
      chapters: {
        total: FIXTURE_TOTAL_CHAPTERS,
        minPerDay: Math.floor(FIXTURE_TOTAL_CHAPTERS / 31),
        maxPerDay: Math.ceil(FIXTURE_TOTAL_CHAPTERS / 31)
      }
    });
  });

  it("범위에 따라 총 장수가 달라진다", () => {
    expect(previewBiblePlan({ ...base, scope: "OLD_TESTAMENT" })?.chapters?.total).toBe(FIXTURE_OLD_TESTAMENT_CHAPTERS);
    expect(previewBiblePlan({ ...base, scope: "NEW_TESTAMENT" })?.chapters?.total).toBe(FIXTURE_NEW_TESTAMENT_CHAPTERS);
    expect(previewBiblePlan({ ...base, scope: "ALL" })?.chapters?.total).toBe(FIXTURE_TOTAL_CHAPTERS);
  });

  it("정주행·연대기순·역사순은 순서만 다르고 총 장수와 하루 분량이 같다", () => {
    const sequential = previewBiblePlan(base);
    expect(previewBiblePlan({ ...base, planType: "CHRONOLOGICAL" })).toEqual(sequential);
    expect(previewBiblePlan({ ...base, planType: "HISTORICAL" })).toEqual(sequential);
  });

  it("병행은 구약과 신약을 따로 나눠 더한다", () => {
    const preview = previewBiblePlan({ ...base, planType: "PARALLEL", durationMonths: 1 });
    expect(preview?.chapters).toEqual({
      total: FIXTURE_TOTAL_CHAPTERS,
      minPerDay: Math.floor(FIXTURE_OLD_TESTAMENT_CHAPTERS / 31) + Math.floor(FIXTURE_NEW_TESTAMENT_CHAPTERS / 31),
      maxPerDay: Math.ceil(FIXTURE_OLD_TESTAMENT_CHAPTERS / 31) + Math.ceil(FIXTURE_NEW_TESTAMENT_CHAPTERS / 31)
    });
  });

  it("맥체인은 읽기표대로 365일, 하루 4~7장이다", () => {
    const preview = previewBiblePlan({ ...base, planType: "MCHEYNE", books: FULL_BIBLE_BOOKS });
    expect(preview).toMatchObject({ startDateKey: "2027-01-01", endDateKey: "2027-12-31", readingDayCount: 365 });
    expect(preview?.chapters).toMatchObject({ minPerDay: 4, maxPerDay: 7 });
    // 구약 929장 한 번 + 신약 260장과 시편 150편 두 번 = 1,599장. 나눠 읽는 장은 읽는 날마다 세므로 그보다 조금 많다.
    expect(preview?.chapters?.total).toBeGreaterThanOrEqual(1599);
    expect(preview?.chapters?.total).toBeLessThan(1650);
  });

  it("맥체인은 윤일이 끼어도 365일째에 끝난다", () => {
    const preview = previewBiblePlan({ ...base, planType: "MCHEYNE", startDateKey: "2027-03-01", books: FULL_BIBLE_BOOKS });
    expect(preview).toMatchObject({ endDateKey: "2028-02-28", readingDayCount: 365 });
  });

  it("주일 제외면 읽는 날이 줄고 종료일이 일요일이 아니다", () => {
    const everyDay = previewBiblePlan(base)!;
    const withoutSunday = previewBiblePlan({ ...base, excludeSunday: true })!;

    expect(everyDay.readingDayCount).toBe(365);
    expect(withoutSunday.readingDayCount).toBe(313);
    expect(parseDateKey(withoutSunday.endDateKey)!.getUTCDay()).not.toBe(0);
  });

  it("분량보다 날짜가 많으면 하루 최소 분량이 0이 된다", () => {
    const preview = previewBiblePlan({ ...base, scope: "NEW_TESTAMENT" });
    expect(preview?.chapters).toEqual({ total: FIXTURE_NEW_TESTAMENT_CHAPTERS, minPerDay: 0, maxPerDay: 1 });
  });

  it("책별 장 수를 모르면 날짜만 돌려준다", () => {
    expect(previewBiblePlan({ ...base, books: null })).toEqual({
      startDateKey: "2027-01-01",
      endDateKey: "2027-12-31",
      readingDayCount: 365,
      chapters: null
    });
  });

  it("범위에 해당하는 책이 하나도 없으면 분량은 null", () => {
    const onlyOldTestament = FIXTURE_BOOKS.filter((book) => book.bookNumber <= 39);
    expect(previewBiblePlan({ ...base, scope: "NEW_TESTAMENT", books: onlyOldTestament })?.chapters).toBeNull();
  });

  it.each([
    ["잘못된 날짜", { startDateKey: "2027-02-31" }],
    ["빈 날짜", { startDateKey: "" }],
    ["0개월", { durationMonths: 0 }],
    ["소수 개월", { durationMonths: 1.5 }],
    ["NaN 개월", { durationMonths: Number.NaN }]
  ])("%s 이면 null", (_label, override) => {
    expect(previewBiblePlan({ ...base, ...override })).toBeNull();
  });
});
