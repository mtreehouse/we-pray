"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { Sparkles } from "lucide-react";
import { Modal } from "@/components/ui/Modal";
import { noBrowserInputSuggestions } from "@/lib/browser-input";
import { CERTIFICATE_NAME_MAX_LENGTH } from "@/lib/bible-certificate";
import { formatCertificatePeriod, formatCertificateScope, type CertificateContent } from "@/lib/certificate-canvas";

// 증서 그림과 글꼴은 증서를 열 때만 받는다.
const BibleCertificateViewer = dynamic(() => import("@/components/BibleCertificateViewer"), { ssr: false });

type CertificateState = {
  status: {
    planCompleted: boolean;
    readingComplete: boolean;
    sharingComplete: boolean;
    canIssue: boolean;
  };
  details: {
    roomTitle: string;
    scope: string;
    planType: string;
    startDate: string | null;
    endDate: string | null;
    bookCount: number;
    chapterCount: number;
    verse: { text: string; citation: string } | null;
  };
  certificate: { number: string; name: string; issuedDate: string } | null;
};

// 플랜 탭을 열 때마다 기다리지 않도록 방별 상태를 기억해 두고, 보여준 뒤에 조용히 새로 받아 온다.
const stateCache = new Map<string, CertificateState>();
const pending = new Map<string, Promise<CertificateState | null>>();

function fetchCertificateState(roomId: string) {
  const running = pending.get(roomId);
  if (running) return running;
  const request = fetch(`/api/bible-rooms/${roomId}/certificate`, { cache: "no-store" })
    .then((response) => (response.ok ? response.json() : null))
    .then((data: CertificateState | null) => {
      if (!data?.status) return null;
      stateCache.set(roomId, data);
      return data;
    })
    .catch(() => null)
    .finally(() => pending.delete(roomId));
  pending.set(roomId, request);
  return request;
}

/** 방 화면이 열릴 때 미리 받아 두면 플랜 탭에서 카드가 바로 보인다. */
export function prefetchCertificateState(roomId: string) {
  void fetchCertificateState(roomId);
}

function formatDay(dateKey: string) {
  const [year, month, day] = dateKey.slice(0, 10).split("-").map(Number);
  return `${year}. ${month}. ${day}.`;
}

function MiniCertificate({ stamped }: { stamped: boolean }) {
  const line = stamped ? "bg-indigo-200" : "bg-slate-200 dark:bg-slate-700";
  return (
    <span
      className={`relative block h-[68px] w-[54px] rounded-md border bg-white px-2 pt-[9px] ${stamped ? "bible-certificate-float border-indigo-200 shadow-[0_3px_10px_rgba(79,70,229,0.18)]" : "border-slate-200 dark:bg-slate-800 dark:border-slate-700"}`}
      aria-hidden="true"
    >
      <span className={`mx-auto mb-[5px] block h-[3px] w-[26px] rounded-sm ${stamped ? "bg-indigo-500" : "bg-slate-300 dark:bg-slate-600"}`} />
      <span className={`mx-auto mb-[5px] block h-2 w-3.5 rounded-b-lg border-2 border-t-0 ${stamped ? "border-amber-500" : "border-slate-300 dark:border-slate-600"}`} />
      <span className={`mx-auto mb-[5px] block h-1 w-5 rounded-sm ${stamped ? "bg-indigo-900" : "bg-slate-300 dark:bg-slate-600"}`} />
      <span className={`mx-auto mb-[5px] block h-[3px] w-8 rounded-sm ${line}`} />
      <span className={`mx-auto block h-[3px] w-6 rounded-sm ${line}`} />
      {stamped ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src="/wepray-seal.png" alt="" className="bible-certificate-stamp absolute -bottom-2 -right-[9px] h-[30px] w-[30px]" />
      ) : (
        <span className="absolute -bottom-[7px] -right-2 h-[26px] w-[26px] rounded-full border-[1.5px] border-dashed border-slate-300 bg-slate-50 dark:border-slate-600 dark:bg-slate-900" />
      )}
    </span>
  );
}

