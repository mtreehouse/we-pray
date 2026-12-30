import { expect, test } from "@playwright/test";
import { kstDateKey, loginAsNewUser, prisma, unique, visibleParagraph } from "./helpers";

const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"];

/** 생성 팝업이 날짜를 보여주는 형식: 2026년 12월 30일(수) */
function planDate(dateKey: string) {
  const date = new Date(dateKey + "T00:00:00.000Z");
  return `${date.getUTCFullYear()}년 ${date.getUTCMonth() + 1}월 ${date.getUTCDate()}일(${WEEKDAYS[date.getUTCDay()]})`;
}

/** 시작일에서 months 개월 뒤의 전날(플랜 마지막 날). */
function planEndDate(startKey: string, months: number) {
  const date = new Date(startKey + "T00:00:00.000Z");
  date.setUTCMonth(date.getUTCMonth() + months);
  date.setUTCDate(date.getUTCDate() - 1);
  return date.toISOString().slice(0, 10);
}

test.describe("Bible Room 생성 팝업", () => {
  test("옵션과 시작 날짜에 따라 기간·하루 분량 미리보기가 바뀌고, 선택한 날짜로 방이 만들어진다", async ({ browser }) => {
    const { page, user, api, context } = await loginAsNewUser(browser);
    const counts = await api.get<{ books: Array<{ bookNumber: number; chapterCount: number }> }>("/api/bible-rooms/chapter-counts");
    const allChapters = counts.body.books.reduce((sum, book) => sum + book.chapterCount, 0);
    const newTestamentChapters = counts.body.books.filter((book) => book.bookNumber >= 40).reduce((sum, book) => sum + book.chapterCount, 0);
    const today = kstDateKey(0);

    await page.goto("/bible-room");
    await page.getByRole("button", { name: "성경방 생성" }).click();
    const preview = page.locator("div", { hasText: /읽는 날 [\d,]+일/ }).last();

    // 기본값: 오늘 시작, 전체 범위
    await expect(page.getByText("생성한 날 기준으로 플랜이 시작됩니다!")).toHaveCount(0);
    await expect(preview).toContainText(planDate(today) + " ~ ");
    await expect(preview).toContainText("총 " + allChapters.toLocaleString("ko-KR") + "장");

    // 범위·기간을 바꾸면 종료일과 분량이 바뀐다.
    await page.getByRole("button", { name: "신약", exact: true }).click();
    await page.getByRole("combobox").selectOption("1");
    await expect(preview).toContainText(planDate(today) + " ~ " + planDate(planEndDate(today, 1)));
    await expect(preview).toContainText("총 " + newTestamentChapters.toLocaleString("ko-KR") + "장");
    const readingDaysText = async () => Number(((await preview.innerText()).match(/읽는 날 ([\d,]+)일/) ?? [])[1]?.replace(/,/g, ""));
    const everyDay = await readingDaysText();
    expect(everyDay).toBeGreaterThanOrEqual(28);

    // 주일 제외를 켜면 읽는 날이 줄어든다.
    await page.getByRole("checkbox").check();
    await expect.poll(readingDaysText).toBeLessThan(everyDay);
    await page.getByRole("checkbox").uncheck();
    await expect.poll(readingDaysText).toBe(everyDay);

    // 달력: 지난 날짜는 고를 수 없고, 다음 달 15일을 고르면 미리보기가 그 날짜로 바뀐다.
    const next = new Date(today + "T00:00:00.000Z");
    next.setUTCDate(1);
    next.setUTCMonth(next.getUTCMonth() + 1);
    const startKey = next.toISOString().slice(0, 8) + "15";
    const toggle = page.getByRole("button", { name: new RegExp("^" + planDate(today).replace(/[()]/g, "\\$&")) });
    await expect(toggle).toContainText("오늘");
    await toggle.click();
    await expect(page.getByRole("button", { name: "이전 달" })).toBeDisabled();
    await expect(page.getByRole("button", { name: planDate(kstDateKey(-1)), exact: true })).toBeDisabled();
    await page.getByRole("button", { name: "다음 달" }).click();
    await page.getByRole("button", { name: planDate(startKey), exact: true }).click();
    await expect(page.getByRole("button", { name: "다음 달" })).toHaveCount(0);
    await expect(preview).toContainText(planDate(startKey) + " ~ " + planDate(planEndDate(startKey, 1)));

    // 통독 방식 안내
    await page.getByRole("button", { name: "통독 방식 설명" }).click();
    await expect(page.getByRole("heading", { name: "통독 방식 안내" })).toBeVisible();
    await page.keyboard.press("Escape");
    if (await page.getByRole("heading", { name: "통독 방식 안내" }).isVisible()) {
      await page.getByRole("heading", { name: "통독 방식 안내" }).locator("..").getByRole("button").click();
    }
    await page.getByRole("button", { name: "맥체인", exact: true }).click();
    await page.getByRole("button", { name: "정주행", exact: true }).click();

    // 필수 입력이 비면 만들어지지 않는다.
    await page.getByRole("button", { name: "생성", exact: true }).click();
    await expect(page).toHaveURL(/\/bible-room$/);

    const title = unique("성경방");
    await page.getByPlaceholder("방 제목").fill(title);
    await page.getByPlaceholder("방 설명").fill("브라우저 테스트용 성경방");
    await page.getByPlaceholder("입장 비밀번호").fill("pw-" + unique());
    await page.getByRole("button", { name: "생성", exact: true }).click();
    await expect(page).toHaveURL(/\/bible-room\/[^/]+$/);

    const room = await prisma.bibleRoom.findFirstOrThrow({ where: { creatorUserId: user.id }, include: { plans: { orderBy: { readingDate: "asc" } } } });
    expect(room).toMatchObject({ title, scope: "NEW_TESTAMENT", durationMonths: 1, excludeSunday: false, planType: "SEQUENTIAL" });
    expect(room.plans[0].readingDate.toISOString().slice(0, 10)).toBe(startKey);
    expect(room.plans.at(-1)!.readingDate.toISOString().slice(0, 10)).toBe(planEndDate(startKey, 1));
    await context.close();
  });
});

