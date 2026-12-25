#!/usr/bin/env bash
# Server-Tests: Edge Functions gegen eine In-Memory-Datenbank (mock.ts).
# Die Funktionsdateien werden unverändert übernommen — nur der Supabase-Import
# zeigt auf den Mock und Deno.serve wird zu einem exportierten Handler.
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p .build
for f in pcn-data pcn-secure; do
  sed -e 's#import { createClient } from "jsr:@supabase/supabase-js@2";#import { createClient } from "../mock.ts";#' \
      -e 's#^Deno.serve(#export const handler = (#' "../../pcn/${f}-function.ts" > ".build/${f}.ts"
  grep -q 'export const handler' ".build/${f}.ts" || { echo "Umbau von ${f} fehlgeschlagen"; exit 1; }
done
# Lade-Plattform (Quelltext unter supabase/functions/)
for f in charge-admin charge-support charge-field charge-market charge-sim charge-park; do
  sed -E -e 's#import \{ createClient( as [A-Za-z]+)? \} from "npm:@supabase/supabase-js@2";#import { createClient\1 } from "../mock.ts";#' \
      -e 's#"\.\./_shared/#"../../../supabase/functions/_shared/#' -e 's#^Deno.serve\(handle\);#// (Deno.serve im Test entfernt)#' "../../supabase/functions/${f}/index.ts" > ".build/${f}.ts"
  grep -q '"../mock.ts"' ".build/${f}.ts" || { echo "Umbau von ${f} fehlgeschlagen"; exit 1; }
done
DENO="${DENO:-deno}"
export SUPABASE_URL=http://mock SUPABASE_SERVICE_ROLE_KEY=test-key
fail=0; total=0
for t in *.test.ts; do
  out=$($DENO run --allow-env --allow-net --no-lock "$t" 2>&1) || true
  p=$(grep -c '^PASS' <<<"$out" || true); f=$(grep -c '^FAIL' <<<"$out" || true)
  total=$((total+p+f))
  echo "• $t: $p bestanden, $f fehlgeschlagen"
  grep '^FAIL' <<<"$out" || true
  if [ "$f" != "0" ] || [ "$p" = "0" ]; then fail=1; grep -v '^PASS' <<<"$out" | head -20; fi
done
echo "Gesamt: $total Prüfungen"
exit $fail
