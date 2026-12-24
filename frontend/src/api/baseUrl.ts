/**
 * Normalize VITE_API_BASE_URL whether it is set to the bare origin
 * (https://api.example.com) or includes /api or /api/v1.
 */
export function getApiOrigin(): string {
  try {
    // @ts-ignore
    const raw: string =
      typeof import.meta !== "undefined" && import.meta?.env?.VITE_API_BASE_URL
        ? String(import.meta.env.VITE_API_BASE_URL)
        : "";
    return raw.trim().replace(/\/api(\/v1)?\/?$/i, "").replace(/\/+$/, "");
  } catch {
    return "";
  }
}

export function getApiBaseUrl(): string {
  const origin = getApiOrigin();
  return origin ? `${origin}/api` : "/api";
}
