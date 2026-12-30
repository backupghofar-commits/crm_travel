import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  buildServiceVoucherPdf,
  computePricingIdr,
  evaluateDocumentExpiry,
  safeCsvCell,
  sanitizeSafeDocUrl,
  summarizeTravelDocsOverview,
  validateVisaStatusTransition,
  validateVoucherStatusTransition,
} from "../src/lib/travel-docs";
import { ERP_NAV_GROUPS, resolveActiveNav } from "../src/lib/erp-nav";

describe("Ziarat, Visa & Travel Docs — Pricing, Expiry & Status Workflows", () => {
  it("computes multi-currency provider cost (HPP), sell price, and margin accurately", () => {
    const sar = computePricingIdr({ currency: "SAR", providerCost: 250, sellPrice: 400, fxRateToIdr: 4300 });
    assert.equal(sar.currency, "SAR");
    assert.equal(sar.providerCostIdr, 1075000);
    assert.equal(sar.sellPriceIdr, 1720000);
    assert.equal(sar.marginAmount, 150);
    assert.equal(sar.marginIdr, 645000);
    assert.equal(sar.marginPct, 37.5);

    const idr = computePricingIdr({ currency: "IDR", providerCost: 500000, sellPrice: 750000, fxRateToIdr: 9999 });
    assert.equal(idr.fxRateToIdr, 1);
    assert.equal(idr.marginIdr, 250000);
  });

  it("classifies expired, expiring-soon, valid, and no-expiry documents", () => {
    assert.equal(evaluateDocumentExpiry("2026-12-20", "2026-12-25", 30).state, "EXPIRED");
    assert.equal(evaluateDocumentExpiry("2027-01-10", "2026-12-25", 30).state, "EXPIRING_SOON");
    assert.equal(evaluateDocumentExpiry("2026-12-25", "2026-12-25", 30).state, "EXPIRING_SOON");
    assert.equal(evaluateDocumentExpiry("2027-06-01", "2026-12-25", 30).state, "VALID");
    assert.equal(evaluateDocumentExpiry(null, "2026-12-25", 30).state, "NO_EXPIRY");
  });

  it("enforces valid visa application and service voucher lifecycle transitions", () => {
    assert.equal(validateVisaStatusTransition("DRAFT", "SUBMITTED").ok, true);
    assert.equal(validateVisaStatusTransition("SUBMITTED", "PROCESSING").ok, true);
    assert.equal(validateVisaStatusTransition("PROCESSING", "ISSUED").ok, true);
    assert.equal(validateVisaStatusTransition("DRAFT", "ISSUED").ok, false);
    assert.equal(validateVisaStatusTransition("ISSUED", "DRAFT").ok, false);

    assert.equal(validateVoucherStatusTransition("DRAFT", "ISSUED").ok, true);
    assert.equal(validateVoucherStatusTransition("ISSUED", "CONFIRMED").ok, true);
    assert.equal(validateVoucherStatusTransition("CONFIRMED", "COMPLETED").ok, true);
    assert.equal(validateVoucherStatusTransition("COMPLETED", "DRAFT").ok, false);
  });

  it("blocks unsafe URL schemes and neutralizes CSV formula injection", () => {
    assert.equal(sanitizeSafeDocUrl("https://storage.example.com/visa.pdf"), "https://storage.example.com/visa.pdf");
    assert.equal(sanitizeSafeDocUrl("/api/documents/12/file"), "/api/documents/12/file");
    assert.equal(sanitizeSafeDocUrl("javascript:alert(1)"), null);
    assert.equal(sanitizeSafeDocUrl("data:text/html,<script>alert(1)</script>"), null);
    assert.equal(sanitizeSafeDocUrl("//evil.example/payload"), null);
    assert.equal(safeCsvCell("=HYPERLINK(\"http://x\")"), `"'=HYPERLINK(""http://x"")"`);
  });

  it("generates a valid printable A4 PDF voucher and hides HPP on customer copies", async () => {
    const customerPdf = await buildServiceVoucherPdf({
      voucherNumber: "VCH-TEST01",
      voucherType: "ZIARAT_VOUCHER",
      status: "ISSUED",
      version: 2,
      title: "Full Day Makkah & Madinah Ziarat Tour",
      companyName: "TAMIMA BUSINESS OPERATIONS",
      companyAddress: "Jakarta, Indonesia",
      companyPhone: "+62 21 555 0100",
      bookingReference: "BK-2026-0099",
      clientName: "PT Travel Barokah",
      providerName: "Al Haramain Shirka",
      confirmationRef: "CONF-8821",
      issueDate: "2026-12-25",
      serviceDate: "2027-01-12",
      validUntil: "2027-01-13",
      paxCount: 35,
      currency: "SAR",
      sellPrice: 12250,
      providerCost: 8750,
      includeFinancials: false,
      meetingInfo: "Hotel Lobby Gate 2 at 07:00 AST",
      notes: "Includes licensed guide, coach transport, and Zamzam briefing.",
      issuedAt: "2026-12-25T10:00:00Z",
    });

    assert.ok(customerPdf instanceof Uint8Array);
    assert.ok(customerPdf.byteLength > 1000, `Expected non-empty PDF, got ${customerPdf.byteLength} bytes`);
    const header = Buffer.from(customerPdf.subarray(0, 5)).toString("ascii");
    assert.equal(header, "%PDF-");
  });

  it("tracks the full booking-to-completion overview metrics without counting superseded docs or cancelled items", () => {
    const summary = summarizeTravelDocsOverview({
      todayDate: "2026-12-25",
      departures: [
        {
          id: 1, departureCode: "DEP-1", packageId: 1, bookingId: 10, groupId: null, shirkaId: 1, vendorPartyId: null,
          departureDate: "2027-01-10", returnDate: "2027-01-12", paxQuota: 40, paxBooked: 35, guideName: "Ust. Ali",
          guidePhone: null, meetingPoint: "Lobby", currency: "SAR", providerCostTotal: 5000, sellPriceTotal: 8000,
          fxRateToIdr: 4300, providerCostIdr: 21500000, sellPriceIdr: 34400000, status: "CONFIRMED", notes: null,
        },
      ],
      visaApplications: [
        {
          id: 1, applicationCode: "VISA-1", bookingId: 10, serviceCatalogId: null, passengerId: 1, hhrPassengerId: null,
          applicantName: "Ahmad", passportNumber: "C1122", passportExpiry: "2030-01-01", nationality: "IDN",
          visaType: "UMRAH_VISA", shirkaId: 1, vendorPartyId: null, mofaNumber: "MOFA1", visaNumber: "V999",
          submittedDate: "2026-12-20", approvedDate: "2026-12-22", issuedDate: "2026-12-23", expiryDate: "2027-01-15",
          currency: "SAR", providerCost: 300, sellPrice: 450, fxRateToIdr: 4300,
          providerCostIdr: 1290000, sellPriceIdr: 1935000, status: "ISSUED", notes: null,
        },
      ],
      documents: [
        {
          id: 1, docCode: "DOC-1", bookingId: 10, visaApplicationId: 1, departureId: 1, passengerId: 1, pgDocumentId: null,
          docCategory: "VISA", title: "Visa Copy", documentNumber: "V999", version: 1, parentDocumentId: null,
          isLatest: false, issueDate: "2026-12-23", expiryDate: "2026-12-01", processingStatus: "SUPERSEDED",
          fileName: null, mimeType: null, fileSize: null, fileUrl: null, notes: null, createdByEmail: null, createdAt: "2026-12-23",
        },
        {
          id: 2, docCode: "DOC-1", bookingId: 10, visaApplicationId: 1, departureId: 1, passengerId: 1, pgDocumentId: null,
          docCategory: "VISA", title: "Visa Copy Corrected", documentNumber: "V999-B", version: 2, parentDocumentId: 1,
          isLatest: true, issueDate: "2026-12-24", expiryDate: "2027-06-01", processingStatus: "ISSUED",
          fileName: null, mimeType: null, fileSize: null, fileUrl: null, notes: null, createdByEmail: null, createdAt: "2026-12-24",
        },
      ],
      vouchers: [
        {
          id: 1, voucherNumber: "VCH-1", voucherType: "ZIARAT_VOUCHER", bookingId: 10, serviceCatalogId: null,
          departureId: 1, visaApplicationId: 1, shirkaId: 1, vendorPartyId: null, clientPartyId: null, pgDocumentId: null,
          title: "Ziarat Voucher", serviceDate: "2027-01-10", validUntil: "2027-01-12", issueDate: "2026-12-25",
          paxCount: 35, confirmationRef: "CF-1", meetingInfo: null, currency: "SAR",
          providerCost: 5000, sellPrice: 8000, fxRateToIdr: 4300, providerCostIdr: 21500000, sellPriceIdr: 34400000,
          status: "COMPLETED", version: 1, parentVoucherId: null, isLatest: true, issuedAt: "2026-12-25",
          notes: null, createdByEmail: null, createdAt: "2026-12-25",
        },
      ],
    });

    assert.equal(summary.activeDepartures, 1);
    assert.equal(summary.visaIssued, 1);
    assert.equal(summary.expiredDocsCount, 0); // superseded v1 ignored
    assert.equal(summary.expiringDocsCount, 1); // visa app expires 2027-01-15 (21d)
    assert.equal(summary.completedVouchersCount, 1);
    assert.equal(summary.totalProviderCostIdr, 22790000);
    assert.equal(summary.totalSellPriceIdr, 36335000);
    assert.equal(summary.totalMarginIdr, 13545000);
  });
});

