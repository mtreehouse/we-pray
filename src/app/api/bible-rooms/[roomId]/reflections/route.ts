import { NextResponse } from "next/server";
import { requireBibleRoomMember, requireNickname } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import { validateBibleReflection } from "@/lib/validation";
import { toDateKey } from "@/lib/bible-plan";
import { normalizeVerseNumbers, reflectionVerseContents, reflectionVerseFilter, reflectionVerseKey, reflectionVerseNumbers } from "@/lib/reflection-verses";
import { findReflectionPlanDate } from "@/lib/bible-plan-orders";

type Params = {
  params: Promise<{ roomId: string }>;
};

function findPlanDate(
  plans: Array<{ readingDate: Date; bookCode: string; startChapter: number; endChapter: number }>,
  reflection: { bookCode: string; chapter: number; createdAt: Date }
) {
  const planDate = findReflectionPlanDate(plans, reflection);
  return planDate ? toDateKey(planDate) : null;
}

function createReactionSummary(
  reflectionIds: string[],
  reactionCounts: Array<{ reflectionId: string; type: "LIKE" | "HEART" | "PRAY"; _count: { _all: number } }>,
  myReactions: Array<{ reflectionId: string; type: "LIKE" | "HEART" | "PRAY" }>
) {
  const summary = new Map<string, { prayCount: number; likeCount: number; heartCount: number; isPrayedByMe: boolean; isLikedByMe: boolean; isHeartedByMe: boolean }>();

  for (const reflectionId of reflectionIds) {
    summary.set(reflectionId, { prayCount: 0, likeCount: 0, heartCount: 0, isPrayedByMe: false, isLikedByMe: false, isHeartedByMe: false });
  }

  for (const item of reactionCounts) {
    const target = summary.get(item.reflectionId);
    if (!target) continue;

    if (item.type === "PRAY") target.prayCount = item._count._all;
    if (item.type === "LIKE") target.likeCount = item._count._all;
    if (item.type === "HEART") target.heartCount = item._count._all;
  }

  for (const item of myReactions) {
    const target = summary.get(item.reflectionId);
    if (!target) continue;

    if (item.type === "PRAY") target.isPrayedByMe = true;
    if (item.type === "LIKE") target.isLikedByMe = true;
    if (item.type === "HEART") target.isHeartedByMe = true;
  }

  return summary;
}

export async function GET(req: Request, { params }: Params) {
  const user = await requireNickname();
  const { roomId } = await params;
  const member = await requireBibleRoomMember(roomId, user.id);

  if (!member) {
    return NextResponse.json({ error: "성경방 멤버만 조회할 수 있습니다." }, { status: 403 });
  }

  const { searchParams } = new URL(req.url);
  const cursor = searchParams.get("cursor") || undefined;
  const requestedTake = Number(searchParams.get("take") ?? 50);
  const take = Number.isFinite(requestedTake) ? Math.min(Math.max(requestedTake, 1), 50) : 50;

  const reflections = await prisma.bibleReflection.findMany({
    where: { roomId, deletedAt: null },
    select: {
      id: true,
      bookCode: true,
      chapter: true,
      verse: true,
      verses: true,
      content: true,
      createdAt: true,
      userId: true,
      user: { select: { nickname: true } }
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: take + 1,
    ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {})
  });

  const hasMore = reflections.length > take;
  const items = hasMore ? reflections.slice(0, take) : reflections;
  const passageFilters = items.map(reflectionVerseFilter);
  const reflectionIds = items.map((reflection) => reflection.id);
  const [verses, plans, reactionCounts, myReactions] = await Promise.all([
    passageFilters.length
      ? prisma.bibleVerse.findMany({
          where: { OR: passageFilters },
          select: {
            bookCode: true,
            bookName: true,
            chapter: true,
            verse: true,
            content: true
          }
        })
      : Promise.resolve([]),
    prisma.biblePlan.findMany({
      where: { roomId },
      select: { readingDate: true, bookCode: true, startChapter: true, endChapter: true },
      orderBy: { readingDate: "asc" }
    }),
    reflectionIds.length
      ? prisma.bibleReflectionReaction.groupBy({
          by: ["reflectionId", "type"],
          where: { reflectionId: { in: reflectionIds } },
          _count: { _all: true }
        })
      : Promise.resolve([]),
    reflectionIds.length
      ? prisma.bibleReflectionReaction.findMany({
          where: { reflectionId: { in: reflectionIds }, userId: user.id },
          select: { reflectionId: true, type: true }
        })
      : Promise.resolve([])
  ]);
  const verseMap = new Map(
    verses.map((verse) => [reflectionVerseKey(verse.bookCode, verse.chapter, verse.verse), verse])
  );
  const reactionSummary = createReactionSummary(reflectionIds, reactionCounts, myReactions);

  const responseItems = items
    .map((reflection) => ({
      reflection,
      verse: verseMap.get(reflectionVerseKey(reflection.bookCode, reflection.chapter, reflection.verse)),
      planDate: findPlanDate(plans, reflection)
    }))
    .sort((a, b) => {
      const planDateCompare = (b.planDate ?? "").localeCompare(a.planDate ?? "");
      if (planDateCompare !== 0) return planDateCompare;
      return new Date(b.reflection.createdAt).getTime() - new Date(a.reflection.createdAt).getTime();
    });

  return NextResponse.json({
    reflections: responseItems.map(({ reflection, verse, planDate }) => {
      return {
        id: reflection.id,
        bookCode: reflection.bookCode,
        bookName: verse?.bookName ?? reflection.bookCode,
        chapter: reflection.chapter,
        verse: reflection.verse,
        verses: reflectionVerseNumbers(reflection),
        verseContent: verse?.content ?? null,
        verseContents: reflectionVerseContents(reflection, verseMap),
        planDate,
        content: reflection.content,
        createdAt: reflection.createdAt,
        userId: reflection.userId,
        authorNickname: reflection.user.nickname,
        isMine: reflection.userId === user.id,
        ...(reactionSummary.get(reflection.id) ?? { prayCount: 0, likeCount: 0, heartCount: 0, isPrayedByMe: false, isLikedByMe: false, isHeartedByMe: false })
      };
    }),
    nextCursor: hasMore ? items[items.length - 1]?.id ?? null : null
  });
}

