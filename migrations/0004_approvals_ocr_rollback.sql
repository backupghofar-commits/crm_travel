-- Rollback for migrations/0004_approvals_ocr.sql
DROP TABLE IF EXISTS public.approval_requests;
DROP TABLE IF EXISTS public.ocr_document_intakes;
