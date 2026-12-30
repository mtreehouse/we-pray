import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { anon, createUser, prisma, unique, type TestUser } from "../helpers/integration";

type FeedbackRow = {
  id: string;
  feedbackNumber: number;
  title: string;
  content: string;
  replyEmail: string | null;
  status: string;
  adminMemo: string | null;
  emailSentAt: string | null;
  emailError: string | null;
  closedAt: string | null;
  userNickname: string | null;
  userProvider: string;
};

type News = { id: string; title: string; content: string; imageUrl: string | null; authorNickname?: string | null; createdAt: string };

type AdminRoom = {
  kind: "pray" | "bible";
  id: string;
  title: string;
  creatorNickname: string | null;
  memberCount: number;
  activeMemberCount: number;
  contentCount: number;
  members: Array<{ userId: string; nickname: string | null; role: string; status: string }>;
  bibleInfo?: { scope: string; durationMonths: number; planType: string; planCount: number };
};

let admin: TestUser;
let user: TestUser;

beforeAll(async () => {
  [admin, user] = await Promise.all([createUser({ role: "admin" }), createUser()]);
  await prisma.bibleTranslationSetting.deleteMany();
});

afterAll(async () => {
  await prisma.bibleTranslationSetting.deleteMany();
  await prisma.$disconnect();
});

describe("문의 접수 POST /api/feedbacks", () => {
  it("비로그인이면 401", async () => {
    const response = await anon.post("/api/feedbacks", { title: "제목", content: "내용" });
    expect(response.status).toBe(401);
    expect(response.body.error).toBe("로그인 후 문의를 작성할 수 있습니다.");
  });

  it("문의를 저장한다. 메일 설정이 없으면 접수는 성공하고 발송 실패 사유를 기록한다", async () => {
    const title = unique("문의 ");
    const response = await user.api.post<{ ok: boolean; feedbackId: string; mailSent: boolean }>("/api/feedbacks", {
      title: `  ${title}  `,
      content: "  기도방에서 오류가 납니다.  ",
      replyEmail: " reply@example.com "
    });
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ ok: true, mailSent: false });

    const saved = await prisma.feedback.findUniqueOrThrow({ where: { id: response.body.feedbackId } });
    expect(saved).toMatchObject({
      userId: user.user.id,
      title,
      content: "기도방에서 오류가 납니다.",
      replyEmail: "reply@example.com",
      status: "NEW",
      emailSentAt: null,
      emailError: "RESEND_API_KEY is not configured."
    });
    expect(saved.feedbackNumber).toBeGreaterThan(0);
  });

  it("회신 이메일은 선택 사항이고, 닉네임을 정하지 않은 사용자도 문의할 수 있다", async () => {
    const noNickname = await createUser({ nickname: null });
    const response = await noNickname.api.post<{ feedbackId: string }>("/api/feedbacks", { title: "닉네임 설정이 안 돼요", content: "도와주세요" });
    expect(response.status).toBe(200);
    expect((await prisma.feedback.findUniqueOrThrow({ where: { id: response.body.feedbackId } })).replyEmail).toBeNull();
  });

  it.each([
    [{ content: "내용" }, "문의 제목을 입력해주세요."],
    [{ title: "   ", content: "내용" }, "문의 제목을 입력해주세요."],
    [{ title: 123, content: "내용" }, "문의 제목을 입력해주세요."],
    [{ title: "가".repeat(81), content: "내용" }, "문의 제목은 80자 이하로 입력해주세요."],
    [{ title: "제목" }, "문의 내용을 입력해주세요."],
    [{ title: "제목", content: "가".repeat(2001) }, "문의 내용은 2000자 이하로 입력해주세요."],
    [{ title: "제목", content: "내용", replyEmail: "not-an-email" }, "회신 이메일 형식을 확인해주세요."],
    [{ title: "제목", content: "내용", replyEmail: "a@b" }, "회신 이메일 형식을 확인해주세요."],
    [{ title: "제목", content: "내용", replyEmail: "a".repeat(120) + "@example.com" }, "회신 이메일 형식을 확인해주세요."]
  ])("잘못된 입력 %j 은 400 이고 저장하지 않는다", async (body, message) => {
    const writer = await createUser();
    const response = await writer.api.post("/api/feedbacks", body);
    expect(response.status).toBe(400);
    expect(response.body.error).toBe(message);
    expect(await prisma.feedback.count({ where: { userId: writer.user.id } })).toBe(0);
  });

  it("본문이 JSON 이 아니면 400", async () => {
    expect((await user.api.post("/api/feedbacks", "not json")).status).toBe(400);
  });
});

