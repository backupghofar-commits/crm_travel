# PROJECT_BASELINE.md

**Application:** TAMIMA - Business Operations (`react-example` package)  
**Baseline Snapshot Date:** 2026-11-24  
**Status:** Read-Only Discovery Complete (Zero code, schema, or data mutations performed)

---

## 1. Rollback & Version Control Checkpoint Status (CRITICAL LIMITATION)

- **Git / VCS Status:** **NOT INITIALIZED.** Running `git status` and inspecting `.git` confirms there is no `.git` directory (`fatal: not a git repository`).
- **Environment Limitation:** This workspace currently has **no version-control commit, branch, or tag rollback point**.
- **Existing Partial Snapshot Mechanism:**
  - Application endpoint `GET /api/settings/backup` (`getCompanyFullBackup()` in `src/lib/finance.ts`) exports a JSON snapshot of core finance/ERP tables (`parties`, `accounts`, `bookings`, `payments`, `remittances`, `remittanceTransfers`, `appSettings`).
  - **Coverage Gap:** `/api/settings/backup` does **not** include `documents`, `users`, or any of the 10 `hhr_*` tables (`hhr_bookings`, `hhr_passengers`, `hhr_tickets`, `hhr_source_documents`, `hhr_qr_assets`, `hhr_ocr_results`, `hhr_reconciliations`, `hhr_reconciliation_log`, `hhr_scan_log`, `hhr_audit_log`).
  - **Static Archive Found in `public/`:** `public/assets/aistudio/recreate-full-stack-nextjs-app__2__b4b7352b.zip` (769,933 bytes) exists on disk as a migration archive inside `public/`.
- **Required Safeguard Before Any Future Risky Modifications:**
  1. Initialize a clean Git commit or create an excluded filesystem backup archive before editing source files.
  2. Perform a full PostgreSQL dump (`pg_dump`) covering all 18 tables before any schema migration, cleanup, or destructive test.

---

## 2. Runtime, Package Manager & Build System

| Component | Verified Version / Value | Source / Evidence |
|---|---|---|
| **Node.js** | `v22.23.5` | Shell check (`node -v`) |
| **Package Manager / Lockfile** | Bun `1.4.4` (`bun.lock`, 142,636 bytes); npm `10.9.9` available; no `package-lock.json` | Workspace root |
| **UI Framework** | React `19.0.1` + React DOM `19.0.1` (SPA) | `package.json`, `src/main.tsx`, `src/App.tsx` |
| **Bundler / Dev Middleware** | Vite `8.3.0` (`@vitejs/plugin-react` `6.1.1`) | `vite.config.ts`, `server.ts` |
| **CSS System** | Tailwind CSS `4.3.3` via `@tailwindcss/vite` + custom variables (`src/index.css`, 1,178 lines) | `vite.config.ts`, `src/index.css` |
| **Backend Server** | Express `4.21.2` (`server.ts`, port `3000`, `0.0.0.0`, 50 MB JSON/URL-encoded body limit) | `server.ts`, `src/server/api.ts` |
| **Database & ORM** | PostgreSQL (`pg` `8.23.1`) + Drizzle ORM `0.45.4` (`drizzle-kit` `0.31.11`) | `src/db/index.ts`, `src/db/schema.ts`, `src/db/drizzle.config.ts` |
| **TypeScript** | `7.0.2` (`tsc --noEmit`, target `ES2022`, `bundler` moduleResolution) | `package.json`, `tsconfig.json` |
| **Document / OCR / QR Stack** | `pdf-lib` `1.17.1`, `pdfjs-dist` `6.4.299`, `jsqr` `1.4.0`, `tesseract.js` `7.0.0`, `@tesseract.js-data/eng` `1.0.0`, `@napi-rs/canvas` `1.0.13` | `package.json`, `src/lib/hhr-*-engine.ts` |
| **NPM Scripts** | `dev`: `tsx server.ts` · `build`: `vite build` · `start`: `node server.ts` · `lint`/`typecheck`: `tsc --noEmit` | `package.json` |

---

## 3. Repository Structure & Entry Points

