import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { anon, clientWithCookie, createUser, prisma, sessionCookie, type TestUser } from "../helpers/integration";

let member: TestUser;
let noNickname: TestUser;
let admin: TestUser;

beforeAll(async () => {
  member = await createUser();
  noNickname = await createUser({ nickname: null });
  admin = await createUser({ role: "admin" });
});

afterAll(async () => {
  await prisma.$disconnect();
});

const REDIRECT = [302, 303, 307, 308];

describe("비로그인 방문자", () => {
  it.each(["/", "/login", "/pray-news", "/verse-room", "/settings", "/usage"])("%s 는 로그인 없이 열린다", async (path) => {
    const response = await anon.get(path);
    expect(response.status).toBe(200);
    expect(response.text).toContain("<html");
  });

  it.each(["/pray-room", "/bible-room", "/nickname", "/auth/complete"])("%s 는 로그인 페이지로 보낸다", async (path) => {
    const response = await anon.get(path);
    expect(REDIRECT).toContain(response.status);
    expect(response.location).toBe("/login");
  });

  it.each(["/admin", "/admin/users", "/admin/rooms", "/admin/feedbacks", "/admin/pray-news", "/admin/bible-translations"])(
    "관리자 화면 %s 는 미들웨어가 로그인 페이지로 돌려보낸다",
    async (path) => {
      const response = await anon.get(path);
      expect(REDIRECT).toContain(response.status);
      expect(response.location).toMatch(/^\/login(\?|$)/);
    }
  );

  it("방 공유 링크는 로그인 후 돌아올 경로를 달아서 로그인 페이지로 보낸다", async () => {
    expect((await anon.get("/join/pray-room/some-room")).location).toBe("/login?next=" + encodeURIComponent("/join/pray-room/some-room"));
    expect((await anon.get("/join/bible-room/some-room")).location).toBe("/login?next=" + encodeURIComponent("/join/bible-room/some-room"));
    expect((await anon.get("/verse-room/some-card")).location).toBe("/login?next=" + encodeURIComponent("/verse-room/some-card"));
  });

  it("방 상세 주소로 바로 오면 공유(입장) 페이지를 거치게 한다", async () => {
    expect((await anon.get("/pray-room/some-room")).location).toBe("/join/pray-room/some-room");
    expect((await anon.get("/bible-room/some-room")).location).toBe("/join/bible-room/some-room");
  });

  it("없는 주소는 404", async () => {
    expect((await anon.get("/no-such-page")).status).toBe(404);
  });

  it.each([
    ["GET", "/api/rooms"],
    ["GET", "/api/bible-rooms"],
    ["GET", "/api/bible-rooms/chapter-counts"],
    ["GET", "/api/rooms/search?q=a"],
    ["POST", "/api/rooms"],
    ["POST", "/api/bible-rooms"],
    ["POST", "/api/nickname"],
    ["GET", "/api/admin/users"]
  ])("로그인이 필요한 API %s %s 는 데이터를 주지 않고 로그인으로 보낸다", async (method, path) => {
    const response = method === "GET" ? await anon.get(path) : await anon.post(path, {});
    expect(REDIRECT).toContain(response.status);
    expect(response.location).toBe("/login");
  });

  it("세션 확인 API는 빈 세션을 돌려준다", async () => {
    const response = await anon.get("/api/auth/session");
    expect(response.status).toBe(200);
    expect(response.body).toEqual({});
  });

  it("로그인 수단으로 Google·Kakao·Naver를 제공한다", async () => {
    const response = await anon.get("/api/auth/providers");
    expect(Object.keys(response.body).sort()).toEqual(["google", "kakao", "naver"]);
  });
});

describe("세션 쿠키 검증", () => {
  it("올바르게 서명된 쿠키면 세션에 사용자 정보가 실린다", async () => {
    const response = await member.api.get<{ user: Record<string, unknown> }>("/api/auth/session");
    expect(response.body.user).toMatchObject({ id: member.user.id, nickname: member.nickname, role: "user", provider: "google" });
  });

  it("다른 시크릿으로 서명한 위조 쿠키는 로그인으로 인정하지 않는다", async () => {
    const forged = clientWithCookie(await sessionCookie({ ...admin.user }, "attacker-secret"));
    expect((await forged.get("/api/auth/session")).body).toEqual({});
    expect((await forged.get("/api/rooms")).location).toBe("/login");
    expect((await forged.get("/admin")).location).toMatch(/^\/login/);
  });

  it("쿠키에 role 을 admin 으로 적어도 DB 권한이 user 면 관리자 API를 쓸 수 없다", async () => {
    const escalated = clientWithCookie(await sessionCookie({ ...member.user, role: "admin" }));
    const response = await escalated.get("/api/admin/users");
    expect(REDIRECT).toContain(response.status);
    expect(response.body).toEqual({});
  });

  it("탈퇴 처리된 사용자의 쿠키는 더 이상 통하지 않는다", async () => {
    const leaver = await createUser();
    expect((await leaver.api.get("/api/rooms")).status).toBe(200);

    await prisma.user.update({ where: { id: leaver.user.id }, data: { deletedAt: new Date() } });

    expect((await leaver.api.get("/api/rooms")).location).toBe("/login");
    expect((await leaver.api.get("/pray-room")).location).toBe("/login");
  });
});

