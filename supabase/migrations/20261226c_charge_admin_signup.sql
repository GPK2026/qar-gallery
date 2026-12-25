-- Whitelabel Schritt 3b: Mitarbeiter registrieren sich selbst (E-Mail-Bestätigung + Admin-Freigabe)
-- approval: ok (darf sich anmelden) · pending (wartet auf Bestätigung bzw. Freigabe)
-- Bestehende Konten bleiben „ok“. Einstellungen je Mandant in charge_support_config:
--   ADMIN_SIGNUP = on|off, ADMIN_SIGNUP_DOMAINS = kommagetrennte Firmen-Domains (automatische Freigabe „Nur lesen“)
alter table public.charge_admin_users add column if not exists approval text not null default 'ok';
do $$ begin
  alter table public.charge_admin_users add constraint charge_admin_users_approval_chk check (approval in ('ok', 'pending'));
exception when duplicate_object then null; end $$;
alter table public.charge_admin_users add column if not exists email_verified_at timestamptz;
alter table public.charge_admin_users add column if not exists approved_by uuid;
alter table public.charge_admin_users add column if not exists approved_at timestamptz;
alter table public.charge_admin_users add column if not exists signup_note text;
-- bisherige Konten mit Passwort haben ihre Adresse über den Einladungslink bestätigt
update public.charge_admin_users set email_verified_at = coalesce(email_verified_at, updated_at) where pw_hash is not null;
