import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { previewBiblePlan, type BibleBookChapterCount } from "@/lib/bible-plan-dates";
import { anon, createUser, kstDateKey, prisma, unique, type TestUser } from "../helpers/integration";
import { finishRoom } from "../helpers/finished-room";

type PlanDay = {
  date: string;
  isCompleted: boolean;
  hasReflection: boolean;
  plans: Array<{ id: string; bookCode: string; bookName: string; startChapter: number; endChapter: number; startVerse: number | null; endVerse: number | null }>;
};

type Reading = {
  date: string;
  plans: unknown[];
  chapters: Array<{
    bookCode: string;
    bookName: string;
    chapter: number;
    verses: Array<{ verse: number; content: unknown; reflectionCount: number; myReflectionId: string | null }>;
  }>;
};

type Progress = {
  totalPlanDays: number;
  currentPlanDays: number;
  overallRate: number;
  earnedPoints: number;
  possiblePoints: number;
  members: Array<{
    userId: string;
    nickname: string;
    role: string;
    completedCount: number;
    reflectionCount: number;
    totalCount: number;
    earnedPoints: number;
    possiblePoints: number;
    rate: number;
  }>;
};

type Reflection = {
  id: string;
  bookCode: string;
  bookName: string;
  chapter: number;
  verse: number;
  verses: number[];
  verseContent: unknown;
  verseContents: Array<{ verse: number; content: unknown }>;
  planDate: string | null;
  content: string;
  userId: string;
  authorNickname: string;
  isMine: boolean;
  prayCount: number;
  likeCount: number;
  heartCount: number;
  isPrayedByMe: boolean;
  isLikedByMe: boolean;
  isHeartedByMe: boolean;
};

const today = kstDateKey(0);

let owner: TestUser;
let member: TestUser;
let outsider: TestUser;
let books: BibleBookChapterCount[];
/** 오늘 시작하는 신약 1개월 정주행 방. 대부분의 테스트가 함께 쓴다. */
let room: { roomId: string; title: string; password: string };

function roomInput(override: Record<string, unknown> = {}) {
  return {
    title: unique("성경방"),
    description: "함께 통독해요",
    password: "bible-1234",
    scope: "NEW_TESTAMENT",
    durationMonths: 1,
    excludeSunday: false,
    planType: "SEQUENTIAL",
    ...override
  };
}

async function createRoom(user: TestUser, override: Record<string, unknown> = {}) {
  const input = roomInput(override);
  const response = await user.api.post<{ roomId: string; planRowCount: number }>("/api/bible-rooms", input);
  expect(response.status, JSON.stringify(response.body)).toBe(200);
  return { roomId: response.body.roomId, planRowCount: response.body.planRowCount, title: input.title, password: input.password };
}

async function planDays(user: TestUser, roomId: string) {
  const response = await user.api.get<{ days: PlanDay[] }>(`/api/bible-rooms/${roomId}/plans`);
  expect(response.status).toBe(200);
  return response.body.days;
}

function chapterTotal(days: PlanDay[]) {
  return days.reduce((sum, day) => sum + day.plans.reduce((inner, plan) => inner + plan.endChapter - plan.startChapter + 1, 0), 0);
}

async function memberIdOf(roomId: string, user: TestUser) {
  return (await prisma.bibleRoomMember.findUniqueOrThrow({ where: { roomId_userId: { roomId, userId: user.user.id } } })).id;
}

/** 오늘 플랜에 들어 있는 첫 구절. */
async function firstVerseOfToday(user: TestUser, roomId: string) {
  const reading = await user.api.get<Reading>(`/api/bible-rooms/${roomId}/reading?date=${today}`);
  const chapter = reading.body.chapters[0];
  return { bookCode: chapter.bookCode, chapter: chapter.chapter, verse: chapter.verses[0].verse };
}

