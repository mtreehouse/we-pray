import { BiblePlanType, BibleScope } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { buildBiblePlanRows, getBibleChapters, parseDateKey, toDateKey } from "@/lib/bible-plan";
import { previewBiblePlan } from "@/lib/bible-plan-dates";
import { formatPlanSegment, HISTORICAL_READING_ORDER, PLAN_EMPTY_DAY_ERROR } from "@/lib/bible-plan-orders";
import { MCHEYNE_DAYS } from "@/lib/mcheyne-table";
import {
  fakeBibleClient,
  FIXTURE_BOOKS,
  FIXTURE_NEW_TESTAMENT_CHAPTERS,
  FIXTURE_OLD_TESTAMENT_CHAPTERS,
  FIXTURE_TOTAL_CHAPTERS,
  fixtureChapters,
  FULL_BIBLE_BOOKS,
  FULL_BIBLE_TOTAL_CHAPTERS,
  FULL_NEW_TESTAMENT_CHAPTERS,
  FULL_OLD_TESTAMENT_CHAPTERS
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

function chapterKeysOf(books: typeof FIXTURE_BOOKS) {
  return books.flatMap((book) => Array.from({ length: book.chapterCount }, (_, index) => `${book.bookCode}:${index + 1}`));
}

function chapterKeys(bookCodes: string[], books = FIXTURE_BOOKS) {
  const counts = new Map(books.map((book) => [book.bookCode, book.chapterCount]));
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
      { roomId: "room-1", readingDate: parseDateKey("2027-01-01"), bookCode: "GEN", startChapter: 1, endChapter: 11, startVerse: null, endVerse: null, sortOrder: 0 }
    ]);

    // 창세기 50장이 끝나고 출애굽기로 넘어가는 날에는 행이 두 개다.
    const boundary = rows.filter((row) => row.bookCode === "GEN" && row.endChapter === 50)[0];
    const sameDay = rows.filter((row) => row.readingDate.getTime() === boundary.readingDate.getTime());
    expect(sameDay.map((row) => row.bookCode)).toEqual(["GEN", "EXO"]);
    expect(sameDay[1].startChapter).toBe(1);
    // 그날 읽는 순서가 행에 남는다.
    expect(sameDay.map((row) => row.sortOrder)).toEqual([0, 1]);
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
  it("구약과 신약을 각각 기간 전체에 고르게 나눠, 날마다 구약 다음에 신약을 읽는다", async () => {
    const rows = await build({ planType: BiblePlanType.PARALLEL });
    const chapters = expand(rows);
    const keys = chapters.map((item) => item.key);
    expect(keys).toHaveLength(FIXTURE_TOTAL_CHAPTERS);
    expect(new Set(keys).size).toBe(FIXTURE_TOTAL_CHAPTERS);

    const newTestament = new Set(["MAT", "ACT", "REV"]);
    const byDate = new Map<string, string[]>();
    for (const item of chapters) byDate.set(item.date, [...(byDate.get(item.date) ?? []), item.key.split(":")[0]]);
    expect(byDate.size).toBe(31);
    for (const [date, books] of byDate) {
      const firstNew = books.findIndex((book) => newTestament.has(book));
      // 날마다 구약과 신약이 모두 있고, 신약이 시작된 뒤에는 구약이 다시 나오지 않는다.
      expect(firstNew, date).toBeGreaterThan(0);
      expect(books.slice(firstNew).every((book) => newTestament.has(book)), date).toBe(true);
    }

    // 구약도 신약도 마지막 날에 끝난다(신약이 먼저 끝나 구약만 남지 않는다).
    expect(byDate.get("2027-01-31")).toEqual(expect.arrayContaining(["PSA", "REV"]));
    expect(keys.filter((key) => !newTestament.has(key.split(":")[0]))).toEqual(chapterKeys(["GEN", "EXO", "JOB", "PSA"]));
    expect(keys.filter((key) => newTestament.has(key.split(":")[0]))).toEqual(chapterKeys(["MAT", "ACT", "REV"]));
  });

  it.each([BibleScope.OLD_TESTAMENT, BibleScope.NEW_TESTAMENT])("범위가 %s 이면 만들 수 없다", async (scope) => {
    await expect(build({ planType: BiblePlanType.PARALLEL, scope })).rejects.toThrow("병행은 구약과 신약을 함께 읽는 방식이라");
  });
});

