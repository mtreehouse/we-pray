import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { anon, createUser, prisma, type TestUser } from "../helpers/integration";

type Card = {
  id: string;
  bookCode: string;
  bookName: string;
  chapter: number;
  startVerse: number;
  endVerse: number;
  label: string;
  translationCode: string;
  translationLabel: string;
  verses: Array<{ verse: number; text: string }>;
  progress: { mastery: string; progressPercent: number; lastReviewedAt: string | null };
};

type CardPage = { cards: Card[]; nextCursor: string | null; pageSize: number; translationCode: string };

let user: TestUser;
let other: TestUser;
let licensed: TestUser;

const refs = (bookCode: string, chapter: number, verses: number[]) => verses.map((verse) => ({ bookCode, chapter, verse }));
const cards = (who: TestUser, query = "") => who.api.get<CardPage>("/api/verse-room/cards" + query);

beforeAll(async () => {
  [user, other, licensed] = await Promise.all([createUser(), createUser(), createUser({ bibleCopyrightAllowed: true })]);
  // 다른 테스트가 번역본 노출 설정을 바꿔 두었더라도 기본 상태에서 시작한다.
  await prisma.bibleTranslationSetting.deleteMany();
});

afterAll(async () => {
  await prisma.bibleTranslationSetting.deleteMany();
  await prisma.$disconnect();
});

describe("본문 조회 GET /api/verse-room/verses", () => {
  it("로그인하지 않아도 본문을 볼 수 있다", async () => {
    const response = await anon.get<{ book: Record<string, unknown>; translationCode: string; verses: Array<{ verse: number; text: string }> }>(
      "/api/verse-room/verses?bookCode=PSA&chapter=23"
    );
    expect(response.status).toBe(200);
    expect(response.body.book).toMatchObject({ bookCode: "PSA", bookName: "시편", chapter: 23 });
    expect(response.body.translationCode).toBe("ko_krv");
    expect(response.body.verses).toHaveLength(6);
    expect(response.body.verses[0].text).toContain("여호와는 나의 목자시니");
  });

  it("선택한 번역본에 없는 절은 빼고, 한 번역본만 묶인 절은 그 번역본에서만 범위로 표기한다", async () => {
    // 실제 본문과 무관한 가짜 책을 넣어 구조만 확인한다.
    const book = { bookNumber: 99, bookCode: "ZZT", bookName: "테스트서", chapter: 1 };
    await prisma.bibleVerse.deleteMany({ where: { bookCode: "ZZT" } });
    await prisma.bibleVerse.createMany({
      data: [
        { ...book, verse: 1, content: { ko_krv: "한글 1과 2", ko_nkrv: "개정 1", verse_labels: { ko_krv: "1-2" } } },
        { ...book, verse: 2, content: { ko_nkrv: "개정 2" } },
        { ...book, verse: 3, content: { ko_krv: "한글 3", ko_nkrv: "개정 3" } },
        { ...book, verse: 4, content: { ko_krv: "한글 4" } }
      ]
    });

    try {
      type Verses = { translationCode: string; verses: Array<{ verse: number; label: string; text: string }> };
      const krv = await user.api.get<Verses>("/api/verse-room/verses?bookCode=ZZT&chapter=1");
      expect(krv.body.translationCode).toBe("ko_krv");
      expect(krv.body.verses.map((verse) => [verse.label, verse.text])).toEqual([["1-2", "한글 1과 2"], ["3", "한글 3"], ["4", "한글 4"]]);

      const nkrv = await licensed.api.get<Verses>("/api/verse-room/verses?bookCode=ZZT&chapter=1&translation=ko_nkrv");
      expect(nkrv.body.translationCode).toBe("ko_nkrv");
      expect(nkrv.body.verses.map((verse) => [verse.label, verse.text])).toEqual([["1", "개정 1"], ["2", "개정 2"], ["3", "개정 3"]]);

      // 카드도 그 번역본에 있는 절만 담는다.
      const created = await user.api.post("/api/verse-room/cards", { refs: refs("ZZT", 1, [1, 2, 3]) });
      expect(created.status).toBeLessThan(300);
      const mine = (await cards(user, "?filter=all")).body.cards.find((card) => card.bookCode === "ZZT");
      expect(mine?.verses).toEqual([{ verse: 1, text: "한글 1과 2" }, { verse: 3, text: "한글 3" }]);
    } finally {
      await prisma.bibleMemoryCard.deleteMany({ where: { bookCode: "ZZT" } });
      await prisma.bibleVerse.deleteMany({ where: { bookCode: "ZZT" } });
    }
  });

  it("권과 장이 없거나 잘못되면 400, 없는 장이면 404", async () => {
    expect((await anon.get("/api/verse-room/verses")).status).toBe(400);
    expect((await anon.get("/api/verse-room/verses?bookCode=PSA")).status).toBe(400);
    expect((await anon.get("/api/verse-room/verses?bookCode=PSA&chapter=0")).status).toBe(400);
    expect((await anon.get("/api/verse-room/verses?bookCode=PSA&chapter=1.5")).status).toBe(400);
    expect((await anon.get("/api/verse-room/verses?bookCode=PSA&chapter=151")).status).toBe(404);
    expect((await anon.get("/api/verse-room/verses?bookCode=XXX&chapter=1")).status).toBe(404);
  });

  it("저작권이 필요한 개역개정은 허용된 사용자에게만 내려준다", async () => {
    const path = "/api/verse-room/verses?bookCode=JHN&chapter=3&translation=ko_nkrv";

    expect((await anon.get<{ translationCode: string }>(path)).body.translationCode).toBe("ko_krv");
    expect((await user.api.get<{ translationCode: string }>(path)).body.translationCode).toBe("ko_krv");
    expect((await licensed.api.get<{ translationCode: string }>(path)).body.translationCode).toBe("ko_nkrv");
  });

  it("모르는 번역본을 요청하면 개역한글로 준다", async () => {
    const response = await licensed.api.get<{ translationCode: string }>("/api/verse-room/verses?bookCode=JHN&chapter=3&translation=en_kjv");
    expect(response.body.translationCode).toBe("ko_krv");
  });
});

