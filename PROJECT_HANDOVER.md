# PumpLedgerAI — Comprehensive Project Handover Document

> **Document Purpose:** Complete architectural, functional, database, API, and operational handover for an incoming AI coding agent or engineer. Every symbol, file path, table, column, endpoint, and behavior in this document is derived directly from the repository codebase.

---

## 1. PROJECT OVERVIEW

### Name & Purpose
**PumpLedgerAI** is a full-stack, multi-station petrol pump (fuel retail station) operations, accounting, inventory, and AI-assisted slip digitization platform. It replaces manual paper day-books, fragmented spreadsheets, and calculator-based 8:00 PM shift closings with a unified **Daily Register** connected live to underground fuel tanks, customer credit ledgers, bank/UPI accounts, staff payroll, and Tally ERP exports.

### Problem It Solves
Indian fuel stations manage high-volume daily cash, UPI, card, and fleet credit ("udhaar") transactions across multiple dispensers and nozzles alongside underground fuel storage tanks. Typically:
1. Attendants write handwritten credit slips for commercial vehicles that must be manually transcribed into customer ledgers and Tally.
2. Managers spend 45–60 minutes every evening at 8:00 PM reconciling mechanical nozzle meter readings, 6:00 AM price changes, testing liters, UPI handles (Paytm/PhonePe/GPay), expenses, and physical cash notes with a calculator.
3. Tanker deliveries (OMC indents), underground dip readings, cash-in-hand, and bank balances live in disconnected books, hiding cash shortages, fuel evaporation/leakage, and true dealer commission profit.

### Target Users
- **Pump Owners (`ADMIN`):** Multi-station oversight, profit/commission tracking, reopening locked closing days, user/pump assignment, database backup, and Tally XML export.
- **Station Managers (`MANAGER`):** Daily Register entry, 8:00 PM shift & day closing, WhatsApp owner summary, OCR slip approval, customer collections, tanker deliveries, bank reconciliation, and staff payroll.
- **Forecourt Operators / Attendants (`OPERATOR`):** Mobile-first photo upload of handwritten slips (AI OCR) and quick manual slip entry (restricted from financial dashboards, bank accounts, customer balances, and back-dating > 1 day).

### Main Objectives
1. **Single-Source Daily Pipeline:** Enter nozzle readings, slips, expenses, and note counts once in the **Daily Register** (`/dashboard`), automatically updating tank stock, customer balances, bank balances, and daily net profit.
2. **AI-Powered Invoice/Slip Automation:** Upload handwritten fuel slips or OMC tanker invoices, extract structured fields via Vision LLMs (Gemini / Groq / OpenRouter), validate math, and post directly to ledgers.
3. **Auditability & Tally Compatibility:** Maintain tamper-evident audit logs, 5-point daily reconciliation checks, and TallyPrime / Tally ERP 9 XML import/export.

### Current Development Status
- **Status:** Active pre-production / production-ready MVP deployed on Render + Neon PostgreSQL + Backblaze B2, with local working tree changes pending commit.
- **UI Evolution:** Recently consolidated from a ~21-item ERP sidebar into a **5-page core workflow** (`Daily Register`, `Slips & OCR`, `Customers & Vehicles`, `Inventory`, `Money & Profit`, plus `Settings & Tools`) featuring a dual-mode Daily Register (bound-book 2-page spread on desktop/tablet + mobile card entry + fullscreen auto-fit) and an interactive bilingual (`EN` / `हिं`) arrow onboarding wizard.
- **Test Baseline (Verified):**
  - Backend: **94 pytest tests passing** (`cd backend && .venv/bin/pytest -q`).
  - Frontend: **TypeScript + Vite PWA production build passing** (`tsc -b && vite build`) and **4 Vitest suites / 8 tests passing** (`cd frontend && npm test -- --run`). Playwright E2E config exists (`frontend/playwright.config.ts`).

---

## 2. TECHNOLOGY STACK

| Layer | Technologies & Libraries |
|---|---|
| **Frontend Core** | React `19.2.7`, TypeScript `~6.0.2`, Vite `8.1.1`, React Router DOM `7.18.1` |
| **UI & Styling** | Tailwind CSS `4.3.2` (`@tailwindcss/vite`), `@base-ui/react`, `shadcn/ui` primitives, `lucide-react`, `next-themes`, `sonner` (toasts), `@fontsource-variable/geist`, Google Font `Patrick Hand` (ledger handwriting) |
| **Frontend State & Forms** | `@tanstack/react-query` `5.101.2`, `axios` `1.18.1`, `react-hook-form` `7.81.0`, `@hookform/resolvers`, `zod` `4.4.3` |
| **PWA & Testing** | `vite-plugin-pwa` `2.0.0` (Workbox), Vitest `5.1.2`, `@testing-library/react`, Playwright |
| **Backend Framework** | Python `>=3.13`, FastAPI `>=0.139.0`, Uvicorn `>=0.51.0`, Pydantic Settings `>=2.14.2`, `httpx` |
| **Database & ORM** | SQLAlchemy `2.0.51` (ORM + `with_loader_criteria` multi-tenant scoping), Alembic `1.18.5`, PostgreSQL (`psycopg` / `psycopg2-binary`, Neon serverless in prod), SQLite (dev/test fallback) |
| **Object Storage** | `boto3` (`S3` client) targeting **Backblaze B2** (`s3.eu-central-003.backblazeb2.com`, private bucket with 7-day presigned URLs) or Cloudflare R2, with local `backend/storage/` fallback |
| **AI / ML / OCR** | `google-genai` (`gemini-2.5-flash` primary), Groq Vision (`meta-llama/llama-4-scout-17b-16e-instruct` fallback), OpenRouter (`openrouter/free` fallback), Pillow image preprocessing |
| **Authentication & Security** | JWT (`python-jose[cryptography]`, `HS256`, 60-min default expiry), `bcrypt` password hashing (72-byte safe truncation), RBAC (`ADMIN`, `MANAGER`, `OPERATOR`), client-side 4-digit PIN quick-lock |
| **Deployment & Infra** | Render (`render.yaml`: Python Web Service + Static Site), Neon PostgreSQL (ap-southeast-1), Backblaze B2, Cloudflare DNS/SSL, Docker & Docker Compose (`backend/Dockerfile`, `frontend/Dockerfile` with non-root Nginx) |

---

## 3. PROJECT ARCHITECTURE