describe("buildBiblePlanRows - 역사순", () => {
  const fullClient = () => fakeBibleClient(fixtureChapters(FULL_BIBLE_BOOKS));
  const historical = (override: Partial<PlanInput> = {}) => build({ planType: BiblePlanType.HISTORICAL, durationMonths: 12, ...override }, fullClient());

  it("성경 전체를 빠짐없이 정확히 한 번씩 읽는다", async () => {
    const keys = expand(await historical()).map((item) => item.key);
    expect(keys).toHaveLength(FULL_BIBLE_TOTAL_CHAPTERS);
    expect(new Set(keys)).toEqual(new Set(chapterKeysOf(FULL_BIBLE_BOOKS)));
  });

  it("순서표의 책 코드는 모두 실제 책이고, 장 범위가 그 책 안에 있다", () => {
    const counts = new Map(FULL_BIBLE_BOOKS.map((book) => [book.bookCode, book.chapterCount]));
    for (const entry of HISTORICAL_READING_ORDER) {
      const [code, range] = entry.split(" ");
      expect(counts.has(code), entry).toBe(true);
      if (range) for (const chapter of range.split("-").map(Number)) expect(chapter >= 1 && chapter <= counts.get(code)!, entry).toBe(true);
    }
  });

  it("역사의 흐름대로 책을 나눠 배치한다", async () => {
    const keys = expand(await historical()).map((item) => item.key);
    const at = (key: string) => keys.indexOf(key);
    const inOrder = (...list: string[]) => expect(list.map(at), list.join(" → ")).toEqual([...list.map(at)].sort((a, b) => a - b));

    expect(keys.slice(0, 12)).toEqual([...chapterKeys(["GEN"], FULL_BIBLE_BOOKS).slice(0, 11), "JOB:1"]);
    inOrder("GEN:11", "JOB:1", "JOB:42", "GEN:12", "EXO:1");
    inOrder("NUM:36", "PSA:90", "DEU:1");
    inOrder("1SA:20", "PSA:59", "1SA:21", "1SA:31", "2SA:1");
    inOrder("2SA:12", "PSA:51", "2SA:13", "PSA:3", "2SA:19");
    inOrder("1KI:11", "1KI:12", "2KI:15", "HOS:1", "ISA:1", "2KI:18", "ISA:66", "JER:1", "2KI:25", "LAM:1", "PSA:137", "EZK:1", "DAN:1");
    inOrder("EZR:4", "HAG:1", "ZEC:1", "EZR:5", "EST:1", "EZR:7", "NEH:1", "MAL:1", "MAT:1");
    inOrder("LUK:24", "ACT:1", "ACT:14", "JAS:1", "GAL:1", "ACT:15", "1TH:1", "ACT:19", "1CO:1", "ROM:1", "ACT:20", "ACT:28", "EPH:1", "2TI:1", "REV:1");
    expect(keys.at(-1)).toBe("REV:22");
  });

  it("범위를 고르면 그 범위의 책만 같은 흐름으로 읽는다", async () => {
    const oldTestament = expand(await historical({ scope: BibleScope.OLD_TESTAMENT })).map((item) => item.key);
    expect(oldTestament).toHaveLength(FULL_OLD_TESTAMENT_CHAPTERS);
    expect(oldTestament.at(-1)).toBe("MAL:4");

    const newTestament = expand(await historical({ scope: BibleScope.NEW_TESTAMENT, durationMonths: 6 })).map((item) => item.key);
    expect(newTestament).toHaveLength(FULL_NEW_TESTAMENT_CHAPTERS);
    expect(newTestament[0]).toBe("MAT:1");
  });

  it("순서표에는 같은 장이 두 번 나오지 않는다", () => {
    const seen = new Set<string>();
    const counts = new Map(FULL_BIBLE_BOOKS.map((book) => [book.bookCode, book.chapterCount]));
    for (const entry of HISTORICAL_READING_ORDER) {
      const [code, range] = entry.split(" ");
      const [start, end] = range ? range.split("-").map(Number) : [1, counts.get(code)!];
      for (let chapter = start; chapter <= (end ?? start); chapter += 1) {
        expect(seen.has(`${code}:${chapter}`), `${entry} (${code} ${chapter})`).toBe(false);
        seen.add(`${code}:${chapter}`);
      }
    }
    expect(seen.size).toBe(FULL_BIBLE_TOTAL_CHAPTERS);
  });

  it("순서표에 없는 책은 맨 뒤에 붙인다", async () => {
    const chapters = [...fixtureChapters(FULL_BIBLE_BOOKS), { bookNumber: 99, bookCode: "ZZZ", bookName: "없는 책", chapter: 1 }];
    const keys = expand(await build({ planType: BiblePlanType.HISTORICAL, durationMonths: 12 }, fakeBibleClient(chapters))).map((item) => item.key);
    expect(keys.at(-1)).toBe("ZZZ:1");
    expect(keys).toHaveLength(FULL_BIBLE_TOTAL_CHAPTERS + 1);
  });
});

