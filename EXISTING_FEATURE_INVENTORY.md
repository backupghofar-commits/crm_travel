# EXISTING_FEATURE_INVENTORY.md

**Application:** TAMIMA - Busine ss Operations  
**Architecture:** React 19 SPA (`src/components/workspace.tsx`) + Express 4 API (`src/server/api.ts`) + PostgreSQL (`src/db/schema.ts`)

---

## 1. Navigation Routes & UI Modules (`src/components/workspace.tsx`)

Client-side routing is managed via `src/lib/next-navigation-shim.ts` (`usePathname` / `useRouter` pushing History API URLs):

| Route | Section | Component / Handler | Purpose |
|---|---|---|---|
| `/dashboard` | Workspace | `Workspace` + `DashboardTimetable` | KPI summary cards (Pay In, Pay Out, Client/Vendor Outstanding), operational booking timetable, recent bookings, quick actions |
| `/bookings` | Workspace | `BookingModule` (`src/components/booking-module.tsx`) | Multi-service booking CRUD, LA/Hotel conflict audit, full-screen booking detail, actual In/Out ledger, manual kurs & payment tenor sync |
| `/invoice` | Workspace | `DocumentsModule` + `DocumentTemplateViewerModal` (`src/components/document-templates.tsx`) | Booking document register (Invoice, CL, Receipt, Voucher, Letter, Other), document creation/upload, Document Design Studio, A4 print & `.xls` export |
| `/crm` | Workspace | `Workspace` CRM view + `PartyForm` | Agent/Client & Vendor directory with PIC, payment terms, bank details, search & status filter |
| `/remittance` | Workspace | `Workspace` Remittance view + `TransferLegs` | Cash intermediary partner management & Kantor -> Remittance -> Vendor payout delivery leg tracking |
| `/visa`, `/hotel`, `/flight`, `/armada`, `/handling`, `/muasah`, `/ticket` | Services | `ServicePage` + `VisaPackageInfoModule` (`src/components/visa-package-info.tsx`) | Service-filtered bookings view; `/visa` includes toggleable Umrah Package Info builder & WhatsApp brochure generator |
| `/ticket/hhr` | Ticket / HHR | `HhrImportPage` (`src/components/hhr-import.tsx`) + `HhrReconcilePanel` | HHR PDF/Image upload, QR extraction, OCR/text-layer parsing, manual field review, reconciliation |
| `/ticket/hhr-tickets` | Ticket / HHR | `HhrTicketsPage` (`src/components/hhr-ticket-view.tsx`) | Tamima HHR Ticket View, Boarding Pass (`hhr-boarding-pass.tsx`), Group Manifest (`hhr-group-manifest.tsx`), Group Batch Print (`hhr-group-print.tsx`), price/ticket edit & PDF export |
| `/ticket/hhr-booking` | Ticket / HHR | `HhrManagePage` (`tab="bookings"`) | HHR grouped bookings (`bookingCode`), seat count, route, departure date, operational link |
| `/ticket/hhr-passenger` | Ticket / HHR | `HhrManagePage` (`tab="passengers"`) | HHR passenger roster (passport, seat, PNR, status) |
| `/ticket/hhr-ticket-list` | Ticket / HHR | `HhrManagePage` (`tab="tickets"`) | HHR ticket register showing source document, QR status, OCR status, and reconciliation status |
| `/ticket/hhr-scan` | Ticket / HHR | `HhrScannerPage` (`src/components/hhr-scanner.tsx`) | Internal QR Scanner simulation (upload scan or paste QR payload -> 7-step validation against DB) |
| `/ticket/hhr-history` | Ticket / HHR | `HhrAuditPage` (`src/components/hhr-audit.tsx`) | Unified read-only audit timeline (`hhr_audit_log` + `hhr_reconciliation_log` + `hhr_scan_log`) |
| `/payment`, `/payment/pay-in`, `/payment/pay-out` | Finance | `Workspace` + `PaymentForm` + `TransactionsTable` + `DraftTextModal` | Financial movement KPIs, period chart (`TrendChart`), Pay In / Pay Out forms, Remittance legs, WhatsApp/Email Draft Text composer, Kwitansi receipt trigger |
| `/payment/profit-loss` | Finance | `Workspace` P&L view | Realized IDR P&L per booking (actual Pay In minus actual Pay Out), service breakdown, general cashflow |
| `/payment/accounts` | Finance | `Workspace` + `AccountForm` | Chart of Accounts (`ASSET`, `INCOME`, `EXPENSE`, `LIABILITY`) with live balance calculation |
| `/payment/report`, `/reports` | Finance / Reports | `Workspace` + `StatementPaper` + `StatementPreviewModal` (`src/components/statement-template.tsx`) + `src/lib/print-layout.ts` | Client/Agent, Vendor, and Internal Statements of Account (Booking + Payment history filters, Tenor/Kurs visibility, running balance, Auto Portrait/Landscape fit-page preview & print) + P&L report |
| `/payment/assistant` | Finance | `AssistantPage` (`POST /api/assistant`) | Command chat assistant to query balances/bookings, record payments, confirm remittance legs, and approve pending payouts |
| `/settings` | System | `Workspace` Settings (`profile`, `new-company`, `visa`, `accounts`) | Company profile/branding (logo, stamp, signature pad/type/upload, favicon), Document Design Studio defaults, Visa defaults, Chart of Account reset, JSON backup download, and "Set as New Company" selective reset |

