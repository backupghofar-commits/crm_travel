import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import {
  REQUIRED_BACKUP_TABLES,
  verifyBackupPayloadIntegrity,
} from "../src/lib/finance.ts";

function buildValidFixture(): Record<string, unknown> {
  const payloadOnly: Record<string, unknown> = {};
  for (const key of REQUIRED_BACKUP_TABLES) {
    payloadOnly[key] = [];
  }
  payloadOnly.bookings = [{ id: 101, bookingCode: "BK-TEST-01" }];
  payloadOnly.journalEntries = [{ id: 10, status: "POSTED" }];
  payloadOnly.journalLines = [
    { journalEntryId: 10, idrDebit: "2500000.00", idrCredit: "0.00" },
    { journalEntryId: 10, idrDebit: "0.00", idrCredit: "2500000.00" },
  ];
  const checksumSha256 = createHash("sha256")
    .update(JSON.stringify(payloadOnly))
    .digest("hex");

  return {
    backupVersion: 5,
    timestamp: new Date().toISOString(),
    tableCount: REQUIRED_BACKUP_TABLES.length,
    checksumSha256,
    ...payloadOnly,
  };
}

test("verifyBackupPayloadIntegrity passes for complete valid snapshot with balanced posted GL", () => {
  const fixture = buildValidFixture();
  const report = verifyBackupPayloadIntegrity(fixture);
  assert.equal(report.ok, true);
  assert.equal(report.checksumValid, true);
  assert.deepEqual(report.missingTables, []);
  assert.deepEqual(report.unbalancedPostedJournals, []);
  assert.equal(report.tableCounts.bookings, 1);
  assert.equal(report.tableCounts.journalEntries, 1);
  assert.equal(report.tableCounts.journalLines, 2);
});

test("verifyBackupPayloadIntegrity rejects tampered payload checksum", () => {
  const fixture = buildValidFixture();
  fixture.bookings = [{ id: 101, bookingCode: "BK-TAMPERED" }];
  const report = verifyBackupPayloadIntegrity(fixture);
  assert.equal(report.ok, false);
  assert.equal(report.checksumValid, false);
});

test("verifyBackupPayloadIntegrity rejects missing required table", () => {
  const fixture = buildValidFixture();
  delete fixture.visaApplications;
  const report = verifyBackupPayloadIntegrity(fixture);
  assert.equal(report.ok, false);
  assert.ok(report.missingTables.includes("visaApplications"));
});

test("verifyBackupPayloadIntegrity detects unbalanced posted journal", () => {
  const payloadOnly: Record<string, unknown> = {};
  for (const key of REQUIRED_BACKUP_TABLES) {
    payloadOnly[key] = [];
  }
  payloadOnly.journalEntries = [{ id: 999, status: "POSTED" }];
  payloadOnly.journalLines = [
    { journalEntryId: 999, idrDebit: "500000.00", idrCredit: "0.00" },
    { journalEntryId: 999, idrDebit: "0.00", idrCredit: "450000.00" },
  ];
  const checksumSha256 = createHash("sha256")
    .update(JSON.stringify(payloadOnly))
    .digest("hex");
  const report = verifyBackupPayloadIntegrity({
    backupVersion: 5,
    checksumSha256,
    ...payloadOnly,
  });
  assert.equal(report.ok, false);
  assert.equal(report.checksumValid, true);
  assert.deepEqual(report.unbalancedPostedJournals, [999]);
});

test("backend backup verify endpoint is admin-gated, non-destructive, and logs to accountingAuditLogs", () => {
  const api = readFileSync("src/server/api.ts", "utf8");
  const authIdx = api.indexOf("apiRouter.use(requireAuth)");
  const backupIdx = api.indexOf("apiRouter.get('/settings/backup', requireRole('admin')");
  const verifyStart = api.indexOf("apiRouter.get('/settings/backup/verify', requireRole('admin')");
  const verifyEnd = api.indexOf("apiRouter.post('/settings/new-company'", verifyStart);
  assert.ok(authIdx > 0 && backupIdx > authIdx && verifyStart > authIdx);
  assert.ok(verifyEnd > verifyStart);

  const verifyBlock = api.slice(verifyStart, verifyEnd);
  assert.ok(verifyBlock.includes("verifyBackupPayloadIntegrity("));
  assert.ok(verifyBlock.includes("event: 'company_backup_verified'"));
  assert.ok(verifyBlock.includes("db.insert(accountingAuditLogs)"));
  assert.ok(verifyBlock.includes("entityType: 'SYSTEM_SETTINGS'"));
  assert.ok(verifyBlock.includes("BACKUP_VERIFIED"));
  assert.ok(verifyBlock.includes("BACKUP_VERIFY_ATTENTION"));
  assert.ok(!verifyBlock.includes("db.delete("));
  assert.ok(!verifyBlock.includes("db.update("));
  assert.ok(!verifyBlock.includes("TRUNCATE"));
});

test("settings UI exposes admin-gated non-destructive backup verification without destructive restore", () => {
  const ui = readFileSync("src/components/settings-admin-hub.tsx", "utf8");
  assert.ok(ui.includes("Backup Integrity Verification (Non-Destructive)"));
  assert.ok(ui.includes("Verify Backup Integrity"));
  assert.ok(ui.includes("Download Backup JSON"));
  assert.ok(ui.includes('apiFetch("/api/settings/backup/verify"'));
  assert.ok(ui.includes('apiFetch("/api/settings/backup"'));
  assert.ok(ui.includes("Recent Backup Verification Activity"));
  assert.ok(ui.includes("GL Balance Check"));
  assert.ok(ui.includes("SHA-256 Checksum"));
  assert.ok(ui.includes("Missing Tables"));
  assert.ok(ui.includes("never triggers a restore"));
  assert.ok(!ui.includes("/api/settings/new-company"));
  assert.ok(!ui.includes("Restore Backup"));
});