describe("번역본 설정 /api/verse-room/settings", () => {
  it("비로그인이면 401", async () => {
    expect((await anon.get("/api/verse-room/settings")).status).toBe(401);
    expect((await anon.put("/api/verse-room/settings", { translationCode: "ko_krv" })).status).toBe(401);
  });

  it("기본값은 개역한글이고 선택 가능한 번역본 목록이 함께 온다", async () => {
    const response = await user.api.get<{ translationCode: string; translationLabel: string; translations: Array<{ code: string }> }>("/api/verse-room/settings");
    expect(response.body).toMatchObject({ translationCode: "ko_krv", translationLabel: "개역한글" });
    expect(response.body.translations.map((item) => item.code)).toEqual(["ko_krv", "ko_nkrv"]);
  });

  it("저작권 허용이 없는 사용자는 개역개정을 고를 수 없다", async () => {
    const response = await user.api.put("/api/verse-room/settings", { translationCode: "ko_nkrv" });
    expect(response.status).toBe(403);
    expect(response.body.error).toBe("개역개정은 저작권 허용 후 선택할 수 있습니다.");
    expect((await user.api.get<{ translationCode: string }>("/api/verse-room/settings")).body.translationCode).toBe("ko_krv");
  });

  it("허용된 사용자는 개역개정으로 바꿀 수 있고 카드 본문에도 반영된다", async () => {
    const changed = await licensed.api.put("/api/verse-room/settings", { translationCode: "ko_nkrv" });
    expect(changed.status).toBe(200);
    expect(changed.body).toEqual({ translationCode: "ko_nkrv", translationLabel: "개역개정" });

    await licensed.api.post("/api/verse-room/cards", { refs: refs("JHN", 3, [16]) });
    const page = await cards(licensed);
    expect(page.body.translationCode).toBe("ko_nkrv");
    expect(page.body.cards[0]).toMatchObject({ translationCode: "ko_nkrv", translationLabel: "개역개정" });
  });

  it("허용이 회수되면 저장된 설정이 개역개정이어도 개역한글로 보여준다", async () => {
    await prisma.user.update({ where: { id: licensed.user.id }, data: { bibleCopyrightAllowed: false } });
    expect((await licensed.api.get<{ translationCode: string }>("/api/verse-room/settings")).body.translationCode).toBe("ko_krv");
    expect((await cards(licensed)).body.cards[0].translationCode).toBe("ko_krv");
    await prisma.user.update({ where: { id: licensed.user.id }, data: { bibleCopyrightAllowed: true } });
  });

  it("지원하지 않는 번역본은 400", async () => {
    expect((await user.api.put("/api/verse-room/settings", { translationCode: "en_kjv" })).status).toBe(400);
    expect((await user.api.put("/api/verse-room/settings", {})).status).toBe(400);
    expect((await user.api.put("/api/verse-room/settings", "not json")).status).toBe(400);
  });
});

