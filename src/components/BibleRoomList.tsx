"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { BookOpen, CalendarDays, CalendarPlus, ChevronDown, ChevronLeft, ChevronRight, Crown, Info, Plus, Search } from "lucide-react";
import { RoomListGuide } from "@/components/RoomListGuide";
import { Modal } from "@/components/ui/Modal";
import { Toast } from "@/components/ui/Toast";
import {
  addUtcDays,
  MAX_START_DATE_OFFSET_DAYS,
  parseDateKey,
  previewBiblePlan,
  toDateKey,
  todayDateKey,
  type BibleBookChapterCount
} from "@/lib/bible-plan-dates";
import { noBrowserInputSuggestions, noBrowserPasswordSuggestions } from "@/lib/browser-input";
import { MCHEYNE_DURATION_MONTHS, PLAN_EMPTY_DAY_ERROR, validatePlanOptions } from "@/lib/bible-plan-orders";

type BibleRoomSummary = {
  id: string;
  title: string;
  description: string;
  creatorNickname: string | null;
  role?: "creator" | "member";
  scope: string;
  durationMonths: number;
  excludeSunday: boolean;
  planType: string;
  memberCount: number;
  isJoined?: boolean;
  isPlanCompleted?: boolean;
};

const PLAN_DURATION_MONTHS = [1, 2, 3, 6, 12];

const scopeLabels: Record<string, string> = {
  OLD_TESTAMENT: "구약",
  NEW_TESTAMENT: "신약",
  ALL: "전체",
  구약: "구약",
  신약: "신약",
  전체: "전체"
};

const planTypeLabels: Record<string, string> = {
  SEQUENTIAL: "정주행",
  CHRONOLOGICAL: "연대기순",
  PARALLEL: "병행",
  MCHEYNE: "맥체인",
  HISTORICAL: "역사순",
  정주행: "정주행",
  연대기순: "연대기순",
  병행: "병행",
  맥체인: "맥체인"
};