describe("관리자 문의 관리", () => {
  let writer: TestUser;
  let feedbackId: string;
  let feedbackNumber: number;
  const title = unique("관리문의 ");
  const list = (query: string) => admin.api.get<{ feedbacks: FeedbackRow[]; nextCursor: string | null }>("/api/admin/feedbacks" + query);
  const has = async (query: string) => (await list(query)).body.feedbacks.some((item) => item.id === feedbackId);

  beforeAll(async () => {
    writer = await createUser({ provider: "kakao" });
    const created = await writer.api.post<{ feedbackId: string }>("/api/feedbacks", { title, content: "관리자 확인 부탁드립니다", replyEmail: "writer@example.com" });
    feedbackId = created.body.feedbackId;
    feedbackNumber = (await prisma.feedback.findUniqueOrThrow({ where: { id: feedbackId } })).feedbackNumber;
  });

  it("접수된 문의가 작성자 정보와 함께 목록에 나온다", async () => {
    const response = await list("?q=" + encodeURIComponent(title));
    expect(response.status).toBe(200);
    expect(response.body.feedbacks).toEqual([
      expect.objectContaining({
        id: feedbackId,
        feedbackNumber,
        title,
        content: "관리자 확인 부탁드립니다",
        replyEmail: "writer@example.com",
        status: "NEW",
        userNickname: writer.nickname,
        userProvider: "kakao",
        emailSentAt: null,
        closedAt: null
      })
    ]);
  });

  it("문의 번호(FB0001, #fb1, 1)·닉네임·이메일·내용으로 검색된다", async () => {
    const padded = "FB" + String(feedbackNumber).padStart(4, "0");
    expect(await has("?q=" + padded)).toBe(true);
    expect(await has("?q=" + encodeURIComponent("#" + padded.toLowerCase()))).toBe(true);
    expect(await has("?q=" + feedbackNumber)).toBe(true);
    expect(await has("?q=" + encodeURIComponent(writer.nickname))).toBe(true);
    expect(await has("?q=writer@example.com")).toBe(true);
    expect(await has("?q=" + encodeURIComponent("관리자 확인 부탁"))).toBe(true);
    expect(await has("?q=" + encodeURIComponent(unique("없는검색어")))).toBe(false);
  });

  it("관리자 메모를 저장하고, 빈 메모는 지운다", async () => {
    const path = "/api/admin/feedbacks/" + feedbackId;
    expect((await admin.api.patch<{ feedback: { adminMemo: string } }>(path, { adminMemo: "  확인 중  " })).body.feedback.adminMemo).toBe("확인 중");
    expect((await list("?q=" + encodeURIComponent(title))).body.feedbacks[0].adminMemo).toBe("확인 중");
    expect((await admin.api.patch<{ feedback: { adminMemo: string | null } }>(path, { adminMemo: "   " })).body.feedback.adminMemo).toBeNull();
    expect((await admin.api.patch(path, { adminMemo: 123 })).status).toBe(400);
  });

  it("종료하면 진행 중 목록에서 빠지고 종료 목록에 나오며, 종료 취소하면 되돌아온다", async () => {
    const path = "/api/admin/feedbacks/" + feedbackId;
    const q = "q=" + encodeURIComponent(title);

    const closed = await admin.api.patch<{ feedback: { status: string; closedAt: string | null } }>(path, { status: "CLOSED" });
    expect(closed.body.feedback.status).toBe("CLOSED");
    expect(closed.body.feedback.closedAt).not.toBeNull();

    expect(await has("?" + q)).toBe(false);
    expect(await has("?filter=open&" + q)).toBe(false);
    expect(await has("?filter=closed&" + q)).toBe(true);
    expect(await has("?filter=all&" + q)).toBe(true);

    const reopened = await admin.api.patch<{ feedback: { status: string; closedAt: string | null } }>(path, { status: "NEW" });
    expect(reopened.body.feedback).toMatchObject({ status: "NEW", closedAt: null });
    expect(await has("?" + q)).toBe(true);
    expect(await has("?filter=closed&" + q)).toBe(false);
  });

  it("허용하지 않는 상태 값은 400, 없는 문의는 404", async () => {
    expect((await admin.api.patch("/api/admin/feedbacks/" + feedbackId, { status: "REPLIED" })).status).toBe(400);
    expect((await admin.api.patch("/api/admin/feedbacks/" + feedbackId, { status: "DELETED" })).status).toBe(400);
    expect((await admin.api.patch("/api/admin/feedbacks/no-such-feedback", { status: "CLOSED" })).status).toBe(404);
    expect((await prisma.feedback.findUniqueOrThrow({ where: { id: feedbackId } })).status).toBe("NEW");
  });

  it("문의 관리 화면에 문의 제목이 보인다", async () => {
    const page = await admin.api.get("/admin/feedbacks");
    expect(page.status).toBe(200);
    expect(page.text).toContain(title.trim());
  });
});

