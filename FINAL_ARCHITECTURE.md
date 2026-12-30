# TAMIMA - Business Operations — Final Architecture & Phase 7 Deployment Readiness

> **Document Status:** Phase 7 Pre-Deployment Audit & Architecture Baseline *(Updated post-Option A remediation)*  
> **Release Verdict:** **HOLD — NOT DEPLOYED** (all 7 HIGH/MEDIUM engineering defects remediated and verified; holding pending explicit OWNER deployment approval, external Cloud SQL backup confirmation, and Git repository traceability)  
> **Audit Date:** 2026-12-17 UTC  
> **Applet ID:** `6d3447cd-e595-496e-8e23-3d03be283f02`  
> **Owner / Bootstrapped Admin:** `div.marketingtamima@gmail.com`

---

## 1. System Overview & Deployment Topology

**TAMIMA - Business Operations** is a single-container full-stack web application and Progressive Web App (PWA) for travel/Umrah business operations, combining booking management, multi-currency payment and remittance clearing, audience-isolated client/vendor documents, double-entry accounting, financial reporting, bank reconciliation, lead tracking, and HHR ticket/OCR/QR audit workflows.

### 1.1 Runtime Architecture

```text
+-------------------------------------------------------------------+
| Client Browser / Installed PWA                                    |
| React 19 SPA (Vite 8 bundle, Tailwind CSS 4, Service Worker)      |
| - Firebase Web SDK (Auth, Firestore metadata, Storage Vault)      |
| - AuthGate Google Sign-In + authenticated fetch/blob interceptor  |
| - Client-side PDF/print templates (jsPDF + html2canvas-pro)       |
+-------------------------------+-----------------------------------+
                                | HTTPS (Bearer ID token + JSON / XLSX / PDF)
                                v
+-------------------------------------------------------------------+
| Node.js 22.24.0 + Express 4.21.2 (Port 3000)                      |
| - Dev:  tsx server.ts (Express + vite.middlewares, HMR off)       |
| - Prod: node server.js (esbuild ESM bundle + static /dist)        |
| - Security headers + requireAuth + RBAC + API router (/api/*)     |
+---------------+-----------------------------------+---------------+
                | pg pool (Drizzle ORM 0.45.4)      | Firebase Admin SDK
                v                                   v
+-------------------------------+   +-------------------------------+
| Google Cloud SQL              |   | Firebase Project              |
| PostgreSQL 18.6 (29 tables)   |   | argon-raceway-2ds98           |
| - 19 ERP / Accounting tables  |   | - Auth (Google / Email)       |
| - 10 HHR audit/OCR tables     |   | - Firestore (document vault)  |
+-------------------------------+   | - Cloud Storage bucket        |
                                    +-------------------------------+
```

### 1.2 Environment & Reference Identifiers

| Resource | Value / Status |
| --- | --- |
| Production Deployment URL | **NONE — NOT DEPLOYED** |
| Development Preview URL *(non-production)* | `https://ais-dev-bwbqr7inqxozl7hmh3wy4y-418749862705.asia-east1.run.app` |
| Shared Preview URL *(non-production)* | `https://ais-pre-bwbqr7inqxozl7hmh3wy4y-418749862705.asia-east1.run.app` |
| Firebase Project ID | `argon-raceway-2ds98` |
| Firestore Database ID | `ai-studio-tamimabusinessop-6d3447cd-e595-496e-8e23-3d03be283f02` |
| Firebase Storage Bucket | `argon-raceway-2ds98.firebasestorage.app` |
| Local Health Endpoint | `GET /api/health` → `{"ok":true}` |
| Git Repository | **Absent** (no `.git` directory in workspace; no commit SHA) |

### 1.3 Verified Technology Stack (`package.json`)

| Layer | Packages / Versions |
| --- | --- |
| Frontend | `react` `^19.0.1`, `react-dom` `^19.0.1`, `vite` `^8.3.0`, `@vitejs/plugin-react` `^6.1.1`, `tailwindcss` `^4.3.3`, `@tailwindcss/vite` `^4.3.3`, `vite-plugin-pwa` `^2.0.0` |
| UI & Motion | `lucide-react` `^0.546.0`, `motion` `^14.14.0`, `gsap` `^3.15.1`, `lenis` `^1.3.29` |
| Backend | Node.js `v22.24.0`, `express` `^4.21.2`, `compression` `^1.8.2`, `dotenv` `^17.2.3`, `tsx` `^4.21.0`, `esbuild` `^0.25.0`, `typescript` `^7.0.2` |
| Database & ORM | PostgreSQL `18.6`, `pg` `^8.23.1`, `drizzle-orm` `^0.45.4`, `drizzle-kit` `^0.31.11` |
| Firebase & Rules | `firebase` `^13.1.0`, `firebase-admin` `^14.5.0`, `eslint` `^10.16.0`, `@firebase/eslint-plugin-security-rules` `^0.0.2` |
| Documents, Export & OCR | `exceljs` `^4.4.0`, `jspdf` `^4.2.1`, `html2canvas-pro` `^2.6.5`, `pdf-lib` `^1.17.1`, `pdfjs-dist` `^6.4.299`, `@napi-rs/canvas` `^1.0.13`, `tesseract.js` `^7.0.0`, `jsqr` `^1.4.0` |

### 1.4 Build Artifacts & Checksums

Built via `npm run build` (`vite build && esbuild server.ts --bundle --platform=node --format=esm --packages=external --outfile=server.js`), started in production via `npm run start` (`node server.js`). Artifact build timestamp: **2026-12-18 09:46 UTC**.

