// charge-sim: nur Plattform (hc); Katalog und Aufräumen bleiben auf hc begrenzt
import { tables } from "./mock.ts";
import { handle } from "./.build/charge-sim.ts";
const enc = new TextEncoder();
const hex = (b: ArrayBuffer) => Array.from(new Uint8Array(b)).map((x) => x.toString(16).padStart(2, "0")).join("");
async function tok(label: string, payload: any) {
  const key = await crypto.subtle.importKey("raw", await crypto.subtle.digest("SHA-256", enc.encode(label + ":" + Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"))), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const p = btoa(JSON.stringify(payload)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  return p + "." + hex(await crypto.subtle.sign("HMAC", key, enc.encode(p)));
}
const exp = Date.now() + 36e5;
const ADM_HC = await tok("charge-admin-v1", { e: exp }), ADM_T2 = await tok("charge-admin-v1", { e: exp, t: "t2" });
tables.charge_tenants = [{ id: "hc", name: "Happy Charging", active: true, status: "active", shared_login: true }, { id: "t2", name: "Zwei", active: true, status: "active", shared_login: true }];
tables.charge_support_config = [];
tables.charge_stations = [
  { id: "HC-ST1", tenant_id: "hc", project_id: "P1", active: true },
  { id: "T2-ST1", tenant_id: "t2", project_id: "P2", active: true },
];
for (const t of ["charge_market_jobs", "charge_market_bids", "charge_market_ratings", "charge_field_appointments", "charge_field_reports", "charge_support_sessions", "charge_support_incidents", "charge_support_events", "charge_support_mails", "charge_customers", "charge_customer_cards", "charge_field_staff", "charge_checklists", "charge_sim_runs", "charge_sim_log"]) tables[t] = [];
tables.charge_market_providers = [];
tables.charge_field_defects = [
  { id: "d1", tenant_id: "hc", is_sim: true },
  { id: "d2", tenant_id: "t2", is_sim: true },
  { id: "d3", tenant_id: "hc", is_sim: false },
];
const call = async (body: any) => { const r = await handle(new Request("http://x", { method: "POST", body: JSON.stringify(body) })); return [r.status, await r.json().catch(() => ({}))] as [number, any]; };
const ok = (c: boolean, m: string) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) Deno.exitCode = 1; };

let [s, d] = await call({ action: "catalog" }); ok(s === 401, "ohne Anmeldung → 401");
[s, d] = await call({ action: "catalog", token: ADM_T2 }); ok(s === 403, "anderer Mandant → 403 (Simulation nur Plattform)");
[s, d] = await call({ action: "cleanup", token: ADM_T2 }); ok(s === 403 && tables.charge_field_defects.length === 3, "anderer Mandant kann nicht aufräumen");
[s, d] = await call({ action: "catalog", token: ADM_HC }); ok(s === 200 && d.stations?.map((x: any) => x.id).join() === "HC-ST1", "Katalog zeigt nur hc-Standorte");
[s, d] = await call({ action: "cleanup", token: ADM_HC });
ok(s === 200 && tables.charge_field_defects.map((x) => x.id).sort().join() === "d2,d3", "Aufräumen löscht nur hc-Simulationsdaten");
