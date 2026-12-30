import assert from "node:assert/strict";
import test from "node:test";
import {
  LEAD_COMPACT_HEADERS,
  LEAD_SOURCES,
  LEAD_STAGES,
  LEAD_PRIORITIES,
  computeLeadAgeDays,
  computeLeadAlert,
  normalizeLeadPayload,
  summarizeLeadDashboard,
  type BusinessLead,
} from "../src/lib/lead-tracker.ts";

test("compact headers match required Business Lead Tracker specification", () => {
  assert.deepEqual([...LEAD_COMPACT_HEADERS], [
    "ID",
    "Added",
    "Contact",
    "Company",
    "Email",
    "Phone",
    "Source",
    "Need / Offer",
    "Value",
    "CCY",
    "Stage",
    "Priority",
    "Last Contact",
    "Next Date",
    "Next Step",
    "Owner",
    "Notes",
    "Age (days)",
    "Alert",
  ]);
  assert.ok(LEAD_SOURCES.includes("LinkedIn"));
  assert.ok(LEAD_STAGES.includes("Qualified"));
  assert.deepEqual([...LEAD_PRIORITIES], ["High", "Medium", "Low"]);
});

test("computeLeadAgeDays calculates whole days from Added date and returns null if blank", () => {
  assert.equal(computeLeadAgeDays(null, "2026-12-14"), null);
  assert.equal(computeLeadAgeDays("", "2026-12-14"), null);
  assert.equal(computeLeadAgeDays("2026-12-14", "2026-12-14"), 0);
  assert.equal(computeLeadAgeDays("2026-12-01", "2026-12-14"), 13);
  // Clamped >= 0 if Added date is in future
  assert.equal(computeLeadAgeDays("2026-12-20", "2026-12-14"), 0);
});

test("computeLeadAlert derives formula-driven manual follow-up alerts", () => {
  assert.equal(
    computeLeadAlert(
      { stage: "Won", addedDate: "2026-12-01", lastContact: null, nextDate: null, nextStep: null },
      "2026-12-14"
    ).code,
    "CLOSED_WON"
  );
  assert.equal(
    computeLeadAlert(
      { stage: "Contacted", addedDate: "2026-12-01", lastContact: "2026-12-10", nextDate: "2026-12-12", nextStep: "Call PIC" },
      "2026-12-14"
    ).label,
    "Overdue (2d)"
  );
  assert.equal(
    computeLeadAlert(
      { stage: "Proposal", addedDate: "2026-12-01", lastContact: "2026-12-11", nextDate: "2026-12-14", nextStep: "Send revised quote" },
      "2026-12-14"
    ).code,
    "DUE_TODAY"
  );
  assert.equal(
    computeLeadAlert(
      { stage: "New", addedDate: "2026-12-14", lastContact: null, nextDate: null, nextStep: null },
      "2026-12-14"
    ).code,
    "NEEDS_PLAN"
  );
  assert.equal(
    computeLeadAlert(
      { stage: "Qualified", addedDate: "2026-11-20", lastContact: "2026-11-25", nextDate: "2026-12-20", nextStep: "Follow up contract" },
      "2026-12-14"
    ).code,
    "STALE"
  );
  assert.equal(
    computeLeadAlert(
      { stage: "Qualified", addedDate: "2026-12-10", lastContact: "2026-12-12", nextDate: "2026-12-18", nextStep: "Confirm room allotment" },
      "2026-12-14"
    ).code,
    "ON_TRACK"
  );
});

test("summarizeLeadDashboard counts only records with Added date and keeps CCY totals unconverted", () => {
  const leads: BusinessLead[] = [
    {
      id: 1,
      leadCode: null, // ID optional
      addedDate: "2026-12-10",
      contact: "Ahmad",
      company: "Al-Fajr Travel",
      email: "ahmad@example.com",
      phone: null,
      source: "Referral",
      needOffer: "Makkah hotel block 20 rooms",
      value: "45000",
      ccy: "SAR",
      stage: "Proposal",
      priority: "High",
      lastContact: "2026-12-12",
      nextDate: "2026-12-14",
      nextStep: "Send proforma",
      owner: "Siti",
      notes: null,
      convertedPartyId: null,
    },
    {
      id: 2,
      leadCode: "LD-002",
      addedDate: "2026-12-11",
      contact: "Budi",
      company: null,
      email: null,
      phone: "+628111",
      source: "Website",
      needOffer: "Umrah visa + bus 35 pax",
      value: "120000000",
      ccy: "IDR",
      stage: "Qualified",
      priority: "Medium",
      lastContact: "2026-12-11",
      nextDate: "2026-12-13",
      nextStep: "Call back",
      owner: "Rizky",
      notes: null,
      convertedPartyId: null,
    },
    {
      id: 3,
      leadCode: "LD-DRAFT",
      addedDate: null, // Not counted on Dashboard because Added date is missing
      contact: "Draft Lead",
      company: null,
      email: null,
      phone: null,
      source: "Other",
      needOffer: "Initial note",
      value: "999999",
      ccy: "SAR",
      stage: "New",
      priority: "Low",
      lastContact: null,
      nextDate: null,
      nextStep: null,
      owner: null,
      notes: null,
      convertedPartyId: null,
    },
  ];

  const sarSummary = summarizeLeadDashboard(leads, "SAR", "2026-12-14");
  assert.equal(sarSummary.totalRecords, 3);
  assert.equal(sarSummary.countedRecords, 2);
  assert.equal(sarSummary.missingAddedCount, 1);
  assert.equal(sarSummary.activeCcy, "SAR");
  assert.equal(sarSummary.activeCcyOpenValue, 45000); // Never converted or merged with IDR
  assert.equal(sarSummary.dueTodayCount, 1);
  assert.equal(sarSummary.overdueCount, 1);
  assert.equal(sarSummary.priorityCounts.High, 1);
  assert.equal(sarSummary.priorityCounts.Medium, 1);
});

test("normalizeLeadPayload allows Contact or Company, optional ID, and rejects empty identity", () => {
  const missingBoth = normalizeLeadPayload({ source: "Website", value: 100 });
  assert.equal(missingBoth.ok, false);

  const validMinimal = normalizeLeadPayload({
    company: "PT Tamima Mitra",
    addedDate: "2026-12-14",
    source: "Partner",
    value: "25000000",
    ccy: "IDR",
    stage: "New",
    priority: "High",
  });
  assert.equal(validMinimal.ok, true);
  if (validMinimal.ok) {
    assert.equal(validMinimal.values.leadCode, null);
    assert.equal(validMinimal.values.company, "PT Tamima Mitra");
  }
});