describe("Pray News (공지)", () => {
  const create = (body: Record<string, unknown>) => admin.api.post<{ news: News }>("/api/admin/pray-news", body);
  const publicNews = async () => (await anon.get<{ news: News[]; nextCursor: string | null }>("/api/pray-news")).body;

  it("관리자가 일반 글로 쓴 공지는 줄바꿈과 링크가 HTML 로 바뀌어 저장되고 누구나 볼 수 있다", async () => {
    const title = unique("공지 ");
    const created = await create({ title: `  ${title}  `, content: "새 기능 안내\nhttps://example.com/guide", imageUrl: " https://example.com/banner.png " });
    expect(created.status).toBe(200);
    expect(created.body.news).toMatchObject({
      title,
      content: '새 기능 안내<br><a href="https://example.com/guide" target="_blank" rel="noreferrer">https://example.com/guide</a>',
      imageUrl: "https://example.com/banner.png",
      authorNickname: admin.nickname
    });

    const visible = (await publicNews()).news.find((item) => item.id === created.body.news.id);
    expect(visible).toMatchObject({ title, imageUrl: "https://example.com/banner.png" });
    // 공개 API 에는 작성자 정보가 없다.
    expect(visible).not.toHaveProperty("authorUserId");
    expect(visible).not.toHaveProperty("authorNickname");

    const page = await anon.get("/pray-news");
    expect(page.status).toBe(200);
    expect(page.text).toContain(title);
  });

  it("HTML 공지는 스크립트·이벤트 속성을 제거해서 저장한다", async () => {
    const created = await create({
      title: unique("HTML 공지 "),
      content: '<h1>제목</h1><p onclick="steal()">본문</p><script>alert(document.cookie)</script><a href="javascript:alert(1)">링크</a><img src="https://example.com/a.png" onerror="alert(1)">'
    });
    expect(created.status).toBe(200);

    const { content } = created.body.news;
    expect(content).toContain("<h2>제목</h2>");
    expect(content).toContain("<p>본문</p>");
    expect(content).toContain('<img src="https://example.com/a.png"');
    expect(content).not.toMatch(/<script|onclick|onerror|javascript:/i);

    const stored = await prisma.prayNews.findUniqueOrThrow({ where: { id: created.body.news.id } });
    expect(stored.content).toBe(content);
    expect(stored.authorUserId).toBe(admin.user.id);
  });

  // '>' 로 닫히지 않은 태그는 정화 단계를 그대로 통과한다. 지금은 본문을 펼칠 때만 브라우저에서 그리기 때문에
  // 서버가 내려주는 HTML 에는 섞이지 않는다. 본문을 서버에서 바로 그리도록 바뀌면 이 테스트가 잡아낸다.
  it("끝이 잘린 태그를 넣어도 서버가 내려주는 공지 화면 HTML 에는 그대로 나가지 않는다", async () => {
    const created = await create({ title: unique("잘린 태그 공지 "), content: "<p>공지</p><img src=x onerror=alert(1)//" });
    expect(created.status).toBe(200);

    try {
      const page = await anon.get("/pray-news");
      expect(page.text).not.toContain("<img src=x onerror=alert(1)//");
    } finally {
      await prisma.prayNews.delete({ where: { id: created.body.news.id } });
    }
  });

  it.each([
    [{ content: "내용" }, "제목을 입력해주세요."],
    [{ title: "가".repeat(81), content: "내용" }, "제목은 80자 이하로 입력해주세요."],
    [{ title: "제목" }, "내용을 입력해주세요."],
    [{ title: "제목", content: "<p>  </p>" }, "내용을 입력해주세요."],
    [{ title: "제목", content: "<script>alert(1)</script>" }, "내용을 입력해주세요."],
    [{ title: "제목", content: "가".repeat(5001) }, "내용은 5000자 이하로 입력해주세요."],
    [{ title: "제목", content: "내용", imageUrl: "not a url" }, "이미지 링크 형식이 올바르지 않습니다."],
    [{ title: "제목", content: "내용", imageUrl: "javascript:alert(1)" }, "이미지 링크 형식이 올바르지 않습니다."],
    [{ title: "제목", content: "내용", imageUrl: 123 }, "이미지 링크가 올바르지 않습니다."],
    [{ title: "제목", content: "내용", imageUrl: "https://example.com/" + "a".repeat(1000) }, "이미지 링크가 너무 깁니다."]
  ])("잘못된 입력 %j 은 400", async (body, message) => {
    const before = await prisma.prayNews.count();
    const response = await create(body);
    expect(response.status).toBe(400);
    expect(response.body.error).toBe(message);
    expect(await prisma.prayNews.count()).toBe(before);
  });

  it("공지를 수정할 수 있고, 수정할 때도 같은 검증·정화를 거친다", async () => {
    const created = await create({ title: unique("수정 전 "), content: "원래 내용" });
    const path = "/api/admin/pray-news/" + created.body.news.id;

    expect((await admin.api.patch(path, { title: "", content: "내용" })).status).toBe(400);
    expect((await admin.api.patch("/api/admin/pray-news/no-such-news", { title: "제목", content: "내용" })).status).toBe(404);

    const nextTitle = unique("수정 후 ");
    const updated = await admin.api.patch<{ news: News }>(path, { title: nextTitle, content: '<p>바뀐 내용</p><iframe src="https://evil.example"></iframe>' });
    expect(updated.status).toBe(200);
    expect(updated.body.news).toMatchObject({ title: nextTitle, content: "<p>바뀐 내용</p>", imageUrl: null });
    expect((await publicNews()).news.find((item) => item.id === created.body.news.id)?.title).toBe(nextTitle);
  });

  it("삭제한 공지는 공개 목록·관리자 목록에서 사라지고 다시 수정·삭제할 수 없다", async () => {
    const created = await create({ title: unique("삭제될 공지 "), content: "곧 지워집니다" });
    const path = "/api/admin/pray-news/" + created.body.news.id;

    expect((await admin.api.delete(path)).status).toBe(200);

    expect((await publicNews()).news.some((item) => item.id === created.body.news.id)).toBe(false);
    const adminList = await admin.api.get<{ news: News[] }>("/api/admin/pray-news");
    expect(adminList.body.news.some((item) => item.id === created.body.news.id)).toBe(false);
    expect((await admin.api.delete(path)).status).toBe(404);
    expect((await admin.api.patch(path, { title: "부활", content: "내용" })).status).toBe(404);
    expect((await prisma.prayNews.findUniqueOrThrow({ where: { id: created.body.news.id } })).deletedAt).not.toBeNull();
  });

  it("공개 목록은 50개씩 최신순으로 주고 cursor 로 이어 받는다", async () => {
    const prefix = unique("페이지공지-");
    // 다른 공지보다 항상 위에 오도록 먼 미래 시각으로 만든다.
    const base = new Date("2099-01-01T00:00:00.000Z").getTime();
    await prisma.prayNews.createMany({
      data: Array.from({ length: 51 }, (_, index) => ({ title: `${prefix}${index}`, content: "내용", createdAt: new Date(base - index * 1000) }))
    });

    try {
      const first = await publicNews();
      expect(first.news).toHaveLength(50);
      expect(first.news.map((item) => item.title)).toEqual(Array.from({ length: 50 }, (_, index) => `${prefix}${index}`));
      expect(first.nextCursor).toBe(first.news[49].id);

      const second = (await anon.get<{ news: News[] }>("/api/pray-news?cursor=" + first.nextCursor)).body;
      expect(second.news[0].title).toBe(`${prefix}50`);
    } finally {
      await prisma.prayNews.deleteMany({ where: { title: { startsWith: prefix } } });
    }
  });
});

