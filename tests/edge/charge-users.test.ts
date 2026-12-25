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
  { id: U("a1"), tenant_id: "t2", email: "chefin@t2.example", name: "Chefin", role: "admin", active: true, approval: "ok", pw_hash: await hashPassword("chefin-passwort-1") },
  { id: U("b1"), tenant_id: "t2", email: "lesen@t2.example", name: "Leser", role: "viewer", active: true, approval: "ok", pw_hash: await hashPassword("leser-passwort-1") },
  { id: U("d1"), tenant_id: "t2", email: "dispo@t2.example", name: "Dispo", role: "dispo", active: true, approval: "ok", pw_hash: await hashPassword("dispo-passwort-1") },
];
tables.charge_stations = [{ id: "T2-ST1", tenant_id: "t2", project_id: "P1", active: true, connectors: [], chargers: [] }];
for (const t of ["charge_support_incidents", "charge_support_sessions", "charge_support_events", "charge_support_mails", "charge_customers", "charge_park_sites", "charge_park_claims", "charge_park_checks", "charge_sessions", "charge_market_jobs", "charge_market_bids", "charge_market_changes", "charge_market_ratings", "charge_market_providers", "charge_tenant_providers", "charge_field_staff", "charge_field_defects", "charge_field_reports", "charge_checklists", "charge_field_appointments", "charge_inv_catalog"]) tables[t] ??= [];

Deno.env.set("RESEND_API_KEY", "test");
const mails: { to: string; html: string; subject: string }[] = [];
globalThis.fetch = (async (_u: any, init: any) => { try { const b = JSON.parse(init?.body || "{}"); if (b.to) mails.push({ to: [].concat(b.to).join(","), html: b.html || "", subject: b.subject || "" }); } catch { /* */ } return new Response("{}", { status: 200 }); }) as any;
let ipN = 0; // jede Anfrage von einer eigenen IP – die Ratenbegrenzung testet charge-admin.test.ts
const mk = (h: any) => async (body: any) => { const r = await h(new Request("http://x", { method: "POST", headers: { "x-forwarded-for": "10.0.0." + (++ipN % 250) }, body: JSON.stringify(body) })); return [r.status, await r.json().catch(() => ({}))] as [number, any]; };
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

