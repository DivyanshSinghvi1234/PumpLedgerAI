import axios from "axios";
import api from "@/api/client";
import { getApiBaseUrl } from "@/api/baseUrl";

// Separate axios instance so public pages never trigger auth/401 redirects.
const publicApi = axios.create({
  baseURL: getApiBaseUrl(),
  headers: { "Content-Type": "application/json" },
});

export interface DrawPrize {
  uuid: string;
  rank: number;
  title: string;
  value: number;
  draw_order: number;
  tds_warning?: boolean;
}

export interface PublicWinner {
  prize_uuid: string | null;
  rank: number | null;
  prize_title: string;
  winning_coupon: string;
  masked_phone: string;
  photo_url?: string | null;
  drawn_at: string;
}

export interface PublicPastDraw {
  name: string;
  pump_name?: string | null;
  slug: string;
  drawn_at: string | null;
  pool_hash: string | null;
  total_coupons: number;
  public_url: string;
  winners: PublicWinner[];
}

export interface PublicCampaignPayload {
  campaign: {
    name: string;
    pump_name?: string | null;
    slug: string;
    status: "active" | "frozen" | "review" | "completed";
    start_at: string | null;
    entry_cutoff_at: string | null;
    draw_at: string | null;
    drawn_at: string | null;
    petrol_per_coupon: number;
    diesel_per_coupon: number;
    daily_fill_cap_per_phone: number;
    whatsapp_channel_url: string | null;
    rules_text: string | null;
    pool_hash: string | null;
    total_entries: number;
    total_coupons: number;
    coupon_min?: number | null;
    coupon_max?: number | null;
  } | null;
  prizes?: DrawPrize[];
  winners?: PublicWinner[];
}

export interface PublicCouponSlip {
  slip_no: string;
  coupon_range: string;
  coupon_count: number;
  fuel_type: "PETROL" | "DIESEL";
  amount: number;
  litres: number | null;
  rate_per_litre: number | null;
  created_at: string;
}

export interface PublicLookupResponse {
  campaign_name: string;
  masked_phone?: string;
  status: string;
  draw_at: string | null;
  total_coupons: number;
  ranges: string[];
  excluded: boolean;
  won_prize: {
    rank: number | null;
    title: string;
    winning_coupon: string;
  } | null;
  entries?: PublicCouponSlip[];
}

export interface DrawCampaign {
  uuid: string;
  name: string;
  slug: string;
  status: "active" | "frozen" | "review" | "completed";
  start_at: string | null;
  entry_cutoff_at: string | null;
  draw_at: string | null;
  drawn_at: string | null;
  petrol_per_coupon: number;
  diesel_per_coupon: number;
  petrol_rate_per_litre: number;
  diesel_rate_per_litre: number;
  daily_fill_cap_per_phone: number;
  whatsapp_channel_url: string | null;
  rules_text: string | null;
  pool_hash: string | null;
  public_url: string;
  created_at?: string | null;
  total_entries?: number;
  total_coupons?: number;
  prize_count?: number;
  total_prize_value?: number;
}

export interface CustomerSuggestion {
  phone: string;
  name: string;
  total_coupons: number;
}

export interface DrawEntryRow {
  uuid: string;
  phone: string;
  name: string | null;
  vehicle_no?: string | null;
  fuel_type: "PETROL" | "DIESEL";
  amount: number;
  litres: number | null;
  rate_per_litre?: number | null;
  coupon_count: number;
  coupon_range: string;
  entered_by_name: string | null;
  voided: boolean;
  void_reason: string | null;
  created_at: string;
}

export interface AdminWinner {
  uuid: string;
  rank: number | null;
  prize_title: string;
  prize_value: number;
  winning_coupon: string;
  phone: string;
  name: string | null;
  claim_status: "pending" | "verified" | "claimed";
  claim_notes: string | null;
  photo_url?: string | null;
  drawn_at: string;
  claimed_at: string | null;
  entered_by_name?: string | null;
  entry_created_at?: string | null;
  entry_fuel_type?: string | null;
  entry_amount?: number | null;
  entry_slip_no?: string | null;
  entry_vehicle_no?: string | null;
}

export interface CampaignStats {
  campaign: DrawCampaign;
  summary: {
    eligible_entries: number;
    voided_entries: number;
    total_coupons: number;
    unique_phones: number;
    petrol_amount: number;
    diesel_amount: number;
    total_amount: number;
    today_amount: number;
    today_coupons: number;
    today_closing_sales?: number | null;
    today_coupon_exceeds_sales?: boolean;
  };
  top_phones: {
    phone: string;
    name: string;
    fills: number;
    coupons: number;
    amount: number;
  }[];
  attendants: {
    name: string;
    fills: number;
    coupons: number;
    amount: number;
  }[];
  prizes: DrawPrize[];
  winners: AdminWinner[];
  exclusions: { uuid: string; phone: string; label: string | null }[];
  entries_total?: number;
  entries: DrawEntryRow[];
}