export function BibleRoomList({ rooms }: { rooms: BibleRoomSummary[] }) {
  const router = useRouter();
  const [createOpen, setCreateOpen] = useState(false);
  const [findOpen, setFindOpen] = useState(false);
  const [toast, setToast] = useState("");

  return (
    <div className="pb-24">
      <Toast message={toast} onClose={() => setToast("")} />
      <RoomListGuide />
      <div className="grid gap-3">
        {rooms.length ? (
          rooms.map((room) => (
            <Link
              key={room.id}
              href={`/bible-room/${room.id}`}
              className="block rounded-lg border border-white/80 bg-white p-4 shadow-soft transition hover:-translate-y-0.5 hover:border-teal-300 hover:bg-teal-50/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500 active:translate-y-0 dark:border-slate-800 dark:bg-slate-900/85 dark:hover:border-teal-700 dark:hover:bg-slate-900"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex min-w-0 items-center gap-2">
                    <h2 className="truncate font-black text-slate-950 dark:text-slate-50">{room.title}</h2>
                    {room.isPlanCompleted ? (
                      <span className="shrink-0 rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-black text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300">완주</span>
                    ) : null}
                  </div>
                  <p className="mt-1 line-clamp-2 text-sm leading-6 text-slate-600 dark:text-slate-300">{room.description}</p>
                </div>
                {room.role === "creator" ? <Crown className="shrink-0 text-amber-500" size={20} /> : null}
              </div>
              <div className="mt-3 flex flex-wrap gap-2 text-xs font-bold text-slate-600 dark:text-slate-300">
                <span className="rounded-full bg-teal-50 px-2.5 py-1 text-teal-800 dark:bg-teal-950/50 dark:text-teal-200">{scopeLabels[room.scope] ?? room.scope}</span>
                <span className="rounded-full bg-slate-100 px-2.5 py-1 dark:bg-slate-800 dark:text-slate-200">{room.durationMonths}개월</span>
                <span className="rounded-full bg-slate-100 px-2.5 py-1 dark:bg-slate-800 dark:text-slate-200">{planTypeLabels[room.planType] ?? room.planType}</span>
              </div>
              <p className="mt-3 text-xs font-semibold text-slate-500 dark:text-slate-400">
                방장 {room.creatorNickname ?? "알 수 없음"} · 멤버 {room.memberCount}명
              </p>
            </Link>
          ))
        ) : (
          <div className="rounded-lg border border-dashed border-slate-300 bg-white/80 p-6 text-center text-sm leading-6 text-slate-500 dark:border-slate-700 dark:bg-slate-900/70 dark:text-slate-400">
            아직 입장한 성경방이 없습니다.
          </div>
        )}
      </div>

      <div className="fixed inset-x-0 bottom-0 z-20 safe-bottom">
        <div className="mx-auto flex w-full max-w-xl justify-end px-4 pb-4">
          <div data-room-list-guide="actions" className="flex items-center gap-2 rounded-full border border-white/80 bg-white/90 p-1.5 shadow-[0_16px_42px_rgba(15,23,42,0.18)] backdrop-blur dark:border-slate-800 dark:bg-slate-950/90">
            <button
              type="button"
              onClick={() => setFindOpen(true)}
              className="grid h-12 w-12 place-items-center rounded-full bg-slate-100 text-slate-700 transition hover:bg-slate-200 active:scale-95 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
              aria-label="성경방 찾기"
              title="성경방 찾기"
            >
              <Search size={21} />
            </button>
            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              className="grid h-12 w-12 place-items-center rounded-full bg-emerald-600 text-white shadow-[0_10px_24px_rgba(5,150,105,0.28)] transition hover:bg-emerald-700 active:scale-95"
              aria-label="성경방 생성"
              title="성경방 생성"
            >
              <Plus size={26} />
            </button>
          </div>
        </div>
      </div>

      <CreateBibleRoomModal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        onToast={setToast}
        onCreated={(roomId) => {
          setCreateOpen(false);
          router.push(`/bible-room/${roomId}`);
          router.refresh();
        }}
      />
      <FindBibleRoomModal open={findOpen} onClose={() => setFindOpen(false)} onToast={setToast} />
    </div>
  );
}