describe("말씀카드 만들기 POST /api/verse-room/cards", () => {
  it("비로그인·닉네임 없는 사용자는 401", async () => {
    const noNickname = await createUser({ nickname: null });
    expect((await anon.post("/api/verse-room/cards", { refs: refs("JHN", 3, [16]) })).status).toBe(401);
    expect((await noNickname.api.post("/api/verse-room/cards", { refs: refs("JHN", 3, [16]) })).status).toBe(401);
    expect((await anon.get("/api/verse-room/cards")).status).toBe(401);
  });

  it("연속된 절은 한 장의 카드로, 떨어진 절은 따로 만든다", async () => {
    const maker = await createUser();
    const response = await maker.api.post<{ ok: boolean; createdGroups: number }>("/api/verse-room/cards", {
      refs: [...refs("PSA", 23, [1, 2, 3, 6]), ...refs("JHN", 3, [16])]
    });
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ ok: true, createdGroups: 3 });

    const page = await cards(maker);
    expect(page.body.cards.map((card) => card.label).sort()).toEqual(["시편 23:1-3", "시편 23:6", "요한복음 3:16"].sort());

    const psalm = page.body.cards.find((card) => card.label === "시편 23:1-3")!;
    expect(psalm).toMatchObject({ bookCode: "PSA", chapter: 23, startVerse: 1, endVerse: 3, translationCode: "ko_krv" });
    expect(psalm.verses.map((verse) => verse.verse)).toEqual([1, 2, 3]);
    expect(psalm.verses[0].text).toContain("여호와는 나의 목자시니");
    expect(psalm.progress).toEqual({ mastery: "DIFFICULT", progressPercent: 0, lastReviewedAt: null });
  });

  it("같은 구절을 다시 추가해도 카드가 늘지 않고 진행 상태도 유지된다", async () => {
    const maker = await createUser();
    await maker.api.post("/api/verse-room/cards", { refs: refs("ROM", 8, [28]) });
    const card = (await cards(maker)).body.cards[0];
    await maker.api.patch(`/api/verse-room/cards/${card.id}/progress`, { mastery: "ALMOST" });

    expect((await maker.api.post("/api/verse-room/cards", { refs: refs("ROM", 8, [28, 28]) })).status).toBe(200);

    const page = await cards(maker, "?filter=all");
    expect(page.body.cards).toHaveLength(1);
    expect(page.body.cards[0].progress.mastery).toBe("ALMOST");
  });

  it.each([
    ["refs 없음", {}],
    ["빈 배열", { refs: [] }],
    ["배열이 아님", { refs: "JHN 3:16" }],
    ["형식이 틀린 항목뿐", { refs: [null, "x", { bookCode: "", chapter: 1, verse: 1 }, { bookCode: "JHN", chapter: 0, verse: 1 }] }]
  ])("%s 이면 400", async (_label, body) => {
    const response = await user.api.post("/api/verse-room/cards", body);
    expect(response.status).toBe(400);
    expect(response.body.error).toBe("추가할 말씀을 선택해주세요.");
  });

  it("없는 구절이 하나라도 섞이면 전체를 거부한다", async () => {
    const maker = await createUser();
    const response = await maker.api.post("/api/verse-room/cards", { refs: [...refs("JHN", 3, [16]), ...refs("JHN", 3, [999])] });
    expect(response.status).toBe(400);
    expect(response.body.error).toBe("선택한 말씀 중 찾을 수 없는 구절이 있습니다.");
    expect((await cards(maker, "?filter=all")).body.cards).toEqual([]);
  });
});