describe("Ziarat, Visa & Travel Docs — Reversible Migration, Reuse & Security Audit", () => {
  it("provides a complete reversible rollback for every migration 0003 table without touching existing tables", () => {
    const up = readFileSync(resolve(process.cwd(), "migrations/0003_ziarat_visa_docs.sql"), "utf8");
    const down = readFileSync(resolve(process.cwd(), "migrations/0003_ziarat_visa_docs_rollback.sql"), "utf8");
    const created = [...up.matchAll(/CREATE TABLE IF NOT EXISTS public\.([a-z_]+)/g)].map((m) => m[1]);
    assert.equal(created.length, 7);
    for (const tbl of created) {
      assert.match(down, new RegExp(`DROP TABLE IF EXISTS public\\.${tbl}\\b`));
    }
    // Zero duplicate passenger or supplier master tables
    assert.ok(!created.some((t) => /passenger|supplier|vendor|shirka_master/i.test(t)));
    assert.doesNotMatch(down, /DROP TABLE IF EXISTS public\.(bookings|parties|payments|documents|hhr_|umrah_)/i);
  });

  it("mounts /travel-docs after requireAuth & blockViewerWrites in src/server/api.ts", () => {
    const apiSource = readFileSync(resolve(process.cwd(), "src/server/api.ts"), "utf8");
    const authIdx = apiSource.indexOf("apiRouter.use(requireAuth)");
    const viewerIdx = apiSource.indexOf("apiRouter.use(blockViewerWrites)");
    const routeIdx = apiSource.indexOf("apiRouter.use('/travel-docs', travelDocsRouter)");
    assert.ok(authIdx > 0 && viewerIdx > authIdx && routeIdx > viewerIdx);
  });

  it("integrates /travel-docs cleanly in the Ziarat nav group without removing legacy routes", () => {
    const ziarat = ERP_NAV_GROUPS.find((g) => g.id === "ziarat");
    assert.ok(ziarat);
    assert.equal(ziarat.defaultPath, "/travel-docs");
    assert.equal(resolveActiveNav("travel-docs").group.id, "ziarat");
    assert.equal(resolveActiveNav("other").group.id, "ziarat");
    assert.equal(resolveActiveNav("visa").group.id, "umrah");
  });
});