describe("buildBiblePlanRows - 맥체인", () => {
  const fullClient = () => fakeBibleClient(fixtureChapters(FULL_BIBLE_BOOKS));
  const mcheyne = (override: Partial<PlanInput> = {}) => build({ planType: MCHEYNE, durationMonths: 12, ...override }, fullClient());
  const dayOf = (rows: Awaited<ReturnType<typeof build>>, date: string) =>
    rows.filter((row) => toDateKey(row.readingDate) === date).map((row) => `${row.bookCode} ${formatPlanSegment(row)}`);

  it("읽기표는 365일이고 날마다 네 곳이다", () => {
    expect(MCHEYNE_DAYS).toHaveLength(365);
    expect(MCHEYNE_DAYS.every((day) => day.length === 4)).toBe(true);
    expect(MCHEYNE_DAYS[0]).toEqual(["GEN 1", "MAT 1", "EZR 1", "ACT 1"]);
    expect(MCHEYNE_DAYS[364]).toEqual(["2CH 36", "REV 22", "MAL 4", "JHN 21"]);
  });

  it("시작일부터 읽기표 순서대로 하루씩 배정한다", async () => {
    const rows = await mcheyne();
    expect(dayOf(rows, "2027-01-01")).toEqual(["GEN 1장", "MAT 1장", "EZR 1장", "ACT 1장"]);
    expect(dayOf(rows, "2027-01-09")).toEqual(["GEN 9-10장", "MAT 9장", "EZR 9장", "ACT 9장"]);
    expect(dayOf(rows, "2027-12-31")).toEqual(["2CH 36장", "REV 22장", "MAL 4장", "JHN 21장"]);
    expect(new Set(rows.map((row) => toDateKey(row.readingDate))).size).toBe(365);
    // 그날 읽는 순서는 표 순서 그대로다.
    expect(rows.filter((row) => toDateKey(row.readingDate) === "2027-01-01").map((row) => row.sortOrder)).toEqual([0, 1, 2, 3]);
  });

  it("장의 일부만 읽는 날은 절 범위를 남긴다", async () => {
    const rows = await mcheyne();
    // 2월 28일(59일째): 출 11:1-12:21, 6월 22일(173일째): 신 27:1-28:19 와 시 119:1-24, 8월 8일(220일째): 렘 36장과 45장
    expect(dayOf(rows, "2027-02-28")).toEqual(["EXO 11:1-12:21", "LUK 14장", "JOB 29장", "1CO 15장"]);
    expect(dayOf(rows, "2027-03-01")[0]).toBe("EXO 12:22-51");
    expect(dayOf(rows, "2027-06-22")).toEqual(["DEU 27:1-28:19", "PSA 119:1-24", "ISA 54장", "MAT 2장"]);
    expect(dayOf(rows, "2027-08-08")).toEqual(["RUT 1장", "ACT 26장", "JER 36장", "JER 45장", "PSA 9장"]);
    expect(rows.find((row) => row.bookCode === "EXO" && row.startVerse === 22)).toMatchObject({ startChapter: 12, endChapter: 12, endVerse: 51 });
  });

  it("구약은 한 번, 신약과 시편은 두 번 읽는다", async () => {
    const rows = await mcheyne();
    const whole = new Map<string, number>();
    const partial = new Map<string, Array<[number, number]>>();
    for (const row of rows) {
      for (let chapter = row.startChapter; chapter <= row.endChapter; chapter += 1) {
        const key = `${row.bookCode}:${chapter}`;
        const from = chapter === row.startChapter ? row.startVerse : null;
        const to = chapter === row.endChapter ? row.endVerse : null;
        if (from === null && to === null) whole.set(key, (whole.get(key) ?? 0) + 1);
        else partial.set(key, [...(partial.get(key) ?? []), [from ?? 1, to ?? Infinity]]);
      }
    }

    for (const book of FULL_BIBLE_BOOKS) {
      const expected = book.bookNumber >= 40 || book.bookCode === "PSA" ? 2 : 1;
      for (let chapter = 1; chapter <= book.chapterCount; chapter += 1) {
        const key = `${book.bookCode}:${chapter}`;
        const ranges = partial.get(key);
        if (!ranges) {
          expect(whole.get(key), key).toBe(expected);
          continue;
        }
        // 나눠 읽는 장은 절이 끊기지 않고 이어져서, 읽는 횟수만큼 1절부터 다시 시작한다.
        expect(whole.has(key), key).toBe(false);
        const sorted = [...ranges].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
        expect(sorted.filter(([from]) => from === 1), key).toHaveLength(expected);
        const pass = sorted.filter((_, index) => index % expected === 0);
        pass.slice(1).forEach(([from], index) => expect(from, key).toBe(pass[index][1] + 1));
      }
    }
  });

  it("윤일이 끼어 날짜가 366일이어도 365일만 읽고 하루 일찍 끝난다", async () => {
    const rows = await mcheyne({ startDate: parseDateKey("2027-03-01")! });
    const dates = [...new Set(rows.map((row) => toDateKey(row.readingDate)))].sort();
    expect(dates).toHaveLength(365);
    expect(dates.at(-1)).toBe("2028-02-28");
    expect(dayOf(rows, "2028-02-28")).toEqual(["2CH 36장", "REV 22장", "MAL 4장", "JHN 21장"]);
  });

  it.each([
    ["범위가 구약", { scope: BibleScope.OLD_TESTAMENT }, "맥체인은 통독 범위를 전체로만"],
    ["범위가 신약", { scope: BibleScope.NEW_TESTAMENT }, "맥체인은 통독 범위를 전체로만"],
    ["6개월", { durationMonths: 6 }, "맥체인은 12개월로만"],
    ["주일 제외", { excludeSunday: true }, "맥체인은 매일 읽는 방식이라"]
  ])("만들 수 없는 조합: %s", async (_name, override, message) => {
    await expect(mcheyne(override)).rejects.toThrow(message);
  });

  it("본문 데이터에 없는 책은 플랜에서 빠진다", async () => {
    const rows = await build({ planType: MCHEYNE, durationMonths: 12 });
    const fixtureCodes = new Set(FIXTURE_BOOKS.map((book) => book.bookCode));
    expect(rows.every((row) => fixtureCodes.has(row.bookCode))).toBe(true);
    expect(dayOf(rows, "2027-01-01")).toEqual(["GEN 1장", "MAT 1장", "ACT 1장"]);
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

  it("분량보다 날짜가 많아 읽을 본문이 없는 날이 생기는 기간은 만들 수 없다", async () => {
    await expect(build({ scope: BibleScope.NEW_TESTAMENT, durationMonths: 12 })).rejects.toThrow(PLAN_EMPTY_DAY_ERROR);
    await expect(build({ scope: BibleScope.NEW_TESTAMENT, durationMonths: 12, planType: BiblePlanType.CHRONOLOGICAL })).rejects.toThrow(PLAN_EMPTY_DAY_ERROR);
    // 하루 1장 이상이 되는 기간은 만들어지고, 빈 날이 없다.
    const rows = await build({ scope: BibleScope.NEW_TESTAMENT, durationMonths: 2 });
    expect(new Set(rows.map((row) => toDateKey(row.readingDate))).size).toBe(59);
  });

  it("월말에 시작하면 종료일이 다음 달로 넘어가지 않는다", async () => {
    const rows = await build({ startDate: parseDateKey("2027-01-31")!, durationMonths: 1 });
    expect(toDateKey(rows[0].readingDate)).toBe("2027-01-31");
    expect(toDateKey(rows.at(-1)!.readingDate)).toBe("2027-02-27");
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
  const planTypes = [BiblePlanType.SEQUENTIAL, BiblePlanType.CHRONOLOGICAL, BiblePlanType.HISTORICAL, BiblePlanType.PARALLEL, MCHEYNE];
  const cases = scopes.flatMap((scope) =>
    planTypes.flatMap((planType) =>
      [1, 3, 6, 12].flatMap((durationMonths) =>
        [false, true].flatMap((excludeSunday) =>
          ["2027-01-01", "2027-01-03", "2027-01-31", "2028-02-29"].map((startDateKey) => ({ scope, planType, durationMonths, excludeSunday, startDateKey }))
        )
      )
    )
  );

  it(`옵션 ${cases.length}개 조합에서 종료일·읽는 날 수·총 장수·하루 최소/최대 분량이 같고, 미리보기에 빈 날이 있으면 생성도 거절된다`, async () => {
    const client = fakeBibleClient(fixtureChapters(FULL_BIBLE_BOOKS));
    let created = 0;
    let rejected = 0;

    for (const testCase of cases) {
      const label = JSON.stringify(testCase);
      const preview = previewBiblePlan({ ...testCase, books: FULL_BIBLE_BOOKS })!;
      const result = await build({ ...testCase, startDate: parseDateKey(testCase.startDateKey)! }, client).catch((error: Error) => error);

      if (result instanceof Error) {
        rejected += 1;
        const optionError = testCase.planType === MCHEYNE || testCase.planType === BiblePlanType.PARALLEL;
        // 방식 자체가 그 조합을 받지 않거나, 미리보기가 빈 날을 알려준 경우에만 거절된다.
        expect(optionError || preview.chapters?.minPerDay === 0, label + " " + result.message).toBe(true);
        continue;
      }

      created += 1;
      const perDay = new Map<string, number>();
      for (const item of expand(result)) perDay.set(item.date, (perDay.get(item.date) ?? 0) + 1);
      const counts = [...perDay.values()];

      expect(preview.endDateKey, label).toBe([...perDay.keys()].sort().at(-1));
      expect(preview.readingDayCount, label).toBe(perDay.size);
      expect(preview.chapters?.total, label).toBe(counts.reduce((sum, count) => sum + count, 0));
      expect(preview.chapters?.maxPerDay, label).toBe(Math.max(...counts));
      expect(preview.chapters?.minPerDay, label).toBe(Math.min(...counts));
      expect(Math.min(...counts), label).toBeGreaterThan(0);
    }

    expect(created).toBeGreaterThan(100);
    expect(rejected).toBeGreaterThan(50);
  });
});
