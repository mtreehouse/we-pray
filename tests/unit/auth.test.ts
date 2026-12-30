import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  findUnique: vi.fn(),
  update: vi.fn(),
  create: vi.fn(),
  cookieValue: undefined as string | undefined,
  cookiesThrows: false
}));

vi.mock("@/lib/prisma", () => ({
  prisma: { user: { findUnique: mocks.findUnique, update: mocks.update, create: mocks.create } }
}));

vi.mock("next/headers", () => ({
  cookies: async () => {
    if (mocks.cookiesThrows) throw new Error("cookies() outside request scope");
    return { get: () => (mocks.cookieValue === undefined ? undefined : { value: mocks.cookieValue }) };
  }
}));

import { authOptions } from "@/lib/auth";

const callbacks = authOptions.callbacks!;
const baseUrl = "https://wepray.example";

// next-auth 콜백 타입은 인자가 많아 테스트에서는 필요한 값만 넘긴다.
/* eslint-disable @typescript-eslint/no-explicit-any */
const redirect = (url: string) => callbacks.redirect!({ url, baseUrl });
const signIn = (account: unknown) => callbacks.signIn!({ account } as any);
const jwt = (token: Record<string, unknown>, account?: unknown) => callbacks.jwt!({ token, account } as any);
const session = (token: Record<string, unknown>, sessionValue: unknown = { user: {}, expires: "" }) =>
  callbacks.session!({ session: sessionValue, token } as any) as Promise<any>;
/* eslint-enable @typescript-eslint/no-explicit-any */

