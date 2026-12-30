import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  REQUIRED_BACKUP_TABLES,
  getCompanyFullBackup,
  verifyBackupPayloadIntegrity,
} from "../src/lib/finance.ts";
import { pool } from "../src/db/index.ts";

test("full logical backup exports all 49 PostgreSQL tables with valid SHA-256 checksum and balanced GL", async () => {
  try {
    const dbRes = await pool.query(
      "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' ORDER BY table_name"
    );
    const dbTables = dbRes.rows.map((r: { table_name: string }) => r.table_name);
    assert.equal(REQUIRED_BACKUP_TABLES.length, dbTables.length, "REQUIRED_BACKUP_TABLES must match live schema count");

    const backup = await getCompanyFullBackup();
    assert.equal(backup.backupVersion, 5);
    assert.equal(backup.tableCount, dbTables.length);
    assert.equal(typeof backup.checksumSha256, "string");
    assert.equal(backup.checksumSha256.length, 64);

    const report = verifyBackupPayloadIntegrity(backup as unknown as Record<string, unknown>);
    assert.equal(report.ok, true);
    assert.deepEqual(report.missingTables, []);
    assert.equal(report.checksumValid, true);
    assert.deepEqual(report.unbalancedPostedJournals, []);

    // Tamper check: altering any backed-up row must fail checksum verification
    const tampered = {
      ...(backup as unknown as Record<string, unknown>),
      accounts: [...backup.accounts.slice(1)],
    };
    const tamperReport = verifyBackupPayloadIntegrity(tampered);
    assert.equal(tamperReport.ok, false);
    assert.equal(tamperReport.checksumValid, false);

    // Missing table check
    const missingOne = { ...(backup as unknown as Record<string, unknown>) };
    delete missingOne.approvalRequests;
    const missingReport = verifyBackupPayloadIntegrity(missingOne);
    assert.equal(missingReport.ok, false);
    assert.ok(missingReport.missingTables.includes("approvalRequests"));
  } finally {
    await pool.end();
  }
});

test("verifyBackupPayloadIntegrity detects unbalanced posted journals", () => {
  const dummy: Record<string, unknown> = {};
  for (const key of REQUIRED_BACKUP_TABLES) dummy[key] = [];
  dummy.journalEntries = [{ id: 1, status: "POSTED" }];
  dummy.journalLines = [
    { journalEntryId: 1, idrDebit: "1000.00", idrCredit: "0.00" },
    { journalEntryId: 1, idrDebit: "0.00", idrCredit: "950.00" },
  ];
  const report = verifyBackupPayloadIntegrity(dummy);
  assert.equal(report.ok, false);
  assert.deepEqual(report.unbalancedPostedJournals, [1]);
});

test("backup verify route is admin-only and sits behind auth", () => {
  const api = readFileSync("src/server/api.ts", "utf8");
  const authIdx = api.indexOf("apiRouter.use(requireAuth)");
  const verifyIdx = api.indexOf("apiRouter.get('/settings/backup/verify', requireRole('admin')");
  assert.ok(authIdx > 0 && verifyIdx > authIdx);
});
