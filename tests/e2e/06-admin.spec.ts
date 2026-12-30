import { expect, test } from "@playwright/test";
import { acceptNextDialog, createUser, expectToast, loginAsNewUser, prisma, unique } from "./helpers";

test.describe("관리자 화면", () => {
  test("일반 사용자는 관리자 화면에 들어갈 수 없다", async ({ browser }) => {
    const { page, context } = await loginAsNewUser(browser);
    await page.goto("/admin/users");
    await expect(page).not.toHaveURL(/\/admin/);
    await context.close();
  });

  test("Pray News 작성 → 공개 화면에 노출 → 수정 → 삭제", async ({ browser }) => {
    const { page, context } = await loginAsNewUser(browser, { role: "admin" });
    await page.goto("/admin/pray-news");

    // 제목이 없으면 등록되지 않는다.
    await page.getByRole("button", { name: "공지 등록" }).click();
    await expectToast(page, "제목을 입력해주세요.");

    const title = unique("소식");
    const body = "브라우저에서 작성한 소식 " + unique();
    await page.getByPlaceholder("제목").fill(title);
    await page.getByRole("button", { name: "공지 등록" }).click();
    await expectToast(page, "내용을 입력해주세요.");

    const editor = page.locator('[contenteditable="true"]');
    await editor.click();
    await page.keyboard.type(body);
    await page.getByRole("button", { name: "공지 등록" }).click();
    await expectToast(page, "소식을 등록했습니다.");
    const news = await prisma.prayNews.findFirstOrThrow({ where: { title } });
    expect(news.content).toContain(body);

    // 공개 화면
    await page.goto("/pray-news");
    await page.getByText(title).click();
    await expect(page.getByText(body).first()).toBeVisible();

    // 수정
    await page.goto("/admin/pray-news");
    const item = page.locator("article, li, div").filter({ hasText: title }).filter({ has: page.getByRole("button", { name: "수정", exact: true }) }).last();
    await item.getByRole("button", { name: "수정", exact: true }).click();
    const editedTitle = title + "-수정";
    await page.getByPlaceholder("제목").fill(editedTitle);
    await page.getByRole("button", { name: "수정 저장" }).click();
    await expectToast(page, "소식을 수정했습니다.");
    await expect.poll(async () => (await prisma.prayNews.findUniqueOrThrow({ where: { id: news.id } })).title).toBe(editedTitle);

    // 삭제
    const editedItem = page.locator("article, li, div").filter({ hasText: editedTitle }).filter({ has: page.getByRole("button", { name: "삭제", exact: true }) }).last();
    acceptNextDialog(page, "'" + editedTitle + "' 소식을 삭제할까요?");
    await editedItem.getByRole("button", { name: "삭제", exact: true }).click();
    await expectToast(page, "소식을 삭제했습니다.");
    await page.goto("/pray-news");
    await expect(page.getByText(editedTitle)).toHaveCount(0);
    await context.close();
  });

  test("사용자 관리: 검색, 저작권 허용 토글, 닉네임 확인 후 삭제(닉네임은 다시 쓸 수 있게 풀린다)", async ({ browser }) => {
    const target = await createUser();
    const { page, context } = await loginAsNewUser(browser, { role: "admin" });
    await page.goto("/admin/users");

    // 자기 자신은 삭제 버튼이 비활성화되어 있다.
    await expect(page.getByRole("button", { name: "사용자 삭제" }).first()).toBeDisabled();

    await page.getByPlaceholder("닉네임, 로그인, 권한 검색").fill(target.nickname);
    await page.getByRole("button", { name: "검색", exact: true }).click();
    await expect(page.getByRole("button", { name: "사용자 삭제" })).toHaveCount(1);

    await page.getByRole("button", { name: new RegExp("^" + target.nickname) }).click();
    await page.getByRole("button", { name: "저작권 허용" }).click();
    await expectToast(page, "저작권 허용을 켰습니다.");
    await expect.poll(async () => (await prisma.user.findUniqueOrThrow({ where: { id: target.user.id } })).bibleCopyrightAllowed).toBe(true);

    await page.getByRole("button", { name: "사용자 삭제" }).click();
    await expect(page.getByRole("heading", { name: "사용자 삭제" })).toBeVisible();
    await page.getByPlaceholder("닉네임 입력").fill(target.nickname + "x");
    // 닉네임이 다르면 삭제 버튼이 눌리지 않는다.
    await expect(page.getByRole("button", { name: "삭제", exact: true })).toBeDisabled();
    expect((await prisma.user.findUniqueOrThrow({ where: { id: target.user.id } })).deletedAt).toBeNull();

    await page.getByPlaceholder("닉네임 입력").fill(target.nickname);
    await page.getByRole("button", { name: "삭제", exact: true }).click();
    await expectToast(page, "사용자를 삭제 처리했습니다.");
    const deleted = await prisma.user.findUniqueOrThrow({ where: { id: target.user.id } });
    expect(deleted.deletedAt).not.toBeNull();
    expect(deleted.nickname).toBeNull();
    await context.close();
  });

  test("문의 관리: 접수된 문의를 찾아 메모를 저장하고 종료·종료 취소한다", async ({ browser }) => {
    const writer = await createUser();
    const title = unique("문의");
    const sent = await writer.api.post("/api/feedbacks", { title, content: "관리자 화면 테스트용 문의입니다.", replyEmail: "" });
    expect(sent.status).toBeLessThan(300);
    const feedback = await prisma.feedback.findFirstOrThrow({ where: { title } });

    const { page, context } = await loginAsNewUser(browser, { role: "admin" });
    await page.goto("/admin/feedbacks");
    await page.getByPlaceholder("FB0001, 내용, 사용자 검색").fill(title);
    await page.getByRole("button", { name: "검색", exact: true }).click();
    await page.getByRole("button", { name: new RegExp(title) }).click();
    await expect(page.getByText("관리자 화면 테스트용 문의입니다.")).toBeVisible();

    await page.getByPlaceholder("처리 내용이나 답변 메모를 남겨주세요.").fill("확인했습니다.");
    await page.getByRole("button", { name: "메모 저장" }).click();
    await expect.poll(async () => (await prisma.feedback.findUniqueOrThrow({ where: { id: feedback.id } })).adminMemo).toBe("확인했습니다.");

    await page.getByRole("button", { name: "종료", exact: true }).click();
    await expectToast(page, "문의를 종료했습니다.");
    await expect.poll(async () => (await prisma.feedback.findUniqueOrThrow({ where: { id: feedback.id } })).status).toBe("CLOSED");

    // 종료한 문의는 기본(미종료) 목록에서 빠지고 "종료" 필터에서 보인다.
    await expect(page.getByRole("button", { name: new RegExp(title) })).toHaveCount(0);
    await page.getByLabel("상태").selectOption({ label: "종료" });
    await page.getByRole("button", { name: new RegExp(title) }).click();
    await page.getByRole("button", { name: "종료 취소" }).click();
    await expectToast(page, "문의 종료를 취소했습니다.");
    await expect.poll(async () => (await prisma.feedback.findUniqueOrThrow({ where: { id: feedback.id } })).status).toBe("NEW");
    await context.close();
  });
});
