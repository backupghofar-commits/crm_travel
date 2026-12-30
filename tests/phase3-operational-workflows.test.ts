import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { computePricingIdr, evaluateDocumentExpiry } from "../src/lib/travel-docs";
import { computeBookingSideProgress } from "../src/lib/calc";

const read = (relPath: string) =>
  fs.readFileSync(path.join(process.cwd(), relPath), "utf8");

describe("Phase 3: Operational Workflows Polish & Guardrails", () => {
  it("ErpDashboardAnalytics filters module cards by role and gates financial CTAs", () => {
    const src = read("src/components/erp-dashboard-analytics.tsx");
    assert.match(src, /filterNavGroupsForRole\(ERP_NAV_GROUPS,\s*userRole,\s*accessMatrix\)/);
    assert.match(src, /canCreateBooking/);
    assert.match(src, /canRecordPayment/);
    assert.match(src, /perms\.financeRead/);
  });

  it("UmrahOpsHub supports viewer read-only gating, standardized states, booking drill-down, and date validation", () => {
    const src = read("src/components/umrah-ops-hub.tsx");
    assert.match(src, /onOpenBooking\?:\s*\(bookingId:\s*number\)\s*=>\s*void/);
    assert.match(src, /const canWrite = currentUserRole !== "viewer"/);
    assert.match(src, /<PageLoadingState/);
    assert.match(src, /<ErrorState/);
    assert.match(src, /<EmptyState/);
    assert.match(src, /groupForm\.returnDate < groupForm\.departureDate/);
    assert.match(src, /stayForm\.checkOutDate <= stayForm\.checkInDate/);
    assert.match(src, /assignRoomForm\.checkOutDate <= assignRoomForm\.checkInDate/);
    assert.match(src, /No flight handling records yet/);
    assert.match(src, /No hotel stays scheduled yet/);
    assert.match(src, /No room assignments yet/);
    assert.match(src, /No buses registered yet/);
    assert.match(src, /No Shirkas registered yet/);
    assert.match(src, /No operational costs recorded yet/);
    assert.match(src, /disabled=\{!canWrite\}/);
    assert.match(src, /\/travel-docs\?tab=visas/);
    assert.match(src, /Open People \/ Jamaah/);
  });

  it("TravelDocsHub provides standardized states, booking drill-downs, Jamaah link, and departure date validation", () => {
    const src = read("src/components/travel-docs-hub.tsx");
    assert.match(src, /<PageLoadingState/);
    assert.match(src, /<ErrorState/);
    assert.match(src, /<EmptyState/);
    assert.match(src, /onOpenBooking\?\.\(/);
    assert.match(src, /v\.passengerId/);
    assert.match(src, /depForm\.returnDate < depForm\.departureDate/);
    assert.match(src, /No Ziarat packages created yet/);
    assert.match(src, /No visa applications yet/);
    assert.match(src, /No tracked travel or visa documents yet/);
    assert.match(src, /No service vouchers or confirmation documents issued yet/);
    assert.match(src, /No Shirkas linked yet/);
    assert.match(src, /No audit history recorded yet/);
  });

  it("BookingModule Parties & Docs links to connected workflows and distinguishes zero-row onboarding vs filtered empty state", () => {
    const src = read("src/components/booking-module.tsx");
    assert.match(src, /\/travel-docs\?tab=visas/);
    assert.match(src, /\/travel-docs\?tab=documents/);
    assert.match(src, /\/travel-docs\?tab=vouchers/);
    assert.match(src, /\/umrah/);
    assert.match(src, /onOpenStorageVault\(selectedBooking\.id\)/);
    assert.match(src, /bookings\.length === 0/);
    assert.match(src, /Belum ada data booking/);
    assert.match(src, /Reset Filter/);
  });

  it("workspace.tsx wires RBAC props, Umrah booking drawer, ServicePage Docs action, and /visa + /other onboarding empty states", () => {
    const src = read("src/components/workspace.tsx");
    assert.match(src, /<ErpDashboardAnalytics[\s\S]*?userRole=\{currentUser\?\.role\}[\s\S]*?canCreateBooking=\{canCreateBooking\}[\s\S]*?canRecordPayment=\{canRecordPayment\}/);
    assert.match(src, /<BookingModule[\s\S]*?onNewBooking=\{canCreateBooking \? \(\) => setBookingModal\(true\) : undefined\}/);
    assert.match(src, /<UmrahOpsHub[\s\S]*?onOpenBooking=\{\(bookingId\) => openBookingDrawer\(bookingId, allBookings\)\}/);
    assert.match(src, /function ServicePage\([\s\S]*?onOpenDocs[\s\S]*?canCreateBooking=true[\s\S]*?canRecordPayment=true[\s\S]*?emptyMeta/);
    assert.match(src, /\{canRecordPayment && <button onClick=\{\(\) => openPayment\("in", b\)\}>Pay In<\/button>\}/);
    assert.match(src, /\{canRecordPayment && <button onClick=\{\(\) => openPayment\("out", b\)\}>Pay Out<\/button>\}/);
    assert.match(src, /Open Visa Applications/);
    assert.match(src, /Open Ziarat Packages/);
    assert.match(src, /<EmptyState[\s\S]*?detail=\{/);
  });

  it("preserves travel-docs HPP/margin math and expiry evaluation", () => {
    const pricing = computePricingIdr({
      currency: "SAR",
      providerCost: 150,
      sellPrice: 200,
      fxRateToIdr: 4300,
    });
    assert.equal(pricing.providerCostIdr, 645000);
    assert.equal(pricing.sellPriceIdr, 860000);
    assert.equal(pricing.marginAmount, 50);
    assert.equal(pricing.marginIdr, 215000);
    assert.equal(pricing.marginPct, 25);

    assert.equal(evaluateDocumentExpiry("2026-12-20", "2026-12-27").state, "EXPIRED");
    assert.equal(evaluateDocumentExpiry("2027-01-10", "2026-12-27").state, "EXPIRING_SOON");
    assert.equal(evaluateDocumentExpiry("2027-03-01", "2026-12-27").state, "VALID");
    assert.equal(evaluateDocumentExpiry(null, "2026-12-27").state, "NO_EXPIRY");
  });

  it("preserves booking HPP/sell side progress calculations", () => {
    const booking = {
      id: 1,
      reference: "BK-TEST-01",
      service: "Visa",
      sell: 1000,
      hpp: 700,
      sellCurrency: "SAR",
      hppCurrency: "SAR",
      exchangeRate: 4300,
      costCurrency: "SAR",
      currency: "SAR",
    } as Parameters<typeof computeBookingSideProgress>[0];
    const payments = [
      {
        id: 10,
        bookingId: 1,
        direction: "in",
        currency: "SAR",
        amount: 400,
        baseAmount: 1720000,
        actualRate: 4300,
        approvalStatus: "approved",
      },
      {
        id: 11,
        bookingId: 1,
        direction: "out",
        currency: "SAR",
        amount: 700,
        baseAmount: 3010000,
        actualRate: 4300,
        approvalStatus: "approved",
      },
    ] as Parameters<typeof computeBookingSideProgress>[1];

    const inProg = computeBookingSideProgress(booking, payments, "in");
    const outProg = computeBookingSideProgress(booking, payments, "out");
    assert.equal(inProg.totalBill, 1000);
    assert.equal(inProg.paidOriginal, 400);
    assert.equal(inProg.remainingOriginal, 600);
    assert.equal(inProg.percentage, 40);
    assert.equal(inProg.isPaid, false);

    assert.equal(outProg.totalBill, 700);
    assert.equal(outProg.paidOriginal, 700);
    assert.equal(outProg.remainingOriginal, 0);
    assert.equal(outProg.percentage, 100);
    assert.equal(outProg.isPaid, true);
  });
});