| Artifact | Size | SHA-256 |
| --- | --- | --- |
| `server.js` | `1.3M` | `32bc8c8bca475b2fdd93279a8ca50121145ecdd9eee047c5bdca9fb0470a1c7c` |
| `dist/index.html` | `3.5K` | `32663a8a25f19065bf2340e356002e2ca24c81f981cd3ddb16f82c697b39dcc8` |
| `dist/manifest.webmanifest` | `1.6K` | *(generated PWA manifest)* |
| `dist/sw.js` | `4.0K` | *(generated Workbox service worker)* |

---

## 2. Core Functional Modules

| Module | Primary Code Locations | Responsibilities |
| --- | --- | --- |
| Server Bootstrap & Static/PWA | `server.ts` | Port 3000 HTTP server, security headers, gzip compression, Vite middleware in dev, static `dist/` + SPA fallback in prod, `/api` mount, optional `.well-known/assetlinks.json`. |
| REST API Router | `src/server/api.ts` | Express router hosting **103** `apiRouter.*` endpoints (including auth/RBAC management, legacy backfill, 25+ `/accounting`, `/fees`, `/exports` endpoints, public `logo`/`favicon` routes, and 3 dynamic journal immutability guards). |
| Multi-Currency Payment Engine | `src/lib/*`, `src/server/api.ts` | Fixed-point `BigInt` decimal arithmetic across `IDR`, `USD`, and `SAR`; separate client/vendor exchange rates; partial payments & settlements; duplicate fee prevention; void/reallocation flows. |
| Remittance & Clearing | `src/server/api.ts`, `src/server/services/accounting-service.ts` | Tracks remittance batches (`remittances`), individual transfers (`remittance_transfers`), and `PENDING_DELIVERY` clearing through account `1130` (`Remittance Clearing / Dana In-Transit`). |
| Payment & Document Module (Phase 4) | `src/server/api.ts`, `src/components/*` (`InvoicePaper`, `CashReceiptPaper`, `StatementPaper`), `src/lib/statement-calc.ts` | Client Invoice, Client Receipt, Vendor Settlement Statement, and Internal Administrative Fee Ledger. Every document separates **Gross Amount**, **Administrative Fee**, and **Net Amount**. |
| Accounting & GL Engine (Phase 5) | `src/server/services/accounting-service.ts` | Double-entry posting (`IDR` debit = credit enforced), fiscal period open/close/reopen, journal reversal entries, manual journal posting, FX rate recording, and unrealized FX revaluation. |
| Bank Reconciliation (Phase 5) | `src/server/services/bank-reconciliation-service.ts` | Statement header/line ingestion, auto-matching, manual match/unmatch, bank fee booking, and reconciliation finalization. |
| Financial Reporting (Phase 5) | `src/server/services/accounting-reports-service.ts` | 10 consolidated IDR reports with both JSON and ExcelJS (`.xlsx`) export endpoints. |
| Bookings, Parties & Master Import | `src/server/api.ts`, `src/components/*` | Booking CRUD (Hotel, Visa, Ticket, Vehicle, LA/City Tour), client/vendor party directory, spreadsheet import, and internal command assistant (`/api/assistant`). |
| HHR Ticket Scanner & Audit | `src/server/api.ts`, `src/components/*`, `src/lib/hhr-*`, `hhr_*` tables | PDF/image OCR (`tesseract.js`), QR decoding (`jsqr`), passenger/ticket reconciliation, immutable OCR/QR asset records, on-demand HD QR delivery (`GET /api/hhr/qr/:id/image?hd=1` via native PDF XObject / clipped high-DPI render / exact integer nearest-neighbor scaling, byte-exact `jsQR` verified, bounded 100-entry in-memory cache, never re-encoded or regenerating QR codes), HD aspect-preserved PDF exports, and audit trail. |
| Lead Tracker | `src/server/api.ts`, `business_leads` | Sales pipeline and lead status tracking. |
| Document & Storage Vault | `src/lib/firebase-admin.ts`, `firestore.rules`, `src/components/*` | Client/jamaah manifest and booking document metadata backed by Firestore and Firebase Cloud Storage. |

### 2.1 Audience Isolation & Fee Disclosure Rules

- **Client Documents (Invoice & Receipt):** Show **only** administrative fees explicitly authorized and contractually chargeable to the client (via `POST /api/fees/authorize-client-charge`). No automatic client fee injection.
- **Vendor Documents (Settlement Statement):** Show gross settlement, administrative deduction, net receipt, original currency, exchange rate, and transfer reference.
- **Internal Fee Ledger:** Displays all fees regardless of bearer (`COMPANY`, `VENDOR`, `CLIENT`), attached payment evidence (served with `Content-Security-Policy: sandbox`), accounting classification, and journal reference.

---

## 3. Accounting Architecture & Chart of Accounts

### 3.1 Core Accounting Rules

1. **Balanced Journals:** Every posted journal validates total `idr_debit == idr_credit` prior to commit (verified in live DB post-backfill: `0` unbalanced journals and `0` empty journal headers across `457` entries / `1,065` lines; `IDR 20,543,414,187.00` period Dr = Cr; closing Trial Balance `IDR 10,452,146,877.00` Dr = Cr, variance `IDR 0.00`).
2. **Immutability:** `PATCH`, `PUT`, and `DELETE` on `/api/accounting/journals/:id` return HTTP `409 Conflict` (`JOURNAL_IMMUTABLE`) and record the verified actor's attempt in `accounting_audit_logs`. Corrections must be executed via `POST /api/accounting/journals/:id/reverse`. *(Known gap: no PostgreSQL `BEFORE UPDATE/DELETE` trigger yet enforces immutability against direct SQL access.)*
3. **Original Currency Preservation & IDR Consolidation:** Journal lines retain native transaction currency/amount alongside `IDR`-equivalent debit/credit values for consolidated reporting.
4. **Realized vs. Unrealized FX Separation:** Settled rate differences post to `7110`/`7120` (Realized FX Gain/Loss); period-end revaluations post to `7210`/`7220` (Unrealized FX Gain/Loss).
5. **Fiscal Period Controls:** `fiscal_periods` supports `OPEN` and `CLOSED` states with reopen audit logging. Current live periods: `2026-06`, `2026-10`, `2026-11`, `2026-12` (all `OPEN`).