function FindBibleRoomModal({
  open,
  onClose,
  onToast
}: {
  open: boolean;
  onClose: () => void;
  onToast: (message: string) => void;
}) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [password, setPassword] = useState("");
  const [selectedRoom, setSelectedRoom] = useState<BibleRoomSummary | null>(null);
  const [results, setResults] = useState<BibleRoomSummary[]>([]);
  const [hasSearched, setHasSearched] = useState(false);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open) return;
    setPassword("");
    setSelectedRoom(null);
    setHasSearched(false);
  }, [open]);

  async function search() {
    setLoading(true);
    setPassword("");
    setSelectedRoom(null);
    const res = await fetch(`/api/bible-rooms/search?q=${encodeURIComponent(q)}`);
    const data = (await res.json()) as { rooms?: BibleRoomSummary[]; error?: string };
    setLoading(false);

    if (!res.ok) {
      onToast(data.error ?? "검색에 실패했습니다.");
      return;
    }

    setResults(data.rooms ?? []);
    setHasSearched(true);
  }

  async function join() {
    if (!selectedRoom) return;

    setLoading(true);
    const res = await fetch("/api/bible-rooms/join", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ roomId: selectedRoom.id, password })
    });
    const data = (await res.json()) as { roomId?: string; error?: string };
    setLoading(false);

    if (!res.ok || !data.roomId) {
      onToast(data.error ?? "성경방 입장에 실패했습니다.");
      return;
    }

    onClose();
    router.push(`/bible-room/${data.roomId}`);
    router.refresh();
  }

  function openJoinedRoom() {
    if (!selectedRoom) return;
    onClose();
    router.push(`/bible-room/${selectedRoom.id}`);
    router.refresh();
  }

  return (
    <Modal title="성경방 찾기" open={open} onClose={onClose}>
      <div className="grid gap-3">
        <div className="flex gap-2">
          <input
            {...noBrowserInputSuggestions}
            value={q}
            onChange={(event) => {
              setQ(event.target.value);
              setResults([]);
              setSelectedRoom(null);
              setHasSearched(false);
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter") void search();
            }}
            className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-4 py-3 text-slate-900 outline-none focus:border-teal-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            placeholder="방 제목 또는 방장"
          />
          <button
            type="button"
            onClick={search}
            disabled={loading}
            className="rounded-lg bg-slate-900 px-4 py-3 font-bold text-white disabled:opacity-60 dark:bg-slate-700"
          >
            검색
          </button>
        </div>

        <div className="max-h-64 overflow-y-auto">
          {results.map((room) => (
            <button
              key={room.id}
              type="button"
              onClick={() => {
                setSelectedRoom(room);
                setPassword("");
              }}
              className={`mb-2 w-full rounded-lg border p-3 text-left ${
                selectedRoom?.id === room.id ? "border-teal-500 bg-teal-50 dark:bg-teal-950/40" : "border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900"
              }`}
            >
              <span className="block font-bold text-slate-900 dark:text-slate-100">{room.title}</span>
              <span className="mt-1 line-clamp-2 block text-xs leading-5 text-slate-500 dark:text-slate-400">{room.description}</span>
              <span className="mt-2 flex flex-wrap gap-1.5 text-[11px] font-bold text-slate-600 dark:text-slate-300">
                <span className="rounded-full bg-teal-50 px-2 py-0.5 text-teal-800 dark:bg-teal-950/50 dark:text-teal-200">{scopeLabels[room.scope] ?? room.scope}</span>
                <span className="rounded-full bg-slate-100 px-2 py-0.5 dark:bg-slate-800 dark:text-slate-200">{room.durationMonths}개월</span>
                <span className="rounded-full bg-slate-100 px-2 py-0.5 dark:bg-slate-800 dark:text-slate-200">멤버 {room.memberCount}명</span>
              </span>
              <span className="mt-2 block text-xs text-slate-500 dark:text-slate-400">방장 {room.creatorNickname ?? "알 수 없음"}</span>
            </button>
          ))}
          {!loading && hasSearched && results.length === 0 ? (
            <p className="py-6 text-center text-sm font-bold text-slate-400 dark:text-slate-500">검색 결과가 없습니다.</p>
          ) : null}
        </div>

        {selectedRoom ? (
          <div className="rounded-lg bg-slate-50 p-3 dark:bg-slate-900">
            {selectedRoom.isJoined ? (
              <>
                <p className="text-sm font-bold text-slate-700 dark:text-slate-300">이미 참여중인 성경방입니다.</p>
                <button
                  type="button"
                  onClick={openJoinedRoom}
                  className="mt-3 w-full rounded-lg bg-teal-700 px-4 py-3 font-bold text-white"
                >
                  들어가기
                </button>
              </>
            ) : (
              <>
                <p className="mb-2 text-sm font-bold text-slate-800 dark:text-slate-200">{selectedRoom.title} 입장</p>
                <input
                  {...noBrowserPasswordSuggestions}
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  className="w-full rounded-lg border border-slate-200 bg-white px-4 py-3 text-slate-900 outline-none focus:border-teal-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  placeholder="입장 비밀번호"
                  type="password"
                />
                <button
                  type="button"
                  onClick={join}
                  disabled={loading}
                  className="mt-3 w-full rounded-lg bg-teal-700 px-4 py-3 font-bold text-white disabled:opacity-60"
                >
                  입장
                </button>
              </>
            )}
          </div>
        ) : null}
      </div>
    </Modal>
  );
}