### Top-Level Directory Structure
```text
PumpLedgerAI/
├── AGENTS.md                   # Graphify & codebase guidelines for AI agents
├── GEMINI.md                   # PumpLedgerAI rules & OCR pipeline spec
├── CLAUDE.md                   # Project notes
├── DEPLOYMENT.md               # Cloud topology (Render, Neon, Backblaze B2, Cloudflare)
├── README.md                   # Local dev setup & feature overview
├── render.yaml                 # Render Blueprint (backend web + frontend static)
├── docker-compose.yml          # Self-hosted backend + frontend Nginx composition
├── deploy.sh                   # Docker deployment script
├── backup_to_gdrive.sh         # DB backup helper script
├── graphify-out/               # Pre-built knowledge graph (graph.json, GRAPH_REPORT.md, wiki/)
├── scripts/                    # Utility scripts (e.g., create_admin.py)
├── backend/
│   ├── pyproject.toml          # uv/PEP-621 dependencies (Python >=3.13)
│   ├── requirements.txt        # Render pip dependencies
│   ├── Dockerfile              # Multi-stage uv + Python 3.13-slim non-root container
│   ├── alembic.ini             # Alembic config
│   ├── alembic/versions/       # 25 historical migrations (note: prod uses create_all + init_db)
│   ├── conftest.py             # Pytest fixtures
│   ├── tests/                  # 94 automated backend tests
│   └── app/
│       ├── main.py             # FastAPI app, lifespan, middleware, exception handlers, 33 routers
│       ├── core/               # config, security, dependencies, enums, exceptions, logging, ai_logger
│       ├── database/           # base, session, mixins, scoping (ContextVar + ORM listeners), init_db
│       ├── middleware/         # PumpScopingMiddleware (X-Pump-UUID -> ContextVar)
│       ├── models/             # 37 SQLAlchemy models across 32 files
│       ├── schemas/            # Pydantic v2 request/response schemas
│       ├── repositories/       # Data-access repositories
│       ├── services/           # 30+ business logic services (OCR, Ledger, DayClosing, Tally, etc.)
│       ├── api/v1/routes/      # 34 FastAPI route modules (33 mounted + 1 unmounted review.py)
│       ├── modules/dashboard/  # Dashboard router/schemas/service
│       └── utils/              # date_parser, image_preprocessor, image_validator
└── frontend/
    ├── package.json            # Scripts & npm dependencies
    ├── vite.config.ts          # Vite + Tailwind v4 + VitePWA + Rollup chunking + proxy
    ├── vitest.config.ts        # Vitest + jsdom setup
    ├── playwright.config.ts    # Playwright E2E config
    ├── Dockerfile              # Multi-stage Node 20 -> Nginx alpine-slim (port 8080)
    ├── nginx.conf              # SPA routing + reverse proxy rules
    └── src/
        ├── main.tsx            # React root + Theme/Preferences/Language/QueryClient providers
        ├── index.css           # Design System 2.0 tokens, dark/light themes, bound-book CSS, print CSS
        ├── api/client.ts       # Axios instance (Bearer JWT, X-Pump-UUID, 401/403, slow-server events)
        ├── routes/index.tsx    # React Router v7 routes, RBAC ProtectedRoute, legacy redirects
        ├── layouts/AppLayout.tsx # Shell: Sidebar, Navbar, OfflineBanner, Mobile Dock, OnboardingTourWizard
        ├── components/         # layout/, common/, forms/, auth/, theme/, public/, ui/ (shadcn)
        ├── features/           # Domain-driven feature modules (pages, components, hooks, services, types)
        ├── hooks/              # useOnlineStatus, useUnsavedGuard
        ├── i18n/               # LanguageContext (MutationObserver DOM translator) + translations.ts
        ├── lib/                # queryClient, offlineQueue, preferences, formatters, utils, whatsapp
        └── types/              # Shared TS interfaces (api.ts, voucher.ts)
```

### Frontend ↔ Backend Communication
1. **Base URL & Proxy:** `frontend/src/api/client.ts` sets `baseURL = VITE_API_BASE_URL ? "${apiBase}/api" : "/api"`. In local dev, `vite.config.ts` proxies `/api` and `/storage` to `http://127.0.0.1:${VITE_LOCAL_API_PORT ?? "8000"}`.
2. **Auth & Multi-Pump Headers:** Every outgoing Axios request attaches:
   - `Authorization: Bearer <jwt_token>` (from `localStorage.getItem("token")`)
   - `X-Pump-UUID: <active_pump_uuid>` (from `localStorage.getItem("active_pump_uuid")`)
3. **Cold-Start & Sync Events:** Requests exceeding 3 seconds emit `window` event `pumpledger:slow-server` (showing a Render free-tier wake-up banner). Every response emits `pumpledger:sync-status` for the live sync indicator.
4. **Error Handling:** `401` clears `token` and redirects to `/login?expired=true` (preserving `redirect_after_login` in `sessionStorage`); `403` redirects to `/dashboard/access-denied`.

### Application & Multi-Tenant Architecture
PumpLedgerAI supports **multiple filling stations (pumps)** in a single database using transparent row-level isolation:
1. `PumpScopingMiddleware` (`backend/app/middleware/scoping.py`) inspects `X-Pump-UUID` on every incoming request (except `/api/v1/nps/rate/`), resolves `Pump.id`, and stores it in an async `ContextVar` (`active_pump_id`) alongside `in_request_scope = True`.
2. SQLAlchemy event listeners in `backend/app/database/scoping.py` enforce:
   - **On `SELECT` (`do_orm_execute`):** Automatically injects `with_loader_criteria(PumpScopedMixin, lambda cls: cls.pump_id == pump_id, include_aliases=True, propagate_to_loaders=True)`. If `in_request_scope` is `True` and `active_pump_id` is `None` while querying a `PumpScopedMixin` model, it **fails closed** by raising `MissingPumpScopeError` (HTTP 400).
   - **On `INSERT` (`before_flush`):** Automatically stamps `obj.pump_id = active_pump_id.get()` on new `PumpScopedMixin` instances if unset.

### Database Architecture
- **ORM Base & Mixins (`backend/app/database/mixins.py`):** Most business tables inherit `IDMixin` (auto-increment `id` PK), `UUIDMixin` (`uuid` string(36) unique external key), `TimestampMixin` (`created_at`, `updated_at`), `ActiveMixin` (`is_active` soft-delete flag), and `PumpScopedMixin` (`pump_id` FK → `pumps.id`).
- **Schema Sync Strategy:** Although `backend/alembic/versions/` contains 25 migrations, **`render.yaml` explicitly warns NOT to run `alembic upgrade` on deploy** because the production Neon database was initialized via `create_all()` with a stale `alembic_version`. Instead, `init_db()` in `backend/app/database/init_db.py` runs `_ensure_enum_types()` → `Base.metadata.create_all()` → `check_and_update_schema()` (idempotent `ALTER TABLE ... ADD COLUMN` backfills) → `seed_admin()` → `seed_pumps()` on every FastAPI startup.

---

## 4. EXISTING FEATURES

### Fully Implemented Features
1. **Daily Register (Bound Book + Mobile Cards + Full Screen)** (`RegisterPage.tsx`):
   - **Desktop/Tablet:** Two-page physical bound ledger spread with ruled paper, double red margins, animated page turns, and direct inline typing.
   - **Mobile (`< 768px`):** Defaults to clean 3-step **Mobile Cards** (`1. Nozzles & Meter Readings` → `2. Slips, UPI & Expenses` → `3. Drawer Cash & Bank Deposit`) with a sticky bottom summary/close bar, plus 1-tap switching to **Full Book ↔** or **Full Screen** (with **Auto-Fit Screen**, **100% Zoom**, optional **90° Rotate**, **Minimize/Expand**, and **`Esc`** exit).
   - **Nozzle Readings:** Editable `Opening` (upper), optional `6 AM Rate?` interim reading, `Closing` (middle), and `Net` liters (bottom). Bidirectional math: typing `Closing` computes `Net`, and typing `Net` computes `Closing`; `Enter` jumps across nozzles and submits on the last nozzle; `localStorage` caches unsaved drafts.
   - **Particulars & Payments:** `Type | Qty | Particulars | Amount` grid supporting `Credit`, `Cash Slip`, `Inc ₹` (Cash Income — automatically routed to the Right Page below nozzle readings), `UPI` (per-UPI handle selection + auto-grouped UPI summary rows on Left Page), `Card`, `Exp ₹`, `Exp Bk`, and `Loan` (`Money Lended`), with customer autocomplete (`Credit` / `Loan`), automatic sheet pagination (`ROWS_PER_PAGE = 14`), and **Simple Entry Form** below the book synced live with the register.
   - **8 PM Day Closing & WhatsApp:** Cash denomination counter (`₹500`..`₹10`) synced two-way with `DailyCashSheet`, optional `Tank Dip` check, `Save & Lock Day` (posts unbilled walk-in cash voucher `CASH-SUM-YYYYMMDD`, locks date, syncs UPI/Card/Deposit to `BankAccount`, calculates `profit`), Admin `Reopen`, and 1-click **WhatsApp** owner summary.
