import { describe, expect, it } from "vitest";
import { normalizeAdminRoomFilter } from "@/lib/admin-rooms";
import { normalizeBiblePlanType, normalizeBibleScope, numericBodyValue } from "@/lib/bible-api";
import {
  defaultBibleTranslationSettings,
  isBibleTranslationCode,
  normalizeBibleTranslationSettings
} from "@/lib/bible-translations";
import { hashPassword, verifyPassword } from "@/lib/password";
import { isRoomNextPath, safeNextPath } from "@/lib/redirect";

describe("bible-api: 요청 값 정규화", () => {
  it.each([
    ["ALL", "ALL"],
    ["전체", "ALL"],
    ["OLD_TESTAMENT", "OLD_TESTAMENT"],
    ["구약", "OLD_TESTAMENT"],
    ["NEW_TESTAMENT", "NEW_TESTAMENT"],
    ["신약", "NEW_TESTAMENT"]
  ])("범위 %s → %s", (input, expected) => {
    expect(normalizeBibleScope(input)).toBe(expected);
  });

  it.each(["all", "", undefined, null, 1, {}, "외경"])("모르는 범위 %j 는 null", (input) => {
    expect(normalizeBibleScope(input)).toBeNull();
  });

  it.each([
    ["SEQUENTIAL", "SEQUENTIAL"],
    ["정주행", "SEQUENTIAL"],
    ["CHRONOLOGICAL", "CHRONOLOGICAL"],
    ["연대기순", "CHRONOLOGICAL"],
    ["PARALLEL", "PARALLEL"],
    ["병행", "PARALLEL"],
    ["MCHEYNE", "MCHEYNE"],
    ["맥체인", "MCHEYNE"],
    ["M'Cheyne", "MCHEYNE"],
    ["M’Cheyne", "MCHEYNE"]
  ])("방식 %s → %s", (input, expected) => {
    expect(normalizeBiblePlanType(input)).toBe(expected);
  });

  it.each(["sequential", "", undefined, null, 3, "랜덤"])("모르는 방식 %j 는 null", (input) => {
    expect(normalizeBiblePlanType(input)).toBeNull();
  });

  it("numericBodyValue는 숫자와 숫자 문자열만 숫자로 바꾼다", () => {
    expect(numericBodyValue(12)).toBe(12);
    expect(numericBodyValue("6")).toBe(6);
    expect(numericBodyValue(" 3 ")).toBe(3);
    expect(numericBodyValue("")).toBeNaN();
    expect(numericBodyValue("   ")).toBeNaN();
    expect(numericBodyValue("abc")).toBeNaN();
    expect(numericBodyValue(undefined)).toBeNaN();
    expect(numericBodyValue(null)).toBeNaN();
    expect(numericBodyValue(true)).toBeNaN();
    expect(numericBodyValue([12])).toBeNaN();
  });
});

describe("redirect: 로그인 후 이동 경로", () => {
  it.each(["/", "/pray-room", "/bible-room/abc?tab=plan", "/join/pray-room/room-1"])("앱 내부 경로 %s 는 그대로 쓴다", (path) => {
    expect(safeNextPath(path)).toBe(path);
  });

  it.each([
    "https://evil.example",
    "http://evil.example/login",
    "//evil.example",
    "javascript:alert(1)",
    "evil.example",
    "",
    undefined,
    null,
    123,
    ["/pray-room"]
  ])("외부 주소나 문자열이 아닌 값 %j 은 기본 경로로 바꾼다", (value) => {
    expect(safeNextPath(value)).toBe("/");
    expect(safeNextPath(value, "/pray-room")).toBe("/pray-room");
  });

  // 브라우저는 "/\evil.example" 을 "//evil.example" 로 해석해 외부 사이트로 이동한다.
  it.each(["/\\evil.example", "/\\/evil.example", "/\t/evil.example", "/\n/evil.example", "/pray-room\\..\\x"])("역슬래시·제어문자가 든 %j 도 외부 이동으로 보고 막는다", (value) => {
    expect(safeNextPath(value)).toBe("/");
  });

  it.each([
    ["/join/pray-room/abc", true],
    ["/join/bible-room/abc", true],
    ["/pray-room/abc", true],
    ["/bible-room/abc", true],
    ["/pray-room", false],
    ["/bible-room", false],
    ["/", false],
    ["/admin", false],
    ["/verse-room/abc", false],
    ["/settings", false]
  ])("isRoomNextPath(%s) = %s", (path, expected) => {
    expect(isRoomNextPath(path)).toBe(expected);
  });
});

