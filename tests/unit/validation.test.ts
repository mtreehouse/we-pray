import { describe, expect, it } from "vitest";
import {
  validateBibleReflection,
  validateBibleRoomInput,
  validateNickname,
  validatePrayerPost,
  validateRoomInput
} from "@/lib/validation";

describe("validateNickname", () => {
  it.each(["기도", "ab", "은혜충만한사람", "a".repeat(16), "가".repeat(16), "User_01"])("%s 는 통과", (nickname) => {
    expect(validateNickname(nickname)).toBeNull();
  });

  it("앞뒤 공백은 잘라내고 검사한다", () => {
    expect(validateNickname("  기도자  ")).toBeNull();
  });

  it.each([
    ["", "닉네임을 입력해주세요."],
    ["   ", "닉네임을 입력해주세요."],
    ["기 도", "닉네임에는 공백을 사용할 수 없습니다."],
    ["기\t도", "닉네임에는 공백을 사용할 수 없습니다."],
    ["가", "닉네임은 최소 2글자 이상이어야 합니다."],
    ["a".repeat(17), "닉네임은 최대 16글자까지 가능합니다."]
  ])("%j → %s", (nickname, message) => {
    expect(validateNickname(nickname)).toBe(message);
  });

  it.each(["admin", "ADMIN", "superAdmin1", "관리자", "진짜관리자", "운영자님"])("금지어가 들어간 %s 는 거부", (nickname) => {
    expect(validateNickname(nickname)).toBe("사용할 수 없는 단어가 포함되어 있습니다.");
  });
});

const validRoom = { title: "새벽기도", description: "매일 함께 기도해요", password: "1234" };

describe("validateRoomInput", () => {
  it("정상 입력은 통과", () => {
    expect(validateRoomInput(validRoom)).toBeNull();
  });

  it("경계값: 제목 40자, 설명 300자, 비밀번호 4자·40자는 통과", () => {
    expect(validateRoomInput({ title: "가".repeat(40), description: "나".repeat(300), password: "1234" })).toBeNull();
    expect(validateRoomInput({ ...validRoom, password: "p".repeat(40) })).toBeNull();
  });

  it.each([
    [{ title: undefined }, "방 제목을 입력해주세요."],
    [{ title: "   " }, "방 제목을 입력해주세요."],
    [{ title: "가".repeat(41) }, "방 제목은 최대 40글자까지 가능합니다."],
    [{ description: "" }, "방 설명을 입력해주세요."],
    [{ description: "나".repeat(301) }, "방 설명은 최대 300글자까지 가능합니다."],
    [{ password: undefined }, "입장 비밀번호를 입력해주세요."],
    [{ password: "    " }, "입장 비밀번호를 입력해주세요."],
    [{ password: "123" }, "비밀번호는 최소 4글자 이상이어야 합니다."],
    [{ password: "p".repeat(41) }, "비밀번호는 최대 40글자까지 가능합니다."]
  ])("%j → %s", (override, message) => {
    expect(validateRoomInput({ ...validRoom, ...override })).toBe(message);
  });

  it("여러 항목이 틀리면 제목 오류를 먼저 알려준다", () => {
    expect(validateRoomInput({})).toBe("방 제목을 입력해주세요.");
  });
});

describe("validatePrayerPost", () => {
  it("정상 내용과 1000자는 통과", () => {
    expect(validatePrayerPost("가족의 건강을 위해 기도해주세요")).toBeNull();
    expect(validatePrayerPost("가".repeat(1000))).toBeNull();
  });

  it("비어 있거나 공백뿐이면 거부", () => {
    expect(validatePrayerPost("")).toBe("기도제목 내용을 입력해주세요.");
    expect(validatePrayerPost(" \n ")).toBe("기도제목 내용을 입력해주세요.");
  });

  it("1001자는 거부하되, 앞뒤 공백은 글자 수에 넣지 않는다", () => {
    expect(validatePrayerPost("가".repeat(1001))).toBe("기도제목은 최대 1000글자까지 가능합니다.");
    expect(validatePrayerPost("  " + "가".repeat(1000) + "  ")).toBeNull();
  });
});

const validBibleRoom = { ...validRoom, scope: "ALL", planType: "SEQUENTIAL", durationMonths: 12 };

describe("validateBibleRoomInput", () => {
  it("정상 입력은 통과", () => {
    expect(validateBibleRoomInput(validBibleRoom)).toBeNull();
  });

  it("기도방과 같은 제목·설명·비밀번호 규칙을 쓴다", () => {
    expect(validateBibleRoomInput({ ...validBibleRoom, title: "" })).toBe("방 제목을 입력해주세요.");
    expect(validateBibleRoomInput({ ...validBibleRoom, description: "" })).toBe("방 설명을 입력해주세요.");
    expect(validateBibleRoomInput({ ...validBibleRoom, password: "12" })).toBe("비밀번호는 최소 4글자 이상이어야 합니다.");
  });

  it.each([
    [{ scope: undefined }, "통독 범위를 선택해주세요."],
    [{ planType: undefined }, "통독 방식을 선택해주세요."],
    [{ durationMonths: undefined }, "통독 기간을 선택해주세요."],
    [{ durationMonths: Number.NaN }, "통독 기간을 선택해주세요."],
    [{ durationMonths: 1.5 }, "통독 기간을 선택해주세요."],
    [{ durationMonths: 0 }, "통독 기간은 최소 1개월 이상이어야 합니다."],
    [{ durationMonths: -3 }, "통독 기간은 최소 1개월 이상이어야 합니다."],
    [{ durationMonths: 37 }, "통독 기간은 최대 36개월까지 가능합니다."]
  ])("%j → %s", (override, message) => {
    expect(validateBibleRoomInput({ ...validBibleRoom, ...override })).toBe(message);
  });

  it("기간 경계값 1개월과 36개월은 통과", () => {
    expect(validateBibleRoomInput({ ...validBibleRoom, durationMonths: 1 })).toBeNull();
    expect(validateBibleRoomInput({ ...validBibleRoom, durationMonths: 36 })).toBeNull();
  });
});

describe("validateBibleReflection", () => {
  it("정상 내용과 2000자는 통과, 2001자는 거부", () => {
    expect(validateBibleReflection("오늘 말씀에서 위로를 받았습니다")).toBeNull();
    expect(validateBibleReflection("가".repeat(2000))).toBeNull();
    expect(validateBibleReflection("가".repeat(2001))).toBe("묵상은 최대 2000글자까지 가능합니다.");
  });

  it("비어 있으면 거부", () => {
    expect(validateBibleReflection("   ")).toBe("묵상 내용을 입력해주세요.");
  });
});
