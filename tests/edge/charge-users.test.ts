// Benutzerkonten und Rollen (Whitelabel Schritt 3): charge-admin + Rollenprüfung in den anderen Funktionen
import { tables } from "./mock.ts";
import { handle as admin } from "./.build/charge-admin.ts";
import { handle as park } from "./.build/charge-park.ts";
import { handle as market } from "./.build/charge-market.ts";
import { handle as field } from "./.build/charge-field.ts";
import { hashPassword } from "../../supabase/functions/_shared/admin-auth.ts";
const enc = new TextEncoder();
const hex = (b: ArrayBuffer) => Array.from(new Uint8Array(b)).map((x) => x.toString(16).padStart(2, "0")).join("");
const sha = async (s: string) => hex(await crypto.subtle.digest("SHA-256", enc.encode(s)));

tables.charge_tenants = [{ id: "hc", name: "Happy Charging", brand: { name: "HAPPY CHARGING" }, active: true, market_mode: "connected" }, { id: "t2", name: "Zwei", brand: { name: "ZWEI STROM" }, active: true, market_mode: "intern" }];
tables.charge_support_config = [
  { tenant_id: "hc", key: "ADMIN_PW_HASH", value: "abcd$" + await sha("abcd:hc-passwort-123") },
  { tenant_id: "hc", key: "MAIL_FROM", value: "hc <noreply@hc.example>" },
];
const U = (n: string) => "00000000-0000-4000-8000-0000000000" + n;
tables.charge_admin_users = [
  { id: U("a1"), tenant_id: "t2", email: "chefin@t2.example", name: "Chefin", role: "admin", active: true, pw_hash: await hashPassword("chefin-passwort-1") },
  { id: U("b1"), tenant_id: "t2", email: "lesen@t2.example", name: "Leser", role: "viewer", active: true, pw_hash: await hashPassword("leser-passwort-1") },
  { id: U("d1"), tenant_id: "t2", email: "dispo@t2.example", name: "Dispo", role: "dispo", active: true, pw_hash: await hashPassword("dispo-passwort-1") },
];
tables.charge_stations = [{ id: "T2-ST1", tenant_id: "t2", project_id: "P1", active: true, connectors: [], chargers: [] }];
for (const t of ["charge_support_incidents", "charge_support_sessions", "charge_support_events", "charge_support_mails", "charge_customers", "charge_park_sites", "charge_park_claims", "charge_park_checks", "charge_sessions", "charge_market_jobs", "charge_market_bids", "charge_market_changes", "charge_market_ratings", "charge_market_providers", "charge_tenant_providers", "charge_field_staff", "charge_field_defects", "charge_field_reports", "charge_checklists", "charge_field_appointments", "charge_inv_catalog"]) tables[t] ??= [];

