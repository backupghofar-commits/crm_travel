# CODE_AUDIT_REPORT.md

**Scope:** Complete read-only codebase audit of all 50 source/configuration files across `src/`, `server.ts`, `vite.config.ts`, `tsconfig.json`, `package.json`, `metadata.json`, and `public/`.  
**Verification Basis:** Direct file reads, AST/regex import & symbol scans, TypeScript compilation (`tsc --noEmit`), Vite production build (`vite build`), and live `/api/health` probe.

---

## 1. Executive Summary

The application builds cleanly (`tsc --noEmit` passes with 0 errors; `vite build` succeeds in `1.45s`; `/api/health` returns `200 OK`). Functional workflows across ERP bookings, multi-currency/manual-kurs payments, tenor tracking, statements with portrait/landscape auto-fit print, and the HHR Rail extraction/reconciliation/ticket pipeline are operational.

However, the audit identified significant structural, security/access, dependency hygiene, bundle-size, and data-protection findings inherited from rapid multi-phase feature growth and an earlier Next.js-to-Vite migration.

---

## 2. Critical & High-Severity Findings

### [HIGH-01] No Version Control / Rollback Checkpoint
- **Evidence:** `.git` directory does not exist in workspace root; `git status` fails with `fatal: not a git repository`.
- **Impact:** Any bulk refactor or automated edit cannot be reverted cleanly via Git diff/checkout.

### [HIGH-02] Unauthenticated API & Unmounted Auth Middleware
- **Evidence:**
  - `src/middleware/auth.ts` defines `requireAuth` (Firebase ID token verification via `src/lib/firebase-admin.ts`), and `src/lib/firebase.ts` initializes client Firebase Auth.
  - Neither `server.ts` nor any of the 48 routes in `src/server/api.ts` mounts `requireAuth`.
  - `src/App.tsx` renders `<Workspace />` directly without sign-in gating; role/context switching operates purely client-side.
- **Impact:** Every API route (including `POST /api/settings/new-company` destructive reset, `GET /api/settings/backup`, and all financial/booking mutations) is accessible without authentication if exposed to an untrusted network.

### [HIGH-03] Backup Endpoint Misses `documents`, `users`, and All 10 HHR Tables
- **Evidence:** `getCompanyFullBackup()` (`src/lib/finance.ts:510-531`, served at `GET /api/settings/backup`) only queries `parties`, `accounts`, `bookings`, `payments`, `remittances`, `remittanceTransfers`, and `appSettings`.
- **Impact:** A user relying on "Download Backup" in Settings before running "Set as New Company" or risky changes will **not** back up uploaded documents/invoices (`documents`) or any Haramain Rail bookings, passengers, tickets, original QR images, OCR pages, or audit logs (`hhr_*`). (By contrast, `setAsNewCompany()` *does* delete HHR tables when `clearBookings` or `clearHhr` is selected.)

### [HIGH-04] Leftover Migration Zip Publicly Served Under `public/`
- **Evidence:** `public/assets/aistudio/recreate-full-stack-nextjs-app__2__b4b7352b.zip` (769,933 bytes).
- **Impact:** Vite copies everything in `public/` into `dist/` during `npm run build`, making the entire source/migration zip downloadable as a static public asset at `/assets/aistudio/recreate-full-stack-nextjs-app__2__b4b7352b.zip`.

---

## 3. Medium-Severity Findings (Architecture, Runtime & Performance)

### [MED-01] `"start": "node server.ts"` Runtime Incompatibility Risk
- **Evidence:** `package.json` sets `"start": "node server.ts"`, while `server.ts` imports `./src/server/api.ts`, and `src/server/api.ts` uses `@/*` path aliases (`@/db`, `@/lib/*`) resolved via `tsconfig.json`/`tsx` rather than standard Node ESM resolution.
- **Impact:** Running `npm run start` directly with `node server.ts` without `tsx` or a compiled server bundle risks failing on `@/*` TypeScript path aliases and TypeScript syntax. (`npm run dev` uses `tsx server.ts` and works.)