### 3.2 Live Chart of Accounts (`accounts` — 26 Active Accounts)

| Code | Name | Type | Currency | Bank | Control | `opening_balance` | `idr_opening_balance` |
| --- | --- | --- | --- | --- | --- | ---: | ---: |
| `1100` | Cash | `ASSET` | `IDR` | Yes | No | `12,500,000.00` | `12,500,000.00` |
| `1110` | Piutang Usaha / AR - Client | `ASSET` | `IDR` | No | Yes | `0.00` | `0.00` |
| `1120` | Uang Muka Vendor / Vendor Advance | `ASSET` | `IDR` | No | Yes | `0.00` | `0.00` |
| `1130` | Remittance Clearing / Dana In-Transit | `ASSET` | `IDR` | No | Yes | `0.00` | `0.00` |
| `1200` | Bank IDR | `ASSET` | `IDR` | Yes | No | `185,000,000.00` | `185,000,000.00` |
| `1210` | Bank SAR *(IDR base opening; `native = 0`)* | `ASSET` | `SAR` | Yes | No | `32,000,000.00` | `32,000,000.00` |
| `1220` | Bank USD *(IDR base opening; `native = 0`)* | `ASSET` | `USD` | Yes | No | `25,000,000.00` | `25,000,000.00` |
| `2100` | Vendor Payable | `LIABILITY` | `IDR` | No | Yes | `0.00` | `0.00` |
| `2110` | Hutang Vendor / AP - Vendor | `LIABILITY` | `IDR` | No | Yes | `0.00` | `0.00` |
| `2200` | Customer Advance | `LIABILITY` | `IDR` | No | Yes | `0.00` | `0.00` |
| `3100` | Saldo Awal Ekuitas / Opening Balance Equity | `EQUITY` | `IDR` | No | Yes | `254,500,000.00` | `254,500,000.00` |
| `4100` | Customer Payment | `INCOME` | `IDR` | No | Yes | `0.00` | `0.00` |
| `4200` | Other Income | `INCOME` | `IDR` | No | No | `0.00` | `0.00` |
| `4310` | Admin Fee Recovery (Client Authorized) | `INCOME` | `IDR` | No | Yes | `0.00` | `0.00` |
| `5100` | Hotel | `EXPENSE` | `IDR` | No | No | `0.00` | `0.00` |
| `5200` | Visa | `EXPENSE` | `IDR` | No | No | `0.00` | `0.00` |
| `5300` | Ticket | `EXPENSE` | `IDR` | No | No | `0.00` | `0.00` |
| `5400` | Vehicle | `EXPENSE` | `IDR` | No | No | `0.00` | `0.00` |
| `5500` | LA / City Tour | `EXPENSE` | `IDR` | No | No | `0.00` | `0.00` |
| `5900` | Other Expense | `EXPENSE` | `IDR` | No | No | `0.00` | `0.00` |
| `5910` | Biaya Admin Bank & Transaksi | `EXPENSE` | `IDR` | No | Yes | `0.00` | `0.00` |
| `5920` | Adm Remittance | `EXPENSE` | `IDR` | No | Yes | `0.00` | `0.00` |
| `7110` | Realized FX Gain | `INCOME` | `IDR` | No | Yes | `0.00` | `0.00` |
| `7120` | Realized FX Loss | `EXPENSE` | `IDR` | No | Yes | `0.00` | `0.00` |
| `7210` | Unrealized FX Gain | `INCOME` | `IDR` | No | Yes | `0.00` | `0.00` |
| `7220` | Unrealized FX Loss | `EXPENSE` | `IDR` | No | Yes | `0.00` | `0.00` |

*Note:* Account `3100` (`Saldo Awal Ekuitas / Opening Balance Equity`, `EQUITY`) is now seeded and automatically balanced by `syncOpeningBalanceEquityAccount` whenever non-`3100` opening balances are added or edited via `POST`/`PATCH /api/accounts` (`EQUITY` account type is also supported in API validation and the workspace form). Combined seeded asset `idr_opening_balance` totals `IDR 254,500,000.00`, offset exactly by `3100` (`IDR 254,500,000.00`). Per UI convention ("Opening balance (IDR base)"), `1210` (`SAR`) and `1220` (`USD`) hold IDR-scale values (`32,000,000.00` and `25,000,000.00`) in `opening_balance`/`idr_opening_balance` while `native_opening_balance = 0.0000`; `bank-reconciliation-service.ts` now preserves native `0` instead of falling back to IDR-scale `openingBalance` (`DEFECT-04` resolved).

### 3.3 Ten Consolidated Financial Reports

Served at `GET /api/accounting/reports/:reportType` and `GET /api/accounting/reports/:reportType/export.xlsx`:

1. `client-payment`
2. `vendor-settlement` *(excludes client refund `RFND-*` slips)*
3. `admin-fee`
4. `general-ledger` *(457 journal entries / 1,065 lines live post-backfill)*
5. `trial-balance` *(16 rows; `integrityCheck.balanced` enforces both `periodBalanced` and `closingBalanced`, variance `IDR 0.00`)*
6. `accounts-receivable` *(110 rows; includes active client refunds negatively)*
7. `accounts-payable` *(110 rows; excludes client refund `RFND-*` slips)*
8. `fx-gain-loss`
9. `bank-reconciliation`
10. `booking-profitability`

---

## 4. Database Schema & Migration Report

