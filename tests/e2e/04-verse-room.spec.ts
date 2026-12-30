import { expect, test } from "@playwright/test";
import { acceptNextDialog, expectToast, loginAsNewUser, prisma } from "./helpers";

test.describe("Verse Room", () => {
  test("말씀을 골라 카드를 만들고, 단계별 암송 화면을 거쳐 완료 처리·삭제한다", async ({ browser }) => {
    const { page, user, context } = await loginAsNewUser(browser);
    await page.goto("/verse-room");
    await expect(page.getByText("암송 중인 카드가 없습니다. 새로운 말씀을 추가해보세요.")).toBeVisible();

    // 아무것도 고르지 않으면 추가되지 않는다.
    await page.getByRole("button", { name: "말씀 추가" }).click();
    await expect(page.getByRole("button", { name: /^1절태초에/ })).toBeVisible();
    await page.getByRole("button", { name: "선택한 말씀 추가" }).click();
    await expectToast(page, "추가할 말씀을 선택해주세요.");

    // 2장으로 바꾸면 본문이 바뀌고, 다시 1장에서 1~2절을 고른다.
    const chapterSelect = page.getByRole("combobox");
    await chapterSelect.selectOption({ label: "2장" });
    await expect(page.getByRole("button", { name: /^1절천지와 만물이/ })).toBeVisible();
    await chapterSelect.selectOption({ label: "1장" });
    await page.getByRole("button", { name: /^1절태초에/ }).click();
    await page.getByRole("button", { name: /^2절땅이 혼돈하고/ }).click();
    await expect(page.getByRole("heading", { name: "선택한 말씀" })).toBeVisible();
    await page.getByRole("button", { name: "선택한 말씀 추가" }).click();
    await expectToast(page, "1개의 말씀카드를 추가했습니다.");

    const card = await prisma.bibleMemoryCard.findFirstOrThrow({ where: { userId: user.id } });
    expect(card).toMatchObject({ bookCode: "GEN", chapter: 1, startVerse: 1, endVerse: 2 });
    await expect(page.getByText("1개 표시 중")).toBeVisible();

    // 카드 상세: 단계 이동
    await page.getByRole("link", { name: /창세기 1:1-2/ }).click();
    await expect(page).toHaveURL(new RegExp("/verse-room/" + card.id + "$"));
    await expect(page.getByText("태초에 하나님이 천지를 창조하시니라").first()).toBeVisible();

    await page.getByRole("button", { name: "절별 보기", exact: true }).click();
    await expect(page.getByText("1 / 2절")).toBeVisible();
    await page.getByRole("button", { name: /다음/ }).click();
    await expect(page.getByText("2 / 2절")).toBeVisible();

    await page.getByRole("button", { name: "첫 글자 힌트", exact: true }).click();
    // 힌트 단계에서는 본문 전체가 보이지 않는다.
    await expect(page.getByText("태초에 하나님이 천지를 창조하시니라")).toHaveCount(0);

    // 직접 입력: 정확히 입력하면 유사도 100%
    await page.getByRole("button", { name: "직접 입력", exact: true }).click();
    await expect(page.getByText("전체 유사도 0%")).toBeVisible();
    await page.getByPlaceholder("1절 말씀을 입력해보세요.").fill("태초에 하나님이 천지를 창조하시니라");
    await expect(page.getByText("유사도 100%", { exact: true }).first()).toBeVisible();
    await page.getByRole("button", { name: "입력 전체 초기화" }).click();
    await expect(page.getByPlaceholder("1절 말씀을 입력해보세요.")).toHaveValue("");

    // 암송 완료 체크
    await page.getByRole("button", { name: "암송 완료", exact: true }).click();
    await page.getByRole("button", { name: "완전히 외웠어요" }).click();
    await expectToast(page, "암송 상태를 저장했습니다.");
    await expect.poll(async () => (await prisma.bibleMemoryProgress.findUnique({ where: { cardId: card.id } }))?.mastery).toBe("MEMORIZED");

    // 목록의 필터
    await page.goto("/verse-room");
    await expect(page.getByText("암송 중인 카드가 없습니다. 새로운 말씀을 추가해보세요.")).toBeVisible();
    await page.getByRole("tab", { name: "완료", exact: true }).click();
    await expect(page.getByRole("link", { name: /창세기 1:1-2/ })).toBeVisible();
    await page.getByRole("tab", { name: "전체", exact: true }).click();
    await expect(page.getByRole("link", { name: /창세기 1:1-2/ })).toBeVisible();

    // 설정에서 전체 삭제
    await page.getByRole("button", { name: "성경 암송 설정" }).click();
    acceptNextDialog(page, "모든 말씀카드를 삭제하시겠습니까?");
    await page.getByRole("button", { name: "전체 삭제", exact: true }).click();
    await expectToast(page, "모든 말씀카드를 삭제했습니다.");
    await expect.poll(() => prisma.bibleMemoryCard.count({ where: { userId: user.id } })).toBe(0);
    await context.close();
  });

  test("로그인하지 않으면 말씀을 저장할 수 없다는 안내가 나온다", async ({ page }) => {
    await page.goto("/verse-room");
    await page.getByRole("button", { name: "말씀 추가" }).click();
    await page.getByRole("button", { name: /^1절태초에/ }).click();
    await page.getByRole("button", { name: /선택한 말씀 추가|로그인/ }).last().click();
    await expect(page.getByText(/로그인 후 성경 암송을 저장할 수 있습니다/).first()).toBeVisible();
  });
});
