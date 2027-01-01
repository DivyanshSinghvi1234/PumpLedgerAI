import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import {
  ChevronDown,
  ChevronUp,
  Clock,
  ExternalLink,
  Gift,
  History,
  Lock,
  Play,
  Printer,
  RotateCcw,
  Search,
  ShieldCheck,
  Sparkles,
  Ticket,
  Trophy,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { invoiceImageUrl } from "@/features/vouchers/utils/invoiceImage";
import {
  fetchPublicCampaign,
  fetchPublicHistory,
  lookupPublicCoupons,
  type PublicCampaignPayload,
  type PublicCouponSlip,
  type PublicLookupResponse,
  type PublicPastDraw,
} from "./luckyDrawApi";

function parseUtcDate(iso: string): Date {
  // Guard against naive UTC timestamps from older backends/SQLite (append Z if no offset).
  const hasTz = /[zZ]|[+-]\d{2}:\d{2}$/.test(iso);
  return new Date(hasTz ? iso : `${iso}Z`);
}

function formatISTDateTime(iso: string): string {
  return parseUtcDate(iso).toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  });
}

function formatCountdown(targetIso: string | null, nowMs: number): string {
  if (!targetIso) return "TBA";
  const diff = parseUtcDate(targetIso).getTime() - nowMs;
  if (diff <= 0) return "Draw Time Reached!";
  const totalSec = Math.floor(diff / 1000);
  const d = Math.floor(totalSec / 86400);
  const h = Math.floor((totalSec % 86400) / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  return `${d > 0 ? `${d}d ` : ""}${String(h).padStart(2, "0")}h ${String(m).padStart(2, "0")}m ${String(s).padStart(2, "0")}s`;
}

function couponDigits(code: string, minDigits = 4): string[] {
  const num = code.replace(/\D/g, "").padStart(minDigits, "0");
  return num.split("");
}

function rankMedal(rank: number | null): string {
  if (rank === 1) return "🥇";
  if (rank === 2) return "🥈";
  if (rank === 3) return "🥉";
  return "🎁";
}

// Tiny zero-dependency Web Audio tick / winner chime.
function playTone(
  ctxRef: React.MutableRefObject<AudioContext | null>,
  freq: number,
  durationMs: number,
  gainValue = 0.06,
  type: OscillatorType = "triangle"
) {
  try {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return;
    if (!ctxRef.current) ctxRef.current = new AudioCtx();
    const ctx = ctxRef.current;
    if (ctx.state === "suspended") ctx.resume().catch(() => {});
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(gainValue, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + durationMs / 1000);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + durationMs / 1000);
  } catch {
    // ignore audio errors (e.g. autoplay blocked)
  }
}

const CONFETTI_PIECES = Array.from({ length: 24 }, (_, i) => ({
  id: i,
  left: `${(i * 4.3 + 2) % 98}%`,
  delay: `${(i % 6) * 0.06}s`,
  duration: `${1.3 + (i % 5) * 0.2}s`,
  color: ["#F59E0B", "#EF4444", "#10B981", "#3B82F6", "#F97316", "#A855F7"][i % 6],
  rotate: `${(i * 47) % 360}deg`,
}));

