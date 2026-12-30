-- ============================================================================
-- TAMIMA ZIARAT, VISA & TRAVEL DOCUMENTS — ADDITIVE, REVERSIBLE MIGRATION (0003)
-- ----------------------------------------------------------------------------
-- Zero destructive changes to existing bookings, parties, documents, visa,
-- HHR, or Umrah Operations tables.
-- Reuses: bookings, parties, umrah_shirkas, umrah_groups, umrah_passengers,
--         hhr_passengers, documents.
-- Rollback script: migrations/0003_ziarat_visa_docs_rollback.sql
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.travel_service_catalog (
  id SERIAL PRIMARY KEY,
  code VARCHAR(48) NOT NULL UNIQUE,
  name VARCHAR(180) NOT NULL,
  category VARCHAR(32) NOT NULL DEFAULT 'ZIARAT',
  city VARCHAR(80),
  duration_label VARCHAR(60),
  shirka_id INTEGER REFERENCES public.umrah_shirkas(id) ON DELETE SET NULL,
  vendor_party_id INTEGER REFERENCES public.parties(id) ON DELETE SET NULL,
  currency VARCHAR(10) NOT NULL DEFAULT 'SAR',
  provider_cost NUMERIC(18, 2) NOT NULL DEFAULT 0,
  sell_price NUMERIC(18, 2) NOT NULL DEFAULT 0,
  fx_rate_to_idr NUMERIC(18, 4) NOT NULL DEFAULT 1,
  provider_cost_idr NUMERIC(20, 2) NOT NULL DEFAULT 0,
  sell_price_idr NUMERIC(20, 2) NOT NULL DEFAULT 0,
  validity_days INTEGER,
  required_docs TEXT,
  description TEXT,
  status VARCHAR(24) NOT NULL DEFAULT 'ACTIVE',
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMP NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_travel_catalog_cost CHECK (provider_cost >= 0),
  CONSTRAINT chk_travel_catalog_sell CHECK (sell_price >= 0)
);
CREATE INDEX IF NOT EXISTS idx_travel_catalog_category ON public.travel_service_catalog (category);
CREATE INDEX IF NOT EXISTS idx_travel_catalog_shirka ON public.travel_service_catalog (shirka_id);

CREATE TABLE IF NOT EXISTS public.ziarat_packages (
  id SERIAL PRIMARY KEY,
  code VARCHAR(48) NOT NULL UNIQUE,
  name VARCHAR(180) NOT NULL,
  service_catalog_id INTEGER REFERENCES public.travel_service_catalog(id) ON DELETE SET NULL,
  city VARCHAR(80) NOT NULL DEFAULT 'Makkah & Madinah',
  duration_days INTEGER NOT NULL DEFAULT 1,
  min_pax INTEGER NOT NULL DEFAULT 1,
  max_pax INTEGER NOT NULL DEFAULT 45,
  shirka_id INTEGER REFERENCES public.umrah_shirkas(id) ON DELETE SET NULL,
  vendor_party_id INTEGER REFERENCES public.parties(id) ON DELETE SET NULL,
  currency VARCHAR(10) NOT NULL DEFAULT 'SAR',
  provider_cost NUMERIC(18, 2) NOT NULL DEFAULT 0,
  sell_price NUMERIC(18, 2) NOT NULL DEFAULT 0,
  fx_rate_to_idr NUMERIC(18, 4) NOT NULL DEFAULT 1,
  provider_cost_idr NUMERIC(20, 2) NOT NULL DEFAULT 0,
  sell_price_idr NUMERIC(20, 2) NOT NULL DEFAULT 0,
  highlights TEXT,
  inclusions TEXT,
  exclusions TEXT,
  status VARCHAR(24) NOT NULL DEFAULT 'ACTIVE',
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMP NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_ziarat_pkg_cost CHECK (provider_cost >= 0),
  CONSTRAINT chk_ziarat_pkg_sell CHECK (sell_price >= 0),
  CONSTRAINT chk_ziarat_pkg_pax CHECK (max_pax >= min_pax AND min_pax >= 1)
);
CREATE INDEX IF NOT EXISTS idx_ziarat_packages_shirka ON public.ziarat_packages (shirka_id);

