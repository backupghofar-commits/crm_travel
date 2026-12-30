-- ============================================================================
-- TAMIMA PHASE 2 — ADDITIVE MIGRATION & DB-LEVEL IMMUTABILITY GUARDS (D1 & D6)
-- ----------------------------------------------------------------------------
-- Prerequisite: Confirm external Cloud SQL backup / PITR before running.
-- Safe & idempotent: zero destructive changes to existing posted GL records,
-- 20 pre-Phase-5 orphaned payment journals, or historical 5910 fees.
-- ============================================================================

-- 1. Additive workflow columns (mirrors src/db/schema.ts via drizzle-kit push)
ALTER TABLE public.journal_entries
  ADD COLUMN IF NOT EXISTS approved_at TIMESTAMP,
  ADD COLUMN IF NOT EXISTS posted_by_uid VARCHAR(128),
  ADD COLUMN IF NOT EXISTS posted_at TIMESTAMP;

CREATE INDEX IF NOT EXISTS idx_journal_entries_status
  ON public.journal_entries (status);

-- 2. Status CHECK constraint allowing DRAFT | APPROVED | POSTED | REVERSED
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_journal_entries_status'
  ) THEN
    ALTER TABLE public.journal_entries
      ADD CONSTRAINT chk_journal_entries_status
      CHECK (status IN ('DRAFT', 'APPROVED', 'POSTED', 'REVERSED'));
  END IF;
END $$;

-- 3. journal_entries immutability & lifecycle transition guard
CREATE OR REPLACE FUNCTION public.journal_entries_immutable() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.status IN ('APPROVED', 'POSTED', 'REVERSED') THEN
      RAISE EXCEPTION 'Journal entry % (status %) is immutable and cannot be deleted. Use a reversing entry instead.', OLD.journal_number, OLD.status
        USING ERRCODE = '23000';
    END IF;
    RETURN OLD;
  END IF;

  -- TG_OP = 'UPDATE'
  IF OLD.status = 'REVERSED' THEN
    RAISE EXCEPTION 'Reversed journal entry % is permanently immutable and cannot be modified.', OLD.journal_number
      USING ERRCODE = '23000';
  END IF;

  IF OLD.status = 'POSTED' THEN
    -- Only allow POSTED -> REVERSED with every financial/header attribute preserved
    IF NEW.status <> 'REVERSED'
       OR NEW.journal_number IS DISTINCT FROM OLD.journal_number
       OR NEW.entry_date IS DISTINCT FROM OLD.entry_date
       OR NEW.fiscal_period_id IS DISTINCT FROM OLD.fiscal_period_id
       OR NEW.source_type IS DISTINCT FROM OLD.source_type
       OR NEW.source_id IS DISTINCT FROM OLD.source_id
       OR NEW.description IS DISTINCT FROM OLD.description
       OR NEW.reverses_journal_id IS DISTINCT FROM OLD.reverses_journal_id
       OR NEW.created_by_uid IS DISTINCT FROM OLD.created_by_uid
       OR NEW.approved_by_uid IS DISTINCT FROM OLD.approved_by_uid
       OR NEW.approved_at IS DISTINCT FROM OLD.approved_at
       OR NEW.posted_by_uid IS DISTINCT FROM OLD.posted_by_uid
       OR NEW.posted_at IS DISTINCT FROM OLD.posted_at
       OR NEW.created_at IS DISTINCT FROM OLD.created_at
    THEN
      RAISE EXCEPTION 'Posted journal entry % is immutable. Only status transition POSTED -> REVERSED is allowed.', OLD.journal_number
        USING ERRCODE = '23000';
    END IF;
    RETURN NEW;
  END IF;

  IF OLD.status = 'APPROVED' THEN
    -- Only allow APPROVED -> POSTED with header/approval fields preserved
    IF NEW.status <> 'POSTED'
       OR NEW.journal_number IS DISTINCT FROM OLD.journal_number
       OR NEW.entry_date IS DISTINCT FROM OLD.entry_date
       OR NEW.fiscal_period_id IS DISTINCT FROM OLD.fiscal_period_id
       OR NEW.source_type IS DISTINCT FROM OLD.source_type
       OR NEW.source_id IS DISTINCT FROM OLD.source_id
       OR NEW.description IS DISTINCT FROM OLD.description
       OR NEW.reverses_journal_id IS DISTINCT FROM OLD.reverses_journal_id
       OR NEW.created_by_uid IS DISTINCT FROM OLD.created_by_uid
       OR NEW.approved_by_uid IS DISTINCT FROM OLD.approved_by_uid
       OR NEW.approved_at IS DISTINCT FROM OLD.approved_at
       OR NEW.created_at IS DISTINCT FROM OLD.created_at
    THEN
      RAISE EXCEPTION 'Approved journal entry % is locked. Only transition APPROVED -> POSTED is allowed.', OLD.journal_number
        USING ERRCODE = '23000';
    END IF;
    RETURN NEW;
  END IF;

  -- OLD.status = 'DRAFT': allow edits or DRAFT -> APPROVED only (cannot skip directly to POSTED/REVERSED)
  IF NEW.status NOT IN ('DRAFT', 'APPROVED') THEN
    RAISE EXCEPTION 'Draft journal entry % must be APPROVED before posting (got %).', OLD.journal_number, NEW.status
      USING ERRCODE = '23000';
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS journal_entries_immutable_trg ON public.journal_entries;
CREATE TRIGGER journal_entries_immutable_trg
  BEFORE UPDATE OR DELETE ON public.journal_entries
  FOR EACH ROW EXECUTE FUNCTION public.journal_entries_immutable();

