-- Neu angelegte Tabellen bekommen in diesem Projekt keine Standardrechte für die API-Rollen.
-- Die Server-Funktionen (service_role) brauchen Zugriff; anon/authenticated bleiben ausgesperrt.
grant select, insert, update, delete on public.charge_admin_users to service_role;
grant select, insert, update, delete on public.charge_tenant_providers to service_role;
