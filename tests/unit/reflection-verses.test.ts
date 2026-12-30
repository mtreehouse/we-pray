import { describe, expect, it } from "vitest";
import {
  formatVerseNumbers,
  normalizeVerseNumbers,
  reflectionPassageParts,
  reflectionPassageText,
  reflectionVerseCitation,
  reflectionVerseContents,
  reflectionVerseFilter,
  reflectionVerseKey,
  reflectionVerseNumbers,
  shownReflectionVerses
} from "@/lib/reflection-verses";

// 본문 대신 가짜 문장을 쓴다. 구조만 실제 데이터와 같다.
const v = (verse: number, extra: Record<string, unknown> = {}) => ({
  verse,
  content: { ko_krv: `한글 ${verse}`, ko_nkrv: `개정 ${verse}`, ...extra }
});
const mergedInKrv = { verse: 12, content: { ko_krv: "한글 12와 13", ko_nkrv: "개정 12", verse_labels: { ko_krv: "12-13" } } };
const nkrvOnly = { verse: 13, content: { ko_nkrv: "개정 13" } };

describe("normalizeVerseNumbers", () => {
  it("중복을 없애고 오름차순으로 정리한다", () => {
    expect(normalizeVerseNumbers([8, 2, 4, 3, 2])).toEqual([2, 3, 4, 8]);
    expect(normalizeVerseNumbers([5])).toEqual([5]);
  });

  it.each([[[]], [undefined], [null], ["3"], [[0]], [[-1]], [[1.5]], [["2"]], [[1, null]], [[undefined]]])("올바르지 않은 값 %j 은 null", (input) => {
    expect(normalizeVerseNumbers(input)).toBeNull();
  });
});

describe("reflectionVerseNumbers", () => {
  it("verses 가 있으면 그 목록을, 없거나 비어 있으면 verse 한 절을 쓴다", () => {
    expect(reflectionVerseNumbers({ verse: 2, verses: [4, 2, 3] })).toEqual([2, 3, 4]);
    expect(reflectionVerseNumbers({ verse: 7, verses: [] })).toEqual([7]);
    expect(reflectionVerseNumbers({ verse: 7 })).toEqual([7]);
    expect(reflectionVerseNumbers({ verse: 7, verses: null })).toEqual([7]);
  });
});

describe("formatVerseNumbers", () => {
  it.each([
    [[2, 3, 4, 8], "2-4, 8"],
    [[1], "1"],
    [[1, 2], "1-2"],
    [[1, 3, 5], "1, 3, 5"],
    [[8, 2, 4, 3], "2-4, 8"],
    [[1, 2, 3, 7, 8, 10], "1-3, 7-8, 10"]
  ])("%j → %s", (verses, expected) => {
    expect(formatVerseNumbers(verses)).toBe(expected);
  });
});

describe("reflectionVerseCitation", () => {
  it("연속된 절은 묶고 떨어진 절은 쉼표로 잇는다", () => {
    expect(reflectionVerseCitation([v(2), v(3), v(4), v(8)], "ko_krv", "ko_krv")).toBe("2-4, 8");
    expect(reflectionVerseCitation([v(8), v(2)], "ko_krv", "ko_krv")).toBe("2, 8");
  });

  it("한 번역본에서만 묶인 절은 보는 번역본에 맞춰 표기한다", () => {
    const items = [v(11), mergedInKrv, nkrvOnly, v(14)];
    expect(reflectionVerseCitation(items, "ko_krv", "ko_krv")).toBe("11-14");
    expect(reflectionVerseCitation(items, "ko_nkrv", "ko_krv")).toBe("11-14");
    expect(reflectionVerseCitation([mergedInKrv], "ko_krv", "ko_krv")).toBe("12-13");
    expect(reflectionVerseCitation([mergedInKrv], "ko_nkrv", "ko_krv")).toBe("12");
    // 개역개정에만 있는 13절만 고른 묵상을 개역한글로 보면 개역개정 본문으로 대신한다.
    expect(reflectionVerseCitation([nkrvOnly], "ko_krv", "ko_krv")).toBe("13");
  });

  it("모든 번역본이 묶인 절은 범위로 표기한다", () => {
    expect(reflectionVerseCitation([v(4, { verse_label: "4-5" }), v(6)], "ko_krv", "ko_krv")).toBe("4-6");
  });
});

describe("shownReflectionVerses / reflectionPassageParts / reflectionPassageText", () => {
  it("보는 번역본에 없는 절은 빼고, 하나도 없으면 그대로 둔다", () => {
    expect(shownReflectionVerses([nkrvOnly, mergedInKrv], "ko_krv").map((item) => item.verse)).toEqual([12]);
    expect(shownReflectionVerses([nkrvOnly, mergedInKrv], "ko_nkrv").map((item) => item.verse)).toEqual([12, 13]);
    expect(shownReflectionVerses([nkrvOnly], "ko_krv").map((item) => item.verse)).toEqual([13]);
  });

  it("절마다 번호 표기와 본문을 돌려준다", () => {
    expect(reflectionPassageParts([mergedInKrv, nkrvOnly, v(14)], "ko_krv", "ko_krv")).toEqual([
      { verse: 12, label: "12-13", text: "한글 12와 13" },
      { verse: 14, label: "14", text: "한글 14" }
    ]);
  });

  it("한 절이면 본문만, 여러 절이면 절 번호를 붙여 줄마다 적는다", () => {
    expect(reflectionPassageText([v(3)], "ko_nkrv", "ko_krv")).toBe("개정 3");
    expect(reflectionPassageText([v(8), v(2)], "ko_krv", "ko_krv")).toBe("2 한글 2\n8 한글 8");
    expect(reflectionPassageText([], "ko_krv", "ko_krv")).toBe("");
  });
});

describe("reflectionVerseFilter / reflectionVerseContents", () => {
  const reflection = { bookCode: "GEN", chapter: 4, verse: 2, verses: [2, 3, 8] };

  it("묵상의 절을 찾는 조건을 만든다", () => {
    expect(reflectionVerseFilter(reflection)).toEqual({ bookCode: "GEN", chapter: 4, verse: { in: [2, 3, 8] } });
    expect(reflectionVerseFilter({ bookCode: "GEN", chapter: 4, verse: 2, verses: [] })).toEqual({ bookCode: "GEN", chapter: 4, verse: { in: [2] } });
  });

  it("조회한 절 가운데 이 묵상의 절만 순서대로 꺼내고, 없는 절은 건너뛴다", () => {
    const map = new Map(
      [
        ["GEN", 4, 8],
        ["GEN", 4, 2],
        ["GEN", 5, 3],
        ["EXO", 4, 3]
      ].map(([book, chapter, verse]) => [reflectionVerseKey(book as string, chapter as number, verse as number), { verse: verse as number, content: `${book} ${chapter}:${verse}` }])
    );
    expect(reflectionVerseContents(reflection, map)).toEqual([
      { verse: 2, content: "GEN 4:2" },
      { verse: 8, content: "GEN 4:8" }
    ]);
  });
});
