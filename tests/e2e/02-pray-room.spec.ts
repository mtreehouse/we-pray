import { expect, test } from "@playwright/test";
import { acceptNextDialog, expectToast, loginAsNewUser, prisma, unique, visibleParagraph } from "./helpers";

const postText = visibleParagraph;

test.describe("Pray Room", () => {
  test("처음 방문하면 방 찾기·생성 안내가 뜨고, 확인을 누르면 다시 뜨지 않는다", async ({ browser }) => {
    const { page, context } = await loginAsNewUser(browser, { skipGuides: false });
    await page.goto("/pray-room");
    await expect(page.getByText("돋보기로 이미 만들어진 방을 찾고,")).toBeVisible();
    await page.getByRole("button", { name: "확인" }).click();
    await expect(page.getByText("돋보기로 이미 만들어진 방을 찾고,")).toHaveCount(0);

    await page.reload();
    await expect(page.getByText("아직 입장한 방이 없습니다.")).toBeVisible();
    await expect(page.getByText("돋보기로 이미 만들어진 방을 찾고,")).toHaveCount(0);
    await context.close();
  });

  test("방 생성 → 기도제목 작성·수정·삭제, 다른 사용자가 찾아서 입장하고 함께 기도한다", async ({ browser }) => {
    const owner = await loginAsNewUser(browser);
    const title = unique("기도방");
    const password = "pw-" + unique();
    const page = owner.page;

    // 방 생성: 입력값이 비면 거절된다.
    await page.goto("/pray-room");
    await page.getByRole("button", { name: "방 생성" }).click();
    await page.getByRole("button", { name: "생성", exact: true }).click();
    await expect(page).toHaveURL(/\/pray-room$/);
    await expect.poll(() => prisma.prayerRoom.count({ where: { creatorUserId: owner.user.id } })).toBe(0);

    await page.getByPlaceholder("방 제목").fill(title);
    await page.getByPlaceholder("방 설명").fill("브라우저 테스트용 방");
    await page.getByPlaceholder("입장 비밀번호").fill(password);
    await page.getByRole("button", { name: "생성", exact: true }).click();
    await expect(page).toHaveURL(/\/pray-room\/[^/]+$/);
    await expect(page.getByRole("heading", { name: title })).toBeVisible();
    const room = await prisma.prayerRoom.findFirstOrThrow({ where: { creatorUserId: owner.user.id } });

    // 기도제목 작성
    const content = "함께 기도해주세요 " + unique();
    await page.getByRole("button", { name: "기도제목 작성" }).click();
    await page.getByPlaceholder("함께 기도할 내용을 적어주세요.").fill(content);
    await page.getByRole("button", { name: "저장", exact: true }).click();
    await expect(postText(page, content)).toBeVisible();
    await expect.poll(() => prisma.prayerPost.count({ where: { roomId: room.id, deletedAt: null } })).toBe(1);

    // 다른 사용자가 검색해서 입장
    const guest = await loginAsNewUser(browser);
    const guestPage = guest.page;
    await guestPage.goto("/pray-room");
    await guestPage.getByRole("button", { name: "방 찾기" }).click();
    const search = guestPage.getByPlaceholder("방 제목 또는 방장");
    await search.fill("없는방" + unique());
    await search.press("Enter");
    await expect(guestPage.getByText("검색 결과가 없습니다.")).toBeVisible();

    await search.fill(title);
    await search.press("Enter");
    await guestPage.getByRole("button", { name: new RegExp(title) }).click();
    await expect(guestPage.getByText(title + " 입장")).toBeVisible();

    await guestPage.getByPlaceholder("입장 비밀번호").fill("wrong-password");
    await guestPage.getByRole("button", { name: "입장", exact: true }).click();
    await expectToast(guestPage, /비밀번호/);
    await expect(guestPage).toHaveURL(/\/pray-room$/);

    await guestPage.getByPlaceholder("입장 비밀번호").fill(password);
    await guestPage.getByRole("button", { name: "입장", exact: true }).click();
    await expect(guestPage).toHaveURL(new RegExp("/pray-room/" + room.id + "$"));
    await expect(postText(guestPage, content)).toBeVisible();

    // 함께 기도 누르기 / 취소
    await guestPage.getByRole("button", { name: "함께 기도", exact: true }).click();
    await expect(guestPage.getByRole("button", { name: "함께 기도 취소", exact: true })).toBeVisible();
    await expect.poll(() => prisma.prayerPostPrayer.count({ where: { userId: guest.user.id } })).toBe(1);
    await guestPage.getByRole("button", { name: "함께 기도 취소", exact: true }).click();
    await expect(guestPage.getByRole("button", { name: "함께 기도", exact: true })).toBeVisible();
    await expect.poll(() => prisma.prayerPostPrayer.count({ where: { userId: guest.user.id } })).toBe(0);

    // 방 설정에서 멤버 2명 확인 후 나가기
    await guestPage.getByRole("button", { name: "방 설정" }).click();
    await expect(guestPage.getByText("멤버 2")).toBeVisible();
    acceptNextDialog(guestPage, "방에서 나가시겠습니까?");
    await guestPage.getByRole("button", { name: "방 나가기" }).click();
    await expect(guestPage).toHaveURL(/\/pray-room$/);
    await expect(guestPage.getByText("아직 입장한 방이 없습니다.")).toBeVisible();

    await guest.context.close();

    // 작성자는 자기 글을 눌러 수정·응답 표시·삭제할 수 있다.
    await page.reload();
    const editButton = page.getByRole("button", { name: "수정", exact: true });
    const edited = "수정한 기도제목 " + unique();
    await postText(page, content).click();
    await editButton.click();
    await expect(page.getByRole("heading", { name: "기도제목 수정" })).toBeVisible();
    await page.getByPlaceholder("함께 기도할 내용을 적어주세요.").fill(edited);
    await page.getByRole("button", { name: "저장", exact: true }).click();
    await expect(postText(page, edited)).toBeVisible();
    await expect(postText(page, content)).toHaveCount(0);

    if (!(await editButton.isVisible())) await postText(page, edited).click();
    await page.getByRole("button", { name: "응답", exact: true }).click();
    await expect.poll(async () => (await prisma.prayerPost.findFirstOrThrow({ where: { roomId: room.id } })).answeredAt).not.toBeNull();

    if (!(await editButton.isVisible())) await postText(page, edited).click();
    await editButton.click();
    acceptNextDialog(page, "기도제목을 삭제하시겠습니까?");
    await page.getByRole("button", { name: "삭제", exact: true }).click();
    await expect(postText(page, edited)).toHaveCount(0);
    await expect.poll(() => prisma.prayerPost.count({ where: { roomId: room.id, deletedAt: null } })).toBe(0);

    await owner.context.close();
  });

  test("공유 링크로 들어오면 비밀번호를 입력해 바로 입장한다", async ({ browser }) => {
    const owner = await loginAsNewUser(browser);
    const title = unique("공유방");
    const created = await owner.api.post<{ roomId: string }>("/api/rooms", { title, description: "공유 테스트", password: "share-pw-1" });
    expect(created.status).toBe(200);
    await owner.context.close();

    const guest = await loginAsNewUser(browser);
    const page = guest.page;
    await page.goto("/join/pray-room/" + created.body.roomId);
    await expect(page.getByRole("heading", { name: title })).toBeVisible();
    await expect(page.getByText("공유받은 비밀번호를 입력해주세요.")).toBeVisible();

    await page.getByPlaceholder("입장 비밀번호").fill("wrong");
    await page.getByRole("button", { name: "입장", exact: true }).click();
    await expect(page.getByText(/비밀번호/).first()).toBeVisible();
    await expect(page).toHaveURL(/\/join\/pray-room\//);

    await page.getByPlaceholder("입장 비밀번호").fill("share-pw-1");
    await page.getByRole("button", { name: "입장", exact: true }).click();
    await expect(page).toHaveURL(new RegExp("/pray-room/" + created.body.roomId + "$"));
    await expect.poll(() => prisma.roomMember.count({ where: { roomId: created.body.roomId, userId: guest.user.id } })).toBe(1);
    await guest.context.close();
  });
});