beforeEach(() => {
  mocks.findUnique.mockReset();
  mocks.update.mockReset();
  mocks.create.mockReset();
  mocks.cookieValue = undefined;
  mocks.cookiesThrows = false;
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("인증 설정", () => {
  it("JWT 세션을 쓰고 로그인 페이지는 /login 이다", () => {
    expect(authOptions.session?.strategy).toBe("jwt");
    expect(authOptions.pages?.signIn).toBe("/login");
  });

  it("Google, Kakao, Naver 로그인을 제공한다", () => {
    expect(authOptions.providers.map((provider) => provider.id).sort()).toEqual(["google", "kakao", "naver"]);
  });
});

describe("redirect 콜백: 로그인 후 이동할 주소", () => {
  it("앱 내부 경로는 우리 도메인을 붙여 이동한다", async () => {
    expect(await redirect("/pray-room")).toBe("https://wepray.example/pray-room");
  });

  it("같은 도메인의 절대 주소는 그대로 쓴다", async () => {
    expect(await redirect("https://wepray.example/bible-room/abc")).toBe("https://wepray.example/bible-room/abc");
  });

  it.each([
    "https://evil.example/phishing",
    "https://wepray.example.evil.example/",
    "http://wepray.example/",
    "javascript:alert(1)",
    "not a url"
  ])("다른 도메인·잘못된 주소 %s 는 홈으로 보낸다", async (url) => {
    expect(await redirect(url)).toBe(baseUrl);
  });

  it("공유 링크로 들어와 로그인했으면 쿠키에 저장된 방 입장 경로로 보낸다", async () => {
    mocks.cookieValue = encodeURIComponent("/join/pray-room/room-1");
    expect(await redirect(baseUrl)).toBe("https://wepray.example/join/pray-room/room-1");
    expect(await redirect(baseUrl + "/")).toBe("https://wepray.example/join/pray-room/room-1");
    expect(await redirect("/")).toBe("https://wepray.example/join/pray-room/room-1");
  });

  it("목적지가 이미 정해져 있으면 쿠키 경로로 덮어쓰지 않는다", async () => {
    mocks.cookieValue = "/join/pray-room/room-1";
    expect(await redirect("/settings")).toBe("https://wepray.example/settings");
  });

  it.each(["/admin", "/settings", "//evil.example", "https://evil.example", "/"])(
    "쿠키 값이 방 경로가 아니면(%s) 무시한다",
    async (cookieValue) => {
      mocks.cookieValue = cookieValue;
      expect(await redirect(baseUrl)).toBe(baseUrl);
    }
  );

  it("잘못 인코딩된 쿠키 값이나 쿠키를 읽을 수 없는 상황에서도 동작한다", async () => {
    mocks.cookieValue = "%E0%A4%A";
    expect(await redirect(baseUrl)).toBe(baseUrl);

    mocks.cookiesThrows = true;
    expect(await redirect("/pray-room")).toBe("https://wepray.example/pray-room");
  });
});

describe("signIn 콜백: 계정 생성과 복구", () => {
  it("provider 계정 ID가 없으면 로그인을 거부한다", async () => {
    expect(await signIn(null)).toBe(false);
    expect(await signIn({ provider: "google" })).toBe(false);
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it("처음 로그인하면 일반 사용자로 계정을 만든다", async () => {
    mocks.findUnique.mockResolvedValue(null);

    expect(await signIn({ provider: "kakao", providerAccountId: "k-1" })).toBe(true);
    expect(mocks.findUnique).toHaveBeenCalledWith({
      where: { provider_providerUserId: { provider: "kakao", providerUserId: "k-1" } }
    });
    expect(mocks.create).toHaveBeenCalledWith({ data: { provider: "kakao", providerUserId: "k-1", role: "user" } });
  });

  it("ADMIN_OAUTH_IDS에 등록된 계정은 관리자로 만든다", async () => {
    vi.stubEnv("ADMIN_OAUTH_IDS", " google:g-admin , naver:n-admin ");
    mocks.findUnique.mockResolvedValue(null);

    await signIn({ provider: "google", providerAccountId: "g-admin" });
    await signIn({ provider: "kakao", providerAccountId: "g-admin" });

    expect(mocks.create).toHaveBeenNthCalledWith(1, { data: { provider: "google", providerUserId: "g-admin", role: "admin" } });
    // 같은 ID라도 provider가 다르면 관리자가 아니다.
    expect(mocks.create).toHaveBeenNthCalledWith(2, { data: { provider: "kakao", providerUserId: "g-admin", role: "user" } });
  });

  it("모르는 provider는 google로 취급한다", async () => {
    mocks.findUnique.mockResolvedValue(null);
    await signIn({ provider: "github", providerAccountId: "x-1" });
    expect(mocks.create).toHaveBeenCalledWith({ data: { provider: "google", providerUserId: "x-1", role: "user" } });
  });

  it("기존 사용자는 새로 만들지 않고, 닉네임과 권한을 건드리지 않는다", async () => {
    mocks.findUnique.mockResolvedValue({ id: "u1", deletedAt: null, role: "user" });

    await signIn({ provider: "naver", providerAccountId: "n-1" });

    expect(mocks.create).not.toHaveBeenCalled();
    expect(mocks.update).toHaveBeenCalledWith({ where: { id: "u1" }, data: { deletedAt: null } });
  });

  it("탈퇴했던 사용자가 다시 로그인하면 복구하되 닉네임은 비운다", async () => {
    mocks.findUnique.mockResolvedValue({ id: "u1", deletedAt: new Date("2026-01-01"), role: "user" });

    await signIn({ provider: "naver", providerAccountId: "n-1" });

    expect(mocks.update).toHaveBeenCalledWith({ where: { id: "u1" }, data: { deletedAt: null, nickname: null } });
  });

  it("기존 사용자가 관리자 목록에 추가되면 로그인할 때 관리자로 올린다", async () => {
    vi.stubEnv("ADMIN_OAUTH_IDS", "google:g-1");
    mocks.findUnique.mockResolvedValue({ id: "u1", deletedAt: null, role: "user" });

    await signIn({ provider: "google", providerAccountId: "g-1" });

    expect(mocks.update).toHaveBeenCalledWith({ where: { id: "u1" }, data: { deletedAt: null, role: "admin" } });
  });
});

describe("jwt 콜백: 토큰에 사용자 정보 싣기", () => {
  const dbUser = { id: "u1", provider: "google", providerUserId: "g-1", nickname: "기도자", role: "admin", deletedAt: null };

  it("로그인 직후에는 account 정보로 사용자를 찾아 토큰을 채운다", async () => {
    mocks.findUnique.mockResolvedValue(dbUser);

    const token = await jwt({}, { provider: "google", providerAccountId: "g-1" });

    expect(token).toMatchObject({ userId: "u1", provider: "google", providerUserId: "g-1", nickname: "기도자", role: "admin" });
  });

  it("이후 요청에서는 토큰의 provider 정보로 DB 최신 값(닉네임·권한)을 다시 읽는다", async () => {
    mocks.findUnique.mockResolvedValue({ ...dbUser, nickname: "새닉네임", role: "user" });

    const token = await jwt({ provider: "google", providerUserId: "g-1", nickname: "옛닉네임", role: "admin", userId: "u1" });

    expect(token).toMatchObject({ nickname: "새닉네임", role: "user" });
  });

  it("탈퇴한 사용자나 없는 사용자는 토큰을 갱신하지 않는다", async () => {
    mocks.findUnique.mockResolvedValue({ ...dbUser, deletedAt: new Date() });
    expect(await jwt({}, { provider: "google", providerAccountId: "g-1" })).toEqual({});

    mocks.findUnique.mockResolvedValue(null);
    expect(await jwt({}, { provider: "google", providerAccountId: "g-1" })).toEqual({});
  });

  it("provider 정보가 없는 토큰이면 DB를 조회하지 않는다", async () => {
    expect(await jwt({ sub: "x" })).toEqual({ sub: "x" });
    expect(mocks.findUnique).not.toHaveBeenCalled();
  });
});

describe("session 콜백: 세션에 사용자 정보 싣기", () => {
  it("토큰의 사용자 ID·닉네임·권한·provider를 세션에 넣는다", async () => {
    const result = await session({ userId: "u1", nickname: "기도자", role: "admin", provider: "kakao" });
    expect(result.user).toEqual({ id: "u1", nickname: "기도자", role: "admin", provider: "kakao" });
  });

  it("닉네임이 없으면 null, 권한 값이 admin이 아니면 모두 user로 본다", async () => {
    expect((await session({ userId: "u1", provider: "google" })).user).toMatchObject({ nickname: null, role: "user" });
    expect((await session({ userId: "u1", role: "superuser" })).user.role).toBe("user");
  });

  it("세션에 user가 없으면 그대로 돌려준다", async () => {
    expect(await session({ userId: "u1" }, { expires: "" })).toEqual({ expires: "" });
  });
});
