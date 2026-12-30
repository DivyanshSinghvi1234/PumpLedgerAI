import { lazy, Suspense } from "react";
import { createBrowserRouter, Navigate } from "react-router-dom";

import AppLayout from "../layouts/AppLayout";
import AppErrorPage from "../components/common/AppErrorPage";
import LoadingState from "../components/common/LoadingState";

const lazyWithRetry = (componentImport: () => Promise<any>) =>
  lazy(async () => {
    const pageRefreshed = sessionStorage.getItem("chunk_retry_refreshed");
    try {
      const component = await componentImport();
      sessionStorage.removeItem("chunk_retry_refreshed");
      return component;
    } catch (error) {
      if (!pageRefreshed) {
        sessionStorage.setItem("chunk_retry_refreshed", "true");
        window.location.reload();
      }
      throw error;
    }
  });

const LoginPage = lazyWithRetry(() => import("../features/auth/LoginPage"));

// Core persisted pages
const DealerDashboardPage = lazyWithRetry(
  () => import("../features/dashboard/DealerDashboardPage")
);
const RegisterPage = lazyWithRetry(
  () => import("../features/income/RegisterPage")
);
const SlipsHubPage = lazyWithRetry(
  () => import("../features/slips/SlipsHubPage")
);
const PetroDashboardHubPage = lazyWithRetry(
  () => import("../features/dashboard/PetroDashboardHubPage")
);
const ShiftSettlementPage = lazyWithRetry(
  () => import("../features/shifts/ShiftSettlementPage")
);
const DayClosingHubPage = lazyWithRetry(
  () => import("../features/day-closing/DayClosingHubPage")
);
const CommandCenterPage = lazyWithRetry(
  () => import("../features/command-center/CommandCenterPage")
);
const ForecourtPOSPage = lazyWithRetry(
  () => import("../features/vouchers/ForecourtPOSPage")
);
const OCRReviewPage = lazyWithRetry(() => import("../features/review/OCRReviewPage"));
const CustomersHubPage = lazyWithRetry(
  () => import("../features/customers/CustomersHubPage")
);
const InventoryPage = lazyWithRetry(() => import("../features/inventory/InventoryPage"));
const MoneyProfitHubPage = lazyWithRetry(
  () => import("../features/money/MoneyProfitHubPage")
);
const MoreToolsPage = lazyWithRetry(() => import("../features/settings/MoreToolsPage"));
const StaffPayrollPage = lazyWithRetry(() => import("../features/staff/StaffPayrollPage"));
const StaffDetailPage = lazyWithRetry(() => import("../features/staff/StaffDetailPage"));
const ReportsPage = lazyWithRetry(() => import("../features/reports/ReportsPage"));

// Detail & print views linked from within the 5 core pages
const CustomerLedgerPage = lazyWithRetry(
  () => import("../features/ledger/CustomerLedgerPage")
);
const CustomerStatementPrint = lazyWithRetry(
  () => import("../features/ledger/CustomerStatementPrint")
);
const VehicleLedgerPage = lazyWithRetry(
  () => import("../features/vehicles/VehicleLedgerPage")
);

const AccessDeniedPage = lazyWithRetry(
  () => import("../components/auth/AccessDeniedPage")
);
const ProtectedRoute = lazyWithRetry(
  () => import("../components/auth/ProtectedRoute")
);
const RatingPage = lazyWithRetry(() => import("../components/public/RatingPage"));
const PublicLuckyDrawPage = lazyWithRetry(
  () => import("../features/lucky-draw/PublicLuckyDrawPage")
);
const DrawEntryPage = lazyWithRetry(
  () => import("../features/lucky-draw/DrawEntryPage")
);
const LuckyDrawAdminPage = lazyWithRetry(
  () => import("../features/lucky-draw/LuckyDrawAdminPage")
);

const SuspenseWrapper = ({ children }: { children: React.ReactNode }) => (
  <Suspense fallback={<LoadingState />}>{children}</Suspense>
);