export async function fetchPublicCampaign(slug?: string): Promise<PublicCampaignPayload> {
  const { data } = await publicApi.get<PublicCampaignPayload>("/v1/lucky-draw/public/current", {
    params: slug ? { slug } : undefined,
  });
  return data;
}

export async function fetchPublicHistory(slug?: string): Promise<{ draws: PublicPastDraw[] }> {
  const { data } = await publicApi.get<{ draws: PublicPastDraw[] }>("/v1/lucky-draw/public/history", {
    params: slug ? { slug } : undefined,
  });
  return data;
}

export async function lookupPublicCoupons(
  phone: string,
  slug?: string
): Promise<PublicLookupResponse> {
  const { data } = await publicApi.post<PublicLookupResponse>("/v1/lucky-draw/public/lookup", {
    phone,
    slug: slug || null,
  });
  return data;
}

export async function fetchActiveCampaignStaff(): Promise<DrawCampaign | null> {
  const { data } = await api.get<{ campaign: DrawCampaign | null }>("/v1/lucky-draw/active");
  return data.campaign;
}

export async function fetchCustomerSuggestions(
  q: string,
  campaignUuid?: string
): Promise<CustomerSuggestion[]> {
  const { data } = await api.get<CustomerSuggestion[]>("/v1/lucky-draw/suggest", {
    params: { q, campaign_uuid: campaignUuid },
  });
  return data;
}

export async function createDrawEntry(payload: {
  phone: string;
  name?: string;
  vehicle_no?: string;
  fuel_type: "PETROL" | "DIESEL";
  amount?: number;
  litres?: number;
  rate_per_litre?: number;
  campaign_uuid?: string;
}) {
  const { data } = await api.post("/v1/lucky-draw/entries", payload);
  return data as {
    uuid: string;
    phone: string;
    name: string | null;
    vehicle_no: string | null;
    fuel_type: string;
    amount: number;
    coupon_count: number;
    coupon_range: string;
    total_coupons_for_phone: number;
    all_ranges_for_phone: string[];
    created_at: string;
  };
}

export async function staffLookupPhone(phone: string, campaignUuid?: string) {
  const { data } = await api.get("/v1/lucky-draw/lookup", {
    params: { phone, campaign_uuid: campaignUuid },
  });
  return data as {
    phone: string;
    name: string | null;
    total_coupons: number;
    ranges: string[];
  };
}

export async function fetchRecentEntries(campaignUuid?: string): Promise<DrawEntryRow[]> {
  const { data } = await api.get<DrawEntryRow[]>("/v1/lucky-draw/entries/recent", {
    params: { campaign_uuid: campaignUuid, limit: 20 },
  });
  return data;
}

export async function fetchCampaigns(): Promise<DrawCampaign[]> {
  const { data } = await api.get<DrawCampaign[]>("/v1/lucky-draw/campaigns");
  return data;
}

export async function createCampaign(payload: Partial<DrawCampaign> & { name: string }) {
  const { data } = await api.post<DrawCampaign>("/v1/lucky-draw/campaigns", payload);
  return data;
}

export async function updateCampaign(uuid: string, payload: Partial<DrawCampaign>) {
  const { data } = await api.patch<DrawCampaign>(`/v1/lucky-draw/campaigns/${uuid}`, payload);
  return data;
}

export async function deleteCampaign(uuid: string) {
  await api.delete(`/v1/lucky-draw/campaigns/${uuid}`);
}

export async function fetchCampaignStats(uuid: string): Promise<CampaignStats> {
  const { data } = await api.get<CampaignStats>(`/v1/lucky-draw/campaigns/${uuid}/stats`);
  return data;
}

export async function fetchCampaignEntries(
  uuid: string,
  offset = 0,
  limit = 200
): Promise<{ total: number; offset: number; entries: DrawEntryRow[] }> {
  const { data } = await api.get<{ total: number; offset: number; entries: DrawEntryRow[] }>(
    `/v1/lucky-draw/campaigns/${uuid}/entries`,
    { params: { offset, limit } }
  );
  return data;
}

export async function voidDrawEntry(entryUuid: string, reason: string) {
  const { data } = await api.post(`/v1/lucky-draw/entries/${entryUuid}/void`, { reason });
  return data;
}