- **Total Source/Config Files Scanned:** 50 code/config files across root and `src/`
- **Root Entry Points:**
  - `server.ts` (62 lines) — Express HTTP server on port `3000`; sets security headers (`nosniff`, `Referrer-Policy`, `Permissions-Policy`), mounts `/api` (`src/server/api.ts`), attaches `vite.middlewares` in non-production, serves `dist/` + `index.html` fallback in production.
  - `index.html` (24 lines) — Loads Google Fonts (`Plus Jakarta Sans`, `JetBrains Mono`) and mounts `/src/main.tsx`.
  - `vite.config.ts` (25 lines) — Configures `@` -> `./src`, plus Next.js migration shims:
    - `'next/navigation'` -> `./src/lib/next-navigation-shim.ts`
    - `'next/link'` -> `./src/lib/next-link-shim.tsx`
  - `tsconfig.json` (29 lines) — Mirrors the `@`, `next/navigation`, and `next/link` path aliases.
  - `metadata.json` — App name `"TAMIMA - Business Operations"`, declares capability `"MAJOR_CAPABILITY_SERVER_SIDE_GEMINI_API"`.
  - `.env.example` — Documents `GEMINI_API_KEY` and `APP_URL` (PostgreSQL env vars `SQL_HOST`, `SQL_USER`, `SQL_PASSWORD`, `SQL_DB_NAME`, `SQL_ADMIN_USER`, `SQL_ADMIN_PASSWORD`, `DATABASE_URL` are consumed in `src/db/index.ts` and `src/db/drizzle.config.ts`).

### Folder Tree Summary (`src/`)
- `src/main.tsx` (6 lines) -> mounts `<App />` & imports `src/index.css`.
- `src/App.tsx` (6 lines) -> renders `<Workspace />` from `src/components/workspace.tsx`.
- `src/server/api.ts` (2,717 lines) -> 48 Express API endpoints across ERP/Finance, Documents, Assistant, and HHR Rail workflows.
- `src/middleware/auth.ts` (29 lines) -> Firebase Admin token verification middleware (currently unmounted).
- `src/db/`:
  - `index.ts` (46 lines) — Singleton PostgreSQL `Pool` (`SQL_HOST` or `DATABASE_URL`) + Drizzle instance.
  - `schema.ts` (444 lines) — 18 PostgreSQL tables across Core/Auth, Travel ERP/Finance, and HHR Rail.
  - `users.ts` (21 lines) — `getOrCreateUser()` helper (currently unused).
  - `drizzle.config.ts` (38 lines) — Drizzle Kit config pointing to `./src/db/schema.ts` and `./drizzle`.
- `src/components/` (16 files):
  - Core ERP & Documents: `workspace.tsx` (7,420 lines), `booking-module.tsx` (3,553 lines), `document-templates.tsx` (3,381 lines), `visa-package-info.tsx` (1,744 lines), `statement-template.tsx` (1,194 lines), `invoice-form.tsx` (278 lines), `invoice-template.tsx` (9-line re-export).
  - HHR Rail UI: `hhr-ticket-view.tsx` (2,078 lines), `hhr-import.tsx` (873 lines), `hhr-boarding-pass.tsx` (527 lines), `hhr-group-print.tsx` (461 lines), `hhr-manage.tsx` (440 lines), `hhr-group-manifest.tsx` (252 lines), `hhr-scanner.tsx` (252 lines), `hhr-reconcile-panel.tsx` (245 lines), `hhr-audit.tsx` (172 lines).
- `src/lib/` (22 files):
  - Core Business & Templates: `calc.ts` (774 lines), `invoice.ts` (661 lines), `finance.ts` (531 lines), `print-layout.ts` (300 lines).
  - Shims & Unused Auth: `next-navigation-shim.ts` (56 lines), `next-link-shim.tsx` (24 lines), `firebase-admin.ts` (12 lines), `firebase.ts` (8 lines).
  - HHR Rail Logic & Engines: `hhr-ocr-parse.ts` (730 lines), `hhr.ts` (642 lines), `hhr-reconcile.ts` (500 lines), `hhr-ticket-view.ts` (449 lines), `hhr-ocr.ts` (397 lines), `hhr-reconcile-core.ts` (381 lines), `hhr-scan.ts` (323 lines), `hhr-qr-engine.ts` (319 lines), `hhr-ticket-pdf.ts` (307 lines), `hhr-ocr-engine.ts` (285 lines), `hhr-manage.ts` (260 lines), `hhr-qr.ts` (245 lines), `hhr-audit.ts` (198 lines), `hhr-ticket-model.ts` (194 lines).

