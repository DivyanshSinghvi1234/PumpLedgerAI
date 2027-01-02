import React from "react";
import ReactDOM from "react-dom/client";
import { RouterProvider } from "react-router-dom";
import { QueryClientProvider } from "@tanstack/react-query";
import { ThemeProvider } from "@/components/theme/ThemeProvider";
import { LanguageProvider } from "@/i18n/LanguageContext";
import { PreferencesProvider } from "@/lib/preferences";
import { Toaster } from "@/components/ui/sonner";

import router from "./routes";
import { queryClient } from "./lib/queryClient";
import "./index.css";

// Auto-check and reload once when a deployed Service Worker replaces an older one on mobile/PWA.
if ("serviceWorker" in navigator) {
  const hadController = Boolean(navigator.serviceWorker.controller);
  let reloaded = false;
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (hadController && !reloaded) {
      reloaded = true;
      window.location.reload();
    }
  });

  const checkForUpdate = () => {
    navigator.serviceWorker
      .getRegistration()
      .then((reg) => reg?.update())
      .catch(() => {});
  };

  // Check whenever the user switches back to the app/tab and periodically while open.
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") checkForUpdate();
  });
  window.addEventListener("pageshow", checkForUpdate);
  window.setInterval(checkForUpdate, 10 * 60 * 1000);
}

// Prevent mouse-wheel scrolling from silently changing focused number inputs (₹ amounts, litres, rates).
document.addEventListener(
  "wheel",
  () => {
    const el = document.activeElement;
    if (el instanceof HTMLInputElement && el.type === "number") {
      el.blur();
    }
  },
  { passive: true }
);

// Block scientific notation and sign characters (e, E, +, -) in non-negative number inputs.
document.addEventListener("keydown", (e) => {
  const el = e.target;
  if (!(el instanceof HTMLInputElement) || el.type !== "number") return;
  const minVal = el.min === "" ? null : Number(el.min);
  const allowNegative = minVal !== null && !Number.isNaN(minVal) && minVal < 0;
  if (e.key === "e" || e.key === "E" || e.key === "+" || (!allowNegative && e.key === "-")) {
    e.preventDefault();
  }
});

ReactDOM.createRoot(
  document.getElementById("root")!,
).render(
  <React.StrictMode>
    <ThemeProvider defaultTheme="light" enableSystem={false}>
      <PreferencesProvider>
        <LanguageProvider>
          <QueryClientProvider client={queryClient}>
            <RouterProvider router={router} />
            <Toaster position="top-right" richColors closeButton />
          </QueryClientProvider>
        </LanguageProvider>
      </PreferencesProvider>
    </ThemeProvider>
  </React.StrictMode>,
);