Deno.env.set("RESEND_API_KEY", "test");
const mails: { to: string; html: string; subject: string }[] = [];
globalThis.fetch = (async (_u: any, init: any) => { try { const b = JSON.parse(init?.body || "{}"); if (b.to) mails.push({ to: [].concat(b.to).join(","), html: b.html || "", subject: b.subject || "" }); } catch { /* */ } return new Response("{}", { status: 200 }); }) as any;
const mk = (h: any) => async (body: any) => { const r = await h(new Request("http://x", { method: "POST", body: JSON.stringify(body) })); return [r.status, await r.json().catch(() => ({}))] as [number, any]; };
const A = mk(admin), P = mk(park), M = mk(market), F = mk(field);
const ok = (c: boolean, m: string) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) Deno.exitCode = 1; };
const codeOf = (html: string) => (html.match(/#setpw=([0-9a-f]{48})/) || [])[1];

// ── Anmeldung ──
let [s, d] = await A({ action: "login", email: "chefin@t2.example", password: "falsch-falsch" }); ok(s === 401, "falsches Passwort → 401");
[s, d] = await A({ action: "login", email: "CHEFIN@t2.example", password: "chefin-passwort-1" }); ok(s === 200 && d.tenant === "t2" && d.role === "admin", "Anmeldung per E-Mail (Groß/klein egal) → Mandant aus dem Konto");
const ADM = d.token;
[s, d] = await A({ action: "login", email: "lesen@t2.example", password: "leser-passwort-1" }); const VIEW = d.token;
[s, d] = await A({ action: "login", email: "dispo@t2.example", password: "dispo-passwort-1" }); const DISPO = d.token;
[s, d] = await A({ action: "login", password: "hc-passwort-123" }); ok(s === 200 && d.role === "admin", "gemeinsames Passwort funktioniert weiter (Administrator)"); const SHARED = d.token;
[s, d] = await A({ action: "me", token: VIEW }); ok(s === 200 && d.role === "viewer" && d.user?.email === "lesen@t2.example" && d.tenant === "t2", "„me“ liefert Rolle und Konto");
[s, d] = await A({ action: "me", token: SHARED }); ok(s === 200 && d.shared_login === true && d.role === "admin", "gemeinsamer Zugang als solcher erkennbar");

// ── Rollen im Dashboard ──
[s, d] = await A({ action: "list", token: VIEW }); ok(s === 200, "Nur lesen: Liste erlaubt");
[s, d] = await A({ action: "save", token: VIEW, station: { id: "X1", name: "x", chargers: [] } }); ok(s === 403 && d.forbidden, "Nur lesen: Standort speichern verboten");
[s, d] = await A({ action: "save", token: DISPO, station: { id: "X1", name: "x", chargers: [] } }); ok(s === 403, "Disposition: Standort speichern verboten");
[s, d] = await A({ action: "users_list", token: DISPO }); ok(s === 403, "Disposition: Benutzerverwaltung verboten");
[s, d] = await A({ action: "update_ticket", token: VIEW, id: "x", status: "erledigt" }); ok(s === 403, "Nur lesen: Ticket ändern verboten");
[s, d] = await A({ action: "update_ticket", token: DISPO, id: "x", status: "erledigt" }); ok(s !== 403, "Disposition: Ticket ändern erlaubt");
[s, d] = await A({ action: "set_password", token: DISPO, old: "x", new: "y" }); ok(s === 403, "Disposition: gemeinsames Passwort ändern verboten");

// ── Rollen in den anderen Funktionen ──
[s, d] = await P({ action: "p_overview", token: VIEW }); ok(s === 200, "Parken: Nur lesen sieht Übersicht");
[s, d] = await P({ action: "p_keys", token: VIEW, which: "partner" }); ok(s === 403, "Parken: Nur lesen erzeugt keine Schlüssel");
[s, d] = await P({ action: "p_keys", token: DISPO, which: "partner" }); ok(s === 403, "Parken: Disposition erzeugt keine Schlüssel");
[s, d] = await P({ action: "p_keys", token: ADM, which: "partner" }); ok(s === 200 && /^hcp_/.test(d.key || ""), "Parken: Administrator erzeugt Schlüssel");
[s, d] = await M({ action: "m_jobs", token: VIEW }); ok(s === 200, "Börse: Nur lesen sieht Aufträge");
[s, d] = await M({ action: "m_job_save", token: VIEW, job: { title: "x" } }); ok(s === 403, "Börse: Nur lesen legt keine Aufträge an");
[s, d] = await M({ action: "m_job_save", token: DISPO, job: { title: "Dispo-Auftrag" } }); ok(s === 200 && tables.charge_market_jobs.at(-1)?.tenant_id === "t2", "Börse: Disposition legt Auftrag an");
[s, d] = await M({ action: "m_provider_link", token: DISPO, email: "x@y.de", status: "favorit" }); ok(s === 403, "Börse: Disposition verwaltet keine Betriebe");
[s, d] = await F({ action: "staff_list", token: VIEW }); ok(s === 200, "Service: Nur lesen sieht Mitarbeiter");
[s, d] = await F({ action: "staff_save", token: DISPO, staff: { name: "x", role: "technik", pin: "4321" } }); ok(s === 403, "Service: Disposition vergibt keine PINs");

// ── Benutzer einladen ──
mails.length = 0;
[s, d] = await A({ action: "user_save", token: ADM, user: { email: "Neu@T2.example", name: "Neu", role: "dispo" } });
const neu = tables.charge_admin_users.find((u) => u.email === "neu@t2.example");
ok(s === 200 && neu?.tenant_id === "t2" && !neu.pw_hash && !!neu.invite_hash, "Admin lädt neuen Benutzer ein (E-Mail klein gespeichert, noch ohne Passwort)");
ok(mails.length === 1 && mails[0].to === "neu@t2.example" && mails[0].html.includes("ZWEI STROM") && !!codeOf(mails[0].html), "Einladungs-Mail mit Marke und Link");
ok(neu?.invite_hash !== codeOf(mails[0].html), "gespeichert wird nur der Hash des Codes");
[s, d] = await A({ action: "user_save", token: ADM, user: { email: "chefin@t2.example", role: "viewer" } }); ok(s === 400, "doppelte E-Mail abgelehnt");
[s, d] = await A({ action: "pw_set", code: codeOf(mails[0].html), password: "kurz" }); ok(s === 400, "zu kurzes Passwort abgelehnt");
[s, d] = await A({ action: "pw_set", code: codeOf(mails[0].html), password: "neu-passwort-123" }); ok(s === 200 && d.tenant === "t2" && !!d.token, "Passwort per Einladungslink festgelegt → angemeldet");
[s, d] = await A({ action: "pw_set", code: codeOf(mails[0].html), password: "noch-einmal-123" }); ok(s === 400, "Link nur einmal gültig");
[s, d] = await A({ action: "login", email: "neu@t2.example", password: "neu-passwort-123" }); ok(s === 200 && d.role === "dispo", "neuer Benutzer meldet sich an");
const NEU = d.token;

// ── Rolle ändern / sperren wirkt sofort ──
[s, d] = await A({ action: "user_save", token: ADM, user: { id: neu.id, name: "Neu", role: "viewer", active: true } });
[s, d] = await A({ action: "update_ticket", token: NEU, id: "x", status: "erledigt" }); ok(s === 403, "Rollenwechsel wirkt sofort (laufende Sitzung)");
[s, d] = await A({ action: "user_save", token: ADM, user: { id: neu.id, role: "viewer", active: false } });
[s, d] = await A({ action: "list", token: NEU }); ok(s === 401, "gesperrtes Konto: laufende Sitzung ungültig");
[s, d] = await P({ action: "p_overview", token: NEU }); ok(s === 401, "gesperrtes Konto auch in anderen Funktionen abgemeldet");
[s, d] = await A({ action: "login", email: "neu@t2.example", password: "neu-passwort-123" }); ok(s === 401, "gesperrtes Konto kann sich nicht anmelden");
[s, d] = await A({ action: "user_save", token: ADM, user: { id: U("a1"), role: "viewer", active: true } }); ok(s === 400, "eigene Admin-Rolle nicht selbst entziehen");
[s, d] = await A({ action: "user_delete", token: ADM, id: U("a1") }); ok(s === 400, "eigenes Konto nicht löschbar");

// ── Mandantentrennung bei Konten ──
[s, d] = await A({ action: "users_list", token: SHARED }); ok(s === 200 && d.users.length === 0, "hc sieht keine t2-Konten");
[s, d] = await A({ action: "user_save", token: SHARED, user: { id: U("b1"), role: "admin", active: true } }); ok(s === 404 && tables.charge_admin_users.find((u) => u.id === U("b1"))?.role === "viewer", "hc kann t2-Konto nicht ändern");
[s, d] = await A({ action: "user_delete", token: SHARED, id: U("b1") }); ok(s === 404, "hc kann t2-Konto nicht löschen");
[s, d] = await A({ action: "users_list", token: ADM }); ok(s === 200 && d.users.length === 4 && d.users.every((u: any) => !("pw_hash" in u) && !("invite_hash" in u)), "Benutzerliste ohne Passwort-/Code-Hashes");

// ── Passwort vergessen ──
mails.length = 0;
[s, d] = await A({ action: "pw_reset_request", email: "gibt-es-nicht@x.example" }); ok(s === 200 && d.ok && mails.length === 0, "unbekannte E-Mail: gleiche Antwort, keine Mail");
[s, d] = await A({ action: "pw_reset_request", email: "lesen@t2.example" }); ok(s === 200 && mails.length === 1 && !!codeOf(mails[0].html), "Reset-Mail mit Link");
[s, d] = await A({ action: "pw_set", code: codeOf(mails[0].html), password: "leser-neu-12345" });
[s, d] = await A({ action: "login", email: "lesen@t2.example", password: "leser-neu-12345" }); ok(s === 200, "Anmeldung mit neuem Passwort");
[s, d] = await A({ action: "me_password", token: d.token, old: "leser-neu-12345", new: "leser-drei-12345" }); ok(s === 200, "eigenes Passwort ändern (auch Nur lesen)");
