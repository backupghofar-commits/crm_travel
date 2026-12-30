-- ============================================================================
-- TAMIMA UMRAH OPERATIONS — ROLLBACK FOR MIGRATION 0002
-- ----------------------------------------------------------------------------
-- Drops only the additive umrah_* tables in reverse dependency order.
-- Existing bookings, parties, payments, documents, and HHR tables remain intact.
-- ============================================================================

DROP TABLE IF EXISTS public.umrah_operational_costs;
DROP TABLE IF EXISTS public.umrah_bus_assignments;
DROP TABLE IF EXISTS public.umrah_buses;
DROP TABLE IF EXISTS public.umrah_flights;
DROP TABLE IF EXISTS public.umrah_room_assignments;
DROP TABLE IF EXISTS public.umrah_rooms;
DROP TABLE IF EXISTS public.umrah_hotel_stays;
DROP TABLE IF EXISTS public.umrah_hotels;
DROP TABLE IF EXISTS public.umrah_passengers;
DROP TABLE IF EXISTS public.umrah_groups;
DROP TABLE IF EXISTS public.umrah_shirkas;
