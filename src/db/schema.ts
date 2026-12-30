import { sql } from "drizzle-orm";
import { pgTable, serial, varchar, text, numeric, timestamp, date, integer, boolean, uniqueIndex, index, foreignKey, check, type AnyPgColumn } from "drizzle-orm/pg-core";

export const users = pgTable("users", {
  id: serial("id").primaryKey(),
  uid: text("uid").notNull().unique(), // Firebase Auth UID
  email: text("email").notNull(),
  displayName: varchar("display_name", { length: 140 }),
  role: varchar("role", { length: 24 }).notNull().default("staff"), // admin | finance | staff | viewer
  active: boolean("active").notNull().default(true),
  createdAt: timestamp("created_at").defaultNow(),
});

export const parties = pgTable("parties", {
  id: serial("id").primaryKey(),
  name: varchar("name", { length: 180 }).notNull(),
  kind: varchar("kind", { length: 20 }).notNull(),
  code: varchar("code", { length: 30 }).notNull(),
  // Company profile
  email: varchar("email", { length: 180 }),
  phone: varchar("phone", { length: 40 }),
  address: varchar("address", { length: 240 }),
  city: varchar("city", { length: 100 }),
  country: varchar("country", { length: 100 }),
  website: varchar("website", { length: 180 }),
  taxNumber: varchar("tax_number", { length: 60 }),
  status: varchar("status", { length: 20 }).notNull().default("Active"),
  // PIC info
  picName: varchar("pic_name", { length: 140 }),
  picRole: varchar("pic_role", { length: 100 }),
  picPhone: varchar("pic_phone", { length: 40 }),
  picEmail: varchar("pic_email", { length: 180 }),
  // Billing & payment
  billingAddress: varchar("billing_address", { length: 240 }),
  paymentTerms: integer("payment_terms").notNull().default(30),
  preferredCurrency: varchar("preferred_currency", { length: 10 }).notNull().default("SAR"),
  bankName: varchar("bank_name", { length: 120 }),
  bankAccountName: varchar("bank_account_name", { length: 140 }),
  bankAccountNumber: varchar("bank_account_number", { length: 60 }),
});

