import { useEffect, useRef, useState } from "react";
import { useLocation, useNavigate, Link } from "react-router-dom";
import { Fuel, Eye, EyeOff, ArrowRight, Download, ShieldCheck, CheckCircle2 } from "lucide-react";
import { login } from "./services/authService";

export default function LoginPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const formRef = useRef<HTMLFormElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);

  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [installPrompt, setInstallPrompt] = useState<any>(null);
  const [showIosHint, setShowIosHint] = useState(false);
  const [isInstalled, setIsInstalled] = useState(() =>
    typeof window !== "undefined"
      ? window.matchMedia("(display-mode: standalone)").matches
      : false
  );

  useEffect(() => {
    const onInstall = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e);
    };
    const onInstalled = () => {
      setIsInstalled(true);
      setInstallPrompt(null);
    };
    window.addEventListener("beforeinstallprompt", onInstall);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onInstall);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  useEffect(() => {
    if (location.search.includes("expired=true")) {
      setError("Your session expired due to inactivity. Please sign in again.");
    }
  }, [location.search]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();

    const cleanUsername = username.trim();
    if (!cleanUsername || !password.trim()) {
      setError("Please enter both username and password.");
      return;
    }

    try {
      setLoading(true);
      setError("");

      await login({ username: cleanUsername, password });

      const returnUrl = sessionStorage.getItem("redirect_after_login");
      if (returnUrl) {
        sessionStorage.removeItem("redirect_after_login");
        navigate(returnUrl);
      } else {
        navigate("/dashboard");
      }
    } catch (err: any) {
      console.error(err);
      const detail = err?.response?.data?.detail;
      const detailMsg = Array.isArray(detail)
        ? detail.map((d: any) => d?.msg).filter(Boolean).join(" · ")
        : typeof detail === "string"
          ? detail
          : "";
      const msg =
        detailMsg || (err instanceof Error ? err.message : String(err));
      if (msg.includes("Network Error") || msg.includes("fetch")) {
        setError("Cannot reach the backend server. Please make sure it is running.");
      } else if (err?.response?.status === 401 || msg.includes("401") || msg.includes("Invalid")) {
        setError("Invalid username or password. Please try again.");
      } else if (err?.response?.status === 422) {
        setError(detailMsg || "Username must be at least 3 characters and password at least 6 characters.");
      } else {
        setError(msg || "Login failed. Please try again.");
      }
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-[100dvh] w-full bg-background text-foreground font-sans grid lg:grid-cols-2">
      {/* Left PetroByte / PetrolSoft Royal Navy Showcase (Desktop >= 1024px) */}
      <div className="hidden lg:flex flex-col justify-between bg-[#0F2744] text-slate-100 p-12 border-r border-blue-950">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#2563EB] text-white shadow-sm">
            <Fuel size={20} strokeWidth={2.25} />
          </div>
          <div>
            <p className="text-base font-bold tracking-tight text-white">PumpLedger</p>
            <p className="text-[11px] font-mono uppercase tracking-widest text-sky-300">
              Petrol ERP
            </p>
          </div>
        </div>

        <div className="max-w-md space-y-8">
          <div className="space-y-3">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-sky-400/30 bg-blue-500/15 px-3 py-1 text-xs font-medium text-sky-200">
              <ShieldCheck size={13} /> PetroOps · Hyper Shift &amp; DSR Accounting
            </span>
            <h1 className="text-4xl font-bold tracking-tight text-white leading-[1.12]">
              Complete Petrol Pump ERP for Shift, Dip &amp; Credit Control.
            </h1>
            <p className="text-sm text-slate-300 leading-relaxed">
              Close 8 PM Hyper Shifts in minutes, reconcile underground tank dips, track fleet credit ledgers, and export DSR &amp; Tally reports cleanly.
            </p>
          </div>

          <div className="rounded-2xl border border-white/15 bg-white/[0.06] p-5 space-y-4">
            <div className="flex items-center justify-between text-xs text-slate-300">
              <span className="uppercase tracking-wider font-mono text-[10px]">Today&apos;s DSR Summary</span>
              <span className="inline-flex items-center gap-1 text-emerald-300 font-medium">
                <CheckCircle2 size={12} /> Shift Synced
              </span>
            </div>
            <div className="grid grid-cols-3 gap-3 tabular-nums">
              <div>
                <p className="text-[11px] text-slate-300">Fuel Sales</p>
                <p className="mt-1 text-lg font-bold font-mono text-white">₹4,82,910</p>
              </div>
              <div>
                <p className="text-[11px] text-slate-300">Digital / UPI</p>
                <p className="mt-1 text-lg font-bold font-mono text-sky-300">₹1,94,300</p>
              </div>
              <div>
                <p className="text-[11px] text-slate-300">Dip Var.</p>
                <p className="mt-1 text-lg font-bold font-mono text-emerald-300">+12.4 L</p>
              </div>
            </div>
          </div>
        </div>

        <p className="text-xs text-slate-400 font-mono">
          PumpLedger ERP · Sunlight-ready desktop &amp; mobile control
        </p>
      </div>

      {/* Right Clean Sign-In Panel */}
      <div className="flex flex-col justify-center items-center px-5 py-10 sm:px-8">
        <div className="w-full max-w-[380px] space-y-7">
          {/* Mobile Brand Mark */}
          <div className="flex items-center gap-3 lg:hidden">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary text-primary-foreground">
              <Fuel size={20} strokeWidth={2.25} />
            </div>
            <div>
              <p className="text-base font-bold tracking-tight text-ink">PumpLedger</p>
              <p className="text-[10px] font-mono uppercase tracking-widest text-primary">
                Station OS
              </p>
            </div>
          </div>

          <div className="space-y-1.5">
            <h2 className="text-2xl font-bold tracking-tight text-ink">
              Sign in to your station
            </h2>
            <p className="text-sm text-ink-muted">
              Enter your operator or manager credentials to continue.
            </p>
          </div>

          {error && (
            <div className="rounded-xl bg-error-muted border border-error/25 px-4 py-3 text-sm font-medium text-error flex items-start gap-2.5">
              <span className="mt-1.5 h-2 w-2 rounded-full bg-error shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <form ref={formRef} onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-ink-muted uppercase tracking-wider">
                Username
              </label>
              <input
                className="w-full h-12 rounded-xl border border-hairline-strong bg-surface-1 px-4 text-base text-ink outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/15 placeholder:text-ink-tertiary"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    passwordRef.current?.focus();
                  }
                }}
                placeholder="e.g. admin"
                autoFocus
                autoCapitalize="none"
                autoCorrect="off"
                inputMode="text"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-ink-muted uppercase tracking-wider">
                Password
              </label>
              <div className="relative">
                <input
                  ref={passwordRef}
                  type={showPassword ? "text" : "password"}
                  className="w-full h-12 rounded-xl border border-hairline-strong bg-surface-1 px-4 pr-12 text-base text-ink outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/15 placeholder:text-ink-tertiary"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      formRef.current?.requestSubmit();
                    }
                  }}
                  placeholder="Minimum 6 characters"
                  autoComplete="current-password"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-ink-subtle hover:text-ink transition cursor-pointer"
                  tabIndex={-1}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                >
                  {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full h-12 mt-2 flex items-center justify-center gap-2 rounded-xl bg-primary hover:opacity-95 text-primary-foreground text-sm font-semibold disabled:opacity-50 transition cursor-pointer"
            >
              {loading ? "Signing in..." : (
                <>
                  <span>Sign In</span>
                  <ArrowRight size={16} />
                </>
              )}
            </button>
          </form>

          <div className="rounded-xl border border-hairline bg-surface-1 px-4 py-3 flex items-center justify-between gap-2 text-xs font-semibold">
            <Link to="/public/draw" className="text-primary hover:underline">
              Check Lucky Draw Coupons →
            </Link>
            <button
              type="button"
              onClick={() => {
                sessionStorage.setItem("redirect_after_login", "/draw-entry");
                if (username.trim() && password.trim()) {
                  formRef.current?.requestSubmit();
                }
              }}
              className="text-ink-muted hover:text-ink cursor-pointer"
            >
              Attendant Mode
            </button>
          </div>

          {!isInstalled && (
            <div className="space-y-2">
              <button
                type="button"
                onClick={async () => {
                  if (installPrompt) {
                    await installPrompt.prompt();
                    setInstallPrompt(null);
                  } else {
                    setShowIosHint((v) => !v);
                  }
                }}
                className="w-full h-11 rounded-xl border border-hairline-strong bg-surface-1 hover:bg-surface-2 text-ink text-xs font-semibold flex items-center justify-center gap-2 transition cursor-pointer"
              >
                <Download size={15} className="text-primary" />
                Install PumpLedger App
              </button>
              {showIosHint && (
                <p className="text-center text-[11px] text-ink-muted rounded-lg bg-surface-2 border border-hairline px-3 py-2">
                  On <strong>Android Chrome</strong>: tap <strong>⋮ → Install app</strong>. On{" "}
                  <strong>iPhone Safari</strong>: tap <strong>Share → Add to Home Screen</strong>.
                </p>
              )}
            </div>
          )}

          <p className="text-center text-xs text-ink-subtle">
            Pump-scoped multi-station workspace · Encrypted JWT session
          </p>
        </div>
      </div>
    </div>
  );
}
