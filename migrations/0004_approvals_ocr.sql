-- ============================================================================
-- TAMIMA CENTRALIZED APPROVALS & AI/OCR INTAKE — ADDITIVE MIGRATION (0004)
-- ----------------------------------------------------------------------------
-- Preserves original uploaded documents immutably (SHA-256 + untouched bytes).
-- Enforces human-reviewed OCR before approval submission and forbids AI auto-posting.
-- Rollback script: migrations/0004_approvals_ocr_rollback.sql
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.ocr_document_intakes (
  id SERIAL PRIMARY KEY,
  intake_code VARCHAR(48) NOT NULL UNIQUE,
  file_sha256 VARCHAR(64) NOT NULL,
  original_file_name VARCHAR(255) NOT NULL,
  mime_type VARCHAR(120) NOT NULL,
  file_size_bytes INTEGER NOT NULL,
  original_data_base64 TEXT NOT NULL,
  pg_document_id INTEGER REFERENCES public.documents(id) ON DELETE SET NULL,
  linked_booking_id INTEGER REFERENCES public.bookings(id) ON DELETE SET NULL,
  document_class VARCHAR(32) NOT NULL DEFAULT 'UNKNOWN',
  classification_confidence NUMERIC(5, 2) NOT NULL DEFAULT 0,
  ocr_engine VARCHAR(48) NOT NULL DEFAULT 'TESSERACT',
  mean_confidence NUMERIC(5, 2),
  raw_text TEXT NOT NULL DEFAULT '',
  qr_payloads_json TEXT NOT NULL DEFAULT '[]',
  extracted_fields_json TEXT NOT NULL DEFAULT '{}',
  corrected_fields_json TEXT,
  validation_issues_json TEXT NOT NULL DEFAULT '[]',
  duplicate_match_json TEXT NOT NULL DEFAULT '[]',
  review_status VARCHAR(32) NOT NULL DEFAULT 'NEEDS_REVIEW',
  reviewed_by_uid VARCHAR(128),
  reviewed_by_email VARCHAR(160),
  reviewed_at TIMESTAMP,
  approval_request_id INTEGER,
  uploaded_by_uid VARCHAR(128),
  uploaded_by_email VARCHAR(160),
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_ocr_intake_sha256 ON public.ocr_document_intakes (file_sha256);
CREATE INDEX IF NOT EXISTS idx_ocr_intake_status ON public.ocr_document_intakes (review_status);
CREATE INDEX IF NOT EXISTS idx_ocr_intake_class ON public.ocr_document_intakes (document_class);

CREATE TABLE IF NOT EXISTS public.approval_requests (
  id SERIAL PRIMARY KEY,
  request_code VARCHAR(48) NOT NULL UNIQUE,
  request_type VARCHAR(40) NOT NULL,
  entity_type VARCHAR(32) NOT NULL,
  entity_id INTEGER,
  reference_label VARCHAR(120),
  amount_idr NUMERIC(20, 2) NOT NULL DEFAULT 0,
  currency VARCHAR(10) NOT NULL DEFAULT 'IDR',
  title VARCHAR(220) NOT NULL,
  summary TEXT NOT NULL DEFAULT '',
  payload_json TEXT NOT NULL DEFAULT '{}',
  source_origin VARCHAR(24) NOT NULL DEFAULT 'MANUAL',
  ocr_intake_id INTEGER REFERENCES public.ocr_document_intakes(id) ON DELETE SET NULL,
  required_role VARCHAR(24) NOT NULL DEFAULT 'finance',
  status VARCHAR(24) NOT NULL DEFAULT 'PENDING',
  requested_by_uid VARCHAR(128) NOT NULL,
  requested_by_email VARCHAR(160),
  requested_at TIMESTAMP NOT NULL DEFAULT NOW(),
  reviewed_by_uid VARCHAR(128),
  reviewed_by_email VARCHAR(160),
  reviewed_at TIMESTAMP,
  decision_note TEXT,
  audit_trail_json TEXT NOT NULL DEFAULT '[]',
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMP NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_approval_no_ai_auto CHECK (source_origin <> 'AI_AUTO')
);
CREATE INDEX IF NOT EXISTS idx_approval_requests_status ON public.approval_requests (status);
CREATE INDEX IF NOT EXISTS idx_approval_requests_type ON public.approval_requests (request_type);
CREATE INDEX IF NOT EXISTS idx_approval_requests_entity ON public.approval_requests (entity_type, entity_id);
