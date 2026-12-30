import { afterAll, describe, expect, it } from "vitest";
import { anon, createUser, prisma, unique } from "../helpers/integration";

afterAll(async () => {
  await prisma.$disconnect();
});

describe("POST /api/nickname", () => {
  it("닉네임을 저장하고, 이후 방 화면에 들어갈 수 있다", async () => {
    const { user, api } = await createUser({ nickname: null });
    const nickname = unique("새닉");

    expect((await api.get("/pray-room")).location).toBe("/nickname");

    const response = await api.post("/api/nickname", { nickname: `  ${nickname}  ` });
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ ok: true });

    expect((await prisma.user.findUnique({ where: { id: user.id } }))?.nickname).toBe(nickname);
    expect((await api.get("/pray-room")).status).toBe(200);
    expect((await api.get<{ user: { nickname: string } }>("/api/auth/session")).body.user.nickname).toBe(nickname);
  });

  it("닉네임을 바꿀 수 있다", async () => {
    const { user, api } = await createUser();
    const next = unique("변경");
    expect((await api.post("/api/nickname", { nickname: next })).status).toBe(200);
    expect((await prisma.user.findUnique({ where: { id: user.id } }))?.nickname).toBe(next);
  });

  it.each([
    [{ nickname: "" }, "닉네임을 입력해주세요."],
    [{}, "닉네임을 입력해주세요."],
    [{ nickname: "가" }, "닉네임은 최소 2글자 이상이어야 합니다."],
    [{ nickname: "가".repeat(17) }, "닉네임은 최대 16글자까지 가능합니다."],
    [{ nickname: "띄어 쓰기" }, "닉네임에는 공백을 사용할 수 없습니다."],
    [{ nickname: "관리자" }, "사용할 수 없는 단어가 포함되어 있습니다."],
    [{ nickname: "xAdminx" }, "사용할 수 없는 단어가 포함되어 있습니다."]
  ])("잘못된 입력 %j 은 400 과 안내 문구", async (body, message) => {
    const { user, api } = await createUser({ nickname: null });
    const response = await api.post("/api/nickname", body);
    expect(response.status).toBe(400);
    expect(response.body.error).toBe(message);
    expect((await prisma.user.findUnique({ where: { id: user.id } }))?.nickname).toBeNull();
  });

  it("이미 쓰는 닉네임은 409", async () => {
    const owner = await createUser();
    const { api } = await createUser({ nickname: null });

    const response = await api.post("/api/nickname", { nickname: owner.nickname });
    expect(response.status).toBe(409);
    expect(response.body.error).toBe("이미 사용 중인 닉네임입니다.");
  });

  it("비로그인이면 로그인으로 보낸다", async () => {
    expect((await anon.post("/api/nickname", { nickname: "누구" })).location).toBe("/login");
  });
});

describe("DELETE /api/account (회원 탈퇴)", () => {
  it("비로그인이면 401", async () => {
    const response = await anon.delete("/api/account", { nickname: "x" });
    expect(response.status).toBe(401);
    expect(response.body.error).toBe("로그인이 필요합니다.");
  });

  it("현재 닉네임을 정확히 입력해야 한다", async () => {
    const { user, api } = await createUser();

    for (const body of [{ nickname: "다른닉네임" }, {}, { nickname: null }]) {
      const response = await api.delete("/api/account", body);
      expect(response.status).toBe(400);
      expect(response.body.error).toBe("현재 닉네임이 일치하지 않습니다.");
    }
    expect((await prisma.user.findUnique({ where: { id: user.id } }))?.deletedAt).toBeNull();
  });

  it("탈퇴하면 닉네임이 비워지고 세션이 더 이상 통하지 않는다", async () => {
    const { user, api, nickname } = await createUser();

    const response = await api.delete("/api/account", { nickname });
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ ok: true });

    const deleted = await prisma.user.findUnique({ where: { id: user.id } });
    expect(deleted?.deletedAt).not.toBeNull();
    expect(deleted?.nickname).toBeNull();

    expect((await api.get("/api/rooms")).location).toBe("/login");
    expect((await api.delete("/api/account", { nickname })).status).toBe(401);
  });

  it("탈퇴한 사람의 닉네임은 다른 사람이 쓸 수 있다", async () => {
    const leaver = await createUser();
    await leaver.api.delete("/api/account", { nickname: leaver.nickname });

    const { api } = await createUser({ nickname: null });
    expect((await api.post("/api/nickname", { nickname: leaver.nickname })).status).toBe(200);
  });

  it("닉네임을 정하지 않은 사용자는 '닉네임 없음'을 입력해 탈퇴한다", async () => {
    const { user, api } = await createUser({ nickname: null });
    expect((await api.delete("/api/account", { nickname: "" })).status).toBe(400);
    expect((await api.delete("/api/account", { nickname: "닉네임 없음" })).status).toBe(200);
    expect((await prisma.user.findUnique({ where: { id: user.id } }))?.deletedAt).not.toBeNull();
  });

  it("방장인 기도방이 있으면 탈퇴할 수 없고, 방을 삭제하면 탈퇴할 수 있다", async () => {
    const { user, api, nickname } = await createUser();
    const title = unique("탈퇴방");
    const room = await api.post<{ roomId: string }>("/api/rooms", { title, description: "설명", password: "1234" });

    const blocked = await api.delete("/api/account", { nickname });
    expect(blocked.status).toBe(409);
    expect(blocked.body.error).toContain("방장인 방이 있으면 탈퇴할 수 없습니다");
    expect((await prisma.user.findUnique({ where: { id: user.id } }))?.deletedAt).toBeNull();

    expect((await api.delete("/api/rooms/" + room.body.roomId, { title })).status).toBe(200);
    expect((await api.delete("/api/account", { nickname })).status).toBe(200);
  });

  it("방장인 성경방이 있어도 탈퇴할 수 없다", async () => {
    const { api, nickname } = await createUser();
    const created = await api.post("/api/bible-rooms", {
      title: unique("탈퇴성경"),
      description: "설명",
      password: "1234",
      scope: "NEW_TESTAMENT",
      durationMonths: 1,
      excludeSunday: false,
      planType: "SEQUENTIAL"
    });
    expect(created.status).toBe(200);
    expect((await api.delete("/api/account", { nickname })).status).toBe(409);
  });

  it("멤버로만 참여한 방은 탈퇴를 막지 않는다", async () => {
    const owner = await createUser();
    const member = await createUser();
    const room = await owner.api.post<{ roomId: string }>("/api/rooms", { title: unique("남의방"), description: "설명", password: "1234" });
    await member.api.post("/api/rooms/join", { roomId: room.body.roomId, password: "1234" });

    expect((await member.api.delete("/api/account", { nickname: member.nickname })).status).toBe(200);
  });
});