-- 4. journal_lines immutability guard (locked once parent is APPROVED, POSTED, or REVERSED)
CREATE OR REPLACE FUNCTION public.journal_lines_immutable() RETURNS trigger AS $$
DECLARE
  parent_status VARCHAR(16);
BEGIN
  IF TG_OP = 'DELETE' THEN
    SELECT status INTO parent_status FROM public.journal_entries WHERE id = OLD.journal_entry_id;
    IF parent_status IN ('APPROVED', 'POSTED', 'REVERSED') THEN
      RAISE EXCEPTION 'Cannot delete journal line % belonging to % journal entry %.', OLD.id, parent_status, OLD.journal_entry_id
        USING ERRCODE = '23000';
    END IF;
    RETURN OLD;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    SELECT status INTO parent_status FROM public.journal_entries WHERE id = OLD.journal_entry_id;
    IF parent_status IN ('APPROVED', 'POSTED', 'REVERSED') THEN
      -- Allow bank-reconciliation stamping (reconciliation_line_id / cleared_at) without altering financial amounts
      IF NEW.journal_entry_id IS DISTINCT FROM OLD.journal_entry_id
         OR NEW.line_no IS DISTINCT FROM OLD.line_no
         OR NEW.account_id IS DISTINCT FROM OLD.account_id
         OR NEW.party_id IS DISTINCT FROM OLD.party_id
         OR NEW.booking_id IS DISTINCT FROM OLD.booking_id
         OR NEW.tx_currency IS DISTINCT FROM OLD.tx_currency
         OR NEW.tx_debit IS DISTINCT FROM OLD.tx_debit
         OR NEW.tx_credit IS DISTINCT FROM OLD.tx_credit
         OR NEW.fx_rate IS DISTINCT FROM OLD.fx_rate
         OR NEW.idr_debit IS DISTINCT FROM OLD.idr_debit
         OR NEW.idr_credit IS DISTINCT FROM OLD.idr_credit
      THEN
        RAISE EXCEPTION 'Journal line % on % journal entry % is financially immutable.', OLD.id, parent_status, OLD.journal_entry_id
          USING ERRCODE = '23000';
      END IF;
    END IF;
    RETURN NEW;
  END IF;

  -- TG_OP = 'INSERT'
  SELECT status INTO parent_status FROM public.journal_entries WHERE id = NEW.journal_entry_id;
  IF parent_status IN ('APPROVED', 'REVERSED') THEN
    RAISE EXCEPTION 'Cannot insert new lines into % journal entry %.', parent_status, NEW.journal_entry_id
      USING ERRCODE = '23000';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS journal_lines_immutable_trg ON public.journal_lines;
CREATE TRIGGER journal_lines_immutable_trg
  BEFORE INSERT OR UPDATE OR DELETE ON public.journal_lines
  FOR EACH ROW EXECUTE FUNCTION public.journal_lines_immutable();

-- 5. accounting_audit_logs append-only guard
CREATE OR REPLACE FUNCTION public.accounting_audit_logs_immutable() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'accounting_audit_logs is append-only and cannot be %.', TG_OP
    USING ERRCODE = '23000';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS accounting_audit_logs_immutable_trg ON public.accounting_audit_logs;
CREATE TRIGGER accounting_audit_logs_immutable_trg
  BEFORE UPDATE OR DELETE ON public.accounting_audit_logs
  FOR EACH ROW EXECUTE FUNCTION public.accounting_audit_logs_immutable();
