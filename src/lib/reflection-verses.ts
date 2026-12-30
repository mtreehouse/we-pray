// 묵상(나눔)에 인용한 절 목록을 다루는 공용 함수. Prisma 를 쓰지 않으므로 클라이언트에서도 쓸 수 있다.
//
// 묵상 한 건은 한 장 안의 절 여러 개를 가리킬 수 있다(BibleReflection.verses).
// verses 가 비어 있으면 예전 방식대로 verse 한 절만 가리킨다.

import { hasVerseTranslation, verseContentLabel, verseContentText } from "@/lib/verse-content";

export type ReflectionVerseItem = { verse: number; content: unknown };

/** 요청으로 받은 절 목록을 중복 없이 오름차순으로 정리한다. 올바르지 않으면 null. */
export function normalizeVerseNumbers(input: unknown): number[] | null {
  if (!Array.isArray(input) || input.length === 0) return null;
  if (!input.every((value) => Number.isInteger(value) && value >= 1)) return null;
  return [...new Set(input as number[])].sort((a, b) => a - b);
}

/** 묵상이 가리키는 절 번호 목록. */
export function reflectionVerseNumbers(reflection: { verse: number; verses?: number[] | null }) {
  return reflection.verses?.length ? [...reflection.verses].sort((a, b) => a - b) : [reflection.verse];
}

/** 절 번호 목록을 "2-4, 8" 처럼 묶는다. */
export function formatVerseNumbers(verses: number[]) {
  return formatRanges(verses.map((verse) => ({ start: verse, end: verse })));
}

/**
 * 선택한 번역본으로 보여줄 절만 남긴다. 그 번역본에 없는 절(다른 번역본에서만 따로 나뉜 절)은 뺀다.
 * 하나도 남지 않으면 그대로 둔다(다른 번역본 본문으로 대신 보여준다).
 */
export function shownReflectionVerses<T extends ReflectionVerseItem>(items: T[], translation: string): T[] {
  const sorted = [...items].sort((a, b) => a.verse - b.verse);
  const shown = sorted.filter((item) => hasVerseTranslation(item.content, translation));
  return shown.length ? shown : sorted;
}

/** 인용 표기의 절 부분. 연속된 절은 묶는다: "2-4, 8". 묶인 절("12-13")도 범위로 합친다. */
export function reflectionVerseCitation(items: ReflectionVerseItem[], translation: string, fallbackTranslation: string) {
  return formatRanges(
    shownReflectionVerses(items, translation).map((item) => {
      const label = verseContentLabel(item.content, item.verse, translation, fallbackTranslation);
      const match = /^(\d+)-(\d+)$/.exec(label);
      return match ? { start: Number(match[1]), end: Number(match[2]) } : { start: item.verse, end: item.verse };
    })
  );
}

/** 보여줄 절마다 번호 표기와 본문. */
export function reflectionPassageParts(items: ReflectionVerseItem[], translation: string, fallbackTranslation: string) {
  return shownReflectionVerses(items, translation).map((item) => ({
    verse: item.verse,
    label: verseContentLabel(item.content, item.verse, translation, fallbackTranslation),
    text: verseContentText(item.content, translation, fallbackTranslation)
  }));
}

/** 복사·편집 화면용 본문. 한 절이면 본문만, 여러 절이면 절 번호를 붙여 줄마다 적는다. */
export function reflectionPassageText(items: ReflectionVerseItem[], translation: string, fallbackTranslation: string) {
  const parts = reflectionPassageParts(items, translation, fallbackTranslation);
  if (parts.length <= 1) return parts[0]?.text ?? "";
  return parts.map((part) => `${part.label} ${part.text}`).join("\n");
}

function formatRanges(ranges: Array<{ start: number; end: number }>) {
  const merged: Array<{ start: number; end: number }> = [];
  for (const range of [...ranges].sort((a, b) => a.start - b.start)) {
    const last = merged[merged.length - 1];
    if (last && range.start <= last.end + 1) last.end = Math.max(last.end, range.end);
    else merged.push({ ...range });
  }
  return merged.map((range) => (range.start === range.end ? String(range.start) : `${range.start}-${range.end}`)).join(", ");
}

type ReflectionRef = { bookCode: string; chapter: number; verse: number; verses?: number[] | null };

/** 묵상이 가리키는 절을 찾는 BibleVerse 조건. */
export function reflectionVerseFilter(reflection: ReflectionRef) {
  return { bookCode: reflection.bookCode, chapter: reflection.chapter, verse: { in: reflectionVerseNumbers(reflection) } };
}

export function reflectionVerseKey(bookCode: string, chapter: number, verse: number) {
  return `${bookCode}:${chapter}:${verse}`;
}

/** 조회한 절 목록(키: reflectionVerseKey)에서 이 묵상의 절만 순서대로 꺼낸다. */
export function reflectionVerseContents(
  reflection: ReflectionRef,
  verseMap: Map<string, { verse: number; content: unknown }>
): ReflectionVerseItem[] {
  return reflectionVerseNumbers(reflection).flatMap((verse) => {
    const found = verseMap.get(reflectionVerseKey(reflection.bookCode, reflection.chapter, verse));
    return found ? [{ verse: found.verse, content: found.content }] : [];
  });
}
