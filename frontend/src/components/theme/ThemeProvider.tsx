"use client";

import { createContext, useContext, useEffect, type ReactNode } from "react";

type Theme = "light";

interface ThemeContextType {
  theme: Theme;
  setTheme: (theme: Theme) => void;
  resolvedTheme: "light";
}

const ThemeContext = createContext<ThemeContextType | undefined>(undefined);

export function ThemeProvider({
  children,
}: {
  children: ReactNode;
  defaultTheme?: string;
  enableSystem?: boolean;
}) {
  useEffect(() => {
    document.documentElement.classList.remove("dark");
    document.documentElement.classList.add("light");
    try {
      localStorage.removeItem("theme");
    } catch {
      // ignore
    }
  }, []);

  const value: ThemeContextType = {
    theme: "light",
    setTheme: () => {},
    resolvedTheme: "light",
  };

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme() {
  const context = useContext(ThemeContext);
  if (!context) {
    throw new Error("useTheme must be used within a ThemeProvider");
  }
  return context;
}