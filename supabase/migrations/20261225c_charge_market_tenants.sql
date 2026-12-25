-- Whitelabel Schritt 2: Auftragsbörse mandantenfähig (laden/WHITELABEL.md)
--
-- • charge_tenants.market_mode: 'intern' = Aufträge nur an eigene, freigegebene
--   Betriebe; 'connected' = zusätzlich an die gemeinsame Börse angeschlossen.
--   Happy Charging (hc) ist angeschlossen – damit bleibt das heutige Verhalten.
-- • charge_market_jobs.visibility: 'public' (Börse, wenn der Mandant angeschlossen
--   ist) oder 'intern' (nur eigene Betriebe und Eingeladene).
-- • charge_tenant_providers: Beziehung Mandant ↔ Betrieb (freigegeben / favorit /
--   gesperrt) und die mandanteneigenen Verknüpfungen zu Kontakt und Service-Zugang.
--   Betriebe selbst (charge_market_providers) bleiben plattformweit.

alter table public.charge_tenants
  add column if not exists market_mode text not null default 'intern';
do $$ begin
  alter table public.charge_tenants
    add constraint charge_tenants_market_mode_chk check (market_mode in ('intern', 'connected'));
exception when duplicate_object then null; end $$;
update public.charge_tenants set market_mode = 'connected' where id = 'hc';

alter table public.charge_market_jobs
  add column if not exists visibility text not null default 'public';
do $$ begin
  alter table public.charge_market_jobs
    add constraint charge_market_jobs_visibility_chk check (visibility in ('public', 'intern'));
exception when duplicate_object then null; end $$;

create table if not exists public.charge_tenant_providers (
  tenant_id text not null references public.charge_tenants(id) on delete cascade,
  provider_id uuid not null references public.charge_market_providers(id) on delete cascade,
  status text not null default 'freigegeben' check (status in ('freigegeben', 'favorit', 'gesperrt')),
  staff_id uuid,
  contact_id uuid,
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (tenant_id, provider_id)
);
create index if not exists charge_tenant_providers_provider_idx on public.charge_tenant_providers (provider_id);

-- Nur die Server-Funktionen (Service-Role) greifen zu: RLS an, keine Policies.
alter table public.charge_tenant_providers enable row level security;
revoke all on public.charge_tenant_providers from anon, authenticated;