describe("관리자 사용자 관리", () => {
  type AdminUser = { id: string; nickname: string | null; provider: string; role: string; bibleCopyrightAllowed: boolean; isMe: boolean };
  const search = async (q: string) => (await admin.api.get<{ users: AdminUser[]; nextCursor: string | null }>("/api/admin/users?q=" + encodeURIComponent(q))).body.users;

  it("닉네임으로 검색하면 사용자 정보가 나오고 본인 여부를 표시한다", async () => {
    const target = await createUser({ provider: "naver" });

    expect(await search(target.nickname.toUpperCase())).toEqual([
      expect.objectContaining({ id: target.user.id, nickname: target.nickname, provider: "naver", role: "user", bibleCopyrightAllowed: false, isMe: false })
    ]);
    expect((await search(admin.nickname))[0]).toMatchObject({ id: admin.user.id, role: "admin", isMe: true });
    expect(await search(target.user.id)).toHaveLength(1);
  });

  it("목록 응답에 소셜 계정 식별자를 내려주지 않는다", async () => {
    const response = await admin.api.get("/api/admin/users?q=" + encodeURIComponent(user.nickname));
    expect(response.text).not.toContain(user.user.providerUserId);
  });

  it("성경 저작권 허용을 켜면 그 사용자가 개역개정을 선택할 수 있게 된다", async () => {
    const target = await createUser();
    const path = "/api/admin/users/" + target.user.id;

    expect((await target.api.put("/api/verse-room/settings", { translationCode: "ko_nkrv" })).status).toBe(403);

    expect((await admin.api.patch(path, { bibleCopyrightAllowed: "yes" })).status).toBe(400);
    expect((await admin.api.patch(path, {})).status).toBe(400);
    expect((await admin.api.patch("/api/admin/users/no-such-user", { bibleCopyrightAllowed: true })).status).toBe(404);

    const allowed = await admin.api.patch<{ user: { bibleCopyrightAllowed: boolean } }>(path, { bibleCopyrightAllowed: true });
    expect(allowed.body.user.bibleCopyrightAllowed).toBe(true);
    expect((await target.api.put("/api/verse-room/settings", { translationCode: "ko_nkrv" })).status).toBe(200);

    await admin.api.patch(path, { bibleCopyrightAllowed: false });
    expect((await target.api.get<{ translationCode: string }>("/api/verse-room/settings")).body.translationCode).toBe("ko_krv");
  });

  it("사용자 삭제는 닉네임을 정확히 입력해야 하고, 삭제된 사용자는 더 이상 로그인 상태가 아니다", async () => {
    const target = await createUser();
    const path = "/api/admin/users/" + target.user.id;

    expect((await admin.api.delete(path, { nickname: "틀린닉네임" })).status).toBe(400);
    expect((await admin.api.delete(path)).status).toBe(400);
    expect((await target.api.get("/api/rooms")).status).toBe(200);

    expect((await admin.api.delete(path, { nickname: target.nickname })).status).toBe(200);

    expect((await target.api.get("/api/rooms")).location).toBe("/login");
    expect(await search(target.user.id)).toEqual([]);
    expect((await admin.api.delete(path, { nickname: target.nickname })).status).toBe(404);
    expect((await admin.api.patch(path, { bibleCopyrightAllowed: true })).status).toBe(404);
  });

  it("관리자는 자기 자신을 삭제할 수 없다", async () => {
    const response = await admin.api.delete("/api/admin/users/" + admin.user.id, { nickname: admin.nickname });
    expect(response.status).toBe(400);
    expect(response.body.error).toBe("관리자는 자기 자신을 삭제할 수 없습니다.");
    expect((await prisma.user.findUniqueOrThrow({ where: { id: admin.user.id } })).deletedAt).toBeNull();
  });

  // 본인 탈퇴(/api/account)는 닉네임을 비워 다른 사람이 쓸 수 있게 한다. 관리자 삭제도 같아야 한다.
  it("관리자가 삭제한 사용자의 닉네임은 다른 사람이 쓸 수 있다", async () => {
    const target = await createUser();
    await admin.api.delete("/api/admin/users/" + target.user.id, { nickname: target.nickname });

    const newcomer = await createUser({ nickname: null });
    expect((await newcomer.api.post("/api/nickname", { nickname: target.nickname })).status).toBe(200);
  });

  it("사용자 관리 화면이 열린다", async () => {
    expect((await admin.api.get("/admin/users")).status).toBe(200);
  });
});

