-- ============================================================================
-- TAMIMA UMRAH OPERATIONS — ADDITIVE, REVERSIBLE MIGRATION (0002)
-- ----------------------------------------------------------------------------
-- Zero destructive changes to existing bookings, parties, payments, documents,
-- or HHR OCR / QR / reconciliation tables.
-- Rollback script: migrations/0002_umrah_operations_rollback.sql
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.umrah_shirkas (
  id SERIAL PRIMARY KEY,
  code VARCHAR(40) NOT NULL UNIQUE,
  name VARCHAR(180) NOT NULL,
  vendor_party_id INTEGER REFERENCES public.parties(id) ON DELETE SET NULL,
  license_number VARCHAR(80),
  contact_name VARCHAR(140),
  contact_phone VARCHAR(40),
  city VARCHAR(80),
  country VARCHAR(80) DEFAULT 'Saudi Arabia',
  status VARCHAR(24) NOT NULL DEFAULT 'ACTIVE',
  notes TEXT,
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.umrah_groups (
  id SERIAL PRIMARY KEY,
  group_code VARCHAR(40) NOT NULL UNIQUE,
  name VARCHAR(180) NOT NULL,
  booking_id INTEGER REFERENCES public.bookings(id) ON DELETE SET NULL,
  client_party_id INTEGER REFERENCES public.parties(id) ON DELETE SET NULL,
  shirka_id INTEGER REFERENCES public.umrah_shirkas(id) ON DELETE SET NULL,
  hhr_booking_id INTEGER REFERENCES public.hhr_bookings(id) ON DELETE SET NULL,
  departure_date DATE NOT NULL,
  return_date DATE NOT NULL,
  pax_target INTEGER NOT NULL DEFAULT 1,
  leader_name VARCHAR(140),
  leader_phone VARCHAR(40),
  status VARCHAR(24) NOT NULL DEFAULT 'PLANNED',
  notes TEXT,
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMP NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_umrah_groups_dates CHECK (return_date >= departure_date),
  CONSTRAINT chk_umrah_groups_pax_target CHECK (pax_target >= 1)
);
CREATE INDEX IF NOT EXISTS idx_umrah_groups_booking_id ON public.umrah_groups (booking_id);
CREATE INDEX IF NOT EXISTS idx_umrah_groups_departure ON public.umrah_groups (departure_date);

CREATE TABLE IF NOT EXISTS public.umrah_passengers (
  id SERIAL PRIMARY KEY,
  group_id INTEGER REFERENCES public.umrah_groups(id) ON DELETE SET NULL,
  booking_id INTEGER REFERENCES public.bookings(id) ON DELETE SET NULL,
  hhr_passenger_id INTEGER REFERENCES public.hhr_passengers(id) ON DELETE SET NULL,
  firestore_manifest_id VARCHAR(120),
  full_name VARCHAR(180) NOT NULL,
  passport_number VARCHAR(60),
  passport_expiry DATE,
  visa_number VARCHAR(60),
  gender VARCHAR(12),
  nationality VARCHAR(80),
  phone VARCHAR(40),
  room_preference VARCHAR(40),
  special_needs TEXT,
  status VARCHAR(24) NOT NULL DEFAULT 'REGISTERED',
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_umrah_passengers_group_id ON public.umrah_passengers (group_id);
CREATE INDEX IF NOT EXISTS idx_umrah_passengers_hhr_id ON public.umrah_passengers (hhr_passenger_id);
CREATE INDEX IF NOT EXISTS idx_umrah_passengers_passport ON public.umrah_passengers (passport_number);

CREATE TABLE IF NOT EXISTS public.umrah_hotels (
  id SERIAL PRIMARY KEY,
  name VARCHAR(180) NOT NULL,
  city VARCHAR(60) NOT NULL,
  vendor_party_id INTEGER REFERENCES public.parties(id) ON DELETE SET NULL,
  stars INTEGER,
  distance VARCHAR(100),
  area VARCHAR(100),
  address VARCHAR(240),
  check_in_time VARCHAR(10) DEFAULT '16:00',
  check_out_time VARCHAR(10) DEFAULT '12:00',
  status VARCHAR(24) NOT NULL DEFAULT 'ACTIVE',
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_umrah_hotels_name_city ON public.umrah_hotels (LOWER(name), LOWER(city));

CREATE TABLE IF NOT EXISTS public.umrah_hotel_stays (
  id SERIAL PRIMARY KEY,
  group_id INTEGER NOT NULL REFERENCES public.umrah_groups(id) ON DELETE CASCADE,
  hotel_id INTEGER NOT NULL REFERENCES public.umrah_hotels(id) ON DELETE RESTRICT,
  booking_id INTEGER REFERENCES public.bookings(id) ON DELETE SET NULL,
  city VARCHAR(60) NOT NULL,
  check_in_date DATE NOT NULL,
  check_out_date DATE NOT NULL,
  actual_check_in_at TIMESTAMP,
  actual_check_out_at TIMESTAMP,
  confirmation_number VARCHAR(100),
  status VARCHAR(24) NOT NULL DEFAULT 'PLANNED',
  notes TEXT,
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMP NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_umrah_stays_dates CHECK (check_out_date > check_in_date)
);
CREATE INDEX IF NOT EXISTS idx_umrah_stays_group_id ON public.umrah_hotel_stays (group_id);
CREATE INDEX IF NOT EXISTS idx_umrah_stays_hotel_dates ON public.umrah_hotel_stays (hotel_id, check_in_date, check_out_date);

CREATE TABLE IF NOT EXISTS public.umrah_rooms (
  id SERIAL PRIMARY KEY,
  hotel_id INTEGER NOT NULL REFERENCES public.umrah_hotels(id) ON DELETE CASCADE,
  room_number VARCHAR(40) NOT NULL,
  room_type VARCHAR(30) NOT NULL,
  capacity INTEGER NOT NULL,
  floor VARCHAR(20),
  gender_policy VARCHAR(16) NOT NULL DEFAULT 'ANY',
  status VARCHAR(24) NOT NULL DEFAULT 'AVAILABLE',
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_umrah_rooms_capacity CHECK (capacity >= 1),
  UNIQUE (hotel_id, room_number)
);
CREATE INDEX IF NOT EXISTS idx_umrah_rooms_hotel_id ON public.umrah_rooms (hotel_id);

CREATE TABLE IF NOT EXISTS public.umrah_room_assignments (
  id SERIAL PRIMARY KEY,
  stay_id INTEGER NOT NULL REFERENCES public.umrah_hotel_stays(id) ON DELETE CASCADE,
  room_id INTEGER NOT NULL REFERENCES public.umrah_rooms(id) ON DELETE RESTRICT,
  group_id INTEGER NOT NULL REFERENCES public.umrah_groups(id) ON DELETE CASCADE,
  passenger_id INTEGER NOT NULL REFERENCES public.umrah_passengers(id) ON DELETE CASCADE,
  check_in_date DATE NOT NULL,
  check_out_date DATE NOT NULL,
  actual_check_in_at TIMESTAMP,
  actual_check_out_at TIMESTAMP,
  status VARCHAR(24) NOT NULL DEFAULT 'ASSIGNED',
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMP NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_umrah_room_assign_dates CHECK (check_out_date > check_in_date)
);
CREATE INDEX IF NOT EXISTS idx_umrah_room_assign_room_dates ON public.umrah_room_assignments (room_id, check_in_date, check_out_date);
CREATE INDEX IF NOT EXISTS idx_umrah_room_assign_passenger ON public.umrah_room_assignments (passenger_id, check_in_date, check_out_date);
CREATE INDEX IF NOT EXISTS idx_umrah_room_assign_group ON public.umrah_room_assignments (group_id);

CREATE TABLE IF NOT EXISTS public.umrah_flights (
  id SERIAL PRIMARY KEY,
  group_id INTEGER NOT NULL REFERENCES public.umrah_groups(id) ON DELETE CASCADE,
  booking_id INTEGER REFERENCES public.bookings(id) ON DELETE SET NULL,
  direction VARCHAR(16) NOT NULL,
  flight_number VARCHAR(30) NOT NULL,
  airline VARCHAR(100),
  origin_airport VARCHAR(12) NOT NULL,
  destination_airport VARCHAR(12) NOT NULL,
  scheduled_at TIMESTAMP NOT NULL,
  actual_at TIMESTAMP,
  terminal VARCHAR(24),
  gate VARCHAR(24),
  pax_count INTEGER NOT NULL DEFAULT 1,
  meeting_point VARCHAR(160),
  handler_name VARCHAR(140),
  handler_phone VARCHAR(40),
  status VARCHAR(24) NOT NULL DEFAULT 'SCHEDULED',
  notes TEXT,
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMP NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_umrah_flights_direction CHECK (direction IN ('ARRIVAL', 'DEPARTURE'))
);
CREATE INDEX IF NOT EXISTS idx_umrah_flights_group_id ON public.umrah_flights (group_id);
CREATE INDEX IF NOT EXISTS idx_umrah_flights_scheduled ON public.umrah_flights (scheduled_at);

CREATE TABLE IF NOT EXISTS public.umrah_buses (
  id SERIAL PRIMARY KEY,
  code VARCHAR(40) NOT NULL UNIQUE,
  plate_number VARCHAR(40) NOT NULL,
  operator_name VARCHAR(140) NOT NULL,
  vendor_party_id INTEGER REFERENCES public.parties(id) ON DELETE SET NULL,
  capacity INTEGER NOT NULL,
  driver_name VARCHAR(140),
  driver_phone VARCHAR(40),
  bus_type VARCHAR(40) NOT NULL DEFAULT 'Coach',
  status VARCHAR(24) NOT NULL DEFAULT 'ACTIVE',
  notes TEXT,
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMP NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_umrah_buses_capacity CHECK (capacity >= 1)
);

CREATE TABLE IF NOT EXISTS public.umrah_bus_assignments (
  id SERIAL PRIMARY KEY,
  bus_id INTEGER NOT NULL REFERENCES public.umrah_buses(id) ON DELETE RESTRICT,
  group_id INTEGER NOT NULL REFERENCES public.umrah_groups(id) ON DELETE CASCADE,
  passenger_id INTEGER REFERENCES public.umrah_passengers(id) ON DELETE CASCADE,
  route_label VARCHAR(160) NOT NULL,
  departure_at TIMESTAMP NOT NULL,
  seat_number VARCHAR(20),
  pax_count INTEGER NOT NULL DEFAULT 1,
  status VARCHAR(24) NOT NULL DEFAULT 'ASSIGNED',
  notes TEXT,
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMP NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_umrah_bus_assign_pax CHECK (pax_count >= 1)
);
CREATE INDEX IF NOT EXISTS idx_umrah_bus_assign_bus_dep ON public.umrah_bus_assignments (bus_id, departure_at);
CREATE INDEX IF NOT EXISTS idx_umrah_bus_assign_group ON public.umrah_bus_assignments (group_id);

CREATE TABLE IF NOT EXISTS public.umrah_operational_costs (
  id SERIAL PRIMARY KEY,
  group_id INTEGER NOT NULL REFERENCES public.umrah_groups(id) ON DELETE CASCADE,
  booking_id INTEGER REFERENCES public.bookings(id) ON DELETE SET NULL,
  vendor_party_id INTEGER REFERENCES public.parties(id) ON DELETE SET NULL,
  category VARCHAR(32) NOT NULL,
  description VARCHAR(240) NOT NULL,
  currency VARCHAR(10) NOT NULL DEFAULT 'SAR',
  amount NUMERIC(18, 2) NOT NULL DEFAULT 0,
  fx_rate_to_idr NUMERIC(18, 4) NOT NULL DEFAULT 1,
  base_amount_idr NUMERIC(20, 2) NOT NULL DEFAULT 0,
  cost_date DATE NOT NULL,
  payment_status VARCHAR(24) NOT NULL DEFAULT 'PLANNED',
  reference VARCHAR(80),
  notes TEXT,
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMP NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_umrah_costs_amount CHECK (amount >= 0)
);
CREATE INDEX IF NOT EXISTS idx_umrah_costs_group_id ON public.umrah_operational_costs (group_id);
CREATE INDEX IF NOT EXISTS idx_umrah_costs_date ON public.umrah_operational_costs (cost_date);