function CreateBibleRoomModal({
  open,
  onClose,
  onToast,
  onCreated
}: {
  open: boolean;
  onClose: () => void;
  onToast: (message: string) => void;
  onCreated: (roomId: string) => void;
}) {
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [password, setPassword] = useState("");
  const [scope, setScope] = useState("ALL");
  const [durationMonths, setDurationMonths] = useState(12);
  const [excludeSunday, setExcludeSunday] = useState(false);
  const [planType, setPlanType] = useState("SEQUENTIAL");
  const [startDate, setStartDate] = useState(() => todayDateKey());
  const [planInfoOpen, setPlanInfoOpen] = useState(false);
  const [loading, setLoading] = useState(false);

  const minStartDate = todayDateKey();
  const maxStartDate = toDateKey(addUtcDays(parseDateKey(minStartDate) ?? new Date(), MAX_START_DATE_OFFSET_DAYS));
  const startDateValid = Boolean(parseDateKey(startDate)) && startDate >= minStartDate && startDate <= maxStartDate;
  // 하루 분량은 DB에 실제로 들어 있는 책별 장 수로 계산한다. undefined: 불러오는 중, null: 불러오지 못함.
  const [books, setBooks] = useState<BibleBookChapterCount[] | null | undefined>(undefined);
  const planPreview = useMemo(
    () => (startDateValid ? previewBiblePlan({ scope, planType, durationMonths, excludeSunday, startDateKey: startDate, books: books ?? null }) : null),
    [startDateValid, scope, planType, durationMonths, excludeSunday, startDate, books]
  );

  // 맥체인은 전체·12개월·매일, 병행은 전체 범위로만 만들 수 있다. 고르는 순간 나머지 값을 맞춘다.
  const mcheyne = planType === "MCHEYNE";
  const scopeLocked = mcheyne || planType === "PARALLEL";

  function choosePlanType(next: string) {
    setPlanType(next);
    if (next === "MCHEYNE" || next === "PARALLEL") setScope("ALL");
    if (next === "MCHEYNE") {
      setDurationMonths(MCHEYNE_DURATION_MONTHS);
      setExcludeSunday(false);
    }
  }

  // 장 수보다 날짜가 많아 읽을 본문이 없는 날이 생기는 기간은 고를 수 없다(예: 신약 12개월).
  const hasEmptyDays = (months: number, sunday = excludeSunday) => {
    if (!startDateValid || !books) return false;
    const preview = previewBiblePlan({ scope, planType, durationMonths: months, excludeSunday: sunday, startDateKey: startDate, books });
    return preview?.chapters?.minPerDay === 0;
  };
  const planOptionError =
    validatePlanOptions({ scope, planType, durationMonths, excludeSunday }) ?? (hasEmptyDays(durationMonths) ? PLAN_EMPTY_DAY_ERROR : null);

  useEffect(() => {
    // 범위나 방식을 바꿔 지금 기간으로는 빈 날이 생기면, 가능한 가장 긴 기간으로 줄인다.
    if (!hasEmptyDays(durationMonths)) return;
    const next = [...PLAN_DURATION_MONTHS].reverse().find((months) => months < durationMonths && !hasEmptyDays(months));
    if (next) setDurationMonths(next);
    // hasEmptyDays 는 아래 값들로만 정해진다.
  }, [scope, planType, durationMonths, excludeSunday, startDate, books]);

  useEffect(() => {
    if (!open || books) return;
    let cancelled = false;

    setBooks(undefined);
    fetch("/api/bible-rooms/chapter-counts")
      .then(async (res) => {
        const data = (await res.json()) as { books?: BibleBookChapterCount[] };
        if (!res.ok || !Array.isArray(data.books)) throw new Error("chapter counts unavailable");
        if (!cancelled) setBooks(data.books);
      })
      .catch(() => {
        if (!cancelled) setBooks(null);
      });

    return () => {
      cancelled = true;
    };
    // books가 채워진 뒤에는 다시 불러오지 않는다.
  }, [open]);

  useEffect(() => {
    if (!open) return;
    // 팝업을 열어둔 채 날짜가 바뀌었거나 지난 날짜가 남아 있으면 오늘로 맞춘다.
    setStartDate((current) => (current < todayDateKey() ? todayDateKey() : current));
  }, [open]);

  async function submit() {
    if (!startDateValid) {
      onToast("시작 날짜를 오늘부터 1년 이내로 선택해주세요.");
      return;
    }
    if (planOptionError) {
      onToast(planOptionError);
      return;
    }

    setLoading(true);
    const res = await fetch("/api/bible-rooms", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title, description, password, scope, durationMonths, excludeSunday, planType, startDate })
    });
    const data = (await res.json()) as { roomId?: string; error?: string };
    setLoading(false);

    if (!res.ok || !data.roomId) {
      onToast(data.error ?? "성경방 생성에 실패했습니다.");
      return;
    }

    setTitle("");
    setDescription("");
    setPassword("");
    setScope("ALL");
    setDurationMonths(12);
    setExcludeSunday(false);
    setPlanType("SEQUENTIAL");
    setStartDate(todayDateKey());
    onCreated(data.roomId);
  }

  return (
    <Modal title="성경방 생성" open={open} onClose={onClose}>
      <div className="grid max-h-[75dvh] gap-4 overflow-y-auto pr-1">
        <input
          {...noBrowserInputSuggestions}
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          className="rounded-lg border border-slate-200 bg-white px-4 py-3 text-slate-900 outline-none focus:border-teal-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
          placeholder="방 제목"
          maxLength={40}
        />
        <textarea
          {...noBrowserInputSuggestions}
          value={description}
          onChange={(event) => setDescription(event.target.value)}
          className="min-h-24 rounded-lg border border-slate-200 bg-white px-4 py-3 text-slate-900 outline-none focus:border-teal-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
          placeholder="방 설명"
          maxLength={300}
        />
        <input
          {...noBrowserPasswordSuggestions}
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          className="rounded-lg border border-slate-200 bg-white px-4 py-3 text-slate-900 outline-none focus:border-teal-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
          placeholder="입장 비밀번호"
          type="password"
          maxLength={40}
        />

        <OptionGroup
          label="통독 범위"
          icon={<BookOpen size={16} />}
          value={scope}
          options={[
            ["ALL", "전체"],
            ["OLD_TESTAMENT", "구약"],
            ["NEW_TESTAMENT", "신약"]
          ]}
          disabledValues={scopeLocked ? ["OLD_TESTAMENT", "NEW_TESTAMENT"] : []}
          onChange={setScope}
        />

        <div>
          <div className="mb-2 flex items-center gap-1.5 text-sm font-black text-slate-700 dark:text-slate-300">
            <CalendarPlus size={16} />
            시작 날짜
          </div>
          <StartDatePicker value={startDate} min={minStartDate} max={maxStartDate} onChange={setStartDate} />
        </div>

        <div>
          <label className="mb-2 flex items-center gap-1.5 text-sm font-black text-slate-700 dark:text-slate-300">
            <CalendarDays size={16} />
            통독 기간
          </label>
          <select
            value={durationMonths}
            onChange={(event) => setDurationMonths(Number(event.target.value))}
            disabled={mcheyne}
            aria-label="통독 기간"
            className="disabled:opacity-60 w-full rounded-lg border border-slate-200 bg-white px-4 py-3 font-bold text-slate-900 outline-none focus:border-teal-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
          >
            {PLAN_DURATION_MONTHS.map((month) => (
              <option key={month} value={month} disabled={hasEmptyDays(month)}>{month}개월</option>
            ))}
          </select>
        </div>

        <label className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 p-3 dark:border-slate-700 dark:bg-slate-900">
          <span>
            <span className="block text-sm font-black text-slate-800 dark:text-slate-100">주일 제외</span>
            <span className="text-xs text-slate-500 dark:text-slate-400">체크하면 주일에는 플랜을 배정하지 않습니다.</span>
          </span>
          <input
            type="checkbox"
            checked={excludeSunday}
            onChange={(event) => setExcludeSunday(event.target.checked)}
            disabled={mcheyne}
            className="disabled:opacity-50 h-5 w-5 accent-teal-700"
          />
        </label>

        <OptionGroup
          label="통독 방식"
          value={planType}
          options={[
            ["SEQUENTIAL", "정주행"],
            ["CHRONOLOGICAL", "연대기순"],
            ["HISTORICAL", "역사순"],
            ["PARALLEL", "병행"],
            ["MCHEYNE", "맥체인"]
          ]}
          onChange={choosePlanType}
          labelAction={
            <button
              type="button"
              onClick={() => setPlanInfoOpen(true)}
              className="grid h-6 w-6 place-items-center rounded-full bg-slate-100 text-slate-500 transition hover:bg-teal-50 hover:text-teal-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-teal-950/40 dark:hover:text-teal-200"
              aria-label="통독 방식 설명"
            >
              <Info size={14} />
            </button>
          }
        />

        <PlanTypeInfoModal open={planInfoOpen} onClose={() => setPlanInfoOpen(false)} />

        {scopeLocked ? (
          <p className="-mt-1 text-xs font-bold text-slate-500 dark:text-slate-400">
            {mcheyne ? "맥체인은 전체 범위를 12개월 동안 매일 읽는 방식으로만 만들 수 있습니다." : "병행은 전체 범위에서만 선택할 수 있습니다."}
          </p>
        ) : null}

        <div className="rounded-lg bg-teal-50 px-3 py-2.5 text-teal-800 dark:bg-teal-950/40 dark:text-teal-200" aria-live="polite">
          {planPreview ? (
            <>
              <p className="text-sm font-black">
                {formatPlanDate(planPreview.startDateKey)} ~ {formatPlanDate(planPreview.endDateKey)}
              </p>
              <p className="mt-1 text-xs font-bold">
                {planPreview.chapters
                  ? `${formatChaptersPerDay(planPreview.chapters.minPerDay, planPreview.chapters.maxPerDay)} · 총 ${planPreview.chapters.total.toLocaleString("ko-KR")}장 · `
                  : books === undefined
                    ? "하루 분량 계산 중 · "
                    : ""}
                읽는 날 {planPreview.readingDayCount.toLocaleString("ko-KR")}일
              </p>
            </>
          ) : (
            <p className="text-xs font-bold">시작 날짜를 오늘부터 1년 이내로 선택해주세요.</p>
          )}
        </div>

        <button
          type="button"
          onClick={submit}
          disabled={loading || Boolean(planOptionError)}
          className="rounded-lg bg-teal-700 px-4 py-3 font-bold text-white disabled:opacity-60"
        >
          {loading ? "생성 중" : "생성"}
        </button>
      </div>
    </Modal>
  );
}

