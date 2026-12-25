-- Whitelabel Schritt 3: persönliche Benutzerkonten im Betreiber-Dashboard
-- Rollen: admin (alles), dispo (Tagesgeschäft), viewer (nur lesen).
-- Das gemeinsame Passwort (charge_support_config.ADMIN_PW_HASH) bleibt als Administrator-Zugang gültig.

create table if not exists public.charge_admin_users (
  id uuid primary key default gen_random_uuid(),
  tenant_id text not null references public.charge_tenants(id) on delete cascade,
  email text not null,
  name text,
  role text not null default 'dispo' check (role in ('admin', 'dispo', 'viewer')),
  pw_hash text,
  active boolean not null default true,
  invite_hash text,
  invite_expires timestamptz,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  last_login_at timestamptz
);
-- Anmeldung per E-Mail ohne Mandantenauswahl: E-Mail plattformweit eindeutig
create unique index if not exists charge_admin_users_email on public.charge_admin_users (lower(email));
create index if not exists charge_admin_users_tenant on public.charge_admin_users (tenant_id);
create unique index if not exists charge_admin_users_invite on public.charge_admin_users (invite_hash) where invite_hash is not null;

alter table public.charge_admin_users enable row level security;
revoke all on public.charge_admin_users from anon, authenticated;
