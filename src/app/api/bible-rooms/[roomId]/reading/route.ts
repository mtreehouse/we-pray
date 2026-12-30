import { NextResponse } from "next/server";
import { parseDateKey, toDateKey } from "@/lib/bible-plan";
import { requireBibleRoomMember, requireNickname } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import { reflectionVerseNumbers } from "@/lib/reflection-verses";
import { segmentIncludesVerse } from "@/lib/bible-plan-orders";

type Params = {
  params: Promise<{ roomId: string }>;
};

function verseKey(bookCode: string, chapter: number, verse: number) {
  return `${bookCode}:${chapter}:${verse}`;
}

export async function GET(req: Request, { params }: Params) {
  const user = await requireNickname();
  const { roomId } = await params;
  const member = await requireBibleRoomMember(roomId, user.id);

  if (!member) {
    return NextResponse.json({ error: "성경방 멤버만 조회할 수 있습니다." }, { status: 403 });
  }

  const { searchParams } = new URL(req.url);
  const readingDate = parseDateKey(searchParams.get("date") ?? "");

  if (!readingDate) {
    return NextResponse.json({ error: "조회할 날짜를 YYYY-MM-DD 형식으로 입력해주세요." }, { status: 400 });
  }

  const plans = await prisma.biblePlan.findMany({
    where: { roomId, readingDate },
    select: {
      id: true,
      bookCode: true,
      startChapter: true,
      endChapter: true,
      startVerse: true,
      endVerse: true
    },
    orderBy: [{ sortOrder: "asc" }, { bookCode: "asc" }, { startChapter: "asc" }]
  });

  if (plans.length === 0) {
    return NextResponse.json({ date: toDateKey(readingDate), plans: [], chapters: [] });
  }

  const planFilters = plans.map((plan) => ({
    bookCode: plan.bookCode,
    chapter: { gte: plan.startChapter, lte: plan.endChapter }
  }));

  const [verses, roomReflections] = await Promise.all([
    prisma.bibleVerse.findMany({
      where: { OR: planFilters },
      select: {
        bookNumber: true,
        bookCode: true,
        bookName: true,
        chapter: true,
        verse: true,
        content: true
      },
      orderBy: [{ bookNumber: "asc" }, { chapter: "asc" }, { verse: "asc" }]
    }),
    prisma.bibleReflection.findMany({
      where: {
        roomId,
        deletedAt: null,
        OR: planFilters
      },
      select: {
        id: true,
        userId: true,
        bookCode: true,
        chapter: true,
        verse: true,
        verses: true
      },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }]
    })
  ]);

  const reflectionMap = new Map<string, { count: number; myReflectionId: string | null }>();
  // 여러 절을 고른 묵상은 고른 절마다 표시한다.
  for (const reflection of roomReflections) {
    for (const verse of reflectionVerseNumbers(reflection)) {
      const key = verseKey(reflection.bookCode, reflection.chapter, verse);
      const current = reflectionMap.get(key) ?? { count: 0, myReflectionId: null };
      current.count += 1;
      if (reflection.userId === user.id) current.myReflectionId = reflection.id;
      reflectionMap.set(key, current);
    }
  }

  const chapterMap = new Map<string, {
    bookCode: string;
    bookName: string;
    chapter: number;
    verses: Array<{
      verse: number;
      content: unknown;
      reflectionCount: number;
      myReflectionId: string | null;
    }>;
  }>();

  // 장의 일부만 읽는 날에는 그 절만 보여주고, 장은 플랜에 적힌 순서대로 늘어놓는다.
  const planOf = (bookCode: string, chapter: number) =>
    plans.findIndex((plan) => plan.bookCode === bookCode && plan.startChapter <= chapter && plan.endChapter >= chapter);

  for (const verse of verses) {
    const plan = plans[planOf(verse.bookCode, verse.chapter)];
    if (plan && !segmentIncludesVerse(plan, verse.chapter, verse.verse)) continue;

    const chapterKey = `${verse.bookCode}:${verse.chapter}`;
    const grouped = chapterMap.get(chapterKey) ?? {
      bookCode: verse.bookCode,
      bookName: verse.bookName,
      chapter: verse.chapter,
      verses: []
    };
    const reflection = reflectionMap.get(verseKey(verse.bookCode, verse.chapter, verse.verse));

    grouped.verses.push({
      verse: verse.verse,
      content: verse.content,
      reflectionCount: reflection?.count ?? 0,
      myReflectionId: reflection?.myReflectionId ?? null
    });
    chapterMap.set(chapterKey, grouped);
  }

  return NextResponse.json({
    date: toDateKey(readingDate),
    plans,
    chapters: [...chapterMap.values()]
      .map((chapter, index) => ({ chapter, index, plan: planOf(chapter.bookCode, chapter.chapter) }))
      .sort((a, b) => a.plan - b.plan || a.index - b.index)
      .map((item) => item.chapter)
  });
}