describe("닉네임을 아직 정하지 않은 사용자", () => {
  it.each(["/pray-room", "/bible-room"])("%s 는 닉네임 설정으로 보낸다", async (path) => {
    expect((await noNickname.api.get(path)).location).toBe("/nickname");
  });

  it("닉네임 설정 화면은 열린다", async () => {
    expect((await noNickname.api.get("/nickname")).status).toBe(200);
  });

  it("로그인 페이지에 다시 오면 닉네임 설정으로 보내고, 원래 가려던 경로를 유지한다", async () => {
    expect((await noNickname.api.get("/login")).location).toBe("/nickname?next=%2F");
    expect((await noNickname.api.get("/login?next=/join/pray-room/abc")).location).toBe(
      "/nickname?next=" + encodeURIComponent("/join/pray-room/abc")
    );
  });

  it("방 API는 닉네임 설정으로 보낸다", async () => {
    expect((await noNickname.api.get("/api/rooms")).location).toBe("/nickname");
    expect((await noNickname.api.post("/api/rooms", { title: "a", description: "b", password: "1234" })).location).toBe("/nickname");
  });
});

describe("로그인한 일반 사용자", () => {
  it.each(["/", "/pray-room", "/bible-room", "/verse-room", "/pray-news", "/settings", "/usage", "/nickname"])("%s 가 열린다", async (path) => {
    expect((await member.api.get(path)).status).toBe(200);
  });

  it("로그인 페이지에 오면 홈 또는 지정한 내부 경로로 보낸다", async () => {
    expect((await member.api.get("/login")).location).toBe("/");
    expect((await member.api.get("/login?next=/bible-room")).location).toBe("/bible-room");
  });

  it.each(["https://evil.example/", "//evil.example/", "javascript:alert(1)"])(
    "로그인 페이지의 next 가 외부 주소(%s)면 무시하고 홈으로 보낸다",
    async (next) => {
      expect((await member.api.get("/login?next=" + encodeURIComponent(next))).location).toBe("/");
    }
  );

  // 브라우저는 Location: /\evil.example 을 //evil.example(외부 사이트)로 해석한다.
  it("로그인 페이지의 next 가 역슬래시 우회(/\\evil.example)여도 외부로 보내지 않는다", async () => {
    const response = await member.api.get("/login?next=" + encodeURIComponent("/\\evil.example"));
    expect(response.location).toBe("/");
  });

  it("관리자 화면과 관리자 API는 쓸 수 없다", async () => {
    const page = await member.api.get("/admin");
    expect(REDIRECT).toContain(page.status);

    for (const path of ["/api/admin/users", "/api/admin/rooms", "/api/admin/feedbacks", "/api/admin/pray-news"]) {
      const response = await member.api.get(path);
      expect(REDIRECT, path).toContain(response.status);
      expect(response.location, path).toBe("/");
      expect(response.body, path).toEqual({});
    }
  });

  it("관리자 변경 API도 거부한다", async () => {
    expect((await member.api.post("/api/admin/pray-news", { title: "공지", content: "내용" })).location).toBe("/");
    expect((await member.api.patch("/api/admin/users/" + admin.user.id, { bibleCopyrightAllowed: true })).location).toBe("/");
    expect((await member.api.delete("/api/admin/users/" + admin.user.id, { nickname: admin.nickname })).location).toBe("/");
    expect((await member.api.patch("/api/admin/bible-translations/ko_krv", { isVisible: false })).location).toBe("/");

    const stillThere = await prisma.user.findUnique({ where: { id: admin.user.id } });
    expect(stillThere?.deletedAt).toBeNull();
  });

  it("없는 방 주소는 404", async () => {
    expect((await member.api.get("/pray-room/no-such-room")).status).toBe(404);
    expect((await member.api.get("/bible-room/no-such-room")).status).toBe(404);
    expect((await member.api.get("/join/pray-room/no-such-room")).status).toBe(404);
    expect((await member.api.get("/verse-room/no-such-card")).status).toBe(404);
  });

  it("로그인 완료 페이지는 지정한 경로로 보낸다", async () => {
    expect((await member.api.get("/auth/complete?next=/bible-room")).location).toBe("/bible-room");
    expect((await member.api.get("/auth/complete?next=" + encodeURIComponent("https://evil.example"))).location).toBe("/");
  });
});

describe("관리자", () => {
  it.each(["/admin", "/admin/users", "/admin/rooms", "/admin/feedbacks", "/admin/pray-news", "/admin/bible-translations"])(
    "%s 가 열린다",
    async (path) => {
      const response = await admin.api.get(path);
      expect(response.status).toBe(200);
      expect(response.text).toContain("<html");
    }
  );
});
