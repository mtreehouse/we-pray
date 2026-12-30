import { BiblePlanType, BibleScope } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { buildBiblePlanRows, getBibleChapters, parseDateKey, toDateKey } from "@/lib/bible-plan";
import { MCHEYNE_TRACK_BOOK_ORDERS, previewBiblePlan } from "@/lib/bible-plan-dates";
import {
  fakeBibleClient,
  FIXTURE_BOOKS,
  FIXTURE_NEW_TESTAMENT_CHAPTERS,
  FIXTURE_OLD_TESTAMENT_CHAPTERS,
  FIXTURE_TOTAL_CHAPTERS,
  fixtureChapters
} from "../helpers/bible-fixture";

const MCHEYNE = "MCHEYNE" as BiblePlanType;

type PlanInput = Parameters<typeof buildBiblePlanRows>[1];

function build(override: Partial<PlanInput> = {}, client = fakeBibleClient()) {
  return buildBiblePlanRows(client, {
    roomId: "room-1",
    scope: BibleScope.ALL,
    durationMonths: 1,
    excludeSunday: false,
    planType: BiblePlanType.SEQUENTIAL,
    startDate: parseDateKey("2027-01-01")!,
    ...override
  });
}

/** 플랜 행을 날짜 순서대로 "책:장" 목록으로 펼친다. */
function expand(rows: Awaited<ReturnType<typeof build>>) {
  return rows.flatMap((row) =>
    Array.from({ length: row.endChapter - row.startChapter + 1 }, (_, index) => ({
      date: toDateKey(row.readingDate),
      key: `${row.bookCode}:${row.startChapter + index}`
    }))
  );
}

function chapterKeys(bookCodes: string[]) {
  const counts = new Map(FIXTURE_BOOKS.map((book) => [book.bookCode, book.chapterCount]));
  return bookCodes.flatMap((code) => Array.from({ length: counts.get(code) ?? 0 }, (_, index) => `${code}:${index + 1}`));
}

describe("buildBiblePlanRows - 정주행", () => {
  it("모든 장을 정경 순서대로 정확히 한 번씩 배정한다", async () => {
    const chapters = expand(await build());
    expect(chapters.map((item) => item.key)).toEqual(chapterKeys(["GEN", "EXO", "JOB", "PSA", "MAT", "ACT", "REV"]));
  });

  it("배정 날짜는 시작일~종료일 범위 안에서 뒤로 가지 않는다", async () => {
    const dates = expand(await build()).map((item) => item.date);
    expect(dates[0]).toBe("2027-01-01");
    expect(dates.at(-1)).toBe("2027-01-31");
    expect([...dates].sort()).toEqual(dates);
  });

  it("하루 분량은 균등하다 (날짜별 차이 최대 1장)", async () => {
    const perDay = new Map<string, number>();
    for (const item of expand(await build())) perDay.set(item.date, (perDay.get(item.date) ?? 0) + 1);

    const counts = [...perDay.values()];
    expect(perDay.size).toBe(31);
    expect(Math.max(...counts) - Math.min(...counts)).toBeLessThanOrEqual(1);
    expect(Math.min(...counts)).toBe(Math.floor(FIXTURE_TOTAL_CHAPTERS / 31));
  });

  it("같은 날 같은 책의 연속된 장은 한 행으로 묶고, 책이 바뀌면 행을 나눈다", async () => {
    const rows = await build();
    const firstDay = rows.filter((row) => toDateKey(row.readingDate) === "2027-01-01");
    expect(firstDay).toEqual([
      { roomId: "room-1", readingDate: parseDateKey("2027-01-01"), bookCode: "GEN", startChapter: 1, endChapter: 11 }
    ]);

    // 창세기 50장이 끝나고 출애굽기로 넘어가는 날에는 행이 두 개다.
    const boundary = rows.filter((row) => row.bookCode === "GEN" && row.endChapter === 50)[0];
    const sameDay = rows.filter((row) => row.readingDate.getTime() === boundary.readingDate.getTime());
    expect(sameDay.map((row) => row.bookCode)).toEqual(["GEN", "EXO"]);
    expect(sameDay[1].startChapter).toBe(1);
  });

  it("모든 행에 roomId가 들어가고 장 범위가 올바르다", async () => {
    const rows = await build({ roomId: "another-room" });
    expect(rows.every((row) => row.roomId === "another-room")).toBe(true);
    expect(rows.every((row) => row.startChapter >= 1 && row.endChapter >= row.startChapter)).toBe(true);
  });
});