- **Engine:** PostgreSQL `18.6` (Cloud SQL), schema `public`.
- **Schema Sync Mechanism:** Drizzle push workflow (`drizzle-kit push` / `cloudsql-update-schema`) configured via `src/db/drizzle.config.ts`.
- **Versioned Migration History:** **None.** The `drizzle` schema (`__drizzle_migrations`) does not exist in PostgreSQL (`hasDrizzleSchema: false`), and there is no `./drizzle` folder containing SQL migration files.
- **Schema Drift Check:** Read-only comparison of Drizzle `pgTable` definitions against `information_schema.columns` returned **0 drift** (`29/29` tables matched; `missingTables: []`, `extraTables: []`, `missingColumns: []`, `extraColumns: []`).
- **Constraints & Indexes (`public`):** `59` foreign keys, `13` unique constraints, `230` check constraints, `98` indexes.
- **Triggers (`public`):** `hhr_qr_assets_immutable_trg` (`UPDATE`), `hhr_ocr_results_immutable_trg` (`UPDATE`).

### 4.1 Live Table Inventory (29 Tables)

#### ERP & Accounting Tables (19)

| Table | Columns | Rows | Notes |
| --- | ---: | ---: | --- |
| `accounting_audit_logs` | 10 | 1,356 | Immutable-attempt, posting, reversal, fee, period, FX reval, and bank-recon audit trail |
| `accounts` | 11 | 26 | Active COA (`1100`–`7220`, including `5920` Adm Remittance and `3100` Opening Balance Equity = `IDR 254,500,000.00`) |
| `app_settings` | 2 | 7 | Application configuration |
| `bank_statement_lines` | 14 | 0 | Statement line items |
| `bank_statements` | 10 | 0 | Statement headers |
| `bookings` | 21 | 114 | `110` active bookings (`0` unjournaled after backfill) + `4` `Cancelled` |
| `business_leads` | 21 | 0 | Lead tracker records |
| `documents` | 18 | 17 | Invoices, receipts, statements |
| `fee_ledger` | 27 | 25 | Internal administrative fee ledger (`+4` from backfill incl. 2 standalone `POUT-ADM-*` slips) |
| `fiscal_periods` | 8 | 4 | `2026-06`, `2026-10`, `2026-11`, `2026-12` (all `OPEN`) |
| `fx_rates` | 9 | 2 | Stored exchange rates |
| `fx_revaluations` | 10 | 0 | Unrealized FX revaluation runs |
| `journal_entries` | 12 | 457 | `0` unbalanced, `0` empty; includes `+377` idempotent backfill journals (from `72` → `449`) and balanced zero-net regression test booking+reversal pairs |
| `journal_lines` | 14 | 1,065 | Total `idr_debit = 20,543,414,187.00`, `idr_credit = 20,543,414,187.00` |
| `parties` | 22 | 67 | Clients and vendors |
| `payments` | 47 | 205 | `0` unjournaled active payments (`157` active backfilled, `24` paired `VOIDED`/`REVERSAL` skipped, `24` already journaled) |
| `remittance_transfers` | 17 | 11 | Remittance transfer allocations |
| `remittances` | 21 | 2 | Remittance batches |
| `users` | 7 | 0 | Local RBAC directory; populated automatically on first verified Firebase sign-in (`div.marketingtamima@gmail.com` → `admin`, new users → `staff`) |

#### HHR Scanner & Audit Tables (10)

| Table | Rows |
| --- | ---: |
| `hhr_audit_log` | 123 |
| `hhr_bookings` | 25 |
| `hhr_ocr_results` | 107 |
| `hhr_passengers` | 21 |
| `hhr_qr_assets` | 154 |
| `hhr_reconciliation_log` | 34 |
| `hhr_reconciliations` | 22 |
| `hhr_scan_log` | 7 |
| `hhr_source_documents` | 21 |
| `hhr_tickets` | 22 |

---

## 5. Phase 4 & Phase 5 API Surface (`/api/*`)

Total Express `apiRouter.*` handlers in `src/server/api.ts`: **103** *(all protected by `requireAuth` and `blockViewerWrites` except `GET /api/health`, `GET /api/settings/asset/logo`, and `GET /api/settings/asset/favicon`)*. Key endpoints:

- **Authentication, RBAC & Maintenance:**
  - `GET /api/auth/me`, `GET /api/users` (`admin`), `PATCH /api/users/:id/role` (`admin`)
  - `POST /api/accounting/backfill-legacy` (`admin`, `finance`)
- **Payments & Remittances:**
  - `POST /api/payments` *(supports direct partial client refunds `RFND-*` restricted to `admin`/`finance`)*, `PATCH /api/payments` (`admin`, `finance`), `PATCH /api/payments/:id/admin-fee` (`admin`, `finance`)
  - `POST /api/payments/:id/void` (`admin`, `finance`), `POST /api/payments/:id/reallocate` (`admin`, `finance`), `GET /api/payments/:id/attachment`
  - `POST /api/remittances`, `PATCH /api/remittances`, `POST /api/transfers`, `PATCH /api/transfers`
- **Documents & Exports:**
  - `GET /api/documents`, `GET /api/documents/:id`, `POST /api/documents`
  - `GET /api/documents/:id/export`, `GET /api/documents/:id/export.xlsx`, `GET /api/documents/:id/file`
  - `POST /api/exports/document.xlsx`, `POST /api/exports/statement.xlsx` *(permitted for `viewer`)*
- **Fee Ledger:**
  - `POST /api/fees/authorize-client-charge` (`admin`, `finance`), `GET /api/fees/ledger`, `GET /api/fees/ledger/export.xlsx`, `GET /api/fees/:id/evidence`