---

## 2. Core Travel ERP & Finance Workflows

### 2.1 Booking Formulas, Multi-Currency & LA Conflict Audit (`src/lib/calc.ts`, `src/components/booking-module.tsx`)
- **7 Supported Services (`SERVICE_FORMULAS`):**
  1. `Visa` (Pax × Unit Rate + optional Bus Armada split `fullGroup / chargeSeat × rate / pax`)
  2. `Hotel` (Multi-room builder `computeHotelRoomItems` supporting city, hotel name, check-in/out nights, room type, room qty, sell/cost rates, or simple qty × nights)
  3. `Flight` (Pax × Rate per leg/route)
  4. `Armada` (Units × Days × Rate)
  5. `Handling` (Pax × Rate)
  6. `Muasah` (Pax × Rate)
  7. `Ticket` (Tickets × Rate)
- **Land Arrangement (LA) Sub-Components & Double-Booking Guard:**
  - `computeLaComponents()` aggregates hotel, armada, flight, visa, handling, and ticket sub-items inside a booking's `serviceDetails`.
  - `detectLaDoubleBookings()` + `POST /api/bookings/check-conflicts` audits overlapping dates for identical Hotel + City + Room Type or overlapping Armada vehicle/driver schedules against existing bookings.

### 2.2 Payment Tenor & Manual Kurs Synchronization (`src/lib/calc.ts`, `src/server/api.ts`)
- **Tenor Presets:** `1x` (100% Lunas), `2x` (50%/50%), `3x` (30%/40%/30%), `4x` (25% × 4), and `custom` milestones, persisted in `bookings.serviceDetails`.
- **Manual Kurs Acuan:** Stores manual origin-currency-to-IDR rate (`SAR`/`USD`/`IDR`) per booking via `computeTenorSchedule()` and `POST /api/bookings/:id/tenor`, automatically syncing across booking detail views, payment forms, transaction tables, statements (`StatementPaper`), invoices, and confirmation letters.

### 2.3 Full-Screen Booking Detail & Actual Cash Ledger (`src/components/booking-module.tsx`, `src/server/api.ts`)
- **Full-Screen View:** Clicking a booking opens a full-screen detail view presenting actual recorded Pay In and Pay Out transactions (`payments` table rows), never estimated/percentage figures.
- **Strict Financial Integrity Cap (`Out <= In`):** Backend enforces on `POST /api/payments` and `PATCH /api/payments` (`direction === "out"`) that cumulative Pay Out for a booking cannot exceed total approved Pay In (IDR base comparison); `bookingPaid` summaries and approval workflow (`PENDING_APPROVAL` / `APPROVED` / `REJECTED`) preserve ledger consistency.
- **Payment Attachments & Remittance Legs:** Supports proof uploads (`GET /api/payments/:id/attachment`) and automatic/linked `remittanceTransfers` delivery tracking (`POST /api/transfers`, `PATCH /api/transfers`).