describe("관리자 방 관리", () => {
  let owner: TestUser;
  let joiner: TestUser;
  const prayTitle = unique("관리기도방");
  const bibleTitle = unique("관리성경방");
  let prayRoomId: string;
  let bibleRoomId: string;
  const rooms = (query: string) => admin.api.get<{ rooms: AdminRoom[]; nextCursor: string | null }>("/api/admin/rooms" + query);

  beforeAll(async () => {
    [owner, joiner] = await Promise.all([createUser(), createUser()]);
    prayRoomId = (await owner.api.post<{ roomId: string }>("/api/rooms", { title: prayTitle, description: "설명", password: "pray-pass" })).body.roomId;
    bibleRoomId = (
      await owner.api.post<{ roomId: string }>("/api/bible-rooms", {
        title: bibleTitle,
        description: "설명",
        password: "bible-pass",
        scope: "NEW_TESTAMENT",
        durationMonths: 1,
        excludeSunday: false,
        planType: "SEQUENTIAL"
      })
    ).body.roomId;
    await joiner.api.post("/api/rooms/join", { roomId: prayRoomId, password: "pray-pass" });
    await owner.api.post(`/api/rooms/${prayRoomId}/posts`, { content: "기도제목 하나" });
  });

  it("기도방 정보에 멤버·글 수가 나온다", async () => {
    const response = await rooms("?type=pray&q=" + encodeURIComponent(prayTitle));
    expect(response.status).toBe(200);
    expect(response.body.rooms).toHaveLength(1);
    expect(response.body.rooms[0]).toMatchObject({
      kind: "pray",
      id: prayRoomId,
      title: prayTitle,
      creatorNickname: owner.nickname,
      memberCount: 2,
      activeMemberCount: 2,
      contentCount: 1
    });
    expect(response.body.rooms[0].members.map((item) => [item.nickname, item.role, item.status]).sort()).toEqual(
      [[owner.nickname, "creator", "active"], [joiner.nickname, "member", "active"]].sort()
    );
    expect(response.text).not.toContain("passwordHash");
  });

  it("성경방 정보에 통독 옵션과 플랜 수가 나온다", async () => {
    const response = await rooms("?type=bible&q=" + encodeURIComponent(bibleTitle));
    expect(response.body.rooms).toHaveLength(1);
    expect(response.body.rooms[0]).toMatchObject({ kind: "bible", id: bibleRoomId, title: bibleTitle });
    expect(response.body.rooms[0].bibleInfo).toMatchObject({ scope: "NEW_TESTAMENT", durationMonths: 1, planType: "SEQUENTIAL" });
    expect(response.body.rooms[0].bibleInfo!.planCount).toBeGreaterThan(0);
  });

  it("유형 필터가 다르면 나오지 않고, 전체에서는 방장 닉네임으로 두 방이 함께 검색된다", async () => {
    expect((await rooms("?type=bible&q=" + encodeURIComponent(prayTitle))).body.rooms).toEqual([]);
    expect((await rooms("?type=pray&q=" + encodeURIComponent(bibleTitle))).body.rooms).toEqual([]);

    const all = await rooms("?q=" + encodeURIComponent(owner.nickname));
    expect(all.body.rooms.map((room) => room.kind).sort()).toEqual(["bible", "pray"]);
    expect((await rooms("?type=unknown&q=" + encodeURIComponent(owner.nickname))).body.rooms).toHaveLength(2);
  });

  it("나가거나 내보내진 멤버는 상태가 구분되어 표시된다", async () => {
    const [leaver, kicked] = await Promise.all([createUser(), createUser()]);
    await leaver.api.post("/api/rooms/join", { roomId: prayRoomId, password: "pray-pass" });
    await kicked.api.post("/api/rooms/join", { roomId: prayRoomId, password: "pray-pass" });
    await leaver.api.post(`/api/rooms/${prayRoomId}/leave`);
    const kickedMember = await prisma.roomMember.findUniqueOrThrow({ where: { roomId_userId: { roomId: prayRoomId, userId: kicked.user.id } } });
    await owner.api.delete(`/api/rooms/${prayRoomId}/members/${kickedMember.id}`);

    const room = (await rooms("?type=pray&q=" + encodeURIComponent(prayTitle))).body.rooms[0];
    const statusOf = (target: TestUser) => room.members.find((item) => item.userId === target.user.id)?.status;
    expect([statusOf(leaver), statusOf(kicked), statusOf(joiner)]).toEqual(["left", "kicked", "active"]);
    expect(room.activeMemberCount).toBe(2);
  });

  it("방이 50개를 넘으면 cursor 로 다음 묶음을 이어 받는다", async () => {
    const prefix = unique("대량방-");
    await prisma.prayerRoom.createMany({
      data: Array.from({ length: 53 }, (_, index) => ({ title: `${prefix}${index}`, description: "설명", passwordHash: "x", creatorUserId: owner.user.id }))
    });

    for (const type of ["pray", "all"]) {
      const first = await rooms(`?type=${type}&q=` + encodeURIComponent(prefix));
      expect(first.body.rooms, type).toHaveLength(50);
      expect(first.body.nextCursor, type).toBe("50");

      const second = await rooms(`?type=${type}&q=${encodeURIComponent(prefix)}&cursor=${first.body.nextCursor}`);
      expect(second.body.rooms, type).toHaveLength(3);
      expect(second.body.nextCursor, type).toBeNull();

      const ids = [...first.body.rooms, ...second.body.rooms].map((room) => room.id);
      expect(new Set(ids).size, type).toBe(53);
    }

    await prisma.prayerRoom.updateMany({ where: { title: { startsWith: prefix } }, data: { deletedAt: new Date() } });
  });

  it("비밀번호 초기화를 하면 0000 으로만 입장된다 (기도방·성경방)", async () => {
    const newcomer = await createUser();

    expect((await admin.api.patch(`/api/admin/rooms/pray/${prayRoomId}`, { action: "resetPassword" })).status).toBe(200);
    expect((await newcomer.api.post("/api/rooms/join", { roomId: prayRoomId, password: "pray-pass" })).status).toBe(401);
    expect((await newcomer.api.post("/api/rooms/join", { roomId: prayRoomId, password: "0000" })).status).toBe(200);

    expect((await admin.api.patch(`/api/admin/rooms/bible/${bibleRoomId}`, { action: "resetPassword" })).status).toBe(200);
    expect((await newcomer.api.post("/api/bible-rooms/join", { roomId: bibleRoomId, password: "bible-pass" })).status).toBe(401);
    expect((await newcomer.api.post("/api/bible-rooms/join", { roomId: bibleRoomId, password: "0000" })).status).toBe(200);
  });

  it("잘못된 방 유형·요청·없는 방은 거부한다", async () => {
    expect((await admin.api.patch(`/api/admin/rooms/verse/${prayRoomId}`, { action: "resetPassword" })).status).toBe(400);
    expect((await admin.api.patch(`/api/admin/rooms/pray/${prayRoomId}`, { action: "makePublic" })).status).toBe(400);
    expect((await admin.api.patch(`/api/admin/rooms/pray/${prayRoomId}`, {})).status).toBe(400);
    expect((await admin.api.patch("/api/admin/rooms/pray/no-such-room", { action: "resetPassword" })).status).toBe(404);
    // 유형이 맞지 않으면 다른 종류의 방 ID 로는 찾지 못한다.
    expect((await admin.api.patch(`/api/admin/rooms/bible/${prayRoomId}`, { action: "resetPassword" })).status).toBe(404);
    expect((await admin.api.delete(`/api/admin/rooms/verse/${prayRoomId}`, { title: prayTitle })).status).toBe(400);
  });

  it("방 삭제는 방 이름을 정확히 입력해야 하고, 삭제하면 멤버에게도 보이지 않는다", async () => {
    expect((await admin.api.delete(`/api/admin/rooms/pray/${prayRoomId}`, { title: "다른 이름" })).status).toBe(400);
    expect((await admin.api.delete(`/api/admin/rooms/pray/${prayRoomId}`)).status).toBe(400);
    expect((await owner.api.get(`/api/rooms/${prayRoomId}/posts`)).status).toBe(200);

    expect((await admin.api.delete(`/api/admin/rooms/pray/${prayRoomId}`, { title: prayTitle })).status).toBe(200);
    expect((await admin.api.delete(`/api/admin/rooms/bible/${bibleRoomId}`, { title: bibleTitle })).status).toBe(200);

    expect((await owner.api.get(`/api/rooms/${prayRoomId}/posts`)).status).toBe(403);
    expect((await owner.api.get(`/api/bible-rooms/${bibleRoomId}/plans`)).status).toBe(403);
    expect((await rooms("?q=" + encodeURIComponent(owner.nickname))).body.rooms).toEqual([]);
    expect((await admin.api.delete(`/api/admin/rooms/pray/${prayRoomId}`, { title: prayTitle })).status).toBe(404);
  });

  it("방 관리 화면이 열린다", async () => {
    expect((await admin.api.get("/admin/rooms")).status).toBe(200);
  });
});

