-- ============================================================================
-- TAMIMA ZIARAT, VISA & TRAVEL DOCUMENTS — ROLLBACK SCRIPT (0003)
-- ----------------------------------------------------------------------------
-- Removes ONLY the tables introduced by 0003_ziarat_visa_docs.sql.
-- Never touches bookings, parties, payments, documents, hhr_*, or umrah_*.
-- ============================================================================

DROP TABLE IF EXISTS public.travel_doc_audit_logs;
DROP TABLE IF EXISTS public.service_vouchers;
DROP TABLE IF EXISTS public.travel_documents;
DROP TABLE IF EXISTS public.visa_applications;
DROP TABLE IF EXISTS public.ziarat_departures;
DROP TABLE IF EXISTS public.ziarat_packages;
DROP TABLE IF EXISTS public.travel_service_catalog;
