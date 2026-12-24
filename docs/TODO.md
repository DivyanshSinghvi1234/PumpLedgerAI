# PumpLedgerAI — Pending Launch & Post-Traction TODO

Tracked backlog of remaining P1/P2 audit items. Safe to reference in future sessions.

## Already Completed (P0 + Quick P1)
- [x] Shared proxy-safe (`X-Forwarded-For`) rate limiter (`backend/app/core/rate_limit.py`) wired into `/auth/login` (failed attempts), `/nps/rate/{token}`, and `/lucky-draw/public/lookup`.
- [x] Removed wildcard CORS regex + credentials echo and genericized prod 500 error responses (`backend/app/main.py`).
- [x] Default `DEBUG=False` + startup refusal when prod uses default `SECRET_KEY` (`backend/app/core/config.py`, `backend/app/main.py`).
- [x] Upload size (10 MB), extension allowlist, magic-byte validation (`backend/app/services/upload_service.py`) + local storage path-traversal guard (`backend/app/services/storage_service.py`).
- [x] Logged swallowed DB errors in `PumpScopingMiddleware` (`backend/app/middleware/scoping.py`).
- [x] Clear `501` response on SQLite-only backup endpoint when running on Postgres (`backend/app/api/v1/routes/setting.py`).
- [x] Pagination (`limit`/`offset`) on `GET /api/v1/audit-logs` (`backend/app/api/v1/routes/audit_log.py`).
- [x] SQL-side `GROUP BY` + `LIMIT 15` on `suggest_customers()` (`backend/app/api/v1/routes/lucky_draw.py`).
- [x] Separate short-lived session for `last_active_at` touch in `get_current_user()` (`backend/app/core/dependencies.py`).
- [x] Shared `getApiBaseUrl()` / `getApiOrigin()` helper (`frontend/src/api/baseUrl.ts`) across `client.ts`, `luckyDrawApi.ts`, `RatingPage.tsx`, and `invoiceImage.ts`.
- [x] Pump name shown on public Lucky Draw QR page (`/public/draw/:slug`).

## P1 — Before / First Week After Launch
- [ ] **Render env & credentials check:** verify `SECRET_KEY`, `DEBUG=False`, `ALLOWED_ORIGINS`, `DEFAULT_ADMIN_PASSWORD`, `R2_*` (object storage), and `VITE_API_BASE_URL` in Render dashboard; rotate `admin` password and review/remove test user `111`.
- [ ] **Private R2/B2 storage for invoice slips:** enable `R2_*` in prod so uploaded invoice slips use expiring presigned URLs instead of the unauthenticated local `/storage` static mount.
- [ ] **Validate `POST /api/v1/settings/{key}`:** inventory all setting keys used by the frontend first, then add an explicit key allowlist + value validation in `backend/app/api/v1/routes/setting.py`.
- [ ] **Tighten CSP & migrate auth tokens:** remove `'unsafe-inline' 'unsafe-eval'` where possible in `backend/app/main.py` and plan moving `localStorage` JWT → `httpOnly` cookie + refresh token.
- [ ] **Resolve uncommitted git working-tree drift** before deploying to Render (review pre-existing modified/deleted files outside the Lucky Draw work).
- [ ] **Print pump-specific QR codes:** use `/public/draw/<slug>` (from Lucky Draw Manager) for each station (`SVF`, `SAS`, `DFS`) instead of bare `/public/draw`.
- [ ] **Legal / OMC check for Lucky Draw:** confirm final T&Cs with local Rajasthan advocate and written OK from OMC Sales Officer; keep prizes ≤ ₹10,000 (Section 194B TDS).
- [ ] **Daily fraud habit (while `daily_fill_cap_per_phone = 0`):** spot-check `Saved Customers / Top Phones` and `Entries by Attendant` in `/dashboard/lucky-draw`.

## P2 — Post-Traction (Only After Real Usage Proves Need)
- [ ] **Clean Alembic adoption on Neon Postgres:** take snapshot → verify schema matches models → run one-off `alembic stamp head` → re-enable `alembic upgrade head` in `render.yaml`.
- [ ] **Shared rate limiter (Redis / Cloudflare):** only needed if scaling past 1 backend worker.
- [ ] **Optional 2nd verification on `/api/v1/lucky-draw/public/lookup`:** add `last 4 digits` of `SLIP-XXXX` or a PIN if customers raise privacy concerns over visible slip timestamps/amounts.
- [ ] **Dedicated `promo_customers` & milestone vouchers:** only build after Month 1 proves extra litres/day and 500+ repeat phones (with DPDP Act opt-in consent before promotional messaging).
- [ ] **Independent third-party draw proof:** evaluate if prize values grow far beyond ₹5,000–₹10,000.
