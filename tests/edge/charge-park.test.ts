// charge-park: Mandant aus Station, API-Schlüssel oder Dashboard-Token
import { tables } from "./mock.ts";
import { handle } from "./.build/charge-park.ts";
const enc = new TextEncoder();
const hex = (b: ArrayBuffer) => Array.from(new Uint8Array(b)).map((x) => x.toString(16).padStart(2, "0")).join("");
const sha = async (s: string) => hex(await crypto.subtle.digest("SHA-256", enc.encode(s)));
async function tok(label: string, payload: any) {
  const key = await crypto.subtle.importKey("raw", await crypto.subtle.digest("SHA-256", enc.encode(label + ":" + Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"))), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const p = btoa(JSON.stringify(payload)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  return p + "." + hex(await crypto.subtle.sign("HMAC", key, enc.encode(p)));
}
const exp = Date.now() + 36e5;
const ADM_HC = await tok("charge-admin-v1", { e: exp }), ADM_T2 = await tok("charge-admin-v1", { e: exp, t: "t2" });
const site = (station_id: string, tenant_id: string) => ({ station_id, tenant_id, enabled: true, grace_min: 15, max_min: 60, after_min: 15, claim_window_min: 20, proof: "zeit", bay_max: {} });
tables.charge_stations = [
  { id: "HC-ST1", tenant_id: "hc", project_id: "P1", active: true, connectors: [{ n: 1, charger: 1, evse: "DE*HC*E1" }], chargers: [{ n: 1, label: "HC Säule" }] },
  { id: "T2-ST1", tenant_id: "t2", project_id: "P1", active: true, connectors: [{ n: 1, charger: 1, evse: "DE*T2*E1" }], chargers: [{ n: 1, label: "T2 Säule" }] },
];
tables.charge_tenants = [{ id: "hc", name: "Happy Charging", active: true, status: "active", shared_login: true }, { id: "t2", name: "Zwei", active: true, status: "active", shared_login: true }];
tables.charge_park_sites = [site("HC-ST1", "hc"), site("T2-ST1", "t2")];
tables.charge_support_config = [
  { tenant_id: "hc", key: "PARK_BACKEND_KEY_HASH", value: await sha("hcb_eins") },
  { tenant_id: "hc", key: "PARK_PARTNER_KEY_HASH", value: await sha("hcp_eins") },
  { tenant_id: "t2", key: "PARK_BACKEND_KEY_HASH", value: await sha("hcb_zwei") },
  { tenant_id: "t2", key: "PARK_PARTNER_KEY_HASH", value: await sha("hcp_zwei") },
];
tables.charge_park_claims = []; tables.charge_park_checks = []; tables.charge_sessions = [];
const call = async (body: any) => { const r = await handle(new Request("http://x", { method: "POST", body: JSON.stringify(body) })); return [r.status, await r.json().catch(() => ({}))] as [number, any]; };
const ok = (c: boolean, m: string) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) Deno.exitCode = 1; };

let [s, d] = await call({ action: "site", station: "T2-ST1" }); ok(s === 200 && d.enabled === true && d.bays?.[0]?.label.includes("T2 Säule"), "Standort t2 per ID");
[s, d] = await call({ action: "site", station: "P1" }); ok(s === 200 && d.enabled === false, "mehrdeutige Projekt-ID → kein Standort");

// Backend meldet Ladestart: Schlüssel bestimmt den Mandanten
[s, d] = await call({ action: "session_event", api_key: "hcb_zwei", station: "HC-ST1", connector: 1, event: "start", session_id: "X1" });
ok(s === 404 && tables.charge_sessions.length === 0, "t2-Backend-Schlüssel an hc-Station → abgelehnt");
[s, d] = await call({ action: "session_event", api_key: "hcb_zwei", evse: "DE*HC*E1", event: "start", session_id: "X1" });
ok(s === 404, "t2-Schlüssel findet keine hc-EVSE");
[s, d] = await call({ action: "session_event", api_key: "hcb_zwei", evse: "DE*T2*E1", event: "start", session_id: "X1" });
ok(s === 200 && tables.charge_sessions[0]?.tenant_id === "t2" && tables.charge_sessions[0].station_id === "T2-ST1", "Ladestart t2 über EVSE → Ladevorgang bei t2");
[s, d] = await call({ action: "session_event", api_key: "falsch", station: "T2-ST1", connector: 1, event: "stop" }); ok(s === 401, "falscher Schlüssel → 401");

// Kennzeichen eintragen
[s, d] = await call({ action: "claim", station: "T2-ST1", connector: 1, plate: "B-AB 1234" });
const claim = tables.charge_park_claims[0];
if (claim) claim.claimed_at ??= new Date().toISOString(); // DB-Standardwert, den der Mock nicht setzt
ok(s === 200 && d.status === "frei" && claim?.tenant_id === "t2", "Kennzeichen an t2-Station → Vormerkung bei t2, Parken frei");
[s, d] = await call({ action: "claim_status", id: claim.id }); ok(s === 200 && d.status === "frei", "Status der Vormerkung abrufbar");

// Parkraum-Partner prüft Kennzeichen: nur im eigenen Mandanten
[s, d] = await call({ action: "check", api_key: "hcp_eins", plate: "B-AB 1234" }); ok(s === 200 && d.status === "kein_ladevorgang", "hc-Partner sieht t2-Vormerkung nicht");
[s, d] = await call({ action: "check", api_key: "hcp_zwei", plate: "B-AB 1234" }); ok(s === 200 && d.status === "frei", "t2-Partner sieht eigene Vormerkung");
ok(tables.charge_park_checks.map((c) => c.tenant_id).join() === "hc,t2", "Prüfprotokoll je Mandant");

// Dashboard
[s, d] = await call({ action: "p_overview", token: ADM_T2 }); ok(s === 200 && d.claims?.length === 1 && d.stations?.map((x: any) => x.id).join() === "T2-ST1", "t2-Übersicht: eigene Standorte und Vormerkungen");
[s, d] = await call({ action: "p_overview", token: ADM_HC }); ok(s === 200 && d.claims?.length === 0 && d.sessions?.length === 0 && d.stations?.map((x: any) => x.id).join() === "HC-ST1", "hc-Übersicht ohne t2-Daten");
[s, d] = await call({ action: "p_sites_save", token: ADM_T2, site: { station_id: "HC-ST1", enabled: false } });
ok(s === 404 && tables.charge_park_sites.find((x) => x.station_id === "HC-ST1")?.enabled === true && tables.charge_park_sites.find((x) => x.station_id === "HC-ST1")?.tenant_id === "hc", "t2 kann hc-Standort nicht ändern");
[s, d] = await call({ action: "p_sites_save", token: ADM_T2, site: { station_id: "T2-ST1", enabled: true, max_min: 90 } });
ok(s === 200 && tables.charge_park_sites.some((x) => x.station_id === "T2-ST1" && x.tenant_id === "t2" && x.max_min === 90), "t2 ändert eigenen Standort");
const hcKey = tables.charge_support_config.find((x) => x.tenant_id === "hc" && x.key === "PARK_PARTNER_KEY_HASH")?.value;
[s, d] = await call({ action: "p_keys", token: ADM_T2, which: "partner" });
ok(s === 200 && tables.charge_support_config.find((x) => x.tenant_id === "t2" && x.key === "PARK_PARTNER_KEY_HASH")?.value === await sha(d.key), "neuer Partner-Schlüssel bei t2 gespeichert");
ok(tables.charge_support_config.find((x) => x.tenant_id === "hc" && x.key === "PARK_PARTNER_KEY_HASH")?.value === hcKey, "hc-Schlüssel unverändert");
[s, d] = await call({ action: "p_lookup", token: ADM_HC, plate: "B-AB 1234" }); ok(s === 200 && d.claims?.length === 0, "hc-Suche findet t2-Kennzeichen nicht");
