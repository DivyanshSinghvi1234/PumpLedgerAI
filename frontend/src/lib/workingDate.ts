import { useSyncExternalStore } from "react";
import { getTodayDateString } from "@/lib/utils";

let currentWorkingDate = getTodayDateString();
const listeners = new Set<() => void>();

export function getWorkingDate(): string {
  return currentWorkingDate;
}

export function setWorkingDate(isoDate: string): void {
  if (!isoDate || isoDate === currentWorkingDate) return;
  currentWorkingDate = isoDate;
  listeners.forEach((fn) => fn());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Shared working date (YYYY-MM-DD, IST) synced between the top navbar and Register Book. */
export function useWorkingDate(): [string, (isoDate: string) => void] {
  const date = useSyncExternalStore(subscribe, getWorkingDate, getWorkingDate);
  return [date, setWorkingDate];
}