describe("관리자 번역본 설정", () => {
  const path = (code: string) => "/api/admin/bible-translations/" + code;
  type Translation = { code: string; label: string; isVisible: boolean; requiresCopyright: boolean };

  it("지원하지 않는 번역본은 404, 잘못된 값·빈 요청은 400", async () => {
    expect((await admin.api.patch(path("en_kjv"), { isVisible: false })).status).toBe(404);
    expect((await admin.api.patch(path("ko_nkrv"), { isVisible: "no" })).status).toBe(400);
    expect((await admin.api.patch(path("ko_nkrv"), { requiresCopyright: 1 })).status).toBe(400);
    expect((await admin.api.patch(path("ko_nkrv"), {})).status).toBe(400);
    expect(await prisma.bibleTranslationSetting.count()).toBe(0);
  });

  it("개역개정을 숨기면 저작권이 허용된 사용자도 선택할 수 없고 자동으로 개역한글이 된다", async () => {
    const licensed = await createUser({ bibleCopyrightAllowed: true });
    expect((await licensed.api.put("/api/verse-room/settings", { translationCode: "ko_nkrv" })).status).toBe(200);

    const hidden = await admin.api.patch<{ translation: Translation }>(path("ko_nkrv"), { isVisible: false });
    expect(hidden.status).toBe(200);
    expect(hidden.body.translation).toMatchObject({ code: "ko_nkrv", label: "개역개정", isVisible: false, requiresCopyright: true });

    expect((await licensed.api.get<{ translationCode: string }>("/api/verse-room/settings")).body.translationCode).toBe("ko_krv");
    const rejected = await licensed.api.put("/api/verse-room/settings", { translationCode: "ko_nkrv" });
    expect(rejected.status).toBe(400);
    expect(rejected.body.error).toBe("현재 노출되지 않는 번역본입니다.");
    expect(
      (await licensed.api.get<{ translationCode: string }>("/api/verse-room/verses?bookCode=JHN&chapter=3&translation=ko_nkrv")).body.translationCode
    ).toBe("ko_krv");

    expect((await admin.api.patch<{ translation: Translation }>(path("ko_nkrv"), { isVisible: true })).body.translation.isVisible).toBe(true);
    expect((await licensed.api.get<{ translationCode: string }>("/api/verse-room/settings")).body.translationCode).toBe("ko_nkrv");
  });

  it("저작권 필요 설정을 끄면 일반 사용자도 개역개정을 선택할 수 있다", async () => {
    const plain = await createUser();
    expect((await plain.api.put("/api/verse-room/settings", { translationCode: "ko_nkrv" })).status).toBe(403);

    await admin.api.patch(path("ko_nkrv"), { requiresCopyright: false });
    expect((await plain.api.put("/api/verse-room/settings", { translationCode: "ko_nkrv" })).status).toBe(200);

    await admin.api.patch(path("ko_nkrv"), { requiresCopyright: true });
    expect((await plain.api.get<{ translationCode: string }>("/api/verse-room/settings")).body.translationCode).toBe("ko_krv");
  });

  it("번역본 설정 화면이 열린다", async () => {
    const page = await admin.api.get("/admin/bible-translations");
    expect(page.status).toBe(200);
    expect(page.text).toContain("개역개정");
  });
});