CREATE TABLE IF NOT EXISTS public.ziarat_departures (
  id SERIAL PRIMARY KEY,
  departure_code VARCHAR(48) NOT NULL UNIQUE,
  package_id INTEGER NOT NULL REFERENCES public.ziarat_packages(id) ON DELETE RESTRICT,
  booking_id INTEGER REFERENCES public.bookings(id) ON DELETE SET NULL,
  group_id INTEGER REFERENCES public.umrah_groups(id) ON DELETE SET NULL,
  shirka_id INTEGER REFERENCES public.umrah_shirkas(id) ON DELETE SET NULL,
  vendor_party_id INTEGER REFERENCES public.parties(id) ON DELETE SET NULL,
  departure_date DATE NOT NULL,
  return_date DATE NOT NULL,
  pax_quota INTEGER NOT NULL DEFAULT 20,
  pax_booked INTEGER NOT NULL DEFAULT 0,
  guide_name VARCHAR(140),
  guide_phone VARCHAR(40),
  meeting_point VARCHAR(180),
  currency VARCHAR(10) NOT NULL DEFAULT 'SAR',
  provider_cost_total NUMERIC(18, 2) NOT NULL DEFAULT 0,
  sell_price_total NUMERIC(18, 2) NOT NULL DEFAULT 0,
  fx_rate_to_idr NUMERIC(18, 4) NOT NULL DEFAULT 1,
  provider_cost_idr NUMERIC(20, 2) NOT NULL DEFAULT 0,
  sell_price_idr NUMERIC(20, 2) NOT NULL DEFAULT 0,
  status VARCHAR(24) NOT NULL DEFAULT 'PLANNED',
  notes TEXT,
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMP NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_ziarat_dep_dates CHECK (return_date >= departure_date),
  CONSTRAINT chk_ziarat_dep_pax CHECK (pax_quota >= 1 AND pax_booked >= 0)
);
CREATE INDEX IF NOT EXISTS idx_ziarat_dep_booking ON public.ziarat_departures (booking_id);
CREATE INDEX IF NOT EXISTS idx_ziarat_dep_package ON public.ziarat_departures (package_id);
CREATE INDEX IF NOT EXISTS idx_ziarat_dep_dates ON public.ziarat_departures (departure_date);

CREATE TABLE IF NOT EXISTS public.visa_applications (
  id SERIAL PRIMARY KEY,
  application_code VARCHAR(48) NOT NULL UNIQUE,
  booking_id INTEGER NOT NULL REFERENCES public.bookings(id) ON DELETE RESTRICT,
  service_catalog_id INTEGER REFERENCES public.travel_service_catalog(id) ON DELETE SET NULL,
  passenger_id INTEGER REFERENCES public.umrah_passengers(id) ON DELETE SET NULL,
  hhr_passenger_id INTEGER REFERENCES public.hhr_passengers(id) ON DELETE SET NULL,
  applicant_name VARCHAR(180) NOT NULL,
  passport_number VARCHAR(60),
  passport_expiry DATE,
  nationality VARCHAR(80),
  visa_type VARCHAR(48) NOT NULL DEFAULT 'UMRAH_VISA',
  shirka_id INTEGER REFERENCES public.umrah_shirkas(id) ON DELETE SET NULL,
  vendor_party_id INTEGER REFERENCES public.parties(id) ON DELETE SET NULL,
  mofa_number VARCHAR(80),
  visa_number VARCHAR(80),
  submitted_date DATE,
  approved_date DATE,
  issued_date DATE,
  expiry_date DATE,
  currency VARCHAR(10) NOT NULL DEFAULT 'SAR',
  provider_cost NUMERIC(18, 2) NOT NULL DEFAULT 0,
  sell_price NUMERIC(18, 2) NOT NULL DEFAULT 0,
  fx_rate_to_idr NUMERIC(18, 4) NOT NULL DEFAULT 1,
  provider_cost_idr NUMERIC(20, 2) NOT NULL DEFAULT 0,
  sell_price_idr NUMERIC(20, 2) NOT NULL DEFAULT 0,
  status VARCHAR(24) NOT NULL DEFAULT 'DRAFT',
  notes TEXT,
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMP NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_visa_app_cost CHECK (provider_cost >= 0),
  CONSTRAINT chk_visa_app_sell CHECK (sell_price >= 0)
);
CREATE INDEX IF NOT EXISTS idx_visa_app_booking ON public.visa_applications (booking_id);
CREATE INDEX IF NOT EXISTS idx_visa_app_passenger ON public.visa_applications (passenger_id);
CREATE INDEX IF NOT EXISTS idx_visa_app_expiry ON public.visa_applications (expiry_date);
CREATE INDEX IF NOT EXISTS idx_visa_app_status ON public.visa_applications (status);