export default function PublicLuckyDrawPage() {
  const { slug } = useParams<{ slug?: string }>();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const forceReplayParam =
    searchParams.get("replay") === "1" || searchParams.get("reveal") === "1";

  const [data, setData] = useState<PublicCampaignPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [nowMs, setNowMs] = useState(() => Date.now());

  // Homepage tab navigation + digital slip modal + past draws archive
  const [homeTab, setHomeTab] = useState<"home" | "coupons" | "past" | "rules">("home");
  const [activeSlip, setActiveSlip] = useState<PublicCouponSlip | null>(null);
  const [pastDraws, setPastDraws] = useState<PublicPastDraw[]>([]);
  const [expandedPastSlug, setExpandedPastSlug] = useState<string | null>(null);
  const [pastQuery, setPastQuery] = useState("");
  const [pastVisibleCount, setPastVisibleCount] = useState(5);
  const [lightboxPhoto, setLightboxPhoto] = useState<{ url: string; caption: string } | null>(null);

  // Phone-only lookup (read-only).
  const [phone, setPhone] = useState("");
  const [lookupResult, setLookupResult] = useState<PublicLookupResponse | null>(null);
  const [lookupError, setLookupError] = useState("");
  const [lookupBusy, setLookupBusy] = useState(false);

  // Dramatic 4-reel reveal state.
  const [revealedCount, setRevealedCount] = useState(0);
  const [reelDigits, setReelDigits] = useState<string[]>(["0", "0", "0", "0"]);
  const [lockedReels, setLockedReels] = useState(0); // 0..4 reels locked for current prize
  const [isCelebrating, setIsCelebrating] = useState(false);
  const [soundOn, setSoundOn] = useState(true);
  const [countdownBeat, setCountdownBeat] = useState<number | null>(null);
  const [isReplaying, setIsReplaying] = useState(false);
  const [replayKey, setReplayKey] = useState(0);

  const prevStatusRef = useRef<string | null>(null);
  const prevSlugRef = useRef<string | undefined>(slug);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const stageRef = useRef<HTMLElement | null>(null);

  const load = useCallback(async () => {
    if (prevSlugRef.current !== slug) {
      prevSlugRef.current = slug;
      prevStatusRef.current = null;
      setIsReplaying(false);
      setCountdownBeat(null);
      setIsCelebrating(false);
    }
    try {
      const payload = await fetchPublicCampaign(slug);
      setData(payload);
      const winnersLen = payload.winners?.length ?? 0;

      if (
        payload.campaign?.status === "completed" &&
        winnersLen > 0 &&
        prevStatusRef.current !== "completed"
      ) {
        const seenKey = `draw_seen_${payload.campaign.slug}`;
        const isLiveTransition = prevStatusRef.current !== null;
        let alreadySeen = false;
        try {
          alreadySeen = localStorage.getItem(seenKey) === "1";
        } catch {
          alreadySeen = false;
        }

        if (forceReplayParam || isLiveTransition || !alreadySeen) {
          // Auto-play draw animation on explicit ?replay=1, live transition, or viewer's first visit.
          setRevealedCount(0);
          setLockedReels(0);
          setReelDigits(["0", "0", "0", "0"]);
          setIsCelebrating(false);
          setIsReplaying(true);
          setCountdownBeat(3);
          setReplayKey((k) => k + 1);
          try {
            localStorage.setItem(seenKey, "1");
          } catch {
            // ignore storage errors
          }
        } else {
          // Repeat refresh after already watching: show results directly (Replay Draw stays available).
          setRevealedCount(winnersLen);
        }
      }

      prevStatusRef.current = payload.campaign?.status ?? null;
    } catch {
      // keep previous state on brief network blips
    } finally {
      setLoading(false);
    }
  }, [slug, forceReplayParam]);

  useEffect(() => {
    load();
  }, [load]);

  const loadHistory = useCallback(async () => {
    try {
      const res = await fetchPublicHistory(slug);
      const list = res.draws ?? [];
      setPastDraws(list);
      setExpandedPastSlug((prev) => prev ?? list[0]?.slug ?? null);
    } catch {
      // ignore brief network errors
    }
  }, [slug]);

  useEffect(() => {
    loadHistory();
  }, [loadHistory, data?.campaign?.status]);

  // 1-second clock for countdown.
  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  // Poll every 2s when frozen, in review, or within 10 minutes of scheduled draw time.
  const shouldPoll = useMemo(() => {
    const c = data?.campaign;
    if (!c || c.status === "completed") return false;
    if (c.status === "frozen" || c.status === "review") return true;
    if (c.draw_at) {
      const diff = new Date(c.draw_at).getTime() - nowMs;
      return diff <= 10 * 60 * 1000;
    }
    return false;
  }, [data?.campaign, nowMs]);

  useEffect(() => {
    if (!shouldPoll) return;
    const id = setInterval(load, 2000);
    return () => clearInterval(id);
  }, [shouldPoll, load]);

  // 3 - 2 - 1 kickoff beat before the first prize rolls.
  useEffect(() => {
    if (countdownBeat === null) return;
    if (soundOn) playTone(audioCtxRef, countdownBeat === 0 ? 784 : 440, 140, 0.08);
    const id = setTimeout(() => {
      setCountdownBeat((b) => (b !== null && b > 1 ? b - 1 : null));
    }, 850);
    return () => clearTimeout(id);
  }, [countdownBeat, soundOn]);

  // Staggered 4-reel slot machine reveal for each winner.
  useEffect(() => {
    const winners = data?.winners ?? [];
    if (
      data?.campaign?.status !== "completed" ||
      !isReplaying ||
      countdownBeat !== null ||
      revealedCount >= winners.length
    ) {
      if (isReplaying && revealedCount >= winners.length && winners.length > 0) {
        setIsReplaying(false);
      }
      return;
    }

    const target = winners[revealedCount];
    const targetDigits = couponDigits(target.winning_coupon, 4);
    const reelCount = targetDigits.length;
    let currentLocked = 0;
    setLockedReels(0);
    setIsCelebrating(false);
    setReelDigits(Array(reelCount).fill("0"));

    const spinInterval = setInterval(() => {
      setReelDigits(() =>
        Array.from({ length: reelCount }, (_v, idx) =>
          idx < currentLocked ? targetDigits[idx] : String(Math.floor(Math.random() * 10))
        )
      );
      if (soundOn) playTone(audioCtxRef, 260 + currentLocked * 55, 35, 0.025, "square");
    }, 65);

    const stepMs = 650;
    const lockTimers = targetDigits.map((_digit, i) => {
      const count = i + 1;
      return setTimeout(() => {
        currentLocked = count;
        setLockedReels(count);
        setReelDigits((prev) =>
          prev.map((d, idx) => (idx < count ? targetDigits[idx] : d))
        );
        if (soundOn) {
          playTone(
            audioCtxRef,
            count === reelCount ? 880 : 520 + count * 60,
            count === reelCount ? 260 : 90,
            0.07
          );
        }
        if (count === reelCount) {
          clearInterval(spinInterval);
          setIsCelebrating(true);
          if (soundOn) {
            setTimeout(() => playTone(audioCtxRef, 1046, 300, 0.07), 110);
            setTimeout(() => playTone(audioCtxRef, 1318, 420, 0.08), 230);
          }
        }
      }, 900 + count * stepMs);
    });

    // Pause to let the crowd celebrate before moving to next prize.
    const nextTimer = setTimeout(() => {
      setRevealedCount((prev) => prev + 1);
      setIsCelebrating(false);
      setLockedReels(0);
    }, 900 + reelCount * stepMs + 1600);

    return () => {
      clearInterval(spinInterval);
      lockTimers.forEach(clearTimeout);
      clearTimeout(nextTimer);
    };
  }, [data?.campaign?.status, data?.winners, revealedCount, countdownBeat, isReplaying, soundOn, replayKey]);

  function startReplay() {
    setRevealedCount(0);
    setLockedReels(0);
    setReelDigits(["0", "0", "0", "0"]);
    setIsCelebrating(false);
    setIsReplaying(true);
    setCountdownBeat(3);
    setReplayKey((k) => k + 1);
    stageRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function skipReveal() {
    setCountdownBeat(null);
    setIsReplaying(false);
    setIsCelebrating(false);
    setLockedReels(0);
    setRevealedCount(data?.winners?.length ?? 0);
  }

  async function handleLookup(e: React.FormEvent) {
    e.preventDefault();
    setLookupError("");
    setLookupResult(null);
    const clean = phone.replace(/\D/g, "");
    if (clean.length < 10) {
      setLookupError("Please enter a valid 10-digit mobile number.");
      return;
    }
    setLookupBusy(true);
    try {
      const res = await lookupPublicCoupons(clean, slug);
      setLookupResult(res);
    } catch (err: any) {
      setLookupError(
        err?.response?.data?.detail || "Could not check coupons right now. Please try again."
      );
    } finally {
      setLookupBusy(false);
    }
  }

  const campaign = data?.campaign;
  const prizes = data?.prizes ?? [];
  const winners = data?.winners ?? [];
  const currentDrawingWinner =
    isReplaying && revealedCount < winners.length ? winners[revealedCount] : null;

  if (loading) {
    return (
      <div className="min-h-[100dvh] bg-[#F5F6F8] flex items-center justify-center p-6 text-sm font-medium text-[#4B5563]">
        Loading lucky draw...
      </div>
    );
  }

  if (!campaign) {
    return (
      <div className="min-h-[100dvh] bg-[#F5F6F8] flex flex-col items-center justify-center p-6 text-center space-y-4">
        <Gift className="h-12 w-12 text-[#C2410C]" />
        <h1 className="text-xl font-bold text-[#111827]">No active lucky draw right now</h1>
        <p className="text-sm text-[#4B5563]">Check back soon for the next customer appreciation draw.</p>
        <Link to="/login" className="text-xs font-semibold text-[#C2410C] hover:underline pt-2">
          Staff / Main Website Login →
        </Link>
      </div>
    );
  }

  return (
    <div className="min-h-[100dvh] bg-[#F5F6F8] text-[#111827] pb-12">
      <style>{`
        @keyframes confetti-fall {
          0% { transform: translateY(-20px) rotate(0deg); opacity: 1; }
          100% { transform: translateY(260px) rotate(540deg); opacity: 0; }
        }
        @keyframes reel-pop {
          0% { transform: scale(0.92); }
          50% { transform: scale(1.12); }
          100% { transform: scale(1); }
        }
        @media print {
          body * { visibility: hidden; }
          #digital-coupon-slip, #digital-coupon-slip * { visibility: visible; }
          #digital-coupon-slip {
            position: fixed; left: 0; top: 0; width: 100%; max-width: 100%;
            box-shadow: none !important;
          }
          .no-print-slip { display: none !important; }
        }
      `}</style>

      {/* Top Hero */}
      <header className="bg-[#0F2744] text-white px-4 pt-6 pb-8">
        <div className="max-w-2xl mx-auto space-y-4">
          <div className="flex items-center justify-between gap-3">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 border border-white/20 px-3 py-1 text-[11px] font-semibold tracking-wide uppercase">
              <Sparkles size={13} className="text-amber-300" />
              {campaign.status === "completed"
                ? "Draw Complete"
                : campaign.status === "review"
                  ? "Verifying Winners"
                  : campaign.status === "frozen"
                    ? "Entries Locked"
                    : "Live Scheme"}
            </span>
            <Link to="/login" className="text-[11px] font-semibold text-sky-200 hover:text-white transition">
              Staff Login →
            </Link>
          </div>

          <div>
            {campaign.pump_name && (
              <p className="text-xs font-semibold uppercase tracking-wider text-sky-300 mb-1">
                {campaign.pump_name}
              </p>
            )}
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight leading-tight">
              {campaign.name}
            </h1>
            <p className="mt-1.5 text-sm text-slate-300">
              Petrol: ₹{campaign.petrol_per_coupon}/coupon · Diesel: ₹{campaign.diesel_per_coupon}/coupon · 1 person = max 1 prize
            </p>
            {campaign.whatsapp_channel_url && (
              <a
                href={campaign.whatsapp_channel_url}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-3 inline-flex h-9 items-center gap-1.5 rounded-full bg-emerald-500 hover:bg-emerald-600 px-4 text-xs font-bold text-white transition"
              >
                Follow WhatsApp Channel for Updates
                <ExternalLink size={13} />
              </a>
            )}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 pt-1">
            <div className="rounded-xl bg-white/10 border border-white/15 p-3">
              <p className="text-[11px] text-slate-300 flex items-center gap-1">
                <Ticket size={12} /> Total Coupons
              </p>
              <p className="mt-0.5 text-xl font-bold font-mono tabular-nums">
                {campaign.total_coupons.toLocaleString("en-IN")}
              </p>
            </div>
            <div className="rounded-xl bg-white/10 border border-white/15 p-3">
              <p className="text-[11px] text-slate-300 flex items-center gap-1">
                <Clock size={12} /> Live Draw
              </p>
              <p className="mt-0.5 text-base sm:text-lg font-bold font-mono tabular-nums">
                {campaign.status === "completed"
                  ? "Completed"
                  : formatCountdown(campaign.draw_at, nowMs)}
              </p>
            </div>
            {campaign.draw_at && (
              <div className="col-span-2 sm:col-span-1 rounded-xl bg-white/10 border border-white/15 p-3">
                <p className="text-[11px] text-slate-300">Draw Date &amp; Time</p>
                <p className="mt-0.5 text-xs font-semibold leading-snug">
                  {parseUtcDate(campaign.draw_at).toLocaleString("en-IN", {
                    timeZone: "Asia/Kolkata",
                    day: "2-digit",
                    month: "short",
                    hour: "2-digit",
                    minute: "2-digit",
                    hour12: true,
                  })}{" "}
                  IST
                </p>
              </div>
            )}
          </div>
        </div>
      </header>

      <main className="max-w-2xl mx-auto px-4 -mt-4 space-y-4">
        {/* Banner to return to current active draw when viewing a past completed draw */}
        {slug && campaign.status === "completed" && (
          <div className="rounded-2xl border border-amber-300 bg-amber-50 px-4 py-2.5 flex items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-amber-900">
              Viewing past draw results
            </span>
            <Link
              to="/public/draw"
              onClick={() => {
                prevStatusRef.current = null;
                setHomeTab("home");
              }}
              className="shrink-0 h-8 px-3 rounded-lg bg-[#0F2744] hover:bg-[#1E3A5F] text-white font-bold inline-flex items-center"
            >
              ← Current Draw &amp; Prizes
            </Link>
          </div>
        )}

        {/* Coupon Homepage Tab Bar */}
        <nav className="grid grid-cols-4 gap-1 rounded-2xl border border-[#D1D5DB] bg-white p-1.5 shadow-xs">
          {(
            [
              {
                key: "home",
                label: campaign.status === "completed" ? "Results" : "Draw & Prizes",
              },
              { key: "coupons", label: "My Coupons" },
              {
                key: "past",
                label: pastDraws.length > 0 ? `Past (${pastDraws.length})` : "Past Draws",
              },
              { key: "rules", label: "Rules" },
            ] as const
          ).map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => setHomeTab(t.key)}
              className={`h-10 rounded-xl text-[11px] sm:text-xs font-bold transition cursor-pointer px-1 truncate ${
                homeTab === t.key
                  ? "bg-[#C2410C] text-white shadow-xs"
                  : "text-[#4B5563] hover:bg-[#F3F4F6] hover:text-[#111827]"
              }`}
            >
              {t.label}
            </button>
          ))}
        </nav>

        {/* Live Draw Stage (Front & Center on Home tab!) */}
        {homeTab === "home" && (
        <section
          ref={stageRef}
          className="rounded-2xl border border-[#D1D5DB] bg-white p-5 space-y-4 shadow-xs scroll-mt-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-bold text-[#111827] flex items-center gap-2">
              <Trophy size={18} className="text-[#C2410C]" />
              {campaign.status === "completed" ? "Draw Results" : "Current Draw & Prizes"}
            </h2>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setSoundOn((v) => !v)}
                className="h-8 w-8 rounded-lg border border-[#D1D5DB] bg-[#F9FAFB] flex items-center justify-center text-[#4B5563] hover:text-[#111827] cursor-pointer"
                title={soundOn ? "Mute draw sound" : "Enable draw sound"}
              >
                {soundOn ? <Volume2 size={14} /> : <VolumeX size={14} />}
              </button>
              {campaign.status === "completed" && winners.length > 0 && !isReplaying && (
                <button
                  type="button"
                  onClick={startReplay}
                  className="h-8 px-3 rounded-lg bg-[#C2410C] hover:bg-[#9A3412] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Play size={12} fill="currentColor" /> Replay Draw
                </button>
              )}
              {isReplaying && (
                <button
                  type="button"
                  onClick={skipReveal}
                  className="h-8 px-3 rounded-lg border border-[#D1D5DB] bg-white text-xs font-semibold text-[#4B5563] hover:text-[#111827] cursor-pointer"
                >
                  Skip to Results
                </button>
              )}
            </div>
          </div>

          {/* 3-2-1 Countdown Beat */}
          {countdownBeat !== null && (
            <div className="rounded-2xl bg-[#0F2744] text-white p-10 text-center space-y-2">
              <p className="text-xs font-bold uppercase tracking-widest text-amber-300">
                Get Ready! Starting Live Draw...
              </p>
              <p
                key={countdownBeat}
                className="text-7xl font-black font-mono text-amber-300"
                style={{ animation: "reel-pop 0.45s ease-out" }}
              >
                {countdownBeat}
              </p>
            </div>
          )}

          {/* Slot-Machine 4-Digit Coupon Spinner */}
          {countdownBeat === null && currentDrawingWinner && (
            <div className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-[#0F2744] via-[#13315C] to-[#0F2744] text-white p-6 text-center space-y-4">
              {isCelebrating && (
                <div className="pointer-events-none absolute inset-0 overflow-hidden">
                  {CONFETTI_PIECES.map((p) => (
                    <span
                      key={p.id}
                      style={{
                        position: "absolute",
                        top: "-10px",
                        left: p.left,
                        width: "8px",
                        height: "14px",
                        borderRadius: "2px",
                        backgroundColor: p.color,
                        transform: `rotate(${p.rotate})`,
                        animation: `confetti-fall ${p.duration} ease-in ${p.delay} forwards`,
                      }}
                    />
                  ))}
                </div>
              )}

              <div className="relative space-y-1">
                <p className="text-xs font-bold uppercase tracking-widest text-amber-300">
                  {rankMedal(currentDrawingWinner.rank)} Prize #{currentDrawingWinner.rank}
                </p>
                <p className="text-xl sm:text-2xl font-extrabold">
                  {currentDrawingWinner.prize_title}
                </p>
              </div>

              {/* 4-Reel Split Display */}
              <div className="relative flex items-center justify-center gap-2 sm:gap-3 py-2">
                <div className="h-16 sm:h-20 w-10 sm:w-12 rounded-xl bg-white/10 border border-white/20 flex items-center justify-center text-2xl sm:text-3xl font-black font-mono text-amber-300">
                  C
                </div>
                <span className="text-2xl font-bold text-white/50">-</span>
                {reelDigits.map((digit, idx) => {
                  const locked = idx < lockedReels;
                  return (
                    <div
                      key={idx}
                      style={locked ? { animation: "reel-pop 0.35s ease-out" } : undefined}
                      className={`h-16 sm:h-20 w-12 sm:w-16 rounded-xl border-2 flex items-center justify-center text-3xl sm:text-4xl font-black font-mono transition-colors ${
                        locked
                          ? "bg-amber-400 border-amber-200 text-[#0F2744] shadow-[0_0_24px_rgba(251,191,36,0.55)]"
                          : "bg-white/10 border-white/25 text-white"
                      }`}
                    >
                      {digit}
                    </div>
                  );
                })}
              </div>

              <div className="relative h-8 flex items-center justify-center">
                {isCelebrating ? (
                  <p className="text-sm sm:text-base font-bold text-emerald-300">
                    WINNER! Phone: <span className="font-mono">{currentDrawingWinner.masked_phone}</span>
                  </p>
                ) : (
                  <p className="text-xs text-slate-300 tracking-wide">
                    Selecting winning coupon fairly...
                  </p>
                )}
              </div>
            </div>
          )}

          {/* Winners List */}
          {campaign.status === "completed" && winners.length > 0 ? (
            <div className="space-y-3">
              {winners.slice(0, revealedCount).map((w) => {
                const photoSrc = invoiceImageUrl(w.photo_url);
                return (
                  <div
                    key={`${w.prize_uuid}-${w.winning_coupon}`}
                    className="rounded-xl border border-amber-200 bg-amber-50/50 overflow-hidden"
                  >
                    <div className="px-3.5 py-3 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-amber-900 uppercase tracking-wide truncate">
                          {rankMedal(w.rank)} #{w.rank} · {w.prize_title}
                        </p>
                        <p className="text-xs text-[#4B5563] font-mono mt-0.5">
                          Phone: {w.masked_phone}
                        </p>
                      </div>
                      <span className="shrink-0 rounded-lg bg-[#0F2744] text-white px-2.5 py-1.5 font-mono text-xs sm:text-sm font-bold">
                        {w.winning_coupon}
                      </span>
                    </div>
                    {photoSrc && (
                      <button
                        type="button"
                        onClick={() =>
                          setLightboxPhoto({
                            url: photoSrc,
                            caption: `${rankMedal(w.rank)} #${w.rank} ${w.prize_title} · ${w.winning_coupon}`,
                          })
                        }
                        className="block w-full border-t border-amber-200 bg-[#F3F4F6] cursor-pointer overflow-hidden"
                      >
                        <img
                          src={photoSrc}
                          alt={`Winner #${w.rank} ${w.prize_title}`}
                          className="w-full max-h-96 object-contain bg-black/5"
                        />
                      </button>
                    )}
                  </div>
                );
              })}

              {!isReplaying && winners.length > 0 && (
                <button
                  type="button"
                  onClick={startReplay}
                  className="w-full h-10 rounded-xl border border-[#D1D5DB] bg-[#F9FAFB] hover:bg-[#F3F4F6] text-xs font-bold text-[#111827] inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <RotateCcw size={13} /> Replay Draw Animation
                </button>
              )}
            </div>
          ) : campaign.status !== "completed" ? (
            <div className="rounded-xl border border-dashed border-[#D1D5DB] bg-[#F9FAFB] p-5 text-center space-y-2">
              <p className="text-sm font-semibold text-[#111827]">
                {campaign.status === "review"
                  ? "Draw complete — verifying winners for fairness! Results going live shortly..."
                  : campaign.status === "frozen"
                    ? "Entries are locked! Waiting for the owner to start the live draw..."
                    : "Winners will spin live right here at draw time."}
              </p>
              <p className="text-xs text-[#4B5563]">
                Keep this page open at draw time—the spin starts automatically!
              </p>
              {pastDraws.length > 0 && (
                <button
                  type="button"
                  onClick={() => setHomeTab("past")}
                  className="mt-1 inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#0F2744] hover:bg-[#1E3A5F] text-white px-3.5 text-xs font-bold cursor-pointer"
                >
                  <History size={13} /> View Previous Draw Winners ({pastDraws.length}) →
                </button>
              )}
            </div>
          ) : null}

          {(campaign.pool_hash || (campaign.coupon_min != null && campaign.coupon_max != null)) && (
            <div className="flex flex-wrap items-center justify-between gap-2">
              {campaign.coupon_min != null && campaign.coupon_max != null && (
                <span className="inline-flex items-center gap-1 rounded-full bg-[#FFF7ED] border border-orange-200 px-2.5 py-1 text-[10px] font-mono font-semibold text-[#C2410C]">
                  <Ticket size={10} /> All Coupons: C-{String(campaign.coupon_min).padStart(4, "0")}–C-{String(campaign.coupon_max).padStart(4, "0")} ({campaign.total_coupons})
                </span>
              )}
              {campaign.pool_hash && (
                <span
                  className="inline-flex items-center gap-1 rounded-full bg-slate-100 border border-slate-200 px-2.5 py-1 text-[10px] font-mono text-slate-700"
                  title={`SHA-256 pool snapshot: ${campaign.pool_hash}`}
                >
                  <Lock size={10} /> Verified Pool #{campaign.pool_hash.slice(0, 8)}
                </span>
              )}
            </div>
          )}

          {prizes.length > 0 && (
            <div className="pt-1 space-y-1.5">
              <p className="text-xs font-bold uppercase tracking-wider text-[#4B5563]">
                Prizes
              </p>
              <div className="divide-y divide-[#E5E7EB] border border-[#E5E7EB] rounded-xl overflow-hidden">
                {prizes.map((p) => (
                  <div
                    key={p.uuid}
                    className="flex items-center justify-between px-3.5 py-2.5 text-sm bg-white"
                  >
                    <span className="font-semibold text-[#111827]">
                      {rankMedal(p.rank)} #{p.rank} {p.title}
                    </span>
                    {p.value > 0 && (
                      <span className="text-xs font-mono font-semibold text-[#4B5563]">
                        ₹{p.value.toLocaleString("en-IN")}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
        )}

        {/* Check My Coupons Card (Visible on Home + My Coupons tabs) */}
        {(homeTab === "home" || homeTab === "coupons") && (
        <section className="rounded-2xl border border-[#D1D5DB] bg-white p-5 shadow-xs space-y-4">
          <div>
            <h2 className="text-base font-bold text-[#111827] flex items-center gap-2">
              <Search size={18} className="text-[#C2410C]" />
              Check My Coupons / अपने कूपन देखें
            </h2>
            <p className="text-xs text-[#4B5563] mt-0.5">
              Enter your 10-digit mobile number. No login or OTP needed.
            </p>
          </div>

          <form onSubmit={handleLookup} className="flex flex-col sm:flex-row gap-2.5">
            <input
              type="tel"
              inputMode="numeric"
              maxLength={14}
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="Enter 10-digit mobile number"
              className="flex-1 h-12 rounded-xl border border-[#D1D5DB] bg-[#F9FAFB] px-4 text-base font-mono text-[#111827] outline-none focus:border-[#C2410C] focus:ring-2 focus:ring-[#C2410C]/15"
            />
            <button
              type="submit"
              disabled={lookupBusy}
              className="h-12 px-6 rounded-xl bg-[#C2410C] hover:bg-[#9A3412] text-white text-sm font-bold transition disabled:opacity-50 cursor-pointer"
            >
              {lookupBusy ? "Checking..." : "Check"}
            </button>
          </form>

          {lookupError && (
            <p className="text-sm font-medium text-red-700 bg-red-50 border border-red-200 rounded-xl px-3.5 py-2.5">
              {lookupError}
            </p>
          )}

          {lookupResult && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 space-y-2.5">
              {lookupResult.excluded ? (
                <p className="text-sm font-semibold text-amber-800">
                  This number is excluded from the draw (staff/family list).
                </p>
              ) : (
                <>
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-emerald-900 uppercase tracking-wide">
                      Your Total Coupons
                    </span>
                    <span className="text-2xl font-bold font-mono text-emerald-800 tabular-nums">
                      {lookupResult.total_coupons}
                    </span>
                  </div>
                  {lookupResult.ranges.length > 0 ? (
                    <div className="flex flex-wrap gap-1.5">
                      {lookupResult.ranges.map((r) => (
                        <span
                          key={r}
                          className="rounded-lg bg-white border border-emerald-200 px-2.5 py-1 text-xs font-mono font-semibold text-[#111827]"
                        >
                          {r}
                        </span>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-[#4B5563]">
                      No eligible coupons found yet for this number.
                    </p>
                  )}
                  {lookupResult.won_prize && (
                    <div className="mt-2 rounded-lg bg-amber-100 border border-amber-300 px-3 py-2 text-sm font-bold text-amber-900 flex items-center gap-2">
                      <Trophy size={16} />
                      Congratulations! You won #{lookupResult.won_prize.rank}{" "}
                      {lookupResult.won_prize.title} ({lookupResult.won_prize.winning_coupon})!
                    </div>
                  )}
                  {campaign.whatsapp_channel_url && (
                    <a
                      href={campaign.whatsapp_channel_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="mt-2 inline-flex w-full h-10 items-center justify-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition"
                    >
                      Join WhatsApp Channel for Live Draw Updates
                      <ExternalLink size={14} />
                    </a>
                  )}
                  {lookupResult.entries && lookupResult.entries.length > 0 && (
                    <div className="pt-2 space-y-2">
                      <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-900">
                        All Saved Coupon Slips ({lookupResult.entries.length})
                      </p>
                      <div className="space-y-2">
                        {lookupResult.entries.map((entry) => (
                          <div
                            key={entry.slip_no}
                            className="rounded-xl border border-dashed border-emerald-400 bg-white p-3.5 flex items-center justify-between gap-3"
                          >
                            <div className="min-w-0 space-y-0.5">
                              <p className="text-xs font-bold font-mono text-[#111827]">
                                {entry.slip_no} · {entry.coupon_range}
                              </p>
                              <p className="text-[11px] text-[#4B5563]">
                                {entry.fuel_type} · ₹{entry.amount.toLocaleString("en-IN")}
                                {entry.litres != null ? ` (${entry.litres} L)` : ""}
                              </p>
                              <p className="text-[11px] font-medium text-[#6B7280]">
                                {formatISTDateTime(entry.created_at)} IST
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => setActiveSlip(entry)}
                              className="shrink-0 h-9 px-3 rounded-lg bg-[#0F2744] hover:bg-[#1E3A5F] text-white text-[11px] font-bold cursor-pointer"
                            >
                              View Slip
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          )}
        </section>
        )}

        {/* Past Draws Archive Tab */}
        {homeTab === "past" && (() => {
          const q = pastQuery.trim().toLowerCase();
          const filtered = q
            ? pastDraws.filter(
                (d) =>
                  d.name.toLowerCase().includes(q) ||
                  (d.drawn_at && formatISTDateTime(d.drawn_at).toLowerCase().includes(q)) ||
                  d.winners.some((w) => w.winning_coupon.toLowerCase().includes(q))
              )
            : pastDraws;
          const visible = filtered.slice(0, pastVisibleCount);
          const remaining = filtered.length - visible.length;

          return (
            <section className="rounded-2xl border border-[#D1D5DB] bg-white p-4 sm:p-5 shadow-xs space-y-3.5">
              <div>
                <h2 className="text-base font-bold text-[#111827] flex items-center gap-2">
                  <History size={18} className="text-[#C2410C]" />
                  Previous Draws / पिछले ड्रॉ
                </h2>
                <p className="text-xs text-[#4B5563] mt-0.5">
                  Tap any draw to see its winners and prize handover photos.
                </p>
              </div>

              {pastDraws.length >= 2 && (
                <div className="relative">
                  <Search
                    size={14}
                    className="absolute left-3 top-1/2 -translate-y-1/2 text-[#6B7280]"
                  />
                  <input
                    value={pastQuery}
                    onChange={(e) => {
                      setPastQuery(e.target.value);
                      setPastVisibleCount(5);
                    }}
                    placeholder="Search by draw name, date, or coupon (e.g. C-0010)"
                    className="w-full h-10 rounded-xl border border-[#D1D5DB] bg-[#F9FAFB] pl-9 pr-3 text-xs outline-none focus:border-[#C2410C]"
                  />
                </div>
              )}

              {filtered.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[#D1D5DB] bg-[#F9FAFB] p-6 text-center text-xs text-[#4B5563]">
                  {pastDraws.length === 0
                    ? "No completed previous draws yet. Results will appear here once a draw is finalized."
                    : "No past draws match your search."}
                </div>
              ) : (
                <div className="space-y-2.5">
                  {visible.map((draw) => {
                    const isOpen = expandedPastSlug === draw.slug;
                    const topWinner = draw.winners[0];
                    return (
                      <div
                        key={draw.slug}
                        className="rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] overflow-hidden"
                      >
                        <button
                          type="button"
                          onClick={() => setExpandedPastSlug(isOpen ? null : draw.slug)}
                          className="w-full px-3.5 py-3 flex items-center justify-between gap-3 text-left hover:bg-[#F3F4F6] transition cursor-pointer"
                        >
                          <div className="min-w-0">
                            <p className="text-sm font-bold text-[#111827] truncate">
                              {draw.name}
                            </p>
                            <p className="text-[11px] text-[#4B5563] mt-0.5">
                              {draw.drawn_at ? `${formatISTDateTime(draw.drawn_at)} IST` : "Completed"}
                              {" · "}
                              {draw.winners.length} winner{draw.winners.length === 1 ? "" : "s"}
                              {" · "}
                              {draw.total_coupons.toLocaleString("en-IN")} cpns
                            </p>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            {!isOpen && topWinner && (
                              <span className="hidden sm:inline-flex rounded-md bg-amber-100 text-amber-900 border border-amber-200 px-2 py-0.5 text-[10px] font-mono font-bold">
                                🥇 {topWinner.winning_coupon}
                              </span>
                            )}
                            {isOpen ? (
                              <ChevronUp size={16} className="text-[#4B5563]" />
                            ) : (
                              <ChevronDown size={16} className="text-[#4B5563]" />
                            )}
                          </div>
                        </button>

                        {isOpen && (
                          <div className="border-t border-[#E5E7EB] bg-white p-3.5 space-y-3">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              {draw.pool_hash ? (
                                <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 border border-slate-200 px-2 py-0.5 text-[10px] font-mono text-slate-700">
                                  <Lock size={9} /> Verified Pool #{draw.pool_hash.slice(0, 8)}
                                </span>
                              ) : (
                                <span />
                              )}
                              {draw.winners.length > 0 && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    prevStatusRef.current = null;
                                    setHomeTab("home");
                                    if (campaign.slug === draw.slug) {
                                      startReplay();
                                    } else {
                                      navigate(`${draw.public_url}?replay=1`);
                                    }
                                  }}
                                  className="h-8 px-3 rounded-lg bg-[#C2410C] hover:bg-[#9A3412] text-white text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer"
                                >
                                  <Play size={11} fill="currentColor" /> Replay Draw
                                </button>
                              )}
                            </div>

                            {draw.winners.length > 0 && (
                              <div className="space-y-3">
                                {draw.winners.map((w) => {
                                  const photoSrc = invoiceImageUrl(w.photo_url);
                                  return (
                                    <div
                                      key={`${draw.slug}-${w.prize_uuid}-${w.winning_coupon}`}
                                      className="rounded-xl border border-[#E5E7EB] bg-white overflow-hidden"
                                    >
                                      <div className="px-3.5 py-2.5 flex items-center justify-between gap-3">
                                        <div className="min-w-0">
                                          <p className="text-xs font-bold text-[#111827] truncate">
                                            {rankMedal(w.rank)} #{w.rank} · {w.prize_title}
                                          </p>
                                          <p className="text-[11px] font-mono text-[#4B5563]">
                                            Phone: {w.masked_phone}
                                          </p>
                                        </div>
                                        <span className="shrink-0 rounded-md bg-[#0F2744] text-white px-2.5 py-1 font-mono text-xs font-bold">
                                          {w.winning_coupon}
                                        </span>
                                      </div>
                                      {photoSrc && (
                                        <button
                                          type="button"
                                          onClick={() =>
                                            setLightboxPhoto({
                                              url: photoSrc,
                                              caption: `${draw.name} · ${rankMedal(w.rank)} #${w.rank} ${w.prize_title} (${w.winning_coupon})`,
                                            })
                                          }
                                          className="block w-full border-t border-[#E5E7EB] bg-[#F3F4F6] cursor-pointer overflow-hidden"
                                        >
                                          <img
                                            src={photoSrc}
                                            alt={`Winner #${w.rank} ${w.prize_title}`}
                                            className="w-full max-h-96 object-contain bg-black/5"
                                          />
                                        </button>
                                      )}
                                    </div>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}

                  {remaining > 0 && (
                    <button
                      type="button"
                      onClick={() => setPastVisibleCount((n) => n + 5)}
                      className="w-full h-10 rounded-xl border border-[#D1D5DB] bg-white hover:bg-[#F9FAFB] text-xs font-bold text-[#111827] cursor-pointer"
                    >
                      Show {Math.min(remaining, 5)} more ({remaining} remaining)
                    </button>
                  )}
                </div>
              )}
            </section>
          );
        })()}

        {/* Rules + WhatsApp Channel */}
        {(homeTab === "home" || homeTab === "rules") && (
        <section className="rounded-2xl border border-[#D1D5DB] bg-white p-5 space-y-3">
          <h2 className="text-sm font-bold text-[#111827] flex items-center gap-2">
            <ShieldCheck size={16} className="text-emerald-700" />
            Rules / नियम
          </h2>
          <ul className="text-xs text-[#4B5563] space-y-1.5 list-disc pl-4 leading-relaxed">
            <li>100% free coupon—no extra charge over regular fuel price (RSP).</li>
            <li>
              Per-bill calculation: ₹{campaign.petrol_per_coupon} Petrol = 1 coupon, ₹{campaign.diesel_per_coupon} Diesel = 1 coupon.
            </li>
            <li>
              Max 1 prize per person/mobile number, even if you hold multiple coupons.
            </li>
            <li>
              No smartphone or WhatsApp needed—winners are called directly on their registered phone number.
            </li>
            {campaign.daily_fill_cap_per_phone > 0 && (
              <li>Maximum {campaign.daily_fill_cap_per_phone} eligible fills per mobile number per day.</li>
            )}
            <li>Staff and family numbers are excluded.</li>
          </ul>
          {campaign.rules_text && (
            <p className="text-xs text-[#4B5563] whitespace-pre-line border-t border-[#E5E7EB] pt-2.5">
              {campaign.rules_text}
            </p>
          )}
          {campaign.whatsapp_channel_url && (
            <a
              href={campaign.whatsapp_channel_url}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-2 inline-flex w-full h-11 items-center justify-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold transition"
            >
              Follow our WhatsApp Channel for Updates
              <ExternalLink size={15} />
            </a>
          )}
        </section>
        )}

        {/* Printable Digital Coupon Slip Modal */}
        {activeSlip && lookupResult && (
          <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-[2px] flex items-center justify-center p-4">
            <div
              id="digital-coupon-slip"
              className="w-full max-w-sm rounded-2xl bg-white border-2 border-dashed border-[#0F2744] overflow-hidden shadow-xl"
            >
              <div className="bg-[#0F2744] text-white px-5 py-4 flex items-start justify-between gap-2">
                <div>
                  <p className="text-[10px] font-mono uppercase tracking-widest text-amber-300">
                    Digital Coupon Slip
                  </p>
                  <h3 className="text-base font-bold leading-snug mt-0.5">
                    {campaign.name}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveSlip(null)}
                  className="no-print-slip p-1 rounded-lg hover:bg-white/15 cursor-pointer"
                  aria-label="Close slip"
                >
                  <X size={18} />
                </button>
              </div>
              <div className="p-5 space-y-3 text-sm">
                <div className="text-center py-2 rounded-xl bg-[#FFF7ED] border border-orange-200">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-[#C2410C]">
                    Coupon Number{activeSlip.coupon_count > 1 ? "s" : ""}
                  </p>
                  <p className="text-2xl font-black font-mono text-[#111827] mt-0.5">
                    {activeSlip.coupon_range}
                  </p>
                  <p className="text-xs font-semibold text-[#C2410C]">
                    {activeSlip.coupon_count} {activeSlip.coupon_count > 1 ? "Entries" : "Entry"}
                  </p>
                </div>
                <div className="divide-y divide-[#F3F4F6] text-xs">
                  <div className="py-2 flex justify-between">
                    <span className="text-[#4B5563]">Slip No.</span>
                    <span className="font-mono font-bold text-[#111827]">{activeSlip.slip_no}</span>
                  </div>
                  <div className="py-2 flex justify-between">
                    <span className="text-[#4B5563]">Mobile</span>
                    <span className="font-mono font-semibold text-[#111827]">
                      {lookupResult.masked_phone || "******"}
                    </span>
                  </div>
                  <div className="py-2 flex justify-between">
                    <span className="text-[#4B5563]">Fuel</span>
                    <span className="font-semibold text-[#111827]">{activeSlip.fuel_type}</span>
                  </div>
                  <div className="py-2 flex justify-between">
                    <span className="text-[#4B5563]">Amount</span>
                    <span className="font-mono font-bold text-[#111827]">
                      ₹{activeSlip.amount.toLocaleString("en-IN")}
                    </span>
                  </div>
                  {activeSlip.litres != null && (
                    <div className="py-2 flex justify-between">
                      <span className="text-[#4B5563]">Quantity</span>
                      <span className="font-mono font-semibold text-[#111827]">
                        {activeSlip.litres} L
                        {activeSlip.rate_per_litre != null ? ` @ ₹${activeSlip.rate_per_litre}/L` : ""}
                      </span>
                    </div>
                  )}
                  <div className="py-2 flex justify-between">
                    <span className="text-[#4B5563]">Date &amp; Time Saved</span>
                    <span className="font-semibold text-[#111827]">
                      {formatISTDateTime(activeSlip.created_at)} IST
                    </span>
                  </div>
                </div>
                <p className="text-[10px] text-center text-[#6B7280] pt-1">
                  100% Free Coupon · No extra charge over RSP · Phone verification required at prize handover.
                </p>
                <div className="no-print-slip flex gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="flex-1 h-10 rounded-xl bg-[#0F2744] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Printer size={14} /> Print / Save
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveSlip(null)}
                    className="flex-1 h-10 rounded-xl border border-[#D1D5DB] text-[#111827] text-xs font-bold cursor-pointer"
                  >
                    Close
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Winner Photo Lightbox */}
        {lightboxPhoto && (
          <div
            className="fixed inset-0 z-50 bg-black/80 backdrop-blur-[2px] flex items-center justify-center p-4"
            onClick={() => setLightboxPhoto(null)}
          >
            <div
              className="relative max-w-lg w-full rounded-2xl overflow-hidden bg-white shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <button
                type="button"
                onClick={() => setLightboxPhoto(null)}
                className="absolute top-2 right-2 z-10 h-9 w-9 rounded-full bg-black/65 text-white flex items-center justify-center cursor-pointer"
                aria-label="Close photo"
              >
                <X size={18} />
              </button>
              <img
                src={lightboxPhoto.url}
                alt={lightboxPhoto.caption}
                className="w-full max-h-[75vh] object-contain bg-black"
              />
              <p className="px-4 py-3 text-xs font-bold text-[#111827] text-center">
                {lightboxPhoto.caption}
              </p>
            </div>
          </div>
        )}

        <footer className="text-center pt-2 space-y-1.5">
          <div className="flex items-center justify-center gap-4 text-xs font-semibold">
            <Link to="/draw-entry" className="text-[#4B5563] hover:text-[#111827]">
              Attendant Coupon Entry
            </Link>
            <span className="text-[#D1D5DB]">|</span>
            <Link to="/login" className="text-[#C2410C] hover:underline">
              Main Website Login
            </Link>
          </div>
        </footer>
      </main>
    </div>
  );
}
