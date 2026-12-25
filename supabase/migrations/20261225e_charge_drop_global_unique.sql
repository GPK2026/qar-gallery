-- Whitelabel Schritt 2 (Abschluss): plattformweite Eindeutigkeit nur noch dort, wo sie gewollt ist.
-- Die mandantenbezogenen Gegenstücke (tenant_id, …) bestehen seit 20261225/20261225b.
-- Alle Server- und Datenbank-Funktionen verwenden nur noch die mandantenbezogenen Varianten.

-- Ladekarte, Kunden-E-Mail, Projekt-ID (QR-Kennung), Katalog-Schlüssel: je Mandant eindeutig
alter table public.charge_customer_cards drop constraint if exists charge_customer_cards_card_norm_key;
drop index if exists public.charge_customers_email;
alter table public.charge_stations drop constraint if exists charge_stations_project_id_key;
alter table public.charge_inv_catalog drop constraint if exists charge_inv_catalog_k_key;

-- Telegram-Themen-IDs gelten je Chat, jeder Mandant hat seinen eigenen Chat
create unique index if not exists charge_support_sessions_tenant_tg_thread_idx
  on public.charge_support_sessions (tenant_id, tg_thread_id) where tg_thread_id is not null;
drop index if exists public.charge_support_sessions_tg_thread_idx;

-- Bleiben plattformweit: Stations-ID (Primärschlüssel, gedruckte QR-Codes), zufällige Vorgangsnummern
-- (Ticket, Mangel, Bericht, Auftrag, Nachtrag), Betriebs-E-Mail der Auftragsbörse (Betriebe sind plattformweit).
