# charge-sim

- `index.ts` – Quelltext (formatiert, mandantenfähig). Hier ändern.
- `dist.js` – daraus gebaute, komprimierte Fassung, die ausgeliefert wird:
  `npx esbuild supabase/functions/charge-sim/index.ts --minify --format=esm --outfile=supabase/functions/charge-sim/dist.js`
- Auslieferung: Die Edge Function besteht nur aus einem Import dieser `dist.js`
  über jsDelivr, fest an den Commit gebunden
  (`https://cdn.jsdelivr.net/gh/GPK2026/qar-gallery@<commit>/supabase/functions/charge-sim/dist.js`).
  So wird genau die getestete Datei ausgeliefert – ohne Abschrift.
- Tests: `tests/edge/charge-sim.test.ts` (laufen gegen `index.ts`; vor dem Ausliefern zusätzlich gegen `dist.js`).