function StartDatePicker({
  value,
  min,
  max,
  onChange
}: {
  value: string;
  min: string;
  max: string;
  onChange: (dateKey: string) => void;
}) {
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [visibleMonth, setVisibleMonth] = useState(() => value.slice(0, 7));
  const todayKey = todayDateKey();
  const cells = useMemo(() => buildMonthCells(visibleMonth), [visibleMonth]);
  const canMovePrev = visibleMonth > min.slice(0, 7);
  const canMoveNext = visibleMonth < max.slice(0, 7);

  useEffect(() => {
    setVisibleMonth(value.slice(0, 7));
  }, [value]);

  function moveMonth(delta: number) {
    const next = new Date(`${visibleMonth}-01T00:00:00.000Z`);
    next.setUTCMonth(next.getUTCMonth() + delta);
    setVisibleMonth(next.toISOString().slice(0, 7));
  }

  const navButtonClass =
    "grid h-9 w-9 place-items-center rounded-full bg-slate-100 text-slate-700 transition disabled:opacity-30 dark:bg-slate-800 dark:text-slate-200";

  return (
    <div className={`rounded-lg border bg-white dark:bg-slate-900 ${calendarOpen ? "border-teal-500" : "border-slate-200 dark:border-slate-700"}`}>
      <button
        type="button"
        onClick={() => setCalendarOpen((current) => !current)}
        aria-expanded={calendarOpen}
        className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left font-bold text-slate-900 dark:text-slate-100"
      >
        <span>
          {formatPlanDate(value)}
          {value === todayKey ? <span className="ml-2 rounded-full bg-teal-50 px-2 py-0.5 text-[11px] font-black text-teal-700 dark:bg-teal-950/50 dark:text-teal-200">오늘</span> : null}
        </span>
        <ChevronDown size={18} className={`shrink-0 text-slate-400 transition-transform ${calendarOpen ? "rotate-180" : ""}`} />
      </button>

      {calendarOpen ? (
        <div className="border-t border-slate-100 px-3 pb-3 pt-3 dark:border-slate-800">
          <div className="mb-3 flex items-center justify-between gap-3">
            <button type="button" onClick={() => moveMonth(-1)} disabled={!canMovePrev} className={navButtonClass} aria-label="이전 달" title="이전 달">
              <ChevronLeft size={17} />
            </button>
            <p className="font-black text-slate-950 dark:text-slate-50">{visibleMonth.replace("-", ".")}</p>
            <button type="button" onClick={() => moveMonth(1)} disabled={!canMoveNext} className={navButtonClass} aria-label="다음 달" title="다음 달">
              <ChevronRight size={17} />
            </button>
          </div>
          <div className="mb-1 grid grid-cols-7 text-center text-[11px] font-black text-slate-400 dark:text-slate-500">
            {planWeekdays.map((day, index) => (
              <span key={day} className={index === 0 ? "text-rose-400 dark:text-rose-400/80" : ""}>{day}</span>
            ))}
          </div>
          <div className="grid grid-cols-7 gap-1">
            {cells.map((date, index) => {
              if (!date) return <div key={`empty-${index}`} className="h-10" />;
              const selectable = date >= min && date <= max;
              const selected = date === value;
              const isToday = date === todayKey;
              const isSunday = index % 7 === 0;
              return (
                <button
                  key={date}
                  type="button"
                  disabled={!selectable}
                  aria-label={formatPlanDate(date)}
                  aria-pressed={selected}
                  onClick={() => {
                    onChange(date);
                    setCalendarOpen(false);
                  }}
                  className={`h-10 rounded-lg text-sm font-black transition disabled:cursor-default ${
                    selected
                      ? "bg-teal-700 text-white shadow-[0_6px_14px_rgba(15,118,110,0.28)]"
                      : !selectable
                        ? "text-slate-200 dark:text-slate-700"
                        : isToday
                          ? "bg-teal-50 text-teal-900 hover:bg-teal-100 dark:bg-teal-950/40 dark:text-teal-100"
                          : `hover:bg-slate-100 dark:hover:bg-slate-800 ${isSunday ? "text-rose-500 dark:text-rose-400" : "text-slate-700 dark:text-slate-200"}`
                  }`}
                >
                  {Number(date.slice(8, 10))}
                </button>
              );
            })}
          </div>
        </div>
      ) : null}
    </div>
  );
}

