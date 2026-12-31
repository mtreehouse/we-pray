import { describe, expect, it } from "vitest";
import {
  buildCertificateStatus,
  canIssueCertificate,
  formatCertificateNumber,
  kstDateKeyOf,
  normalizeCertificateName
} from "@/lib/bible-certificate";
import {
  certificateBodyLines,
  formatCertificateIssuedDate,
  formatCertificatePeriod,
  formatCertificateScope
} from "@/lib/certificate-canvas";

const day = (key: string) => new Date(`${key}T00:00:00.000Z`);
const plans = [
  { readingDate: day("2026-05-01"), bookCode: "GEN", startChapter: 1, endChapter: 3 },
  { readingDate: day("2026-05-02"), bookCode: "GEN", startChapter: 4, endChapter: 5 },
  { readingDate: day("2026-05-02"), bookCode: "EXO", startChapter: 1, endChapter: 1 },
  { readingDate: day("2026-05-03"), bookCode: "EXO", startChapter: 2, endChapter: 4 }
];
const allDates = [day("2026-05-01"), day("2026-05-02"), day("2026-05-03")];
const reflection = (bookCode: string, chapter: number) => ({ bookCode, chapter, createdAt: new Date("2026-05-10T03:00:00.000Z") });

describe("발급번호", () => {
  it("처음 발급한 해(한국 시간)와 여섯 자리 순번으로 만든다", () => {
    expect(formatCertificateNumber(127, new Date("2026-12-31T05:00:00.000Z"))).toBe("WP-2026-000127");
    expect(formatCertificateNumber(1, new Date("2026-12-31T15:00:00.000Z"))).toBe("WP-2027-000001");
    expect(formatCertificateNumber(1234567, new Date("2027-03-01T00:00:00.000Z"))).toBe("WP-2027-1234567");
  });

  it("한국 시간 날짜를 구한다", () => {
    expect(kstDateKeyOf(new Date("2026-12-31T14:59:59.000Z"))).toBe("2026-12-31");
    expect(kstDateKeyOf(new Date("2026-12-31T15:00:00.000Z"))).toBe("2027-01-01");
  });
});

describe("증서 이름", () => {
  it("앞뒤 공백과 겹친 공백·줄바꿈을 정리한다", () => {
    expect(normalizeCertificateName("  홍  길동\n")).toBe("홍 길동");
  });

  it("비었거나 20자를 넘거나 문자열이 아니면 받지 않는다", () => {
    expect(normalizeCertificateName("   ")).toBeNull();
    expect(normalizeCertificateName("가".repeat(21))).toBeNull();
    expect(normalizeCertificateName("가".repeat(20))).toBe("가".repeat(20));
    expect(normalizeCertificateName(undefined)).toBeNull();
    expect(normalizeCertificateName(123)).toBeNull();
  });
});

describe("완주 상태", () => {
  it("플랜의 마지막 날이 지나야 끝난 방이다", () => {
    expect(buildCertificateStatus(plans, [], [], "2026-05-03").planCompleted).toBe(false);
    expect(buildCertificateStatus(plans, [], [], "2026-05-04").planCompleted).toBe(true);
  });

  it("모든 날을 읽어야 읽기 완주이고, 하루라도 빠지면 아니다", () => {
    const full = buildCertificateStatus(plans, allDates, [], "2026-06-01");
    expect(full).toMatchObject({ readingComplete: true, sharingComplete: false, totalDays: 3, readDays: 3, sharedDays: 0 });
    expect(canIssueCertificate(full)).toBe(true);

    const partial = buildCertificateStatus(plans, allDates.slice(0, 2), [], "2026-06-01");
    expect(partial).toMatchObject({ readingComplete: false, readDays: 2 });
    expect(canIssueCertificate(partial)).toBe(false);
  });

  it("플랜에 없는 날의 완료 기록은 세지 않는다", () => {
    const status = buildCertificateStatus(plans, [day("2026-05-01"), day("2026-05-02"), day("2026-04-30")], [], "2026-06-01");
    expect(status).toMatchObject({ readingComplete: false, readDays: 2 });
  });

  it("모든 날에 나눔이 있어야 나눔 완주다(하루에 여러 편이어도 하루로 센다)", () => {
    const twoDays = buildCertificateStatus(plans, allDates, [reflection("GEN", 1), reflection("GEN", 2), reflection("EXO", 1)], "2026-06-01");
    expect(twoDays).toMatchObject({ sharingComplete: false, sharedDays: 2 });

    const everyDay = buildCertificateStatus(plans, allDates, [reflection("GEN", 3), reflection("GEN", 5), reflection("EXO", 4)], "2026-06-01");
    expect(everyDay).toMatchObject({ sharingComplete: true, sharedDays: 3 });
  });

  it("플랜에 없는 장의 나눔은 세지 않는다", () => {
    const status = buildCertificateStatus(plans, allDates, [reflection("PSA", 1)], "2026-06-01");
    expect(status.sharedDays).toBe(0);
  });

  it("읽기를 다 채워도 방이 끝나기 전에는 발급할 수 없다", () => {
    expect(canIssueCertificate(buildCertificateStatus(plans, allDates, [], "2026-05-03"))).toBe(false);
  });

  it("기간과 읽은 권·장 수를 구한다(같은 장을 두 번 읽어도 한 번만 센다)", () => {
    const repeated = [...plans, { readingDate: day("2026-05-03"), bookCode: "GEN", startChapter: 1, endChapter: 1 }];
    expect(buildCertificateStatus(repeated, [], [], "2026-06-01")).toMatchObject({
      startDate: "2026-05-01",
      endDate: "2026-05-03",
      bookCount: 2,
      chapterCount: 9
    });
  });

  it("플랜이 없으면 아무것도 완주가 아니다", () => {
    expect(buildCertificateStatus([], [], [], "2026-06-01")).toMatchObject({
      planCompleted: false,
      readingComplete: false,
      sharingComplete: false,
      startDate: null,
      endDate: null
    });
  });
});

describe("증서 문구", () => {
  it("나눔까지 채운 사람은 문구에 나눔이 들어간다", () => {
    expect(certificateBodyLines(false).join(" ")).not.toContain("나누며");
    expect(certificateBodyLines(true).join(" ")).toContain("날마다 묵상을 나누며");
  });

  it("발급일·기간·범위 표기", () => {
    expect(formatCertificateIssuedDate("2026-12-31")).toBe("2026년 12월 31일");
    expect(formatCertificatePeriod("2026-05-29", "2026-06-28")).toBe("2026. 5. 29. ~ 2026. 6. 28.");
    expect(formatCertificatePeriod(null, "2026-06-28")).toBe("");
    expect(formatCertificateScope("ALL", "SEQUENTIAL", 66, 1189)).toBe("성경 전체 (66권 1,189장) · 정주행");
    expect(formatCertificateScope("NEW_TESTAMENT", "MCHEYNE", 27, 260)).toBe("신약 (27권 260장) · 맥체인");
  });
});
