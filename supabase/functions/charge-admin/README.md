# charge-admin

- `index.ts` – Quelltext (lesbar, mandantenfähig, mit Benutzerkonten). Hier ändern.
- `dist.js` – daraus gebaute, komprimierte Fassung, die ausgeliefert wird:
  `npx esbuild supabase/functions/charge-admin/index.ts --bundle --external:'npm:*' --minify --format=esm --outfile=supabase/functions/charge-admin/dist.js`
  (`--bundle` baut das gemeinsame Rollen-Modul `../_shared/admin-auth.ts` mit ein)
- Auslieferung: Die Edge Function besteht nur aus einem Import dieser `dist.js`
  über jsDelivr, fest an den Commit gebunden
  (`https://cdn.jsdelivr.net/gh/GPK2026/qar-gallery@<commit>/supabase/functions/charge-admin/dist.js`).
  So wird genau die getestete Datei ausgeliefert – ohne Abschrift.
- Tests: `tests/edge/charge-admin.test.ts` (laufen gegen `index.ts`; vor dem Ausliefern zusätzlich gegen `dist.js`).