const router = createBrowserRouter([
  {
    path: "/",
    element: (
      <SuspenseWrapper>
        <LoginPage />
      </SuspenseWrapper>
    ),
    errorElement: <AppErrorPage />,
  },
  {
    path: "/login",
    element: (
      <SuspenseWrapper>
        <LoginPage />
      </SuspenseWrapper>
    ),
    errorElement: <AppErrorPage />,
  },
  {
    path: "/dashboard",
    element: <AppLayout />,
    errorElement: <AppErrorPage />,
    children: [
      /* ─── 1. Dealer App Dashboard (Home), Register & 2. Slips / OCR (Open to all roles) ─── */
      {
        index: true,
        element: (
          <SuspenseWrapper>
            <DealerDashboardPage />
          </SuspenseWrapper>
        ),
      },
      /* Legacy /dashboard/dealer/* bookmarks redirected cleanly to real persisted pages */
      { path: "dealer/sales", element: <Navigate to="/dashboard/register" replace /> },
      { path: "dealer/purchase", element: <Navigate to="/dashboard/inventory?tab=deliveries" replace /> },
      { path: "dealer/inventory", element: <Navigate to="/dashboard/inventory" replace /> },
      { path: "dealer/customers", element: <Navigate to="/dashboard/customers" replace /> },
      { path: "dealer/expenses", element: <Navigate to="/dashboard/money" replace /> },
      { path: "dealer/reports", element: <Navigate to="/dashboard/reports" replace /> },
      { path: "dealer/request", element: <Navigate to="/dashboard/slips" replace /> },
      { path: "dealer/settings", element: <Navigate to="/dashboard/settings" replace /> },
      {
        path: "register",
        element: (
          <SuspenseWrapper>
            <RegisterPage />
          </SuspenseWrapper>
        ),
      },
      {
        path: "slips",
        element: (
          <SuspenseWrapper>
            <SlipsHubPage />
          </SuspenseWrapper>
        ),
      },
      { path: "quick-slip", element: <Navigate to="/dashboard/slips?tab=quick" replace /> },
      {
        path: "review",
        element: (
          <SuspenseWrapper>
            <OCRReviewPage />
          </SuspenseWrapper>
        ),
      },
      {
        path: "staff/:employeeUuid",
        element: (
          <SuspenseWrapper>
            <StaffDetailPage />
          </SuspenseWrapper>
        ),
      },
      {
        path: "access-denied",
        element: (
          <SuspenseWrapper>
            <AccessDeniedPage />
          </SuspenseWrapper>
        ),
      },

      /* ─── Legacy slip paths & Forecourt POS ─── */
      { path: "upload", element: <Navigate to="/dashboard/slips" replace /> },
      { path: "quick-entry", element: <Navigate to="/dashboard/slips?tab=quick" replace /> },
      {
        path: "pos",
        element: (
          <SuspenseWrapper>
            <ForecourtPOSPage />
          </SuspenseWrapper>
        ),
      },
      { path: "vouchers", element: <Navigate to="/dashboard/slips?tab=list" replace /> },

      /* ─── 3. Customers & Vehicles, 4. Inventory, 5. Money & Profit, Settings (Manager + Admin) ─── */
      {
        element: <ProtectedRoute allowedRoles={["ADMIN", "MANAGER"]} />,
        children: [
          {
            path: "business",
            element: (
              <SuspenseWrapper>
                <PetroDashboardHubPage />
              </SuspenseWrapper>
            ),
          },
          {
            path: "command-center",
            element: (
              <SuspenseWrapper>
                <CommandCenterPage />
              </SuspenseWrapper>
            ),
          },
          { path: "hyper-shift", element: <Navigate to="/dashboard/shift-settlement" replace /> },
          {
            path: "day-closing",
            element: (
              <SuspenseWrapper>
                <DayClosingHubPage />
              </SuspenseWrapper>
            ),
          },
          { path: "close-day", element: <Navigate to="/dashboard/day-closing" replace /> },
          {
            path: "shift-settlement",
            element: (
              <SuspenseWrapper>
                <ShiftSettlementPage />
              </SuspenseWrapper>
            ),
          },
          {
            path: "customers",
            element: (
              <SuspenseWrapper>
                <CustomersHubPage />
              </SuspenseWrapper>
            ),
          },
          {
            path: "customers/:customerUuid/ledger",
            element: (
              <SuspenseWrapper>
                <CustomerLedgerPage />
              </SuspenseWrapper>
            ),
          },
          {
            path: "vehicles/:vehicleUuid/ledger",
            element: (
              <SuspenseWrapper>
                <VehicleLedgerPage />
              </SuspenseWrapper>
            ),
          },
          {
            path: "inventory",
            element: (
              <SuspenseWrapper>
                <InventoryPage />
              </SuspenseWrapper>
            ),
          },
          {
            path: "money",
            element: (
              <SuspenseWrapper>
                <MoneyProfitHubPage />
              </SuspenseWrapper>
            ),
          },
          {
            path: "settings",
            element: (
              <SuspenseWrapper>
                <MoreToolsPage />
              </SuspenseWrapper>
            ),
          },
          { path: "register-sheet", element: <Navigate to="/dashboard/register" replace /> },

          /* ─── Legacy overlapping routes redirected cleanly ─── */
          { path: "income", element: <Navigate to="/dashboard/register" replace /> },
          { path: "vehicles", element: <Navigate to="/dashboard/customers?tab=vehicles" replace /> },
          { path: "payments", element: <Navigate to="/dashboard/customers?tab=payments" replace /> },
          { path: "bank-accounts", element: <Navigate to="/dashboard/money" replace /> },
          {
            path: "reports",
            element: (
              <SuspenseWrapper>
                <ReportsPage />
              </SuspenseWrapper>
            ),
          },
          { path: "forecourt-twin", element: <Navigate to="/dashboard/inventory" replace /> },
          {
            path: "staff",
            element: (
              <SuspenseWrapper>
                <StaffPayrollPage />
              </SuspenseWrapper>
            ),
          },
          {
            path: "lucky-draw",
            element: (
              <SuspenseWrapper>
                <LuckyDrawAdminPage />
              </SuspenseWrapper>
            ),
          },
          { path: "tally", element: <Navigate to="/dashboard/settings?tab=tally" replace /> },
          { path: "audit", element: <Navigate to="/dashboard/settings?tab=audit" replace /> },
        ],
      },

      /* ─── Admin only ─── */
      {
        element: <ProtectedRoute allowedRoles={["ADMIN"]} />,
        children: [
          { path: "users", element: <Navigate to="/dashboard/settings?tab=users" replace /> },
        ],
      },

      {
        path: "*",
        element: (
          <div style={{ padding: 16 }}>
            <h2 style={{ margin: 0 }}>Page not found</h2>
            <p style={{ marginTop: 8, color: "rgba(0,0,0,.7)" }}>
              The page you requested doesn't exist.
            </p>
          </div>
        ),
      },
    ],
  },
  {
    path: "/statement/:customerUuid",
    element: <ProtectedRoute allowedRoles={["ADMIN", "MANAGER"]} />,
    children: [
      {
        path: "",
        element: (
          <SuspenseWrapper>
            <CustomerStatementPrint />
          </SuspenseWrapper>
        ),
      },
    ],
  },
  {
    path: "/public/rate/:token",
    element: (
      <SuspenseWrapper>
        <RatingPage />
      </SuspenseWrapper>
    ),
    errorElement: <AppErrorPage />,
  },
  {
    path: "/public/draw",
    element: (
      <SuspenseWrapper>
        <PublicLuckyDrawPage />
      </SuspenseWrapper>
    ),
    errorElement: <AppErrorPage />,
  },
  {
    path: "/public/draw/:slug",
    element: (
      <SuspenseWrapper>
        <PublicLuckyDrawPage />
      </SuspenseWrapper>
    ),
    errorElement: <AppErrorPage />,
  },
  {
    path: "/draw-entry",
    element: (
      <SuspenseWrapper>
        <DrawEntryPage />
      </SuspenseWrapper>
    ),
    errorElement: <AppErrorPage />,
  },
  {
    path: "*",
    element: <AppErrorPage />,
  },
]);

export default router;