- **Accounting, FX, Periods, Bank Reconciliation & Reports:**
  - `GET /api/accounting/overview`
  - `GET /api/accounting/journals`, `POST /api/accounting/journals` (`admin`, `finance`), `POST /api/accounting/journals/:id/reverse` (`admin`, `finance`)
  - `PATCH|PUT|DELETE /api/accounting/journals/:id` → `409 Conflict` (`JOURNAL_IMMUTABLE`)
  - `GET /api/accounting/periods`, `POST /api/accounting/periods/:code/close` (`admin`, `finance`), `POST /api/accounting/periods/:code/reopen` (`admin`, `finance`)
  - `POST /api/accounting/fx-rates` (`admin`, `finance`), `GET /api/accounting/fx-revaluation/preview`, `POST /api/accounting/fx-revaluation` (`admin`, `finance`)
  - `GET /api/accounting/bank-reconciliations`, `POST /api/accounting/bank-reconciliations` (`admin`, `finance`)
  - `POST /api/accounting/bank-reconciliations/:id/auto-match`, `match`, `unmatch`, `book-fee`, `finalize` (`admin`, `finance`)
  - `GET /api/accounting/reports/:reportType`, `GET /api/accounting/reports/:reportType/export.xlsx`

---

## 6. Security, Access Control & Environment Variables

### 6.1 Implemented Security Controls

- **Backend Authentication & RBAC (`DEFECT-03` — RESOLVED):** `src/middleware/auth.ts` (`requireAuth` and `blockViewerWrites`) is mounted across `/api/*` after only `GET /api/health`, `GET /api/settings/asset/logo`, and `GET /api/settings/asset/favicon`. Every protected call verifies a Firebase ID token via `adminAuth.verifyIdToken`, requires a verified email address, resolves/upserts the user in `users` (`src/db/users.ts`; `div.marketingtamima@gmail.com` bootstrapped to `admin`, new users default to `staff`, never accepting client-supplied roles), rejects deactivated accounts (`403`), blocks writes from `viewer` accounts (`403`, permitting only `POST /api/exports/document.xlsx` and `POST /api/exports/statement.xlsx`), enforces `requireRole('admin')` on `/api/users*`, `GET /api/settings/backup`, and `POST /api/settings/new-company`, and enforces `requireRole('admin', 'finance')` on accounting, period, FX, bank-reconciliation, fee-authorization, account, settings, booking archive/delete/correction, client refund, and payment approval/void/reallocation routes. All financial/accounting `actorUid`, `actorEmail`, and `authorizedByUid` values are derived exclusively from the verified token via `getVerifiedActor(req)`, and `/api/assistant` no longer allows `staff` callers to self-elevate with `body.role = 'finance'`.
- **Frontend Auth Gate & Authenticated Assets:** `src/components/auth-gate.tsx` wraps `<Workspace>` in Google Sign-In verified against `GET /api/auth/me` (clearing workspace cache, offline snapshot, and protected asset blob URLs on sign-out or `401`/`403`). `src/lib/api-auth.ts` (backed by the zero-dependency `src/lib/api-fetch.ts` helper so shared modules keep the Firebase client SDK out of `server.js` and `window.fetch` is never reassigned) attaches `Authorization: Bearer <token>` to same-origin `/api/*` requests via `apiFetch` (and to HHR XHR uploads via `getApiBearerToken`), converts protected `<a href="/api/...">` downloads to authenticated `Blob` downloads, and loads `stamp`/`signature` and HHR QR assets (`/api/hhr/qr/:id/image`, including `?hd=1` via `<HhrQrImage>`) through authenticated `blob:` URLs with one-shot `401` token refresh (`stamp`/`signature` keep `private, no-store`; HHR QR uses `private, max-age=3600` with `Vary: Authorization` for `?hd=1` and `private, max-age=31536000, immutable` for raw originals, both served with `Content-Security-Policy: sandbox`).
- **No Live Auth Bypass:** `setTokenVerifierForTesting` in `src/middleware/auth.ts` throws unconditionally when `NODE_ENV === 'production'` and is never invoked by `server.ts` or `src/` (used solely by the in-process `tests/_test-auth-harness.ts` server). Verified live on port `3000`: `Authorization: Bearer test-admin` returns `401`.
- **HTTP Hardening (`server.ts`):** `x-powered-by` disabled; `X-Content-Type-Options: nosniff`; `Referrer-Policy: strict-origin-when-cross-origin`; `Permissions-Policy: camera=(self), microphone=(), geolocation=()`; `Cache-Control: private, no-store` on `/api`; `Content-Security-Policy: sandbox` on fee evidence downloads.
- **Firestore Security Rules (`firestore.rules`):** Default-deny baseline, verified email requirement, and owner-or-admin checks across `bookingDocuments`, `jamaahManifests`, and `admins` (bootstrapped admin: `div.marketingtamima@gmail.com`). Static validation via `npx eslint firestore.rules` passed with `0` errors and `0` warnings.
- **Parameterization & Validation:** Drizzle ORM query builders / parameterized SQL queries; explicit accounting validation and fixed-point decimal parsing.

### 6.2 Remaining Security & Hardening Notes

1. **Database-Level Immutability:** Add PostgreSQL `BEFORE UPDATE OR DELETE` trigger functions on `journal_entries`, `journal_lines`, and `accounting_audit_logs` (matching `hhr_qr_assets_immutable_trg` / `hhr_ocr_results_immutable_trg`) and ensure only narrow status transitions are allowed at the SQL layer.
2. **Firebase Token Verification in Cloud Run:** `src/lib/firebase-admin.ts` initializes `initializeApp({ projectId: firebaseConfig.projectId })`. `verifyIdToken` verifies JWT signatures against Google's public JWKS certificates without requiring special IAM roles; ensure outbound HTTPS access to Google's JWKS endpoint is enabled in production and test a live Google sign-in during post-deployment smoke testing.

