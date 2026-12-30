import { describe, expect, it, vi } from "vitest";

// verse-room-data는 Prisma 클라이언트를 import한다. 순수 함수만 검증하므로 DB 연결은 막아둔다.
vi.mock("@/lib/prisma", () => ({ prisma: {} }));

import { defaultBibleTranslationSettings, type BibleTranslationSettingView } from "@/lib/bible-translations";
import {
  groupConsecutiveVerseRefs,
  isBibleMemoryMastery,
  isVerseMemoryFilter,
  masteryLabel,
  masteryProgress,
  passageLabel,
  refKey,
  verseText
} from "@/lib/verse-room";
import { resolveVerseMemoryTranslation, translationLabel } from "@/lib/verse-room-data";

describe("verseText: 본문 JSON에서 번역본 텍스트 꺼내기", () => {
  const content = { ko_krv: "태초에 하나님이 천지를 창조하시니라", ko_nkrv: "태초에 하나님이 천지를 창조하시니라(개정)" };

  it("요청한 번역본을 돌려준다", () => {
    expect(verseText(content, "ko_nkrv")).toBe(content.ko_nkrv);
  });

  it("번역본을 지정하지 않으면 개역한글", () => {
    expect(verseText(content)).toBe(content.ko_krv);
  });

  it("요청한 번역본이 없으면 개역한글로 대신한다", () => {
    expect(verseText({ ko_krv: "본문" }, "ko_nkrv")).toBe("본문");
  });

  it("개역한글도 없으면 있는 번역본 중 첫 번째를 쓰되 verse_label은 본문으로 쓰지 않는다", () => {
    expect(verseText({ verse_label: "1-2", en_kjv: "In the beginning" }, "ko_nkrv")).toBe("In the beginning");
  });

  it("translations 아래에 중첩된 구조도 읽는다", () => {
    expect(verseText({ translations: { ko_krv: "중첩 본문" } })).toBe("중첩 본문");
  });

  it("문자열이면 그대로, 읽을 수 없는 값이면 빈 문자열", () => {
    expect(verseText("그냥 문자열")).toBe("그냥 문자열");
    expect(verseText(null)).toBe("");
    expect(verseText(undefined)).toBe("");
    expect(verseText(42)).toBe("");
    expect(verseText({})).toBe("");
    expect(verseText({ ko_krv: 123 })).toBe("");
  });
});

describe("passageLabel / refKey", () => {
  it("한 절이면 '책 장:절', 여러 절이면 범위로 표시한다", () => {
    expect(passageLabel("요한복음", 3, 16, 16)).toBe("요한복음 3:16");
    expect(passageLabel("시편", 23, 1, 6)).toBe("시편 23:1-6");
  });

  it("refKey는 책:장:절", () => {
    expect(refKey({ bookCode: "JHN", chapter: 3, verse: 16 })).toBe("JHN:3:16");
  });
});

describe("groupConsecutiveVerseRefs: 연속된 절 묶기", () => {
  const jhn = (verse: number, chapter = 3) => ({ bookCode: "JHN", bookName: "요한복음", bookNumber: 43, chapter, verse });

  it("연속된 절은 하나의 카드로 묶는다", () => {
    const groups = groupConsecutiveVerseRefs([jhn(16), jhn(17), jhn(18)]);
    expect(groups).toHaveLength(1);
    expect(groups[0]).toMatchObject({ bookCode: "JHN", bookName: "요한복음", chapter: 3, startVerse: 16, endVerse: 18 });
    expect(groups[0].refs).toHaveLength(3);
  });

  it("중간이 비면 따로 묶는다", () => {
    const groups = groupConsecutiveVerseRefs([jhn(1), jhn(2), jhn(5)]);
    expect(groups.map((group) => [group.startVerse, group.endVerse])).toEqual([[1, 2], [5, 5]]);
  });

  it("순서가 섞이고 중복이 있어도 정렬·중복 제거 후 묶는다", () => {
    const groups = groupConsecutiveVerseRefs([jhn(18), jhn(16), jhn(17), jhn(16)]);
    expect(groups).toHaveLength(1);
    expect(groups[0].refs.map((ref) => ref.verse)).toEqual([16, 17, 18]);
  });

  it("장이나 책이 다르면 절 번호가 이어져도 묶지 않는다", () => {
    const groups = groupConsecutiveVerseRefs([
      jhn(36, 3),
      jhn(1, 4),
      { bookCode: "ROM", bookName: "로마서", bookNumber: 45, chapter: 4, verse: 2 }
    ]);
    expect(groups).toHaveLength(3);
  });

  it("책 번호 순서로 정렬한다", () => {
    const groups = groupConsecutiveVerseRefs([
      { bookCode: "ROM", bookName: "로마서", bookNumber: 45, chapter: 8, verse: 28 },
      { bookCode: "GEN", bookName: "창세기", bookNumber: 1, chapter: 1, verse: 1 }
    ]);
    expect(groups.map((group) => group.bookCode)).toEqual(["GEN", "ROM"]);
  });

  it("책 이름이 없으면 코드를 이름으로 쓰고, 잘못된 참조는 버린다", () => {
    const groups = groupConsecutiveVerseRefs([
      { bookCode: "PSA", chapter: 23, verse: 1 },
      { bookCode: "", chapter: 1, verse: 1 },
      { bookCode: "PSA", chapter: 1.5, verse: 1 },
      { bookCode: "PSA", chapter: 1, verse: Number.NaN }
    ]);
    expect(groups).toHaveLength(1);
    expect(groups[0]).toMatchObject({ bookCode: "PSA", bookName: "PSA", bookNumber: 0 });
  });

  it("빈 입력이면 빈 배열", () => {
    expect(groupConsecutiveVerseRefs([])).toEqual([]);
  });
});

