import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const RULES_PATH = path.resolve(process.cwd(), 'firestore.rules');
const BLUEPRINT_PATH = path.resolve(process.cwd(), 'firebase-blueprint.json');

test('Firestore rules enforce Eight Pillars invariants matching firebase-blueprint.json', () => {
  const rules = fs.readFileSync(RULES_PATH, 'utf8');
  const blueprint = JSON.parse(fs.readFileSync(BLUEPRINT_PATH, 'utf8'));

  // Pillar 1 / Global Safety Net
  assert.match(rules, /rules_version\s*=\s*'2'/);
  assert.match(rules, /match \/\{document=\*\*\} \{\s*allow read, write: if false;/);

  // Pillar 2 & 3: Entity validation helpers + ID hardening
  assert.match(rules, /function isValidId\(id\)/);
  assert.match(rules, /function isValidBookingDocumentRef\(data\)/);
  assert.match(rules, /isValidBookingDocumentRef\(incoming\(\)\)/);
  assert.match(rules, /function isValidJamaahManifestEntry\(data\)/);
  assert.match(rules, /isValidJamaahManifestEntry\(incoming\(\)\)/);

  // Verified email & bootstrapped admin check
  assert.match(rules, /request\.auth\.token\.email_verified == true/);
  assert.match(rules, /div\.marketingtamima@gmail\.com/);

  // Strict field allowlist & max sizes synchronized with blueprint
  const bookingDocProps = blueprint.entities.BookingDocumentRef.properties;
  assert.equal(bookingDocProps.title.maxLength, 140);
  assert.match(rules, /data\.title\.size\(\) <= 140/);
  assert.equal(bookingDocProps.storagePath.maxLength, 320);
  assert.match(rules, /data\.storagePath\.size\(\) <= 320/);

  const manifestProps = blueprint.entities.JamaahManifestEntry.properties;
  assert.equal(manifestProps.fullName.maxLength, 160);
  assert.match(rules, /data\.fullName\.size\(\) <= 160/);

  // Dirty Dozen guards present in rules:
  // 1-2: Unauthenticated / unverified denied
  assert.match(rules, /allow create: if isVerifiedEmail\(\)/);
  // 3 & 9: Ownership spoofing & immutable fields blocked
  assert.match(rules, /incoming\(\)\.uploadedBy == request\.auth\.uid/);
  assert.match(rules, /incoming\(\)\.uploadedBy == existing\(\)\.uploadedBy/);
  assert.match(rules, /incoming\(\)\.createdAt == existing\(\)\.createdAt/);
  // 4: Shadow fields blocked via hasOnly
  assert.match(rules, /data\.keys\(\)\.hasOnly\(allowedKeys\)/);
  assert.match(rules, /affectedKeys\(\)\.hasOnly\(/);
  // 6-7: File size cap (15 MiB), master mime enum (PDF, image, CSV, XLS, XLSX), https downloadUrl
  assert.match(rules, /data\.fileSize <= 15728640/);
  assert.match(rules, /text\/csv/);
  assert.match(rules, /application\/vnd\.openxmlformats-officedocument\.spreadsheetml\.sheet/);
  assert.match(rules, /data\.downloadUrl\.matches\('\^https:\/\/\.\*'\)/);
  // 8: Temporal integrity (request.time)
  assert.match(rules, /incoming\(\)\.createdAt == request\.time/);
  assert.match(rules, /incoming\(\)\.updatedAt == request\.time/);
  // 10: Terminal ARCHIVED state lock for non-admins
  assert.match(rules, /existing\(\)\.status != 'ARCHIVED'/);
  // 11: Secure list queries evaluate resource.data without get()/exists()
  const listMatches = rules.match(/allow list:[\s\S]*?;/g) || [];
  assert.ok(listMatches.length >= 2, 'allow list blocks must exist for bookingDocuments and jamaahManifests');
  for (const block of listMatches.slice(0, 2)) {
    assert.match(block, /existing\(\)\.uploadedBy == request\.auth\.uid/);
    assert.doesNotMatch(block, /\b(get|exists)\(/);
  }
});