2. **AI OCR & Slips Hub** (`/dashboard/slips`, `SlipsHubPage.tsx`):
   - **Scan Invoice (OCR):** Single or batch upload (up to 30 images) → Pillow preprocessing → Gemini / Groq / OpenRouter vision extraction → Backblaze B2 / local upload → `OCRReviewPage.tsx` validation & approval (`POST /api/v1/vouchers/bulk-approve-ocr` or `VoucherForm`).
   - **Quick Manual Slip:** Fast attendant entry (`QuickEntryPage.tsx`) with Exact ₹ vs. Round Liters, vehicle plate formatting, `SmartVoucherService` suggestions, and offline queue fallback (`offlineQueue.ts`).
   - **Stored Slips & Invoices:** Searchable/filterable table (`VoucherListPage.tsx`), verification/rejection, original slip image preview (via B2 presigned URL), and individual voucher settlement.
3. **Customers, Vehicles & Credit Ledgers** (`/dashboard/customers`, `CustomersHubPage.tsx`):
   - Customer CRUD, live balance hydration from `LedgerEntry`, RED/AMBER/GREEN credit risk scoring, duplicate customer detection & 1-click merge, WhatsApp monthly digest & 15+ day overdue reminders, printable Customer Statements (`/statement/:customerUuid`), FIFO or invoice-specific payment allocation (`PaymentListPage.tsx`), and vehicle-wise fuel ledgers.
4. **Inventory, Tanks, Deliveries & Pricing** (`/dashboard/inventory`, `InventoryPage.tsx`):
   - **3-tab layout:** `Tanks & Stock` (live tank gauges, physical dip variance & 3-day consecutive critical leak/theft alerts, tank-to-tank transfers, margin analytics, collapsible Packaged Lube & DEF stock), `Tanker Deliveries` (OMC Purchase Indents `INDENTED` → `DELIVERED` updating tank `avg_cost_per_liter` & debiting bank), and `Prices & Nozzles` (price schedules, GoodReturns Rajasthan rate sync, 6 AM split alerts, dispensers & nozzles).
5. **Money & Profit Hub** (`/dashboard/money`, `MoneyProfitHubPage.tsx`):
   - `Cash & Bank Balances` (`BankAccountsPage.tsx`: bank accounts, UPI handles, cash deposit/withdrawal/transfer, CSV bank reconciliation, Cash & Bank Flow Timeline).
   - `Commission & Profit`: Per-fuel dealer commission (`₹/L` stored in `pump_settings` under `fuel_commission_rates`) powering meter-aware `PnLReport` and Daily Register live Net Profit.
   - `All Reports` (`ReportsPage.tsx`): Vouchers, Customers, Ledger, Daily Sales, Debtor Aging, Monthly GST Invoice, P&L, and Cash Flow with CSV exports.
6. **Settings & Optional Tools** (`/dashboard/settings`, `MoreToolsPage.tsx`):
   - `Staff & Payroll` (employees, attendance, shift sync, staff ledger/shortages, prorated payroll payout), `Tally Export` (Sales, Receipt, Payment, Contra, Purchase XML export & Tally XML import), `Activity Log` (`AuditLog`), and `Users & Backup` (Admin user/pump access management + DB file download).
7. **UX, Accessibility & Guidance:**
   - Bilingual `EN / हिं` auto-translator (`LanguageContext.tsx`), interactive spotlight + animated SVG arrow wizard (`OnboardingTourWizard.tsx`) contextual to every page and tab, `Cmd+K` Command Palette, 4-digit PIN Quick-Switch Lock, Sunlight High-Contrast / Easy-Read / Compact Density / Focus modes, and Public NPS Rating (`/public/rate/:token`).

### Incomplete or Partially Implemented Features
- **SMS / WhatsApp Automated Sending (`notification_service.py`):** `send_credit_alert()` only logs/prints `[SIMULATED WHATSAPP/SMS CREDIT ALERT]` to stdout/logs; actual WhatsApp sharing works via client-side `https://wa.me/` links.
- **Tally Tanker Purchase Amount (`tally_service.py:424`):** Exported `Purchase` XML for `TankerDelivery` hardcodes `amount_val = Decimal("0.00")` and `RATE = "0.00/LTRS"`.
- **Unmounted Review Route (`backend/app/api/v1/routes/review.py`):** Incomplete 5-line stub file not mounted in `main.py` (OCR review is handled by `upload.py` returning `ReviewResponse`).
- **OMC Invoice OCR Auto-Pilot (`fuel_tank_service.py:725-765`):** Method exists and endpoint `POST /tanks/omc-ocr-autopilot` is mounted, but indent matching references outdated enum/column names (see Section 10).
- **Register Inline Offline Queue:** `offlineQueue.ts` supports `VOUCHER`, `PAYMENT`, and `METER_READING`, wired into `QuickEntryPage`, while `RegisterPage` currently saves nozzle drafts to `localStorage` and requires online API calls for submissions.

---

## 5. DATABASE

### Schema Summary (37 Tables across 32 Model Files)
All tables except `pumps`, `users`, `user_pump_access`, `voucher_items`, and `shift_timetables` inherit `PumpScopedMixin` (`pump_id` FK → `pumps.id`, `ON DELETE CASCADE`, indexed). Most also inherit `IDMixin`, `UUIDMixin`, `TimestampMixin`, and `ActiveMixin` (`is_active`).