export async function POST(req: Request, { params }: Params) {
  const user = await requireNickname();
  const { roomId } = await params;
  const member = await requireBibleRoomMember(roomId, user.id);

  if (!member) {
    return NextResponse.json({ error: "성경방 멤버만 작성할 수 있습니다." }, { status: 403 });
  }

  const body = (await req.json()) as {
    bookCode?: string;
    chapter?: number;
    verse?: number;
    verses?: number[];
    content?: string;
  };
  const content = body.content?.trim() ?? "";
  const error = validateBibleReflection(content);

  if (error) {
    return NextResponse.json({ error }, { status: 400 });
  }

  // 한 장 안에서 여러 절을 고를 수 있다. 예전처럼 verse 하나만 보내도 된다.
  const verseNumbers = normalizeVerseNumbers(body.verses ?? [body.verse]);

  if (typeof body.bookCode !== "string" || !body.bookCode || !Number.isInteger(body.chapter) || !verseNumbers) {
    return NextResponse.json({ error: "묵상할 구절을 선택해주세요." }, { status: 400 });
  }

  const selectedVerses = await prisma.bibleVerse.findMany({
    where: { bookCode: body.bookCode, chapter: body.chapter!, verse: { in: verseNumbers } },
    select: { bookCode: true, bookName: true, chapter: true, verse: true, content: true },
    orderBy: { verse: "asc" }
  });

  if (selectedVerses.length !== verseNumbers.length) {
    return NextResponse.json({ error: "존재하지 않는 성경 구절입니다." }, { status: 404 });
  }

  const verse = selectedVerses[0];

  const matchingPlans = await prisma.biblePlan.findMany({
    where: {
      roomId,
      bookCode: verse.bookCode,
      startChapter: { lte: verse.chapter },
      endChapter: { gte: verse.chapter }
    },
    select: { readingDate: true, bookCode: true, startChapter: true, endChapter: true }
  });
  // 같은 장을 두 번 읽는 방식에서는 오늘과 가까운 날의 플랜으로 본다.
  const planDate = findReflectionPlanDate(matchingPlans, { bookCode: verse.bookCode, chapter: verse.chapter, createdAt: new Date() });

  if (!planDate) {
    return NextResponse.json({ error: "이 성경방의 통독 플랜에 포함되지 않은 구절입니다." }, { status: 400 });
  }

  const reflection = await prisma.bibleReflection.create({
    data: {
      roomId,
      userId: user.id,
      bookCode: verse.bookCode,
      chapter: verse.chapter,
      verse: verse.verse,
      verses: verseNumbers,
      content
    },
    select: { id: true }
  });

  return NextResponse.json({
    reflectionId: reflection.id,
    reflection: {
      id: reflection.id,
      bookCode: verse.bookCode,
      bookName: verse.bookName,
      chapter: verse.chapter,
      verse: verse.verse,
      verses: verseNumbers,
      verseContent: verse.content,
      verseContents: selectedVerses.map((item) => ({ verse: item.verse, content: item.content })),
      planDate: toDateKey(planDate),
      content,
      createdAt: new Date().toISOString(),
      userId: user.id,
      authorNickname: user.nickname,
      isMine: true,
      prayCount: 0,
      likeCount: 0,
      heartCount: 0,
      isPrayedByMe: false,
      isLikedByMe: false,
      isHeartedByMe: false
    }
  });
}