describe("말씀카드 목록·암송 상태", () => {
  let owner: TestUser;
  let cardIds: Record<string, string>;

  beforeAll(async () => {
    owner = await createUser();
    await owner.api.post("/api/verse-room/cards", { refs: [...refs("GEN", 1, [1]), ...refs("PSA", 1, [1]), ...refs("JHN", 1, [1])] });
    const page = await cards(owner, "?filter=all");
    cardIds = Object.fromEntries(page.body.cards.map((card) => [card.bookCode, card.id]));
  });

  it("암송 상태를 바꾸면 진행률과 복습 시각이 기록된다", async () => {
    const path = (code: string) => `/api/verse-room/cards/${cardIds[code]}/progress`;

    const almost = await owner.api.patch<{ progress: Card["progress"] }>(path("PSA"), { mastery: "ALMOST" });
    expect(almost.status).toBe(200);
    expect(almost.body.progress).toMatchObject({ mastery: "ALMOST", progressPercent: 70 });
    expect(almost.body.progress.lastReviewedAt).not.toBeNull();

    expect((await owner.api.patch<{ progress: Card["progress"] }>(path("JHN"), { mastery: "MEMORIZED" })).body.progress).toMatchObject({
      mastery: "MEMORIZED",
      progressPercent: 100
    });
    expect((await owner.api.patch<{ progress: Card["progress"] }>(path("GEN"), { mastery: "DIFFICULT" })).body.progress.progressPercent).toBe(25);
  });

  it("잘못된 상태 값은 400, 남의 카드·없는 카드는 404", async () => {
    expect((await owner.api.patch(`/api/verse-room/cards/${cardIds.GEN}/progress`, { mastery: "PERFECT" })).status).toBe(400);
    expect((await owner.api.patch(`/api/verse-room/cards/${cardIds.GEN}/progress`, {})).status).toBe(400);
    expect((await other.api.patch(`/api/verse-room/cards/${cardIds.GEN}/progress`, { mastery: "MEMORIZED" })).status).toBe(404);
    expect((await owner.api.patch("/api/verse-room/cards/no-such-card/progress", { mastery: "MEMORIZED" })).status).toBe(404);
    expect((await anon.patch(`/api/verse-room/cards/${cardIds.GEN}/progress`, { mastery: "MEMORIZED" })).status).toBe(401);

    const untouched = await prisma.bibleMemoryProgress.findUniqueOrThrow({ where: { cardId: cardIds.GEN } });
    expect(untouched.mastery).toBe("DIFFICULT");
  });

  it("기본 목록은 미완료 카드만, 필터로 완료·전체를 볼 수 있다", async () => {
    const codes = async (query: string) => (await cards(owner, query)).body.cards.map((card) => card.bookCode).sort();

    expect(await codes("")).toEqual(["GEN", "PSA"]);
    expect(await codes("?filter=incomplete")).toEqual(["GEN", "PSA"]);
    expect(await codes("?filter=completed")).toEqual(["JHN"]);
    expect(await codes("?filter=all")).toEqual(["GEN", "JHN", "PSA"]);
    expect(await codes("?filter=unknown")).toEqual(["GEN", "PSA"]);
  });

  it("다른 사용자의 카드는 목록에 섞이지 않는다", async () => {
    expect((await cards(other, "?filter=all")).body.cards.some((card) => Object.values(cardIds).includes(card.id))).toBe(false);
  });

  it("카드 상세 화면은 주인만 볼 수 있다", async () => {
    expect((await owner.api.get("/verse-room/" + cardIds.JHN)).status).toBe(200);
    expect((await other.api.get("/verse-room/" + cardIds.JHN)).status).toBe(404);
  });

  it("전체 초기화는 내 카드의 진행 상태만 되돌린다", async () => {
    await other.api.post("/api/verse-room/cards", { refs: refs("ROM", 12, [1]) });
    const otherCard = (await cards(other, "?filter=all")).body.cards.find((card) => card.bookCode === "ROM")!;
    await other.api.patch(`/api/verse-room/cards/${otherCard.id}/progress`, { mastery: "MEMORIZED" });

    const reset = await owner.api.patch<{ ok: boolean; resetCount: number }>("/api/verse-room/cards");
    expect(reset.body).toEqual({ ok: true, resetCount: 3 });

    const mine = (await cards(owner, "?filter=all")).body.cards;
    expect(mine.every((card) => card.progress.mastery === "DIFFICULT" && card.progress.progressPercent === 0 && card.progress.lastReviewedAt === null)).toBe(true);
    expect((await cards(other, "?filter=completed")).body.cards.map((card) => card.id)).toEqual([otherCard.id]);
  });

  it("카드는 주인만 삭제할 수 있다", async () => {
    expect((await other.api.delete(`/api/verse-room/cards/${cardIds.GEN}`)).status).toBe(404);
    expect((await anon.delete(`/api/verse-room/cards/${cardIds.GEN}`)).status).toBe(401);
    expect((await owner.api.delete(`/api/verse-room/cards/${cardIds.GEN}`)).status).toBe(200);
    expect((await owner.api.delete(`/api/verse-room/cards/${cardIds.GEN}`)).status).toBe(404);

    expect((await cards(owner, "?filter=all")).body.cards.map((card) => card.bookCode).sort()).toEqual(["JHN", "PSA"]);
    // 카드와 함께 진행 기록도 지워진다.
    expect(await prisma.bibleMemoryProgress.count({ where: { cardId: cardIds.GEN } })).toBe(0);
  });

  it("전체 삭제는 내 카드만 지운다", async () => {
    expect((await owner.api.delete("/api/verse-room/cards")).body).toEqual({ ok: true });
    expect((await cards(owner, "?filter=all")).body.cards).toEqual([]);
    expect((await cards(other, "?filter=all")).body.cards.length).toBeGreaterThan(0);
  });
});