| Table | Purpose | Key Columns & Types | FKs / Constraints / Relationships |
|---|---|---|---|
| `pumps` | Filling stations | `name` (Str150, UQ), `code` (Str20, UQ), `address` (Text) | Has many `user_pump_access` |
| `users` | System accounts | `username` (Str50, UQ), `full_name` (Str100), `password_hash` (Str255), `role` (`UserRole`), `is_active`, `last_active_at` | Has many `user_pump_access` |
| `user_pump_access` | User ↔ Pump M2M | `user_id` (FK), `pump_id` (FK) | UQ `(user_id, pump_id)` |
| `customers` | Credit parties | `customer_code` (Str20, UQ), `name` (Str150), `mobile` (Str20, UQ), `gst_number` (Str20, UQ), `credit_limit`, `opening_balance`, `outstanding_balance` (Num 12,2) | Has many `vehicles`, `vouchers`, `payments`, `ledger_entries` |
| `vehicles` | Fleet vehicles | `customer_id` (FK), `vehicle_number` (Str20, UQ), `normalized_number` (Str20), `vehicle_type` (Str50) | FK `customers.id`; has many `vouchers` |
| `vouchers` | Fuel slips / bills | `invoice_number` (Str50), `invoice_date` (Date), `vehicle_number`, `customer_name`, `fuel_type` (`FuelType`), `quantity_liters` (Num 10,3), `rate_per_liter` (Num 10,2), `total_amount` (Num 12,2), `payment_mode` (`PaymentMode`), `cash_amount`/`upi_amount`/`card_amount`/`credit_amount`, `amount_paid`, `payment_status` (`PaymentStatus`), `ai_provider` (`AIProvider`), `ocr_confidence` (Float), `image_path` (Str255), `verification_status`, `tally_status` | FKs `customers.id`, `vehicles.id`, `nozzles.id`, `bank_accounts.id`; UQ `(invoice_number, invoice_date)`; has many `items` (`VoucherItem`), `settlements` |
| `voucher_items` | Multi-fuel line items | `voucher_id` (FK, CASCADE), `fuel_type`, `quantity_liters`, `rate_per_liter`, `total_amount` | FK `vouchers.id` |
| `payments` | Customer receipts | `customer_id` (FK), `amount` (Num 12,2), `payment_mode`, `cash_amount`, `bank_amount`, `payment_date` (Date), `bank_account_id` (FK), `reference_number` (Str50), `tally_status` | FKs `customers.id`, `bank_accounts.id`; has many `settlements` |
| `voucher_settlements` | Payment ↔ Voucher allocation | `payment_id` (FK, CASCADE), `voucher_id` (FK, CASCADE), `amount` (Num 12,2) | Links `payments` & `vouchers` |
| `ledger_entries` | Immutable customer ledger | `customer_id` (FK), `entry_type` (`LedgerEntryType`), `amount` (Num 12,2), `entry_date` (Date), `reference_type` (Str20), `reference_id` (Int) | FK `customers.id`; sole source for `customers.outstanding_balance` |
| `fuel_tanks` | Underground storage | `name` (Str100), `fuel_type` (`FuelType`), `capacity_liters` (Float), `current_stock_liters` (Float), `tally_godown_name` (Str100), `avg_cost_per_liter` (Float) | Has many `dip_readings`, `deliveries` |
| `dip_readings` | Tank dip audit logs | `tank_id` (FK), `reading_date` (Date), `opening_dip_liters`, `closing_dip_liters`, `sales_liters_calculated`, `actual_sales_from_vouchers`, `variance_liters`, `deliveries_liters`, `nozzle_sales_liters`, `unbilled_cash_variance`, `physical_leak_variance`, `variance_tolerance_liters` (all Float) | FK `fuel_tanks.id` |
| `tanker_deliveries` | Tanker unloadings | `tank_id` (FK), `delivery_date` (Date), `invoice_number` (Str100), `quantity_liters` (Float), `density`, `procurement_rate` (Float), `supplier_name`, `payment_mode` (`PaymentMode`) | FK `fuel_tanks.id` |
| `tank_transfers` | Inter-tank transfers | `transfer_date` (Date), `source_tank_id` (FK), `destination_tank_id` (FK), `quantity_liters` (Float), `reason` (Str150) | FKs `fuel_tanks.id` |
| `purchase_indents` | OMC tanker orders | `indent_number` (Str50, UQ), `omc_company` (`OMCCompany`), `terminal_name`, `fuel_type`, `ordered_liters`, `tank_truck_number`, `expected_delivery_date`, `actual_delivery_date`, `status` (`IndentStatus`), `decanted_tank_id` (FK), `density_at_15c`, `procurement_cost_per_liter`, `total_invoice_amount`, `invoice_number`, `payment_mode`, `bank_account_uuid` | FK `fuel_tanks.id` |
| `stock_variances` | Daily dip variance state | `tank_id` (FK), `variance_date` (Date), `opening_stock`, `book_stock`, `deliveries_received`, `meter_sales`, `testing_qty`, `physical_dip`, `variance_liters`, `variance_percent`, `status`, `threshold_percent` | FK `fuel_tanks.id`; UQ `(pump_id, tank_id, variance_date)` |
| `fuel_dispensers` | Forecourt MPDs | `name` (Str100), `status` (`NozzleStatus`) | Has many `nozzles` |
| `nozzles` | Pump nozzles | `dispenser_id` (FK), `tank_id` (FK, SET NULL), `name` (Str100), `fuel_type`, `last_reading` (Float), `meter_capacity` (Float, default 1M), `status` (`NozzleStatus`) | FKs `fuel_dispensers.id`, `fuel_tanks.id`; has many `readings` |
| `nozzle_readings` | Meter readings | `nozzle_id` (FK), `shift_id` (FK, SET NULL), `reading_date` (Date), `opening_time`, `closing_time` (Time), `opening_reading`, `closing_reading`, `sales`, `total_sales`, `interim_6am_reading`, `testing_liters` (Float), `return_testing_to_storage`, `is_rollover`, `is_meter_replaced` (Bool), `sales_amount` (Num 10,2) | FKs `nozzles.id`, `shifts.id` |
| `price_schedules` | Fuel rate history | `fuel_type` (`FuelType`), `rate` (Num 10,2), `effective_from` (DateTime TZ), `is_applied` (Bool) | Indexed `effective_from` |
| `bank_accounts` | Station bank/OD accounts | `account_name`, `bank_name` (Str100), `account_number` (Str50, nullable), `ifsc_code`, `account_type`, `opening_balance`, `current_balance` (Num 12,2) | Has many `transactions` |
| `bank_transactions` | Bank passbook entries | `bank_account_id` (FK, SET NULL), `transaction_type` (Str30), `amount` (Num 12,2), `transaction_date` (Date), `reference_number` (Str100), `remarks` | FK `bank_accounts.id` |
| `upi_accounts` | Named UPI handles | `name` (Str100), `provider` (Str40), `upi_id` (Str120), `bank_account_id` (FK, CASCADE) | FK `bank_accounts.id` |
| `incomes` | Cash/Bank Income, Expense, Deposit | `kind` (`IncomeKind`), `income_date` (Date), `description` (Str300), `amount` (Num 12,2), `category` (Str100), `payment_mode`, `bank_account_id` (FK), `fuel_type`, `quantity_liters`, `rate_per_liter`, `is_sale`, `is_amount_mismatch`, `items` (JSON), `customer_id` (FK), `employee_id` (FK) | FKs `bank_accounts.id`, `customers.id`, `employees.id` |
| `recurring_expenses` | Scheduled bills | `title` (Str200), `category`, `amount` (Num 12,2), `frequency`, `due_day`, `payment_mode`, `bank_account_uuid`, `next_due_date`, `last_posted_date` | Auto-posted to `incomes` |
| `daily_cash_sheets` | Register note counts | `sheet_date` (Date), `notes_500`..`notes_10` (Int), `cash_sent_home`, `prev_deposit`, `ledger_interest` (Num 12,2), `notes` | UQ `(pump_id, sheet_date)` |
| `day_closings` | Daily lock & reconciliation | `closing_date` (Date), `status` (`DRAFT`/`CLOSED`/`LOCKED`), `gross_meter_sales`, `cash_sales`, `upi_sales`, `card_sales`, `bank_sales`, `credit_sales`, `total_voucher_sales`, `cash_expenses`, `opening_float`, `physical_cash_counted`, `cash_to_next_day`, `expected_cash`, `variance`, `cash_deposited_to_bank`, `notes_500`..`notes_10`, `coins`, `warnings` (JSON), `closed_by_user_id` (FK), `closed_at`, `nozzle_snapshot` (JSON), `settlement_bank_account_uuid`, `synced_bank_txn_ids` (JSON) | FK `users.id`; UQ `(pump_id, closing_date)` |
| `shifts` | Attendant shifts | `employee_id` (FK), `start_time`, `end_time`, `opening_cash`, `closing_cash_reported`, `total_sales_amount`, `cash_reconciled`, `variance` | FK `employees.id`; has many `nozzle_readings` |
| `shift_settlements` | 8 PM pooled settlement | `settlement_date`, `shift_label`, `attendant_names`, `responsible_employee_id` (FK), `opening_float`, `gross_meter_sales`, `credit_sales_total`, `upi_total`, `card_edc_total`, `omc_fleet_card_total`, `expenses_cash_total`, `cash_handed_to_next_shift`, `expected_cash_in_hand`, `actual_cash_counted`, `variance`, `mdr_fee_percent`, `digital_settlement_status`, `notes_500`..`notes_10`, `coins_amount`, `charge_shortage_to_staff`, `nozzle_lines` (JSON) | FK `employees.id` |
| `shift_handovers` | Staff-to-staff handover | `handover_date`, `outgoing_employee_id` (FK), `incoming_employee_id` (FK), `cash_expected`, `cash_handed_over`, `variance`, `meter_snapshot` (JSON), `outgoing_confirmed`, `incoming_confirmed`, `shortage_posted` | FKs `employees.id` |
| `employees` | Staff roster | `full_name`, `phone`, `email`, `role`, `base_salary` (Num 12,2), `commission_rate_per_liter` (Num 10,4), `is_active` | Referenced by shifts, attendance, staff ledger |
| `employee_attendance` | Daily attendance | `employee_id` (FK), `attendance_date` (Date), `status`, `overtime_hours`, `shift_id` (FK) | UQ `(pump_id, employee_id, attendance_date)` |
| `staff_ledger_entries` | Advances & shortages | `employee_id` (FK), `entry_date`, `entry_type`, `amount`, `signed_amount`, `reference_type`, `reference_id` | FK `employees.id` |
| `shift_timetables` | Weekly schedule | `employee_id` (FK), `day_of_week`, `start_time`, `end_time` | FK `employees.id` *(not PumpScoped)* |
| `pump_settings` | Key-value config | `setting_key` (Str100), `setting_value` (JSON) | UQ `(pump_id, setting_key)` (stores `fuel_commission_rates`, branding, etc.) |
| `audit_logs` | Audit trail | `pump_id` (FK, nullable), `actor_id` (FK `users.id`), `action` (Str100), `target_table`, `target_id`, `changes_json` (Text) | Records before/after JSON diffs |
| `nps_ratings` | Customer feedback | `voucher_id` (FK, SET NULL), `customer_phone`, `rating` (Int), `feedback`, `token` (Str100, UQ) | Public rating link target |

