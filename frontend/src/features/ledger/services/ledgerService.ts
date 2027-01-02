import api from "@/api/client";

import type {
  LedgerEntry,
  LedgerListResponse,
  CreateAdjustmentRequest,
} from "../types/ledger";

export interface LedgerSearchParams {
  page?: number;

  page_size?: number;
}

export interface DailyLedgerAdjustment {
  uuid: string;
  customer_uuid: string | null;
  customer_name: string;
  entry_type: "DEBIT_ADJUSTMENT" | "CREDIT_ADJUSTMENT";
  amount: number;
  entry_date: string;
  remarks: string | null;
}

class LedgerService {
  async getLedger(
    customerUuid: string,
    params: LedgerSearchParams = {}
  ): Promise<LedgerListResponse> {
    const response =
      await api.get<LedgerListResponse>(
        `/v1/customers/${customerUuid}/ledger`,
        {
          params,
        }
      );

    return response.data;
  }

  async getDailyAdjustments(onDate: string): Promise<DailyLedgerAdjustment[]> {
    const response = await api.get<DailyLedgerAdjustment[]>(
      "/v1/customers/ledger/adjustments",
      { params: { on_date: onDate } }
    );
    return response.data;
  }

  async createAdjustment(
    customerUuid: string,
    data: CreateAdjustmentRequest
  ): Promise<LedgerEntry> {
    const response =
      await api.post<LedgerEntry>(
        `/v1/customers/${customerUuid}/ledger/adjustments`,
        data
      );

    return response.data;
  }

  async updateAdjustment(
    customerUuid: string,
    entryUuid: string,
    data: CreateAdjustmentRequest
  ): Promise<LedgerEntry> {
    const response = await api.put<LedgerEntry>(
      `/v1/customers/${customerUuid}/ledger/adjustments/${entryUuid}`,
      data
    );
    return response.data;
  }

  async deleteAdjustment(
    customerUuid: string,
    entryUuid: string
  ): Promise<void> {
    await api.delete(`/v1/customers/${customerUuid}/ledger/adjustments/${entryUuid}`);
  }
}

const ledgerService = new LedgerService();

export default ledgerService;
