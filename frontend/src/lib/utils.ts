import { clsx, type ClassValue } from "clsx"
import { twMerge } from "tailwind-merge"

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

const currencyFormatter = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
})

const wholeCurrencyFormatter = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  maximumFractionDigits: 0,
})

/** Format a number as Indian Rupees in en-IN, omitting ".00" on whole amounts. */
export function formatCurrency(value: number | null | undefined): string {
  const num = Number(value ?? 0)
  if (!Number.isFinite(num)) return "—"
  if (Math.abs(num - Math.round(num)) < 0.005) {
    return wholeCurrencyFormatter.format(Math.round(num))
  }
  return currencyFormatter.format(num)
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

/**
 * Format an ISO date string ("YYYY-MM-DD" or ISO timestamp) or Date as "dd-mm-yyyy".
 * Returns "—" when empty or invalid.
 */
export function formatDateDDMMYYYY(
  value: string | Date | null | undefined
): string {
  if (!value) return "—"
  if (typeof value === "string") {
    const trimmed = value.trim()
    const isoMatch = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})/)
    if (isoMatch) {
      return `${isoMatch[3]}-${isoMatch[2]}-${isoMatch[1]}`
    }
    const dmyMatch = trimmed.match(/^(\d{2})-(\d{2})-(\d{4})$/)
    if (dmyMatch) return trimmed
  }
  const dt = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(dt.getTime())) return "—"
  const day = String(dt.getDate()).padStart(2, "0")
  const month = String(dt.getMonth() + 1).padStart(2, "0")
  const year = dt.getFullYear()
  return `${day}-${month}-${year}`
}