### Critical Database Patterns
1. **Ledger Balance Consistency:** `customers.outstanding_balance` is only mutated inside `LedgerService.post` / `LedgerService.reverse_reference`, using `signed_amount(entry_type, amount)` (`OPENING_BALANCE`, `VOUCHER`, `DEBIT_ADJUSTMENT` = `+`; `PAYMENT`, `CREDIT_ADJUSTMENT` = `-`). `BalanceService` computes live balances from `LedgerEntry` and `Voucher` sums.
2. **Idempotent Bank Sync:** `BankAccountService.sync_from_entity` and `reverse_by_reference` use deterministic `reference_number` prefixes (`VCH-`, `PAY-`, `DEL-`, `IND-`, `INC-`, `DAY-CLOSE-`) so edits/deletions/reopens reverse prior bank balance effects cleanly without double-counting.
3. **Concurrency Safety on Settlements:** `VoucherPaymentService.allocate_payment` locks target voucher rows with `.with_for_update()`.

---

## 6. API DOCUMENTATION

All API routes (except `/`, `/health`, and static `/storage`) are mounted under `/api/v1` in `backend/app/main.py`. Protected routes require `Authorization: Bearer <token>` and `X-Pump-UUID: <uuid>`.

> **Auth Legend:** `Public` = no JWT; `User` = `get_current_user`; `Manager+` = `ADMIN` or `MANAGER` (router or endpoint level); `Admin` = `ADMIN` only.

| Prefix / File | Endpoints & Methods | Auth | Request / Response Highlights & Errors |
|---|---|---|---|
| `/` & `/health` (`main.py`) | `GET /`, `GET /health` | Public | Root metadata + `{"status": "healthy"}` |
| `/auth` (`auth.py`) | `POST /login`, `GET /me`, `POST /change-password` (`204`) | `Public` (login), `User` | `LoginRequest` → `TokenResponse`; `401` invalid creds; `400` `InvalidPasswordError` |
| `/pumps` (`pump.py`) | `GET ""`, `GET /{pump_uuid}`, `GET /users/{user_uuid}/access`, `PUT /users/{user_uuid}/access` | `User` / `Admin` (access) | Returns `list[PumpResponse]`; `403` `PumpAccessDeniedError`, `404` |
| `/users` (`user.py`) | `POST ""` (`201`), `GET ""`, `GET /{user_uuid}`, `PUT /{user_uuid}`, `DELETE /{user_uuid}` (`204`) | `Admin` | `UserCreate`/`UserUpdate` → `UserResponse`; `409` duplicate, `400` `SoleAdminConstraintError` |
| `/dashboard` (`modules/dashboard/router.py`) | `GET ""` | `User` | `DashboardResponse` (KPIs, recent vouchers, fuel distribution) |
| `/vouchers` (`voucher.py`) | `POST ""` (`201`), `GET ""`, `GET /{uuid}`, `PUT /{uuid}`, `POST /{uuid}/verify`, `POST /{uuid}/reject`, `DELETE /{uuid}` (`204`), `POST /{uuid}/settle` | `User` (create/edit/list), `Manager+` (verify/reject/del/settle) | `VoucherCreate` (`abs(qty*rate - total) <= 1.00`), `VoucherListResponse`; `403` operator back-dating >1 day, `409` `DuplicateInvoiceError` |
| `/vouchers` (`smart_voucher.py`) | `POST /suggest`, `POST /bulk-approve-ocr` | `User` | `VoucherSuggestRequest` → `VoucherSuggestionResponse`; batch approves OCR items |
| `/uploads` (`upload.py`) | `POST ""` (`201`), `POST /batch` (`201`, 1..30 files) | `User` (router) | Multipart image(s) → `ReviewResponse`; `502` `OCRException`, `400` |
| `/vision` (`vision.py`) | `POST /ocr` | `User` (router) | Query `image_path` → `OCRResult` |
| `/customers` (`customer.py`) | `POST ""` (`201`), `GET ""`, `GET /search/autocomplete`, `GET /risk-scores`, `GET /duplicates`, `POST /merge`, `GET /{uuid}/outstanding`, `GET /{uuid}`, `PUT /{uuid}`, `DELETE /{uuid}` (`204`), `POST /whatsapp-digest`, `GET /whatsapp-overdue-reminders` | `User` (router) + role checks | `CustomerCreate` → `CustomerResponse`; `409` duplicate code/phone/GST |
| `/customers` (`ledger.py`) | `GET /{uuid}/ledger`, `GET /{uuid}/grouped`, `POST /{uuid}/ledger/adjustments` (`201`) | `Manager+` | `LedgerListResponse`, `LedgerGroupedResponse` |
| `/vehicles` (`vehicle.py`) | `POST ""` (`201`), `GET ""`, `GET /{uuid}/ledger`, `GET /{uuid}`, `PUT /{uuid}`, `DELETE /{uuid}` (`204`) | `User` | `VehicleCreate` → `VehicleResponse`; `VehicleLedgerResponse` |
| `/payments` (`payment.py`) | `POST ""` (`201`), `POST /allocate-fifo` (`201`), `POST /allocate` (`201`), `GET ""`, `GET /{uuid}`, `DELETE /{uuid}` (`204`) | `Manager+` | `PaymentCreate` / `PaymentFifoAllocateRequest` → `PaymentResponse`; `400` `SettlementError` |
| `/tanks` (`fuel_tank.py`) | `POST ""`, `GET ""`, `PUT /{uuid}`, `DELETE /{uuid}`, `GET /dips`, `POST /{uuid}/dips`, `POST /deliveries`, `GET /deliveries`, `DELETE /deliveries/{uuid}`, `POST /transfers`, `GET /transfers`, `DELETE /transfers/{uuid}`, `GET /margin-analytics`, `POST /omc-ocr-autopilot` | `User` (reads), `Manager+` (writes) | Tank CRUD, dips, deliveries, transfers; `400` `CAPACITY_WARNING` |
| `/fuel-tanks` (`forecast.py`) | `GET /forecast` | `User` | `list[FuelTankForecastResponse]` |
| `/nozzles` (`nozzle.py`) | `POST /dispensers`, `GET /dispensers`, `PUT /dispensers/{uuid}`, `DELETE /dispensers/{uuid}`, `POST /dispensers/{uuid}/nozzles`, `PUT /{nozzle_uuid}`, `DELETE /{nozzle_uuid}`, `GET /readings/bulk-form`, `POST /readings/bulk`, `GET /readings` | `User` (reads), `Manager+` (writes) | Dispenser/nozzle CRUD & bulk daily meter readings |
| `/price-schedules` (`price_schedule.py`) | `POST ""`, `GET ""`, `GET /active-rate`, `POST /sync`, `GET /6am-alert`, `POST /schedule-6am`, `DELETE /{uuid}` | `User` (reads), `Manager+` (writes) | Scheduled rates, GoodReturns scraper sync, 6 AM split alerts |
| `/purchase-indents` (`purchase_indent.py`) | `POST ""`, `GET ""`, `PUT /{uuid}/status`, `DELETE /{uuid}` | `Manager+` | OMC indents (`INDENTED` → `DELIVERED`) |
| `/stock-variances` (`stock_variance.py`) | `GET /daily`, `POST /dips`, `GET /alerts`, `GET /tanks/{uuid}/trend` | `User` / `Manager+` (`POST /dips`) | Book vs. dip variance & consecutive-day leak alerts |
| `/income` (`income.py`) | `POST ""`, `GET ""`, `GET /summary`, `GET /categories`, `PUT /{uuid}`, `DELETE /{uuid}`, `GET /cash-sheet`, `POST /cash-sheet` | `Manager+` | Income/Expense/Deposit register & `DailyCashSheet` |
| `/recurring-expenses` (`recurring_expense.py`) | `GET ""`, `GET /due`, `POST ""`, `PATCH /{uuid}`, `DELETE /{uuid}`, `POST /{uuid}/post`, `POST /post-all-due` | `Manager+` | Recurring utility/rent templates & posting |
| `/bank-accounts` (`bank_account.py`) | `GET ""`, `GET /summary`, `POST ""`, `PATCH /{uuid}`, `DELETE /{uuid}`, `POST /deposit-cash`, `POST /withdraw-cash`, `POST /transfer`, `POST /{uuid}/reconcile`, `GET /transactions`, `DELETE /transactions/{txn_uuid}`, `POST /match-day-closing`, `GET /upi`, `GET /upi-summary`, `POST /upi`, `PATCH /upi/{upi_uuid}`, `DELETE /upi/{upi_uuid}` | `Manager+` (`User` for `GET /upi*`) | Bank & UPI account management, transfers, CSV reconcile |
| `/day-closings` (`day_closing.py`) | `GET /draft`, `POST ""` (`201`), `GET ""`, `GET /{uuid}`, `POST /{uuid}/reopen` (`Admin`) | `Manager+` / `Admin` (reopen) | Day closing draft, lock, and admin reopen |
| `/shifts` (`shift.py`) | `POST /start`, `GET /active`, `GET ""`, `POST /end`, `GET /attendants`, `GET/POST/PUT/DELETE /timetables`, `GET /settlements/defaults`, `GET/POST /settlements`, `POST /settlements/{uuid}/settle-digital`, `GET/POST /handovers`, `POST /handovers/{uuid}/confirm` | `Manager+` | Shift tracking, 8 PM settlement, and handovers |
| `/pipeline` (`pipeline.py`) | `GET /snapshot`, `GET /audit-5-point`, `GET /pre-lock-check`, `POST /auto-balance-cash`, `GET /books-health`, `POST /recalculate-balances`, `POST /fix-legacy`, `GET /pre-export-audit`, `GET /timeline`, `GET /check-duplicate` | `Manager+` | Unified daily snapshot, 5-point audit, pre-lock gate, self-heal tools |
| `/employees` (`employee.py`) | `GET/POST ""`, `PUT/DELETE /{uuid}`, `GET/POST /{uuid}/ledger`, `POST /{uuid}/pay-salary`, `GET /payroll/preview`, `POST /payroll/pay-all`, `POST /sync-from-users`, `GET/POST /attendance`, `POST /attendance/sync-from-shifts` | `Manager+` | Staff roster, attendance, advances, and payroll |
| `/reports` (`report.py`) | `GET /vouchers(+/export)`, `GET /customers(+/export)`, `GET /ledger/{uuid}(+/export)`, `GET /daily-sales(+/export)`, `GET /debtor-aging(+/export)`, `GET /gst-invoice/{uuid}`, `GET /pnl`, `GET /cash-flow` | `Manager+` | Financial reports & CSV downloads |
| `/analytics` (`aging.py`, `churn.py`, `margins.py`) | `GET /debtor-aging`, `GET /churn`, `GET /margins` | `Manager+` (`aging`, `margins`), `User` (`churn`) | Debtor aging buckets, customer churn, 30-day fuel margins |
| `/command-center` (`command_center.py`) | `GET ""` | `Manager+` | Owner executive summary (P&L, balance sheet, 14-day forecast) |
| `/tally` (`tally.py`) | `POST /preview`, `POST /export`, `POST /mark-synced`, `POST /import`, `POST /export-ledger-vouchers` | `Manager+` | Tally XML export/import |
| `/settings` (`setting.py`) | `GET /{key}`, `POST /{key}`, `GET /backup/download` (`Manager+`) | `User` / `Manager+` | Per-pump JSON settings & DB backup download |
| `/audit-logs` (`audit_log.py`) | `GET ""` | `Manager+` | Filterable audit log records |
| `/nps` (`nps.py`) | `POST /rate/{token}` (`Public`), `POST /generate`, `GET /analytics` | `Public` / `User` | Public feedback link submission & NPS analytics |

