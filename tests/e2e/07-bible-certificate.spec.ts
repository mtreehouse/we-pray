import fs from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { kstDateKey, loginAsNewUser, prisma, unique } from "./helpers";
import { finishRoom, readAllDays, shareAllDays } from "../helpers/finished-room";

type Api = Awaited<ReturnType<typeof loginAsNewUser>>["api"];

async function createRoom(api: Api) {
  const title = unique("완주방");
  const created = await api.post<{ roomId: string }>("/api/bible-rooms", {
    title, description: "증서 테스트", password: "pw-" + unique(),
    scope: "NEW_TESTAMENT", planType: "SEQUENTIAL", durationMonths: 1, excludeSunday: false, startDate: kstDateKey(0)
  });
  expect(created.status).toBe(200);
  return { roomId: created.body.roomId, title };
}

async function openPlanTab(page: Page, roomId: string) {
  await page.goto("/bible-room/" + roomId);
  await page.getByRole("button", { name: "플랜", exact: true }).click();
  await expect(page.getByText(/플랜$/).first()).toBeVisible();
}

/** 증서 이미지에서 (x, y) 위치(794 x 1123 기준)의 색을 읽는다. */
async function pixelAt(page: Page, x: number, y: number) {
  return page.getByTestId("certificate-image").evaluate(async (node, point) => {
    const image = node as HTMLImageElement;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    const ctx = canvas.getContext("2d")!;
    ctx.drawImage(image, 0, 0);
    const scale = image.naturalWidth / 794;
    // 잉크 티 하나에 걸리지 않도록 둘레 5x5 칸의 평균을 낸다.
    const data = ctx.getImageData(Math.round(point.x * scale) - 2, Math.round(point.y * scale) - 2, 5, 5).data;
    const sum = [0, 0, 0];
    for (let index = 0; index < data.length; index += 4) {
      sum[0] += data[index];
      sum[1] += data[index + 1];
      sum[2] += data[index + 2];
    }
    return sum.map((value) => Math.round(value / 25));
  }, { x, y });
}

/** CERTIFICATE_SCREENSHOT_DIR 이 있으면 만들어진 증서 이미지를 그대로 저장해 눈으로 확인할 수 있게 한다. */
async function saveCertificateImage(page: Page, name: string) {
  const dir = process.env.CERTIFICATE_SCREENSHOT_DIR;
  if (!dir) return;
  const base64 = await page.getByTestId("certificate-image").evaluate(async (node) => {
    const blob = await (await fetch((node as HTMLImageElement).src)).blob();
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let binary = "";
    for (const byte of bytes) binary += String.fromCharCode(byte);
    return btoa(binary);
  });
  fs.writeFileSync(path.join(dir, name), Buffer.from(base64, "base64"));
}

