-- Whitelabel Schritt 5: Plattform-Verwaltung der Betreiber (Mandanten)
-- status: trial (Testmodus: max. 3 Standorte, nicht an der Börse) · active · suspended (gesperrt)
-- active (bestehende Spalte) bleibt die von allen Funktionen geprüfte Freigabe: active = status <> 'suspended'
-- shared_login: gemeinsames Dashboard-Passwort erlaubt (je Betreiber abschaltbar)
alter table public.charge_tenants add column if not exists status text not null default 'active';
do $$ begin
  alter table public.charge_tenants add constraint charge_tenants_status_chk check (status in ('trial', 'active', 'suspended'));
exception when duplicate_object then null; end $$;
alter table public.charge_tenants add column if not exists shared_login boolean not null default true;
alter table public.charge_tenants add column if not exists contact_email text;
alter table public.charge_tenants add column if not exists notes text;
alter table public.charge_tenants add column if not exists signup_source text; -- 'platform' (angelegt) | 'self' (selbst registriert)
update public.charge_tenants set status = case when active then 'active' else 'suspended' end where status = 'active' and active = false;