### Error Handling Format
FastAPI `AppException` subclasses are mapped in `backend/app/main.py`:
- `*NotFoundError` → HTTP `404`
- `*Duplicate*` or `DayClosedError` → HTTP `409`
- Other `AppException` → HTTP `400`
- Response payload: `{"detail": "<message>"}` with CORS headers attached explicitly on error responses.

---

## 7. FRONTEND DOCUMENTATION

### Routes & Pages (`frontend/src/routes/index.tsx`)
| Route | Component | Roles | Purpose |
|---|---|---|---|
| `/`, `/login` | `LoginPage` | Public | JWT authentication & station auto-selection |
| `/public/rate/:token` | `RatingPage` | Public | Customer NPS feedback submission |
| `/dashboard` | `RegisterPage` | `ADMIN`, `MANAGER` (redirects `OPERATOR` → `/dashboard/slips?tab=quick`) | Daily Register (Mobile Cards / Bound Book / Full Screen / Simple Form / Setup Checklist / 8 PM Lock & WhatsApp) |
| `/dashboard/slips` | `SlipsHubPage` | All | 3-tab hub: Scan Invoice (OCR), Quick Manual Slip, Stored Slips |
| `/dashboard/review` | `OCRReviewPage` | All | Single/batch OCR review & correction form |
| `/dashboard/customers` | `CustomersHubPage` | `ADMIN`, `MANAGER` | 3-tab hub: Customers & Dues, Vehicles, Payments Received |
| `/dashboard/customers/:customerUuid/ledger` | `CustomerLedgerPage` | `ADMIN`, `MANAGER` | Party running-balance ledger, adjustments, payments |
| `/statement/:customerUuid` | `CustomerStatementPrint` | `ADMIN`, `MANAGER` | Printable customer statement |
| `/dashboard/vehicles/:vehicleUuid/ledger` | `VehicleLedgerPage` | `ADMIN`, `MANAGER` | Vehicle-specific fuel & balance history |
| `/dashboard/inventory` | `InventoryPage` | `ADMIN`, `MANAGER` | 3-tab hub: Tanks & Stock, Tanker Deliveries, Prices & Nozzles |
| `/dashboard/money` | `MoneyProfitHubPage` | `ADMIN`, `MANAGER` | 3-tab hub: Cash & Bank Balances, Commission & Profit, All Reports |
| `/dashboard/settings` | `MoreToolsPage` | `ADMIN`, `MANAGER` (`users` tab `ADMIN` only) | 4-tab hub: Staff & Payroll, Tally Export, Activity Log, Users & Backup |
| Legacy routes (`/upload`, `/quick-entry`, `/pos`, `/vouchers`, `/day-closing`, `/shift-settlement`, `/bank-accounts`, `/reports`, `/staff`, `/tally`, `/audit`, `/users`, etc.) | `<Navigate ... replace />` | — | Cleanly redirected to the 5 core pages + `?tab=` query params |

