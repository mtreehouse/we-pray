import { NextResponse } from "next/server";
import { todayDateKey } from "@/lib/bible-plan";
import {
  buildCertificateStatus,
  canIssueCertificate,
  CERTIFICATE_NAME_MAX_LENGTH,
  CERTIFICATE_VERSE,
  formatCertificateNumber,
  kstDateKeyOf,
  normalizeCertificateName
} from "@/lib/bible-certificate";
import { requireBibleRoomMember, requireNickname } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import { verseContentText } from "@/lib/verse-content";

type Params = {
  params: Promise<{ roomId: string }>;
};

type CertificateRow = { serial: number; name: string; issuedAt: Date; createdAt: Date };

function certificateView(row: CertificateRow | null) {
  if (!row) return null;
  return {
    number: formatCertificateNumber(row.serial, row.createdAt),
    name: row.name,
    issuedDate: kstDateKeyOf(row.issuedAt)
  };
}

const certificateSelect = { serial: true, name: true, issuedAt: true, createdAt: true } as const;

async function loadCertificateState(roomId: string, userId: string) {
  const [room, plans, completed, reflections, certificate, verse] = await Promise.all([
    prisma.bibleRoom.findUniqueOrThrow({
      where: { id: roomId },
      select: { title: true, scope: true, planType: true }
    }),
    prisma.biblePlan.findMany({
      where: { roomId },
      select: { readingDate: true, bookCode: true, startChapter: true, endChapter: true }
    }),
    prisma.bibleProgress.findMany({
      where: { roomId, userId, isCompleted: true },
      select: { readingDate: true }
    }),
    prisma.bibleReflection.findMany({
      where: { roomId, userId, deletedAt: null },
      select: { bookCode: true, chapter: true, createdAt: true }
    }),
    prisma.bibleCertificate.findUnique({
      where: { roomId_userId: { roomId, userId } },
      select: certificateSelect
    }),
    // 증서에 넣는 구절은 서버 DB 에서만 읽는다(본문은 저장소에 두지 않는다).
    prisma.bibleVerse.findFirst({
      where: { bookCode: CERTIFICATE_VERSE.bookCode, chapter: CERTIFICATE_VERSE.chapter, verse: CERTIFICATE_VERSE.verse },
      select: { content: true }
    })
  ]);

  const status = buildCertificateStatus(
    plans,
    completed.map((item) => item.readingDate),
    reflections,
    todayDateKey()
  );
  const verseText = verse ? verseContentText(verse.content, "ko_krv", "ko_krv") : "";

  return {
    status,
    certificate,
    details: {
      roomTitle: room.title,
      scope: room.scope,
      planType: room.planType,
      startDate: status.startDate,
      endDate: status.endDate,
      bookCount: status.bookCount,
      chapterCount: status.chapterCount,
      verse: verseText ? { text: verseText, citation: CERTIFICATE_VERSE.citation } : null
    }
  };
}

function responseBody(state: Awaited<ReturnType<typeof loadCertificateState>>, certificate: CertificateRow | null) {
  return {
    status: {
      planCompleted: state.status.planCompleted,
      readingComplete: state.status.readingComplete,
      sharingComplete: state.status.sharingComplete,
      totalDays: state.status.totalDays,
      readDays: state.status.readDays,
      sharedDays: state.status.sharedDays,
      canIssue: canIssueCertificate(state.status)
    },
    details: state.details,
    certificate: certificateView(certificate)
  };
}

export async function GET(_req: Request, { params }: Params) {
  const user = await requireNickname();
  const { roomId } = await params;
  const member = await requireBibleRoomMember(roomId, user.id);

  if (!member) {
    return NextResponse.json({ error: "성경방 멤버만 조회할 수 있습니다." }, { status: 403 });
  }

  const state = await loadCertificateState(roomId, user.id);
  return NextResponse.json(responseBody(state, state.certificate));
}

export async function POST(req: Request, { params }: Params) {
  const user = await requireNickname();
  const { roomId } = await params;
  const member = await requireBibleRoomMember(roomId, user.id);

  if (!member) {
    return NextResponse.json({ error: "성경방 멤버만 발급받을 수 있습니다." }, { status: 403 });
  }

  const body = (await req.json().catch(() => ({}))) as { name?: unknown };
  const name = normalizeCertificateName(body.name);

  if (!name) {
    return NextResponse.json(
      { error: `증서에 넣을 이름을 ${CERTIFICATE_NAME_MAX_LENGTH}자 이내로 입력해주세요.` },
      { status: 400 }
    );
  }

  const state = await loadCertificateState(roomId, user.id);

  if (!canIssueCertificate(state.status)) {
    return NextResponse.json(
      { error: "통독이 끝난 방에서 말씀 읽기를 모두 채운 뒤에 발급받을 수 있습니다." },
      { status: 409 }
    );
  }

  // 처음이면 새 번호로 만들고, 이미 있으면 번호는 그대로 두고 이름과 발급일만 바꾼다.
  const certificate = await prisma.bibleCertificate.upsert({
    where: { roomId_userId: { roomId, userId: user.id } },
    create: { roomId, userId: user.id, name },
    update: { name, issuedAt: new Date() },
    select: certificateSelect
  });

  return NextResponse.json(responseBody(state, certificate));
}