CREATE TABLE IF NOT EXISTS public.travel_documents (
  id SERIAL PRIMARY KEY,
  doc_code VARCHAR(60) NOT NULL,
  booking_id INTEGER NOT NULL REFERENCES public.bookings(id) ON DELETE RESTRICT,
  visa_application_id INTEGER REFERENCES public.visa_applications(id) ON DELETE SET NULL,
  departure_id INTEGER REFERENCES public.ziarat_departures(id) ON DELETE SET NULL,
  passenger_id INTEGER REFERENCES public.umrah_passengers(id) ON DELETE SET NULL,
  pg_document_id INTEGER REFERENCES public.documents(id) ON DELETE SET NULL,
  doc_category VARCHAR(32) NOT NULL DEFAULT 'VISA',
  title VARCHAR(180) NOT NULL,
  document_number VARCHAR(100),
  version INTEGER NOT NULL DEFAULT 1,
  parent_document_id INTEGER,
  is_latest BOOLEAN NOT NULL DEFAULT TRUE,
  issue_date DATE,
  expiry_date DATE,
  processing_status VARCHAR(24) NOT NULL DEFAULT 'DRAFT',
  file_name VARCHAR(255),
  mime_type VARCHAR(120),
  file_size INTEGER,
  file_url TEXT,
  notes TEXT,
  created_by_email VARCHAR(160),
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMP NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_travel_docs_version CHECK (version >= 1)
);
CREATE INDEX IF NOT EXISTS idx_travel_docs_booking ON public.travel_documents (booking_id);
CREATE INDEX IF NOT EXISTS idx_travel_docs_visa_app ON public.travel_documents (visa_application_id);
CREATE INDEX IF NOT EXISTS idx_travel_docs_expiry ON public.travel_documents (expiry_date);
CREATE INDEX IF NOT EXISTS idx_travel_docs_code ON public.travel_documents (doc_code);

CREATE TABLE IF NOT EXISTS public.service_vouchers (
  id SERIAL PRIMARY KEY,
  voucher_number VARCHAR(64) NOT NULL UNIQUE,
  voucher_type VARCHAR(32) NOT NULL DEFAULT 'SERVICE_VOUCHER',
  booking_id INTEGER NOT NULL REFERENCES public.bookings(id) ON DELETE RESTRICT,
  service_catalog_id INTEGER REFERENCES public.travel_service_catalog(id) ON DELETE SET NULL,
  departure_id INTEGER REFERENCES public.ziarat_departures(id) ON DELETE SET NULL,
  visa_application_id INTEGER REFERENCES public.visa_applications(id) ON DELETE SET NULL,
  shirka_id INTEGER REFERENCES public.umrah_shirkas(id) ON DELETE SET NULL,
  vendor_party_id INTEGER REFERENCES public.parties(id) ON DELETE SET NULL,
  client_party_id INTEGER REFERENCES public.parties(id) ON DELETE SET NULL,
  pg_document_id INTEGER REFERENCES public.documents(id) ON DELETE SET NULL,
  title VARCHAR(200) NOT NULL,
  service_date DATE,
  valid_until DATE,
  issue_date DATE NOT NULL,
  pax_count INTEGER NOT NULL DEFAULT 1,
  confirmation_ref VARCHAR(100),
  meeting_info TEXT,
  currency VARCHAR(10) NOT NULL DEFAULT 'SAR',
  provider_cost NUMERIC(18, 2) NOT NULL DEFAULT 0,
  sell_price NUMERIC(18, 2) NOT NULL DEFAULT 0,
  fx_rate_to_idr NUMERIC(18, 4) NOT NULL DEFAULT 1,
  provider_cost_idr NUMERIC(20, 2) NOT NULL DEFAULT 0,
  sell_price_idr NUMERIC(20, 2) NOT NULL DEFAULT 0,
  status VARCHAR(24) NOT NULL DEFAULT 'DRAFT',
  version INTEGER NOT NULL DEFAULT 1,
  parent_voucher_id INTEGER,
  is_latest BOOLEAN NOT NULL DEFAULT TRUE,
  issued_at TIMESTAMP,
  notes TEXT,
  created_by_email VARCHAR(160),
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMP NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_service_vouchers_pax CHECK (pax_count >= 1),
  CONSTRAINT chk_service_vouchers_version CHECK (version >= 1)
);
CREATE INDEX IF NOT EXISTS idx_service_vouchers_booking ON public.service_vouchers (booking_id);
CREATE INDEX IF NOT EXISTS idx_service_vouchers_dep ON public.service_vouchers (departure_id);
CREATE INDEX IF NOT EXISTS idx_service_vouchers_visa ON public.service_vouchers (visa_application_id);
CREATE INDEX IF NOT EXISTS idx_service_vouchers_valid ON public.service_vouchers (valid_until);

CREATE TABLE IF NOT EXISTS public.travel_doc_audit_logs (
  id SERIAL PRIMARY KEY,
  entity_type VARCHAR(40) NOT NULL,
  entity_id INTEGER NOT NULL,
  version INTEGER,
  action VARCHAR(40) NOT NULL,
  previous_status VARCHAR(32),
  new_status VARCHAR(32),
  actor_uid VARCHAR(128),
  actor_email VARCHAR(160),
  actor_role VARCHAR(32),
  summary TEXT NOT NULL,
  metadata_json TEXT,
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_travel_doc_audit_entity ON public.travel_doc_audit_logs (entity_type, entity_id);
CREATE INDEX IF NOT EXISTS idx_travel_doc_audit_created ON public.travel_doc_audit_logs (created_at DESC);