### 6.3 Environment Variables Inventory *(names only — no secret values)*

| Variable | Runtime Status | Required in Prod | Notes |
| --- | --- | --- | --- |
| `NODE_ENV` | SET (`development`) | **Yes (`production`)** | Must be `production` so Express serves compiled `dist/` and disables Vite middleware. |
| `PORT` | SET | **Yes (`3000`)** | HTTP bind port. |
| `APP_URL` | SET | Yes | Public application origin; documented in `.env.example`. |
| `SQL_HOST` | SET | **Yes** | Cloud SQL host/socket; mentioned in `.env.example` comments. |
| `SQL_USER` | SET | **Yes** | Application DB user; mentioned in `.env.example` comments. |
| `SQL_PASSWORD` | SET | **Yes** | Application DB password; mentioned in `.env.example` comments. |
| `SQL_DB_NAME` | SET | **Yes** | PostgreSQL database name; mentioned in `.env.example` comments. |
| `DATABASE_URL` | UNSET | Optional fallback | Used only if `SQL_*` fields are omitted. |
| `SQL_ADMIN_USER` / `SQL_ADMIN_PASSWORD` | UNSET | Optional (migrations) | Used only for `drizzle-kit` schema pushes; omitted from `.env.example`. |
| `GEMINI_API_KEY` | SET | Declared unused | Listed in `metadata.json` (`MAJOR_CAPABILITY_SERVER_SIDE_GEMINI_API`) and `.env.example`; no runtime reference currently exists in `src/` or `server.ts`. |
| `GOOGLE_APPLICATION_CREDENTIALS` / `FIREBASE_CONFIG` / `GOOGLE_CLOUD_PROJECT` / `GCLOUD_PROJECT` | UNSET | Recommended | Rely on Cloud Run runtime ADC in production once `requireAuth` is mounted. |
| `ANDROID_PACKAGE_NAME` / `ANDROID_SHA256_CERT_FINGERPRINTS` | UNSET | Optional (TWA) | Enables `/.well-known/assetlinks.json`; omitted from `.env.example`. |
| `ENABLE_HMR` / `DISABLE_HMR` | UNSET | Optional (dev only) | Ignored when `NODE_ENV=production`; omitted from `.env.example`. |

---

## 7. Pre-Deployment Verification Summary & Test Results

### 7.1 Pre-Deployment Gate Matrix

| # | Gate | Status | Evidence |
| --- | --- | --- | --- |
| 1 | Previous approval gates | **HOLD (OWNER APPROVAL)** | Phases 1–3 approved. All 7 HIGH/MEDIUM Phase 6 defects (`DEFECT-01`–`DEFECT-07`) are now resolved and verified; `DEFECT-08` (LOW) remains open. Awaiting explicit written OWNER approval before production deployment. |
| 2 | Database backup | **UNCONFIRMED (EXTERNAL)** | `pg_dump`, `psql`, and `gcloud` are not installed in this container; no local backup folder exists. Owner must confirm/create an on-demand Cloud SQL backup in GCP Console before release. |
| 3 | Migration status | **PARTIAL (PASS w/ gap)** | `29/29` tables match Drizzle schema (`0` drift; zero schema changes required for Option A). Gap: no `./drizzle` SQL files or `__drizzle_migrations` table (push-only history). |
| 4 | Environment variables | **PARTIAL (EXTERNAL PROD)** | `SQL_*`, `PORT`, `APP_URL`, `GEMINI_API_KEY` are set. Preview `NODE_ENV` is `development` (must be `production` on Cloud Run); `.env.example` omits optional `ANDROID_*`, `SQL_ADMIN_*`, `*_HMR` vars. |
| 5 | Access control | **PASS (backend/rules)** | `requireAuth`, `blockViewerWrites`, and `requireRole` enforced across `/api/*`; `AuthGate` & read-only `apiFetch` bearer helper wired in frontend; `firestore.rules` passes `eslint` (`0` errors/warnings); live `curl` confirms `401` on protected endpoints and spoofed `Bearer test-admin`. *(Live multi-user Firebase Google sign-in remains NOT RUN until browser smoke test.)* |
| 6 | Audit logs | **PASS w/ gap** | `accounting_audit_logs` has `1,356` rows and `hhr_audit_log` has `123` rows; all financial/accounting `actorUid`/`actorEmail` values now come from verified tokens. Gap: no DB-level immutability trigger on `accounting_audit_logs`. |
| 7 | PDF/XLSX output | **PARTIAL** | All 10 accounting `.xlsx` exports + Invoice/Receipt/Statement/Fee Ledger `.xlsx` exports verified via ExcelJS; print templates verified via React SSR (`renderToStaticMarkup`). Gap: interactive browser PDF (`html2canvas-pro`/`jsPDF`/`window.print()`) **NOT RUN** (no headless browser). |
| 8 | Financial reconciliation | **PASS (GL) w/ legacy note** | All `457` journals balance (`0` unbalanced, `0` empty; period Dr = Cr = `IDR 20,543,414,187.00`). Closing Trial Balance balances (`IDR 10,452,146,877.00` Dr = Cr, variance `IDR 0.00`). `0` unjournaled active bookings (`110` backfilled) and `0` unjournaled active payments (`157` backfilled). Note: `20` pre-existing `POSTED` payment journals from pre-Phase-5 test runs reference deleted `payments` rows (`DEFECT-05` note in Section 9), explaining the remaining AR (`IDR 2,988,527,529` GL vs `IDR 3,133,757,561` subledger) and AP (`IDR 2,861,586,691` GL vs `IDR 2,893,086,696` subledger) variance; not silently edited to preserve journal immutability. |
| 9 | Rollback procedure | **PARTIAL (EXTERNAL)** | Runbook documented in Section 8 (Level 1–4). Automated/verified rollback remains blocked externally until a Git commit tag and verified Cloud SQL backup/PITR snapshot exist. |

