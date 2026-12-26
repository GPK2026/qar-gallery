// Plattform-Verwaltung (Whitelabel Schritt 5): Betreiber anlegen/sperren, Selbst-Registrierung im Testmodus,
// gemeinsamer Zugang je Betreiber abschaltbar
import { tables } from "./mock.ts";
import { handle as admin } from "./.build/charge-admin.ts";
import { handle as park } from "./.build/charge-park.ts";
import { hashPassword } from "../../supabase/functions/_shared/admin-auth.ts";
const enc = new TextEncoder();
const hex = (b: ArrayBuffer) => Array.from(new Uint8Array(b)).map((x) => x.toString(16).padStart(2, "0")).join("");
const sha = async (s: string) => hex(await crypto.subtle.digest("SHA-256", enc.encode(s)));
async function simToken(t?: string) { // wie charge-sim: Admin-Token mit Kennzeichen s
  const key = await crypto.subtle.importKey("raw", await crypto.subtle.digest("SHA-256", enc.encode("charge-admin-v1:" + Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"))), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const p = btoa(JSON.stringify({ e: Date.now() + 36e5, s: 1, ...(t ? { t } : {}) })).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  return p + "." + hex(await crypto.subtle.sign("HMAC", key, enc.encode(p)));
}

tables.charge_tenants = [
  { id: "hc", name: "Happy Charging", brand: { name: "HAPPY CHARGING" }, active: true, status: "active", shared_login: true, market_mode: "connected" },
  { id: "t2", name: "Zwei", brand: { name: "ZWEI STROM" }, active: true, status: "active", shared_login: true, market_mode: "connected" },
];
tables.charge_support_config = [
  { tenant_id: "hc", key: "ADMIN_PW_HASH", value: "abcd$" + await sha("abcd:hc-passwort-123") },
  { tenant_id: "t2", key: "ADMIN_PW_HASH", value: "abcd$" + await sha("abcd:t2-passwort-456") },
  { tenant_id: "hc", key: "MAIL_FROM", value: "hc <noreply@hc.example>" },
];
const U = (n: string) => "00000000-0000-4000-8000-0000000000" + n;
tables.charge_admin_users = [
  { id: U("a1"), tenant_id: "hc", email: "plattform@hc.example", name: "Plattform", role: "admin", active: true, approval: "ok", pw_hash: await hashPassword("plattform-pw-123") },
  { id: U("d1"), tenant_id: "hc", email: "dispo@hc.example", name: "Dispo HC", role: "dispo", active: true, approval: "ok", pw_hash: await hashPassword("dispo-hc-pw-123") },
  { id: U("a2"), tenant_id: "t2", email: "chefin@t2.example", name: "Chefin", role: "admin", active: true, approval: "ok", pw_hash: await hashPassword("chefin-passwort-1") },
];
for (const t of ["charge_stations", "charge_park_sites", "charge_park_claims", "charge_park_checks", "charge_sessions"]) tables[t] = [];

Deno.env.set("RESEND_API_KEY", "test");
const mails: { to: string; html: string; subject: string }[] = [];
globalThis.fetch = (async (_u: any, init: any) => { try { const b = JSON.parse(init?.body || "{}"); if (b.to) mails.push({ to: [].concat(b.to).join(","), html: b.html || "", subject: b.subject || "" }); } catch { /* */ } return new Response("{}", { status: 200 }); }) as any;
let ipN = 0;
const mk = (h: any) => async (body: any) => { const r = await h(new Request("http://x", { method: "POST", headers: { "x-forwarded-for": "10.2.0." + (++ipN % 250) }, body: JSON.stringify(body) })); return [r.status, await r.json().catch(() => ({}))] as [number, any]; };
const A = mk(admin), P = mk(park);
const ok = (c: boolean, m: string) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) Deno.exitCode = 1; };
const codeOf = (html: string, k: string) => (html.match(new RegExp(`#${k}=([0-9a-f]{48})`)) || [])[1];
const st = (id: string) => ({ id, name: id, chargers: [{ label: "A", connectors: [{ t: "CCS" }] }] });

let [s, d] = await A({ action: "login", email: "plattform@hc.example", password: "plattform-pw-123" }); const PF = d.token;
[s, d] = await A({ action: "login", email: "dispo@hc.example", password: "dispo-hc-pw-123" }); const HCD = d.token;
[s, d] = await A({ action: "login", email: "chefin@t2.example", password: "chefin-passwort-1" }); const T2A = d.token;
[s, d] = await A({ action: "login", tenant: "t2", password: "t2-passwort-456" }); const T2SHARED = d.token;

// ── Zugriff ──
[s, d] = await A({ action: "me", token: PF }); ok(s === 200 && d.platform === true && d.tenant_status === "active", "Plattform-Admin erkannt");
[s, d] = await A({ action: "me", token: T2A }); ok(s === 200 && d.platform === false, "Betreiber-Admin ist kein Plattform-Admin");
[s, d] = await A({ action: "pf_tenants", token: T2A }); ok(s === 403, "anderer Betreiber: keine Plattform-Verwaltung");
[s, d] = await A({ action: "pf_tenants", token: HCD }); ok(s === 403, "Disposition von hc: keine Plattform-Verwaltung");
[s, d] = await A({ action: "pf_tenants", token: PF }); ok(s === 200 && d.tenants.length === 2 && d.tenants.find((t: any) => t.id === "t2").admins[0].email === "chefin@t2.example", "Plattform sieht alle Betreiber mit Admins");

// ── Betreiber anlegen, Admin einladen ──
[s, d] = await A({ action: "pf_tenant_save", token: PF, tenant: { id: "Drei Netz", name: "x" } }); ok(s === 400, "ungültige Kennung abgelehnt");
[s, d] = await A({ action: "pf_tenant_save", token: PF, tenant: { id: "drei", name: "Drei Netz", status: "trial", market_mode: "connected" } });
const drei = () => tables.charge_tenants.find((t) => t.id === "drei");
ok(s === 200 && d.created && drei()?.status === "trial" && drei().market_mode === "intern" && drei().shared_login === false && drei().brand.name === "DREI NETZ", "Betreiber angelegt (Testmodus erzwingt Börse „intern“, kein gemeinsamer Zugang)");
[s, d] = await A({ action: "pf_tenant_save", token: PF, tenant: { id: "t2", name: "x" } }); ok(s === 200 && d.created === false, "vorhandene Kennung → Änderung, keine Dublette");
mails.length = 0;
[s, d] = await A({ action: "pf_tenant_invite", token: PF, id: "drei", email: "Admin@Drei.example", name: "Dora" });
ok(s === 200 && d.mailed && mails[0]?.to === "admin@drei.example" && !!codeOf(mails[0].html, "setpw"), "erster Administrator eingeladen");
[s, d] = await A({ action: "pw_set", code: codeOf(mails[0].html, "setpw"), password: "dora-passwort-1" }); ok(s === 200 && d.tenant === "drei", "Admin legt Passwort fest → angemeldet bei „drei“");
const DREI = d.token;
for (const id of ["D1", "D2", "D3"]) await A({ action: "save", token: DREI, station: st(id) });
[s, d] = await A({ action: "save", token: DREI, station: st("D4") }); ok(s === 400 && /Testmodus/.test(d.error), "Testmodus: höchstens 3 Standorte");
[s, d] = await A({ action: "pf_tenant_save", token: PF, tenant: { id: "drei", status: "active" } });
[s, d] = await A({ action: "save", token: DREI, station: st("D4") }); ok(s === 200, "nach Freischaltung: weitere Standorte");

// ── Sperren wirkt sofort ──
[s, d] = await A({ action: "pf_tenant_save", token: PF, tenant: { id: "drei", status: "suspended" } });
ok(drei().active === false, "Sperre setzt active=false");
[s, d] = await A({ action: "list", token: DREI }); ok(s === 401, "gesperrter Betreiber: laufende Sitzung beendet");
[s, d] = await P({ action: "p_overview", token: DREI }); ok(s === 401, "… auch in anderen Funktionen");
[s, d] = await A({ action: "login", email: "admin@drei.example", password: "dora-passwort-1" }); ok(s === 401, "gesperrter Betreiber: keine Anmeldung");
[s, d] = await A({ action: "pf_tenant_save", token: PF, tenant: { id: "hc", status: "suspended" } }); ok(s === 400, "Plattform kann sich nicht selbst sperren");

// ── Gemeinsamer Zugang abschalten ──
[s, d] = await A({ action: "shared_login_set", token: T2SHARED, enabled: false }); ok(s === 400, "mit gemeinsamem Zugang nicht abschaltbar (Aussperr-Schutz)");
[s, d] = await A({ action: "shared_login_set", token: T2A, enabled: false }); ok(s === 200 && tables.charge_tenants.find((t) => t.id === "t2").shared_login === false, "persönlicher Admin schaltet gemeinsamen Zugang ab");
[s, d] = await A({ action: "list", token: T2SHARED }); ok(s === 401, "laufende Sitzung mit gemeinsamem Passwort beendet");
[s, d] = await A({ action: "login", tenant: "t2", password: "t2-passwort-456" }); ok(s === 401 && /abgeschaltet/.test(d.error), "gemeinsames Passwort abgelehnt");
[s, d] = await A({ action: "list", token: T2A }); ok(s === 200, "persönliches Konto weiter gültig");
[s, d] = await A({ action: "list", token: await simToken("t2") }); ok(s === 200, "interner Simulationszugang bleibt gültig");
[s, d] = await A({ action: "login", password: "hc-passwort-123" }); ok(s === 200, "andere Betreiber unberührt");

// ── Neuer Betreiber registriert sich selbst ──
mails.length = 0;
[s, d] = await A({ action: "operator_signup", company: "Vier Laden GmbH", name: "Vera", email: "vera@vier.example", password: "vera-passwort-1" }); ok(s === 400, "ohne Zustimmung zu den Bedingungen abgelehnt");
[s, d] = await A({ action: "operator_signup", company: "Vier Laden GmbH", name: "Vera", email: "Vera@Vier.example", password: "vera-passwort-1", accept: true, note: "Wir haben 12 Standorte" });
const vier = tables.charge_tenants.find((t) => t.name === "Vier Laden GmbH");
ok(s === 200 && !!vier && /^vier-laden-gmbh-[0-9a-f]{4}$/.test(vier.id) && vier.active === false && vier.signup_source === "self", "Registrierung: Betreiber angelegt, noch inaktiv (unbestätigt)");
ok(mails.length === 1 && mails[0].to === "vera@vier.example" && !!codeOf(mails[0].html, "verify"), "Bestätigungsmail");
[s, d] = await A({ action: "login", email: "vera@vier.example", password: "vera-passwort-1" }); ok(s !== 200, "vor Bestätigung keine Anmeldung");
[s, d] = await A({ action: "pf_tenants", token: PF }); ok(d.tenants.find((t: any) => t.id === vier.id)?.unverified === true, "Plattform sieht unbestätigte Registrierung");
[s, d] = await A({ action: "pf_tenant_save", token: PF, tenant: { id: vier.id, status: "active" } }); ok(s === 400, "unbestätigte Registrierung nicht freischaltbar");
const vcode = codeOf(mails[0].html, "verify"); mails.length = 0;
[s, d] = await A({ action: "verify_email", code: vcode });
ok(s === 200 && d.approved && d.trial && d.tenant === vier.id && !!d.token, "nach Bestätigung: sofort angemeldet im Testmodus");
ok(vier.active === true && vier.status === "trial" && vier.market_mode === "intern", "Betreiber aktiv im Testmodus, nicht an der Börse");
ok(mails.some((m) => m.to === "plattform@hc.example" && /Testmodus/.test(m.subject)), "Plattform-Admins werden benachrichtigt");
const VIER = d.token;
[s, d] = await A({ action: "me", token: VIER }); ok(s === 200 && d.role === "admin" && d.tenant_status === "trial" && d.platform === false, "neuer Betreiber: Administrator, kein Plattform-Zugriff");
[s, d] = await A({ action: "list", token: VIER }); ok(s === 200 && d.stations.length === 0, "sieht nur eigene (leere) Daten");
[s, d] = await A({ action: "pf_tenants", token: VIER }); ok(s === 403, "keine Plattform-Verwaltung");
[s, d] = await A({ action: "login", tenant: vier.id, password: "x" }); ok(s === 401, "kein gemeinsamer Zugang für neue Betreiber");

// unbestätigte Registrierung löschen, aktive nicht
mails.length = 0;
[s, d] = await A({ action: "operator_signup", company: "Spam AG", name: "S", email: "s@spam.example", password: "spam-passwort-1", accept: true });
const spam = tables.charge_tenants.find((t) => t.name === "Spam AG");
[s, d] = await A({ action: "pf_tenant_delete", token: PF, id: "t2" }); ok(s === 400 && tables.charge_tenants.some((t) => t.id === "t2"), "aktive Betreiber werden nicht gelöscht (nur gesperrt)");
[s, d] = await A({ action: "pf_tenant_delete", token: PF, id: spam.id });
ok(s === 200 && !tables.charge_tenants.some((t) => t.id === spam.id) && !tables.charge_admin_users.some((u) => u.email === "s@spam.example"), "unbestätigte Registrierung gelöscht");
mails.length = 0;
[s, d] = await A({ action: "operator_signup", company: "Kopie", name: "C", email: "chefin@t2.example", password: "kopie-passwort-1", accept: true });
ok(s === 200 && !tables.charge_tenants.some((t) => t.name === "Kopie") && mails[0]?.to === "chefin@t2.example" && /bereits/.test(mails[0].html), "vorhandene E-Mail: kein neuer Betreiber, Inhaberin informiert");
