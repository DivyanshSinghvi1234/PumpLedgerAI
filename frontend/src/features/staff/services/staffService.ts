import api from "@/api/client";

export interface EmployeeItem {
  id: number;
  uuid: string;
  user_id?: number | null;
  full_name: string;
  phone: string | null;
  email: string | null;
  role: string;
  base_salary: number;
  commission_rate_per_liter: number;
  is_active: boolean;
  left_date?: string | null;
  left_reason?: string | null;
  left_note?: string | null;
  reactivated_at?: string | null;
  reactivated_reason?: string | null;
  upi_account_uuid?: string | null;
  upi_account_name?: string | null;
  upi_account_provider?: string | null;
  assigned_nozzle_uuids?: string[] | null;
  created_at: string;
}

export interface EmployeeCreateInput {
  full_name: string;
  phone?: string | null;
  email?: string | null;
  role: string;
  base_salary: number;
  commission_rate_per_liter: number;
  user_uuid?: string | null;
  upi_account_uuid?: string | null;
  assigned_nozzle_uuids?: string[] | null;
}

export interface OffboardingCheck {
  employee_uuid: string;
  full_name: string;
  is_active: boolean;
  has_open_shift: boolean;
  unpaid_salary: number;
  advances_and_loans: number;
  unsettled_shortage: number;
  outstanding_balance: number;
  has_pending_money: boolean;
  record_count: number;
  record_breakdown: Record<string, number>;
  can_mark_left: boolean;
  can_hard_delete: boolean;
  login_linked: boolean;
}

export interface StaffLedgerEntry {
  uuid: string;
  entry_date: string;
  entry_type:
    | "ADVANCE"
    | "LOAN"
    | "SHORTAGE"
    | "SHORTAGE_REVERSAL"
    | "COMMISSION"
    | "SALARY_PAYMENT"
    | "REPAYMENT";
  amount: number;
  signed_amount: number;
  remarks: string | null;
  reference_type: string | null;
  created_at: string;
}

export interface StaffLedgerSummary {
  employee_uuid: string;
  full_name: string;
  role: string;
  base_salary: number;
  commission_rate_per_liter: number;
  outstanding_balance: number;
  entries: StaffLedgerEntry[];
}

export interface StaffDailyRecord {
  record_uuid: string | null;
  employee_uuid: string;
  employee_name: string;
  employee_role: string;
  is_active: boolean;
  left_date: string | null;
  record_date: string;
  shift_label: string;
  is_day_locked: boolean;
  is_locked_snapshot: boolean;
  cash_collected: number;
  upi_station: number;
  card_received: number;
  credit_slips_count: number;
  credit_slips_amount: number;
  sale_amount?: number | null;
  personal_upi_amount: number;
  cash_expenses_paid: number;
  cash_expenses_reason: string | null;
  cash_handed_over: number;
  handed_over_at: string | null;
  received_by_name: string | null;
  counted_cash: number | null;
  expected_cash: number;
  difference: number | null;
  manager_review_note: string | null;
  reviewed_by_name: string | null;
  reviewed_at: string | null;
  staff_acknowledged_at: string | null;
  staff_ack_note: string | null;
  shortage_deduction_posted: boolean;
  shortage_ledger_entry_id: number | null;
  is_reversal: boolean;
  reverses_record_uuid: string | null;
  reversal_reason: string | null;
}

export interface StaffDailySummaryRow {
  employee_uuid: string;
  full_name: string;
  role: string;
  is_active: boolean;
  left_date: string | null;
  upi_account_uuid?: string | null;
  upi_account_name?: string | null;
  cash_collected: number;
  upi_station: number;
  card_received: number;
  sale_amount?: number | null;
  personal_upi_amount: number;
  credit_slips_count: number;
  credit_slips_amount: number;
  cash_expenses_paid: number;
  cash_handed_over: number;
  expected_cash: number;
  counted_cash: number | null;
  difference: number | null;
  outstanding_balance: number;
}

export interface StaffDailySummary {
  record_date: string;
  is_day_locked: boolean;
  total_cash_collected: number;
  total_upi_station: number;
  total_expected_cash: number;
  total_counted_cash: number;
  whatsapp_text: string;
  rows: StaffDailySummaryRow[];
}

export interface StaffMonthlyHistory {
  employee_uuid: string;
  employee_name: string;
  month: string;
  rows: StaffDailyRecord[];
}

export interface StaffPayrollRow {
  employee_uuid: string;
  full_name: string;
  role: string;
  base_salary: number;
  days_worked?: number | null;
  days_in_month?: number | null;
  prorated_base_salary?: number | null;
  commission_earned: number;
  advances_and_loans: number;
  shift_shortages: number;
  outstanding_balance: number;
  net_payable: number;
  already_paid_this_month?: boolean;
}

