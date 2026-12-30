import { expect, test } from "@playwright/test";
import { createUser, expectToast, loginAsNewUser, prisma, unique } from "./helpers";

test.describe("로그인 화면", () => {
  test("로그인하지 않고 방 목록에 가면 로그인 화면으로 이동한다", async ({ page }) => {
    await page.goto("/pray-room");
    await expect(page).toHaveURL(/\/login/);
    await expect(page.getByRole("button", { name: /Google/ })).toBeVisible();
    await expect(page.getByRole("button", { name: /Kakao|카카오/ })).toBeVisible();
    await expect(page.getByRole("button", { name: /Naver|네이버/ })).toBeVisible();
  });

  test("로그인하지 않아도 홈과 Pray News 는 볼 수 있다", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("link", { name: /Pray News/ })).toBeVisible();
    await page.getByRole("link", { name: /Pray News/ }).click();
    await expect(page).toHaveURL(/\/pray-news$/);
    await expect(page.getByText("WePray 소식과 공지사항을 읽을 수 있습니다.")).toBeVisible();
  });
});

test.describe("로그인 후 이동 경로", () => {
  test("next 에 외부 주소처럼 해석되는 값을 넣어도 사이트 밖으로 나가지 않는다", async ({ browser, baseURL }) => {
    const { page, context } = await loginAsNewUser(browser);
    for (const next of ["/\\evil.example", "//evil.example", "https://evil.example", "/\tevil.example"]) {
      await page.goto("/login?next=" + encodeURIComponent(next));
      await page.waitForLoadState("networkidle");
      expect(new URL(page.url()).origin, next).toBe(new URL(baseURL!).origin);
    }

    // 정상 경로는 그대로 이동한다.
    await page.goto("/login?next=" + encodeURIComponent("/settings"));
    await expect(page).toHaveURL(/\/settings$/);
    await context.close();
  });
});

test.describe("닉네임 설정", () => {
  test("닉네임이 없는 사용자는 닉네임 화면으로 가고, 잘못된 입력은 거절된다", async ({ browser }) => {
    const taken = await createUser();
    const { page, user, context } = await loginAsNewUser(browser, { nickname: null });

    await page.goto("/pray-room");
    await expect(page).toHaveURL(/\/nickname/);

    const input = page.getByPlaceholder("공백 없이 2~16글자");
    const save = page.getByRole("button", { name: "저장" });

    await input.fill("a");
    await save.click();
    await expect(page).toHaveURL(/\/nickname/);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: user.id } })).nickname).toBeNull();

    await input.fill(taken.nickname);
    await save.click();
    await expectToast(page, /이미 사용|중복/);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: user.id } })).nickname).toBeNull();

    // 입력란은 16글자까지만 받는다.
    await input.fill("가".repeat(30));
    await expect(input).toHaveValue("가".repeat(16));

    const nickname = unique("닉");
    await input.fill(nickname);
    await save.click();
    await expect(page).not.toHaveURL(/\/nickname/);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: user.id } })).nickname).toBe(nickname);
    await context.close();
  });

  test("홈 화면에 내 닉네임이 보이고 메뉴로 이동할 수 있다", async ({ browser }) => {
    const { page, nickname, context } = await loginAsNewUser(browser);
    await page.goto("/");
    await expect(page.getByText(nickname + "님")).toBeVisible();
    await expect(page.getByRole("link", { name: /관리자 화면/ })).toHaveCount(0);

    await page.getByRole("link", { name: /Bible Room/ }).click();
    await expect(page).toHaveURL(/\/bible-room$/);
    await page.getByRole("link", { name: "홈으로" }).click();
    await expect(page).toHaveURL(/\/$/);
    await context.close();
  });
});
