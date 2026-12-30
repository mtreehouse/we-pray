// BibleVerse.content 를 읽는 공용 함수. Prisma 를 쓰지 않으므로 클라이언트에서도 쓸 수 있다.
//
// content 구조: { ko_krv: "...", ko_nkrv: "...", verse_label?: "18-19", verse_labels?: { ko_krv: "12-13" } }
// - 번역본 키가 없으면 그 번역본에는 이 절이 없다는 뜻이다(다른 번역본에서 앞 절에 묶였거나 빠진 절).
// - verse_label 은 모든 번역본이 같은 범위로 묶인 절, verse_labels 는 특정 번역본만 묶인 절의 표기다.

const META_KEYS = new Set(["verse_label", "verse_labels"]);

function translationsOf(content: unknown): Record<string, unknown> | null {
  if (!content || typeof content !== "object" || Array.isArray(content)) return null;
  const verse = content as Record<string, unknown>;
  return verse.translations && typeof verse.translations === "object" && !Array.isArray(verse.translations)
    ? (verse.translations as Record<string, unknown>)
    : verse;
}

/** 이 절에 해당 번역본 본문이 있는지. */
export function hasVerseTranslation(content: unknown, translation: string) {
  if (typeof content === "string") return true;
  return typeof translationsOf(content)?.[translation] === "string";
}

/** 실제로 보여줄 번역본: 선택한 번역본 → 기본 번역본 → 들어 있는 아무 번역본. */
function shownTranslation(content: unknown, translation: string, fallbackTranslation: string) {
  const translations = translationsOf(content);
  if (!translations) return null;
  if (typeof translations[translation] === "string") return translation;
  if (typeof translations[fallbackTranslation] === "string") return fallbackTranslation;
  return Object.keys(translations).find((key) => !META_KEYS.has(key) && typeof translations[key] === "string") ?? null;
}

/** 절 본문. 선택한 번역본에 없으면 다른 번역본으로 대신한다(묵상 인용처럼 절 하나만 보여줄 때). */
export function verseContentText(content: unknown, translation: string, fallbackTranslation: string) {
  if (typeof content === "string") return content;
  const shown = shownTranslation(content, translation, fallbackTranslation);
  return shown ? (translationsOf(content)?.[shown] as string) : "";
}

/** 절 번호 표기. 묶인 절이면 "12-13" 같은 범위를 돌려준다. */
export function verseContentLabel(content: unknown, verse: number, translation: string, fallbackTranslation: string) {
  if (content && typeof content === "object" && !Array.isArray(content)) {
    const record = content as Record<string, unknown>;
    const shown = shownTranslation(content, translation, fallbackTranslation);
    const labels = record.verse_labels;
    if (shown && labels && typeof labels === "object" && !Array.isArray(labels)) {
      const label = (labels as Record<string, unknown>)[shown];
      if (typeof label === "string") return label;
    }
    if (typeof record.verse_label === "string") return record.verse_label;
  }

  return String(verse);
}

/**
 * 한 장을 읽을 때 보여줄 절만 남긴다. 선택한 번역본에 없는 절은 숨긴다.
 * 그 번역본 본문이 장 전체에 하나도 없으면(데이터에 번역본이 없는 경우) 숨기지 않고 그대로 둔다.
 */
export function visibleVerses<T extends { content: unknown }>(verses: T[], translation: string): T[] {
  if (!verses.some((verse) => hasVerseTranslation(verse.content, translation))) return verses;
  return verses.filter((verse) => hasVerseTranslation(verse.content, translation));
}
