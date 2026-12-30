import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { computeBookLedger, type CashDeskAccountLike, type CashDeskPaymentLike } from "../src/lib/cash-desk";

const read = (relPath: string) =>
  fs.readFileSync(path.join(process.cwd(), relPath), "utf8");

describe("Phase 4: Integrated Financial Workflows & Reporting UI", () => {
  it("CashDeskHub links transactions to bookings/GL, gates AR Recovery writes, and surfaces remittance discrepancies", () => {
    const src = read("src/components/cash-desk-hub.tsx");
    assert.match(src, /<PageLoadingState/);
    assert.match(src, /<ErrorState/);
    assert.match(src, /<EmptyState/);
    assert.match(src, /Inspect journal entry in Accounting & GL/);
    assert.match(src, /JE #\$\{r\.journalEntryId\}/);
    assert.match(src, /currentUserRole !== "viewer"/);
    assert.match(src, /discrepancy item/);
    assert.match(src, /tamima-remittance-clearing-/);
  });

  it("ManagementReportsHub enables KPI-to-section/GL drill-downs and highlights revenue variance discrepancies", () => {
    const src = read("src/components/management-reports-hub.tsx");
    assert.match(src, /onClick=\{\(\) => (?:setActiveSection|navigateToSection)\("revenue-hpp"\)\}/);
    assert.match(src, /onClick=\{\(\) => (?:setActiveSection|navigateToSection)\("profitability"\)\}/);
    assert.match(src, /onClick=\{\(\) => onNavigate\("\/payment\/accounting"\)\}/);
    assert.match(src, /onClick=\{\(\) => (?:setActiveSection|navigateToSection)\("cash-bank"\)\}/);
    assert.match(src, /onClick=\{\(\) => (?:setActiveSection|navigateToSection)\("aging"\)\}/);
    assert.match(src, /Variance detected/);
  });

  it("AccountingHub enables GL-to-Journal drill-down, source module links, and bank reconciliation discrepancy banners", () => {
    const src = read("src/components/accounting-hub.tsx");
    assert.match(src, /onNavigate\?:\s*\(path:\s*string\)\s*=>\s*void/);
    assert.match(src, /col\.key === "journalNumber"/);
    assert.match(src, /setActiveTab\("journals"\)/);
    assert.match(src, /setExpandedJournals/);
    assert.match(src, /Open source module/);
    assert.match(src, /Discrepancy requires review:/);
    assert.match(src, /no automatic adjustments are applied/);
  });

  it("ApprovalsOcrHub links approvals to source modules/OCR and shows confidence bands and human-in-the-loop gate", () => {
    const src = read("src/components/approvals-ocr-hub.tsx");
    assert.match(src, /APPROVAL_SOURCE_ROUTE/);
    assert.match(src, /item\.ocrIntakeId/);
    assert.match(src, /selectedIntake\.meanConfidence >= 80/);
    assert.match(src, /View Approval Request #/);
    assert.match(src, /Mark Human-Verified before submitting for financial approval/);
  });

  it("workspace.tsx passes onNavigate to ApprovalsOcrHub and AccountingHub", () => {
    const src = read("src/components/workspace.tsx");
    assert.match(src, /<ApprovalsOcrHub[\s\S]*?onNavigate=\{navigate\}/);
    assert.match(src, /<AccountingHub[\s\S]*?onNavigate=\{navigate\}/);
  });

  it("preserves exact Cashbook equation (Opening + Inflow - Outflow = Closing)", () => {
    const accounts: CashDeskAccountLike[] = [
      { id: 1, code: "1101", name: "Kas Kecil IDR", type: "asset", currency: "IDR", openingBalance: 0, isBankAccount: false, active: true },
    ];
    const payments: CashDeskPaymentLike[] = [
      {
        id: 1,
        number: "PAY-IN-001",
        transactionDate: "2026-12-01",
        direction: "in",
        partyId: 10,
        bookingId: 100,
        accountId: 1,
        currency: "SAR",
        amount: 1000,
        actualRate: 4300,
        baseAmount: 4300000,
        method: "Cash",
        approvalStatus: "APPROVED",
        description: "Client settlement",
        notes: "",
      },
      {
        id: 2,
        number: "PAY-OUT-001",
        transactionDate: "2026-12-05",
        direction: "out",
        partyId: 20,
        bookingId: 100,
        accountId: 1,
        currency: "SAR",
        amount: 500,
        actualRate: 4300,
        baseAmount: 2150000,
        method: "Cash",
        approvalStatus: "APPROVED",
        description: "Vendor settlement",
        notes: "",
      },
    ];

    const ledger = computeBookLedger({
      bookType: "CASHBOOK",
      accounts,
      payments,
      parties: [
        { id: 10, code: "CL-001", name: "Client A", kind: "client" },
        { id: 20, code: "VN-001", name: "Vendor B", kind: "vendor" },
      ],
      bookings: [
        {
          id: 100,
          reference: "BK-100",
          service: "Hotel",
          description: "Makkah Hotel",
          clientId: 10,
          vendorId: 20,
          currency: "SAR",
          clientCurrency: "SAR",
          vendorCurrency: "SAR",
          sell: 1000,
          hpp: 500,
          invoiceDate: "2026-12-01",
          status: "CONFIRMED",
          clientContractRate: 4300,
          vendorContractRate: 4300,
        },
      ],
      fromDate: "2026-12-01",
      toDate: "2026-12-31",
    });

    assert.equal(ledger.openingBalanceIdr, 0);
    assert.equal(ledger.totalInflowIdr, 4300000);
    assert.equal(ledger.totalOutflowIdr, 2150000);
    assert.equal(ledger.closingBalanceIdr, 2150000);
    assert.equal(ledger.equationBalanced, true);
    assert.equal(ledger.rows.length, 2);
  });
});