---

## 4. Database Schema Baseline (PostgreSQL / Drizzle — 19 Tables)

1. **Auth / User Placeholder (1 table):**
   - `users` (`id`, `uid` unique, `email`, `createdAt`) — unused by routes.
2. **Travel ERP, Finance & Documents (8 tables):**
   - `parties` — clients/agents & vendors, PIC contacts, payment terms, preferred currency, bank details.
   - `accounts` — chart of accounts (`code` unique, `name`, `type`, `currency`, `openingBalance`).
   - `bookings` — operational bookings (`reference` unique, `service`, `clientId`, `vendorId`, `currency`, `clientCurrency`, `vendorCurrency`, `sell`, `hpp`, JSON `serviceDetails` storing LA components, multi-room hotel items, manual exchange rate & payment tenor schedule).
   - `payments` — Pay In / Pay Out ledger (`number` unique, `direction`, `transactionDate`, `partyId`, `bookingId`, `currency`, `amount`, `actualRate`, `baseAmount`, `method`, `accountId`, `termin`, `approvalStatus`, `attachmentName`, `attachmentData`).
   - `remittances` — cash delivery intermediaries (`code` unique, PIC, bank payout details, `defaultRate`).
   - `remittance_transfers` — payout leg state (`paymentId` unique FK, `remittanceId`, `status`, `sentDate`, `confirmedDate`).
   - `app_settings` — key/value JSON settings (`company_profile`, `visa_defaults`, `document_design`, etc.).
   - `documents` — Invoice, Confirmation Letter (CL), Cash Receipt, Voucher, Letter, Other (`documentNumber` unique, `invoiceData` JSON, or base64 `fileData`).
3. **HHR Haramain High-Speed Rail Subsystem (10 tables):**
   - `hhr_bookings` (`bookingCode` unique, optional FK `bookingId` -> `bookings.id`)
   - `hhr_passengers` (`(hhrBookingId, passengerIndex)` unique)
   - `hhr_tickets` (`ticketNumber` unique, FK to booking/passenger/source doc)
   - `hhr_source_documents` (uploaded ticket PDFs/images, checksum, `processingStatus`)
   - `hhr_qr_assets` (`(sourceDocumentId, qrPage, qrIndex)` unique, immutable raw QR image & payload via PostgreSQL trigger ensured by `ensureHhrQrImmutabilityGuard()`)
   - `hhr_ocr_results` (`(sourceDocumentId, page)` unique, immutable raw OCR text/json via PostgreSQL trigger ensured by `ensureHhrOcrImmutabilityGuard()`)
   - `hhr_reconciliations` (`(sourceDocumentId, page)` unique, indexes on `ticketNumber` and `hhrBookingId`, duplicate detection & field check results)
   - `hhr_reconciliation_log` (append-only reconciliation state audit)
- `hhr_scan_log` (append-only internal QR scanner validation log)
- `hhr_audit_log` (append-only HHR operational audit events)

---

## 5. Baseline Verification Snapshot (Observed Commands)

| Check | Command | Result |
|---|---|---|
| **TypeScript Typecheck / Lint** | `npm run lint` (`tsc --noEmit`) | **PASS** (0 errors) |
| **Production Client Build** | `npm run build` (`vite build`) | **PASS** in `1.45s` (`1,681` modules; `dist/assets/index-BPGNcuD-.css` `133.00 kB`, `dist/assets/index-VHM5KY0d.js` `1,596.97 kB` / `346.82 kB` gzip; Vite emitted chunk-size > 500 kB warning & `__dirname` configLoader native warning) |
| **Live Server Health** | `curl -i http://localhost:3000/api/health` | **PASS** (`HTTP/1.1 200 OK`, `{"ok":true}`, security headers present) |
| **Static Bundle Side-Effect** | `ls -la public/assets/aistudio` | `recreate-full-stack-nextjs-app__2__b4b7352b.zip` (769,933 B) is inside `public/` and copied to `dist/` on build |