// ── Selbst-Registrierung mit Bestätigung und Freigabe ──
const verifyOf = (html: string) => (html.match(/#verify=([0-9a-f]{48})/) || [])[1];
[s, d] = await A({ action: "signup_info", tenant: "t2" }); ok(s === 200 && d.enabled === false, "Registrierung standardmäßig aus");
[s, d] = await A({ action: "register", tenant: "t2", email: "max@extern.example", name: "Max", password: "max-passwort-12" }); ok(s === 400, "ausgeschaltet → Registrierung abgelehnt");
[s, d] = await A({ action: "signup_save", token: DISPO, enabled: true }); ok(s === 403, "nur Administratoren schalten die Registrierung ein");
[s, d] = await A({ action: "signup_save", token: ADM, enabled: true, domains: "gmail.com" }); ok(s === 400, "Freemail-Domain nicht als Firmen-Domain erlaubt");
[s, d] = await A({ action: "signup_save", token: ADM, enabled: true, domains: "t2.example, @zwei-strom.example" });
ok(s === 200 && d.enabled && d.domains.join() === "t2.example,zwei-strom.example" && d.link.endsWith("#join=t2"), "Registrierung an, Firmen-Domains und Link");
[s, d] = await A({ action: "signup_save", token: SHARED, enabled: true, domains: "t2.example" }); ok(s === 400, "Domain eines anderen Betreibers nicht übernehmbar");
[s, d] = await A({ action: "signup_info", tenant: "t2" }); ok(s === 200 && d.enabled && d.name === "ZWEI STROM", "Registrierungsseite zeigt Betreiber");

// Fremde Adresse über den Link → Bestätigung, dann Freigabe durch Admin
mails.length = 0;
[s, d] = await A({ action: "register", tenant: "t2", email: "Max@Extern.example", name: "Max", password: "max-passwort-12", note: "Neuer Disponent" });
const max = tables.charge_admin_users.find((u) => u.email === "max@extern.example");
ok(s === 200 && max?.approval === "pending" && max.tenant_id === "t2" && max.role === "viewer" && !max.email_verified_at, "Registrierung angelegt: wartet, Rolle Nur lesen, unbestätigt");
ok(mails.length === 1 && mails[0].to === "max@extern.example" && !!verifyOf(mails[0].html), "Bestätigungsmail mit Link");
[s, d] = await A({ action: "login", email: "max@extern.example", password: "max-passwort-12" }); ok(s === 403 && d.pending && /bestätigen/.test(d.error), "vor Bestätigung keine Anmeldung");
[s, d] = await A({ action: "pw_set", code: verifyOf(mails[0].html), password: "anderes-pw-123" }); ok(s === 400, "Bestätigungscode taugt nicht zum Passwort-Setzen");
const vcode = verifyOf(mails[0].html); mails.length = 0;
[s, d] = await A({ action: "verify_email", code: vcode }); ok(s === 200 && d.approved === false && !d.token, "E-Mail bestätigt → wartet auf Freigabe (kein Token)");
ok(mails.some((m) => m.to === "chefin@t2.example" && /Zugangsanfrage/.test(m.subject)), "Admins von t2 bekommen die Anfrage");
ok(!mails.some((m) => m.to.includes("hc")), "keine Mail an andere Betreiber");
[s, d] = await A({ action: "verify_email", code: vcode }); ok(s === 400, "Bestätigungslink nur einmal");
[s, d] = await A({ action: "login", email: "max@extern.example", password: "max-passwort-12" }); ok(s === 403 && /Freigabe/.test(d.error), "nach Bestätigung: wartet auf Freigabe");
[s, d] = await A({ action: "users_list", token: ADM }); const req = d.users.find((u: any) => u.email === "max@extern.example");
ok(req?.approval === "pending" && req.email_verified && req.signup_note === "Neuer Disponent", "Admin sieht offene Anfrage mit Nachricht");
[s, d] = await A({ action: "user_approve", token: DISPO, id: max.id, approve: true, role: "dispo" }); ok(s === 403, "Disposition kann nicht freigeben");
[s, d] = await A({ action: "user_approve", token: SHARED, id: max.id, approve: true, role: "dispo" }); ok(s === 404, "anderer Betreiber kann nicht freigeben");
mails.length = 0;
[s, d] = await A({ action: "user_approve", token: ADM, id: max.id, approve: true, role: "dispo" });
ok(s === 200 && max.approval === "ok" && max.role === "dispo" && mails.some((m) => m.to === "max@extern.example" && /freigegeben/.test(m.subject)), "Admin gibt mit Rolle frei, Nutzer bekommt Mail");
[s, d] = await A({ action: "login", email: "max@extern.example", password: "max-passwort-12" }); ok(s === 200 && d.role === "dispo" && d.tenant === "t2", "freigegebener Nutzer meldet sich an");

// Firmen-Domain → nach Bestätigung automatisch „Nur lesen“
mails.length = 0;
[s, d] = await A({ action: "register", email: "lena@zwei-strom.example", name: "Lena", password: "lena-passwort-12" });
ok(s === 200 && tables.charge_admin_users.find((u) => u.email === "lena@zwei-strom.example")?.tenant_id === "t2", "ohne Link: Betreiber über Firmen-Domain gefunden");
[s, d] = await A({ action: "verify_email", code: verifyOf(mails[0].html) }); ok(s === 200 && d.approved && d.role === "viewer" && !!d.token, "Firmen-Domain: nach Bestätigung sofort frei (Nur lesen) und angemeldet");
[s, d] = await A({ action: "list", token: d.token }); ok(s === 200, "Firmen-Domain-Nutzer darf lesen");

// Ablehnen, Missbrauch
mails.length = 0;
[s, d] = await A({ action: "register", tenant: "t2", email: "eve@extern.example", name: "Eve", password: "eve-passwort-123" });
await A({ action: "verify_email", code: verifyOf(mails[0].html) });
const eve = tables.charge_admin_users.find((u) => u.email === "eve@extern.example");
[s, d] = await A({ action: "user_approve", token: ADM, id: eve.id, approve: false });
ok(s === 200 && !tables.charge_admin_users.some((u) => u.email === "eve@extern.example"), "Ablehnen entfernt die Anfrage");
[s, d] = await A({ action: "register", email: "fremd@unbekannt.example", name: "X", password: "x-passwort-1234" }); ok(s === 400, "ohne Link und ohne passende Domain → keine Registrierung");
mails.length = 0;
const before = tables.charge_admin_users.find((u) => u.email === "chefin@t2.example")!.pw_hash;
[s, d] = await A({ action: "register", tenant: "t2", email: "chefin@t2.example", name: "Angreifer", password: "uebernahme-123" });
ok(s === 200 && tables.charge_admin_users.find((u) => u.email === "chefin@t2.example")!.pw_hash === before, "bestehendes Konto: gleiche Antwort, Passwort unverändert");
ok(mails.length === 1 && mails[0].to === "chefin@t2.example" && /bereits/.test(mails[0].html), "Kontoinhaberin wird informiert");
