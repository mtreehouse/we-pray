import { afterEach, describe, expect, it, vi } from "vitest";
import { clearWePrayClientCache } from "@/lib/client-cache";
import { absoluteUrl, shareOrCopy } from "@/lib/client-share";

afterEach(() => {
  vi.unstubAllGlobals();
});

function memoryStorage(initial: Record<string, string>) {
  const data = new Map(Object.entries(initial));
  return {
    get length() {
      return data.size;
    },
    key: (index: number) => [...data.keys()][index] ?? null,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    removeItem: (key: string) => void data.delete(key),
    keys: () => [...data.keys()]
  };
}

describe("shareOrCopy", () => {
  const payload = { title: "새벽기도방", text: "함께 기도해요", url: "https://wepray.example/join/pray-room/1" };

  it("공유 기능이 있으면 제목·내용·주소로 공유한다", async () => {
    const share = vi.fn(async () => undefined);
    vi.stubGlobal("navigator", { share, clipboard: { writeText: vi.fn() } });

    expect(await shareOrCopy(payload)).toBe("shared");
    expect(share).toHaveBeenCalledWith(payload);
  });

  it("copyText가 있으면 공유할 때 그 글만 보낸다", async () => {
    const share = vi.fn(async () => undefined);
    vi.stubGlobal("navigator", { share });

    await shareOrCopy({ ...payload, copyText: "초대 문구" });
    expect(share).toHaveBeenCalledWith({ text: "초대 문구" });
  });

  it("공유 기능이 없으면 클립보드에 제목·내용·주소를 줄바꿈으로 복사한다", async () => {
    const writeText = vi.fn(async () => undefined);
    vi.stubGlobal("navigator", { clipboard: { writeText } });

    expect(await shareOrCopy(payload)).toBe("copied");
    expect(writeText).toHaveBeenCalledWith("새벽기도방\n함께 기도해요\nhttps://wepray.example/join/pray-room/1");
  });

  it("복사할 때 빈 항목은 건너뛰고, copyText가 있으면 그것만 복사한다", async () => {
    const writeText = vi.fn(async () => undefined);
    vi.stubGlobal("navigator", { clipboard: { writeText } });

    await shareOrCopy({ title: "제목", text: "", url: "https://wepray.example" });
    await shareOrCopy({ ...payload, copyText: "초대 문구" });

    expect(writeText).toHaveBeenNthCalledWith(1, "제목\nhttps://wepray.example");
    expect(writeText).toHaveBeenNthCalledWith(2, "초대 문구");
  });

  it("사용자가 공유를 취소하면 오류를 그대로 전달한다", async () => {
    vi.stubGlobal("navigator", { share: vi.fn(async () => { throw new DOMException("cancelled", "AbortError"); }) });
    await expect(shareOrCopy(payload)).rejects.toThrow("cancelled");
  });
});

describe("absoluteUrl", () => {
  it("브라우저에서는 현재 주소 기준 절대 URL을 만든다", () => {
    vi.stubGlobal("window", { location: { origin: "https://wepray.example" } });
    expect(absoluteUrl("/join/bible-room/abc")).toBe("https://wepray.example/join/bible-room/abc");
  });

  it("서버에서는 경로를 그대로 돌려준다", () => {
    expect(absoluteUrl("/join/bible-room/abc")).toBe("/join/bible-room/abc");
  });
});

describe("clearWePrayClientCache", () => {
  it("wepray: 로 시작하는 저장 값만 지우고 로그인 이동 쿠키를 만료시킨다", () => {
    const localStorage = memoryStorage({ "wepray:app-dark-mode": "1", "wepray:last-room": "abc", "other-app": "keep" });
    const sessionStorage = memoryStorage({ "wepray:login-next-path": "/pray-room/1", theme: "keep" });
    const document = { cookie: "" };
    vi.stubGlobal("window", { localStorage, sessionStorage });
    vi.stubGlobal("document", document);

    clearWePrayClientCache();

    expect(localStorage.keys()).toEqual(["other-app"]);
    expect(sessionStorage.keys()).toEqual(["theme"]);
    expect(document.cookie).toBe("wepray_login_next_path=; Max-Age=0; Path=/; SameSite=Lax");
  });

  it("저장소 접근이 막힌 환경에서도 예외 없이 끝난다", () => {
    const broken = {
      get length(): number {
        throw new Error("SecurityError");
      }
    };
    vi.stubGlobal("window", { localStorage: broken, sessionStorage: broken });
    vi.stubGlobal("document", {});

    expect(() => clearWePrayClientCache()).not.toThrow();
  });

  it("서버에서는 아무 일도 하지 않는다", () => {
    expect(() => clearWePrayClientCache()).not.toThrow();
  });
});
