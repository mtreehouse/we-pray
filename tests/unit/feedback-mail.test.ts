import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { sendFeedbackNotification } from "@/lib/feedback-mail";

const input = {
  feedbackId: "fb_123",
  title: "버그 제보",
  content: "기도방에서 <script>alert(1)</script> 오류가 납니다.\n둘째 줄",
  nickname: "기도자",
  replyEmail: "user@example.com",
  createdAt: new Date("2026-12-30T03:00:00.000Z")
};

function mockFetch(response: { ok: boolean; status?: number; body?: string }) {
  const fetchMock = vi.fn(async () => ({
    ok: response.ok,
    status: response.status ?? (response.ok ? 200 : 500),
    text: async () => response.body ?? ""
  }));
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

function sentBody(fetchMock: ReturnType<typeof mockFetch>) {
  const [, init] = fetchMock.mock.calls[0] as unknown as [string, { body: string; headers: Record<string, string> }];
  return { ...JSON.parse(init.body), headers: init.headers } as {
    from: string;
    to: string;
    subject: string;
    text: string;
    html: string;
    headers: Record<string, string>;
  };
}

beforeEach(() => {
  vi.stubEnv("RESEND_API_KEY", "re_test_key");
  vi.stubEnv("FEEDBACK_EMAIL_TO", "");
  vi.stubEnv("RESEND_FROM_EMAIL", "");
  vi.stubEnv("NEXTAUTH_URL", "https://wepray.example/");
  vi.stubEnv("APP_URL", "");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("sendFeedbackNotification", () => {
  it("API 키가 없으면 외부 요청 없이 실패 결과를 돌려준다", async () => {
    vi.stubEnv("RESEND_API_KEY", "");
    const fetchMock = mockFetch({ ok: true });

    const result = await sendFeedbackNotification(input);

    expect(result).toEqual({ ok: false, emailTo: "wepray.support@gmail.com", error: "RESEND_API_KEY is not configured." });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("Resend API로 제목·본문·수신자를 보내고 메시지 ID를 돌려준다", async () => {
    const fetchMock = mockFetch({ ok: true, body: JSON.stringify({ id: "msg_1" }) });

    const result = await sendFeedbackNotification(input);

    expect(result).toEqual({ ok: true, emailTo: "wepray.support@gmail.com", messageId: "msg_1" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect((fetchMock.mock.calls[0] as unknown[])[0]).toBe("https://api.resend.com/emails");

    const body = sentBody(fetchMock);
    expect(body.headers.Authorization).toBe("Bearer re_test_key");
    expect(body.to).toBe("wepray.support@gmail.com");
    expect(body.from).toBe("WePray <noreply@imbyel.cloud>");
    expect(body.subject).toBe("[WePray 문의] 버그 제보");
    expect(body.text).toContain("문의 ID: fb_123");
    expect(body.text).toContain("작성자: 기도자");
    expect(body.text).toContain("회신 이메일: user@example.com");
    expect(body.text).toContain("관리자 화면: https://wepray.example/admin/feedbacks");
  });

  it("수신자·발신자는 환경변수로 바꿀 수 있다", async () => {
    vi.stubEnv("FEEDBACK_EMAIL_TO", "ops@example.com");
    vi.stubEnv("RESEND_FROM_EMAIL", "Ops <ops@example.com>");
    const fetchMock = mockFetch({ ok: true, body: "{}" });

    const result = await sendFeedbackNotification(input);

    expect(result.emailTo).toBe("ops@example.com");
    expect(sentBody(fetchMock)).toMatchObject({ to: "ops@example.com", from: "Ops <ops@example.com>" });
  });

  it("HTML 본문에서는 사용자 입력을 이스케이프한다", async () => {
    const fetchMock = mockFetch({ ok: true, body: "{}" });

    await sendFeedbackNotification({ ...input, title: '<img src=x onerror="alert(1)">', nickname: "<b>닉</b>" });

    const { html } = sentBody(fetchMock);
    expect(html).not.toContain("<script>");
    expect(html).not.toContain("<img");
    expect(html).not.toContain("<b>닉</b>");
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(html).toContain("&lt;b&gt;닉&lt;/b&gt;");
  });

  it("닉네임·회신 이메일이 없으면 대체 문구를 쓴다", async () => {
    const fetchMock = mockFetch({ ok: true, body: "{}" });

    await sendFeedbackNotification({ ...input, nickname: null, replyEmail: null });

    const { text } = sentBody(fetchMock);
    expect(text).toContain("작성자: 닉네임 없음");
    expect(text).toContain("회신 이메일: 미입력");
  });

  it("제목이 길면 메일 제목을 80자로 줄인다", async () => {
    const fetchMock = mockFetch({ ok: true, body: "{}" });

    await sendFeedbackNotification({ ...input, title: "가".repeat(200) });

    const subject = sentBody(fetchMock).subject.replace("[WePray 문의] ", "");
    expect(subject.startsWith("가".repeat(79))).toBe(true);
    expect(subject.endsWith("...")).toBe(true);
    expect(subject.length).toBeLessThan(200);
  });

  it("작성 시각은 한국 시간으로 표시한다", async () => {
    const fetchMock = mockFetch({ ok: true, body: "{}" });

    await sendFeedbackNotification(input);

    expect(sentBody(fetchMock).text).toMatch(/작성 시각: 2026\. 12\. 30\. 오후 12:00/);
  });

  it("Resend가 오류를 응답하면 그 내용을 담아 실패 처리한다", async () => {
    mockFetch({ ok: false, status: 422, body: '{"message":"Invalid from address"}' });

    const result = await sendFeedbackNotification(input);

    expect(result).toEqual({ ok: false, emailTo: "wepray.support@gmail.com", error: '{"message":"Invalid from address"}' });
  });

  it("오류 응답 본문이 비어 있으면 상태 코드를 알려준다", async () => {
    mockFetch({ ok: false, status: 503, body: "" });
    expect((await sendFeedbackNotification(input)).error).toBe("Resend request failed with 503");
  });

  it("네트워크 오류가 나도 예외를 던지지 않고 실패 결과를 돌려준다", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("getaddrinfo ENOTFOUND api.resend.com"); }));

    const result = await sendFeedbackNotification(input);

    expect(result).toEqual({ ok: false, emailTo: "wepray.support@gmail.com", error: "getaddrinfo ENOTFOUND api.resend.com" });
  });

  it("아주 긴 오류 메시지는 1000자 안팎으로 줄인다", async () => {
    mockFetch({ ok: false, status: 500, body: "x".repeat(5000) });
    expect((await sendFeedbackNotification(input)).error?.length).toBeLessThanOrEqual(1002);
  });
});
