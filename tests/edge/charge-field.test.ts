// charge-field (Service-App): Mandant aus Token/Station, automatische Mandantenbindung aller Abfragen
import { tables, rpcs } from "./mock.ts";
import { handle } from "./.build/charge-field.ts";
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
const S_HC = "00000000-0000-4000-8000-00000000a001", S_T2 = "00000000-0000-4000-8000-00000000b001";
tables.charge_tenants = [{ id: "hc", brand: { name: "HAPPY CHARGING" }, active: true }, { id: "t2", brand: { name: "ZWEI STROM" }, active: true }];
tables.charge_support_config = [{ tenant_id: "hc", key: "FIELD_GEO_MODE", value: "aus" }, { tenant_id: "hc", key: "CRON_SECRET", value: "cron-x" }, { tenant_id: "hc", key: "NOTIFY_EMAIL", value: "hc@example.com" }];
tables.charge_field_staff = [
  { id: S_HC, tenant_id: "hc", name: "Hans HC", role: "technik", active: true, stations: [], is_sim: false, pin_hash: "aa$" + await sha("aa:1234") },
  { id: S_T2, tenant_id: "t2", name: "Tina T2", role: "technik", active: true, stations: [], is_sim: false, pin_hash: "bb$" + await sha("bb:5678") },
];
tables.charge_stations = [
  { id: "HC-ST1", tenant_id: "hc", project_id: "P1", active: true, connectors: [{ n: 1 }], chargers: [] },
  { id: "T2-ST1", tenant_id: "t2", project_id: "P1", active: true, connectors: [{ n: 1 }], chargers: [] },
];
for (const t of ["charge_field_reports", "charge_field_defects", "charge_checklists", "charge_customers", "charge_support_incidents", "charge_support_mails", "charge_support_sessions", "charge_support_events", "charge_field_appointments", "charge_checklist_releases"]) tables[t] = [];
rpcs.charge_link_customer = (a: any) => ({ id: "c", p: a.p_tenant });

// Mailversand abfangen: an wen würde gesendet?
Deno.env.set("RESEND_API_KEY", "test");
tables.charge_support_config.push({ tenant_id: "hc", key: "MAIL_FROM", value: "hc <noreply@hc.example>" }, { tenant_id: "t2", key: "MAIL_FROM", value: "t2 <noreply@t2.example>" });
const sentTo: string[] = [];
globalThis.fetch = (async (_u: any, init: any) => { try { const b = JSON.parse(init?.body || "{}"); if (b.to) sentTo.push([].concat(b.to).join(",")); } catch { /* */ } return new Response("{}", { status: 200 }); }) as any;
const call = async (body: any, h: Record<string, string> = {}) => { const r = await handle(new Request("http://x", { method: "POST", headers: h, body: JSON.stringify(body) })); return [r.status, await r.json().catch(() => ({}))] as [number, any]; };
const ok = (c: boolean, m: string) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) Deno.exitCode = 1; };

let [s, d] = await call({ action: "staff_list", token: ADM_HC }); ok(s === 200 && d.staff?.map((x: any) => x.name).join() === "Hans HC", "Mitarbeiterliste hc: nur eigene");
[s, d] = await call({ action: "staff_list", token: ADM_T2 }); ok(s === 200 && d.staff?.map((x: any) => x.name).join() === "Tina T2", "Mitarbeiterliste t2: nur eigene");
[s, d] = await call({ action: "staff_list", token: "x.y" }); ok(s === 401, "ohne gültiges Token → 401");

[s, d] = await call({ action: "login", pin: "1234", station: "T2-ST1" }); ok(s === 401, "hc-PIN an t2-Station → abgelehnt");
[s, d] = await call({ action: "login", pin: "5678", station: "T2-ST1" }); ok(s === 200 && d.staff?.name === "Tina T2", "t2-PIN an t2-Station → angemeldet"); const TOK_T2 = d.token;
[s, d] = await call({ action: "login", pin: "1234" }); ok(s === 200 && d.staff?.name === "Hans HC", "Anmeldung ohne Station findet Mitarbeiter mandantenübergreifend");

[s, d] = await call({ action: "projects", token: TOK_T2 }); ok(s === 200 && JSON.stringify(d).includes("T2-ST1") && !JSON.stringify(d).includes("HC-ST1"), "Techniker t2 sieht nur t2-Standorte");

const before = JSON.stringify(tables.charge_support_config.filter((x) => x.tenant_id === "hc"));
[s, d] = await call({ action: "settings_save", token: ADM_T2, geo_mode: "sperre", incidents: ["technik"], defects: [] });
ok(s === 200 && tables.charge_support_config.some((x) => x.tenant_id === "t2" && x.key === "FIELD_GEO_MODE" && x.value === "sperre"), "Einstellung t2 gespeichert (mit Mandant)");
ok(JSON.stringify(tables.charge_support_config.filter((x) => x.tenant_id === "hc")) === before, "Einstellungen von hc unverändert");
[s, d] = await call({ action: "settings_get", token: ADM_T2 }); ok(s === 200 && d.geo_mode === "sperre", "t2 liest eigene Einstellung");
[s, d] = await call({ action: "settings_get", token: ADM_HC }); ok(s === 200 && d.geo_mode === "aus", "hc liest weiter eigene Einstellung");

[s, d] = await call({ action: "site_report", sid: "sess-12345678", station: "T2-ST1", flow: "other", title: "Schranke defekt", desc: "Schranke klemmt", email: "kunde@example.com" });
const def = tables.charge_field_defects.at(-1);
ok(s === 200 && def?.tenant_id === "t2" && def.station_id === "T2-ST1", "Kunden-Meldung an t2-Station → Mangel bei t2");
ok(sentTo.length > 0 && sentTo.every((x) => !x.includes("hc@example.com")), "t2-Meldung geht nicht an hc-Empfänger (" + sentTo.join(" | ") + ")");
[s, d] = await call({ action: "defect_list", token: ADM_HC, status: "open" }); ok(s === 200 && (d.defects || []).length === 0, "hc sieht den t2-Mangel nicht");
[s, d] = await call({ action: "defect_list", token: ADM_T2, status: "open" }); ok(s === 200 && (d.defects || []).length === 1, "t2 sieht den eigenen Mangel");

[s, d] = await call({ action: "reminders" }); ok(s === 401, "Erinnerungen ohne Zeitplan-Schlüssel → 401");

// PINs plattformweit eindeutig: t2 darf keine PIN vergeben, die ein hc-Mitarbeiter hat
const nStaff = tables.charge_field_staff.length;
[s, d] = await call({ action: "staff_save", token: ADM_T2, staff: { name: "Neu T2", role: "technik", pin: "1234" } });
ok(s === 400 && /vergeben/.test(d.error || "") && tables.charge_field_staff.length === nStaff, "PIN eines anderen Mandanten wird abgelehnt");
[s, d] = await call({ action: "staff_save", token: ADM_T2, staff: { name: "Neu T2", role: "technik", pin: "4711" } });
ok(s === 200 && tables.charge_field_staff.at(-1)?.tenant_id === "t2", "freie PIN wird vergeben (bei t2)");
let lim = 0;
for (let k = 0; k < 35; k++) { const [st] = await call({ action: "staff_save", token: ADM_T2, staff: { name: "Probe", role: "technik", pin: String(9000 + k) } }); if (st === 429) lim++; }
ok(lim > 0, "PIN-Vergaben je Mandant begrenzt (kein Ausprobieren fremder PINs)");