describe("buildBiblePlanRows - 범위", () => {
  it("구약만 선택하면 구약 책만 배정한다", async () => {
    const keys = expand(await build({ scope: BibleScope.OLD_TESTAMENT })).map((item) => item.key);
    expect(keys).toHaveLength(FIXTURE_OLD_TESTAMENT_CHAPTERS);
    expect(keys).toEqual(chapterKeys(["GEN", "EXO", "JOB", "PSA"]));
  });

  it("신약만 선택하면 신약 책만 배정한다", async () => {
    const keys = expand(await build({ scope: BibleScope.NEW_TESTAMENT })).map((item) => item.key);
    expect(keys).toHaveLength(FIXTURE_NEW_TESTAMENT_CHAPTERS);
    expect(keys).toEqual(chapterKeys(["MAT", "ACT", "REV"]));
  });
});

describe("buildBiblePlanRows - 연대기순", () => {
  it("욥기를 출애굽기 앞에 둔다", async () => {
    const keys = expand(await build({ planType: BiblePlanType.CHRONOLOGICAL })).map((item) => item.key);
    expect(keys).toEqual(chapterKeys(["GEN", "JOB", "EXO", "PSA", "MAT", "ACT", "REV"]));
  });

  it("연대기 목록에 없는 책 코드는 맨 뒤로 보낸다", async () => {
    const chapters = [
      ...fixtureChapters(FIXTURE_BOOKS.filter((book) => ["GEN", "MAT"].includes(book.bookCode))),
      { bookNumber: 34, bookCode: "NAM", bookName: "나훔", chapter: 1 }
    ];
    const ordered = await getBibleChapters(fakeBibleClient(chapters), BibleScope.ALL, BiblePlanType.CHRONOLOGICAL);
    expect(ordered.at(-1)?.bookCode).toBe("NAM");
  });
});

describe("buildBiblePlanRows - 병행", () => {
  it("전체 범위에서는 구약 3장, 신약 1장을 번갈아 배정한다", async () => {
    const keys = expand(await build({ planType: BiblePlanType.PARALLEL })).map((item) => item.key);
    expect(keys.slice(0, 8)).toEqual(["GEN:1", "GEN:2", "GEN:3", "MAT:1", "GEN:4", "GEN:5", "GEN:6", "MAT:2"]);
    expect(keys).toHaveLength(FIXTURE_TOTAL_CHAPTERS);
    expect(new Set(keys).size).toBe(FIXTURE_TOTAL_CHAPTERS);
  });

  it("신약이 먼저 끝나면 남은 구약을 이어서 배정한다", async () => {
    const keys = expand(await build({ planType: BiblePlanType.PARALLEL })).map((item) => item.key);
    const lastNewTestament = keys.lastIndexOf("REV:22");
    expect(keys.slice(lastNewTestament + 1).every((key) => key.startsWith("PSA:"))).toBe(true);
  });

  it("구약/신약만 선택하면 정경 순서 그대로다", async () => {
    const keys = expand(await build({ planType: BiblePlanType.PARALLEL, scope: BibleScope.OLD_TESTAMENT })).map((item) => item.key);
    expect(keys).toEqual(chapterKeys(["GEN", "EXO", "JOB", "PSA"]));
  });
});

describe("buildBiblePlanRows - 맥체인", () => {
  it("트랙마다 따로 나눠 같은 날 여러 책을 읽고, 중복 트랙의 책은 두 번 읽는다", async () => {
    const chapters = expand(await build({ planType: MCHEYNE, durationMonths: 12 }));
    const counts = new Map<string, number>();
    for (const item of chapters) counts.set(item.key, (counts.get(item.key) ?? 0) + 1);

    const fixtureCodes = new Set(FIXTURE_BOOKS.map((book) => book.bookCode));
    for (const book of FIXTURE_BOOKS) {
      const trackCount = MCHEYNE_TRACK_BOOK_ORDERS.filter((track) => track.includes(book.bookCode)).length;
      expect(counts.get(`${book.bookCode}:1`), book.bookCode).toBe(trackCount);
    }
    expect(fixtureCodes.has("PSA") && counts.get("PSA:150")).toBe(2);
    expect(counts.get("GEN:50")).toBe(1);
  });

  it("첫날에 각 트랙의 첫 책이 함께 나온다", async () => {
    const rows = await build({ planType: MCHEYNE, durationMonths: 1 });
    const firstDayBooks = rows.filter((row) => toDateKey(row.readingDate) === "2027-01-01").map((row) => row.bookCode);
    // 트랙1: 창세기, 트랙2: 마태복음, 트랙3: 욥기(에스라~에스더는 fixture에 없음), 트랙4: 사도행전
    expect(firstDayBooks).toEqual(["GEN", "MAT", "JOB", "ACT"]);
  });

  it("어느 트랙에도 없는 책 코드는 맥체인 플랜에서 빠진다", async () => {
    const chapters = [
      ...fixtureChapters(FIXTURE_BOOKS.filter((book) => book.bookCode === "GEN")),
      { bookNumber: 34, bookCode: "NAM", bookName: "나훔", chapter: 1 }
    ];
    const rows = await build({ planType: MCHEYNE }, fakeBibleClient(chapters));
    expect(rows.some((row) => row.bookCode === "NAM")).toBe(false);
    expect(rows.every((row) => row.bookCode === "GEN")).toBe(true);
  });
});