const DOTS = [
  "bible-completion-dot-a left-4 top-4 h-2.5 w-2.5 bg-amber-400",
  "bible-completion-dot-b right-5 top-7 h-2 w-2 bg-rose-400",
  "bible-completion-dot-c bottom-5 left-8 h-2 w-2 bg-teal-400",
  "bible-completion-dot-d bottom-4 right-9 h-2.5 w-2.5 bg-violet-400",
  "bible-completion-dot-e left-[7%] top-1/2 h-1.5 w-1.5 bg-sky-400",
  "bible-completion-dot-f bottom-[40%] right-[7%] h-1.5 w-1.5 bg-orange-400"
];

export function BibleCertificateCard({
  roomId,
  completedPlanDate,
  onToast
}: {
  roomId: string;
  completedPlanDate: string;
  onToast?: (message: string) => void;
}) {
  const [state, setState] = useState<CertificateState | null>(() => stateCache.get(roomId) ?? null);
  const [nameOpen, setNameOpen] = useState(false);
  const [viewerOpen, setViewerOpen] = useState(false);
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    void fetchCertificateState(roomId).then((data) => {
      if (!cancelled && data) setState(data);
    });
    return () => {
      cancelled = true;
    };
  }, [roomId]);

  const openNameForm = useCallback(() => {
    setName(state?.certificate?.name ?? "");
    setError("");
    setNameOpen(true);
  }, [state]);

  async function issue() {
    const trimmed = name.replace(/\s+/g, " ").trim();
    if (!trimmed) {
      setError("증서에 넣을 이름을 입력해주세요.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const response = await fetch(`/api/bible-rooms/${roomId}/certificate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: trimmed })
      });
      const data = (await response.json().catch(() => ({}))) as CertificateState & { error?: string };
      if (!response.ok || !data.certificate) {
        setError(data.error ?? "증서를 발급하지 못했습니다. 다시 시도해주세요.");
        return;
      }
      stateCache.set(roomId, data);
      setState(data);
      setNameOpen(false);
      setViewerOpen(true);
      onToast?.("증서가 발급되었습니다.");
    } catch {
      setError("증서를 발급하지 못했습니다. 다시 시도해주세요.");
    } finally {
      setSaving(false);
    }
  }

  const content = useMemo<CertificateContent | null>(() => {
    if (!state?.certificate) return null;
    const { details, certificate, status } = state;
    return {
      name: certificate.name,
      number: certificate.number,
      issuedDate: certificate.issuedDate,
      roomTitle: details.roomTitle,
      scopeText: formatCertificateScope(details.scope, details.planType, details.bookCount, details.chapterCount),
      periodText: formatCertificatePeriod(details.startDate, details.endDate),
      includeSharing: status.sharingComplete,
      verse: details.verse
    };
  }, [state]);

  if (!state || !state.status.planCompleted) return null;

  const { status, certificate } = state;

  if (!status.canIssue) {
    return (
      <div data-testid="certificate-card" data-state="locked" className="mb-4 rounded-lg border border-dashed border-slate-300 bg-slate-50 px-5 py-6 text-center dark:border-slate-700 dark:bg-slate-900/60">
        <div className="mx-auto mb-3 flex w-fit items-center">
          <MiniCertificate stamped={false} />
        </div>
        <p className="text-[11px] font-black text-slate-400">완주 증서</p>
        <h2 className="mt-1 text-lg font-black text-slate-600 dark:text-slate-300">완료해서 증서를 받아보세요</h2>
        <p className="mx-auto mt-2 max-w-sm text-sm font-semibold leading-6 text-slate-400">
          말씀 읽기를 모두 채우면<br />
          통독 완주 증서를 발급받을 수 있어요.
        </p>
      </div>
    );
  }

  return (
    <>
      <div
        data-testid="certificate-card"
        data-state={certificate ? "issued" : "ready"}
        className="relative mb-4 overflow-hidden rounded-lg border border-indigo-200 bg-indigo-50 px-5 py-6 text-center shadow-[0_10px_30px_rgba(99,126,225,0.16)] dark:border-indigo-400/30 dark:bg-indigo-950/45 dark:shadow-none"
      >
        {DOTS.map((dot) => (
          <span key={dot} className={`bible-completion-dot absolute rounded-full ${dot}`} aria-hidden="true" />
        ))}
        <div className="relative mx-auto mb-3 flex w-fit items-center gap-2.5 text-indigo-500 dark:text-indigo-300">
          <Sparkles size={20} className="animate-pulse" aria-hidden="true" />
          <MiniCertificate stamped />
          <Sparkles size={20} className="animate-pulse [animation-delay:500ms]" aria-hidden="true" />
        </div>
        {certificate ? (
          <>
            <p className="relative text-[11px] font-black text-indigo-500 dark:text-indigo-300">발급번호 {certificate.number}</p>
            <h2 className="relative mt-1 break-keep text-lg font-black text-slate-950 dark:text-white">{certificate.name} 님의 완주 증서</h2>
            <p className="relative mx-auto mt-2 max-w-sm text-sm font-semibold leading-6 text-slate-600 dark:text-slate-300">언제든 다시 보고 내려받을 수 있어요.</p>
            <button type="button" onClick={() => setViewerOpen(true)} className="bible-certificate-button relative mt-4 overflow-hidden rounded-lg bg-indigo-600 px-6 py-3 text-sm font-black text-white shadow-[0_6px_16px_rgba(79,70,229,0.3)]">
              <span className="bible-certificate-shine" aria-hidden="true" />
              증서 보기
            </button>
            <div className="relative mt-2.5">
              <button type="button" onClick={openNameForm} className="text-xs font-bold text-indigo-600 underline dark:text-indigo-300">
                이름 다시 입력하기
              </button>
            </div>
          </>
        ) : (
          <>
            <p className="relative text-[11px] font-black text-indigo-500 dark:text-indigo-300">{formatDay(completedPlanDate)} 완주</p>
            <h2 className="relative mt-1 text-lg font-black text-slate-950 dark:text-white">통독 완주 증서가 준비됐어요</h2>
            <p className="relative mx-auto mt-2 max-w-sm text-sm font-semibold leading-6 text-slate-600 dark:text-slate-300">
              {status.sharingComplete ? "모든 날의 말씀 읽기와 나눔을 채우셨어요." : "모든 날의 말씀 읽기를 채우셨어요."}<br />
              이름을 넣고 완주 증서를 받아보세요.
            </p>
            <button type="button" onClick={openNameForm} className="bible-certificate-button relative mt-4 overflow-hidden rounded-lg bg-indigo-600 px-6 py-3 text-sm font-black text-white shadow-[0_6px_16px_rgba(79,70,229,0.3)]">
              <span className="bible-certificate-shine" aria-hidden="true" />
              증서 발급받기
            </button>
          </>
        )}
        {status.sharingComplete ? null : (
          <p data-testid="certificate-sharing-hint" className="relative mx-auto mt-3 max-w-sm break-keep text-xs font-semibold leading-5 text-indigo-500/90 dark:text-indigo-300/90">
            나눔까지 완료해서 증명서를 받아보세요.
          </p>
        )}
      </div>

      <Modal title={certificate ? "이름 다시 입력하기" : "증서 발급받기"} open={nameOpen} onClose={() => setNameOpen(false)}>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void issue();
          }}
        >
          <label htmlFor="certificate-name" className="text-sm font-bold text-slate-700 dark:text-slate-200">
            증서에 넣을 이름
          </label>
          <input
            id="certificate-name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            maxLength={CERTIFICATE_NAME_MAX_LENGTH}
            placeholder="예: 홍길동"
            autoFocus
            {...noBrowserInputSuggestions}
            className="mt-2 w-full rounded-lg border border-slate-200 bg-white px-3 py-3 text-base font-bold text-slate-900 outline-none focus:border-indigo-400 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-50"
          />
          <p className="mt-2 text-xs font-semibold leading-5 text-slate-500 dark:text-slate-400">
            {certificate
              ? "발급번호는 그대로이고, 이름과 발급일만 오늘 날짜로 바뀝니다."
              : "입력한 이름이 증서에 그대로 들어갑니다. 나중에 다시 바꿀 수 있어요."}
          </p>
          {error ? <p role="alert" className="mt-2 text-xs font-bold text-rose-600">{error}</p> : null}
          <button type="submit" disabled={saving} className="mt-4 w-full rounded-lg bg-indigo-600 px-4 py-3 text-sm font-black text-white disabled:opacity-60">
            {saving ? "발급하는 중…" : certificate ? "다시 발급받기" : "발급받기"}
          </button>
        </form>
      </Modal>

      {content ? <BibleCertificateViewer open={viewerOpen} content={content} onClose={() => setViewerOpen(false)} /> : null}
    </>
  );
}
