-- Whitelabel Schritt 2: charge-park mandantenfähig
-- Ladevorgangs-IDs der Backends (ext_id) sind nur je Mandant eindeutig.
create unique index if not exists charge_sessions_tenant_ext_id_key on public.charge_sessions (tenant_id, ext_id);
alter table public.charge_sessions drop constraint if exists charge_sessions_ext_id_key;
drop index if exists public.charge_sessions_ext_id_key;