export async function addCampaignPrize(
  campaignUuid: string,
  payload: { rank: number; title: string; value: number; draw_order?: number }
) {
  const { data } = await api.post(`/v1/lucky-draw/campaigns/${campaignUuid}/prizes`, payload);
  return data;
}

export interface DrawPrizeInput {
  rank: number;
  title: string;
  value: number;
  draw_order?: number;
}

export interface PrizePreset {
  id: string;
  name: string;
  prizes: DrawPrizeInput[];
  total_winners: number;
  total_value: number;
}

export async function fetchPrizePresets(): Promise<PrizePreset[]> {
  const { data } = await api.get<PrizePreset[]>("/v1/lucky-draw/prize-presets");
  return data;
}

export async function createPrizePreset(payload: { name: string; prizes: DrawPrizeInput[] }) {
  const { data } = await api.post<PrizePreset>("/v1/lucky-draw/prize-presets", payload);
  return data;
}

export async function updatePrizePreset(
  presetId: string,
  payload: { name: string; prizes: DrawPrizeInput[] }
) {
  const { data } = await api.patch<PrizePreset>(
    `/v1/lucky-draw/prize-presets/${presetId}`,
    payload
  );
  return data;
}

export async function deletePrizePreset(presetId: string) {
  await api.delete(`/v1/lucky-draw/prize-presets/${presetId}`);
}

export async function updateCampaignPrize(prizeUuid: string, payload: DrawPrizeInput) {
  const { data } = await api.patch<DrawPrize>(`/v1/lucky-draw/prizes/${prizeUuid}`, payload);
  return data;
}

export async function clearCampaignPrizes(campaignUuid: string) {
  await api.delete(`/v1/lucky-draw/campaigns/${campaignUuid}/prizes`);
}

export async function applyCampaignPrizes(
  campaignUuid: string,
  payload: { prizes: DrawPrizeInput[]; replace?: boolean }
) {
  const { data } = await api.post<{ added: number; replaced: boolean }>(
    `/v1/lucky-draw/campaigns/${campaignUuid}/apply-prizes`,
    payload
  );
  return data;
}

export async function deleteCampaignPrize(prizeUuid: string) {
  await api.delete(`/v1/lucky-draw/prizes/${prizeUuid}`);
}

export async function addExcludedPhone(
  campaignUuid: string,
  payload: { phone: string; label?: string }
) {
  const { data } = await api.post(`/v1/lucky-draw/campaigns/${campaignUuid}/exclusions`, payload);
  return data;
}

export async function deleteExcludedPhone(exclusionUuid: string) {
  await api.delete(`/v1/lucky-draw/exclusions/${exclusionUuid}`);
}

export async function freezeCampaign(campaignUuid: string) {
  const { data } = await api.post(`/v1/lucky-draw/campaigns/${campaignUuid}/freeze`);
  return data;
}

export async function runCampaignDraw(campaignUuid: string) {
  const { data } = await api.post(`/v1/lucky-draw/campaigns/${campaignUuid}/draw`);
  return data;
}

export async function rerollCampaignWinner(winnerUuid: string, reason?: string) {
  const { data } = await api.post(`/v1/lucky-draw/winners/${winnerUuid}/reroll`, {
    reason: reason?.trim() || null,
  });
  return data;
}

export async function finalizeCampaignDraw(campaignUuid: string) {
  const { data } = await api.post(`/v1/lucky-draw/campaigns/${campaignUuid}/finalize`);
  return data;
}

export async function updateWinnerClaim(
  winnerUuid: string,
  payload: { claim_status: "pending" | "verified" | "claimed"; claim_notes?: string }
) {
  const { data } = await api.patch(`/v1/lucky-draw/winners/${winnerUuid}`, payload);
  return data;
}

export async function uploadWinnerPhoto(winnerUuid: string, file: File) {
  const form = new FormData();
  form.append("file", file);
  const { data } = await api.post(`/v1/lucky-draw/winners/${winnerUuid}/photo`, form, {
    headers: { "Content-Type": "multipart/form-data" },
  });
  return data as { uuid: string; photo_url: string | null };
}

export async function deleteWinnerPhoto(winnerUuid: string) {
  await api.delete(`/v1/lucky-draw/winners/${winnerUuid}/photo`);
}

export async function downloadAllCustomersCsv(campaignUuid: string, slug: string): Promise<void> {
  const { data } = await api.get(`/v1/lucky-draw/campaigns/${campaignUuid}/export-customers`, {
    responseType: "blob",
  });
  const url = URL.createObjectURL(new Blob([data], { type: "text/csv;charset=utf-8;" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = `${slug}-all-customers.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

export function formatCouponDisplay(num: number): string {
  return `C-${String(num).padStart(4, "0")}`;
}
