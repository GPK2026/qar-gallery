-- Whitelabel Schritt 1 (live angewendet am 25.12.2026): Mandanten für die Lade-Plattform.
-- Rein additiv – der Bestand wird Mandant 'hc' (Happy Charging). Die Server-Funktionen
-- schreiben bisher ohne tenant_id und bekommen dadurch automatisch 'hc'.
-- Die eigentliche Trennung (jede Abfrage nach tenant_id filtern) folgt in Schritt 2.
create table if not exists public.charge_tenants (
  id text primary key check (id ~ '^[a-z0-9][a-z0-9-]{1,30}$'),
  name text not null,
  brand jsonb not null default '{}'::jsonb,   -- {name, short, color, color_dark, logo_url, mail_from, domain, support_phone}
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.charge_tenants enable row level security;
revoke all on public.charge_tenants from anon, authenticated;
grant all on public.charge_tenants to service_role;

insert into public.charge_tenants (id, name, brand) values
  ('hc', 'Happy Charging', jsonb_build_object('name','HAPPY CHARGING','short','Happy Charging','color','#F08C00'))
on conflict (id) do nothing;

do $$
declare t text;
begin
  for t in select table_name from information_schema.tables
           where table_schema='public' and table_type='BASE TABLE'
             and table_name like 'charge\_%' and table_name <> 'charge_tenants'
  loop
    execute format('alter table public.%I add column if not exists tenant_id text not null default %L references public.charge_tenants(id)', t, 'hc');
    execute format('create index if not exists %I on public.%I (tenant_id)', t || '_tenant_idx', t);
  end loop;
end $$;
