-- ═══════════════════════════════════════════════════════════════════════
-- Verkaufsbörse: Gesuche ("Ich suche")
-- Angewendet am 02.12.2026. Tabelle ist für den öffentlichen Schlüssel
-- gesperrt; Lesen/Schreiben ausschließlich über die Edge Function
-- pcn-secure (Aktionen wantedList / wantedSave / wantedDelete).
-- Lesen: alle angemeldeten Konten. Ändern/Löschen: nur der Ersteller.
-- ═══════════════════════════════════════════════════════════════════════
create table if not exists public.wanted_ads (
  id uuid primary key default gen_random_uuid(),
  user_id text not null,
  category text not null default 'sonstiges',   -- auto | felgen_reifen | teile | sonstiges
  description text not null,
  budget numeric,                               -- "bis … €", optional
  vehicle_id text,                              -- optional: eigenes Fahrzeug, für das gesucht wird
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists wanted_ads_created_idx on public.wanted_ads (created_at desc);
alter table public.wanted_ads enable row level security;
revoke all on public.wanted_ads from anon, authenticated;
grant all on public.wanted_ads to service_role;