### 2.4 Document Templates, Design Studio & Exports (`src/components/document-templates.tsx`, `src/lib/invoice.ts`)
- **Structured Templates:**
  - `InvoicePaper` (Commercial Invoice with terbilang ID, line items, FX rate conversion, deposit/balance due, payment tenor table, stamp/signature)
  - `ConfirmationLetterPaper` (Hotel/itinerary schedule, service scope, terms, tenor)
  - `CashReceiptPaper` (Official Kwitansi Kas linked to Pay In/Out)
- **Customization (`DocumentDesignSettings`):** Theme color presets (`navy`, `emerald`, `amber`, `royal`, `crimson`, `monochrome`), header style (`corporate`, `modern`, `minimal`), font (`sans`, `serif`, `mono`), density, watermark (`LUNAS`, `PAID`, `DRAFT`, `OFFICIAL`, custom), and guilloche/double receipt borders, saved via `POST /api/settings`.
- **Exports:** Document Preview modal -> Browser A4 Print/Save PDF, Excel XML Spreadsheet (`GET /api/documents/:id/export?format=xls` via `invoiceToXls`), and uploaded binary attachment download (`GET /api/documents/:id/file`).

### 2.5 Statement of Account & Auto Fit-Page Print Engine (`src/components/statement-template.tsx`, `src/lib/print-layout.ts`)
- **Statement Views:** `Client` (Agent/Client), `Vendor` (Supplier), and `Internal` (Company-wide booking & cashflow ledger).
- **Granular Filters:** Party, Product/Service, Specific Booking Ref, Payment Status (`ALL`, `PAID`, `PARTIAL`, `UNPAID`), Transaction Kind (`ALL`, `BOOKING_ONLY`, `PAYMENT_ONLY`), Date Preset/Custom Range, plus toggles for Running Balance (`Saldo Berjalan`) and Tenor & Kurs display.
- **Auto Orientation & Zero-Clip Print Engine (`detectReportPrintLayout` in `src/lib/print-layout.ts`):**
  - Measures rendered DOM & table widths at `735px` (A4 Portrait) and `1055px` (A4 Landscape).
  - In `auto` mode, switches dynamically to `landscape` if portrait overflows or dense multi-column tables (>= 8 columns) would clip, calculates exact CSS `fitScale` (`zoom <= 1`) so content fits the page with minimal blankspace and zero horizontal truncation, and provides a pre-execution `StatementPreviewModal` before Print / PDF export.

---

## 3. Haramain High-Speed Rail (HHR) Subsystem Workflows

### 3.1 Multi-Stage Ticket Ingestion & Integrity Pipeline
1. **Upload & Group (`POST /api/hhr/import`, `src/lib/hhr.ts`):** Accepts PDF/JPG/PNG (max 8 MB, up to 10 files in UI queue), computes SHA-256 checksums, and groups under `hhr_bookings` by `bookingCode`.
2. **QR Extraction (`POST /api/hhr/qr/extract`, `src/lib/hhr-qr-engine.ts`, `src/lib/hhr-qr.ts`):** Uses `@napi-rs/canvas` + `pdfjs-dist` + `jsqr` to locate, crop, decode, and store original QR image crops in `hhr_qr_assets` (enforced immutable via PostgreSQL trigger).
3. **OCR & Text-Layer Extraction (`POST /api/hhr/ocr/extract`, `src/lib/hhr-ocr-engine.ts`, `src/lib/hhr-ocr-parse.ts`, `src/lib/hhr-ocr.ts`):** Reads embedded PDF text directly (`TEXT_LAYER`) or runs `tesseract.js` (`@tesseract.js-data/eng`) fallback (`TESSERACT`), parsing 18 ticket fields. Raw output is DB-trigger immutable; operators can submit normalized corrections via `POST /api/hhr/ocr/page/:id/manual`.
4. **Reconciliation & Duplicate Detection (`POST /api/hhr/reconcile`, `src/lib/hhr-reconcile.ts`, `src/lib/hhr-reconcile-core.ts`):** Cross-checks OCR fields against QR payload tokens and existing booking records, flagging `VERIFIED` vs `REVIEW_REQUIRED`, detecting duplicate files/pages/tickets/seats, and logging every state transition in `hhr_reconciliation_log`.
5. **Presentation, Editing & PDF Generation (`src/components/hhr-ticket-view.tsx`, `hhr-boarding-pass.tsx`, `hhr-group-manifest.tsx`, `hhr-group-print.tsx`, `src/lib/hhr-ticket-pdf.ts`):**
   - Renders Official Ticket View, Boarding Pass (1-per-page or 2-per-page), and Group Manifest with deduplicated unique QR images sourced read-only from `/api/hhr/qr/:id/image`.
   - Supports single/batch ticket edits (`POST /api/hhr/tickets/:id/edit`, `POST /api/hhr/tickets/batch-edit`), price updates (`POST /api/hhr/tickets/:id/price`), and server-generated `pdf-lib` PDFs (`GET /api/hhr/tickets/:id/pdf`, `GET /api/hhr/tickets/group/:bookingCode/pdf`, `POST /api/hhr/tickets/batch-pdf`).
