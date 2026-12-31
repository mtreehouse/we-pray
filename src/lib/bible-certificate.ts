// 통독 완주 증서 계산. Prisma 없이 쓸 수 있는 순수 함수만 둔다.
import { findReflectionPlanDate } from "@/lib/bible-plan-orders";

export const CERTIFICATE_NAME_MAX_LENGTH = 20;
export const CERTIFICATE_VERSE = { bookCode: "PSA", chapter: 119, verse: 105, citation: "시편 119:105" } as const;

const KST_OFFSET_MS = 9 * 60 * 60 * 1000;

function dateKey(date: Date) {
  return date.toISOString().slice(0, 10);
}

/** 한국 시간 기준 날짜(YYYY-MM-DD). */
export function kstDateKeyOf(date: Date) {
  return new Date(date.getTime() + KST_OFFSET_MS).toISOString().slice(0, 10);
}

/** 발급번호. 처음 발급한 해(한국 시간)와 순번으로 만든다. 예: WP-2026-000127 */
export function formatCertificateNumber(serial: number, createdAt: Date) {
  return `WP-${kstDateKeyOf(createdAt).slice(0, 4)}-${String(serial).padStart(6, "0")}`;
}

/** 증서에 적을 이름을 다듬는다. 쓸 수 없는 값이면 null. */
export function normalizeCertificateName(value: unknown) {
  if (typeof value !== "string") return null;
  const name = value.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
  if (!name || [...name].length > CERTIFICATE_NAME_MAX_LENGTH) return null;
  return name;
}

type PlanRow = { readingDate: Date; bookCode: string; startChapter: number; endChapter: number };
type ReflectionRow = { bookCode: string; chapter: number; createdAt: Date };

export type CertificateStatus = {
  /** 플랜의 마지막 날이 지났는지(오늘이 마지막 날보다 뒤) */
  planCompleted: boolean;
  /** 플랜의 모든 날에 읽기 완료를 눌렀는지 */
  readingComplete: boolean;
  /** 플랜의 모든 날에 나눔을 썼는지 */
  sharingComplete: boolean;
  startDate: string | null;
  endDate: string | null;
  totalDays: number;
  readDays: number;
  sharedDays: number;
  bookCount: number;
  chapterCount: number;
};

/**
 * 한 사람의 완주 상태를 계산한다. 중도 참여자도 플랜의 모든 날을 채워야 완주로 본다.
 * completedDates 는 그 사람이 읽기 완료한 날짜, reflections 는 그 사람이 쓴(삭제되지 않은) 나눔이다.
 */
export function buildCertificateStatus(
  plans: PlanRow[],
  completedDates: Date[],
  reflections: ReflectionRow[],
  todayKey: string
): CertificateStatus {
  const planDates = [...new Set(plans.map((plan) => dateKey(plan.readingDate)))].sort();
  const planDateSet = new Set(planDates);
  const readSet = new Set(completedDates.map(dateKey).filter((key) => planDateSet.has(key)));
  const sharedSet = new Set<string>();

  for (const reflection of reflections) {
    const planDate = findReflectionPlanDate(plans, reflection);
    if (planDate) sharedSet.add(dateKey(planDate));
  }

  const chapters = new Set<string>();
  for (const plan of plans) {
    for (let chapter = plan.startChapter; chapter <= plan.endChapter; chapter += 1) {
      chapters.add(`${plan.bookCode}:${chapter}`);
    }
  }

  const totalDays = planDates.length;
  const endDate = planDates[totalDays - 1] ?? null;

  return {
    planCompleted: endDate !== null && todayKey > endDate,
    readingComplete: totalDays > 0 && readSet.size === totalDays,
    sharingComplete: totalDays > 0 && sharedSet.size === totalDays,
    startDate: planDates[0] ?? null,
    endDate,
    totalDays,
    readDays: readSet.size,
    sharedDays: sharedSet.size,
    bookCount: new Set(plans.map((plan) => plan.bookCode)).size,
    chapterCount: chapters.size
  };
}

/** 발급할 수 있는지. 방의 플랜이 끝났고 읽기를 모두 채운 사람만 받을 수 있다. */
export function canIssueCertificate(status: Pick<CertificateStatus, "planCompleted" | "readingComplete">) {
  return status.planCompleted && status.readingComplete;
}
