#!/usr/bin/env node
/**
 * Health-Check für die PCN-Plattform
 *
 * Prüft mit echten Schreibvorgängen, ob alle Operationen funktionieren,
 * die die App braucht — und räumt hinterher auf.
 *
 * WICHTIG: Das Repo ist öffentlich, die Logs sind für jeden lesbar.
 * Deshalb werden NIEMALS Inhalte ausgegeben — nur "funktioniert / kaputt".
 * Keine Namen, keine E-Mails, keine Kennzeichen, keine IDs.
 */

const SB_URL = process.env.SB_URL;
const SB_KEY = process.env.SB_KEY;
const H = {
  apikey: SB_KEY,
  Authorization: "Bearer " + SB_KEY,
  "Content-Type": "application/json",
};

let failed = 0, passed = 0;
const results = [];

function ok(label) { passed++; results.push(`✓ ${label}`); }
function bad(label, err) {
  failed++;
  // Fehlercode übersetzen, aber keine Daten ausgeben
  const s = typeof err === "string" ? err : JSON.stringify(err || "");
  let hint = "unbekannter Fehler";
  if (s.includes("PGRST204")) hint = "Spalte fehlt in der DB";
  else if (s.includes("42501") || /policy/i.test(s)) hint = "RLS-Policy blockiert";
  else if (s.includes("42710")) hint = "Policy existiert bereits";
  else if (s.includes("22P02")) hint = "ungültiges Format (UUID?)";
  else if (s.includes("23502")) hint = "Pflichtfeld fehlt";
  else if (s.includes("23503")) hint = "Fremdschlüssel-Verletzung";
  else if (s.includes("23505")) hint = "Datensatz existiert bereits";
  else if (/fetch failed|ENOTFOUND|ECONNREFUSED|network|timeout/i.test(s)) hint = "Datenbank nicht erreichbar (Netzwerk/DNS)";
  else if (s.includes("401") || /JWT|apikey/i.test(s)) hint = "Zugangsdaten falsch — Secrets prüfen";
  else if (s.includes("404")) hint = "Tabelle nicht gefunden";
  else if (s.includes("PGRST")) hint = "PostgREST-Fehler " + (s.match(/PGRST\d+/) || [""])[0];
  else if (s) hint = s.slice(0, 60);   // Rest: Rohtext gekürzt, statt "unbekannt"
  results.push(`✗ ${label} — ${hint}`);
}

async function q(path, opts = {}) {
  try {
    const r = await fetch(`${SB_URL}/rest/v1/${path}`, { ...opts, headers: H });
    if (!r.ok) {
      const t = await r.text().catch(() => "");
      return { error: t || `HTTP ${r.status}` };
    }
    if (r.status === 204) return { data: null };
    return { data: await r.json().catch(() => null) };
  } catch (e) {
    return { error: e.message };
  }
}

async function fn(name, body) {
  try {
    const r = await fetch(`${SB_URL}/functions/v1/${name}`, { method: "POST", headers: H, body: JSON.stringify(body) });
    const d = await r.json().catch(() => ({}));
    return r.ok ? { data: d } : { error: d.error || `HTTP ${r.status}`, status: r.status };
  } catch (e) { return { error: e.message }; }
}

