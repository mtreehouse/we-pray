import { expect, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { baseUrl, createUser, sessionCookie, type TestUser } from "../helpers/integration";

export { baseUrl, createUser, prisma, unique, kstDateKey, type TestUser } from "../helpers/integration";

type CreateUserOptions = Parameters<typeof createUser>[0];

/** 처음 방문할 때 뜨는 안내(방 목록 가이드, 앱 설치 안내 등)를 건너뛰도록 미리 표시해 둔다. */
function guideDoneKeys(userId: string) {
  return ["wepray:room-list-guide:v1", "wepray:bible-room-guide:v5:" + userId];
}

/** OAuth 로그인 대신 서명한 세션 쿠키를 심은 브라우저 컨텍스트를 만든다. */
export async function loginContext(browser: Browser, user: TestUser["user"], options: { skipGuides?: boolean } = {}) {
  const context = await browser.newContext();
  const cookie = await sessionCookie(user);
  await context.addCookies([{ name: "next-auth.session-token", value: cookie.slice(cookie.indexOf("=") + 1), url: baseUrl }]);
  if (options.skipGuides !== false) await skipGuides(context, user.id);
  return context;
}

export async function skipGuides(context: BrowserContext, userId: string) {
  await context.addInitScript((keys) => {
    try {
      for (const key of keys) window.localStorage.setItem(key, "done");
    } catch {
      // about:blank 등 저장소를 쓸 수 없는 문서는 넘어간다.
    }
  }, guideDoneKeys(userId));
}

/** 사용자를 만들고 그 사용자로 로그인한 페이지를 연다. */
export async function loginAsNewUser(browser: Browser, options: CreateUserOptions & { skipGuides?: boolean } = {}) {
  const account = await createUser(options);
  const context = await loginContext(browser, account.user, { skipGuides: options.skipGuides });
  const page = await context.newPage();
  return { ...account, context, page };
}

/** 화면 위쪽에 잠깐 뜨는 알림 문구. */
export async function expectToast(page: Page, text: string | RegExp) {
  await expect(page.getByText(text).first()).toBeVisible();
}

/** confirm() 창이 뜨면 문구를 확인하고 수락한다. */
export function acceptNextDialog(page: Page, expected?: string | RegExp) {
  page.once("dialog", (dialog) => {
    if (expected) expect(dialog.message()).toMatch(typeof expected === "string" ? new RegExp(expected.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")) : expected);
    void dialog.accept();
  });
}

/** 본문 문단. 높이 측정용으로 숨겨 둔 복사본(aria-hidden)은 제외한다. */
export function visibleParagraph(page: Page, text: string) {
  return page.locator('p:not([aria-hidden="true"])').filter({ hasText: text });
}