6. **Internal QR Scanner Simulation (`POST /api/hhr/scan`, `src/lib/hhr-scan.ts`):** Evaluates uploaded scan images or raw QR payloads in 7 steps (`VALID`, `USED`, `EXPIRED`, `CANCELLED`, `NOT_FOUND`, `DUPLICATE_SCAN`, `WRONG_DATE`, `WRONG_ROUTE`, `REVIEW_REQUIRED`) and records attempts in `hhr_scan_log`.
7. **Unified Audit Trail (`GET/POST /api/hhr/audit`, `src/lib/hhr-audit.ts`):** Combines `hhr_audit_log`, `hhr_reconciliation_log`, and `hhr_scan_log` across all 15 audit event types (`UPLOAD` through `GATE_RESULT`, including `PRINT` and `PDF_EXPORT`).

---

## 4. Complete Backend API Endpoint Inventory (`src/server/api.ts` — 48 Routes)

- **System & Workspace:** `GET /api/health`, `GET /api/workspace`, `GET /api/settings`, `POST /api/settings`, `GET /api/settings/backup`, `POST /api/settings/new-company`
- **Bookings & Payments:** `POST /api/bookings`, `POST /api/bookings/check-conflicts`, `POST /api/bookings/:id/tenor`, `POST /api/payments`, `PATCH /api/payments`, `GET /api/payments/:id/attachment`, `POST /api/assistant`
- **CRM, Accounts & Remittance:** `POST /api/parties`, `PATCH /api/parties`, `POST /api/accounts`, `PATCH /api/accounts`, `POST /api/remittances`, `PATCH /api/remittances`, `POST /api/transfers`, `PATCH /api/transfers`
- **Documents:** `GET /api/documents`, `POST /api/documents`, `GET /api/documents/:id/export`, `GET /api/documents/:id/file`
- **HHR Rail:** `GET /api/hhr/manage`, `POST /api/hhr/import`, `POST /api/hhr/qr/extract`, `GET /api/hhr/qr/extract`, `GET /api/hhr/qr/:id/image`, `POST /api/hhr/ocr/extract`, `GET /api/hhr/ocr/extract`, `POST /api/hhr/ocr/page/:id/manual`, `POST /api/hhr/reconcile`, `GET /api/hhr/reconcile`, `POST /api/hhr/scan`, `GET /api/hhr/scan`, `GET /api/hhr/tickets`, `GET /api/hhr/tickets/group/:bookingCode`, `GET /api/hhr/tickets/:id`, `POST /api/hhr/tickets/:id/price`, `POST /api/hhr/tickets/:id/edit`, `POST /api/hhr/tickets/batch-edit`, `GET /api/hhr/tickets/group/:bookingCode/pdf`, `POST /api/hhr/tickets/batch-pdf`, `GET /api/hhr/tickets/:id/pdf`, `GET /api/hhr/audit`, `POST /api/hhr/audit`