async function chatEndToEnd() {
  const stamp = Date.now();
  const key = () => Array.from(crypto.getRandomValues(new Uint8Array(32))).map((b) => b.toString(16).padStart(2, "0")).join("");
  const mk = (n) => fn("pcn-secure", { action: "guestContact", name: "Healthcheck", email: `healthcheck-chat${n}-${stamp}@qar.invalid`, deviceKey: key(), contactAccepted: true });
  const a = await mk(1), b = await mk(2), c = await mk(3);
  const ids = [a, b, c].map((x) => x.data?.user?.id).filter(Boolean);
  if (ids.length < 3) { bad("Chat E2E: Gast-Sitzung (guestContact)", a.error || b.error || c.error); }
  else {
    ok("Chat E2E: Gast-Sitzung (guestContact)");
    let tid = null;
    try {
      const t = await fn("pcn-data", { action: "chatCreate", st: a.data.st, participants: [ids[0], ids[1]], vehicleName: "Healthcheck" });
      tid = t.data?.thread?.id;
      tid ? ok("Chat E2E: Chat anlegen") : bad("Chat E2E: Chat anlegen", t.error);
      if (tid) {
        const m = await fn("pcn-data", { action: "chatSend", st: a.data.st, threadId: tid, text: "Healthcheck" });
        m.data?.message ? ok("Chat E2E: Nachricht senden") : bad("Chat E2E: Nachricht senden", m.error);
        const l = await fn("pcn-data", { action: "chatList", st: b.data.st });
        (l.data?.threads || []).some((x) => x.id === tid && x.messages.some((y) => y.text === "Healthcheck"))
          ? ok("Chat E2E: Empfänger liest Nachricht") : bad("Chat E2E: Empfänger liest Nachricht", l.error || "nicht gefunden");
        const r = await fn("pcn-data", { action: "chatMarkRead", st: b.data.st, threadId: tid });
        r.data?.ok ? ok("Chat E2E: als gelesen markieren") : bad("Chat E2E: als gelesen markieren", r.error);
        const x = await fn("pcn-data", { action: "chatSend", st: c.data.st, threadId: tid, text: "fremd" });
        x.status === 403 ? ok("Chat E2E: Fremder kann nicht schreiben") : bad("Chat E2E: Fremder kann nicht schreiben", x.error || "wurde zugelassen");
        const g = await fn("pcn-data", { action: "chatGet", st: c.data.st, threadId: tid });
        g.data && g.data.thread === null ? ok("Chat E2E: Fremder kann nicht lesen") : bad("Chat E2E: Fremder kann nicht lesen", g.error || "lesbar");
        const n = await fn("pcn-data", { action: "chatList", st: "kaputt.token" });
        n.status === 401 ? ok("Chat E2E: ohne gültige Sitzung abgelehnt") : bad("Chat E2E: ohne gültige Sitzung abgelehnt", n.error || "zugelassen");
      }
    } finally {
      if (tid) {
        const d = await fn("pcn-data", { action: "chatDelete", st: a.data.st, threadId: tid });
        d.data?.ok ? ok("Chat E2E: Chat löschen") : bad("Chat E2E: Chat löschen", d.error);
      }
    }
  }
  // Test-Gäste löschen sich selbst (Zugangsdaten per Fremdschlüssel mit)
  for (const x of [a, b, c]) if (x.data?.st) await fn("pcn-secure", { action: "accountDelete", st: x.data.st }).catch(() => {});
}



// Entfernt Testdaten aus früheren, abgebrochenen Läufen
async function cleanupOldTestData() {
  // Testkonten löschen sich am Ende jedes Laufs selbst (accountDelete).
  // Übrig gebliebene Testfahrzeuge (Kennung HC…) hier entfernen.
  const old = await q("vehicles?id=like.HC*&select=id");
  for (const v of (old.data || [])) {
    await q(`vehicle_status?vehicle_id=eq.${v.id}`, { method: "DELETE" }).catch(() => {});
    await q(`vehicles?id=eq.${v.id}`, { method: "DELETE" }).catch(() => {});
  }
  if (old.data && old.data.length) results.push(`ℹ ${old.data.length} alte Testfahrzeuge aufgeräumt`);
}

