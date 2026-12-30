import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { anon, createUser, kstDateKey, prisma, unique, type TestUser } from "../helpers/integration";

type Post = {
  id: string;
  userId: string;
  authorNickname: string;
  content: string;
  createdAt: string;
  answeredAt: string | null;
  prayerCount: number;
  isPrayedByMe: boolean;
};

let owner: TestUser;
let member: TestUser;
let outsider: TestUser;
let roomId: string;
const title = unique("새벽기도방");
const password = "pray-1234";

async function createRoom(user: TestUser, roomTitle = unique("기도방"), roomPassword = "1234") {
  const response = await user.api.post<{ roomId: string }>("/api/rooms", { title: roomTitle, description: "함께 기도해요", password: roomPassword });
  expect(response.status).toBe(200);
  return { roomId: response.body.roomId, title: roomTitle, password: roomPassword };
}

async function memberIdOf(room: string, user: TestUser) {
  const row = await prisma.roomMember.findUniqueOrThrow({ where: { roomId_userId: { roomId: room, userId: user.user.id } } });
  return row.id;
}

beforeAll(async () => {
  [owner, member, outsider] = await Promise.all([createUser(), createUser(), createUser()]);
  roomId = (await createRoom(owner, title, password)).roomId;
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("기도방 생성", () => {
  it("방을 만들면 만든 사람이 방장으로 들어가고 비밀번호는 해시로 저장된다", async () => {
    const room = await prisma.prayerRoom.findUniqueOrThrow({ where: { id: roomId }, include: { members: true } });
    expect(room).toMatchObject({ title, description: "함께 기도해요", creatorUserId: owner.user.id, deletedAt: null });
    expect(room.passwordHash).not.toContain(password);
    expect(room.passwordHash).toMatch(/^\$2[aby]\$/);
    expect(room.members).toHaveLength(1);
    expect(room.members[0]).toMatchObject({ userId: owner.user.id, role: "creator" });
  });

  it("제목·설명 앞뒤 공백은 잘라서 저장한다", async () => {
    const created = await owner.api.post<{ roomId: string }>("/api/rooms", { title: "  공백 방  ", description: "  설명  ", password: "1234" });
    const room = await prisma.prayerRoom.findUniqueOrThrow({ where: { id: created.body.roomId } });
    expect([room.title, room.description]).toEqual(["공백 방", "설명"]);
  });

  it.each([
    [{ description: "설명", password: "1234" }, "방 제목을 입력해주세요."],
    [{ title: "가".repeat(41), description: "설명", password: "1234" }, "방 제목은 최대 40글자까지 가능합니다."],
    [{ title: "제목", password: "1234" }, "방 설명을 입력해주세요."],
    [{ title: "제목", description: "나".repeat(301), password: "1234" }, "방 설명은 최대 300글자까지 가능합니다."],
    [{ title: "제목", description: "설명" }, "입장 비밀번호를 입력해주세요."],
    [{ title: "제목", description: "설명", password: "123" }, "비밀번호는 최소 4글자 이상이어야 합니다."]
  ])("잘못된 입력 %j 은 400", async (body, message) => {
    const before = await prisma.prayerRoom.count({ where: { creatorUserId: outsider.user.id } });
    const response = await outsider.api.post("/api/rooms", body);
    expect(response.status).toBe(400);
    expect(response.body.error).toBe(message);
    expect(await prisma.prayerRoom.count({ where: { creatorUserId: outsider.user.id } })).toBe(before);
  });
});

describe("기도방 목록과 검색", () => {
  it("내가 참여한 방만 목록에 나온다", async () => {
    const mine = await owner.api.get<{ rooms: Array<{ id: string; title: string; role: string; creatorNickname: string }> }>("/api/rooms");
    expect(mine.status).toBe(200);
    expect(mine.body.rooms.find((room) => room.id === roomId)).toMatchObject({ title, role: "creator", creatorNickname: owner.nickname });

    const others = await outsider.api.get<{ rooms: Array<{ id: string }> }>("/api/rooms");
    expect(others.body.rooms.some((room) => room.id === roomId)).toBe(false);
  });

  it("제목으로 검색하면 참여 여부와 인원 수가 함께 나온다 (대소문자 무시)", async () => {
    const mixedCase = await createRoom(owner, unique("PrayABC"));
    const byOwner = await owner.api.get<{ rooms: Array<{ id: string; isJoined: boolean; memberCount: number }> }>(
      "/api/rooms/search?q=" + encodeURIComponent(mixedCase.title.toLowerCase())
    );
    expect(byOwner.body.rooms).toEqual([expect.objectContaining({ id: mixedCase.roomId, isJoined: true, memberCount: 1 })]);

    const byOutsider = await outsider.api.get<{ rooms: Array<{ id: string; isJoined: boolean }> }>(
      "/api/rooms/search?q=" + encodeURIComponent(mixedCase.title)
    );
    expect(byOutsider.body.rooms[0]).toMatchObject({ id: mixedCase.roomId, isJoined: false });
  });

  it("방장 닉네임으로도 검색된다", async () => {
    const response = await outsider.api.get<{ rooms: Array<{ id: string }> }>("/api/rooms/search?q=" + encodeURIComponent(owner.nickname));
    expect(response.body.rooms.some((room) => room.id === roomId)).toBe(true);
  });

  it("검색어가 비어 있으면 아무 방도 보여주지 않는다", async () => {
    expect((await outsider.api.get("/api/rooms/search?q=")).body).toEqual({ rooms: [] });
    expect((await outsider.api.get("/api/rooms/search?q=%20%20")).body).toEqual({ rooms: [] });
    expect((await outsider.api.get("/api/rooms/search")).body).toEqual({ rooms: [] });
  });

  it("검색 결과에 비밀번호 해시가 섞여 나오지 않는다", async () => {
    const response = await outsider.api.get("/api/rooms/search?q=" + encodeURIComponent(title));
    expect(response.text).not.toContain("passwordHash");
    expect(response.text).not.toContain("$2");
  });
});

describe("기도방 입장", () => {
  it("방을 지정하지 않으면 400, 없는 방이면 404", async () => {
    expect((await member.api.post("/api/rooms/join", { password })).status).toBe(400);
    expect((await member.api.post("/api/rooms/join", { roomId: "no-such-room", password })).status).toBe(404);
  });

  it("비밀번호가 틀리거나 없으면 401 이고 멤버가 되지 않는다", async () => {
    for (const body of [{ roomId, password: "wrong" }, { roomId }, { roomId, password: "" }]) {
      const response = await member.api.post("/api/rooms/join", body);
      expect(response.status).toBe(401);
      expect(response.body.error).toBe("비밀번호가 일치하지 않습니다.");
    }
    expect(await prisma.roomMember.count({ where: { roomId, userId: member.user.id } })).toBe(0);
  });

  it("비밀번호가 맞으면 멤버로 들어가고, 다시 입장해도 중복되지 않는다", async () => {
    const first = await member.api.post<{ roomId: string }>("/api/rooms/join", { roomId, password });
    expect(first.status).toBe(200);
    expect(first.body.roomId).toBe(roomId);

    // 이미 멤버면 비밀번호 없이도 그대로 통과한다.
    expect((await member.api.post("/api/rooms/join", { roomId })).status).toBe(200);

    const rows = await prisma.roomMember.findMany({ where: { roomId, userId: member.user.id } });
    expect(rows).toHaveLength(1);
    expect(rows[0].role).toBe("member");
  });

  it("입장하면 내 방 목록과 방 화면에 나온다", async () => {
    const list = await member.api.get<{ rooms: Array<{ id: string; role: string }> }>("/api/rooms");
    expect(list.body.rooms.find((room) => room.id === roomId)?.role).toBe("member");

    const page = await member.api.get("/pray-room/" + roomId);
    expect(page.status).toBe(200);
    expect(page.text).toContain(title);
  });

  it("멤버가 아닌 사람이 방 주소로 오면 입장 페이지로 보내고, 멤버가 입장 페이지에 오면 방으로 보낸다", async () => {
    expect((await outsider.api.get("/pray-room/" + roomId)).location).toBe("/join/pray-room/" + roomId);
    expect((await outsider.api.get("/join/pray-room/" + roomId)).status).toBe(200);
    expect((await member.api.get("/join/pray-room/" + roomId)).location).toBe("/pray-room/" + roomId);
  });
});

describe("기도제목", () => {
  async function posts(user: TestUser, query = "") {
    return user.api.get<{ posts: Post[]; nextCursor: string | null }>(`/api/rooms/${roomId}/posts${query}`);
  }

  it("멤버가 아니면 읽기·쓰기·수정·삭제·기도·응답 표시가 모두 403", async () => {
    await owner.api.post(`/api/rooms/${roomId}/posts`, { content: "외부인 테스트용 기도제목" });
    const target = (await posts(owner)).body.posts[0];

    const attempts = await Promise.all([
      outsider.api.get(`/api/rooms/${roomId}/posts`),
      outsider.api.post(`/api/rooms/${roomId}/posts`, { content: "몰래 쓰기" }),
      outsider.api.patch(`/api/rooms/${roomId}/posts/${target.id}`, { content: "몰래 수정" }),
      outsider.api.delete(`/api/rooms/${roomId}/posts/${target.id}`),
      outsider.api.post(`/api/rooms/${roomId}/posts/${target.id}/prayers`),
      outsider.api.post(`/api/rooms/${roomId}/posts/${target.id}/answer`)
    ]);

    expect(attempts.map((response) => response.status)).toEqual([403, 403, 403, 403, 403, 403]);
    expect(attempts[0].body).not.toHaveProperty("posts");
    expect((await prisma.prayerPost.findUniqueOrThrow({ where: { id: target.id } })).content).toBe("외부인 테스트용 기도제목");
  });

  it("기도제목을 쓰면 목록 맨 위에 작성자 닉네임과 함께 나온다", async () => {
    const content = unique("가족 건강을 위해 ");
    const created = await member.api.post(`/api/rooms/${roomId}/posts`, { content: `  ${content}  ` });
    expect(created.status).toBe(200);

    const list = await posts(owner);
    expect(list.body.posts[0]).toMatchObject({
      content,
      userId: member.user.id,
      authorNickname: member.nickname,
      prayerCount: 0,
      isPrayedByMe: false,
      answeredAt: null
    });
  });

  it("빈 내용과 1000자 초과는 400", async () => {
    const empty = await member.api.post(`/api/rooms/${roomId}/posts`, { content: "   " });
    expect(empty.status).toBe(400);
    expect(empty.body.error).toBe("기도제목 내용을 입력해주세요.");

    const tooLong = await member.api.post(`/api/rooms/${roomId}/posts`, { content: "가".repeat(1001) });
    expect(tooLong.status).toBe(400);
    expect(tooLong.body.error).toBe("기도제목은 최대 1000글자까지 가능합니다.");

    expect((await member.api.post(`/api/rooms/${roomId}/posts`, { content: "가".repeat(1000) })).status).toBe(200);
  });

  it("내 글만 수정할 수 있다", async () => {
    await member.api.post(`/api/rooms/${roomId}/posts`, { content: "수정 전" });
    const target = (await posts(member)).body.posts[0];

    const byOther = await owner.api.patch(`/api/rooms/${roomId}/posts/${target.id}`, { content: "방장이 고침" });
    expect(byOther.status).toBe(404);

    expect((await member.api.patch(`/api/rooms/${roomId}/posts/${target.id}`, { content: "" })).status).toBe(400);

    expect((await member.api.patch(`/api/rooms/${roomId}/posts/${target.id}`, { content: "수정 후" })).status).toBe(200);
    expect((await posts(owner)).body.posts.find((post) => post.id === target.id)?.content).toBe("수정 후");
  });

  it("내 글만 삭제할 수 있고, 삭제한 글은 목록에서 사라지지만 DB에는 남는다(soft delete)", async () => {
    await member.api.post(`/api/rooms/${roomId}/posts`, { content: "삭제될 글" });
    const target = (await posts(member)).body.posts[0];

    expect((await owner.api.delete(`/api/rooms/${roomId}/posts/${target.id}`)).status).toBe(404);
    expect((await member.api.delete(`/api/rooms/${roomId}/posts/${target.id}`)).status).toBe(200);

    expect((await posts(owner)).body.posts.some((post) => post.id === target.id)).toBe(false);
    expect((await prisma.prayerPost.findUniqueOrThrow({ where: { id: target.id } })).deletedAt).not.toBeNull();

    // 삭제된 글은 다시 수정·삭제·기도할 수 없다.
    expect((await member.api.patch(`/api/rooms/${roomId}/posts/${target.id}`, { content: "부활" })).status).toBe(404);
    expect((await member.api.delete(`/api/rooms/${roomId}/posts/${target.id}`)).status).toBe(404);
    expect((await owner.api.post(`/api/rooms/${roomId}/posts/${target.id}/prayers`)).status).toBe(404);
  });

  it("'함께 기도'는 누를 때마다 켜지고 꺼지며, 사람별로 따로 센다", async () => {
    await member.api.post(`/api/rooms/${roomId}/posts`, { content: "함께 기도해주세요" });
    const target = (await posts(member)).body.posts[0];
    const path = `/api/rooms/${roomId}/posts/${target.id}/prayers`;

    expect((await owner.api.post(path)).body).toEqual({ prayed: true, prayerCount: 1 });
    expect((await member.api.post(path)).body).toEqual({ prayed: true, prayerCount: 2 });

    const ownerView = (await posts(owner)).body.posts.find((post) => post.id === target.id);
    expect(ownerView).toMatchObject({ prayerCount: 2, isPrayedByMe: true });

    expect((await owner.api.post(path)).body).toEqual({ prayed: false, prayerCount: 1 });
    expect((await posts(owner)).body.posts.find((post) => post.id === target.id)).toMatchObject({ prayerCount: 1, isPrayedByMe: false });
    expect((await posts(member)).body.posts.find((post) => post.id === target.id)).toMatchObject({ prayerCount: 1, isPrayedByMe: true });
  });

  it("다른 방의 글 ID로는 기도할 수 없다", async () => {
    const other = await createRoom(owner);
    await owner.api.post(`/api/rooms/${other.roomId}/posts`, { content: "다른 방 글" });
    const otherPost = await prisma.prayerPost.findFirstOrThrow({ where: { roomId: other.roomId } });

    expect((await member.api.post(`/api/rooms/${roomId}/posts/${otherPost.id}/prayers`)).status).toBe(404);
    expect((await member.api.post(`/api/rooms/${other.roomId}/posts/${otherPost.id}/prayers`)).status).toBe(403);
  });

  it("'응답됨' 표시는 글쓴이만 켜고 끌 수 있다", async () => {
    await member.api.post(`/api/rooms/${roomId}/posts`, { content: "응답을 기다립니다" });
    const target = (await posts(member)).body.posts[0];
    const path = `/api/rooms/${roomId}/posts/${target.id}/answer`;

    expect((await owner.api.post(path)).status).toBe(404);

    const on = await member.api.post<{ answeredAt: string | null }>(path);
    expect(on.status).toBe(200);
    expect(on.body.answeredAt).not.toBeNull();
    expect((await posts(owner)).body.posts.find((post) => post.id === target.id)?.answeredAt).not.toBeNull();

    const off = await member.api.post<{ answeredAt: string | null }>(path);
    expect(off.body.answeredAt).toBeNull();
  });

  it("목록은 최신순으로 take 개씩 끊어 주고 cursor 로 이어 받는다", async () => {
    const room = await createRoom(owner);
    for (let index = 1; index <= 5; index += 1) {
      await owner.api.post(`/api/rooms/${room.roomId}/posts`, { content: `글 ${index}` });
    }

    const first = await owner.api.get<{ posts: Post[]; nextCursor: string | null }>(`/api/rooms/${room.roomId}/posts?take=2`);
    expect(first.body.posts.map((post) => post.content)).toEqual(["글 5", "글 4"]);
    expect(first.body.nextCursor).toBe(first.body.posts[1].id);

    const second = await owner.api.get<{ posts: Post[]; nextCursor: string | null }>(
      `/api/rooms/${room.roomId}/posts?take=2&cursor=${first.body.nextCursor}`
    );
    expect(second.body.posts.map((post) => post.content)).toEqual(["글 3", "글 2"]);

    const last = await owner.api.get<{ posts: Post[]; nextCursor: string | null }>(
      `/api/rooms/${room.roomId}/posts?take=2&cursor=${second.body.nextCursor}`
    );
    expect(last.body.posts.map((post) => post.content)).toEqual(["글 1"]);
    expect(last.body.nextCursor).toBeNull();
  });

  it("take 는 1~50 범위로 맞추고, 숫자가 아니면 기본값을 쓴다", async () => {
    const room = await createRoom(owner);
    await prisma.prayerPost.createMany({
      data: Array.from({ length: 55 }, (_, index) => ({
        roomId: room.roomId,
        userId: owner.user.id,
        content: `대량 ${index}`,
        createdAt: new Date(Date.now() - index * 1000)
      }))
    });
    const count = async (query: string) =>
      (await owner.api.get<{ posts: Post[] }>(`/api/rooms/${room.roomId}/posts${query}`)).body.posts.length;

    expect(await count("")).toBe(50);
    expect(await count("?take=1000")).toBe(50);
    expect(await count("?take=0")).toBe(1);
    expect(await count("?take=-5")).toBe(1);
    expect(await count("?take=abc")).toBe(50);
  });

  it("날짜로 조회하면 한국 시간 기준 그날 글만 나온다", async () => {
    const room = await createRoom(owner);
    await prisma.prayerPost.createMany({
      data: [
        // KST 2026-03-10 00:30 (UTC 로는 전날 15:30)
        { roomId: room.roomId, userId: owner.user.id, content: "10일 새벽", createdAt: new Date("2026-03-09T15:30:00.000Z") },
        // KST 2026-03-10 23:30
        { roomId: room.roomId, userId: owner.user.id, content: "10일 밤", createdAt: new Date("2026-03-10T14:30:00.000Z") },
        // KST 2026-03-11 00:10
        { roomId: room.roomId, userId: owner.user.id, content: "11일 새벽", createdAt: new Date("2026-03-10T15:10:00.000Z") }
      ]
    });

    const tenth = await owner.api.get<{ posts: Post[] }>(`/api/rooms/${room.roomId}/posts?date=2026-03-10`);
    expect(tenth.body.posts.map((post) => post.content)).toEqual(["10일 밤", "10일 새벽"]);

    const eleventh = await owner.api.get<{ posts: Post[] }>(`/api/rooms/${room.roomId}/posts?date=2026-03-11`);
    expect(eleventh.body.posts.map((post) => post.content)).toEqual(["11일 새벽"]);

    expect((await owner.api.get<{ posts: Post[] }>(`/api/rooms/${room.roomId}/posts?date=${kstDateKey(400)}`)).body.posts).toEqual([]);
  });

  it.each(["2026-3-10", "20260310", "today", "2026-13-45"])("날짜 형식이 틀리면(%s) 400", async (date) => {
    const response = await owner.api.get(`/api/rooms/${roomId}/posts?date=${date}`);
    expect(response.status).toBe(400);
    expect(response.body.error).toBe("날짜 형식이 올바르지 않습니다.");
  });
});

describe("멤버 조회·내보내기·나가기", () => {
  it("멤버별 기도제목 history 를 볼 수 있다", async () => {
    const room = await createRoom(owner);
    const joiner = await createUser();
    await joiner.api.post("/api/rooms/join", { roomId: room.roomId, password: room.password });
    await joiner.api.post(`/api/rooms/${room.roomId}/posts`, { content: "멤버의 글" });
    await owner.api.post(`/api/rooms/${room.roomId}/posts`, { content: "방장의 글" });

    const history = await owner.api.get<{ posts: Post[] }>(`/api/rooms/${room.roomId}/members/${await memberIdOf(room.roomId, joiner)}`);
    expect(history.status).toBe(200);
    expect(history.body.posts.map((post) => post.content)).toEqual(["멤버의 글"]);
    expect(history.body.posts[0].authorNickname).toBe(joiner.nickname);

    expect((await outsider.api.get(`/api/rooms/${room.roomId}/members/${await memberIdOf(room.roomId, joiner)}`)).status).toBe(403);
    expect((await owner.api.get(`/api/rooms/${room.roomId}/members/no-such-member`)).status).toBe(404);
  });

  it("방장만 멤버를 내보낼 수 있고, 방장 자신은 내보낼 수 없다", async () => {
    const room = await createRoom(owner);
    const [first, second] = await Promise.all([createUser(), createUser()]);
    await first.api.post("/api/rooms/join", { roomId: room.roomId, password: room.password });
    await second.api.post("/api/rooms/join", { roomId: room.roomId, password: room.password });
    const secondMemberId = await memberIdOf(room.roomId, second);

    const byMember = await first.api.delete(`/api/rooms/${room.roomId}/members/${secondMemberId}`);
    expect(byMember.status).toBe(403);
    expect(byMember.body.error).toBe("방장만 내보낼 수 있습니다.");

    const kickOwner = await owner.api.delete(`/api/rooms/${room.roomId}/members/${await memberIdOf(room.roomId, owner)}`);
    expect(kickOwner.status).toBe(400);

    expect((await owner.api.delete(`/api/rooms/${room.roomId}/members/no-such-member`)).status).toBe(400);
    expect((await owner.api.delete(`/api/rooms/${room.roomId}/members/${secondMemberId}`)).status).toBe(200);
    // 이미 내보낸 멤버를 다시 내보낼 수는 없다.
    expect((await owner.api.delete(`/api/rooms/${room.roomId}/members/${secondMemberId}`)).status).toBe(400);
  });

  it("내보내진 사람은 방을 볼 수 없고 비밀번호를 알아도 다시 들어올 수 없다", async () => {
    const room = await createRoom(owner);
    const kicked = await createUser();
    await kicked.api.post("/api/rooms/join", { roomId: room.roomId, password: room.password });
    await owner.api.delete(`/api/rooms/${room.roomId}/members/${await memberIdOf(room.roomId, kicked)}`);

    expect((await kicked.api.get(`/api/rooms/${room.roomId}/posts`)).status).toBe(403);
    expect((await kicked.api.get<{ rooms: Array<{ id: string }> }>("/api/rooms")).body.rooms.some((item) => item.id === room.roomId)).toBe(false);

    const rejoin = await kicked.api.post("/api/rooms/join", { roomId: room.roomId, password: room.password });
    expect(rejoin.status).toBe(403);
    expect(rejoin.body.error).toBe("내보내기된 방에는 다시 입장할 수 없습니다.");
  });

  it("멤버는 방을 나갈 수 있고, 다시 들어오려면 비밀번호가 필요하다", async () => {
    const room = await createRoom(owner);
    const leaver = await createUser();
    await leaver.api.post("/api/rooms/join", { roomId: room.roomId, password: room.password });

    expect((await leaver.api.post(`/api/rooms/${room.roomId}/leave`)).status).toBe(200);
    expect((await leaver.api.get(`/api/rooms/${room.roomId}/posts`)).status).toBe(403);
    // 이미 나간 방은 다시 나갈 수 없다.
    expect((await leaver.api.post(`/api/rooms/${room.roomId}/leave`)).status).toBe(403);

    expect((await leaver.api.post("/api/rooms/join", { roomId: room.roomId })).status).toBe(401);
    expect((await leaver.api.post("/api/rooms/join", { roomId: room.roomId, password: room.password })).status).toBe(200);
    expect((await leaver.api.get(`/api/rooms/${room.roomId}/posts`)).status).toBe(200);
    expect(await prisma.roomMember.count({ where: { roomId: room.roomId, userId: leaver.user.id } })).toBe(1);
  });

  it("방장은 방을 나갈 수 없다", async () => {
    const response = await owner.api.post(`/api/rooms/${roomId}/leave`);
    expect(response.status).toBe(400);
    expect(response.body.error).toBe("방장은 방 나가기 대신 방 삭제만 가능합니다.");
  });
});

describe("방 공유용 비밀번호 확인", () => {
  it("멤버가 맞는 비밀번호를 넣어야 통과한다", async () => {
    const path = `/api/rooms/${roomId}/password`;
    expect((await member.api.post(path, { password })).status).toBe(200);
    expect((await member.api.post(path, { password: "wrong" })).status).toBe(401);
    expect((await member.api.post(path, {})).status).toBe(400);
    expect((await member.api.post(path, "not json")).status).toBe(400);
    expect((await outsider.api.post(path, { password })).status).toBe(403);
  });
});

describe("방 관리 (방장)", () => {
  it("방장만 제목·설명을 바꿀 수 있다", async () => {
    const room = await createRoom(owner);
    const joiner = await createUser();
    await joiner.api.post("/api/rooms/join", { roomId: room.roomId, password: room.password });

    expect((await joiner.api.patch(`/api/rooms/${room.roomId}`, { title: "멤버가 바꿈", description: "x" })).status).toBe(403);
    expect((await outsider.api.patch(`/api/rooms/${room.roomId}`, { title: "외부인", description: "x" })).status).toBe(403);
    expect((await owner.api.patch(`/api/rooms/${room.roomId}`, { title: " ", description: "x" })).status).toBe(400);
    expect((await owner.api.patch(`/api/rooms/${room.roomId}`, { title: "새 제목" })).status).toBe(400);

    const nextTitle = unique("바뀐제목");
    expect((await owner.api.patch(`/api/rooms/${room.roomId}`, { title: nextTitle, description: "바뀐 설명" })).status).toBe(200);
    expect(await prisma.prayerRoom.findUniqueOrThrow({ where: { id: room.roomId } })).toMatchObject({ title: nextTitle, description: "바뀐 설명" });
  });

  it("비밀번호를 비워 두면 유지되고, 입력하면 새 비밀번호로만 입장된다", async () => {
    const room = await createRoom(owner, unique("비번방"), "old-pass");
    const joiner = await createUser();

    await owner.api.patch(`/api/rooms/${room.roomId}`, { title: room.title, description: "설명", password: "" });
    expect((await joiner.api.post(`/api/rooms/join`, { roomId: room.roomId, password: "wrong" })).status).toBe(401);

    await owner.api.patch(`/api/rooms/${room.roomId}`, { title: room.title, description: "설명", password: "new-pass" });
    expect((await joiner.api.post("/api/rooms/join", { roomId: room.roomId, password: "old-pass" })).status).toBe(401);
    expect((await joiner.api.post("/api/rooms/join", { roomId: room.roomId, password: "new-pass" })).status).toBe(200);
  });

  it("방 삭제는 방장이 방 이름을 정확히 입력해야 한다", async () => {
    const room = await createRoom(owner);
    const joiner = await createUser();
    await joiner.api.post("/api/rooms/join", { roomId: room.roomId, password: room.password });

    expect((await joiner.api.delete(`/api/rooms/${room.roomId}`, { title: room.title })).status).toBe(403);
    expect((await owner.api.delete(`/api/rooms/${room.roomId}`, { title: room.title + "x" })).status).toBe(400);
    expect((await owner.api.delete(`/api/rooms/${room.roomId}`)).status).toBe(400);
    expect((await prisma.prayerRoom.findUniqueOrThrow({ where: { id: room.roomId } })).deletedAt).toBeNull();
  });

  it("삭제한 방은 목록·검색·입장·글 조회에서 모두 사라진다", async () => {
    const room = await createRoom(owner);
    const joiner = await createUser();
    await joiner.api.post("/api/rooms/join", { roomId: room.roomId, password: room.password });
    await joiner.api.post(`/api/rooms/${room.roomId}/posts`, { content: "삭제 전 글" });

    expect((await owner.api.delete(`/api/rooms/${room.roomId}`, { title: room.title })).status).toBe(200);

    expect((await joiner.api.get<{ rooms: Array<{ id: string }> }>("/api/rooms")).body.rooms.some((item) => item.id === room.roomId)).toBe(false);
    expect((await joiner.api.get<{ rooms: unknown[] }>("/api/rooms/search?q=" + encodeURIComponent(room.title))).body.rooms).toEqual([]);
    expect((await outsider.api.post("/api/rooms/join", { roomId: room.roomId, password: room.password })).status).toBe(404);
    expect((await joiner.api.get(`/api/rooms/${room.roomId}/posts`)).status).toBe(403);
    expect((await joiner.api.get("/pray-room/" + room.roomId)).status).toBe(404);
    expect((await owner.api.delete(`/api/rooms/${room.roomId}`, { title: room.title })).status).toBe(403);

    // soft delete: 행과 글은 남아 있다.
    expect((await prisma.prayerRoom.findUniqueOrThrow({ where: { id: room.roomId } })).deletedAt).not.toBeNull();
    expect(await prisma.prayerPost.count({ where: { roomId: room.roomId } })).toBe(1);
  });
});

describe("비로그인", () => {
  it("방 안쪽 API는 모두 로그인으로 보낸다", async () => {
    for (const response of [
      await anon.get(`/api/rooms/${roomId}/posts`),
      await anon.post(`/api/rooms/${roomId}/posts`, { content: "x" }),
      await anon.post("/api/rooms/join", { roomId, password }),
      await anon.post(`/api/rooms/${roomId}/leave`),
      await anon.delete(`/api/rooms/${roomId}`, { title })
    ]) {
      expect(response.location).toBe("/login");
    }
  });
});