test.describe("Bible Room 읽기와 나눔", () => {
  test("장을 넘기며 읽기 완료를 체크하고, 구절을 눌러 묵상을 작성하면 나눔·플랜 탭에 반영된다", async ({ browser }) => {
    const { page, user, api, context } = await loginAsNewUser(browser);
    const created = await api.post<{ roomId: string }>("/api/bible-rooms", {
      title: unique("읽기방"), description: "읽기 테스트", password: "pw-" + unique(),
      scope: "NEW_TESTAMENT", planType: "SEQUENTIAL", durationMonths: 1, excludeSunday: false, startDate: kstDateKey(0)
    });
    expect(created.status).toBe(200);
    const roomId = created.body.roomId;

    await page.goto("/bible-room/" + roomId);
    const picker = page.getByRole("button", { name: "오늘 플랜의 장 목록 열기" });
    await expect(picker).toContainText("마태복음 1장");
    await expect(page.getByRole("button", { name: "이전 장", exact: true }).first()).toBeDisabled();
    await expect(page.getByRole("button", { name: "말씀 읽기 완료" })).toHaveCount(0);

    // 다음 장 → 장 목록에서 고르기 → 끝으로
    await page.getByRole("button", { name: "다음 장", exact: true }).first().click();
    await expect(picker).toContainText("마태복음 2장");
    await picker.click();
    await page.getByRole("button", { name: "마태복음 4장", exact: true }).click();
    await expect(picker).toContainText("마태복음 4장");
    await page.getByRole("button", { name: "끝", exact: true }).click();
    await expect(picker).toContainText(/\d+ \/ \d+/);
    const [, current, total] = ((await picker.innerText()).match(/(\d+) \/ (\d+)/) ?? []).map(Number);
    expect(current).toBe(total);

    // 마지막 장에서 읽기 완료
    const complete = page.getByRole("button", { name: "말씀 읽기 완료" });
    await complete.click();
    await expect.poll(() => prisma.bibleProgress.count({ where: { roomId, userId: user.id, isCompleted: true } })).toBe(1);
    await complete.click();
    await expect.poll(() => prisma.bibleProgress.count({ where: { roomId, userId: user.id, isCompleted: true } })).toBe(0);
    await complete.click();
    await expect.poll(() => prisma.bibleProgress.count({ where: { roomId, userId: user.id, isCompleted: true } })).toBe(1);

    // 구절을 눌러 묵상 작성
    const reflection = "오늘의 묵상 " + unique();
    await page.locator("p, div, button").filter({ hasText: /^1\S/ }).first().click();
    await page.getByRole("button", { name: "묵상 작성" }).click();
    await page.getByPlaceholder("묵상을 기록해보세요.").fill(reflection);
    await page.getByRole("button", { name: "저장", exact: true }).click();
    await expect.poll(() => prisma.bibleReflection.count({ where: { roomId, userId: user.id, deletedAt: null, content: reflection } })).toBe(1);

    await page.getByRole("button", { name: "나눔", exact: true }).click();
    await expect(visibleParagraph(page, reflection)).toBeVisible();

    await page.getByRole("button", { name: "플랜", exact: true }).click();
    await expect(page.getByText("읽기 1/1 · 나눔 1/1")).toBeVisible();
    await expect(page.getByText("전체 100%")).toBeVisible();
    await context.close();
  });

  test("여러 절을 골라 묵상을 쓰면 '2-4, 8' 로 표기되고, 나눔에서는 세 줄까지만 보이며 누르면 장 전체가 열린다", async ({ browser }) => {
    const { page, user, api, context } = await loginAsNewUser(browser);
    const created = await api.post<{ roomId: string }>("/api/bible-rooms", {
      title: unique("여러절방"), description: "여러 절 테스트", password: "pw-" + unique(),
      scope: "NEW_TESTAMENT", planType: "SEQUENTIAL", durationMonths: 1, excludeSunday: false, startDate: kstDateKey(0)
    });
    const roomId = created.body.roomId;

    await page.goto("/bible-room/" + roomId);
    await expect(page.getByRole("button", { name: "오늘 플랜의 장 목록 열기" })).toContainText("마태복음 1장");

    const verseRow = (verse: number) => page.locator(`[data-verse="${verse}"]`);
    const tools = page.locator('[data-guide="bible-verse-tools"]');

    // 누를 때마다 절이 더해지고, 다시 누르면 빠진다.
    await verseRow(8).getByRole("button").click();
    await expect(tools).toContainText("마태복음 1:8");
    for (const verse of [2, 4, 3, 6]) await verseRow(verse).getByRole("button").click();
    await expect(tools).toContainText("마태복음 1:2-4, 6, 8");
    await verseRow(6).getByRole("button").click();
    await expect(tools).toContainText("마태복음 1:2-4, 8");
    await expect(page.locator('[data-verse][data-selected="true"]')).toHaveCount(4);

    const reflection = "여러 절 묵상 " + unique();
    await page.getByRole("button", { name: "묵상 작성" }).click();
    await expect(page.getByText("마태복음 1:2-4, 8", { exact: true })).toBeVisible();
    await page.getByPlaceholder("묵상을 기록해보세요.").fill(reflection);
    await page.getByRole("button", { name: "저장", exact: true }).click();
    await expect.poll(async () => (await prisma.bibleReflection.findFirst({ where: { roomId, userId: user.id, content: reflection } }))?.verses).toEqual([2, 3, 4, 8]);

    // 저장하면 선택이 풀리고, 고른 절마다 내 나눔 표시가 붙는다.
    await expect(tools).toHaveCount(0);
    for (const verse of [2, 3, 4, 8]) await expect(verseRow(verse).locator('[data-my-reflection="true"]')).toBeVisible();
    await expect(page.locator('[data-my-reflection="true"]')).toHaveCount(4);
    await expect(page.getByText("❤️")).toHaveCount(0);
    const marker = await verseRow(2).locator('[data-my-reflection="true"]').evaluate((element) => {
      const style = getComputedStyle(element);
      return { background: style.backgroundColor, radius: parseFloat(style.borderTopLeftRadius) > 100, clone: style.boxDecorationBreak || style.getPropertyValue("-webkit-box-decoration-break") };
    });
    expect(marker).toEqual({ background: "rgba(20, 184, 166, 0.08)", radius: true, clone: "clone" });

    await page.getByRole("button", { name: "나눔", exact: true }).click();
    await expect(visibleParagraph(page, reflection)).toBeVisible();
    await expect(page.getByRole("button", { name: "마태복음 1:2-4, 8", exact: true })).toBeVisible();

    // 인용 본문은 세 줄까지만 보인다(네 절이라 넘친다).
    const passage = page.getByTestId("reflection-passage");
    const clamp = passage.locator("span.line-clamp-3");
    await expect(clamp).toBeVisible();
    const size = await clamp.evaluate((element) => ({
      lines: Math.round(element.clientHeight / parseFloat(getComputedStyle(element).lineHeight)),
      clipped: element.scrollHeight > element.clientHeight
    }));
    expect(size).toEqual({ lines: 3, clipped: true });

    // 누르면 장 전체 팝업이 열리고 고른 절이 모두 강조된다.
    await passage.click();
    await expect(page.getByRole("heading", { name: "마태복음 1장" })).toBeVisible();
    await expect(page.locator('p[data-focused="true"]')).toHaveCount(4);
    const labels = await page.locator('p[data-focused="true"] > span').allInnerTexts();
    expect(labels.map((label) => label.trim())).toEqual(["2", "3", "4", "8"]);
    await context.close();
  });

  test("한 번역본에서만 묶인 절은 그 번역본 기준으로 표시한다 (여호수아 2:12-13)", async ({ browser }) => {
    const { page, api, context } = await loginAsNewUser(browser);
    const created = await api.post<{ roomId: string }>("/api/bible-rooms", {
      title: unique("묶인절"), description: "절 표기 테스트", password: "pw-" + unique(),
      scope: "OLD_TESTAMENT", planType: "SEQUENTIAL", durationMonths: 12, excludeSunday: false, startDate: kstDateKey(0)
    });
    const roomId = created.body.roomId;
    // 오늘 읽을 분량을 여호수아 2장으로 바꿔 둔다.
    const today = await prisma.biblePlan.findFirstOrThrow({ where: { roomId }, orderBy: { readingDate: "asc" } });
    await prisma.biblePlan.deleteMany({ where: { roomId, readingDate: today.readingDate, id: { not: today.id } } });
    await prisma.biblePlan.update({ where: { id: today.id }, data: { bookCode: "JOS", startChapter: 2, endChapter: 2 } });

    await page.goto("/bible-room/" + roomId);
    await expect(page.getByRole("button", { name: "오늘 플랜의 장 목록 열기" })).toContainText("여호수아 2장");
    // 절 번호만 모은다. 개역한글은 12절과 13절이 한 절로 묶여 있고 13절이 따로 없다.
    const labels = page.locator("span.text-teal-700").filter({ hasText: /^\d+(-\d+)?$/ });
    await expect(labels.filter({ hasText: /^12-13$/ })).toHaveCount(1);
    const all = await labels.allInnerTexts();
    expect(all.slice(10, 13)).toEqual(["11", "12-13", "14"]);
    expect(all).not.toContain("13");
    expect(all.at(-1)).toBe("24");
    await expect(page.getByText("절에 포함되어 있음")).toHaveCount(0);
    await context.close();
  });

  test("성경방 설정: 글씨 크기·다크모드가 저장되고 방 정보를 볼 수 있다", async ({ browser }) => {
    const { page, api, user, context } = await loginAsNewUser(browser);
    const title = unique("설정방");
    const created = await api.post<{ roomId: string }>("/api/bible-rooms", {
      title, description: "설정 테스트", password: "pw-" + unique(),
      scope: "NEW_TESTAMENT", planType: "SEQUENTIAL", durationMonths: 1, excludeSunday: false, startDate: kstDateKey(0)
    });
    await page.goto("/bible-room/" + created.body.roomId);
    await page.getByRole("button", { name: "성경방 설정" }).click();
    await page.getByRole("button", { name: "A++", exact: true }).click();
    await expect.poll(() => page.evaluate(() => window.localStorage.getItem("wepray:bible-font-size"))).not.toBeNull();

    await page.getByRole("button", { name: "성경방 다크모드" }).click();
    await expect.poll(() => page.evaluate(() => Object.entries(window.localStorage).some(([key, value]) => key.includes("dark") && value === "true"))).toBe(true);

    await page.getByRole("button", { name: "방 정보", exact: true }).click();
    await expect(page.getByRole("heading", { name: "방 정보" })).toBeVisible();
    await expect(page.getByText(user.nickname!).first()).toBeVisible();
    await expect(page.getByText(title).first()).toBeVisible();
    await context.close();
  });
});
