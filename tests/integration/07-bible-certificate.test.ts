import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { anon, createUser, kstDateKey, prisma, unique, type TestUser } from "../helpers/integration";
import { finishRoom, readAllDays, shareAllDays } from "../helpers/finished-room";

type CertificateResponse = {
  status: {
    planCompleted: boolean;
    readingComplete: boolean;
    sharingComplete: boolean;
    totalDays: number;
    readDays: number;
    sharedDays: number;
    canIssue: boolean;
  };
  details: {
    roomTitle: string;
    scope: string;
    planType: string;
    startDate: string | null;
    endDate: string | null;
    bookCount: number;
    chapterCount: number;
    verse: { text: string; citation: string } | null;
  };
  certificate: { number: string; name: string; issuedDate: string } | null;
};

let owner: TestUser;
let reader: TestUser;
let outsider: TestUser;
let room: { roomId: string; title: string; password: string };
let path: string;

async function createRoom(user: TestUser) {
  const input = {
    title: unique("완주방"),
    description: "함께 통독해요",
    password: "bible-1234",
    scope: "NEW_TESTAMENT",
    durationMonths: 1,
    excludeSunday: false,
    planType: "SEQUENTIAL"
  };
  const response = await user.api.post<{ roomId: string }>("/api/bible-rooms", input);
  expect(response.status, JSON.stringify(response.body)).toBe(200);
  return { roomId: response.body.roomId, title: input.title, password: input.password };
}

beforeAll(async () => {
  [owner, reader, outsider] = await Promise.all([createUser(), createUser(), createUser()]);
  room = await createRoom(owner);
  path = `/api/bible-rooms/${room.roomId}/certificate`;
  await reader.api.post("/api/bible-rooms/join", { roomId: room.roomId, password: room.password });
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("통독 완주 증서", () => {
  it("진행 중인 방에서는 읽기를 다 채워도 발급할 수 없다", async () => {
    await readAllDays(room.roomId, owner.user.id);
    const state = await owner.api.get<CertificateResponse>(path);
    expect(state.status).toBe(200);
    expect(state.body.status).toMatchObject({ planCompleted: false, readingComplete: true, canIssue: false });
    expect(state.body.certificate).toBeNull();

    const issued = await owner.api.post(path, { name: "홍길동" });
    expect(issued.status).toBe(409);
    expect(await prisma.bibleCertificate.count({ where: { roomId: room.roomId } })).toBe(0);
  });

  it("통독이 끝난 방이라도 읽기가 하루라도 빠지면 발급할 수 없다", async () => {
    await finishRoom(room.roomId);
    const totalDays = await readAllDays(room.roomId, reader.user.id, 5);

    const state = await reader.api.get<CertificateResponse>(path);
    expect(state.body.status).toMatchObject({ planCompleted: true, readingComplete: false, canIssue: false, totalDays, readDays: 5 });
    expect((await reader.api.post(path, { name: "홍길동" })).status).toBe(409);
  });

  it("읽기를 모두 채우면 이름을 넣어 발급받는다", async () => {
    await readAllDays(room.roomId, reader.user.id);

    const before = await reader.api.get<CertificateResponse>(path);
    expect(before.body.status).toMatchObject({ planCompleted: true, readingComplete: true, sharingComplete: false, canIssue: true });
    expect(before.body.certificate).toBeNull();
    expect(before.body.details).toMatchObject({ roomTitle: room.title, scope: "NEW_TESTAMENT", planType: "SEQUENTIAL", bookCount: 27, chapterCount: 260 });
    expect(before.body.details.startDate! < before.body.details.endDate!).toBe(true);
    expect(before.body.details.endDate! < kstDateKey(0)).toBe(true);
    // 구절은 서버 DB 에 있을 때만 내려온다.
    if (before.body.details.verse) expect(before.body.details.verse.citation).toBe("시편 119:105");

    const issued = await reader.api.post<CertificateResponse>(path, { name: "  홍  길동 " });
    expect(issued.status).toBe(200);
    expect(issued.body.certificate).toMatchObject({ name: "홍 길동", issuedDate: kstDateKey(0) });
    expect(issued.body.certificate!.number).toMatch(/^WP-\d{4}-\d{6}$/);

    const after = await reader.api.get<CertificateResponse>(path);
    expect(after.body.certificate).toEqual(issued.body.certificate);
  });

  it("이름이 비었거나 20자를 넘으면 400", async () => {
    expect((await reader.api.post(path, { name: "   " })).status).toBe(400);
    expect((await reader.api.post(path, { name: "가".repeat(21) })).status).toBe(400);
    expect((await reader.api.post(path, {})).status).toBe(400);
    expect((await reader.api.post(path, "not-json")).status).toBe(400);
  });

  it("다시 발급하면 번호는 그대로이고 이름과 발급일만 바뀐다", async () => {
    const first = (await reader.api.get<CertificateResponse>(path)).body.certificate!;
    // 예전에 발급받은 것처럼 발급일을 과거로 돌려 둔다.
    await prisma.bibleCertificate.update({
      where: { roomId_userId: { roomId: room.roomId, userId: reader.user.id } },
      data: { issuedAt: new Date("2026-01-05T03:00:00.000Z") }
    });
    expect((await reader.api.get<CertificateResponse>(path)).body.certificate).toMatchObject({ number: first.number, issuedDate: "2026-01-05" });

    const again = await reader.api.post<CertificateResponse>(path, { name: "김은혜" });
    expect(again.status).toBe(200);
    expect(again.body.certificate).toEqual({ number: first.number, name: "김은혜", issuedDate: kstDateKey(0) });
    expect(await prisma.bibleCertificate.count({ where: { roomId: room.roomId, userId: reader.user.id } })).toBe(1);
  });

  it("사람마다 번호가 다르고, 나중에 발급한 사람의 번호가 더 크다", async () => {
    const mine = (await reader.api.get<CertificateResponse>(path)).body.certificate!;
    // 방장의 읽기 기록은 플랜을 과거로 옮기기 전 날짜라, 옮긴 날짜로 다시 채운다.
    await readAllDays(room.roomId, owner.user.id);
    const other = await owner.api.post<CertificateResponse>(path, { name: "방장" });
    expect(other.status).toBe(200);
    expect(other.body.certificate!.number).not.toBe(mine.number);
    expect(Number(other.body.certificate!.number.slice(-6))).toBeGreaterThan(Number(mine.number.slice(-6)));
  });

  it("나중에 나눔까지 모두 채우면 번호는 그대로이고 나눔 완주로 바뀐다", async () => {
    const before = await reader.api.get<CertificateResponse>(path);
    expect(before.body.status.sharingComplete).toBe(false);

    await shareAllDays(room.roomId, reader.user.id);
    const after = await reader.api.get<CertificateResponse>(path);
    expect(after.body.status).toMatchObject({ sharingComplete: true, sharedDays: after.body.status.totalDays });
    expect(after.body.certificate!.number).toBe(before.body.certificate!.number);
    // 다른 사람의 나눔은 내 완주에 들어가지 않는다.
    expect((await owner.api.get<CertificateResponse>(path)).body.status).toMatchObject({ sharingComplete: false, sharedDays: 0 });
  });

  it("멤버가 아니면 403, 로그인하지 않으면 로그인으로 보낸다", async () => {
    expect((await outsider.api.get(path)).status).toBe(403);
    expect((await outsider.api.post(path, { name: "홍길동" })).status).toBe(403);
    expect((await anon.get(path)).location).toBe("/login");
    expect((await anon.post(path, { name: "홍길동" })).location).toBe("/login");
  });
});
