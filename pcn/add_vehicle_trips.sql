-- Fahrten (GPS-Kilometerzähler, Funktion "GO") — bereits live angewendet (10.12.2026).
-- Zugriff NUR über die Edge Function pcn-secure (tripList/tripGet/tripSave/
-- tripDelete/tripSettingsSave), nur für den Eigentümer des Fahrzeugs.
create table if not exists public.vehicle_trips (
  id uuid primary key default gen_random_uuid(),
  vehicle_id text not null,
  user_id text not null,
  title text,
  started_at timestamptz not null,
  ended_at timestamptz not null,
  start_km integer,
  end_km integer,
  distance_km numeric not null default 0,
  duration_s integer default 0,
  moving_s integer,
  avg_kmh numeric,
  max_kmh numeric,
  route jsonb,            -- [[lat,lng],…] nur wenn bewusst gespeichert, max. 3000 Punkte
  created_at timestamptz not null default now()
);
create index if not exists vehicle_trips_vehicle_idx on public.vehicle_trips (vehicle_id, started_at desc);

create table if not exists public.vehicle_trip_settings (
  vehicle_id text primary key,
  user_id text not null,
  km_limit integer,        -- jährliche Kilometergrenze der Versicherung
  period_start date,       -- Beginn der Versicherungsperiode (Jahrestag)
  period_start_km integer, -- Kilometerstand zu Periodenbeginn (optional)
  updated_at timestamptz not null default now()
);

alter table public.vehicle_trips enable row level security;
alter table public.vehicle_trip_settings enable row level security;
revoke all on public.vehicle_trips, public.vehicle_trip_settings from anon, authenticated;
grant all on public.vehicle_trips, public.vehicle_trip_settings to service_role;