### Key Shared Components & Design System
- **Layout (`AppLayout.tsx`, `Sidebar.tsx`, `Navbar.tsx`):** Responsive collapsible sidebar (mini-rail on desktop, slide-over drawer on mobile), sticky top navbar (`Menu | PumpLedger | हिं/EN | ? | Prefs`), and fixed mobile bottom dock with centered `+` Slips FAB.
- **Onboarding Wizard (`OnboardingTourWizard.tsx`):** First-time auto-launching spotlight + animated curved SVG arrow tour (`data-tour` anchors across every page and tab), bilingual EN/HI toggle, and `?` replay trigger.
- **Bilingual Translator (`LanguageContext.tsx`, `translations.ts`):** `MutationObserver` + `WeakMap` DOM text translation (`originalTextMap`, `lastTranslatedMap`) switching between English and Hindi/Hinglish (`data-no-translate="true"` opts out).
- **Theme & Preferences (`index.css`, `preferences.tsx`):** Design System 2.0 supporting Dark mode (warm asphalt `#0A0908` + ledger ink), Light mode (warm ivory `#faf6ee`), `easy-read`, `density-compact`, `sunlight-mode`, `focusMode`, `demoMode`, and 4-digit PIN lock (`PinLockOverlay.tsx`).

---

## 8. BACKEND DOCUMENTATION

### Core Service Interactions
- **`VoucherService` (`voucher_service.py`):** Creating/updating/deleting a voucher atomically coordinates:
  1. `DayClosingService.ensure_day_open(db, invoice_date)` (blocks edits on locked days unless reopened by Admin).
  2. Customer & Vehicle resolution/auto-creation.
  3. Tank stock deduction/restoration via `FuelTankService`.
  4. Bank account credit via `BankAccountService.sync_from_entity` (for `UPI`, `CARD`, `BANK`, or `SPLIT` digital amounts).
  5. Customer receivable debit via `LedgerService.post` (for `CREDIT` or `SPLIT` credit portion).
  6. `AuditLogService.log_action` & `NotificationService.send_credit_alert`.
- **OCR Pipeline (`upload_service.py` → `vision_service.py` → `ocr_parser.py` → `ocr_review_service.py`):**
  - `Upload` → `ImagePreprocessor` → `VisionService` (Gemini → Groq → OpenRouter fallback) → `OCRParser` → `StorageService` (Backblaze B2 / R2 / local disk) → `OCRReviewService` (validates line items, math tolerance `<= ₹2.00`, confidence threshold `>= 0.85`).
- **Day Closing & Profit (`day_closing_service.py`, `daily_pipeline_service.py`, `report_service.py`):**
  - `DayClosingService.save_closing` auto-posts `CASH-SUM-YYYYMMDD` when `auto_balance_cash=True`, computes drawer variance (`physical_cash_counted - expected_cash`), syncs UPI/Card/Bank deposits to `BankAccount`, syncs denominations to `DailyCashSheet`, and locks the day.
  - `ReportService.pnl_report` uses meter sales and `pump_settings["fuel_commission_rates"]` (`₹/L` margin) when configured, falling back to `avg_cost_per_liter` or `UNCONFIGURED`.

### Background Tasks & Startup Hooks
- No Celery/Redis worker queue is used.
- `FastAPI` `lifespan` runs `init_db()` on startup.
- Frontend uses `localStorage` offline queue (`offlineQueue.ts`) triggered by browser `"online"` events and `VitePWA` service worker auto-updates.

---

## 9. CONFIGURATION AND EXECUTION

### Dependencies
- **Backend:** Managed with `uv` (`backend/pyproject.toml`, `backend/uv.lock`) and mirrored in `backend/requirements.txt` for Render. Python `>=3.13`.
- **Frontend:** Managed with `npm` (`frontend/package.json`, `frontend/package-lock.json`). Node `>=18` (Docker uses `node:20-alpine`).

### Environment Variables (Names & Purpose Only — Never Expose Secrets)
- **Backend (`backend/.env`):**
  - `APP_NAME`, `APP_VERSION`, `DEBUG`, `HOST`, `PORT`
  - `DATABASE_URL` (PostgreSQL connection string; defaults to local Postgres in `config.py`)
  - `ALLOWED_ORIGINS` (comma-separated CORS origins)
  - `AI_PROVIDER` (`gemini`, `groq`, `openrouter`, `ollama`), `GEMINI_MODEL`, `GOOGLE_API_KEY`, `GROQ_API_KEY`, `GROQ_MODEL`, `OPENROUTER_API_KEY`, `OPENROUTER_MODEL`
  - `R2_ACCOUNT_ID` (also accepts Backblaze B2 S3 endpoint like `s3.eu-central-003.backblazeb2.com`), `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET_NAME`, `R2_PUBLIC_URL` (leave empty for private B2 presigned URLs)
  - `SECRET_KEY`, `ALGORITHM` (`HS256`), `ACCESS_TOKEN_EXPIRE_MINUTES` (`60`)
  - `DEFAULT_ADMIN_USERNAME`, `DEFAULT_ADMIN_PASSWORD`, `DEFAULT_ADMIN_FULL_NAME`
- **Frontend (`frontend/.env`):**
  - `VITE_API_BASE_URL` (deployed backend origin, e.g. `https://api.pumpledger.com`; omit in dev to use Vite `/api` proxy)
  - `VITE_LOCAL_API_PORT` (optional local backend port override for Vite dev proxy, default `8000`)

### Running Locally
```bash
# 1. Backend
cd backend
uv sync                     # or: pip install -r requirements.txt
.venv/bin/uvicorn app.main:app --reload --host 127.0.0.1 --port 8000

# 2. Frontend
cd frontend
npm install
npm run dev                 # opens http://localhost:5173
```

### Testing & Production Build
```bash
# Backend tests (94 tests)
cd backend && .venv/bin/pytest -q

# Frontend type-check, PWA build, and unit tests
cd frontend && npm run build && npm test -- --run

# Playwright E2E
cd frontend && npm run test:e2e
```

### Deployment
- **Render (`render.yaml`):** Deploys `pumpledger-backend` (`uvicorn app.main:app --host 0.0.0.0 --port $PORT`, health check `/health`) and `pumpledger-frontend` (`npm ci && npx vite build` → `dist`, SPA rewrite `/*` → `/index.html`).
- **Docker (`docker-compose.yml` / `./deploy.sh`):** Builds `backend/Dockerfile` (port `8000`) and `frontend/Dockerfile` (Nginx on port `8080`).

---

## 10. KNOWN ISSUES

### Confirmed Bugs in Existing Code
1. **`SmartVoucherService.suggest()` `NameError` (`backend/app/services/smart_voucher_service.py:295`):**
   ```python
   # Line 295 references undefined `payload` instead of `req`:
   proj = Decimal(str(resolved_customer.outstanding_balance or 0)) + Decimal(str(payload.total_amount or 0))
   ```
   Will crash with `NameError` whenever a customer has `credit_limit > 0`.
2. **`FuelTankService.omc_invoice_ocr_autopilot()` AttributeErrors (`backend/app/services/fuel_tank_service.py:737-746`):**
   - References `IndentStatus.ORDERED` and `IndentStatus.PENDING` (model uses `IndentStatus.INDENTED` / `DISPATCHED`), `PurchaseIndent.indent_date` (model has `expected_delivery_date`), and `matched_indent.quantity_liters` (model has `ordered_liters`).
3. **`OCRValidator.validate()` Type Mismatch (`backend/app/services/ocr_validator.py:22-39`):**
   - Assumes `result.quantity_liters` and `result.rate_per_liter` are non-`None` `Decimal`s, but `OCRParser.parse()` sets those top-level fields to `None` and populates `result.items`.
4. **Duplicate Route Definitions in `shift.py` (`backend/app/api/v1/routes/shift.py`):**
   - `/handovers` endpoints (`GET /handovers`, `POST /handovers`, `POST /handovers/{uuid}/confirm`) and helper functions are defined twice in the same file (lines 280–413 and 448–581).