test.describe("통독 완주 증서", () => {
  test("진행 중인 방의 플랜 탭에는 증서 카드가 없다", async ({ browser }) => {
    const { page, api, context } = await loginAsNewUser(browser);
    const { roomId } = await createRoom(api);

    await openPlanTab(page, roomId);
    await expect(page.getByTestId("certificate-card")).toHaveCount(0);
    await context.close();
  });

  test("끝난 방에서 읽기를 다 채우지 못하면 버튼 없이 안내만 보인다", async ({ browser }) => {
    const { page, api, user, context } = await loginAsNewUser(browser);
    const { roomId } = await createRoom(api);
    await finishRoom(roomId);
    await readAllDays(roomId, user.id, 3);

    await openPlanTab(page, roomId);
    const card = page.getByTestId("certificate-card");
    await expect(card).toHaveAttribute("data-state", "locked");
    await expect(card).toContainText("완료해서 증서를 받아보세요");
    await expect(card.getByRole("button")).toHaveCount(0);
    await expect(card.getByTestId("certificate-sharing-hint")).toHaveCount(0);
    // 카드는 플랜 탭 맨 위(달력보다 위)에 있다.
    const cardBox = (await card.boundingBox())!;
    const calendarBox = (await page.locator('[data-guide="plan-calendar"]').boundingBox())!;
    expect(cardBox.y + cardBox.height).toBeLessThanOrEqual(calendarBox.y);
    await context.close();
  });

  test("읽기를 다 채운 사람은 이름을 넣어 증서를 발급받고, 보고, 내려받고, 다시 발급받을 수 있다", async ({ browser }) => {
    const { page, api, user, context } = await loginAsNewUser(browser);
    const { roomId, title } = await createRoom(api);
    await finishRoom(roomId);
    await readAllDays(roomId, user.id);

    await openPlanTab(page, roomId);
    const card = page.getByTestId("certificate-card");
    await expect(card).toHaveAttribute("data-state", "ready");
    await expect(card).toContainText("통독 완주 증서가 준비됐어요");
    await expect(card).toContainText("모든 날의 말씀 읽기를 채우셨어요.");
    // 읽기만 채운 사람에게는 나눔까지 채우면 달라지는 점을 알려준다.
    const hint = card.getByTestId("certificate-sharing-hint");
    await expect(hint).toHaveText("나눔까지 완료해서 증명서를 받아보세요.");
    // 도장이 찍히는 움직임과 버튼의 빛이 적용되어 있다.
    await expect(card.locator("img.bible-certificate-stamp")).toHaveCSS("animation-name", "bibleCertificateStamp");
    await expect(card.locator(".bible-certificate-shine")).toHaveCSS("animation-name", "bibleCertificateShine");

    // 이름 없이 누르면 발급되지 않는다.
    await card.getByRole("button", { name: "증서 발급받기" }).click();
    await page.getByRole("button", { name: "발급받기", exact: true }).click();
    await expect(page.getByText("증서에 넣을 이름을 입력해주세요.")).toBeVisible();
    expect(await prisma.bibleCertificate.count({ where: { roomId } })).toBe(0);

    await page.getByLabel("증서에 넣을 이름").fill("홍길동");
    await page.getByRole("button", { name: "발급받기", exact: true }).click();

    // 증서가 그려져 보인다.
    const image = page.getByTestId("certificate-image");
    await expect(image).toBeVisible();
    await expect(image).toHaveAttribute("alt", "홍길동 님의 성경 통독 완주 증서");
    expect(await image.evaluate((node) => [(node as HTMLImageElement).naturalWidth, (node as HTMLImageElement).naturalHeight])).toEqual([1588, 2246]);
    const row = await prisma.bibleCertificate.findUniqueOrThrow({ where: { roomId_userId: { roomId, userId: user.id } } });
    const number = `WP-${kstDateKey(0).slice(0, 4)}-${String(row.serial).padStart(6, "0")}`;
    expect(row.name).toBe("홍길동");
    await expect(page.getByText("발급번호 " + number).first()).toBeVisible();
    // 도장의 바깥 테 자리는 붉은색, 종이 여백은 거의 흰색이다.
    const seal = await pixelAt(page, 512, 962);
    expect(seal[0]).toBeGreaterThan(170);
    expect(seal[0] - seal[1]).toBeGreaterThan(90);
    const paper = await pixelAt(page, 120, 300);
    expect(Math.min(paper[0], paper[1], paper[2])).toBeGreaterThan(235);
    await saveCertificateImage(page, "app-certificate-read.png");
    // 증서 글꼴이 실제로 받아져 쓰였다(기기 기본 글꼴로 그려지지 않았다).
    expect(await page.evaluate(() => [...document.fonts].filter((face) => face.status === "loaded").map((face) => face.family.replace(/['"]/g, "")))).toEqual(
      expect.arrayContaining(["WePray Certificate Serif", "WePray Certificate Sans"])
    );

    // 내려받기
    const [download] = await Promise.all([page.waitForEvent("download"), page.getByTestId("certificate-download").click()]);
    expect(download.suggestedFilename()).toBe("WePray-통독완주증서-홍길동.png");
    const file = await download.path();
    expect(fs.statSync(file).size).toBeGreaterThan(50_000);

    // 닫으면 카드가 발급된 상태로 바뀌어 있고, 다시 볼 수 있다.
    await page.getByRole("button", { name: "닫기", exact: true }).click();
    await expect(card).toHaveAttribute("data-state", "issued");
    await expect(card).toContainText("홍길동 님의 완주 증서");
    await expect(hint).toBeVisible();
    await expect(card).toContainText("발급번호 " + number);
    await card.getByRole("button", { name: "증서 보기" }).click();
    await expect(image).toBeVisible();
    await page.getByRole("button", { name: "닫기", exact: true }).click();

    // 이름을 바꿔 다시 발급해도 번호는 같다.
    await card.getByRole("button", { name: "이름 다시 입력하기" }).click();
    await expect(page.getByLabel("증서에 넣을 이름")).toHaveValue("홍길동");
    await page.getByLabel("증서에 넣을 이름").fill("김은혜");
    await page.getByRole("button", { name: "다시 발급받기" }).click();
    await expect(image).toHaveAttribute("alt", "김은혜 님의 성경 통독 완주 증서");
    await page.getByRole("button", { name: "닫기", exact: true }).click();
    await expect(card).toContainText("김은혜 님의 완주 증서");
    await expect(card).toContainText("발급번호 " + number);

    // 새로 들어와도 발급된 상태로 보인다.
    await openPlanTab(page, roomId);
    await expect(page.getByTestId("certificate-card")).toHaveAttribute("data-state", "issued");
    expect(title).toBeTruthy();
    await context.close();
  });

  test("나눔까지 다 채운 사람은 카드 문구에 나눔이 들어가고 증서가 발급된다", async ({ browser }) => {
    const { page, api, user, context } = await loginAsNewUser(browser);
    const { roomId } = await createRoom(api);
    await finishRoom(roomId);
    await readAllDays(roomId, user.id);
    await shareAllDays(roomId, user.id);

    await openPlanTab(page, roomId);
    const card = page.getByTestId("certificate-card");
    await expect(card).toContainText("모든 날의 말씀 읽기와 나눔을 채우셨어요.");
    await expect(card.getByTestId("certificate-sharing-hint")).toHaveCount(0);
    await card.getByRole("button", { name: "증서 발급받기" }).click();
    await page.getByLabel("증서에 넣을 이름").fill("이나눔");
    await page.getByRole("button", { name: "발급받기", exact: true }).click();
    await expect(page.getByTestId("certificate-image")).toBeVisible();
    await saveCertificateImage(page, "app-certificate-share.png");
    await context.close();
  });

  test("플랜 탭을 다시 열면 증서 상태를 새로 기다리지 않고 카드가 바로 보인다", async ({ browser }) => {
    const { page, api, user, context } = await loginAsNewUser(browser);
    const { roomId } = await createRoom(api);
    await finishRoom(roomId);
    await readAllDays(roomId, user.id);

    // 방 화면을 열 때 미리 받아 둔다(플랜 탭을 누르기 전).
    const prefetch = page.waitForResponse((response) => response.url().endsWith(`/api/bible-rooms/${roomId}/certificate`));
    await page.goto("/bible-room/" + roomId);
    await prefetch;

    // 이후에는 응답을 한참 늦춰도 탭을 누르자마자 카드가 있다.
    await page.route(`**/api/bible-rooms/${roomId}/certificate`, async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 5_000));
      await route.continue().catch(() => undefined);
    });
    for (let round = 0; round < 2; round += 1) {
      await page.getByRole("button", { name: "플랜", exact: true }).click();
      await expect(page.getByTestId("certificate-card")).toBeVisible({ timeout: 1_000 });
      await page.getByRole("button", { name: "나눔", exact: true }).click();
      await expect(page.getByTestId("certificate-card")).toHaveCount(0);
    }
    await context.close();
  });

  test("다크 모드에서도 카드가 보인다", async ({ browser }) => {
    const { page, api, user, context } = await loginAsNewUser(browser);
    const { roomId } = await createRoom(api);
    await finishRoom(roomId);
    await readAllDays(roomId, user.id);
    await context.addInitScript(() => window.localStorage.setItem("wepray:app-dark-mode", "true"));

    await openPlanTab(page, roomId);
    const card = page.getByTestId("certificate-card");
    await expect(card).toBeVisible();
    // 도장은 잠깐 뒤에 찍혀 나타난다.
    await expect(card.locator("img.bible-certificate-stamp")).toHaveCSS("opacity", "1");
    const dir = process.env.CERTIFICATE_SCREENSHOT_DIR;
    if (dir) await card.screenshot({ path: path.join(dir, "app-card-dark.png") });
    await context.close();
  });
});