### [MED-02] Oversized Monolithic Client Bundle (No Code Splitting)
- **Evidence:** `vite build` produces a single JS chunk `dist/assets/index-VHM5KY0d.js` at **`1,596.97 kB` (`346.82 kB` gzip)**, triggering Vite's chunk-size warning (> 500 kB).
- **Root Cause:** `src/components/workspace.tsx` statically imports every module (`BookingModule`, `DocumentsModule`, `StatementTemplate`, `VisaPackageInfoModule`, `HhrManagePage`, `HhrScannerPage`, `HhrTicketsPage`, `HhrImportPage`, `HhrAuditPage`) with zero `React.lazy()` / dynamic `import()` route splitting.

### [MED-03] Extreme File Monoliths Impair Maintainability
- **Evidence (top files by line count):**
  - `src/components/workspace.tsx`: **7,420 lines** (429.6 KB) — mixes router shell, dashboard, timetable, payments, CRM, accounts, remittances, documents manager, payment tenor selector, draft text modal, settings, new-company reset, P&L report, and payment assistant.
  - `src/components/booking-module.tsx`: **3,553 lines** (162.9 KB)
  - `src/components/document-templates.tsx`: **3,381 lines** (133.6 KB)
  - `src/server/api.ts`: **2,717 lines** (114.8 KB) — all 48 endpoints in one router file.
  - `src/components/hhr-ticket-view.tsx`: **2,078 lines** (100.7 KB)
  - `src/components/visa-package-info.tsx`: **1,744 lines** (81.1 KB)
  - `src/components/statement-template.tsx`: **1,194 lines** (47.1 KB)

### [MED-04] Missing Database Indexes on High-Join ERP Foreign Keys
- **Evidence:** `src/db/schema.ts` defines unique/secondary indexes on `hhr_reconciliations`, `hhr_scan_log`, `hhr_audit_log`, `hhr_qr_assets`, and `hhr_ocr_results`, **but zero non-unique indexes on foreign keys in core ERP tables**:
  - `payments.bookingId`, `payments.partyId`, `payments.accountId`, `payments.transactionDate`
  - `bookings.clientId`, `bookings.vendorId`, `bookings.service`, `bookings.invoiceDate`
  - `documents.bookingId`, `documents.partyId`, `documents.documentType`
  - `remittance_transfers.remittanceId`
- **Impact:** As row counts grow, workspace aggregation and statement/document filtering will perform sequential table scans.

### [MED-05] `vite.config.ts` Legacy `__dirname` Warning & `.env` Discrepancy
- **Evidence:**
  - `vite build` emits warning: `__dirname` in `vite.config.ts:11` is unsupported by `configLoader: 'native'` (should use `import.meta.dirname`).
  - `src/db/drizzle.config.ts` strictly throws if `SQL_HOST`, `SQL_DB_NAME`, `SQL_ADMIN_USER`, or `SQL_ADMIN_PASSWORD` are unset (does not support `DATABASE_URL` fallback like `src/db/index.ts`), and `.env.example` omits all `SQL_*` and `DATABASE_URL` keys.

### [MED-06] In-Memory Module-Level Client Cache Without Invalidation Scope
- **Evidence:** `src/components/workspace.tsx:538` uses a module-level `workspaceCache` variable outside React state, updated only when `refresh(true)` is explicitly called. Mutations triggered inside child HHR or booking sub-flows must explicitly call parent `refresh(true)` or stale totals persist.

---

## 4. Low-Severity Findings (Dead Code, Unused Dependencies, Duplication & Shims)

### [LOW-01] Unused Dependencies in `package.json`
| Package | Declared Version | Status | Evidence |
|---|---|---|---|
| `@google/genai` | `^2.4.0` | **UNUSED** | Zero imports/references across `src/`, `server.ts`, `vite.config.ts`. (`metadata.json` still declares `MAJOR_CAPABILITY_SERVER_SIDE_GEMINI_API` and `.env.example` lists `GEMINI_API_KEY`.) |
| `motion` | `^12.23.24` | **UNUSED** | Zero imports across all 50 files (text search only hit prose `"Everything in motion"` in `workspace.tsx:970`). |
| `autoprefixer` | `^10.4.21` (dev) | **UNUSED** | Tailwind CSS v4 runs via `@tailwindcss/vite`; no PostCSS config exists. |
| `firebase` | `^13.1.0` | **ORPHANED** | Only imported in unused `src/lib/firebase.ts`. |
| `firebase-admin` | `^14.5.0` | **ORPHANED** | Only imported in unused `src/lib/firebase-admin.ts` & `src/middleware/auth.ts`. |