describe("password: 방 비밀번호 해시", () => {
  it("해시는 원문과 다르고, 같은 비밀번호도 매번 다른 해시가 나온다", async () => {
    const [first, second] = await Promise.all([hashPassword("1234"), hashPassword("1234")]);
    expect(first).not.toBe("1234");
    expect(first).toMatch(/^\$2[aby]\$12\$/);
    expect(first).not.toBe(second);
  });

  it("맞는 비밀번호만 검증을 통과한다", async () => {
    const hash = await hashPassword("우리방비밀번호");
    expect(await verifyPassword("우리방비밀번호", hash)).toBe(true);
    expect(await verifyPassword("우리방비밀번호 ", hash)).toBe(false);
    expect(await verifyPassword("", hash)).toBe(false);
  });
});

describe("bible-translations: 번역본 설정", () => {
  it("지원하는 번역본 코드만 인정한다", () => {
    expect(isBibleTranslationCode("ko_krv")).toBe(true);
    expect(isBibleTranslationCode("ko_nkrv")).toBe(true);
    expect(isBibleTranslationCode("en_kjv")).toBe(false);
    expect(isBibleTranslationCode(undefined)).toBe(false);
    expect(isBibleTranslationCode(null)).toBe(false);
  });

  it("DB에 설정이 없으면 기본값(개역한글 공개, 개역개정은 저작권 필요)을 쓴다", () => {
    expect(normalizeBibleTranslationSettings([])).toEqual(defaultBibleTranslationSettings);
    expect(defaultBibleTranslationSettings.find((item) => item.code === "ko_nkrv")?.requiresCopyright).toBe(true);
  });

  it("DB 설정이 있으면 그 값을 쓰고, 없는 번역본은 기본값으로 채운다", () => {
    const result = normalizeBibleTranslationSettings([
      { code: "ko_nkrv", label: "개역개정4판", isVisible: false, requiresCopyright: false, sortOrder: 20 }
    ]);
    expect(result).toEqual([
      { code: "ko_krv", label: "개역한글", isVisible: true, requiresCopyright: false, sortOrder: 10 },
      { code: "ko_nkrv", label: "개역개정4판", isVisible: false, requiresCopyright: false, sortOrder: 20 }
    ]);
  });

  it("sortOrder 순으로 정렬하고, 빈 라벨은 기본 라벨로, 모르는 코드는 무시한다", () => {
    const result = normalizeBibleTranslationSettings([
      { code: "ko_krv", label: "", isVisible: true, requiresCopyright: false, sortOrder: 99 },
      { code: "ko_nkrv", label: "개역개정", isVisible: true, requiresCopyright: true, sortOrder: 1 },
      { code: "en_kjv", label: "KJV", isVisible: true, requiresCopyright: false, sortOrder: 0 }
    ]);
    expect(result.map((item) => item.code)).toEqual(["ko_nkrv", "ko_krv"]);
    expect(result[1].label).toBe("개역한글");
  });
});

describe("admin-rooms: 필터 정규화", () => {
  it.each([
    ["pray", "pray"],
    ["bible", "bible"],
    ["all", "all"],
    ["", "all"],
    [null, "all"],
    ["PRAY", "all"],
    ["verse", "all"]
  ])("%j → %s", (input, expected) => {
    expect(normalizeAdminRoomFilter(input)).toBe(expected);
  });
});