(async () => {
  console.log("Health-Check gestartet\n");

  // ── 0. Verbindung überhaupt möglich? ──
  const ping = await q("events?select=id&limit=1");
  const pingErr = String(ping.error || "");
  if (ping.error) {
    // Proxy/Firewall blockiert (kein DB-Problem)
    if (/not in allowlist|egress|proxy/i.test(pingErr)) {
      console.log("✗ Zugriff durch Netzwerk-Proxy blockiert");
      console.log("\n::error::Der Runner darf supabase.co nicht erreichen.");
      process.exit(1);
    }
    if (/fetch failed|ENOTFOUND|ECONNREFUSED|timeout/i.test(pingErr)) {
      console.log("✗ Datenbank nicht erreichbar");
      console.log("\n::error::Keine Verbindung zu Supabase — SUPABASE_URL prüfen.");
      process.exit(1);
    }
    if (/401|JWT|apikey|Invalid API key/i.test(pingErr)) {
      console.log("✗ Zugangsdaten abgelehnt");
      console.log("\n::error::SUPABASE_ANON_KEY falsch oder abgelaufen.");
      process.exit(1);
    }
  }

  // Reste früherer Läufe entfernen (falls einer abgebrochen ist)
  await cleanupOldTestData();

  // ── 1. Lesen: sind alle Tabellen erreichbar? ──
  // Pflicht-Tabellen: ohne die läuft nichts
  for (const t of ["vehicles", "events", "participants"]) {
    const r = await q(`${t}?select=id&limit=1`);
    r.error ? bad(`Lesen: ${t}`, r.error) : ok(`Lesen: ${t}`);
  }
  // Optionale Tabellen: fehlen nur einzelne Funktionen, kein Totalausfall
  for (const [t, feature] of [["news", "Newsletter"], ["vehicle_status", "Live-Status"]]) {
    const r = await q(`${t}?select=*&limit=1`);
    if (!r.error) { ok(`Lesen: ${t}`); continue; }
    const s = String(r.error);
    if (/does not exist|PGRST205|42P01/.test(s)) {
      results.push(`⚠ Tabelle "${t}" fehlt — ${feature} funktioniert nicht`);
    } else {
      bad(`Lesen: ${t}`, r.error);
    }
  }

  // ── 1b. Schema-Abgleich: sind alle Migrations-Spalten wirklich angekommen? ──
  // Ein fehlgeschlagener INSERT weiter unten würde zwar auffallen, aber nicht
  // benennen WELCHE Migration fehlt. Diese Liste bildet jede bisherige
  // ALTER-TABLE-Migration ab — bei Erweiterung des Schemas hier ergänzen.
  const expectedColumns = {
    users: [
      "beitrag_bezahlt", "beitrag_datum",          // add_beitrag_column.sql
      "geburtstag",                                 // add_geburtstag_column.sql
      "consent_at", "consent_version", "consent_withdrawn_at", // add_consent_columns.sql
      "avatar", "city", "bio", "phone",              // add_user_columns.sql (pw_hash → user_credentials)
      "paused", "paused_at",                        // add_paused_column.sql
      "contact_consent_at", "contact_consent_version",
      "marketing_consent_at", "marketing_consent_version",
      "marketing_consent_withdrawn_at",             // add_guest_consent_columns.sql
      "guest_source",                                // add_guest_source_column.sql
    ],
  };
  for (const [table, cols] of Object.entries(expectedColumns)) {
    const r = await q(`${table}?select=${cols.join(",")}&limit=1`);
    if (!r.error) { ok(`Schema: ${table} (${cols.length} Migrations-Spalten)`); continue; }
    const s = String(r.error);
    const missing = s.match(/column "?([\w.]+)"? does not exist/i);
    if (missing) {
      bad(`Schema: ${table}`, `Spalte "${missing[1]}" fehlt — zugehörige Migration prüfen`);
    } else {
      bad(`Schema: ${table}`, s);
    }
  }

  // Geschützte Tabellen: dürfen mit dem öffentlichen Schlüssel NICHT lesbar
  // sein (Zugriff nur über die Edge Function pcn-secure).
  for (const t of ["logbook", "vehicle_documents", "user_credentials", "emergency_profiles", "crm_people", "crm_notes", "crm_followups", "crm_partners", "workshop_access", "wanted_ads", "threads", "messages", "message_reactions", "users", "vehicle_transfers", "vehicle_trips", "vehicle_trip_settings", "charge_tenants", "charge_stations", "charge_customers", "charge_tenant_providers", "charge_market_providers", "charge_park_claims", "charge_sessions", "charge_admin_users"]) {
    const r = await q(`${t}?select=*&limit=1`);
    r.error ? ok(`Gesperrt: ${t}`) : bad(`Gesperrt: ${t}`, "mit dem öffentlichen Schlüssel lesbar");
  }

  // ── Lade-Plattform: Betreiber-Dashboard (charge-admin) antwortet, ohne Zugangsdaten ──
  {
    const a = await fn("charge-admin", { action: "list" });
    a.status === 401 ? ok("Lade-Dashboard: ohne Anmeldung gesperrt") : bad("Lade-Dashboard: ohne Anmeldung gesperrt", a.error || "antwortet ohne Anmeldung");
    const l = await fn("charge-admin", { action: "login", password: "healthcheck-falsch-" + Date.now() });
    l.status === 401 && /Passwort/.test(l.error || "") ? ok("Lade-Dashboard: Anmeldung prüft Passwort") : bad("Lade-Dashboard: Anmeldung prüft Passwort", l.error || "unerwartete Antwort");
  }
  // ── Lade-Plattform: Kunden-App (charge-support) – Station wie beim QR-Scan abrufen ──
  {
    const st = await fn("charge-support", { action: "station", station: "DE-TST-E0001" });
    st.data?.station?.id === "DE-TST-E0001" && Array.isArray(st.data.station.connectors) ? ok("Kunden-App: Teststation abrufbar") : bad("Kunden-App: Teststation abrufbar", st.error || "keine Station");
    const no = await fn("charge-support", { action: "station", station: "XX-UNBEKANNT-1" });
    no.data && no.data.station === null ? ok("Kunden-App: unbekannte Station → keine Daten") : bad("Kunden-App: unbekannte Station → keine Daten", no.error || "unerwartete Antwort");
  }
  // ── Lade-Plattform: Service-App (charge-field) ──
  {
    const a = await fn("charge-field", { action: "staff_list" });
    a.status === 401 ? ok("Service-App: Verwaltung ohne Anmeldung gesperrt") : bad("Service-App: Verwaltung ohne Anmeldung gesperrt", a.error || "antwortet ohne Anmeldung");
    const l = await fn("charge-field", { action: "login", pin: "00000000", station: "DE-TST-E0001" });
    l.status === 401 && /PIN/.test(l.error || "") ? ok("Service-App: PIN-Anmeldung prüft PIN") : bad("Service-App: PIN-Anmeldung prüft PIN", l.error || "unerwartete Antwort");
    const br = await fn("charge-field", { action: "brand", station: "DE-TST-E0001" });
    br.data && br.data.brand && /^#[0-9a-f]{6}$/i.test(br.data.brand.color || "") && br.data.brand.name ? ok("Service-App: Marke des Betreibers abrufbar") : bad("Service-App: Marke des Betreibers abrufbar", br.error || "unerwartete Antwort");
  }
  // ── Lade-Plattform: Auftragsbörse (charge-market) ──
  {
    const j = await fn("charge-market", { action: "jobs" });
    j.data && Array.isArray(j.data.jobs) && j.data.registered === false ? ok("Auftragsbörse: öffentliche Liste abrufbar") : bad("Auftragsbörse: öffentliche Liste abrufbar", j.error || "unerwartete Antwort");
    const m = await fn("charge-market", { action: "m_jobs" });
    m.status === 401 ? ok("Auftragsbörse: Verwaltung ohne Anmeldung gesperrt") : bad("Auftragsbörse: Verwaltung ohne Anmeldung gesperrt", m.error || "antwortet ohne Anmeldung");
    const p = await fn("charge-market", { action: "my" });
    p.status === 401 ? ok("Auftragsbörse: Betriebsbereich ohne Anmeldung gesperrt") : bad("Auftragsbörse: Betriebsbereich ohne Anmeldung gesperrt", p.error || "antwortet ohne Anmeldung");
  }
  // ── Lade-Plattform: Parken (charge-park) und Simulation (charge-sim) ──
  {
    const s = await fn("charge-park", { action: "site", station: "DE-TST-E0001" });
    s.data && typeof s.data.enabled === "boolean" ? ok("Parken: Standort-Auskunft abrufbar") : bad("Parken: Standort-Auskunft abrufbar", s.error || "unerwartete Antwort");
    const c = await fn("charge-park", { action: "check", plate: "B-AB 1234" });
    c.status === 401 ? ok("Parken: Kennzeichen-Prüfung nur mit Partner-Schlüssel") : bad("Parken: Kennzeichen-Prüfung nur mit Partner-Schlüssel", c.error || "antwortet ohne Schlüssel");
    const o = await fn("charge-park", { action: "p_overview" });
    o.status === 401 ? ok("Parken: Verwaltung ohne Anmeldung gesperrt") : bad("Parken: Verwaltung ohne Anmeldung gesperrt", o.error || "antwortet ohne Anmeldung");
    const m = await fn("charge-sim", { action: "catalog" });
    m.status === 401 ? ok("Simulation: ohne Anmeldung gesperrt") : bad("Simulation: ohne Anmeldung gesperrt", m.error || "antwortet ohne Anmeldung");
  }
  // ── Lade-Plattform: Benutzerkonten im Dashboard ──
  {
    const l = await fn("charge-admin", { action: "login", email: "healthcheck@qar.invalid", password: "falsch-falsch-falsch" });
    l.status === 401 ? ok("Dashboard: Anmeldung per E-Mail prüft Zugangsdaten") : bad("Dashboard: Anmeldung per E-Mail prüft Zugangsdaten", l.error || "unerwartete Antwort");
    const r = await fn("charge-admin", { action: "pw_reset_request", email: "healthcheck@qar.invalid" });
    r.data && r.data.ok === true ? ok("Dashboard: „Passwort vergessen“ antwortet neutral") : bad("Dashboard: „Passwort vergessen“ antwortet neutral", r.error || "unerwartete Antwort");
    const p = await fn("charge-admin", { action: "pw_set", code: "0".repeat(48), password: "irgendwas-langes" });
    p.status === 400 ? ok("Dashboard: ungültiger Einladungslink abgelehnt") : bad("Dashboard: ungültiger Einladungslink abgelehnt", p.error || "unerwartete Antwort");
    const v = await fn("charge-admin", { action: "verify_email", code: "0".repeat(48) });
    v.status === 400 ? ok("Dashboard: ungültiger Bestätigungslink abgelehnt") : bad("Dashboard: ungültiger Bestätigungslink abgelehnt", v.error || "unerwartete Antwort");
    const g = await fn("charge-admin", { action: "register", email: "healthcheck@qar.invalid", name: "Health Check", password: "irgendwas-langes" });
    g.status === 400 ? ok("Dashboard: Registrierung ohne Freischaltung abgelehnt") : bad("Dashboard: Registrierung ohne Freischaltung abgelehnt", g.error || "unerwartete Antwort");
    const pf = await fn("charge-admin", { action: "pf_tenants" });
    pf.status === 401 ? ok("Plattform-Verwaltung: ohne Anmeldung gesperrt") : bad("Plattform-Verwaltung: ohne Anmeldung gesperrt", pf.error || "antwortet ohne Anmeldung");
    const os = await fn("charge-admin", { action: "operator_signup", company: "Health Check", name: "HC", email: "healthcheck@qar.invalid", password: "kurz" });
    os.status === 400 ? ok("Betreiber-Registrierung prüft Eingaben") : bad("Betreiber-Registrierung prüft Eingaben", os.error || "unerwartete Antwort");
  }

  // ── 2. Schreibtest an einem Wegwerf-Datensatz ──
  // Kein echter Nutzer wird angefasst.
  const testId = "HC" + Date.now().toString(36).toUpperCase();
  const testMail = `healthcheck-${Date.now()}@qar.invalid`;

  // Testkonto über die Server-Funktion (users ist für anon gesperrt)
  const hcKey = Array.from(crypto.getRandomValues(new Uint8Array(32))).map((x) => x.toString(16).padStart(2, "0")).join("");
  const uIns = await fn("pcn-secure", { action: "guestContact", name: "Health Check", email: testMail, deviceKey: hcKey, contactAccepted: true });
  const uid = uIns.data?.user?.id || null;
  const hcSt = uIns.data?.st || null;
  uid ? ok("Testkonto anlegen (pcn-secure)") : bad("Testkonto anlegen (pcn-secure)", uIns.error);

  if (uid) {
    // Profil ändern — nur über pcn-secure, nur erlaubte Felder
    const uUpd = await fn("pcn-secure", { action: "profileUpdate", st: hcSt, patch: { city: "Testort" } });
    uUpd.data?.user?.city === "Testort" ? ok("Profil speichern (profileUpdate)") : bad("Profil speichern (profileUpdate)", uUpd.error || "nicht übernommen");
    const uRole = await fn("pcn-secure", { action: "profileUpdate", st: hcSt, patch: { role: "member", is_admin: true } });
    uRole.status === 400 ? ok("Rolle/Admin-Recht nicht selbst änderbar") : bad("Rolle/Admin-Recht nicht selbst änderbar", uRole.error || "angenommen");
    const uGet = await fn("pcn-secure", { action: "profileGet", st: hcSt });
    uGet.data?.user?.role === "guest" && !uGet.data.user.is_admin ? ok("Profil lesen (profileGet)") : bad("Profil lesen (profileGet)", uGet.error || "falsche Daten");

    // Fahrzeug anlegen
    const vIns = await q("vehicles", {
      method: "POST",
      body: JSON.stringify({
        id: testId, qar_id: "QAR-" + testId.slice(-8).padStart(8, "0"),
        user_id: uid, hersteller: "Healthcheck", modell: "Test",
        images: [], phone: null, privacy: {},
        created_at: new Date().toISOString(), updated_at: new Date().toISOString(),
      }),
    });
    vIns.error ? bad("Fahrzeug anlegen (vehicles INSERT)", vIns.error) : ok("Fahrzeug anlegen (vehicles INSERT)");

    if (!vIns.error) {
      // Logbuch: nur noch über pcn-secure (oben als "Gesperrt" geprüft)

      // Live-Status
      const sIns = await q("vehicle_status", {
        method: "POST",
        body: JSON.stringify({
          vehicle_id: testId, text: "Healthcheck", icon: "🔧",
          expires_at: new Date(Date.now() + 60000).toISOString(),
          set_at: new Date().toISOString(),
        }),
      });
      sIns.error ? bad("Live-Status setzen (vehicle_status)", sIns.error) : ok("Live-Status setzen (vehicle_status)");
      if (!sIns.error) await q(`vehicle_status?vehicle_id=eq.${testId}`, { method: "DELETE" });

      // Löschen + verifizieren (RLS blockiert still mit 204!)
      await q(`vehicles?id=eq.${testId}`, { method: "DELETE" });
      const gone = await q(`vehicles?id=eq.${testId}&select=id`);
      (gone.data && gone.data.length)
        ? bad("Fahrzeug löschen (vehicles DELETE)", "42501 Löschung wirkungslos")
        : ok("Fahrzeug löschen (vehicles DELETE)");
    }

    // Chats (threads/messages) laufen nur noch über pcn-data — oben als "Gesperrt" geprüft

    // Aufräumen — muss immer laufen, auch wenn oben etwas fehlschlug
    await q(`vehicle_status?vehicle_id=eq.${testId}`, { method: "DELETE" }).catch(() => {});
    await q(`vehicles?id=eq.${testId}`, { method: "DELETE" }).catch(() => {});
    const del = await fn("pcn-secure", { action: "accountDelete", st: hcSt });
    del.data?.ok ? ok("Testkonto löschen (accountDelete)") : bad("Testkonto löschen (accountDelete)", del.error);
  }

  // ── 2b. Chat Ende-zu-Ende über die Server-Funktionen ──
  // Zwei Test-Gäste (pcn-secure → guestContact) schreiben sich über pcn-data:
  // anlegen, senden, lesen, Fremdzugriff, löschen. Prüft den echten Live-Weg
  // inkl. Sitzungs-Token. Danach werden die Test-Gäste wieder entfernt.
  await chatEndToEnd();

  // ── 3. Sicherheit: liegt ein echter service_role-Key im Client? ──
  //
  // Naive Textsuche nach "service_role" liefert Fehlalarme: die Admin-Console
  // prüft selbst den Key-Typ und erwähnt das Wort im Code. Stattdessen suchen
  // wir echte JWTs und dekodieren sie.
  try {
    const admin = await fetch("https://qar.gallery/pcn/admin.html").then(r => r.text());
    // JWT-Muster: drei base64-Blöcke, durch Punkte getrennt
    const jwts = admin.match(/eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g) || [];
    // Auch base64-verschleierte JWTs finden (atob("eyJ...") )
    const encoded = admin.match(/atob\("([A-Za-z0-9+/=]{40,})"\)/g) || [];
    for (const e of encoded) {
      const b64 = e.match(/"([^"]+)"/)?.[1];
      if (!b64) continue;
      try { jwts.push(Buffer.from(b64, "base64").toString("utf8")); } catch (_) {}
    }

    let found = null;
    for (const j of jwts) {
      const parts = j.split(".");
      if (parts.length !== 3) continue;
      try {
        const payload = JSON.parse(Buffer.from(parts[1] + "==", "base64").toString("utf8"));
        if (payload.role === "service_role") { found = payload; break; }
      } catch (_) {}
    }

    if (found) {
      bad("Sicherheit: echter service_role-Key im Browser",
          "42501 Umgeht alle Regeln — jeder kann alle Daten lesen und löschen");
    } else {
      ok("Sicherheit: kein erhöhter Schlüssel im Client");
    }
  } catch (e) {
    results.push("⚠ admin.html nicht prüfbar: " + String(e.message).slice(0, 40));
  }

  // ── 4. Datenbestand (nur Zahlen, keine Inhalte) ──
  const counts = {};
  for (const t of ["vehicles", "events"]) {
    const r = await fetch(`${SB_URL}/rest/v1/${t}?select=id`, {
      headers: { ...H, Prefer: "count=exact", Range: "0-0" },
    });
    counts[t] = (r.headers.get("content-range") || "").split("/")[1] || "?";
  }

  // ── Ausgabe ──
  console.log(results.join("\n"));
  console.log(`\nBestand: ${counts.vehicles} Fahrzeuge · ${counts.events} Events`);
  console.log(`\n${passed} von ${passed + failed} Prüfungen bestanden`);

  if (failed) {
    console.log("\n::error::Health-Check fehlgeschlagen — siehe Liste oben");
    process.exit(1);
  }
  console.log("Alles in Ordnung ✓");
})();
