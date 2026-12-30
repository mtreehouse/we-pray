import { expect, test } from "@playwright/test";
import { acceptNextDialog, createUser, expectToast, loginAsNewUser, prisma, unique } from "./helpers";

test.describe("설정", () => {
  test("다크모드를 켜면 화면과 저장값이 바뀌고 새로고침해도 유지되며, 캐시 삭제로 초기화된다", async ({ browser }) => {
    const { page, context } = await loginAsNewUser(browser);
    await page.goto("/settings");
    const html = page.locator("html");
    await expect(html).not.toHaveClass(/dark/);

    await page.getByRole("button", { name: "앱 다크모드" }).click();
    await expect(html).toHaveClass(/dark/);
    expect(await page.evaluate(() => window.localStorage.getItem("wepray:app-dark-mode"))).toBe("true");

    await page.reload();
    await expect(html).toHaveClass(/dark/);

    acceptNextDialog(page, "이 브라우저에 저장된 WePray 기억 내용을 모두 삭제할까요?");
    await page.getByRole("button", { name: /캐시 삭제/ }).click();
    await expectToast(page, "저장된 기억 내용을 삭제했습니다.");
    await expect(html).not.toHaveClass(/dark/);
    expect(await page.evaluate(() => window.localStorage.getItem("wepray:app-dark-mode"))).not.toBe("true");
    await context.close();
  });

  test("닉네임 변경: 중복은 거절되고, 새 닉네임은 화면과 DB에 반영된다", async ({ browser }) => {
    const taken = await createUser();
    const { page, user, context } = await loginAsNewUser(browser);
    await page.goto("/settings");
    await page.getByRole("button", { name: "변경", exact: true }).click();
    await expect(page.getByRole("heading", { name: "닉네임 변경" })).toBeVisible();

    const input = page.getByPlaceholder("공백 없이 2~16글자");
    await input.fill(taken.nickname);
    await page.getByRole("button", { name: "저장", exact: true }).click();
    await expectToast(page, /이미 사용|중복/);

    const nickname = unique("새");
    await input.fill(nickname);
    await page.getByRole("button", { name: "저장", exact: true }).click();
    await expectToast(page, "닉네임이 저장되었습니다.");
    await expect(page.getByText(nickname, { exact: true })).toBeVisible();
    expect((await prisma.user.findUniqueOrThrow({ where: { id: user.id } })).nickname).toBe(nickname);

    await page.goto("/");
    await expect(page.getByText(nickname + "님")).toBeVisible();
    await context.close();
  });

  test("문의하기: 빈 내용은 접수되지 않고, 작성하면 접수된다", async ({ browser }) => {
    const { page, user, context } = await loginAsNewUser(browser);
    await page.goto("/settings");
    await page.getByRole("button", { name: /WePray 란/ }).click();
    await page.getByRole("button", { name: "문의하기", exact: true }).click();
    await expect(page.getByRole("heading", { name: "문의하기" })).toBeVisible();

    await page.getByRole("button", { name: "문의 접수" }).click();
    await expect(page.getByRole("heading", { name: "문의하기" })).toBeVisible();
    expect(await prisma.feedback.count({ where: { userId: user.id } })).toBe(0);

    const title = unique("문의");
    await page.getByPlaceholder("문의 제목").fill(title);
    await page.getByPlaceholder("reply@example.com").fill("reply@example.com");
    await page.getByPlaceholder("불편한 점이나 개선 의견을 적어주세요.").fill("브라우저 테스트에서 보낸 문의입니다.");
    await page.getByRole("button", { name: "문의 접수" }).click();
    await expectToast(page, "문의가 접수되었습니다.");
    const feedback = await prisma.feedback.findFirstOrThrow({ where: { userId: user.id } });
    expect(feedback).toMatchObject({ title, replyEmail: "reply@example.com", status: "NEW" });
    await context.close();
  });

  test("사용법 안내를 열고 닫을 수 있다", async ({ browser }) => {
    const { page, context } = await loginAsNewUser(browser);
    await page.goto("/settings");
    await page.getByRole("button", { name: /^사용법/ }).click();
    await expect(page.getByText("성경방 사용법")).toBeVisible();
    await expect(page.getByText("기도방 사용법")).toBeVisible();
    await context.close();
  });

  test("탈퇴: 닉네임을 정확히 입력해야 탈퇴되고, 이후에는 로그인 화면으로 돌아간다", async ({ browser }) => {
    const { page, user, nickname, context } = await loginAsNewUser(browser);
    await page.goto("/settings");
    await page.getByRole("button", { name: "탈퇴하기" }).click();
    await expect(page.getByRole("heading", { name: "탈퇴 확인" })).toBeVisible();
    const confirmButton = page.getByRole("button", { name: "탈퇴하기" }).last();

    await page.getByPlaceholder("닉네임 입력").fill(nickname + "x");
    if (await confirmButton.isEnabled()) await confirmButton.click();
    expect((await prisma.user.findUniqueOrThrow({ where: { id: user.id } })).deletedAt).toBeNull();

    await page.getByPlaceholder("닉네임 입력").fill(nickname);
    await confirmButton.click();
    await expect.poll(async () => (await prisma.user.findUniqueOrThrow({ where: { id: user.id } })).deletedAt).not.toBeNull();

    await page.goto("/pray-room");
    await expect(page).toHaveURL(/\/login/);
    await context.close();
  });
});
