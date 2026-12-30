-- ============================================================================
-- TAMIMA PHASE 2 — ROLLBACK SCRIPT (LEVEL 2: TRIGGERS & CONSTRAINTS)
-- ----------------------------------------------------------------------------
-- Drops Phase 2 immutability triggers/functions and status CHECK constraint.
-- NEVER deletes posted journal entries or audit logs.
-- Drop new nullable columns ONLY if verified unused (zero DRAFT/APPROVED rows).
-- ============================================================================

DROP TRIGGER IF EXISTS accounting_audit_logs_immutable_trg ON public.accounting_audit_logs;
DROP FUNCTION IF EXISTS public.accounting_audit_logs_immutable();

DROP TRIGGER IF EXISTS journal_lines_immutable_trg ON public.journal_lines;
DROP FUNCTION IF EXISTS public.journal_lines_immutable();

DROP TRIGGER IF EXISTS journal_entries_immutable_trg ON public.journal_entries;
DROP FUNCTION IF EXISTS public.journal_entries_immutable();

ALTER TABLE public.journal_entries
  DROP CONSTRAINT IF EXISTS chk_journal_entries_status;

-- Optional column rollback (uncomment ONLY when zero rows rely on these fields):
-- DROP INDEX IF EXISTS idx_journal_entries_status;
-- ALTER TABLE public.journal_entries
--   DROP COLUMN IF EXISTS approved_at,
--   DROP COLUMN IF EXISTS posted_by_uid,
--   DROP COLUMN IF EXISTS posted_at;
