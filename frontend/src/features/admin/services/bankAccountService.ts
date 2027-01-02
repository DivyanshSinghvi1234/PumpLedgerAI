import api from "@/api/client";
import type {
  BankAccount,
  BankAccountCreate,
  CashDepositRequest,
  BankTransaction,
  LiquidFundsSummary,
} from "../types/bankAccount";

class BankAccountService {
  async getBankAccounts(): Promise<BankAccount[]> {
    const res = await api.get<BankAccount[]>("/v1/bank-accounts");
    return res.data;
  }

  async getLiquidFundsSummary(asOf?: string): Promise<LiquidFundsSummary> {
    const res = await api.get<LiquidFundsSummary>("/v1/bank-accounts/summary", {
      params: asOf ? { as_of: asOf } : undefined,
    });
    return res.data;
  }

  async getCashBreakdown(asOf: string): Promise<{
    as_of: string;
    prev_cash_available: number;
    cash_vouchers: number;
    split_cash: number;
    cash_payments: number;
    split_cash_payments: number;
    cash_income: number;
    cash_withdrawals: number;
    cash_expenses: number;
    cash_deposits_to_bank: number;
    cash_adjustment: number;
    net: number;
    raw_total: number;
    total_cash_available: number;
    last_adjustment: { description: string; delta: number; created_at: string | null } | null;
    changed_after_adjustment: Array<{ kind: string; date: string; label: string; amount: number; effect: string }>;
  }> {
    const res = await api.get("/v1/bank-accounts/cash-breakdown", { params: { as_of: asOf } });
    return res.data;
  }

  async adjustCashAvailable(
    targetAmount: number,
    reason?: string,
    adjustmentDate?: string
  ): Promise<LiquidFundsSummary> {
    const res = await api.post<LiquidFundsSummary>("/v1/bank-accounts/adjust-cash", {
      target_amount: targetAmount,
      reason: reason?.trim() || undefined,
      adjustment_date: adjustmentDate || undefined,
    });
    return res.data;
  }

  async createBankAccount(data: BankAccountCreate): Promise<BankAccount> {
    const res = await api.post<BankAccount>("/v1/bank-accounts", data);
    return res.data;
  }

  async depositCashToBank(data: CashDepositRequest): Promise<{ status: string; message: string }> {
    const res = await api.post<{ status: string; message: string }>("/v1/bank-accounts/deposit-cash", data);
    return res.data;
  }

  async transferBetweenBanks(data: {
    from_bank_account_uuid: string;
    to_bank_account_uuid: string;
    amount: number;
    transfer_date: string;
    reference_number?: string;
    remarks?: string;
  }): Promise<{ status: string; message: string }> {
    const res = await api.post<{ status: string; message: string }>("/v1/bank-accounts/transfer", data);
    return res.data;
  }

  async withdrawToCash(data: {
    bank_account_uuid: string;
    amount: number;
    withdrawal_date: string;
    reference_number?: string;
    remarks?: string;
  }): Promise<{ status: string; message: string }> {
    const res = await api.post<{ status: string; message: string }>("/v1/bank-accounts/withdraw-cash", data);
    return res.data;
  }

  async getTransactions(limit = 50, onDate?: string): Promise<BankTransaction[]> {
    const res = await api.get<BankTransaction[]>("/v1/bank-accounts/transactions", {
      params: onDate ? { limit, on_date: onDate } : { limit },
    });
    return res.data;
  }

  async updateBankAccount(
    uuid: string,
    data: {
      account_name?: string;
      bank_name?: string;
      account_number?: string;
      ifsc_code?: string;
      account_type?: string;
    }
  ): Promise<BankAccount> {
    const res = await api.patch<BankAccount>(`/v1/bank-accounts/${uuid}`, data);
    return res.data;
  }

  async reconcileCsv(
    uuid: string,
    csvText: string
  ): Promise<{
    bank_account_uuid: string;
    account_name: string;
    matched_count: number;
    unmatched_credits_count: number;
    unmatched_debits_count: number;
    matched: Array<{ date: string; description: string; reference: string; amount: number; matched_remarks?: string }>;
    unmatched_credits: Array<{ date: string; description: string; reference: string; amount: number }>;
    unmatched_debits: Array<{ date: string; description: string; reference: string; amount: number }>;
  }> {
    const res = await api.post(`/v1/bank-accounts/${uuid}/reconcile`, { csv_text: csvText });
    return res.data;
  }

  async deleteBankAccount(uuid: string): Promise<void> {
    await api.delete(`/v1/bank-accounts/${uuid}`);
  }

  async updateCashDeposit(
    txnUuid: string,
    payload: {
      bank_account_uuid?: string;
      amount?: number;
      deposit_date?: string;
      reference_number?: string;
      remarks?: string;
    }
  ): Promise<void> {
    await api.patch(`/v1/bank-accounts/transactions/${txnUuid}`, payload);
  }

  async reverseTransaction(txnUuid: string): Promise<void> {
    await api.delete(`/v1/bank-accounts/transactions/${txnUuid}`);
  }

  async getUpiAccounts(): Promise<UpiAccount[]> {
    const res = await api.get<UpiAccount[]>("/v1/bank-accounts/upi");
    return res.data;
  }

  async createUpiAccount(data: UpiAccountCreate): Promise<UpiAccount> {
    const res = await api.post<UpiAccount>("/v1/bank-accounts/upi", data);
    return res.data;
  }

  async updateUpiAccount(uuid: string, data: UpiAccountUpdate): Promise<UpiAccount> {
    const res = await api.patch<UpiAccount>(`/v1/bank-accounts/upi/${uuid}`, data);
    return res.data;
  }

  async deleteUpiAccount(uuid: string): Promise<void> {
    await api.delete(`/v1/bank-accounts/upi/${uuid}`);
  }

  async getUpiCollectionSummary(onDate: string): Promise<UpiCollectionSummary> {
    const res = await api.get<UpiCollectionSummary>("/v1/bank-accounts/upi-summary", {
      params: { on_date: onDate },
    });
    return res.data;
  }
}

export interface UpiCollectionItem {
  upi_uuid: string;
  name: string;
  provider: string;
  bank_name: string;
  bank_account_name: string;
  amount: number;
  quantity_liters?: number;
  txn_count: number;
}

export interface UpiCollectionSummary {
  date: string;
  total_upi: number;
  items: UpiCollectionItem[];
}

export interface UpiAccount {
  uuid: string;
  name: string;
  provider: string;
  upi_id?: string | null;
  bank_account_uuid: string;
  bank_name: string;
  bank_account_name: string;
  is_active: boolean;
  created_at: string;
}

export interface UpiAccountCreate {
  name: string;
  provider: string;
  upi_id?: string | null;
  bank_account_uuid: string;
}

export interface UpiAccountUpdate {
  name?: string;
  provider?: string;
  upi_id?: string | null;
  bank_account_uuid?: string;
}

const bankAccountService = new BankAccountService();
export default bankAccountService;
