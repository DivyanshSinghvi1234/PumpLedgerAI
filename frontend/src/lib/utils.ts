import { clsx, type ClassValue } from "clsx"
import { twMerge } from "tailwind-merge"

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

const currencyFormatter = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  maximumFractionDigits: 2,
})

const wholeCurrencyFormatter = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  maximumFractionDigits: 0,
})

/** Format a number as Indian Rupees, e.g. 1234.5 -> "₹1,234.50". */
export function formatCurrency(value: number): string {
  return currencyFormatter.format(Number(value ?? 0))
}

/** Format a number as rounded Indian Rupees in en-IN, e.g. 128750 -> "₹1,28,750". */
export function formatWholeCurrency(value: number | null | undefined): string {
  return wholeCurrencyFormatter.format(Math.round(Number(value ?? 0)))
}

/** Return current date formatted as YYYY-MM-DD in Asia/Kolkata (IST). */
export function getTodayDateString(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now)
  const year = parts.find((p) => p.type === "year")?.value ?? "1970"
  const month = parts.find((p) => p.type === "month")?.value ?? "01"
  const day = parts.find((p) => p.type === "day")?.value ?? "01"
  return `${year}-${month}-${day}`
}

/** Return current date formatted as DD-MM-YYYY in Asia/Kolkata (IST). */
export function getTodayDisplayDateString(now: Date = new Date()): string {
  const [year, month, day] = getTodayDateString(now).split("-")
  return `${day}-${month}-${year}`
}