describe("buildBiblePlanRows - 날짜 옵션", () => {
  it("주일 제외면 일요일에는 행이 없다", async () => {
    const rows = await build({ excludeSunday: true, durationMonths: 3 });
    expect(rows.some((row) => row.readingDate.getUTCDay() === 0)).toBe(false);
    expect(expand(rows)).toHaveLength(FIXTURE_TOTAL_CHAPTERS);
  });

  it("선택한 시작 날짜부터 플랜이 시작된다", async () => {
    const rows = await build({ startDate: parseDateKey("2027-05-10")!, durationMonths: 2 });
    expect(toDateKey(rows[0].readingDate)).toBe("2027-05-10");
    expect(toDateKey(rows.at(-1)!.readingDate)).toBe("2027-07-09");
  });

  it("분량보다 날짜가 많으면 빈 날이 생기지만 마지막 날에는 분량이 있다", async () => {
    const rows = await build({ scope: BibleScope.NEW_TESTAMENT, durationMonths: 12 });
    const dates = new Set(rows.map((row) => toDateKey(row.readingDate)));
    expect(dates.size).toBe(FIXTURE_NEW_TESTAMENT_CHAPTERS);
    expect(dates.has("2027-12-31")).toBe(true);
    expect(rows.every((row) => row.startChapter === row.endChapter)).toBe(true);
  });
});

describe("buildBiblePlanRows - 오류", () => {
  it("성경 본문이 없으면 seed 안내와 함께 실패한다", async () => {
    await expect(build({}, fakeBibleClient([]))).rejects.toThrow("성경 본문 데이터가 없어");
  });

  it("범위에 해당하는 본문이 없어도 실패한다", async () => {
    const onlyNewTestament = fixtureChapters(FIXTURE_BOOKS.filter((book) => book.bookNumber >= 40));
    await expect(build({ scope: BibleScope.OLD_TESTAMENT }, fakeBibleClient(onlyNewTestament))).rejects.toThrow();
  });
});

describe("미리보기와 실제 플랜 생성의 일치", () => {
  const scopes = [BibleScope.ALL, BibleScope.OLD_TESTAMENT, BibleScope.NEW_TESTAMENT];
  const planTypes = [BiblePlanType.SEQUENTIAL, BiblePlanType.CHRONOLOGICAL, BiblePlanType.PARALLEL, MCHEYNE];
  const cases = scopes.flatMap((scope) =>
    planTypes.flatMap((planType) =>
      [1, 3, 12].flatMap((durationMonths) =>
        [false, true].flatMap((excludeSunday) =>
          ["2027-01-01", "2027-01-03", "2028-02-29"].map((startDateKey) => ({ scope, planType, durationMonths, excludeSunday, startDateKey }))
        )
      )
    )
  );

  it(`옵션 ${cases.length}개 조합에서 종료일·총 장수·하루 최소/최대 분량이 같다`, async () => {
    for (const testCase of cases) {
      const rows = await build({ ...testCase, startDate: parseDateKey(testCase.startDateKey)! });
      const perDay = new Map<string, number>();
      for (const item of expand(rows)) perDay.set(item.date, (perDay.get(item.date) ?? 0) + 1);

      const preview = previewBiblePlan({ ...testCase, books: FIXTURE_BOOKS })!;
      const counts = [...perDay.values()];
      const label = JSON.stringify(testCase);

      expect(preview.endDateKey, label).toBe([...perDay.keys()].sort().at(-1));
      expect(preview.chapters?.total, label).toBe(counts.reduce((sum, count) => sum + count, 0));
      expect(preview.chapters?.maxPerDay, label).toBe(Math.max(...counts));
      expect(preview.chapters?.minPerDay, label).toBe(perDay.size < preview.readingDayCount ? 0 : Math.min(...counts));
    }
  });
});
