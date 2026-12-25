// charge-admin: Mandantentrennung (Whitelabel) und Grundfunktionen
import { tables, rpcs } from "./mock.ts";
import { handle } from "./.build/charge-admin.ts";
const enc = new TextEncoder();
const hex = (b: ArrayBuffer) => Array.from(new Uint8Array(b)).map((x) => x.toString(16).padStart(2, "0")).join("");
const sha = async (s: string) => hex(await crypto.subtle.digest("SHA-256", enc.encode(s)));
const pwHash = async (pw: string) => "abcd$" + await sha("abcd:" + pw);
async function legacyToken() { // Token ohne Mandant (vor der Umstellung ausgestellt)
  const key = await crypto.subtle.importKey("raw", await crypto.subtle.digest("SHA-256", enc.encode("charge-admin-v1:" + Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"))), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const p = btoa(JSON.stringify({ e: Date.now() + 36e5 })).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  return p + "." + hex(await crypto.subtle.sign("HMAC", key, enc.encode(p)));
}
tables.charge_tenants = [{ id: "hc", name: "Happy Charging", brand: { name: "HAPPY CHARGING" }, active: true }, { id: "t2", name: "Zweiter Betreiber", brand: { name: "ZWEI" }, active: true }, { id: "t3", name: "Gesperrt", active: false }];
tables.charge_support_config = [{ tenant_id: "hc", key: "ADMIN_PW_HASH", value: await pwHash("hc-passwort-123") }, { tenant_id: "t2", key: "ADMIN_PW_HASH", value: await pwHash("t2-passwort-456") }, { tenant_id: "t3", key: "ADMIN_PW_HASH", value: await pwHash("t3-passwort-789") }];
tables.charge_stations = [{ id: "S1", tenant_id: "hc", project_id: "P1", connectors: [{ n: 1, charger: 1 }], chargers: [{ n: 1, label: "LS#1" }], active: true }, { id: "S2", tenant_id: "t2", project_id: "P1", connectors: [], chargers: [], active: true }];
tables.charge_support_incidents = [{ id: 1, tenant_id: "hc", ticket_no: "HC-1", station_id: "S1", connector: 1, status: "neu", is_sim: false, notes: [], subscribers: [] }, { id: 2, tenant_id: "t2", ticket_no: "T2-1", station_id: "S2", connector: 1, status: "neu", is_sim: false, notes: [], subscribers: [] }];
tables.charge_support_sessions = []; tables.charge_support_events = []; tables.charge_customers = [{ id: "00000000-0000-4000-8000-0000000000c1", tenant_id: "hc" }];
const seen: Record<string, any> = {};
for (const n of ["charge_admin_customers", "charge_admin_search", "charge_admin_daily", "charge_admin_customer", "charge_admin_save_customer", "charge_admin_import_customers", "charge_cust_json"])
  rpcs[n] = (a: any) => { seen[n] = a; return n === "charge_admin_customers" || n === "charge_admin_daily" ? [] : n === "charge_admin_search" ? { incidents: [] } : n === "charge_admin_import_customers" ? { created: 0 } : (a.p_tenant === "hc" ? { id: a.p_id } : null); };

const call = async (body: any) => { const r = await handle(new Request("http://x", { method: "POST", body: JSON.stringify(body) })); return [r.status, await r.json()] as [number, any]; };
const ok = (c: boolean, m: string) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) Deno.exitCode = 1; };

let [s, d] = await call({ action: "login", password: "falsch" }); ok(s === 401, "falsches Passwort → 401");
[s, d] = await call({ action: "login", password: "hc-passwort-123" }); ok(s === 200 && d.tenant === "hc", "Anmeldung Happy Charging (Standard-Mandant)"); const HC = d.token;
[s, d] = await call({ action: "login", tenant: "t2", password: "t2-passwort-456" }); ok(s === 200 && d.tenant === "t2", "Anmeldung zweiter Betreiber"); const T2 = d.token;
[s, d] = await call({ action: "login", tenant: "t2", password: "hc-passwort-123" }); ok(s === 401, "Passwort eines anderen Betreibers gilt nicht");
[s, d] = await call({ action: "login", tenant: "t3", password: "t3-passwort-789" }); ok(s === 401, "gesperrter Betreiber kann sich nicht anmelden");
[s, d] = await call({ action: "list", token: "x.y" }); ok(s === 401, "ungültiges Token → 401");
[s, d] = await call({ action: "list", token: await legacyToken() }); ok(s === 200 && d.stations.length === 1 && d.stations[0].id === "S1", "altes Token ohne Mandant = Happy Charging");

[s, d] = await call({ action: "list", token: HC }); ok(d.stations.map((x: any) => x.id).join() === "S1", "Liste: hc sieht nur eigene Station");
[s, d] = await call({ action: "list", token: T2 }); ok(d.stations.map((x: any) => x.id).join() === "S2", "Liste: t2 sieht nur eigene Station");

const st = { id: "S1", original_id: "S1", name: "gekapert", chargers: [{ label: "A", connectors: [{ t: "CCS" }] }] };
[s, d] = await call({ action: "save", token: T2, station: st }); ok(s === 404 && tables.charge_stations.find((x) => x.id === "S1").name !== "gekapert", "fremde Station ändern → 404, unverändert");
[s, d] = await call({ action: "save", token: T2, station: { id: "S9", name: "Neu", chargers: [{ label: "A", connectors: [{ t: "CCS" }] }] } });
ok(s === 200 && tables.charge_stations.find((x) => x.id === "S9")?.tenant_id === "t2", "neue Station bekommt Mandant t2");
[s, d] = await call({ action: "save", token: HC, station: { ...st, name: "Eigen" } }); ok(s === 200 && tables.charge_stations.find((x) => x.id === "S1").name === "Eigen", "eigene Station ändern");
[s, d] = await call({ action: "delete", token: T2, id: "S1" }); ok(tables.charge_stations.some((x) => x.id === "S1"), "fremde Station löschen wirkt nicht");

[s, d] = await call({ action: "incidents", token: HC }); ok(d.incidents.map((x: any) => x.ticket_no).join() === "HC-1", "Störungen: nur eigene");
[s, d] = await call({ action: "incident", token: T2, ticket_no: "HC-1" }); ok(s === 404, "fremde Störung öffnen → 404");
[s, d] = await call({ action: "update_incident", token: T2, ticket_no: "HC-1", status: "erledigt" }); ok(s === 404 && tables.charge_support_incidents[0].status === "neu", "fremde Störung ändern → 404");
[s, d] = await call({ action: "update_incident", token: HC, ticket_no: "HC-1", status: "in_arbeit", note: "Techniker unterwegs" });
ok(s === 200 && tables.charge_support_incidents[0].status === "in_arbeit" && tables.charge_support_incidents[0].notes.length === 1, "eigene Störung: Status + Notiz");

await call({ action: "customers", token: T2 }); ok(seen.charge_admin_customers?.p_tenant === "t2", "Kundenliste mit Mandant");
await call({ action: "search", token: T2, q: "abc" }); ok(seen.charge_admin_search?.p_tenant === "t2", "Suche mit Mandant");
await call({ action: "overview", token: T2 }); ok(seen.charge_admin_daily?.p_tenant === "t2", "Übersicht mit Mandant");
[s, d] = await call({ action: "customer", token: T2, id: "00000000-0000-4000-8000-0000000000c1" }); ok(s === 404, "fremder Kunde → 404");
await call({ action: "save_customer", token: T2, customer: { name: "X" } }); ok(seen.charge_admin_save_customer?.p_tenant === "t2", "Kunde speichern mit Mandant");
await call({ action: "import_customers", token: T2, rows: [{ name: "Y" }] }); ok(seen.charge_admin_import_customers?.p_tenant === "t2", "Import mit Mandant");

[s, d] = await call({ action: "set_password", token: T2, old: "t2-passwort-456", new: "neues-passwort-t2" }); ok(s === 200, "Passwort ändern t2");
[s, d] = await call({ action: "login", password: "hc-passwort-123" }); ok(s === 200, "hc-Passwort unverändert");
[s, d] = await call({ action: "login", tenant: "t2", password: "neues-passwort-t2" }); ok(s === 200, "t2 mit neuem Passwort");

[s, d] = await call({ action: "upload_image", token: T2, id: "S1", data: "data:image/jpeg;base64,AAAA" }); ok(s === 404, "Foto für fremde Station → 404");
[s, d] = await call({ action: "catalog_import", token: T2, src: "Liste", rows: [{ n: "Wallbox X", b: "ABB" }] }); ok(s === 200 && tables.charge_inv_catalog?.[0]?.tenant_id === "t2", "Katalog-Import mit Mandant");
[s, d] = await call({ action: "catalog", token: HC }); ok(d.items.length === 0, "Katalog: hc sieht t2-Einträge nicht");