5. **Unmounted Stub File (`backend/app/api/v1/routes/review.py`):**
   - Contains 5 lines referencing undefined `router` and `VoucherReview`.

### Security & Configuration Concerns
1. **Routes Missing Explicit `get_current_user` at Route Level vs. Router Level:** `main.py` mounts most routers with `dependencies=protected` or `manager_protected`, which enforces auth globally, **but** individual routes inside `customer.py`, `vehicle.py`, `day_closing.py`, `income.py`, `pipeline.py`, etc. mix `Auth: None` and `get_current_user` inconsistently—relying solely on `main.py` mount arguments.
2. **CORS Wildcard Regex (`backend/app/main.py:159`):** `allow_origin_regex=r"https?://.*"` with `allow_credentials=True` allows any HTTP/HTTPS origin in production.
3. **Unhandled 500 Response Leaks Exception String (`backend/app/main.py:123`):** Returns `f"Internal Server Error: {str(exc)}"` directly to clients.
4. **Hardcoded Default PIN (`frontend/src/lib/preferences.tsx:40`):** `pinCode` defaults to `"1234"` in `localStorage`.

### Technical Debt & Performance
1. **Alembic vs. `create_all()` Drift (`render.yaml:21-28`):** Production relies on `init_db.check_and_update_schema()` rather than `alembic upgrade head`.
2. **Large Monolithic Frontend Component (`RegisterPage.tsx`):** ~3,670 lines handling bound-book rendering, mobile cards, structured entry form, fullscreen scaling, nozzle calculations, cash denominations, and day closing in one file.
3. **Decimal Serialization Gotcha:** FastAPI serializes SQLAlchemy `Numeric` / `Decimal` fields as JSON strings; unguarded `.toFixed(...)` calls in frontend components crash unless wrapped with `Number(val ?? 0)`.

---

## 11. IMPROVEMENT OPPORTUNITIES

1. **Immediate Bug Fixes (P0):**
   - Fix `payload.total_amount` → `req.total_amount` in `smart_voucher_service.py:295`.
   - Fix `omc_invoice_ocr_autopilot` enum/field names in `fuel_tank_service.py:737-746`.
   - Deduplicate `/handovers` routes in `shift.py` and remove dead `review.py` stub.
   - Tighten `CORSMiddleware` (`allow_origin_regex`) and hide raw `str(exc)` when `DEBUG=False`.
2. **Modularize `RegisterPage.tsx` (P1):**
   - Extract `BoundRegisterBook`, `MobileRegisterCards`, `RegisterSimpleForm`, `StationSetupChecklist`, and `RegisterFullscreenOverlay` into separate components under `frontend/src/features/income/components/` while sharing a single custom hook (`useRegisterState`).
3. **High-ROI Product Enhancements (P2):**
   - **Credit Limit Warning Badge** inside `RegisterPage.tsx` customer autocomplete dropdown when `outstanding_balance >= credit_limit`.
   - **Tank Dip Leakage Alert** included automatically in the 8 PM WhatsApp owner summary.
   - **Register Photo Proof on Day Closing** using Backblaze B2 (`StorageService`) to attach a photo of the cash bundle or signed physical book.
   - **Offline Queue Support for `RegisterPage`** extending `offlineQueue.ts` to queue inline slips/expenses and nozzle readings when forecourt Wi-Fi drops.
4. **Database & Deployment Hygiene (P3):**
   - Run `alembic stamp head` on production Neon DB once verified in sync, then re-enable `alembic upgrade head` cleanly.

---

## 12. IMPORTANT DEVELOPMENT RULES

These rules are defined in `AGENTS.md`, `GEMINI.md`, and `.agents/rules/graphify.md` and **must be followed by every AI agent**:
1. **Do NOT Commit Without User Permission:** Never run `git commit` or `git push` unless explicitly instructed. Use **Conventional Commits** (`feat:`, `fix:`, `refactor:`, `docs:`, etc.) when permitted.
2. **Never Hardcode Secrets:** Never commit API keys, DB credentials, or JWT secrets.
3. **Read Before Modifying & Extend Existing Modules:** Always read existing services/components before editing; never duplicate business logic (especially `DayClosingService`, `DailyPipelineService`, `LedgerService`, and `BankAccountService`).
4. **Core Invariants to Keep Intact:**
   - **OCR Pipeline:** `Upload → Validation → OCR → Customer Matching → Ledger → Confidence Score` (low confidence `< 0.85` requires manual verification).
   - **Multi-Pump Scoping:** Every station-scoped query must flow through `PumpScopingMiddleware` + `PumpScopedMixin`; never bypass `active_pump_id` scoping.
   - **Ledger Integrity:** Never mutate `customers.outstanding_balance` directly—always post/reverse via `LedgerService`.
   - **Decimal Safety in Frontend:** Always coerce numeric API fields with `Number(x ?? 0)` before `.toFixed(...)`.
   - **Day Lock Guard:** Always call `DayClosingService.ensure_day_open(db, target_date)` before mutating vouchers, readings, cash sheets, or incomes on a given date.
5. **Graphify Usage:** `graphify-out/graph.json` exists; use `graphify query` / `graphify path` / `graphify explain` for architecture questions before raw grep, and only run `graphify update .` after major structural changes.
6. **Risky Files / Operations:**
   - `backend/app/database/init_db.py` & `render.yaml` (runs against live Neon DB on startup).
   - `backend/app/services/ledger_service.py` & `voucher_payment_service.py` (financial balances & FIFO allocations).
   - `backend/app/database/scoping.py` (global ORM `SELECT` filter & `before_flush` hook).

---

## 13. HANDOVER INSTRUCTIONS

### Orientation for a New AI Agent
Think of **PumpLedgerAI** as a petrol-station operating system built around **one daily hub (`RegisterPage.tsx`)** backed by a **strictly multi-tenant FastAPI + SQLAlchemy backend (`PumpScopingMiddleware` + `LedgerService` + `BankAccountService`)**. Everything in the app—handwritten OCR slips, nozzle meter readings, tank stock, UPI collections, expenses, and cash notes—converges into a single daily reconciliation pipeline (`DailyPipelineService` + `DayClosingService`).

### Recommended Starting Point & First Tasks
1. **Verify Environment & Baseline Tests:**
   - Run `cd backend && .venv/bin/pytest -q` (expect 94 passed).
   - Run `cd frontend && npm run build && npm test -- --run` (expect clean build + 4 Vitest files / 8 tests passed).
2. **Fix the 3 Confirmed Backend Bugs First:**
   - `backend/app/services/smart_voucher_service.py:295` (`payload.total_amount` → `req.total_amount`).
   - `backend/app/services/fuel_tank_service.py:737-746` (`IndentStatus.INDENTED` / `DISPATCHED`, `expected_delivery_date`, `ordered_liters`).
   - `backend/app/api/v1/routes/shift.py` (remove duplicate `/handovers` block) and remove/wire `review.py`.
3. **Add Regression Tests** for those 3 fixes in `backend/tests/`.
4. **Coordinate Git Commit (Only With User Approval):** Note that the working tree currently contains recent UI/register improvements awaiting user sign-off to commit.

### Assumptions & Areas Requiring Verification
- **Production DB State:** Production Neon DB schema alignment with `alembic/versions/` has not been verified from this local workspace (`render.yaml` notes `alembic_version` is stale at `44e5dce5cfe0`).
- **External Integrations:** Live Google Gemini / Groq / OpenRouter OCR, Backblaze B2 presigned URLs, and GoodReturns rate scraping require runtime credentials and network access not exercised in offline unit tests.
- **Playwright E2E Suite (`frontend/e2e/`):** Configured via `playwright.config.ts`, but not executed during this static documentation audit.