*(Verified in use: `@tesseract.js-data/eng` **is** actively used at runtime via `path.join(process.cwd(), "node_modules", "@tesseract.js-data", "eng", "4.0.0_best_int")` in `src/lib/hhr-ocr-engine.ts:87` — must NOT be removed.)*

### [LOW-02] Dead / Unmounted Source Files
- `src/middleware/auth.ts` (29 lines) — Never imported anywhere.
- `src/lib/firebase.ts` (8 lines) — Never imported anywhere.
- `src/lib/firebase-admin.ts` (12 lines) — Only imported by unused `src/middleware/auth.ts`.
- `src/db/users.ts` (21 lines, `getOrCreateUser`) — Never imported anywhere (`users` table in schema is also unused).
- `src/components/invoice-template.tsx` (9 lines) — Empty barrel wrapper re-exporting from `./document-templates`, never imported anywhere.

### [LOW-03] Next.js Migration Shims & Directives
- `'use client'` directives remain at top of 12 client components (harmless no-op in Vite, left over from Next.js).
- `vite.config.ts` and `tsconfig.json` alias `'next/navigation'` -> `src/lib/next-navigation-shim.ts` and `'next/link'` -> `src/lib/next-link-shim.tsx`.
- `src/components/workspace.tsx`, `hhr-manage.tsx`, `hhr-ticket-view.tsx`, `hhr-reconcile-panel.tsx` still contain `next/link` imports, `next/navigation` imports, or `@next/next/no-img-element` eslint comments.

### [LOW-04] Duplicated Formatting & Financial Helper Functions
- `num()`, `money()`, `sellCur()`, `costCur()`, and `bookingPaid()` are independently redefined across multiple files (`src/components/workspace.tsx`, `src/components/booking-module.tsx`, `src/components/statement-template.tsx`, `src/components/document-templates.tsx`, `src/components/invoice-form.tsx`, `src/lib/invoice.ts`) instead of sharing a single utility module.
- Minor `as any` type escapes exist in `src/components/workspace.tsx:4752`, `src/components/hhr-group-print.tsx:230`, and `src/server/api.ts:288`.

### [LOW-05] External Link / Print Interactions
- `window.open(..., "_blank", "noopener,noreferrer")` is used legitimately for WhatsApp / Mailto share links in `src/components/workspace.tsx:6833,6840` and `src/components/visa-package-info.tsx:721` (not for PDF/print generation, which uses in-page preview modals + `window.print()`).

---

## 5. Prioritized Recommended Actions (For Next Phase — Not Executed Yet)

1. **Pre-Modification Safety:** Establish a backup archive / Git checkpoint and full PostgreSQL `pg_dump` before any code or dependency edits.
2. **Data Safety & Asset Hygiene:**
   - Remove or relocate `public/assets/aistudio/recreate-full-stack-nextjs-app__2__b4b7352b.zip` outside `public/` so it is not served in production builds.
   - Extend `getCompanyFullBackup()` (`GET /api/settings/backup`) to include `documents` and `hhr_*` tables.
3. **Production Server & Build Fixes:**
   - Ensure `npm run start` properly executes TypeScript + path aliases (e.g., bundled server output or `tsx server.ts`).
   - Replace `__dirname` with `import.meta.dirname` in `vite.config.ts` and update `drizzle.config.ts` to support `DATABASE_URL` alongside `SQL_*` env vars.
4. **Performance & Modularity:**
   - Add `React.lazy` + `Suspense` route code-splitting in `workspace.tsx` to drop initial JS chunk below 500 kB.
   - Extract shared currency/number/booking-balance helpers into `src/lib/format.ts` and decompose `workspace.tsx` (7,420 lines) into focused page modules without altering behavior or UI.
   - Add non-unique PostgreSQL indexes for core ERP foreign keys (`payments`, `bookings`, `documents`, `remittance_transfers`).
5. **Security & Cleanup Decision (Requires Explicit Confirmation Before Changing Auth Policy):**
   - Confirm whether Firebase Auth gating should be enabled on `/api/*` + UI or whether dead `@google/genai`, `motion`, `autoprefixer`, and unmounted Firebase auth files should be pruned.