function buildMonthCells(monthKey: string) {
  const firstDate = new Date(`${monthKey}-01T00:00:00.000Z`);
  const daysInMonth = new Date(Date.UTC(firstDate.getUTCFullYear(), firstDate.getUTCMonth() + 1, 0)).getUTCDate();
  const cells: Array<string | null> = Array.from({ length: firstDate.getUTCDay() }, () => null);

  for (let day = 1; day <= daysInMonth; day += 1) {
    cells.push(`${monthKey}-${String(day).padStart(2, "0")}`);
  }

  while (cells.length % 7 !== 0) cells.push(null);
  return cells;
}

const planWeekdays = ["일", "월", "화", "수", "목", "금", "토"];

function formatPlanDate(dateKey: string) {
  const date = parseDateKey(dateKey);
  if (!date) return dateKey;
  return `${date.getUTCFullYear()}년 ${date.getUTCMonth() + 1}월 ${date.getUTCDate()}일(${planWeekdays[date.getUTCDay()]})`;
}

function formatChaptersPerDay(min: number, max: number) {
  if (min === max) return `하루 ${max}장`;
  // 분량보다 날짜가 많으면 읽을 장이 없는 날이 생긴다.
  if (min === 0) return `하루 최대 ${max}장`;
  return `하루 ${min}~${max}장`;
}

function PlanTypeInfoModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const items = [
    ["정주행", "창세기부터 요한계시록까지 성경책 순서대로 장을 균등하게 나눕니다."],
    ["연대기순", "창세기, 욥기, 출애굽기처럼 사건 흐름에 가깝게 책 순서만 바꿔서 나눕니다. 책은 처음부터 끝까지 이어서 읽습니다."],
    ["역사순", "역사의 흐름을 따라 읽습니다. 사무엘서 사이에 다윗의 시편을, 열왕기 사이에 그 시대 예언서를, 사도행전 사이에 바울 서신을 넣는 식으로 책을 나눠서 배치합니다."],
    ["병행", "구약과 신약을 각각 기간 전체에 고르게 나눠 날마다 함께 읽습니다. 전체 범위에서만 선택할 수 있습니다."],
    ["맥체인", "맥체인 목사의 1년 읽기표 그대로 하루 네 곳씩 읽습니다. 구약은 한 번, 신약과 시편은 두 번 읽습니다. 전체 범위·12개월로만 만들 수 있습니다."]
  ];

  return (
    <Modal title="통독 방식 안내" open={open} onClose={onClose}>
      <div className="grid gap-3">
        {items.map(([title, description]) => (
          <section key={title} className="rounded-lg border border-slate-200 bg-white p-3 dark:border-slate-700 dark:bg-slate-900">
            <h3 className="text-sm font-black text-slate-950 dark:text-slate-50">{title}</h3>
            <p className="mt-1 text-xs font-semibold leading-5 text-slate-600 dark:text-slate-300">{description}</p>
          </section>
        ))}
      </div>
    </Modal>
  );
}

function OptionGroup({
  label,
  icon,
  value,
  options,
  onChange,
  labelAction,
  disabledValues = []
}: {
  label: string;
  icon?: React.ReactNode;
  value: string;
  options: Array<[string, string]>;
  onChange: (value: string) => void;
  labelAction?: React.ReactNode;
  disabledValues?: string[];
}) {
  return (
    <div>
      <div className="mb-2 flex items-center gap-1.5 text-sm font-black text-slate-700 dark:text-slate-300">
        {icon}
        <span>{label}</span>
        {labelAction}
      </div>
      <div className={`grid gap-2 ${options.length === 4 ? "grid-cols-2" : "grid-cols-3"}`}>
        {options.map(([optionValue, text]) => (
          <button
            key={optionValue}
            type="button"
            onClick={() => onChange(optionValue)}
            disabled={disabledValues.includes(optionValue)}
            aria-pressed={value === optionValue}
            className={`min-h-11 rounded-lg border px-2 text-sm font-black disabled:opacity-40 ${
              value === optionValue
                ? "border-teal-700 bg-teal-700 text-white"
                : "border-slate-200 bg-white text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            }`}
          >
            {text}
          </button>
        ))}
      </div>
    </div>
  );
}
