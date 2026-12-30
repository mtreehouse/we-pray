import { describe, expect, it } from "vitest";
import { hasVerseTranslation, verseContentLabel, verseContentText, visibleVerses } from "@/lib/verse-content";

// 본문 대신 가짜 문장을 쓴다. 구조만 실제 데이터와 같다.
const both = { ko_krv: "한글 12", ko_nkrv: "개정 12" };
const mergedInKrv = { ko_krv: "한글 12와 13", ko_nkrv: "개정 12", verse_labels: { ko_krv: "12-13" } };
const nkrvOnly = { ko_nkrv: "개정 13" };
const mergedInBoth = { ko_krv: "한글 4와 5", ko_nkrv: "개정 4와 5", verse_label: "4-5" };

describe("hasVerseTranslation", () => {
  it("번역본 본문이 문자열로 들어 있을 때만 true", () => {
    expect(hasVerseTranslation(both, "ko_krv")).toBe(true);
    expect(hasVerseTranslation(nkrvOnly, "ko_krv")).toBe(false);
    expect(hasVerseTranslation(mergedInKrv, "verse_labels")).toBe(false);
    expect(hasVerseTranslation({ translations: { ko_krv: "가" } }, "ko_krv")).toBe(true);
    expect(hasVerseTranslation(null, "ko_krv")).toBe(false);
    expect(hasVerseTranslation("그냥 문자열", "ko_krv")).toBe(true);
  });
});

describe("verseContentText", () => {
  it("선택한 번역본 → 기본 번역본 → 들어 있는 번역본 순으로 고른다", () => {
    expect(verseContentText(both, "ko_nkrv", "ko_krv")).toBe("개정 12");
    expect(verseContentText({ ko_krv: "한글" }, "ko_nkrv", "ko_krv")).toBe("한글");
    expect(verseContentText(nkrvOnly, "ko_krv", "ko_krv")).toBe("개정 13");
    expect(verseContentText({ verse_label: "1-2", verse_labels: { ko_krv: "1-2" } }, "ko_krv", "ko_krv")).toBe("");
    expect(verseContentText(undefined, "ko_krv", "ko_krv")).toBe("");
  });
});

describe("verseContentLabel", () => {
  it("한 번역본만 묶인 절은 그 번역본에서만 범위로 표기한다", () => {
    expect(verseContentLabel(mergedInKrv, 12, "ko_krv", "ko_krv")).toBe("12-13");
    expect(verseContentLabel(mergedInKrv, 12, "ko_nkrv", "ko_krv")).toBe("12");
  });

  it("모든 번역본이 묶인 절은 어느 번역본이든 범위로 표기한다", () => {
    expect(verseContentLabel(mergedInBoth, 4, "ko_krv", "ko_krv")).toBe("4-5");
    expect(verseContentLabel(mergedInBoth, 4, "ko_nkrv", "ko_krv")).toBe("4-5");
  });

  it("표기 정보가 없으면 절 번호 그대로", () => {
    expect(verseContentLabel(both, 12, "ko_krv", "ko_krv")).toBe("12");
    expect(verseContentLabel("문자열", 3, "ko_krv", "ko_krv")).toBe("3");
  });

  it("다른 번역본으로 대신 보여줄 때는 그 번역본의 표기를 쓴다", () => {
    const krvOnlyMerged = { ko_krv: "한글 1과 2", verse_labels: { ko_krv: "1-2" } };
    expect(verseContentLabel(krvOnlyMerged, 1, "ko_nkrv", "ko_krv")).toBe("1-2");
  });
});

describe("visibleVerses", () => {
  const chapter = [
    { verse: 12, content: mergedInKrv },
    { verse: 13, content: nkrvOnly },
    { verse: 14, content: { ko_krv: "한글 14" } }
  ];

  it("선택한 번역본에 없는 절은 숨긴다", () => {
    expect(visibleVerses(chapter, "ko_krv").map((verse) => verse.verse)).toEqual([12, 14]);
    expect(visibleVerses(chapter, "ko_nkrv").map((verse) => verse.verse)).toEqual([12, 13]);
  });

  it("그 번역본이 장 전체에 없으면 숨기지 않는다", () => {
    expect(visibleVerses(chapter, "en_kjv").map((verse) => verse.verse)).toEqual([12, 13, 14]);
    expect(visibleVerses([], "ko_krv")).toEqual([]);
  });
});