describe("말씀카드 페이지 나누기", () => {
  it("50장씩 최신순으로 주고 cursor 로 다음 장을 이어 받는다", async () => {
    const collector = await createUser();
    const base = Date.now();
    await prisma.bibleMemoryCard.createMany({
      data: Array.from({ length: 55 }, (_, index) => ({
        userId: collector.user.id,
        bookCode: "PSA",
        bookName: "시편",
        chapter: 119,
        startVerse: index + 1,
        endVerse: index + 1,
        createdAt: new Date(base - index * 1000)
      }))
    });

    const first = await cards(collector);
    expect(first.body.pageSize).toBe(50);
    expect(first.body.cards).toHaveLength(50);
    expect(first.body.cards[0].label).toBe("시편 119:1");
    expect(first.body.nextCursor).toBe(first.body.cards[49].id);

    const second = await cards(collector, "?cursor=" + first.body.nextCursor);
    expect(second.body.cards.map((card) => card.startVerse)).toEqual([51, 52, 53, 54, 55]);
    expect(second.body.nextCursor).toBeNull();
  });
});

describe("성경 암송 화면", () => {
  it("비로그인도 열리고, 로그인하면 내 카드가 보인다", async () => {
    expect((await anon.get("/verse-room")).status).toBe(200);

    const viewer = await createUser();
    await viewer.api.post("/api/verse-room/cards", { refs: refs("PHP", 4, [13]) });
    const page = await viewer.api.get("/verse-room");
    expect(page.status).toBe(200);
    expect(page.text).toContain("빌립보서 4:13");
  });
});
