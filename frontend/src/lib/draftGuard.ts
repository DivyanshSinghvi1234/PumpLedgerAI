const DRAFT_KEY_PREFIXES = [
  "pumpledger_closing_draft_",
  "day_closing_draft_",
  "register_nozzle_draft_",
] as const;

function isMeaningfulDraftValue(raw: string): boolean {
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return false;
    return Object.entries(parsed).some(([key, val]) => {
      if (key === "step" || key === "cashCountSaved") return false;
      if (typeof val === "string") return val.trim() !== "" && val.trim() !== "0";
      if (typeof val === "number") return val > 0;
      if (typeof val === "boolean") return val;
      if (val && typeof val === "object") return Object.keys(val).length > 0;
      return false;
    });
  } catch {
    return false;
  }
}

/**
 * Returns true if any Day Closing or Register draft is saved locally on this phone
 * and has meaningful unsaved entries.
 */
export function hasUnsavedLocalDraft(): boolean {
  if (typeof window === "undefined") return false;
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key) continue;
      if (DRAFT_KEY_PREFIXES.some((prefix) => key.startsWith(prefix))) {
        const raw = localStorage.getItem(key);
        if (raw && isMeaningfulDraftValue(raw)) return true;
      }
    }
  } catch {
    return false;
  }
  return false;
}

/**
 * Confirms with the user before switching pumps or logging out if a phone-only draft exists.
 */
export function confirmLeaveWithUnsavedDraft(actionLabel: string): boolean {
  if (!hasUnsavedLocalDraft()) return true;
  return window.confirm(
    `Draft saved on this phone only. You have unsaved Day Closing or Register entries. Do you still want to ${actionLabel}?`
  );
}