describe("암송 상태", () => {
  it("상태별 라벨과 진행률", () => {
    expect([masteryLabel("DIFFICULT"), masteryProgress("DIFFICULT")]).toEqual(["아직 어려워요", 25]);
    expect([masteryLabel("ALMOST"), masteryProgress("ALMOST")]).toEqual(["거의 외웠어요", 70]);
    expect([masteryLabel("MEMORIZED"), masteryProgress("MEMORIZED")]).toEqual(["완전히 외웠어요", 100]);
  });

  it("허용된 상태·필터 값만 인정한다", () => {
    expect(["DIFFICULT", "ALMOST", "MEMORIZED"].every(isBibleMemoryMastery)).toBe(true);
    expect(["memorized", "", null, undefined, 1].some(isBibleMemoryMastery)).toBe(false);
    expect(["incomplete", "completed", "all"].every(isVerseMemoryFilter)).toBe(true);
    expect(["ALL", "", null, undefined].some(isVerseMemoryFilter)).toBe(false);
  });
});

describe("resolveVerseMemoryTranslation: 사용할 번역본 결정", () => {
  const translations = defaultBibleTranslationSettings;
  const withOverride = (code: string, override: Partial<BibleTranslationSettingView>) =>
    translations.map((item) => (item.code === code ? { ...item, ...override } : item));

  it("선호 번역본이 없으면 개역한글", () => {
    expect(resolveVerseMemoryTranslation({ translations, preferred: null, copyrightAllowed: false })).toBe("ko_krv");
  });

  it("저작권 허용된 사용자는 개역개정을 쓸 수 있다", () => {
    expect(resolveVerseMemoryTranslation({ translations, preferred: "ko_nkrv", copyrightAllowed: true })).toBe("ko_nkrv");
  });

  it("저작권 허용이 없으면 개역개정을 선호해도 개역한글로 돌아간다", () => {
    expect(resolveVerseMemoryTranslation({ translations, preferred: "ko_nkrv", copyrightAllowed: false })).toBe("ko_krv");
  });

  it("선호 번역본이 숨김 처리되면 노출 중인 다른 번역본을 쓴다", () => {
    const hidden = withOverride("ko_nkrv", { isVisible: false });
    expect(resolveVerseMemoryTranslation({ translations: hidden, preferred: "ko_nkrv", copyrightAllowed: true })).toBe("ko_krv");
  });

  it("개역한글이 숨김이면 권한이 있는 사용자에게는 개역개정을 준다", () => {
    const hidden = withOverride("ko_krv", { isVisible: false });
    expect(resolveVerseMemoryTranslation({ translations: hidden, preferred: null, copyrightAllowed: true })).toBe("ko_nkrv");
  });

  it("쓸 수 있는 번역본이 하나도 없으면 기본 코드로 떨어진다", () => {
    const hidden = withOverride("ko_krv", { isVisible: false });
    expect(resolveVerseMemoryTranslation({ translations: hidden, preferred: null, copyrightAllowed: false })).toBe("ko_krv");
  });

  it("모르는 선호 값이나 빈 설정 목록도 기본값으로 처리한다", () => {
    expect(resolveVerseMemoryTranslation({ translations, preferred: "en_kjv", copyrightAllowed: true })).toBe("ko_krv");
    expect(resolveVerseMemoryTranslation({ translations: [], preferred: null, copyrightAllowed: false })).toBe("ko_krv");
  });

  it("translationLabel은 설정의 라벨을, 없으면 코드를 돌려준다", () => {
    expect(translationLabel(translations, "ko_nkrv")).toBe("개역개정");
    expect(translationLabel([], "ko_nkrv")).toBe("ko_nkrv");
  });
});