### 7.2 Automated Verification Evidence

| Check | Result | Details |
| --- | --- | --- |
| Build (`compile_applet` / `npm run build`) | **PASS** | Produced `dist/` and `server.js` cleanly. |
| Type Check (`lint_applet` / `tsc --noEmit`) | **PASS** | `0` TypeScript errors. *(Note: `package.json` `"lint"` runs `tsc --noEmit`.)* |
| Firestore Rules Lint (`npx eslint firestore.rules`) | **PASS** | `0` errors, `0` warnings (`@firebase/eslint-plugin-security-rules`). |
| `duration-ux.test.ts`, `lead-tracker.test.ts`, `multi-currency-payment-engine.test.ts` | **PASS** | `19/19` passed. |
| `phase4-payment-documents.test.ts` | **PASS** | `4/4` passed. |
| `phase5-accounting-reporting.test.ts` | **PASS** | `1/1` passed. |
| `phase6-full-system-validation.test.ts` | **PASS** | `1/1` passed (`474` journals checked; `1` LOW finding = `DEFECT-08`; `0` HIGH/MEDIUM). |
| `defect-remediation.test.ts` | **PASS** | `1/1` passed (end-to-end verification of `DEFECT-01`–`DEFECT-07` + backfill idempotency). |
| `regression.test.ts` | **PASS** | `49/49` passed (`48/49` in full run + `1/1` re-run of `PERF: Live Server branding` after mirroring `server.ts`'s `Cache-Control: private, no-store` header in `tests/_test-auth-harness.ts`). |
| **Total Automated Tests** | **PASS (75/75)** | All 8 suites green. |
| Live `curl` Auth & Routing Probe (`127.0.0.1:3000`) | **PASS** | `/api/health` → `200` (`{"ok":true}`), `/` → `200`, `/api/settings/asset/logo` → `200`, `/api/settings/asset/favicon` → `200`; unauthenticated `/api/workspace`, `/api/accounting/overview`, `POST /api/accounting/periods/2030-01/close`, `/api/settings/backup`, `/api/settings/asset/stamp`, `/api/settings/asset/signature` → `401`; spoofed `Authorization: Bearer test-admin` → `401`. |
| Interactive Browser Workflows / UI Rendering | **NOT RUN** | No headless browser binary available in container. |
| Browser PDF Generation (`jsPDF` / `window.print()`) | **NOT RUN** | No headless browser binary available in container. |
| Live Multi-User Firebase Auth / Firestore Rules | **NOT RUN** | Requires interactive authenticated user sessions against Firebase Auth & Firestore. |
| Post-Deployment Production Smoke Tests | **NOT RUN** | Pending actual production deployment after OWNER approval. |

---

## 8. Rollback Instructions

> **Prerequisite:** Before every production release, create an on-demand Cloud SQL backup and record the current active Cloud Run revision name (and push/tag source to Git once connected).

### 8.1 Level 1 — Transaction-Level Accounting Rollback (Preferred for Data Errors)

Use when application code is healthy and only a specific payment, fee, or journal entry is wrong:

1. **Journal Entry:** `POST /api/accounting/journals/:id/reverse` with `{ "reversalDate": "YYYY-MM-DD", "reason": "<ticket/reason>" }`. Never run manual SQL `UPDATE`/`DELETE` on `journal_entries` or `journal_lines`.
2. **Payment:** `POST /api/payments/:id/void` (`admin`/`finance`). Automatically cascades reversals to any linked `REMITTANCE_CLEAR`, `CLIENT_ADVANCE_CLEAR`, or `VENDOR_ADVANCE_CLEAR` journals (`DEFECT-01` resolved).
3. **Verify:** Re-check `GET /api/accounting/reports/trial-balance` and `GET /api/accounting/reports/general-ledger` to confirm Dr = Cr.

### 8.2 Level 2 — Application Code Rollback (Cloud Run / AI Studio)

Use when the new build introduces a runtime error without breaking schema compatibility:

1. In Google Cloud Console → **Cloud Run** → select the production service → **Revisions** tab.
2. Locate the last known healthy revision (or revert via AI Studio Publish / GitHub history once connected).
3. Click **Manage Traffic** and route `100%` of traffic back to the prior revision.
4. Verify `GET /api/health` returns `{"ok":true}` and confirm UI loads cleanly (users may need a hard refresh to clear the updated PWA service worker `dist/sw.js`).

### 8.3 Level 3 — Database Rollback (Destructive — Owner Approval Required)

Use **only** if a schema change or data corruption cannot be reversed via Level 1:

1. Put the service in maintenance mode (route traffic away or stop incoming writes) to prevent split-brain writes during restore.
2. In Google Cloud Console → **SQL** → select the Cloud SQL PostgreSQL instance → **Backups**.
3. Choose either the pre-deployment **on-demand backup** or **Point-in-Time Recovery (PITR)** targeting a timestamp strictly before the faulty deployment/migration.
4. Restore to the instance (or restore to a clone first to verify row counts and GL balances before swapping `SQL_HOST`).
5. Roll back the application container (Level 2) to the revision matching the restored schema.
6. Confirm zero schema drift, `GET /api/health`, and `SUM(idr_debit) = SUM(idr_credit)` on `journal_lines`.

### 8.4 Level 4 — Firestore Security Rules Rollback

If `firestore.rules` was deployed and causes access regressions:

1. In Firebase Console → **Firestore Database** → database `ai-studio-tamimabusinessop-6d3447cd-e595-496e-8e23-3d03be283f02` → **Rules** → select the previous release in version history and click **Publish**; or restore the prior `firestore.rules` file and run `firebase deploy --only firestore:rules`.

---

## 9. Known Limitations & Defect Register (from Phase 6)

| ID | Severity | Status | Area | Resolution / Description |
| --- | --- | --- | --- | --- |
| `DEFECT-01` | **HIGH** | **RESOLVED** | Voiding Remittance Payouts | `reversePaymentAccounting` now cascades reversals via `reverseJournalEntryById` to any non-reversed `REMITTANCE_CLEAR`, `CLIENT_ADVANCE_CLEAR`, and `VENDOR_ADVANCE_CLEAR` journals linked to the voided payment, leaving account `1130` at `IDR 0.00`. |
| `DEFECT-02` | **HIGH** | **RESOLVED** | Payment Reallocation | `POST /api/payments/:id/reallocate` now reverses the original payment's GL journal and fee-ledger entries, then reposts a balanced GL journal and preserved fee metadata against the target booking (blocking reallocation of client refund slips with `400`). |
| `DEFECT-03` | **HIGH** | **RESOLVED** | Backend Authentication | Mounted `requireAuth` and `blockViewerWrites` across `/api/*` (exempting only `/api/health`, `logo`, and `favicon`); added `GET /api/auth/me`, `GET /api/users`, `PATCH /api/users/:id/role`; enforced `requireRole` on privileged endpoints; derived all financial/accounting actor IDs from verified tokens; blocked `/api/assistant` role escalation; added frontend `AuthGate` and authenticated fetch/blob-asset interceptor. |
| `DEFECT-04` | **MEDIUM** | **RESOLVED** | Trial Balance Opening Equity | Seeded system control account `3100` (`EQUITY`, `IDR 254,500,000.00`) and added `syncOpeningBalanceEquityAccount` auto-sync on `ensureSeed` and `POST`/`PATCH /api/accounts`; enabled `EQUITY` account type in API and UI; preserved native `0` opening balance in `bank-reconciliation-service.ts` for non-IDR accounts; updated Trial Balance `integrityCheck.balanced` to enforce both `periodBalanced` and `closingBalanced` (`closingVarianceIdr = "0.00"`). |
| `DEFECT-05` | **MEDIUM** | **RESOLVED** | Legacy GL & Subledger Sync | Wired GL posting/reposting into Master Booking Import (`POST /api/bookings/master-import`), `handleDirectBookingEdit` (on financially material edits), and `/api/assistant` (`/bayar_client`, `/approve`); executed idempotent `backfillLegacyAccountingJournals` (`110` active bookings + `157` active payments incl. `2` standalone `POUT-ADM-*` slips posted; `4` cancelled bookings & `24` paired `VOIDED`/`REVERSAL` rows skipped; `0` unjournaled active records remaining). Also optimized `ensureSystemControlAccounts` and `ensureSeed` to check existing accounts before inserting to avoid lock contention. |
| `DEFECT-06` | **MEDIUM** | **RESOLVED** | Payment Approval Transitions | Wrapped `PATCH /api/payments` and `/api/assistant` `/approve` in transactions with advisory locks; added idempotent `reclassifyClientAdvanceToArAccounting` (`2200 → 1110`), guarded reversal on return to `PENDING_APPROVAL`, idempotent `postRemittanceClearingDeliveryAccounting` (`1130 → 2110`), and `postVendorAdvanceToApClearingAccounting` (`1120 → 2110`). |
| `DEFECT-07` | **MEDIUM** | **RESOLVED** | Partial Client Refunds | Enabled `POST /api/payments` with `direction='out'` and `party.kind='client'` (`admin`/`finance` only, `RFND-*` prefix, over-refund and payout-guard validation, blocks inline admin fee/remittance), posting `postClientRefundAccounting` (`Dr 1110` [or `2200`] / `Cr Bank`, `sourceType: 'CLIENT_REFUND'`). Updated `evaluateVendorPayoutGuard`, `computeBookingSideProgress`, void guard, and `accounts-receivable`/`accounts-payable`/`vendor-settlement` reports. |
| `DEFECT-08` | **LOW** | **OPEN** | Vendor-Borne Fee Contra | `WITHHELD_NET_WIRE` vendor-borne fee defaults to crediting `5910` (contra-expense), which can yield a credit/negative expense balance if no offsetting bank-fee debit is booked. *(Retained as documented open LOW item.)* |

### Additional Operational Limitations

- **No Git version control** initialized in workspace (recommend syncing to GitHub before production release for traceable commit SHAs and rollbacks).
- **No versioned SQL migrations** (`drizzle-kit push` only; adopt `drizzle-kit generate` + `migrate` before production schema evolution).
- **No DB-level immutability triggers** on `journal_entries`, `journal_lines`, or `accounting_audit_logs` (API-layer enforcement only).
- **Pre-existing orphaned payment journals (20 rows, pre-Phase-5):** `journal_entries` IDs `5, 6, 7, 12, 13, 14, 15, 20, 27, 28, 37, 38, 39, 44, 45, 46, 47, 52, 59, 60` (`POSTED` `PAYMENT_IN`/`PAYMENT_OUT`) reference deleted `payments` rows from pre-Phase-5 test runs (`PAYMENT_IN` `~IDR 146.06M`, `PAYMENT_OUT` `~IDR 32.20M`), accounting for the remaining delta between GL `1110`/`2110` and the live AR/AP subledgers (`BOOKING_AR` matches `arBookedIdr = IDR 6,407,104,685` exactly). They were intentionally left untouched (no silent edits to posted journals); the owner should review and formally reverse any confirmed test entries via `POST /api/accounting/journals/:id/reverse`.
- **Residual balanced test journals** from `regression.test.ts` (each is a balanced booking + reversal pair totaling `IDR 0.00` net closing balance, including baseline IDs `404–407` and `585–588` plus `8` additional balanced entries from the latest regression run).
