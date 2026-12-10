-- ═══════════════════════════════════════════════════════════════════════
-- Welle A (Teil 2): Nutzerprofile und Fahrzeug-Übertragungen sperren — 10.12.2026
-- users: eigenes Profil über pcn-secure (profileGet/profileUpdate mit fester
--   Feldliste), Namensliste über membersList (ohne E-Mail/Telefon/Beitrag/
--   Kalender-Token), Gastkonto löschen über accountDelete.
-- vehicle_transfers: kompletter Ablauf über pcn-data (transfer*); der
--   Eigentümerwechsel passiert nur am Server, wenn Verkäufer UND der
--   beantragende Käufer zugestimmt haben.
-- Admin-Konsole: über pcn-data → adminRest (nur is_admin).
-- ═══════════════════════════════════════════════════════════════════════
revoke all on public.users, public.vehicle_transfers from anon, authenticated;
grant all on public.users, public.vehicle_transfers to service_role;
-- bestehende Policies nur noch für service_role (Namen siehe pg_policies):
-- alter policy <name> on public.users to service_role;
-- alter policy <name> on public.vehicle_transfers to service_role;
