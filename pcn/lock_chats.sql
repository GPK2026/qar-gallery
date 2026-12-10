-- ═══════════════════════════════════════════════════════════════════════
-- Welle A (Teil 1): Chats sperren — 03.12.2026
-- threads / messages / message_reactions nur noch über die Edge Function
-- pcn-data (Teilnehmer-Prüfung). Admin-Konsole über pcn-data → adminRest
-- (nur is_admin). Gäste bekommen eine Sitzung über pcn-secure → guestContact.
-- ═══════════════════════════════════════════════════════════════════════
-- Vorbereitung (schon angewendet):
alter table public.messages add column if not exists payload jsonb;   -- Scan-Anfrage/Bestätigung
create index if not exists messages_thread_idx on public.messages (thread_id, created_at);
create index if not exists threads_participants_gin on public.threads using gin (participants);

-- Sperre (nach dem Ausrollen der App):
revoke all on public.threads, public.messages, public.message_reactions from anon, authenticated;
grant all on public.threads, public.messages, public.message_reactions to service_role;
-- bestehende Policies nur noch für service_role:
-- alter policy <name> on public.threads to service_role;  (je Tabelle, siehe pg_policies)

-- 10.12.2026: Zugangsdaten an Konten koppeln (Test-Gäste des Health-Checks
-- und gelöschte Konten hinterlassen keine verwaisten Einträge mehr)
alter table public.user_credentials add constraint user_credentials_user_fk
  foreign key (user_id) references public.users(id) on delete cascade;