export interface StaffPayrollPreview {
  billing_month: string;
  total_base_salary: number;
  total_commission: number;
  total_deductions: number;
  total_net_payable: number;
  rows: StaffPayrollRow[];
}

export function formatLeftDate(leftDate?: string | null): string | null {
  if (!leftDate) return null;
  const parts = leftDate.split("-");
  return parts.length === 3 ? `${parts[2]}-${parts[1]}-${parts[0]}` : leftDate;
}

async function downloadBlob(url: string, params: Record<string, string>, filename: string) {
  const res = await api.get(url, { params, responseType: "blob" });
  const blobUrl = URL.createObjectURL(res.data);
  const a = document.createElement("a");
  a.href = blobUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(blobUrl);
}

const staffService = {
  async listEmployees(status: "active" | "left" | "all" = "active"): Promise<EmployeeItem[]> {
    const res = await api.get<EmployeeItem[]>("/v1/employees", { params: { status } });
    return res.data;
  },

  async getMyEmployee(): Promise<EmployeeItem | null> {
    const res = await api.get<EmployeeItem | null>("/v1/employees/me");
    return res.data;
  },

  async getEmployee(uuid: string): Promise<EmployeeItem> {
    const res = await api.get<EmployeeItem>(`/v1/employees/${uuid}`);
    return res.data;
  },

  async createEmployee(data: EmployeeCreateInput): Promise<EmployeeItem> {
    const res = await api.post<EmployeeItem>("/v1/employees", data);
    return res.data;
  },

  async updateEmployee(
    uuid: string,
    data: Partial<EmployeeCreateInput> & { is_active?: boolean }
  ): Promise<EmployeeItem> {
    const res = await api.put<EmployeeItem>(`/v1/employees/${uuid}`, data);
    return res.data;
  },

  async getOffboardingCheck(uuid: string): Promise<OffboardingCheck> {
    const res = await api.get<OffboardingCheck>(`/v1/employees/${uuid}/offboarding-check`);
    return res.data;
  },

  async markAsLeft(
    uuid: string,
    data: { last_working_day: string; reason: "resigned" | "terminated" | "other"; note?: string }
  ): Promise<EmployeeItem> {
    const res = await api.post<EmployeeItem>(`/v1/employees/${uuid}/mark-left`, data);
    return res.data;
  },

  async reactivate(uuid: string, reason: string): Promise<EmployeeItem> {
    const res = await api.post<EmployeeItem>(`/v1/employees/${uuid}/reactivate`, { reason });
    return res.data;
  },

  async hardDelete(uuid: string, confirmName: string): Promise<void> {
    await api.delete(`/v1/employees/${uuid}`, { params: { confirm_name: confirmName } });
  },

  async syncFromUsers(): Promise<EmployeeItem[]> {
    const res = await api.post<EmployeeItem[]>("/v1/employees/sync-from-users");
    return res.data;
  },

  async getDailySummary(onDate?: string): Promise<StaffDailySummary> {
    const res = await api.get<StaffDailySummary>("/v1/employees/daily-summary", {
      params: onDate ? { on_date: onDate } : undefined,
    });
    return res.data;
  },

  async getDailyRecord(employeeUuid: string, onDate?: string): Promise<StaffDailyRecord> {
    const res = await api.get<StaffDailyRecord>(`/v1/employees/${employeeUuid}/daily-records`, {
      params: onDate ? { on_date: onDate } : undefined,
    });
    return res.data;
  },

  async upsertDailyRecord(
    employeeUuid: string,
    recordDate: string,
    data: {
      sale_amount?: number | null;
      personal_upi_amount?: number;
      cash_expenses_paid?: number;
      cash_expenses_reason?: string | null;
      cash_handed_over?: number;
      counted_cash?: number;
    }
  ): Promise<StaffDailyRecord> {
    const res = await api.put<StaffDailyRecord>(
      `/v1/employees/${employeeUuid}/daily-records/${recordDate}`,
      data
    );
    return res.data;
  },

  async getDailyHistory(employeeUuid: string, month: string): Promise<StaffMonthlyHistory> {
    const res = await api.get<StaffMonthlyHistory>(
      `/v1/employees/${employeeUuid}/daily-records/history`,
      { params: { month } }
    );
    return res.data;
  },

  async submitHandover(
    employeeUuid: string,
    recordDate: string,
    data: {
      amount: number;
      cash_expenses_paid?: number;
      cash_expenses_reason?: string;
      personal_upi_amount?: number;
    }
  ): Promise<StaffDailyRecord> {
    const res = await api.post<StaffDailyRecord>(
      `/v1/employees/${employeeUuid}/daily-records/${recordDate}/handover`,
      data
    );
    return res.data;
  },

  async confirmReceipt(
    employeeUuid: string,
    recordUuid: string,
    data: { counted_cash: number; manager_review_note?: string }
  ): Promise<StaffDailyRecord> {
    const res = await api.post<StaffDailyRecord>(
      `/v1/employees/${employeeUuid}/daily-records/${recordUuid}/confirm-receipt`,
      data
    );
    return res.data;
  },

  async addReview(
    employeeUuid: string,
    recordUuid: string,
    note: string
  ): Promise<StaffDailyRecord> {
    const res = await api.post<StaffDailyRecord>(
      `/v1/employees/${employeeUuid}/daily-records/${recordUuid}/review`,
      { note }
    );
    return res.data;
  },

  async acknowledge(
    employeeUuid: string,
    recordUuid: string,
    note?: string
  ): Promise<StaffDailyRecord> {
    const res = await api.post<StaffDailyRecord>(
      `/v1/employees/${employeeUuid}/daily-records/${recordUuid}/acknowledge`,
      { note }
    );
    return res.data;
  },

  async confirmShortageDeduction(
    employeeUuid: string,
    recordUuid: string,
    data: { confirm: boolean; amount?: number; remarks?: string }
  ): Promise<StaffDailyRecord> {
    const res = await api.post<StaffDailyRecord>(
      `/v1/employees/${employeeUuid}/daily-records/${recordUuid}/confirm-shortage-deduction`,
      data
    );
    return res.data;
  },

  async reverseDailyRecord(
    employeeUuid: string,
    recordUuid: string,
    data: {
      reason: string;
      personal_upi_amount?: number;
      cash_expenses_paid?: number;
      cash_expenses_reason?: string;
      cash_handed_over?: number;
      counted_cash?: number;
    }
  ): Promise<StaffDailyRecord> {
    const res = await api.post<StaffDailyRecord>(
      `/v1/employees/${employeeUuid}/daily-records/${recordUuid}/reverse`,
      data
    );
    return res.data;
  },

  exportMonthlyCsv(employeeUuid: string, name: string, month: string) {
    return downloadBlob(
      `/v1/employees/${employeeUuid}/monthly-export.csv`,
      { month },
      `staff_${name.replace(/\s+/g, "_")}_${month}.csv`
    );
  },

  exportMonthlyPdf(employeeUuid: string, name: string, month: string) {
    return downloadBlob(
      `/v1/employees/${employeeUuid}/monthly-export.pdf`,
      { month },
      `staff_${name.replace(/\s+/g, "_")}_${month}.pdf`
    );
  },

  async getLedger(employeeUuid: string): Promise<StaffLedgerSummary> {
    const res = await api.get<StaffLedgerSummary>(`/v1/employees/${employeeUuid}/ledger`);
    return res.data;
  },

  async recordLedgerEntry(
    employeeUuid: string,
    data: {
      entry_date: string;
      entry_type: StaffLedgerEntry["entry_type"];
      amount: number;
      remarks?: string;
    }
  ): Promise<StaffLedgerEntry> {
    const res = await api.post<StaffLedgerEntry>(
      `/v1/employees/${employeeUuid}/ledger`,
      data
    );
    return res.data;
  },

  async previewPayroll(month: string): Promise<StaffPayrollPreview> {
    const res = await api.get<StaffPayrollPreview>("/v1/employees/payroll/preview", {
      params: { month },
    });
    return res.data;
  },

  async paySalary(
    employeeUuid: string,
    data: {
      billing_month: string;
      payment_date?: string;
      amount_override?: number;
      payment_mode: string;
      bank_account_uuid?: string | null;
      deduct_outstanding: boolean;
      remarks?: string;
    }
  ) {
    const res = await api.post(`/v1/employees/${employeeUuid}/pay-salary`, data);
    return res.data;
  },

  async payAllSalaries(data: {
    billing_month: string;
    payment_date?: string;
    payment_mode: string;
    bank_account_uuid?: string | null;
    deduct_outstanding?: boolean;
    remarks?: string;
  }): Promise<{
    billing_month: string;
    paid_count: number;
    skipped_count: number;
    total_net_paid: number;
  }> {
    const res = await api.post("/v1/employees/payroll/pay-all", data);
    return res.data;
  },

  async markAttendance(data: {
    employee_uuid: string;
    attendance_date: string;
    status: "PRESENT" | "ABSENT" | "HALF_DAY" | "LEAVE";
    overtime_hours?: number;
    notes?: string;
  }) {
    const res = await api.post("/v1/employees/attendance", data);
    return res.data;
  },

  async syncAttendanceFromShifts(attendanceDate?: string): Promise<{
    attendance_date: string;
    marked_present_count: number;
  }> {
    const res = await api.post("/v1/employees/attendance/sync-from-shifts", null, {
      params: attendanceDate ? { attendance_date: attendanceDate } : undefined,
    });
    return res.data;
  },
};

export default staffService;
