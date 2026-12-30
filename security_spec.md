# Firestore Security Specification (`security_spec.md`)

## 1. Data Invariants
1. **Identity & Verification Invariant**: Every read, list, create, update, and delete operation requires `request.auth != null` and `request.auth.token.email_verified == true`.
2. **Ownership Integrity**: On `create` in `/bookingDocuments/{docRefId}` and `/jamaahManifests/{manifestId}`, `uploadedBy` MUST strictly equal `request.auth.uid` and `uploadedByEmail` MUST match `request.auth.token.email`. Neither `uploadedBy`, `bookingId`, `bookingReference`, `storagePath`, nor `createdAt` can ever be mutated on `update`.
3. **Strict Schema & Size Boundaries**: Every string field enforces `.size()` limits synchronized verbatim with `firebase-blueprint.json`, `docCategory` / `sourceCategory` is restricted to `['PASSPORT', 'VISA', 'TICKET', 'VOUCHER', 'OTHER']`, `mimeType` to `['application/pdf', 'image/png', 'image/jpeg', 'image/webp', 'text/csv', 'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet']`, `fileSize` to `1..15728640` (15 MiB), `storagePath` to `^booking-docs/[0-9]+/[A-Z]+/[a-zA-Z0-9._\\-]+$`, and `downloadUrl` to `^https://`. For `/jamaahManifests/{manifestId}`, `fullName` is required (`1..160` chars), `confidence` (when present) is `0..100`, and `verificationStatus` is restricted to `['PENDING', 'VERIFIED', 'FLAGGED']`.
4. **No Shadow Fields**: `keys().hasAll(...)` and `keys().hasOnly(...)` block any unexpected/ghost fields on `create`, and `affectedKeys().hasOnly(...)` enforces narrow field transitions on `update`.
5. **Terminal Lock**: Once a document reference reaches `status == 'ARCHIVED'`, non-admin owners cannot mutate it.
6. **Temporal Integrity**: `createdAt == request.time` on `create`; `updatedAt == request.time` and `createdAt == existing().createdAt` on `update`.
7. **Secure List Queries**: `allow list` never trusts client filters blindly; `resource.data.uploadedBy == request.auth.uid || isBootstrappedAdmin()` is enforced directly in the rule without `get()`/`exists()` calls.

## 2. The "Dirty Dozen" Payloads (Expected: `PERMISSION_DENIED`)
1. **Unauthenticated Create**: Missing `request.auth` creating `/bookingDocuments/doc-1` or `/jamaahManifests/jm-1`.
2. **Unverified Email Write**: `request.auth.token.email_verified == false` attempting create/update even if email matches admin.
3. **UID Spoofing**: Authenticated user A sending `uploadedBy: "user-B"` on create.
4. **Shadow / Ghost Field Injection**: Adding `isVerified: true` or `adminOverride: true` to `/bookingDocuments/doc-1` or `/jamaahManifests/jm-1`.
5. **Path ID Poisoning**: Using an invalid 300-char or special-char document ID `/bookingDocuments/bad$id!...` or `/jamaahManifests/bad$id!...`.
6. **Oversized File Blob Injection**: Submitting `fileSize: 50000000` (50MB > 15MB cap) or `mimeType: "text/html"`.
7. **Unsafe URL / Storage Path Injection**: Sending `downloadUrl: "javascript:alert(1)"` or `storagePath: "../../etc/passwd"`.
8. **Client Timestamp Forgery**: Sending a backdated `createdAt` instead of `serverTimestamp()` (`request.time`).
9. **Immutable Ownership Tamper**: Updating `uploadedBy`, `bookingId`, `storagePath`, or `createdAt` on an existing document or manifest entry.
10. **Terminal State Violation**: Non-admin user modifying a document already in `status: "ARCHIVED"`.
11. **Unscoped List Query**: Non-admin querying `/bookingDocuments` or `/jamaahManifests` without `where('uploadedBy', '==', auth.uid)`.
12. **Self-Admin Escalation**: Non-admin user attempting to write `/admins/{uid}` with `role: "admin"`.