export const businessLeads = pgTable(
  "business_leads",
  {
    id: serial("id").primaryKey(),
    leadCode: varchar("lead_code", { length: 40 }),
    addedDate: varchar("added_date", { length: 10 }),
    contact: varchar("contact", { length: 140 }),
    company: varchar("company", { length: 180 }),
    email: varchar("email", { length: 180 }),
    phone: varchar("phone", { length: 40 }),
    source: varchar("source", { length: 40 }).notNull().default("Website"),
    needOffer: varchar("need_offer", { length: 280 }).notNull().default(""),
    value: numeric("value", { precision: 18, scale: 2 }).notNull().default("0"),
    ccy: varchar("ccy", { length: 10 }).notNull().default("IDR"),
    stage: varchar("stage", { length: 30 }).notNull().default("New"),
    priority: varchar("priority", { length: 20 }).notNull().default("Medium"),
    lastContact: varchar("last_contact", { length: 10 }),
    nextDate: varchar("next_date", { length: 10 }),
    nextStep: varchar("next_step", { length: 240 }),
    owner: varchar("owner", { length: 120 }),
    notes: text("notes"),
    convertedPartyId: integer("converted_party_id").references(() => parties.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("uq_business_leads_code").on(t.leadCode),
    index("idx_business_leads_added_date").on(t.addedDate),
    index("idx_business_leads_stage").on(t.stage),
    index("idx_business_leads_next_date").on(t.nextDate),
  ]
);

export const accounts = pgTable("accounts", {
  id: serial("id").primaryKey(),
  code: varchar("code", { length: 20 }).notNull().unique(),
  name: varchar("name", { length: 120 }).notNull(),
  type: varchar("type", { length: 20 }).notNull(),
  currency: varchar("currency", { length: 10 }).notNull().default("IDR"),
  openingBalance: numeric("opening_balance", { precision: 20, scale: 2 }).notNull().default("0"),
  isBankAccount: boolean("is_bank_account").notNull().default(false),
  isSystemControl: boolean("is_system_control").notNull().default(false),
  nativeOpeningBalance: numeric("native_opening_balance", { precision: 20, scale: 4 }).notNull().default("0"),
  idrOpeningBalance: numeric("idr_opening_balance", { precision: 20, scale: 2 }).notNull().default("0"),
  active: boolean("active").notNull().default(true),
});

export const bookings = pgTable(
  "bookings",
  {
    id: serial("id").primaryKey(),
    reference: varchar("reference", { length: 40 }).notNull().unique(),
    service: varchar("service", { length: 40 }).notNull(),
    description: varchar("description", { length: 240 }).notNull(),
    clientId: integer("client_id").references(() => parties.id),
    vendorId: integer("vendor_id").references(() => parties.id),
    currency: varchar("currency", { length: 10 }).notNull().default("SAR"),
    clientCurrency: varchar("client_currency", { length: 10 }).notNull().default("SAR"),
    vendorCurrency: varchar("vendor_currency", { length: 10 }).notNull().default("SAR"),
    sell: numeric("sell", { precision: 18, scale: 2 }).notNull().default("0"),
    hpp: numeric("hpp", { precision: 18, scale: 2 }).notNull().default("0"),
    serviceDetails: text("service_details"),
    invoiceDate: date("invoice_date").notNull(),
    status: varchar("status", { length: 24 }).notNull().default("Confirmed"),
    clientContractRate: numeric("client_contract_rate", { precision: 18, scale: 6 }),
    vendorContractRate: numeric("vendor_contract_rate", { precision: 18, scale: 6 }),
    rateLockedAt: timestamp("rate_locked_at"),
    arRecognizedAt: timestamp("ar_recognized_at"),
    apRecognizedAt: timestamp("ap_recognized_at"),
    arJournalEntryId: integer("ar_journal_entry_id"),
    apJournalEntryId: integer("ap_journal_entry_id"),
  },
  (t) => [
    index("idx_bookings_client_id").on(t.clientId),
    index("idx_bookings_vendor_id").on(t.vendorId),
    index("idx_bookings_invoice_date").on(t.invoiceDate),
  ]
);

export const payments = pgTable(
  "payments",
  {
    id: serial("id").primaryKey(),
    number: varchar("number", { length: 40 }).notNull().unique(),
    direction: varchar("direction", { length: 10 }).notNull(),
    transactionDate: date("transaction_date").notNull(),
    partyId: integer("party_id").references(() => parties.id).notNull(),
    bookingId: integer("booking_id").references(() => bookings.id),
    description: varchar("description", { length: 240 }).notNull(),
    currency: varchar("currency", { length: 10 }).notNull(),
    amount: numeric("amount", { precision: 18, scale: 2 }).notNull(),
    actualRate: numeric("actual_rate", { precision: 18, scale: 4 }).notNull(),
    baseAmount: numeric("base_amount", { precision: 20, scale: 2 }).notNull(),
    originCurrency: varchar("origin_currency", { length: 10 }),
    originRate: numeric("origin_rate", { precision: 18, scale: 4 }),
    originAmount: numeric("origin_amount", { precision: 18, scale: 2 }),
    method: varchar("method", { length: 40 }).notNull(),
    accountId: integer("account_id").references(() => accounts.id).notNull(),
    adminFee: numeric("admin_fee", { precision: 18, scale: 2 }).notNull().default("0"),
    adminFeeCurrency: varchar("admin_fee_currency", { length: 10 }).notNull().default("IDR"),
    adminFeeRate: numeric("admin_fee_rate", { precision: 18, scale: 4 }).notNull().default("1"),
    adminFeeBaseAmount: numeric("admin_fee_base_amount", { precision: 20, scale: 2 }).notNull().default("0"),
    adminFeeAllocationAccountId: integer("admin_fee_allocation_account_id").references(() => accounts.id),
    sourceAccountId: integer("source_account_id").references(() => accounts.id),
    sourceAccountName: varchar("source_account_name", { length: 180 }),
    destinationAccountId: integer("destination_account_id").references(() => accounts.id),
    destinationAccountName: varchar("destination_account_name", { length: 180 }),
    termin: integer("termin"),
    approvalStatus: varchar("approval_status", { length: 20 }).notNull().default("APPROVED"),
    notes: text("notes"),
    attachmentName: varchar("attachment_name", { length: 255 }),
    attachmentData: text("attachment_data"),
    grossAmount: numeric("gross_amount", { precision: 18, scale: 4 }),
    feeAmount: numeric("fee_amount", { precision: 18, scale: 4 }).notNull().default("0"),
    netAmount: numeric("net_amount", { precision: 18, scale: 4 }),
    grossBaseIdr: numeric("gross_base_idr", { precision: 20, scale: 2 }),
    feeBaseIdr: numeric("fee_base_idr", { precision: 20, scale: 2 }).notNull().default("0"),
    netBaseIdr: numeric("net_base_idr", { precision: 20, scale: 2 }),
    bankOutflowAmount: numeric("bank_outflow_amount", { precision: 18, scale: 4 }),
    bankOutflowBaseIdr: numeric("bank_outflow_base_idr", { precision: 20, scale: 2 }),
    feeBearer: varchar("fee_bearer", { length: 16 }).notNull().default("NONE"),
    vendorSettlementModel: varchar("vendor_settlement_model", { length: 24 }),
    createdByUid: varchar("created_by_uid", { length: 128 }),
    approvedByUid: varchar("approved_by_uid", { length: 128 }),
    approvedAt: timestamp("approved_at"),
    journalEntryId: integer("journal_entry_id"),
    voidedByPaymentId: integer("voided_by_payment_id"),
    reversesPaymentId: integer("reverses_payment_id"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [
    index("idx_payments_booking_id").on(t.bookingId),
    index("idx_payments_party_id").on(t.partyId),
    index("idx_payments_account_id").on(t.accountId),
    index("idx_payments_transaction_date").on(t.transactionDate),
    index("idx_payments_fee_bearer").on(t.feeBearer),
    index("idx_payments_journal_entry_id").on(t.journalEntryId),
  ]
);

export const remittances = pgTable("remittances", {
  id: serial("id").primaryKey(),
  name: varchar("name", { length: 180 }).notNull(),
  code: varchar("code", { length: 30 }).notNull().unique(),
  status: varchar("status", { length: 20 }).notNull().default("Active"),
  // Company profile
  email: varchar("email", { length: 180 }),
  phone: varchar("phone", { length: 40 }),
  address: varchar("address", { length: 240 }),
  city: varchar("city", { length: 100 }),
  country: varchar("country", { length: 100 }),
  // PIC info
  picName: varchar("pic_name", { length: 140 }),
  picRole: varchar("pic_role", { length: 100 }),
  picPhone: varchar("pic_phone", { length: 40 }),
  picEmail: varchar("pic_email", { length: 180 }),
  // Payout & settlement
  bankName: varchar("bank_name", { length: 120 }),
  bankAccountName: varchar("bank_account_name", { length: 140 }),
  bankAccountNumber: varchar("bank_account_number", { length: 60 }),
  defaultRate: numeric("default_rate", { precision: 18, scale: 4 }),
  minAdminFee: numeric("min_admin_fee", { precision: 18, scale: 2 }).notNull().default("0"),
  adminFeeCurrency: varchar("admin_fee_currency", { length: 10 }).notNull().default("IDR"),
  minExchangeAmountSar: numeric("min_exchange_amount_sar", { precision: 18, scale: 2 }).notNull().default("0"),
  feeNote: varchar("fee_note", { length: 240 }),
});

export const remittanceTransfers = pgTable(
  "remittance_transfers",
  {
    id: serial("id").primaryKey(),
    paymentId: integer("payment_id").references(() => payments.id).notNull().unique(),
    remittanceId: integer("remittance_id").references(() => remittances.id).notNull(),
    status: varchar("status", { length: 20 }).notNull().default("PENDING"),
    workflowStage: varchar("workflow_stage", { length: 32 }).notNull().default("PAID_TO_REMITTANCE"),
    requestedSarAmount: numeric("requested_sar_amount", { precision: 18, scale: 2 }),
    exchangeRate: numeric("exchange_rate", { precision: 18, scale: 4 }),
    adminFeeBaseIdr: numeric("admin_fee_base_idr", { precision: 20, scale: 2 }).notNull().default("0"),
    vendorId: integer("vendor_id").references(() => parties.id),
    vendorName: varchar("vendor_name", { length: 180 }),
    vendorBillingAddress: text("vendor_billing_address"),
    invoiceReference: varchar("invoice_reference", { length: 120 }),
    deliveryNote: text("delivery_note"),
    recipientName: varchar("recipient_name", { length: 140 }),
    sentDate: date("sent_date").notNull(),
    confirmedDate: date("confirmed_date"),
    notes: text("notes"),
  },
  (t) => [index("idx_remittance_transfers_remittance_id").on(t.remittanceId)]
);

export const appSettings = pgTable("app_settings", {
  key: varchar("key", { length: 60 }).primaryKey(),
  value: text("value").notNull(),
});

export const documents = pgTable(
  "documents",
  {
    id: serial("id").primaryKey(),
    documentNumber: varchar("document_number", { length: 120 }).notNull().unique(),
    documentType: varchar("document_type", { length: 24 }).notNull(),
    bookingId: integer("booking_id").references(() => bookings.id).notNull(),
    partyId: integer("party_id").references(() => parties.id),
    title: varchar("title", { length: 180 }).notNull(),
    description: text("description"),
    issueDate: date("issue_date").notNull(),
    fileName: varchar("file_name", { length: 255 }),
    mimeType: varchar("mime_type", { length: 120 }),
    fileSize: integer("file_size"),
    fileData: text("file_data"),
    invoiceData: text("invoice_data"),
    isFinalized: boolean("is_finalized").notNull().default(false),
    version: integer("version").notNull().default(1),
    issuedAt: timestamp("issued_at"),
    supersededByDocumentId: integer("superseded_by_document_id"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [
    index("idx_documents_booking_id").on(t.bookingId),
    index("idx_documents_party_id").on(t.partyId),
  ]
);

/* ==========================================================================
   TAMIMA MULTI-CURRENCY ACCOUNTING & GENERAL LEDGER LAYER (PHASE 2)
   --------------------------------------------------------------------------
   Additive PostgreSQL accounting tables supporting:
   - Historical FX rates & period-end FX revaluation
   - Fiscal periods & period-lock controls
   - Double-entry General Ledger (journal_entries + journal_lines)
   - Dedicated Fee Ledger with idempotency & evidence linkage
   - Bank Statement import & reconciliation
   - Dedicated Financial Audit Logs
   ========================================================================== */

export const fxRates = pgTable(
  "fx_rates",
  {
    id: serial("id").primaryKey(),
    baseCurrency: varchar("base_currency", { length: 10 }).notNull(),
    quoteCurrency: varchar("quote_currency", { length: 10 }).notNull().default("IDR"),
    rateType: varchar("rate_type", { length: 24 }).notNull().default("SPOT"),
    rate: numeric("rate", { precision: 18, scale: 6 }).notNull(),
    effectiveDate: date("effective_date").notNull(),
    source: varchar("source", { length: 60 }).notNull().default("MANUAL"),
    createdByUid: varchar("created_by_uid", { length: 128 }),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("uq_fx_rates_pair_type_date").on(t.baseCurrency, t.quoteCurrency, t.rateType, t.effectiveDate),
    index("idx_fx_rates_effective_date").on(t.effectiveDate),
  ]
);

export const fiscalPeriods = pgTable(
  "fiscal_periods",
  {
    id: serial("id").primaryKey(),
    periodCode: varchar("period_code", { length: 7 }).notNull().unique(),
    startDate: date("start_date").notNull(),
    endDate: date("end_date").notNull(),
    status: varchar("status", { length: 16 }).notNull().default("OPEN"),
    closedByUid: varchar("closed_by_uid", { length: 128 }),
    closedAt: timestamp("closed_at"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [index("idx_fiscal_periods_status").on(t.status)]
);

export const journalEntries = pgTable(
  "journal_entries",
  {
    id: serial("id").primaryKey(),
    journalNumber: varchar("journal_number", { length: 40 }).notNull().unique(),
    entryDate: date("entry_date").notNull(),
    fiscalPeriodId: integer("fiscal_period_id").references(() => fiscalPeriods.id).notNull(),
    sourceType: varchar("source_type", { length: 32 }).notNull(),
    sourceId: integer("source_id"),
    description: varchar("description", { length: 280 }).notNull(),
    status: varchar("status", { length: 16 }).notNull().default("POSTED"),
    reversesJournalId: integer("reverses_journal_id"),
    createdByUid: varchar("created_by_uid", { length: 128 }),
    approvedByUid: varchar("approved_by_uid", { length: 128 }),
    approvedAt: timestamp("approved_at"),
    postedByUid: varchar("posted_by_uid", { length: 128 }),
    postedAt: timestamp("posted_at"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [
    index("idx_journal_entries_source").on(t.sourceType, t.sourceId),
    index("idx_journal_entries_entry_date").on(t.entryDate),
    index("idx_journal_entries_period_id").on(t.fiscalPeriodId),
    index("idx_journal_entries_status").on(t.status),
    check("chk_journal_entries_status", sql`${t.status} IN ('DRAFT', 'APPROVED', 'POSTED', 'REVERSED')`),
  ]
);

export const journalLines = pgTable(
  "journal_lines",
  {
    id: serial("id").primaryKey(),
    journalEntryId: integer("journal_entry_id")
      .references(() => journalEntries.id, { onDelete: "restrict" })
      .notNull(),
    lineNo: integer("line_no").notNull(),
    accountId: integer("account_id").references(() => accounts.id).notNull(),
    partyId: integer("party_id").references(() => parties.id),
    bookingId: integer("booking_id").references(() => bookings.id),
    txCurrency: varchar("tx_currency", { length: 10 }).notNull().default("IDR"),
    txDebit: numeric("tx_debit", { precision: 18, scale: 4 }).notNull().default("0"),
    txCredit: numeric("tx_credit", { precision: 18, scale: 4 }).notNull().default("0"),
    fxRate: numeric("fx_rate", { precision: 18, scale: 6 }).notNull().default("1"),
    idrDebit: numeric("idr_debit", { precision: 20, scale: 2 }).notNull().default("0"),
    idrCredit: numeric("idr_credit", { precision: 20, scale: 2 }).notNull().default("0"),
    reconciliationLineId: integer("reconciliation_line_id"),
    clearedAt: timestamp("cleared_at"),
  },
  (t) => [
    uniqueIndex("uq_journal_lines_entry_line_no").on(t.journalEntryId, t.lineNo),
    index("idx_journal_lines_account_id").on(t.accountId),
    index("idx_journal_lines_booking_id").on(t.bookingId),
    index("idx_journal_lines_party_id").on(t.partyId),
  ]
);

export const feeLedger = pgTable(
  "fee_ledger",
  {
    id: serial("id").primaryKey(),
    feeNumber: varchar("fee_number", { length: 40 }).notNull().unique(),
    sourcePaymentId: integer("source_payment_id").references(() => payments.id),
    remittanceId: integer("remittance_id").references(() => remittances.id),
    bookingId: integer("booking_id").references(() => bookings.id),
    feeCategory: varchar("fee_category", { length: 32 }).notNull().default("BANK_WIRE"),
    feeBearer: varchar("fee_bearer", { length: 16 }).notNull(),
    currency: varchar("currency", { length: 10 }).notNull().default("IDR"),
    amount: numeric("amount", { precision: 18, scale: 4 }).notNull(),
    fxRate: numeric("fx_rate", { precision: 18, scale: 6 }).notNull().default("1"),
    idrAmount: numeric("idr_amount", { precision: 20, scale: 2 }).notNull(),
    allocationAccountId: integer("allocation_account_id").references(() => accounts.id),
    evidenceRef: varchar("evidence_ref", { length: 180 }).notNull(),
    evidenceFileName: varchar("evidence_file_name", { length: 255 }),
    evidenceFileData: text("evidence_file_data"),
    clientAuthRef: varchar("client_auth_ref", { length: 180 }),
    clientAuthorizedByUid: varchar("client_authorized_by_uid", { length: 128 }),
    clientAuthorizedAt: timestamp("client_authorized_at"),
    clientInvoiceDocumentId: integer("client_invoice_document_id").references(() => documents.id),
    clientInvoiceLineId: varchar("client_invoice_line_id", { length: 80 }),
    journalEntryId: integer("journal_entry_id").references(() => journalEntries.id),
    status: varchar("status", { length: 16 }).notNull().default("POSTED"),
    idempotencyKey: varchar("idempotency_key", { length: 120 }).notNull().unique(),
    legacyMigrated: boolean("legacy_migrated").notNull().default(false),
    notes: text("notes"),
    createdByUid: varchar("created_by_uid", { length: 128 }),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [
    index("idx_fee_ledger_source_payment_id").on(t.sourcePaymentId),
    index("idx_fee_ledger_booking_id").on(t.bookingId),
    index("idx_fee_ledger_bearer_status").on(t.feeBearer, t.status),
  ]
);

export const fxRevaluations = pgTable(
  "fx_revaluations",
  {
    id: serial("id").primaryKey(),
    fiscalPeriodId: integer("fiscal_period_id").references(() => fiscalPeriods.id).notNull(),
    revaluationDate: date("revaluation_date").notNull(),
    usdClosingRate: numeric("usd_closing_rate", { precision: 18, scale: 6 }).notNull(),
    sarClosingRate: numeric("sar_closing_rate", { precision: 18, scale: 6 }).notNull(),
    totalGainLossIdr: numeric("total_gain_loss_idr", { precision: 20, scale: 2 }).notNull(),
    journalEntryId: integer("journal_entry_id").references(() => journalEntries.id).notNull(),
    autoReversalJournalId: integer("auto_reversal_journal_id"),
    createdByUid: varchar("created_by_uid", { length: 128 }),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [
    index("idx_fx_revaluations_period_id").on(t.fiscalPeriodId),
    index("idx_fx_revaluations_date").on(t.revaluationDate),
  ]
);

export const bankStatements = pgTable(
  "bank_statements",
  {
    id: serial("id").primaryKey(),
    accountId: integer("account_id").references(() => accounts.id).notNull(),
    currency: varchar("currency", { length: 10 }).notNull(),
    statementMonth: varchar("statement_month", { length: 7 }).notNull(),
    openingBalance: numeric("opening_balance", { precision: 20, scale: 4 }).notNull().default("0"),
    closingBalance: numeric("closing_balance", { precision: 20, scale: 4 }).notNull().default("0"),
    status: varchar("status", { length: 16 }).notNull().default("DRAFT"),
    reconciledByUid: varchar("reconciled_by_uid", { length: 128 }),
    reconciledAt: timestamp("reconciled_at"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("uq_bank_statements_account_month").on(t.accountId, t.statementMonth),
    index("idx_bank_statements_status").on(t.status),
  ]
);

export const bankStatementLines = pgTable(
  "bank_statement_lines",
  {
    id: serial("id").primaryKey(),
    statementId: integer("statement_id")
      .references(() => bankStatements.id, { onDelete: "cascade" })
      .notNull(),
    lineNo: integer("line_no").notNull(),
    txDate: date("tx_date").notNull(),
    reference: varchar("reference", { length: 120 }),
    description: varchar("description", { length: 280 }).notNull(),
    debit: numeric("debit", { precision: 18, scale: 4 }).notNull().default("0"),
    credit: numeric("credit", { precision: 18, scale: 4 }).notNull().default("0"),
    matchStatus: varchar("match_status", { length: 16 }).notNull().default("UNMATCHED"),
    matchedPaymentId: integer("matched_payment_id").references(() => payments.id),
    matchedJournalLineId: integer("matched_journal_line_id"),
    feeLedgerId: integer("fee_ledger_id").references(() => feeLedger.id),
    matchedAt: timestamp("matched_at"),
    matchedByUid: varchar("matched_by_uid", { length: 128 }),
  },
  (t) => [
    uniqueIndex("uq_bank_stmt_lines_stmt_line").on(t.statementId, t.lineNo),
    index("idx_bank_stmt_lines_status").on(t.matchStatus),
    index("idx_bank_stmt_lines_payment_id").on(t.matchedPaymentId),
  ]
);

export const accountingAuditLogs = pgTable(
  "accounting_audit_logs",
  {
    id: serial("id").primaryKey(),
    entityType: varchar("entity_type", { length: 40 }).notNull(),
    entityId: integer("entity_id"),
    action: varchar("action", { length: 40 }).notNull(),
    actorUid: varchar("actor_uid", { length: 128 }),
    actorEmail: varchar("actor_email", { length: 180 }),
    beforeJson: text("before_json"),
    afterJson: text("after_json"),
    reason: text("reason"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [
    index("idx_acc_audit_entity").on(t.entityType, t.entityId),
    index("idx_acc_audit_created_at").on(t.createdAt),
  ]
);

/* ==========================================================================
   HHR (Haramain High Speed Railway) — ISOLATED DATA LAYER (PHASE 1)
   --------------------------------------------------------------------------
   Additive only. Existing tables above are untouched.
   Grouping hierarchy:  HHR Booking (booking_code)
                          -> HHR Passengers
                          -> HHR Tickets
                          -> HHR Source Documents
                          -> HHR QR Assets (original QR preserved per ticket)
   `booking_code` is the primary grouping key.
   Optional link to the existing operational booking (`bookings.id`) keeps the
   module backward-compatible without duplicating booking/passenger data.
   ========================================================================== */

export const hhrBookings = pgTable("hhr_bookings", {
  id: serial("id").primaryKey(),
  // Normalized, unique grouping key; exact source spelling is kept separately below.
  bookingCode: varchar("booking_code", { length: 60 }).notNull().unique(),
  // Exact first source value; per-page values are also kept on hhr_reconciliations.
  originalBookingCode: text("original_booking_code"),
  source: varchar("source", { length: 24 }).notNull().default("MANUAL"),
  bookingId: integer("booking_id").references(() => bookings.id),
  clientId: integer("client_id").references(() => parties.id),
  vendorId: integer("vendor_id").references(() => parties.id),
  route: varchar("route", { length: 120 }),
  departureDate: date("departure_date"),
  serviceClass: varchar("service_class", { length: 40 }),
  currency: varchar("currency", { length: 10 }).notNull().default("SAR"),
  totalSeats: integer("total_seats").notNull().default(0),
  status: varchar("status", { length: 24 }).notNull().default("DRAFT"),
  notes: text("notes"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const hhrPassengers = pgTable("hhr_passengers", {
  id: serial("id").primaryKey(),
  hhrBookingId: integer("hhr_booking_id").references(() => hhrBookings.id, { onDelete: "cascade" }).notNull(),
  fullName: varchar("full_name", { length: 180 }).notNull(),
  // Stable within one Booking Code group; nullable for backward compatibility with older rows.
  passengerIndex: integer("passenger_index"),
  passportNumber: varchar("passport_number", { length: 60 }),
  nationality: varchar("nationality", { length: 80 }),
  dateOfBirth: date("date_of_birth"),
  gender: varchar("gender", { length: 12 }),
  seatNumber: varchar("seat_number", { length: 20 }),
  pnr: varchar("pnr", { length: 40 }),
  status: varchar("status", { length: 24 }).notNull().default("REGISTERED"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  uniqueIndex("hhr_passenger_booking_index_idx").on(table.hhrBookingId, table.passengerIndex),
]);

export const hhrTickets = pgTable("hhr_tickets", {
  id: serial("id").primaryKey(),
  hhrBookingId: integer("hhr_booking_id").references(() => hhrBookings.id, { onDelete: "cascade" }).notNull(),
  hhrPassengerId: integer("hhr_passenger_id").references(() => hhrPassengers.id, { onDelete: "set null" }),
  // Primary source document for this ticket. Additional/duplicate source pages remain on hhr_reconciliations.
  sourceDocumentId: integer("source_document_id").references((): AnyPgColumn => hhrSourceDocuments.id, { onDelete: "set null" }),
  // Normalized unique lookup value plus the exact ticket-number text seen on the source page.
  ticketNumber: varchar("ticket_number", { length: 60 }).notNull().unique(),
  originalTicketNumber: text("original_ticket_number"),
  pnr: varchar("pnr", { length: 40 }),
  route: varchar("route", { length: 120 }),
  departureDate: date("departure_date"),
  arrivalDate: date("arrival_date"),
  serviceClass: varchar("service_class", { length: 40 }),
  carriage: varchar("carriage", { length: 20 }),
  seat: varchar("seat", { length: 20 }),
  status: varchar("status", { length: 24 }).notNull().default("ISSUED"),
  fareCurrency: varchar("fare_currency", { length: 10 }).notNull().default("SAR"),
  fareAmount: numeric("fare_amount", { precision: 18, scale: 2 }).notNull().default("0"),
  // PHASE 5 — additive, nullable: ticket details read from the ticket itself.
  trainNumber: varchar("train_number", { length: 20 }),
  departureTime: varchar("departure_time", { length: 5 }),
  arrivalTime: varchar("arrival_time", { length: 5 }),
  seatType: varchar("seat_type", { length: 24 }),
  vatAmount: numeric("vat_amount", { precision: 18, scale: 2 }),
  totalAmount: numeric("total_amount", { precision: 18, scale: 2 }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("idx_hhr_tickets_booking_id").on(table.hhrBookingId),
  index("idx_hhr_tickets_passenger_id").on(table.hhrPassengerId),
]);

export const hhrSourceDocuments = pgTable("hhr_source_documents", {
  id: serial("id").primaryKey(),
  hhrBookingId: integer("hhr_booking_id").references(() => hhrBookings.id, { onDelete: "cascade" }).notNull(),
  documentType: varchar("document_type", { length: 24 }).notNull(),
  // `fileName` is the safe display/download name; this keeps the exact browser-supplied filename.
  originalFileName: text("original_file_name"),
  fileName: varchar("file_name", { length: 255 }),
  uploadedBy: varchar("uploaded_by", { length: 120 }),
  pageCount: integer("page_count"),
  processingStatus: varchar("processing_status", { length: 24 }).notNull().default("UPLOADED"),
  mimeType: varchar("mime_type", { length: 120 }),
  fileSize: integer("file_size"),
  fileData: text("file_data"),
  checksum: varchar("checksum", { length: 64 }),
  source: varchar("source", { length: 24 }).notNull().default("IMPORT"),
  notes: text("notes"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("idx_hhr_source_docs_booking_id").on(table.hhrBookingId),
]);

export const hhrQrAssets = pgTable("hhr_qr_assets", {
  id: serial("id").primaryKey(),
  // Nullable since PHASE 3: a QR is extracted from a source document BEFORE any ticket exists.
  hhrTicketId: integer("hhr_ticket_id").references(() => hhrTickets.id, { onDelete: "cascade" }),
  // PHASE 3 — QR extraction (stored separately; immutable once written, enforced by DB trigger).
  hhrBookingId: integer("hhr_booking_id").references(() => hhrBookings.id, { onDelete: "cascade" }),
  sourceDocumentId: integer("source_document_id").references(() => hhrSourceDocuments.id, { onDelete: "cascade" }),
  qrOriginalImage: text("qr_original_image"),
  qrImageMime: varchar("qr_image_mime", { length: 60 }),
  qrImageSize: integer("qr_image_size"),
  qrImageChecksum: varchar("qr_image_checksum", { length: 64 }),
  qrRawPayload: text("qr_raw_payload"),
  qrPayloadB64: text("qr_payload_b64"),
  qrPayloadChecksum: varchar("qr_payload_checksum", { length: 64 }),
  qrPage: integer("qr_page"),
  qrIndex: integer("qr_index"),
  qrDecodeStatus: varchar("qr_decode_status", { length: 24 }),
  qrBbox: text("qr_bbox"),
  originalPayload: text("original_payload"),
  fileName: varchar("file_name", { length: 255 }),
  mimeType: varchar("mime_type", { length: 120 }),
  fileSize: integer("file_size"),
  fileData: text("file_data"),
  checksum: varchar("checksum", { length: 64 }),
  isOriginal: boolean("is_original").notNull().default(true),
  capturedAt: timestamp("captured_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  // One record per (source document, page, QR position). NULL columns (legacy ticket-bound rows) never collide.
  uniqueIndex("hhr_qr_doc_page_idx").on(table.sourceDocumentId, table.qrPage, table.qrIndex),
  index("idx_hhr_qr_ticket_id").on(table.hhrTicketId),
  index("idx_hhr_qr_booking_id").on(table.hhrBookingId),
]);

/* ==========================================================================
   HHR OCR RESULTS (PHASE 4)
   One row per (source document, page). Stored in its OWN table so QR assets
   (hhr_qr_assets) are never touched by OCR. The raw OCR output is immutable
   (DB trigger); only the normalized result may be corrected later.
   ========================================================================== */
export const hhrOcrResults = pgTable("hhr_ocr_results", {
  id: serial("id").primaryKey(),
  hhrBookingId: integer("hhr_booking_id").references(() => hhrBookings.id, { onDelete: "cascade" }).notNull(),
  sourceDocumentId: integer("source_document_id").references(() => hhrSourceDocuments.id, { onDelete: "cascade" }).notNull(),
  page: integer("page").notNull(),
  pagesTotal: integer("pages_total").notNull().default(1),
  ocrStatus: varchar("ocr_status", { length: 16 }).notNull(),
  engine: varchar("engine", { length: 16 }).notNull(),
  lang: varchar("lang", { length: 16 }),
  rawText: text("raw_text"),
  rawJson: text("raw_json"),
  normalizedJson: text("normalized_json"),
  fieldsFound: integer("fields_found").notNull().default(0),
  meanConfidence: numeric("mean_confidence", { precision: 5, scale: 2 }),
  pageWidth: integer("page_width"),
  pageHeight: integer("page_height"),
  renderScale: numeric("render_scale", { precision: 8, scale: 3 }),
  durationMs: integer("duration_ms"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  uniqueIndex("hhr_ocr_doc_page_idx").on(table.sourceDocumentId, table.page),
  index("idx_hhr_ocr_booking_id").on(table.hhrBookingId),
]);


/* ==========================================================================
   HHR RECONCILIATION (PHASE 5)
   QR (hhr_qr_assets) + OCR (hhr_ocr_results) + existing booking data
   -> one row per ticket page: VERIFIED | REVIEW_REQUIRED.
   Derived data only: it never modifies the QR / OCR / source-document rows it reads.
   ========================================================================== */
export const hhrReconciliations = pgTable("hhr_reconciliations", {
  id: serial("id").primaryKey(),
  // The HHR booking (booking code) the ticket is grouped under. May differ from the upload group.
  hhrBookingId: integer("hhr_booking_id").references(() => hhrBookings.id, { onDelete: "set null" }),
  sourceDocumentId: integer("source_document_id").notNull(),
  ocrResultId: integer("ocr_result_id").references(() => hhrOcrResults.id, { onDelete: "cascade" }).notNull(),
  page: integer("page").notNull(),
  // Normalized grouping/search values and the exact OCR/source strings coexist.
  bookingCode: varchar("booking_code", { length: 60 }),
  originalBookingCode: text("original_booking_code"),
  ticketNumber: varchar("ticket_number", { length: 60 }),
  originalTicketNumber: text("original_ticket_number"),
  ticketId: integer("ticket_id").references(() => hhrTickets.id, { onDelete: "set null" }),
  // Primary QR identity match. `qrAssetIds` below retains every QR found on the page.
  originalQrAssetId: integer("original_qr_asset_id").references(() => hhrQrAssets.id, { onDelete: "set null" }),
  passengerId: integer("passenger_id").references(() => hhrPassengers.id, { onDelete: "set null" }),
  status: varchar("status", { length: 20 }).notNull(),
  isDuplicate: boolean("is_duplicate").notNull().default(false),
  duplicateOfId: integer("duplicate_of_id"),
  createdBooking: boolean("created_booking").notNull().default(false),
  createdTicket: boolean("created_ticket").notNull().default(false),
  createdPassenger: boolean("created_passenger").notNull().default(false),
  qrState: varchar("qr_state", { length: 16 }).notNull(),
  qrAssetIds: integer("qr_asset_ids").array().notNull().default([]),
  qrChecksums: text("qr_checksums"),
  fileChecksum: varchar("file_checksum", { length: 64 }),
  seatKey: varchar("seat_key", { length: 200 }),
  paxKey: varchar("pax_key", { length: 240 }),
  signatureJson: text("signature_json"),
  checksJson: text("checks_json"),
  baseIssuesJson: text("base_issues_json"),
  dupIssuesJson: text("dup_issues_json"),
  evidenceJson: text("evidence_json"),
  issuesHash: varchar("issues_hash", { length: 40 }),
  evaluationCount: integer("evaluation_count").notNull().default(1),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
  evaluatedAt: timestamp("evaluated_at").defaultNow().notNull(),
}, (table) => [
  foreignKey({
    columns: [table.sourceDocumentId],
    foreignColumns: [hhrSourceDocuments.id],
    name: "hhr_recon_doc_fk",
  }).onDelete("cascade"),
  uniqueIndex("hhr_recon_doc_page_idx").on(table.sourceDocumentId, table.page),
  index("hhr_recon_ticket_number_idx").on(table.ticketNumber),
  index("hhr_recon_booking_idx").on(table.hhrBookingId),
  index("hhr_recon_ticket_id_idx").on(table.ticketId),
]);

// Append-only audit trail: every creation / status change is recorded, never silent.
export const hhrReconciliationLog = pgTable("hhr_reconciliation_log", {
  id: serial("id").primaryKey(),
  reconciliationId: integer("reconciliation_id").notNull(),
  event: varchar("event", { length: 24 }).notNull(),
  fromStatus: varchar("from_status", { length: 20 }),
  toStatus: varchar("to_status", { length: 20 }),
  detail: text("detail"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  foreignKey({
    columns: [table.reconciliationId],
    foreignColumns: [hhrReconciliations.id],
    name: "hhr_recon_log_fk",
  }).onDelete("cascade"),
]);


/* ==========================================================================
   HHR INTERNAL SCAN LOG (PHASE 8)
   Append-only record of every internal Tamima scan/validation attempt:
   ticket, booking, passenger, scanner, gate, timestamp, result.
   This is an internal Tamima validation/simulation layer; it is NOT the
   official HHR backend/gate validation and never changes a QR payload.
   ========================================================================== */
export const hhrScanLog = pgTable("hhr_scan_log", {
  id: serial("id").primaryKey(),
  ticketId: integer("ticket_id").references(() => hhrTickets.id, { onDelete: "set null" }),
  hhrBookingId: integer("hhr_booking_id").references(() => hhrBookings.id, { onDelete: "set null" }),
  passengerId: integer("passenger_id").references(() => hhrPassengers.id, { onDelete: "set null" }),
  qrAssetId: integer("qr_asset_id").references(() => hhrQrAssets.id, { onDelete: "set null" }),
  ticketNumber: varchar("ticket_number", { length: 60 }),
  bookingCode: varchar("booking_code", { length: 60 }),
  payloadRaw: text("payload_raw"),
  payloadChecksum: varchar("payload_checksum", { length: 64 }),
  matchedBy: varchar("matched_by", { length: 20 }),
  scanner: varchar("scanner", { length: 120 }).notNull(),
  gate: varchar("gate", { length: 120 }).notNull(),
  scanDate: date("scan_date").notNull(),
  scanAt: timestamp("scan_at").defaultNow().notNull(),
  travelDate: date("travel_date"),
  expectedRoute: varchar("expected_route", { length: 120 }),
  result: varchar("result", { length: 20 }).notNull(),
  duplicateOfScanId: integer("duplicate_of_scan_id"),
  detail: text("detail"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("hhr_scan_log_ticket_idx").on(table.ticketId),
  index("hhr_scan_log_result_idx").on(table.result),
  index("hhr_scan_log_scan_at_idx").on(table.scanAt),
]);


/* ==========================================================================
   HHR AUDIT LOG (PHASE 9)
   Additive audit trail for HHR events that were not recorded anywhere else:
   upload, QR/OCR extraction, manual review, booking/passenger/ticket creation,
   print, PDF export. QR scans and gate results stay in hhr_scan_log and
   reconciliation events stay in hhr_reconciliation_log — those existing audit
   records are REUSED (read) by the audit view, never altered or duplicated.
   Booking / passenger / ticket ids are kept as soft references (denormalized
   names stay readable even after a record is removed).
   ========================================================================== */
export const hhrAuditLog = pgTable("hhr_audit_log", {
  id: serial("id").primaryKey(),
  event: varchar("event", { length: 30 }).notNull(),
  entityType: varchar("entity_type", { length: 20 }),
  entityId: integer("entity_id"),
  bookingId: integer("booking_id").references(() => hhrBookings.id, { onDelete: "set null" }),
  passengerId: integer("passenger_id").references(() => hhrPassengers.id, { onDelete: "set null" }),
  ticketId: integer("ticket_id").references(() => hhrTickets.id, { onDelete: "set null" }),
  sourceDocumentId: integer("source_document_id").references(() => hhrSourceDocuments.id, { onDelete: "set null" }),
  bookingCode: varchar("booking_code", { length: 60 }),
  ticketNumber: varchar("ticket_number", { length: 60 }),
  passengerName: varchar("passenger_name", { length: 180 }),
  actor: varchar("actor", { length: 120 }).notNull(),
  gate: varchar("gate", { length: 120 }),
  result: varchar("result", { length: 24 }),
  detail: text("detail"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("hhr_audit_log_event_idx").on(table.event),
  index("hhr_audit_log_created_idx").on(table.createdAt),
]);

/* ==========================================================================
   UMRAH OPERATIONS (MIGRATION 0002 — ADDITIVE, REVERSIBLE)
   Reuses bookings, parties, and HHR records without mutating them.
   ========================================================================== */
export const umrahShirkas = pgTable("umrah_shirkas", {
  id: serial("id").primaryKey(),
  code: varchar("code", { length: 40 }).notNull().unique(),
  name: varchar("name", { length: 180 }).notNull(),
  vendorPartyId: integer("vendor_party_id").references(() => parties.id, { onDelete: "set null" }),
  licenseNumber: varchar("license_number", { length: 80 }),
  contactName: varchar("contact_name", { length: 140 }),
  contactPhone: varchar("contact_phone", { length: 40 }),
  city: varchar("city", { length: 80 }),
  country: varchar("country", { length: 80 }).default("Saudi Arabia"),
  status: varchar("status", { length: 24 }).notNull().default("ACTIVE"),
  notes: text("notes"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const umrahGroups = pgTable(
  "umrah_groups",
  {
    id: serial("id").primaryKey(),
    groupCode: varchar("group_code", { length: 40 }).notNull().unique(),
    name: varchar("name", { length: 180 }).notNull(),
    bookingId: integer("booking_id").references(() => bookings.id, { onDelete: "set null" }),
    clientPartyId: integer("client_party_id").references(() => parties.id, { onDelete: "set null" }),
    shirkaId: integer("shirka_id").references(() => umrahShirkas.id, { onDelete: "set null" }),
    hhrBookingId: integer("hhr_booking_id").references(() => hhrBookings.id, { onDelete: "set null" }),
    departureDate: date("departure_date").notNull(),
    returnDate: date("return_date").notNull(),
    paxTarget: integer("pax_target").notNull().default(1),
    leaderName: varchar("leader_name", { length: 140 }),
    leaderPhone: varchar("leader_phone", { length: 40 }),
    status: varchar("status", { length: 24 }).notNull().default("PLANNED"),
    notes: text("notes"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => [
    index("idx_umrah_groups_booking_id").on(t.bookingId),
    index("idx_umrah_groups_departure").on(t.departureDate),
  ]
);

export const umrahPassengers = pgTable(
  "umrah_passengers",
  {
    id: serial("id").primaryKey(),
    groupId: integer("group_id").references(() => umrahGroups.id, { onDelete: "set null" }),
    bookingId: integer("booking_id").references(() => bookings.id, { onDelete: "set null" }),
    hhrPassengerId: integer("hhr_passenger_id").references(() => hhrPassengers.id, { onDelete: "set null" }),
    firestoreManifestId: varchar("firestore_manifest_id", { length: 120 }),
    fullName: varchar("full_name", { length: 180 }).notNull(),
    passportNumber: varchar("passport_number", { length: 60 }),
    passportExpiry: date("passport_expiry"),
    visaNumber: varchar("visa_number", { length: 60 }),
    gender: varchar("gender", { length: 12 }),
    nationality: varchar("nationality", { length: 80 }),
    phone: varchar("phone", { length: 40 }),
    roomPreference: varchar("room_preference", { length: 40 }),
    specialNeeds: text("special_needs"),
    status: varchar("status", { length: 24 }).notNull().default("REGISTERED"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => [
    index("idx_umrah_passengers_group_id").on(t.groupId),
    index("idx_umrah_passengers_hhr_id").on(t.hhrPassengerId),
    index("idx_umrah_passengers_passport").on(t.passportNumber),
  ]
);

export const umrahHotels = pgTable("umrah_hotels", {
  id: serial("id").primaryKey(),
  name: varchar("name", { length: 180 }).notNull(),
  city: varchar("city", { length: 60 }).notNull(),
  vendorPartyId: integer("vendor_party_id").references(() => parties.id, { onDelete: "set null" }),
  stars: integer("stars"),
  distance: varchar("distance", { length: 100 }),
  area: varchar("area", { length: 100 }),
  address: varchar("address", { length: 240 }),
  checkInTime: varchar("check_in_time", { length: 10 }).default("16:00"),
  checkOutTime: varchar("check_out_time", { length: 10 }).default("12:00"),
  status: varchar("status", { length: 24 }).notNull().default("ACTIVE"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const umrahHotelStays = pgTable(
  "umrah_hotel_stays",
  {
    id: serial("id").primaryKey(),
    groupId: integer("group_id").references(() => umrahGroups.id, { onDelete: "cascade" }).notNull(),
    hotelId: integer("hotel_id").references(() => umrahHotels.id, { onDelete: "restrict" }).notNull(),
    bookingId: integer("booking_id").references(() => bookings.id, { onDelete: "set null" }),
    city: varchar("city", { length: 60 }).notNull(),
    checkInDate: date("check_in_date").notNull(),
    checkOutDate: date("check_out_date").notNull(),
    actualCheckInAt: timestamp("actual_check_in_at"),
    actualCheckOutAt: timestamp("actual_check_out_at"),
    confirmationNumber: varchar("confirmation_number", { length: 100 }),
    status: varchar("status", { length: 24 }).notNull().default("PLANNED"),
    notes: text("notes"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => [
    index("idx_umrah_stays_group_id").on(t.groupId),
    index("idx_umrah_stays_hotel_dates").on(t.hotelId, t.checkInDate, t.checkOutDate),
  ]
);

export const umrahRooms = pgTable(
  "umrah_rooms",
  {
    id: serial("id").primaryKey(),
    hotelId: integer("hotel_id").references(() => umrahHotels.id, { onDelete: "cascade" }).notNull(),
    roomNumber: varchar("room_number", { length: 40 }).notNull(),
    roomType: varchar("room_type", { length: 30 }).notNull(),
    capacity: integer("capacity").notNull(),
    floor: varchar("floor", { length: 20 }),
    genderPolicy: varchar("gender_policy", { length: 16 }).notNull().default("ANY"),
    status: varchar("status", { length: 24 }).notNull().default("AVAILABLE"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [index("idx_umrah_rooms_hotel_id").on(t.hotelId)]
);

export const umrahRoomAssignments = pgTable(
  "umrah_room_assignments",
  {
    id: serial("id").primaryKey(),
    stayId: integer("stay_id").references(() => umrahHotelStays.id, { onDelete: "cascade" }).notNull(),
    roomId: integer("room_id").references(() => umrahRooms.id, { onDelete: "restrict" }).notNull(),
    groupId: integer("group_id").references(() => umrahGroups.id, { onDelete: "cascade" }).notNull(),
    passengerId: integer("passenger_id").references(() => umrahPassengers.id, { onDelete: "cascade" }).notNull(),
    checkInDate: date("check_in_date").notNull(),
    checkOutDate: date("check_out_date").notNull(),
    actualCheckInAt: timestamp("actual_check_in_at"),
    actualCheckOutAt: timestamp("actual_check_out_at"),
    status: varchar("status", { length: 24 }).notNull().default("ASSIGNED"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => [
    index("idx_umrah_room_assign_room_dates").on(t.roomId, t.checkInDate, t.checkOutDate),
    index("idx_umrah_room_assign_passenger").on(t.passengerId, t.checkInDate, t.checkOutDate),
    index("idx_umrah_room_assign_group").on(t.groupId),
  ]
);

export const umrahFlights = pgTable(
  "umrah_flights",
  {
    id: serial("id").primaryKey(),
    groupId: integer("group_id").references(() => umrahGroups.id, { onDelete: "cascade" }).notNull(),
    bookingId: integer("booking_id").references(() => bookings.id, { onDelete: "set null" }),
    direction: varchar("direction", { length: 16 }).notNull(),
    flightNumber: varchar("flight_number", { length: 30 }).notNull(),
    airline: varchar("airline", { length: 100 }),
    originAirport: varchar("origin_airport", { length: 12 }).notNull(),
    destinationAirport: varchar("destination_airport", { length: 12 }).notNull(),
    scheduledAt: timestamp("scheduled_at").notNull(),
    actualAt: timestamp("actual_at"),
    terminal: varchar("terminal", { length: 24 }),
    gate: varchar("gate", { length: 24 }),
    paxCount: integer("pax_count").notNull().default(1),
    meetingPoint: varchar("meeting_point", { length: 160 }),
    handlerName: varchar("handler_name", { length: 140 }),
    handlerPhone: varchar("handler_phone", { length: 40 }),
    status: varchar("status", { length: 24 }).notNull().default("SCHEDULED"),
    notes: text("notes"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => [
    index("idx_umrah_flights_group_id").on(t.groupId),
    index("idx_umrah_flights_scheduled").on(t.scheduledAt),
  ]
);

export const umrahBuses = pgTable("umrah_buses", {
  id: serial("id").primaryKey(),
  code: varchar("code", { length: 40 }).notNull().unique(),
  plateNumber: varchar("plate_number", { length: 40 }).notNull(),
  operatorName: varchar("operator_name", { length: 140 }).notNull(),
  vendorPartyId: integer("vendor_party_id").references(() => parties.id, { onDelete: "set null" }),
  capacity: integer("capacity").notNull(),
  driverName: varchar("driver_name", { length: 140 }),
  driverPhone: varchar("driver_phone", { length: 40 }),
  busType: varchar("bus_type", { length: 40 }).notNull().default("Coach"),
  status: varchar("status", { length: 24 }).notNull().default("ACTIVE"),
  notes: text("notes"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const umrahBusAssignments = pgTable(
  "umrah_bus_assignments",
  {
    id: serial("id").primaryKey(),
    busId: integer("bus_id").references(() => umrahBuses.id, { onDelete: "restrict" }).notNull(),
    groupId: integer("group_id").references(() => umrahGroups.id, { onDelete: "cascade" }).notNull(),
    passengerId: integer("passenger_id").references(() => umrahPassengers.id, { onDelete: "cascade" }),
    routeLabel: varchar("route_label", { length: 160 }).notNull(),
    departureAt: timestamp("departure_at").notNull(),
    seatNumber: varchar("seat_number", { length: 20 }),
    paxCount: integer("pax_count").notNull().default(1),
    status: varchar("status", { length: 24 }).notNull().default("ASSIGNED"),
    notes: text("notes"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => [
    index("idx_umrah_bus_assign_bus_dep").on(t.busId, t.departureAt),
    index("idx_umrah_bus_assign_group").on(t.groupId),
  ]
);

export const umrahOperationalCosts = pgTable(
  "umrah_operational_costs",
  {
    id: serial("id").primaryKey(),
    groupId: integer("group_id").references(() => umrahGroups.id, { onDelete: "cascade" }).notNull(),
    bookingId: integer("booking_id").references(() => bookings.id, { onDelete: "set null" }),
    vendorPartyId: integer("vendor_party_id").references(() => parties.id, { onDelete: "set null" }),
    category: varchar("category", { length: 32 }).notNull(),
    description: varchar("description", { length: 240 }).notNull(),
    currency: varchar("currency", { length: 10 }).notNull().default("SAR"),
    amount: numeric("amount", { precision: 18, scale: 2 }).notNull().default("0"),
    fxRateToIdr: numeric("fx_rate_to_idr", { precision: 18, scale: 4 }).notNull().default("1"),
    baseAmountIdr: numeric("base_amount_idr", { precision: 20, scale: 2 }).notNull().default("0"),
    costDate: date("cost_date").notNull(),
    paymentStatus: varchar("payment_status", { length: 24 }).notNull().default("PLANNED"),
    reference: varchar("reference", { length: 80 }),
    notes: text("notes"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => [
    index("idx_umrah_costs_group_id").on(t.groupId),
    index("idx_umrah_costs_date").on(t.costDate),
  ]
);

/* ==========================================================================
   TAMIMA ZIARAT, VISA & TRAVEL DOCUMENTS LAYER (MIGRATION 0003)
   --------------------------------------------------------------------------
   Reuses bookings, parties, umrah_shirkas, umrah_groups, umrah_passengers,
   hhr_passengers, and documents — zero duplicate passenger/supplier tables.
   ========================================================================== */

export const travelServiceCatalog = pgTable(
  "travel_service_catalog",
  {
    id: serial("id").primaryKey(),
    code: varchar("code", { length: 48 }).notNull().unique(),
    name: varchar("name", { length: 180 }).notNull(),
    category: varchar("category", { length: 32 }).notNull().default("ZIARAT"),
    city: varchar("city", { length: 80 }),
    durationLabel: varchar("duration_label", { length: 60 }),
    shirkaId: integer("shirka_id").references(() => umrahShirkas.id, { onDelete: "set null" }),
    vendorPartyId: integer("vendor_party_id").references(() => parties.id, { onDelete: "set null" }),
    currency: varchar("currency", { length: 10 }).notNull().default("SAR"),
    providerCost: numeric("provider_cost", { precision: 18, scale: 2 }).notNull().default("0"),
    sellPrice: numeric("sell_price", { precision: 18, scale: 2 }).notNull().default("0"),
    fxRateToIdr: numeric("fx_rate_to_idr", { precision: 18, scale: 4 }).notNull().default("1"),
    providerCostIdr: numeric("provider_cost_idr", { precision: 20, scale: 2 }).notNull().default("0"),
    sellPriceIdr: numeric("sell_price_idr", { precision: 20, scale: 2 }).notNull().default("0"),
    validityDays: integer("validity_days"),
    requiredDocs: text("required_docs"),
    description: text("description"),
    status: varchar("status", { length: 24 }).notNull().default("ACTIVE"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => [
    index("idx_travel_catalog_category").on(t.category),
    index("idx_travel_catalog_shirka").on(t.shirkaId),
  ]
);

export const ziaratPackages = pgTable(
  "ziarat_packages",
  {
    id: serial("id").primaryKey(),
    code: varchar("code", { length: 48 }).notNull().unique(),
    name: varchar("name", { length: 180 }).notNull(),
    serviceCatalogId: integer("service_catalog_id").references(() => travelServiceCatalog.id, { onDelete: "set null" }),
    city: varchar("city", { length: 80 }).notNull().default("Makkah & Madinah"),
    durationDays: integer("duration_days").notNull().default(1),
    minPax: integer("min_pax").notNull().default(1),
    maxPax: integer("max_pax").notNull().default(45),
    shirkaId: integer("shirka_id").references(() => umrahShirkas.id, { onDelete: "set null" }),
    vendorPartyId: integer("vendor_party_id").references(() => parties.id, { onDelete: "set null" }),
    currency: varchar("currency", { length: 10 }).notNull().default("SAR"),
    providerCost: numeric("provider_cost", { precision: 18, scale: 2 }).notNull().default("0"),
    sellPrice: numeric("sell_price", { precision: 18, scale: 2 }).notNull().default("0"),
    fxRateToIdr: numeric("fx_rate_to_idr", { precision: 18, scale: 4 }).notNull().default("1"),
    providerCostIdr: numeric("provider_cost_idr", { precision: 20, scale: 2 }).notNull().default("0"),
    sellPriceIdr: numeric("sell_price_idr", { precision: 20, scale: 2 }).notNull().default("0"),
    highlights: text("highlights"),
    inclusions: text("inclusions"),
    exclusions: text("exclusions"),
    status: varchar("status", { length: 24 }).notNull().default("ACTIVE"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => [index("idx_ziarat_packages_shirka").on(t.shirkaId)]
);

export const ziaratDepartures = pgTable(
  "ziarat_departures",
  {
    id: serial("id").primaryKey(),
    departureCode: varchar("departure_code", { length: 48 }).notNull().unique(),
    packageId: integer("package_id").references(() => ziaratPackages.id, { onDelete: "restrict" }).notNull(),
    bookingId: integer("booking_id").references(() => bookings.id, { onDelete: "set null" }),
    groupId: integer("group_id").references(() => umrahGroups.id, { onDelete: "set null" }),
    shirkaId: integer("shirka_id").references(() => umrahShirkas.id, { onDelete: "set null" }),
    vendorPartyId: integer("vendor_party_id").references(() => parties.id, { onDelete: "set null" }),
    departureDate: date("departure_date").notNull(),
    returnDate: date("return_date").notNull(),
    paxQuota: integer("pax_quota").notNull().default(20),
    paxBooked: integer("pax_booked").notNull().default(0),
    guideName: varchar("guide_name", { length: 140 }),
    guidePhone: varchar("guide_phone", { length: 40 }),
    meetingPoint: varchar("meeting_point", { length: 180 }),
    currency: varchar("currency", { length: 10 }).notNull().default("SAR"),
    providerCostTotal: numeric("provider_cost_total", { precision: 18, scale: 2 }).notNull().default("0"),
    sellPriceTotal: numeric("sell_price_total", { precision: 18, scale: 2 }).notNull().default("0"),
    fxRateToIdr: numeric("fx_rate_to_idr", { precision: 18, scale: 4 }).notNull().default("1"),
    providerCostIdr: numeric("provider_cost_idr", { precision: 20, scale: 2 }).notNull().default("0"),
    sellPriceIdr: numeric("sell_price_idr", { precision: 20, scale: 2 }).notNull().default("0"),
    status: varchar("status", { length: 24 }).notNull().default("PLANNED"),
    notes: text("notes"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => [
    index("idx_ziarat_dep_booking").on(t.bookingId),
    index("idx_ziarat_dep_package").on(t.packageId),
    index("idx_ziarat_dep_dates").on(t.departureDate),
  ]
);

export const visaApplications = pgTable(
  "visa_applications",
  {
    id: serial("id").primaryKey(),
    applicationCode: varchar("application_code", { length: 48 }).notNull().unique(),
    bookingId: integer("booking_id").references(() => bookings.id, { onDelete: "restrict" }).notNull(),
    serviceCatalogId: integer("service_catalog_id").references(() => travelServiceCatalog.id, { onDelete: "set null" }),
    passengerId: integer("passenger_id").references(() => umrahPassengers.id, { onDelete: "set null" }),
    hhrPassengerId: integer("hhr_passenger_id").references(() => hhrPassengers.id, { onDelete: "set null" }),
    applicantName: varchar("applicant_name", { length: 180 }).notNull(),
    passportNumber: varchar("passport_number", { length: 60 }),
    passportExpiry: date("passport_expiry"),
    nationality: varchar("nationality", { length: 80 }),
    visaType: varchar("visa_type", { length: 48 }).notNull().default("UMRAH_VISA"),
    shirkaId: integer("shirka_id").references(() => umrahShirkas.id, { onDelete: "set null" }),
    vendorPartyId: integer("vendor_party_id").references(() => parties.id, { onDelete: "set null" }),
    mofaNumber: varchar("mofa_number", { length: 80 }),
    visaNumber: varchar("visa_number", { length: 80 }),
    submittedDate: date("submitted_date"),
    approvedDate: date("approved_date"),
    issuedDate: date("issued_date"),
    expiryDate: date("expiry_date"),
    currency: varchar("currency", { length: 10 }).notNull().default("SAR"),
    providerCost: numeric("provider_cost", { precision: 18, scale: 2 }).notNull().default("0"),
    sellPrice: numeric("sell_price", { precision: 18, scale: 2 }).notNull().default("0"),
    fxRateToIdr: numeric("fx_rate_to_idr", { precision: 18, scale: 4 }).notNull().default("1"),
    providerCostIdr: numeric("provider_cost_idr", { precision: 20, scale: 2 }).notNull().default("0"),
    sellPriceIdr: numeric("sell_price_idr", { precision: 20, scale: 2 }).notNull().default("0"),
    status: varchar("status", { length: 24 }).notNull().default("DRAFT"),
    notes: text("notes"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => [
    index("idx_visa_app_booking").on(t.bookingId),
    index("idx_visa_app_passenger").on(t.passengerId),
    index("idx_visa_app_expiry").on(t.expiryDate),
    index("idx_visa_app_status").on(t.status),
  ]
);

export const travelDocuments = pgTable(
  "travel_documents",
  {
    id: serial("id").primaryKey(),
    docCode: varchar("doc_code", { length: 60 }).notNull(),
    bookingId: integer("booking_id").references(() => bookings.id, { onDelete: "restrict" }).notNull(),
    visaApplicationId: integer("visa_application_id").references(() => visaApplications.id, { onDelete: "set null" }),
    departureId: integer("departure_id").references(() => ziaratDepartures.id, { onDelete: "set null" }),
    passengerId: integer("passenger_id").references(() => umrahPassengers.id, { onDelete: "set null" }),
    pgDocumentId: integer("pg_document_id").references(() => documents.id, { onDelete: "set null" }),
    docCategory: varchar("doc_category", { length: 32 }).notNull().default("VISA"),
    title: varchar("title", { length: 180 }).notNull(),
    documentNumber: varchar("document_number", { length: 100 }),
    version: integer("version").notNull().default(1),
    parentDocumentId: integer("parent_document_id"),
    isLatest: boolean("is_latest").notNull().default(true),
    issueDate: date("issue_date"),
    expiryDate: date("expiry_date"),
    processingStatus: varchar("processing_status", { length: 24 }).notNull().default("DRAFT"),
    fileName: varchar("file_name", { length: 255 }),
    mimeType: varchar("mime_type", { length: 120 }),
    fileSize: integer("file_size"),
    fileUrl: text("file_url"),
    notes: text("notes"),
    createdByEmail: varchar("created_by_email", { length: 160 }),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => [
    index("idx_travel_docs_booking").on(t.bookingId),
    index("idx_travel_docs_visa_app").on(t.visaApplicationId),
    index("idx_travel_docs_expiry").on(t.expiryDate),
    index("idx_travel_docs_code").on(t.docCode),
  ]
);

export const serviceVouchers = pgTable(
  "service_vouchers",
  {
    id: serial("id").primaryKey(),
    voucherNumber: varchar("voucher_number", { length: 64 }).notNull().unique(),
    voucherType: varchar("voucher_type", { length: 32 }).notNull().default("SERVICE_VOUCHER"),
    bookingId: integer("booking_id").references(() => bookings.id, { onDelete: "restrict" }).notNull(),
    serviceCatalogId: integer("service_catalog_id").references(() => travelServiceCatalog.id, { onDelete: "set null" }),
    departureId: integer("departure_id").references(() => ziaratDepartures.id, { onDelete: "set null" }),
    visaApplicationId: integer("visa_application_id").references(() => visaApplications.id, { onDelete: "set null" }),
    shirkaId: integer("shirka_id").references(() => umrahShirkas.id, { onDelete: "set null" }),
    vendorPartyId: integer("vendor_party_id").references(() => parties.id, { onDelete: "set null" }),
    clientPartyId: integer("client_party_id").references(() => parties.id, { onDelete: "set null" }),
    pgDocumentId: integer("pg_document_id").references(() => documents.id, { onDelete: "set null" }),
    title: varchar("title", { length: 200 }).notNull(),
    serviceDate: date("service_date"),
    validUntil: date("valid_until"),
    issueDate: date("issue_date").notNull(),
    paxCount: integer("pax_count").notNull().default(1),
    confirmationRef: varchar("confirmation_ref", { length: 100 }),
    meetingInfo: text("meeting_info"),
    currency: varchar("currency", { length: 10 }).notNull().default("SAR"),
    providerCost: numeric("provider_cost", { precision: 18, scale: 2 }).notNull().default("0"),
    sellPrice: numeric("sell_price", { precision: 18, scale: 2 }).notNull().default("0"),
    fxRateToIdr: numeric("fx_rate_to_idr", { precision: 18, scale: 4 }).notNull().default("1"),
    providerCostIdr: numeric("provider_cost_idr", { precision: 20, scale: 2 }).notNull().default("0"),
    sellPriceIdr: numeric("sell_price_idr", { precision: 20, scale: 2 }).notNull().default("0"),
    status: varchar("status", { length: 24 }).notNull().default("DRAFT"),
    version: integer("version").notNull().default(1),
    parentVoucherId: integer("parent_voucher_id"),
    isLatest: boolean("is_latest").notNull().default(true),
    issuedAt: timestamp("issued_at"),
    notes: text("notes"),
    createdByEmail: varchar("created_by_email", { length: 160 }),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => [
    index("idx_service_vouchers_booking").on(t.bookingId),
    index("idx_service_vouchers_dep").on(t.departureId),
    index("idx_service_vouchers_visa").on(t.visaApplicationId),
    index("idx_service_vouchers_valid").on(t.validUntil),
  ]
);

export const travelDocAuditLogs = pgTable(
  "travel_doc_audit_logs",
  {
    id: serial("id").primaryKey(),
    entityType: varchar("entity_type", { length: 40 }).notNull(),
    entityId: integer("entity_id").notNull(),
    version: integer("version"),
    action: varchar("action", { length: 40 }).notNull(),
    previousStatus: varchar("previous_status", { length: 32 }),
    newStatus: varchar("new_status", { length: 32 }),
    actorUid: varchar("actor_uid", { length: 128 }),
    actorEmail: varchar("actor_email", { length: 160 }),
    actorRole: varchar("actor_role", { length: 32 }),
    summary: text("summary").notNull(),
    metadataJson: text("metadata_json"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [
    index("idx_travel_doc_audit_entity").on(t.entityType, t.entityId),
    index("idx_travel_doc_audit_created").on(t.createdAt),
  ]
);

/* ==========================================================================
   TAMIMA CENTRALIZED APPROVAL WORKFLOWS & AI/OCR INTAKE (MIGRATION 0004)
   --------------------------------------------------------------------------
   Preserves original uploaded documents immutably and enforces human review
   before financial approval/posting. AI can never independently authorize.
   ========================================================================== */

export const ocrDocumentIntakes = pgTable(
  "ocr_document_intakes",
  {
    id: serial("id").primaryKey(),
    intakeCode: varchar("intake_code", { length: 48 }).notNull().unique(),
    fileSha256: varchar("file_sha256", { length: 64 }).notNull(),
    originalFileName: varchar("original_file_name", { length: 255 }).notNull(),
    mimeType: varchar("mime_type", { length: 120 }).notNull(),
    fileSizeBytes: integer("file_size_bytes").notNull(),
    originalDataBase64: text("original_data_base64").notNull(),
    pgDocumentId: integer("pg_document_id").references(() => documents.id, { onDelete: "set null" }),
    linkedBookingId: integer("linked_booking_id").references(() => bookings.id, { onDelete: "set null" }),
    documentClass: varchar("document_class", { length: 32 }).notNull().default("UNKNOWN"),
    classificationConfidence: numeric("classification_confidence", { precision: 5, scale: 2 }).notNull().default("0"),
    ocrEngine: varchar("ocr_engine", { length: 48 }).notNull().default("TESSERACT"),
    meanConfidence: numeric("mean_confidence", { precision: 5, scale: 2 }),
    rawText: text("raw_text").notNull().default(""),
    qrPayloadsJson: text("qr_payloads_json").notNull().default("[]"),
    extractedFieldsJson: text("extracted_fields_json").notNull().default("{}"),
    correctedFieldsJson: text("corrected_fields_json"),
    validationIssuesJson: text("validation_issues_json").notNull().default("[]"),
    duplicateMatchJson: text("duplicate_match_json").notNull().default("[]"),
    reviewStatus: varchar("review_status", { length: 32 }).notNull().default("NEEDS_REVIEW"),
    reviewedByUid: varchar("reviewed_by_uid", { length: 128 }),
    reviewedByEmail: varchar("reviewed_by_email", { length: 160 }),
    reviewedAt: timestamp("reviewed_at"),
    approvalRequestId: integer("approval_request_id"),
    uploadedByUid: varchar("uploaded_by_uid", { length: 128 }),
    uploadedByEmail: varchar("uploaded_by_email", { length: 160 }),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => [
    index("idx_ocr_intake_sha256").on(t.fileSha256),
    index("idx_ocr_intake_status").on(t.reviewStatus),
    index("idx_ocr_intake_class").on(t.documentClass),
  ]
);

export const approvalRequests = pgTable(
  "approval_requests",
  {
    id: serial("id").primaryKey(),
    requestCode: varchar("request_code", { length: 48 }).notNull().unique(),
    requestType: varchar("request_type", { length: 40 }).notNull(),
    entityType: varchar("entity_type", { length: 32 }).notNull(),
    entityId: integer("entity_id"),
    referenceLabel: varchar("reference_label", { length: 120 }),
    amountIdr: numeric("amount_idr", { precision: 20, scale: 2 }).notNull().default("0"),
    currency: varchar("currency", { length: 10 }).notNull().default("IDR"),
    title: varchar("title", { length: 220 }).notNull(),
    summary: text("summary").notNull().default(""),
    payloadJson: text("payload_json").notNull().default("{}"),
    sourceOrigin: varchar("source_origin", { length: 24 }).notNull().default("MANUAL"),
    ocrIntakeId: integer("ocr_intake_id").references(() => ocrDocumentIntakes.id, { onDelete: "set null" }),
    requiredRole: varchar("required_role", { length: 24 }).notNull().default("finance"),
    status: varchar("status", { length: 24 }).notNull().default("PENDING"),
    requestedByUid: varchar("requested_by_uid", { length: 128 }).notNull(),
    requestedByEmail: varchar("requested_by_email", { length: 160 }),
    requestedAt: timestamp("requested_at").defaultNow().notNull(),
    reviewedByUid: varchar("reviewed_by_uid", { length: 128 }),
    reviewedByEmail: varchar("reviewed_by_email", { length: 160 }),
    reviewedAt: timestamp("reviewed_at"),
    decisionNote: text("decision_note"),
    auditTrailJson: text("audit_trail_json").notNull().default("[]"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => [
    index("idx_approval_requests_status").on(t.status),
    index("idx_approval_requests_type").on(t.requestType),
    index("idx_approval_requests_entity").on(t.entityType, t.entityId),
  ]
);