beforeAll(async () => {
  [owner, member, outsider] = await Promise.all([createUser(), createUser(), createUser()]);
  books = (await owner.api.get<{ books: BibleBookChapterCount[] }>("/api/bible-rooms/chapter-counts")).body.books;
  room = await createRoom(owner);
  await member.api.post("/api/bible-rooms/join", { roomId: room.roomId, password: room.password });
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("GET /api/bible-rooms/chapter-counts", () => {
  it("DB에 실제로 들어 있는 책별 장 수를 정경 순서로 돌려준다", async () => {
    const rows = await prisma.bibleVerse.groupBy({ by: ["bookNumber", "bookCode", "chapter"] });
    const expected = new Map<string, number>();
    for (const row of rows) expected.set(row.bookCode, (expected.get(row.bookCode) ?? 0) + 1);

    expect(books.length).toBe(expected.size);
    expect(books.every((book) => expected.get(book.bookCode) === book.chapterCount)).toBe(true);
    expect(books.map((book) => book.bookNumber)).toEqual([...books.map((book) => book.bookNumber)].sort((a, b) => a - b));
    expect(books[0]).toMatchObject({ bookNumber: 1, bookCode: "GEN", chapterCount: 50 });
  });
});

describe("성경방 생성", () => {
  it("방을 만들면 방장이 되고, 오늘(한국 시간)부터 플랜이 시작된다", async () => {
    const row = await prisma.bibleRoom.findUniqueOrThrow({ where: { id: room.roomId }, include: { members: true } });
    expect(row).toMatchObject({ scope: "NEW_TESTAMENT", durationMonths: 1, excludeSunday: false, planType: "SEQUENTIAL", creatorUserId: owner.user.id });
    expect(row.passwordHash).toMatch(/^\$2[aby]\$/);
    expect(row.members.find((item) => item.userId === owner.user.id)?.role).toBe("creator");

    const days = await planDays(owner, room.roomId);
    expect(days[0].date).toBe(today);
    expect(days[0].plans[0]).toMatchObject({ bookCode: "MAT", bookName: "마태복음", startChapter: 1 });
  });

  it("플랜은 미리보기 계산(종료일·읽는 날·총 장수)과 일치한다", async () => {
    const days = await planDays(owner, room.roomId);
    const preview = previewBiblePlan({
      scope: "NEW_TESTAMENT",
      planType: "SEQUENTIAL",
      durationMonths: 1,
      excludeSunday: false,
      startDateKey: today,
      books
    })!;

    expect(days.at(-1)?.date).toBe(preview.endDateKey);
    expect(days).toHaveLength(preview.readingDayCount);
    expect(chapterTotal(days)).toBe(preview.chapters!.total);
  });

  it("시작 날짜를 고르면 그 날짜부터 플랜이 시작된다", async () => {
    const startDate = kstDateKey(10);
    const future = await createRoom(owner, { startDate });
    const days = await planDays(owner, future.roomId);

    expect(days[0].date).toBe(startDate);
    expect(days.some((day) => day.date < startDate)).toBe(false);
    expect(days.at(-1)?.date).toBe(
      previewBiblePlan({ scope: "NEW_TESTAMENT", planType: "SEQUENTIAL", durationMonths: 1, excludeSunday: false, startDateKey: startDate, books })!.endDateKey
    );
  });

  it("오늘과 365일 뒤는 시작 날짜로 허용한다", async () => {
    expect((await planDays(owner, (await createRoom(owner, { startDate: today })).roomId))[0].date).toBe(today);
    expect((await planDays(owner, (await createRoom(owner, { startDate: kstDateKey(365) })).roomId))[0].date).toBe(kstDateKey(365));
  });

  it.each([
    ["어제", kstDateKey(-1), "시작 날짜는 오늘 이후로 선택해주세요."],
    ["366일 뒤", kstDateKey(366), "시작 날짜는 1년 이내로 선택해주세요."],
    ["없는 날짜", "2027-02-31", "시작 날짜를 선택해주세요."],
    ["형식 오류", "2027/01/01", "시작 날짜를 선택해주세요."],
    ["숫자", 20270101, "시작 날짜를 선택해주세요."]
  ])("시작 날짜가 %s 이면 400 이고 방이 만들어지지 않는다", async (_label, startDate, message) => {
    const input = roomInput({ startDate });
    const response = await outsider.api.post("/api/bible-rooms", input);
    expect(response.status).toBe(400);
    expect(response.body.error).toBe(message);
    expect(await prisma.bibleRoom.count({ where: { title: input.title } })).toBe(0);
  });

  it.each([
    [{ title: "" }, "방 제목을 입력해주세요."],
    [{ description: "" }, "방 설명을 입력해주세요."],
    [{ password: "12" }, "비밀번호는 최소 4글자 이상이어야 합니다."],
    [{ scope: "외경" }, "통독 범위를 선택해주세요."],
    [{ scope: undefined }, "통독 범위를 선택해주세요."],
    [{ planType: "랜덤" }, "통독 방식을 선택해주세요."],
    [{ durationMonths: undefined }, "통독 기간을 선택해주세요."],
    [{ durationMonths: "abc" }, "통독 기간을 선택해주세요."],
    [{ durationMonths: 2.5 }, "통독 기간을 선택해주세요."],
    [{ durationMonths: 0 }, "통독 기간은 최소 1개월 이상이어야 합니다."],
    [{ durationMonths: 37 }, "통독 기간은 최대 36개월까지 가능합니다."]
  ])("잘못된 입력 %j 은 400", async (override, message) => {
    const input = roomInput(override);
    const response = await outsider.api.post("/api/bible-rooms", input);
    expect(response.status).toBe(400);
    expect(response.body.error).toBe(message);
    expect(await prisma.bibleRoom.count({ where: { creatorUserId: outsider.user.id } })).toBe(0);
  });

  it("범위·방식은 한글 값으로, 기간은 숫자 문자열로 보내도 된다", async () => {
    const created = await createRoom(owner, { scope: "신약", planType: "정주행", durationMonths: "2" });
    expect(await prisma.bibleRoom.findUniqueOrThrow({ where: { id: created.roomId } })).toMatchObject({
      scope: "NEW_TESTAMENT",
      planType: "SEQUENTIAL",
      durationMonths: 2
    });
  });

  it("주일 제외 방은 일요일에 플랜이 없다", async () => {
    const created = await createRoom(owner, { excludeSunday: true, durationMonths: 2 });
    const days = await planDays(owner, created.roomId);
    const preview = previewBiblePlan({ scope: "NEW_TESTAMENT", planType: "SEQUENTIAL", durationMonths: 2, excludeSunday: true, startDateKey: today, books })!;

    expect(days.some((day) => new Date(day.date + "T00:00:00.000Z").getUTCDay() === 0)).toBe(false);
    expect(days).toHaveLength(preview.readingDayCount);
    expect(chapterTotal(days)).toBe(preview.chapters!.total);
  });

  it.each([
    ["SEQUENTIAL", 3],
    ["CHRONOLOGICAL", 3],
    ["HISTORICAL", 3],
    ["PARALLEL", 3],
    ["MCHEYNE", 12]
  ] as const)("전체 범위 %s %d개월 방의 총 장수·하루 분량·종료일이 미리보기와 같고 빈 날이 없다", async (planType, durationMonths) => {
    const created = await createRoom(owner, { scope: "ALL", planType, durationMonths });
    const days = await planDays(owner, created.roomId);
    const preview = previewBiblePlan({ scope: "ALL", planType, durationMonths, excludeSunday: false, startDateKey: today, books })!;
    const perDay = days.map((day) => chapterTotal([day]));

    expect(chapterTotal(days)).toBe(preview.chapters!.total);
    expect(days).toHaveLength(preview.readingDayCount);
    expect(days[0].date).toBe(today);
    expect(days.at(-1)?.date).toBe(preview.endDateKey);
    expect(Math.max(...perDay)).toBe(preview.chapters!.maxPerDay);
    expect(Math.min(...perDay)).toBe(preview.chapters!.minPerDay);
    expect(Math.min(...perDay)).toBeGreaterThan(0);
    expect(created.planRowCount).toBe(days.reduce((sum, day) => sum + day.plans.length, 0));
  });

  it("연대기순은 책을 통째로, 역사순은 책을 나눠서 흐름대로 둔다", async () => {
    const flatten = (days: PlanDay[]) => days.flatMap((day) => day.plans.flatMap((plan) => Array.from({ length: plan.endChapter - plan.startChapter + 1 }, (_, index) => `${plan.bookCode}:${plan.startChapter + index}`)));

    const chronological = flatten(await planDays(owner, (await createRoom(owner, { scope: "ALL", planType: "CHRONOLOGICAL", durationMonths: 12 })).roomId));
    expect([...new Set(chronological.map((key) => key.split(":")[0]))].slice(0, 3)).toEqual(["GEN", "JOB", "EXO"]);
    expect(chronological.indexOf("JOB:1")).toBe(50);

    const historical = flatten(await planDays(owner, (await createRoom(owner, { scope: "ALL", planType: "역사순", durationMonths: 12 })).roomId));
    expect(historical).toHaveLength(1189);
    expect(new Set(historical).size).toBe(1189);
    expect(historical.slice(10, 13)).toEqual(["GEN:11", "JOB:1", "JOB:2"]);
    expect(historical.indexOf("GEN:12")).toBe(11 + 42);
    const order = ["2SA:12", "PSA:51", "2SA:13", "2KI:25", "LAM:1", "EZR:4", "HAG:1", "EZR:5", "MAL:4", "MAT:1", "ACT:14", "JAS:1", "GAL:1", "ACT:15", "REV:22"].map((key) => historical.indexOf(key));
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(await prisma.bibleRoom.count({ where: { planType: "HISTORICAL" } })).toBeGreaterThan(0);
  });

  it("병행은 구약과 신약을 끝까지 함께 나눠 읽는다", async () => {
    const days = await planDays(owner, (await createRoom(owner, { scope: "ALL", planType: "PARALLEL", durationMonths: 6 })).roomId);
    const newTestament = new Set(books.filter((book) => book.bookNumber >= 40).map((book) => book.bookCode));

    // 6개월이면 구약 5장 안팎 + 신약 1~2장. 날마다 구약을 먼저, 신약을 나중에 읽는다.
    expect(days[0].plans.map((plan) => [plan.bookCode, plan.startChapter, plan.endChapter])).toEqual([["GEN", 1, 5], ["MAT", 1, 1]]);
    for (const day of days) {
      const kinds = day.plans.map((plan) => newTestament.has(plan.bookCode));
      expect(kinds.includes(true) && kinds.includes(false), day.date).toBe(true);
      expect(kinds, day.date).toEqual([...kinds].sort((a, b) => Number(a) - Number(b)));
    }
    expect(days.at(-1)!.plans.map((plan) => plan.bookCode)).toEqual(expect.arrayContaining(["MAL", "REV"]));
  });

  it.each([
    [{ scope: "ALL", planType: "MCHEYNE", durationMonths: 3 }, "맥체인은 12개월로만 선택할 수 있습니다."],
    [{ scope: "OLD_TESTAMENT", planType: "MCHEYNE", durationMonths: 12 }, "맥체인은 통독 범위를 전체로만 선택할 수 있습니다."],
    [{ scope: "ALL", planType: "MCHEYNE", durationMonths: 12, excludeSunday: true }, "맥체인은 매일 읽는 방식이라 주일을 제외할 수 없습니다."],
    [{ scope: "NEW_TESTAMENT", planType: "PARALLEL", durationMonths: 3 }, "병행은 구약과 신약을 함께 읽는 방식이라 통독 범위를 전체로만 선택할 수 있습니다."],
    [{ scope: "NEW_TESTAMENT", planType: "SEQUENTIAL", durationMonths: 12 }, "선택한 기간이 길어 읽을 본문이 없는 날이 생깁니다. 통독 기간을 줄여주세요."],
    [{ scope: "NEW_TESTAMENT", planType: "HISTORICAL", durationMonths: 12, excludeSunday: true }, "선택한 기간이 길어 읽을 본문이 없는 날이 생깁니다. 통독 기간을 줄여주세요."]
  ])("만들 수 없는 조합 %j 은 400 이고 방이 남지 않는다", async (override, message) => {
    const response = await outsider.api.post<{ error: string }>("/api/bible-rooms", roomInput(override));
    expect(response.status).toBe(400);
    expect(response.body.error).toBe(message);
    expect(await prisma.bibleRoom.count({ where: { creatorUserId: outsider.user.id } })).toBe(0);
    expect(await prisma.bibleRoomMember.count({ where: { userId: outsider.user.id } })).toBe(0);
  });

  it("신약은 6개월까지 빈 날 없이 만들어진다", async () => {
    const days = await planDays(owner, (await createRoom(owner, { scope: "NEW_TESTAMENT", durationMonths: 6 })).roomId);
    const preview = previewBiblePlan({ scope: "NEW_TESTAMENT", planType: "SEQUENTIAL", durationMonths: 6, excludeSunday: false, startDateKey: today, books })!;
    expect(days).toHaveLength(preview.readingDayCount);
    expect(days.every((day) => day.plans.length > 0)).toBe(true);
  });
});

describe("맥체인 방", () => {
  let roomId: string;
  let days: PlanDay[];
  const label = (plan: PlanDay["plans"][number]) =>
    `${plan.bookCode} ${plan.startChapter}${plan.startVerse ? ":" + plan.startVerse : ""}-${plan.endChapter}${plan.endVerse ? ":" + plan.endVerse : ""}`;
  const reading = async (date: string) => (await owner.api.get<Reading>(`/api/bible-rooms/${roomId}/reading?date=${date}`)).body;

  beforeAll(async () => {
    roomId = (await createRoom(owner, { scope: "ALL", planType: "맥체인", durationMonths: 12 })).roomId;
    days = await planDays(owner, roomId);
  });

  it("읽기표대로 365일, 하루 네 곳을 표 순서대로 배정한다", async () => {
    expect(days).toHaveLength(365);
    expect(days[0].date).toBe(today);
    expect(days[0].plans.map(label)).toEqual(["GEN 1-1", "MAT 1-1", "EZR 1-1", "ACT 1-1"]);
    expect(days[8].plans.map(label)).toEqual(["GEN 9-10", "MAT 9-9", "EZR 9-9", "ACT 9-9"]);
    expect(days[364].plans.map(label)).toEqual(["2CH 36-36", "REV 22-22", "MAL 4-4", "JHN 21-21"]);
    expect(days[219].plans.map(label)).toEqual(["RUT 1-1", "ACT 26-26", "JER 36-36", "JER 45-45", "PSA 9-9"]);
  });

  it("본문 읽기 화면도 표 순서대로 장을 보여준다(정경 순서가 아니다)", async () => {
    const first = await reading(days[0].date);
    expect(first.chapters.map((chapter) => `${chapter.bookCode}:${chapter.chapter}`)).toEqual(["GEN:1", "MAT:1", "EZR:1", "ACT:1"]);
    const jeremiah = await reading(days[219].date);
    expect(jeremiah.chapters.map((chapter) => `${chapter.bookCode}:${chapter.chapter}`)).toEqual(["RUT:1", "ACT:26", "JER:36", "JER:45", "PSA:9"]);
  });

  it("장의 일부만 읽는 날은 그 절만 내려준다", async () => {
    // 59일째: 출 11:1-12:21, 60일째: 출 12:22-51
    expect(days[58].plans.map(label)).toEqual(["EXO 11:1-12:21", "LUK 14-14", "JOB 29-29", "1CO 15-15"]);
    expect(days[59].plans.map(label)[0]).toBe("EXO 12:22-12:51");

    const verses = async (date: string, bookCode: string, chapter: number) =>
      (await reading(date)).chapters.find((item) => item.bookCode === bookCode && item.chapter === chapter)?.verses.map((verse) => verse.verse);
    const all = (count: number, from = 1) => Array.from({ length: count - from + 1 }, (_, index) => from + index);

    expect(await verses(days[58].date, "EXO", 11)).toEqual(all(10));
    expect(await verses(days[58].date, "EXO", 12)).toEqual(all(21));
    expect(await verses(days[59].date, "EXO", 12)).toEqual(all(51, 22));
    // 173일째: 시 119:1-24, 179일째: 시 119:145-176, 131일째: 사 9:8-10:4
    expect(await verses(days[172].date, "PSA", 119)).toEqual(all(24));
    expect(await verses(days[178].date, "PSA", 119)).toEqual(all(176, 145));
    expect(await verses(days[130].date, "ISA", 9)).toEqual(all(21, 8));
    expect(await verses(days[130].date, "ISA", 10)).toEqual(all(4));
    // 장 전체를 읽는 날은 그대로 전부 내려준다.
    expect(await verses(days[0].date, "GEN", 1)).toEqual(all(31));
  });

  it("두 번 읽는 장의 묵상은 쓴 날과 가까운 날의 플랜으로 잡힌다", async () => {
    const matthewDays = days.filter((day) => day.plans.some((plan) => plan.bookCode === "MAT" && plan.startChapter <= 1 && plan.endChapter >= 1)).map((day) => day.date);
    expect(matthewDays).toHaveLength(2);
    expect(matthewDays[0]).toBe(today);

    const path = `/api/bible-rooms/${roomId}/reflections`;
    const created = await owner.api.post<{ reflectionId: string; reflection: Reflection }>(path, { bookCode: "MAT", chapter: 1, verses: [1, 2], content: "첫 번째 읽기" });
    expect(created.status).toBe(200);
    expect(created.body.reflection.planDate).toBe(today);

    const flags = async () => Object.fromEntries((await planDays(owner, roomId)).filter((day) => matthewDays.includes(day.date)).map((day) => [day.date, day.hasReflection]));
    expect(await flags()).toEqual({ [matthewDays[0]]: true, [matthewDays[1]]: false });

    // 두 번째로 읽는 날에 쓴 것으로 바꾸면 그 날의 나눔으로 잡힌다.
    await prisma.bibleReflection.update({ where: { id: created.body.reflectionId }, data: { createdAt: new Date(matthewDays[1] + "T03:00:00.000Z") } });
    expect(await flags()).toEqual({ [matthewDays[0]]: false, [matthewDays[1]]: true });
    const feed = await owner.api.get<{ reflections: Reflection[] }>(path);
    expect(feed.body.reflections.find((item) => item.id === created.body.reflectionId)?.planDate).toBe(matthewDays[1]);
  });
});

describe("성경방 목록·상세·검색", () => {
  it("내가 참여한 방 목록에 옵션과 인원 수가 나온다", async () => {
    const list = await member.api.get<{ rooms: Array<Record<string, unknown>> }>("/api/bible-rooms");
    expect(list.body.rooms.find((item) => item.id === room.roomId)).toMatchObject({
      title: room.title,
      scope: "NEW_TESTAMENT",
      durationMonths: 1,
      excludeSunday: false,
      planType: "SEQUENTIAL",
      creatorNickname: owner.nickname,
      memberCount: 2,
      role: "member"
    });
    expect((await outsider.api.get<{ rooms: Array<{ id: string }> }>("/api/bible-rooms")).body.rooms.some((item) => item.id === room.roomId)).toBe(false);
  });

  it("방 상세는 멤버만 볼 수 있고 비밀번호 해시는 내려주지 않는다", async () => {
    const detail = await member.api.get<{ room: Record<string, any> }>(`/api/bible-rooms/${room.roomId}`);
    expect(detail.status).toBe(200);
    expect(detail.body.room).toMatchObject({ id: room.roomId, title: room.title, currentUserRole: "member" });
    expect(detail.body.room.planRowCount).toBeGreaterThan(0);
    expect(detail.body.room.members.map((item: { user: { id: string } }) => item.user.id).sort()).toEqual([owner.user.id, member.user.id].sort());
    expect(detail.text).not.toContain("passwordHash");

    expect((await outsider.api.get(`/api/bible-rooms/${room.roomId}`)).status).toBe(403);
  });

  it("제목이나 방장 닉네임으로 검색된다", async () => {
    const byTitle = await outsider.api.get<{ rooms: Array<Record<string, unknown>> }>("/api/bible-rooms/search?q=" + encodeURIComponent(room.title));
    expect(byTitle.body.rooms).toEqual([expect.objectContaining({ id: room.roomId, isJoined: false, memberCount: 2, scope: "NEW_TESTAMENT" })]);
    expect(byTitle.text).not.toContain("passwordHash");

    const byNickname = await member.api.get<{ rooms: Array<{ id: string; isJoined: boolean }> }>(
      "/api/bible-rooms/search?q=" + encodeURIComponent(owner.nickname)
    );
    expect(byNickname.body.rooms.find((item) => item.id === room.roomId)?.isJoined).toBe(true);

    expect((await outsider.api.get("/api/bible-rooms/search?q=")).body).toEqual({ rooms: [] });
  });

  it("목록 화면과 방 화면이 열리고, 멤버가 아니면 입장 페이지로 보낸다", async () => {
    const list = await owner.api.get("/bible-room");
    expect(list.status).toBe(200);
    expect(list.text).toContain(room.title);

    const detail = await member.api.get("/bible-room/" + room.roomId);
    expect(detail.status).toBe(200);
    expect(detail.text).toContain(room.title);

    expect((await outsider.api.get("/bible-room/" + room.roomId)).location).toBe("/join/bible-room/" + room.roomId);
    expect((await outsider.api.get("/join/bible-room/" + room.roomId)).status).toBe(200);
    expect((await member.api.get("/join/bible-room/" + room.roomId)).location).toBe("/bible-room/" + room.roomId);
  });
});

describe("성경방 입장·나가기·내보내기", () => {
  it("비밀번호가 맞아야 입장되고, 다시 입장해도 중복되지 않는다", async () => {
    const joiner = await createUser();
    expect((await joiner.api.post("/api/bible-rooms/join", { password: room.password })).status).toBe(400);
    expect((await joiner.api.post("/api/bible-rooms/join", { roomId: "no-such-room", password: "x" })).status).toBe(404);
    expect((await joiner.api.post("/api/bible-rooms/join", { roomId: room.roomId, password: "wrong" })).status).toBe(401);
    expect(await prisma.bibleRoomMember.count({ where: { roomId: room.roomId, userId: joiner.user.id } })).toBe(0);

    expect((await joiner.api.post("/api/bible-rooms/join", { roomId: room.roomId, password: room.password })).status).toBe(200);
    expect((await joiner.api.post("/api/bible-rooms/join", { roomId: room.roomId })).status).toBe(200);
    expect(await prisma.bibleRoomMember.count({ where: { roomId: room.roomId, userId: joiner.user.id } })).toBe(1);
  });

  it("멤버는 나갈 수 있고 방장은 나갈 수 없다. 나간 뒤 다시 오려면 비밀번호가 필요하다", async () => {
    const created = await createRoom(owner);
    const leaver = await createUser();
    await leaver.api.post("/api/bible-rooms/join", { roomId: created.roomId, password: created.password });

    expect((await owner.api.post(`/api/bible-rooms/${created.roomId}/leave`)).status).toBe(400);
    expect((await outsider.api.post(`/api/bible-rooms/${created.roomId}/leave`)).status).toBe(403);
    expect((await leaver.api.post(`/api/bible-rooms/${created.roomId}/leave`)).status).toBe(200);

    expect((await leaver.api.get(`/api/bible-rooms/${created.roomId}/plans`)).status).toBe(403);
    expect((await leaver.api.post("/api/bible-rooms/join", { roomId: created.roomId })).status).toBe(401);
    expect((await leaver.api.post("/api/bible-rooms/join", { roomId: created.roomId, password: created.password })).status).toBe(200);
    expect((await leaver.api.get(`/api/bible-rooms/${created.roomId}/plans`)).status).toBe(200);
  });

  it("방장만 내보낼 수 있고, 내보내진 사람은 다시 들어올 수 없다", async () => {
    const created = await createRoom(owner);
    const [kicked, bystander] = await Promise.all([createUser(), createUser()]);
    await kicked.api.post("/api/bible-rooms/join", { roomId: created.roomId, password: created.password });
    await bystander.api.post("/api/bible-rooms/join", { roomId: created.roomId, password: created.password });
    const kickedMemberId = await memberIdOf(created.roomId, kicked);

    expect((await bystander.api.delete(`/api/bible-rooms/${created.roomId}/members/${kickedMemberId}`)).status).toBe(403);
    expect((await owner.api.delete(`/api/bible-rooms/${created.roomId}/members/${await memberIdOf(created.roomId, owner)}`)).status).toBe(400);
    expect((await owner.api.delete(`/api/bible-rooms/${created.roomId}/members/${kickedMemberId}`)).status).toBe(200);

    expect((await kicked.api.get(`/api/bible-rooms/${created.roomId}`)).status).toBe(403);
    const rejoin = await kicked.api.post("/api/bible-rooms/join", { roomId: created.roomId, password: created.password });
    expect(rejoin.status).toBe(403);
    expect(rejoin.body.error).toBe("내보내기된 성경방에는 다시 입장할 수 없습니다.");

    const detail = await owner.api.get<{ room: { members: Array<{ user: { id: string } }> } }>(`/api/bible-rooms/${created.roomId}`);
    expect(detail.body.room.members.some((item) => item.user.id === kicked.user.id)).toBe(false);
  });

  it("공유용 비밀번호 확인은 멤버가 맞는 비밀번호를 넣어야 통과한다", async () => {
    const path = `/api/bible-rooms/${room.roomId}/password`;
    expect((await member.api.post(path, { password: room.password })).status).toBe(200);
    expect((await member.api.post(path, { password: "wrong" })).status).toBe(401);
    expect((await member.api.post(path, {})).status).toBe(400);
    expect((await outsider.api.post(path, { password: room.password })).status).toBe(403);
  });
});

describe("오늘의 본문 읽기", () => {
  it("플랜이 있는 날은 장별 본문과 절을 돌려준다", async () => {
    const reading = await member.api.get<Reading>(`/api/bible-rooms/${room.roomId}/reading?date=${today}`);
    expect(reading.status).toBe(200);
    expect(reading.body.date).toBe(today);
    expect(reading.body.plans.length).toBeGreaterThan(0);

    const first = reading.body.chapters[0];
    expect(first).toMatchObject({ bookCode: "MAT", bookName: "마태복음", chapter: 1 });
    expect(first.verses[0]).toMatchObject({ verse: 1, reflectionCount: 0, myReflectionId: null });
    expect(JSON.stringify(first.verses[0].content)).toContain("예수 그리스도");
    expect(first.verses.map((verse) => verse.verse)).toEqual(first.verses.map((_, index) => index + 1));

    const days = await planDays(member, room.roomId);
    expect(reading.body.chapters).toHaveLength(chapterTotal([days[0]]));
  });

  it("플랜이 없는 날은 빈 결과, 날짜 형식이 틀리면 400, 멤버가 아니면 403", async () => {
    const empty = await member.api.get<Reading>(`/api/bible-rooms/${room.roomId}/reading?date=${kstDateKey(-30)}`);
    expect(empty.body).toEqual({ date: kstDateKey(-30), plans: [], chapters: [] });

    expect((await member.api.get(`/api/bible-rooms/${room.roomId}/reading`)).status).toBe(400);
    expect((await member.api.get(`/api/bible-rooms/${room.roomId}/reading?date=2027-02-31`)).status).toBe(400);
    expect((await outsider.api.get(`/api/bible-rooms/${room.roomId}/reading?date=${today}`)).status).toBe(403);
  });

  it("특정 장 본문을 따로 조회할 수 있다", async () => {
    const passage = await member.api.get<{ passage: { bookName: string; focusVerse: number | null; verses: unknown[] } }>(
      `/api/bible-rooms/${room.roomId}/verse?bookCode=JHN&chapter=3&verse=16`
    );
    expect(passage.status).toBe(200);
    expect(passage.body.passage).toMatchObject({ bookName: "요한복음", focusVerse: 16 });
    expect(passage.body.passage.verses).toHaveLength(36);

    expect((await member.api.get(`/api/bible-rooms/${room.roomId}/verse?bookCode=JHN`)).status).toBe(400);
    expect((await member.api.get(`/api/bible-rooms/${room.roomId}/verse?chapter=3`)).status).toBe(400);
    expect((await member.api.get(`/api/bible-rooms/${room.roomId}/verse?bookCode=JHN&chapter=0`)).status).toBe(400);
    expect((await member.api.get(`/api/bible-rooms/${room.roomId}/verse?bookCode=JHN&chapter=99`)).status).toBe(404);
    expect((await outsider.api.get(`/api/bible-rooms/${room.roomId}/verse?bookCode=JHN&chapter=3`)).status).toBe(403);
  });
});

describe("읽기 완료와 달성률", () => {
  it("읽기 완료 50% + 나눔 작성 50% 로 달성률을 계산한다", async () => {
    const created = await createRoom(owner);
    const reader = await createUser();
    await reader.api.post("/api/bible-rooms/join", { roomId: created.roomId, password: created.password });
    const progressPath = `/api/bible-rooms/${created.roomId}/progress`;
    const mine = (progress: Progress) => progress.members.find((item) => item.userId === reader.user.id)!;

    const before = await reader.api.get<{ progress: Progress }>(progressPath);
    expect(before.body.progress).toMatchObject({ currentPlanDays: 1, overallRate: 0 });
    expect(mine(before.body.progress)).toMatchObject({ completedCount: 0, reflectionCount: 0, totalCount: 1, rate: 0, nickname: reader.nickname });

    const completed = await reader.api.post<{ date: string; isCompleted: boolean; progress: Progress }>(progressPath, { date: today });
    expect(completed.body).toMatchObject({ date: today, isCompleted: true });
    expect(mine(completed.body.progress)).toMatchObject({ completedCount: 1, earnedPoints: 50, possiblePoints: 100, rate: 50 });
    // 두 명 중 한 명만 읽기 완료: 전체 200점 중 50점
    expect(completed.body.progress).toMatchObject({ earnedPoints: 50, possiblePoints: 200, overallRate: 25 });

    const verse = await firstVerseOfToday(reader, created.roomId);
    await reader.api.post(`/api/bible-rooms/${created.roomId}/reflections`, { ...verse, content: "오늘의 묵상" });

    const after = await reader.api.get<{ progress: Progress }>(progressPath);
    expect(mine(after.body.progress)).toMatchObject({ completedCount: 1, reflectionCount: 1, earnedPoints: 100, rate: 100 });

    const days = await planDays(reader, created.roomId);
    expect(days[0]).toMatchObject({ date: today, isCompleted: true, hasReflection: true });
    // 다른 멤버의 달력에는 내 완료·나눔이 표시되지 않는다.
    expect((await planDays(owner, created.roomId))[0]).toMatchObject({ isCompleted: false, hasReflection: false });
  });

  it("완료는 다시 누르면 취소되고, isCompleted 를 지정하면 그 값으로 고정된다", async () => {
    const created = await createRoom(owner);
    const path = `/api/bible-rooms/${created.roomId}/progress`;
    const post = (body: Record<string, unknown>) => owner.api.post<{ isCompleted: boolean }>(path, body);

    expect((await post({ date: today })).body.isCompleted).toBe(true);
    expect((await post({ date: today })).body.isCompleted).toBe(false);
    expect((await post({ date: today, isCompleted: true })).body.isCompleted).toBe(true);
    expect((await post({ date: today, isCompleted: true })).body.isCompleted).toBe(true);
    expect((await post({ date: today, isCompleted: false })).body.isCompleted).toBe(false);
    expect(await prisma.bibleProgress.count({ where: { roomId: created.roomId, userId: owner.user.id } })).toBe(1);
  });

  it("날짜 형식이 틀리면 400, 플랜이 없는 날은 404, 멤버가 아니면 403", async () => {
    const path = `/api/bible-rooms/${room.roomId}/progress`;
    expect((await member.api.post(path, {})).status).toBe(400);
    expect((await member.api.post(path, { date: "오늘" })).status).toBe(400);
    expect((await member.api.post(path, { date: kstDateKey(-30) })).status).toBe(404);
    expect((await outsider.api.post(path, { date: today })).status).toBe(403);
    expect((await outsider.api.get(path)).status).toBe(403);
  });

  it("아직 시작하지 않은 방은 진행할 날짜가 0일이고 달성률 0% 로 표시한다", async () => {
    const future = await createRoom(owner, { startDate: kstDateKey(30) });
    const response = await owner.api.get<{ progress: Progress }>(`/api/bible-rooms/${future.roomId}/progress`);

    expect(response.body.progress).toMatchObject({ currentPlanDays: 0, possiblePoints: 0, overallRate: 0 });
    expect(response.body.progress.totalPlanDays).toBeGreaterThan(0);
    expect(response.body.progress.members[0]).toMatchObject({ totalCount: 0, rate: 0 });
    // 시작 전에는 오늘 플랜이 없다.
    expect((await owner.api.post(`/api/bible-rooms/${future.roomId}/progress`, { date: today })).status).toBe(404);
    expect((await owner.api.get<Reading>(`/api/bible-rooms/${future.roomId}/reading?date=${today}`)).body.chapters).toEqual([]);
  });

  it("통독이 끝난 뒤에 들어온 사람은 채울 날이 0일이라 0% 로 표시한다", async () => {
    const finished = await createRoom(owner);
    await finishRoom(finished.roomId);
    const late = await createUser();
    await late.api.post("/api/bible-rooms/join", { roomId: finished.roomId, password: finished.password });

    const response = await late.api.get<{ progress: Progress }>(`/api/bible-rooms/${finished.roomId}/progress`);
    const mine = response.body.progress.members.find((item) => item.userId === late.user.id)!;
    expect(mine).toMatchObject({ totalCount: 0, completedCount: 0, reflectionCount: 0, possiblePoints: 0, rate: 0 });
    // 방 전체로도 채울 날이 없으므로 0% 다.
    expect(response.body.progress).toMatchObject({ possiblePoints: 0, overallRate: 0 });
  });
});

describe("묵상 나눔", () => {
  let reflectionRoom: { roomId: string; password: string };
  let verse: { bookCode: string; chapter: number; verse: number };
  let reflectionId: string;
  const reflectionsPath = () => `/api/bible-rooms/${reflectionRoom.roomId}/reflections`;

  beforeAll(async () => {
    reflectionRoom = await createRoom(owner);
    await member.api.post("/api/bible-rooms/join", { roomId: reflectionRoom.roomId, password: reflectionRoom.password });
    verse = await firstVerseOfToday(owner, reflectionRoom.roomId);
  });

  it("구절을 골라 묵상을 쓰면 본문·플랜 날짜와 함께 돌아온다", async () => {
    const created = await member.api.post<{ reflectionId: string; reflection: Reflection }>(reflectionsPath(), { ...verse, content: "  위로가 되는 말씀  " });
    expect(created.status).toBe(200);
    reflectionId = created.body.reflectionId;

    expect(created.body.reflection).toMatchObject({
      id: reflectionId,
      ...verse,
      bookName: "마태복음",
      planDate: today,
      content: "위로가 되는 말씀",
      userId: member.user.id,
      authorNickname: member.nickname,
      isMine: true,
      prayCount: 0,
      likeCount: 0,
      heartCount: 0
    });
    expect(created.body.reflection.verseContent).toBeTruthy();
  });

  it("나눔 피드에서 내 글 여부가 사람마다 다르게 나온다", async () => {
    const mine = await member.api.get<{ reflections: Reflection[]; nextCursor: string | null }>(reflectionsPath());
    expect(mine.body.reflections.find((item) => item.id === reflectionId)).toMatchObject({ isMine: true, planDate: today, content: "위로가 되는 말씀" });
    expect(mine.body.nextCursor).toBeNull();

    const others = await owner.api.get<{ reflections: Reflection[] }>(reflectionsPath());
    expect(others.body.reflections.find((item) => item.id === reflectionId)).toMatchObject({ isMine: false, authorNickname: member.nickname });
  });

  it("본문 읽기 화면의 해당 절에 나눔 개수와 내 나눔 ID가 표시된다", async () => {
    const find = (reading: Reading) =>
      reading.chapters.find((item) => item.bookCode === verse.bookCode && item.chapter === verse.chapter)!.verses.find((item) => item.verse === verse.verse)!;
    const path = `/api/bible-rooms/${reflectionRoom.roomId}/reading?date=${today}`;

    expect(find((await member.api.get<Reading>(path)).body)).toMatchObject({ reflectionCount: 1, myReflectionId: reflectionId });
    expect(find((await owner.api.get<Reading>(path)).body)).toMatchObject({ reflectionCount: 1, myReflectionId: null });
  });

  it("한 절만 고른 묵상은 verses 에 그 절 하나가 들어간다", async () => {
    const feed = await member.api.get<{ reflections: Reflection[] }>(reflectionsPath());
    const item = feed.body.reflections.find((reflection) => reflection.id === reflectionId)!;
    expect(item.verses).toEqual([verse.verse]);
    expect(item.verseContents.map((entry) => entry.verse)).toEqual([verse.verse]);
    expect((await prisma.bibleReflection.findUniqueOrThrow({ where: { id: reflectionId } })).verses).toEqual([verse.verse]);
  });

  it("한 장에서 여러 절을 골라 묵상을 쓰면 절 목록이 정리되어 저장되고, 고른 절마다 표시된다", async () => {
    const multiRoom = await createRoom(owner);
    await member.api.post("/api/bible-rooms/join", { roomId: multiRoom.roomId, password: multiRoom.password });
    const path = `/api/bible-rooms/${multiRoom.roomId}/reflections`;
    const base = { bookCode: verse.bookCode, chapter: verse.chapter };

    const created = await member.api.post<{ reflectionId: string; reflection: Reflection }>(path, { ...base, verses: [8, 2, 4, 3, 2], content: "여러 절 묵상" });
    expect(created.status).toBe(200);
    expect(created.body.reflection).toMatchObject({ ...base, verse: 2, verses: [2, 3, 4, 8], planDate: today, isMine: true });
    expect(created.body.reflection.verseContents.map((entry) => entry.verse)).toEqual([2, 3, 4, 8]);
    expect(created.body.reflection.verseContents.every((entry) => entry.content)).toBe(true);

    const stored = await prisma.bibleReflection.findUniqueOrThrow({ where: { id: created.body.reflectionId } });
    expect(stored).toMatchObject({ verse: 2, verses: [2, 3, 4, 8] });

    // 나눔 피드와 멤버별 내역에도 같은 절 목록이 나온다.
    const feed = await owner.api.get<{ reflections: Reflection[] }>(path);
    const inFeed = feed.body.reflections.find((item) => item.id === created.body.reflectionId)!;
    expect(inFeed.verses).toEqual([2, 3, 4, 8]);
    expect(inFeed.verseContents.map((entry) => entry.verse)).toEqual([2, 3, 4, 8]);
    const membership = await prisma.bibleRoomMember.findFirstOrThrow({ where: { roomId: multiRoom.roomId, userId: member.user.id } });
    const history = await owner.api.get<{ reflections: Reflection[] }>(`/api/bible-rooms/${multiRoom.roomId}/members/${membership.id}/reflections`);
    expect(history.body.reflections[0]).toMatchObject({ id: created.body.reflectionId, verses: [2, 3, 4, 8] });
    expect(history.body.reflections[0].verseContents.map((entry) => entry.verse)).toEqual([2, 3, 4, 8]);

    // 같은 장의 겹치는 절에 한 건 더 쓴다.
    const second = await owner.api.post<{ reflectionId: string }>(path, { ...base, verses: [4, 5], content: "겹치는 절" });
    expect(second.status).toBe(200);

    const readingPath = `/api/bible-rooms/${multiRoom.roomId}/reading?date=${today}`;
    const marks = async (user: TestUser) => {
      const chapter = (await user.api.get<Reading>(readingPath)).body.chapters.find((item) => item.bookCode === base.bookCode && item.chapter === base.chapter)!;
      return Object.fromEntries(chapter.verses.filter((item) => item.verse <= 9).map((item) => [item.verse, [item.reflectionCount, item.myReflectionId]]));
    };
    const mine = created.body.reflectionId;
    expect(await marks(member)).toEqual({
      1: [0, null], 2: [1, mine], 3: [1, mine], 4: [2, mine], 5: [1, null], 6: [0, null], 7: [0, null], 8: [1, mine], 9: [0, null]
    });
    expect((await marks(owner))[4]).toEqual([2, second.body.reflectionId]);

    // 여러 절을 골라도 나눔은 한 건으로 센다.
    const progress = await member.api.get<{ progress: Progress }>(`/api/bible-rooms/${multiRoom.roomId}/progress`);
    expect(progress.body.progress.members.find((item) => item.userId === member.user.id)).toMatchObject({ reflectionCount: 1 });
  });

  it.each([
    ["빈 목록", { verses: [] }, 400, "묵상할 구절을 선택해주세요."],
    ["숫자가 아닌 절", { verses: ["2"] }, 400, "묵상할 구절을 선택해주세요."],
    ["0절", { verses: [0, 1] }, 400, "묵상할 구절을 선택해주세요."],
    ["배열이 아닌 값", { verses: 3 }, 400, "묵상할 구절을 선택해주세요."],
    ["없는 절이 섞임", { verses: [1, 999] }, 404, "존재하지 않는 성경 구절입니다."]
  ])("여러 절 묵상 거부: %s", async (_name, override, status, error) => {
    const before = await prisma.bibleReflection.count({ where: { roomId: reflectionRoom.roomId } });
    const response = await member.api.post<{ error: string }>(reflectionsPath(), { ...verse, content: "묵상", ...override });
    expect(response.status).toBe(status);
    expect(response.body.error).toBe(error);
    expect(await prisma.bibleReflection.count({ where: { roomId: reflectionRoom.roomId } })).toBe(before);
  });

  it.each([
    ["빈 내용", { content: "  " }, 400, "묵상 내용을 입력해주세요."],
    ["2000자 초과", { content: "가".repeat(2001) }, 400, "묵상은 최대 2000글자까지 가능합니다."],
    ["구절 누락", { bookCode: undefined }, 400, "묵상할 구절을 선택해주세요."],
    ["장이 숫자가 아님", { chapter: "1" }, 400, "묵상할 구절을 선택해주세요."],
    ["없는 구절", { verse: 999 }, 404, "존재하지 않는 성경 구절입니다."],
    ["플랜 범위 밖(구약)", { bookCode: "GEN", chapter: 1, verse: 1 }, 400, "이 성경방의 통독 플랜에 포함되지 않은 구절입니다."]
  ])("%s 이면 거부한다", async (_label, override, status, message) => {
    const before = await prisma.bibleReflection.count({ where: { roomId: reflectionRoom.roomId } });
    const response = await member.api.post(reflectionsPath(), { ...verse, content: "묵상", ...override });
    expect(response.status).toBe(status);
    expect(response.body.error).toBe(message);
    expect(await prisma.bibleReflection.count({ where: { roomId: reflectionRoom.roomId } })).toBe(before);
  });

  it("멤버가 아니면 읽기·쓰기·수정·삭제·반응이 모두 403", async () => {
    const attempts = await Promise.all([
      outsider.api.get(reflectionsPath()),
      outsider.api.post(reflectionsPath(), { ...verse, content: "몰래" }),
      outsider.api.patch(`${reflectionsPath()}/${reflectionId}`, { content: "몰래 수정" }),
      outsider.api.delete(`${reflectionsPath()}/${reflectionId}`),
      outsider.api.post(`${reflectionsPath()}/${reflectionId}/reactions`, { type: "LIKE" })
    ]);
    expect(attempts.map((response) => response.status)).toEqual([403, 403, 403, 403, 403]);
  });

  it("반응(기도·좋아요·하트)은 종류별로 따로 켜고 끈다", async () => {
    const path = `${reflectionsPath()}/${reflectionId}/reactions`;

    expect((await owner.api.post(path, { type: "PRAY" })).body).toMatchObject({ prayCount: 1, isPrayedByMe: true, likeCount: 0, isLikedByMe: false });
    expect((await owner.api.post(path, { type: "LIKE" })).body).toMatchObject({ prayCount: 1, likeCount: 1, isLikedByMe: true });
    expect((await member.api.post(path, { type: "LIKE" })).body).toMatchObject({ likeCount: 2, isLikedByMe: true, isPrayedByMe: false });
    expect((await member.api.post(path, { type: "HEART" })).body).toMatchObject({ heartCount: 1, isHeartedByMe: true });

    const feed = await owner.api.get<{ reflections: Reflection[] }>(reflectionsPath());
    expect(feed.body.reflections.find((item) => item.id === reflectionId)).toMatchObject({
      prayCount: 1,
      likeCount: 2,
      heartCount: 1,
      isPrayedByMe: true,
      isLikedByMe: true,
      isHeartedByMe: false
    });

    expect((await owner.api.post(path, { type: "LIKE" })).body).toMatchObject({ likeCount: 1, isLikedByMe: false, isPrayedByMe: true });
  });

  it("지원하지 않는 반응은 400, 없는 나눔은 404", async () => {
    expect((await owner.api.post(`${reflectionsPath()}/${reflectionId}/reactions`, { type: "ANGRY" })).status).toBe(400);
    expect((await owner.api.post(`${reflectionsPath()}/${reflectionId}/reactions`, {})).status).toBe(400);
    expect((await owner.api.post(`${reflectionsPath()}/no-such-reflection/reactions`, { type: "LIKE" })).status).toBe(404);
  });

  it("멤버별 나눔 모아보기에 그 사람의 글과 반응 수가 나온다", async () => {
    const memberId = await memberIdOf(reflectionRoom.roomId, member);
    const list = await owner.api.get<{ reflections: Reflection[] }>(`/api/bible-rooms/${reflectionRoom.roomId}/members/${memberId}/reflections`);
    expect(list.status).toBe(200);
    expect(list.body.reflections).toEqual([
      expect.objectContaining({ id: reflectionId, authorNickname: member.nickname, isMine: false, prayCount: 1, likeCount: 1, heartCount: 1 })
    ]);

    const ownerMemberId = await memberIdOf(reflectionRoom.roomId, owner);
    expect((await member.api.get<{ reflections: Reflection[] }>(`/api/bible-rooms/${reflectionRoom.roomId}/members/${ownerMemberId}/reflections`)).body.reflections).toEqual([]);
    expect((await owner.api.get(`/api/bible-rooms/${reflectionRoom.roomId}/members/no-such-member/reflections`)).status).toBe(404);
    expect((await outsider.api.get(`/api/bible-rooms/${reflectionRoom.roomId}/members/${memberId}/reflections`)).status).toBe(403);
  });

  it("내 묵상만 수정할 수 있다", async () => {
    expect((await owner.api.patch(`${reflectionsPath()}/${reflectionId}`, { content: "방장이 고침" })).status).toBe(404);
    expect((await member.api.patch(`${reflectionsPath()}/${reflectionId}`, { content: "" })).status).toBe(400);
    expect((await member.api.patch(`${reflectionsPath()}/${reflectionId}`, { content: "고쳐 쓴 묵상" })).status).toBe(200);

    const feed = await owner.api.get<{ reflections: Reflection[] }>(reflectionsPath());
    expect(feed.body.reflections.find((item) => item.id === reflectionId)?.content).toBe("고쳐 쓴 묵상");
  });

  it("피드는 take 개씩 끊어 주고 cursor 로 이어 받는다", async () => {
    for (let index = 1; index <= 3; index += 1) {
      await owner.api.post(reflectionsPath(), { ...verse, content: `페이지 테스트 ${index}` });
    }
    const first = await owner.api.get<{ reflections: Reflection[]; nextCursor: string | null }>(reflectionsPath() + "?take=2");
    expect(first.body.reflections).toHaveLength(2);
    expect(first.body.nextCursor).not.toBeNull();

    const second = await owner.api.get<{ reflections: Reflection[]; nextCursor: string | null }>(reflectionsPath() + `?take=2&cursor=${first.body.nextCursor}`);
    expect(second.body.reflections).toHaveLength(2);
    expect(second.body.nextCursor).toBeNull();

    const ids = [...first.body.reflections, ...second.body.reflections].map((item) => item.id);
    expect(new Set(ids).size).toBe(4);
  });

  it("내 묵상만 삭제할 수 있고, 삭제하면 피드·절 표시·달성률에서 빠진다", async () => {
    expect((await owner.api.delete(`${reflectionsPath()}/${reflectionId}`)).status).toBe(404);
    expect((await member.api.delete(`${reflectionsPath()}/${reflectionId}`)).status).toBe(200);
    expect((await member.api.delete(`${reflectionsPath()}/${reflectionId}`)).status).toBe(404);

    const feed = await member.api.get<{ reflections: Reflection[] }>(reflectionsPath());
    expect(feed.body.reflections.some((item) => item.id === reflectionId)).toBe(false);
    expect((await planDays(member, reflectionRoom.roomId))[0].hasReflection).toBe(false);
    expect((await owner.api.post(`${reflectionsPath()}/${reflectionId}/reactions`, { type: "LIKE" })).status).toBe(404);

    expect((await prisma.bibleReflection.findUniqueOrThrow({ where: { id: reflectionId } })).deletedAt).not.toBeNull();
  });
});

describe("성경방 관리 (방장)", () => {
  it("방장만 제목·설명·비밀번호를 바꿀 수 있다", async () => {
    const created = await createRoom(owner, { password: "old-pass" });
    const joiner = await createUser();
    await joiner.api.post("/api/bible-rooms/join", { roomId: created.roomId, password: "old-pass" });

    expect((await joiner.api.patch(`/api/bible-rooms/${created.roomId}`, { title: "멤버가", description: "x" })).status).toBe(403);
    expect((await owner.api.patch(`/api/bible-rooms/${created.roomId}`, { title: "", description: "x" })).status).toBe(400);
    expect((await owner.api.patch(`/api/bible-rooms/${created.roomId}`, { title: "제목만" })).status).toBe(400);

    const nextTitle = unique("바뀐성경방");
    expect((await owner.api.patch(`/api/bible-rooms/${created.roomId}`, { title: nextTitle, description: "새 설명", password: "new-pass" })).status).toBe(200);
    expect(await prisma.bibleRoom.findUniqueOrThrow({ where: { id: created.roomId } })).toMatchObject({ title: nextTitle, description: "새 설명" });

    const newcomer = await createUser();
    expect((await newcomer.api.post("/api/bible-rooms/join", { roomId: created.roomId, password: "old-pass" })).status).toBe(401);
    expect((await newcomer.api.post("/api/bible-rooms/join", { roomId: created.roomId, password: "new-pass" })).status).toBe(200);
  });

  it("방 삭제는 방장이 방 이름을 정확히 입력해야 하고, 삭제 후에는 어디에서도 보이지 않는다", async () => {
    const created = await createRoom(owner);
    const joiner = await createUser();
    await joiner.api.post("/api/bible-rooms/join", { roomId: created.roomId, password: created.password });

    expect((await joiner.api.delete(`/api/bible-rooms/${created.roomId}`, { title: created.title })).status).toBe(403);
    expect((await owner.api.delete(`/api/bible-rooms/${created.roomId}`, { title: "다른 이름" })).status).toBe(400);
    expect((await owner.api.delete(`/api/bible-rooms/${created.roomId}`, { title: created.title })).status).toBe(200);

    expect((await joiner.api.get<{ rooms: Array<{ id: string }> }>("/api/bible-rooms")).body.rooms.some((item) => item.id === created.roomId)).toBe(false);
    expect((await joiner.api.get<{ rooms: unknown[] }>("/api/bible-rooms/search?q=" + encodeURIComponent(created.title))).body.rooms).toEqual([]);
    expect((await joiner.api.get(`/api/bible-rooms/${created.roomId}/plans`)).status).toBe(403);
    expect((await outsider.api.post("/api/bible-rooms/join", { roomId: created.roomId, password: created.password })).status).toBe(404);
    expect((await joiner.api.get("/bible-room/" + created.roomId)).status).toBe(404);
    expect((await prisma.bibleRoom.findUniqueOrThrow({ where: { id: created.roomId } })).deletedAt).not.toBeNull();
  });
});

describe("비로그인", () => {
  it("성경방 API는 모두 로그인으로 보낸다", async () => {
    for (const response of [
      await anon.get(`/api/bible-rooms/${room.roomId}`),
      await anon.get(`/api/bible-rooms/${room.roomId}/plans`),
      await anon.get(`/api/bible-rooms/${room.roomId}/reading?date=${today}`),
      await anon.post(`/api/bible-rooms/${room.roomId}/progress`, { date: today }),
      await anon.post(`/api/bible-rooms/${room.roomId}/reflections`, { bookCode: "MAT", chapter: 1, verse: 1, content: "x" }),
      await anon.post("/api/bible-rooms/join", { roomId: room.roomId, password: room.password })
    ]) {
      expect(response.location).toBe("/login");
    }
  });
});
