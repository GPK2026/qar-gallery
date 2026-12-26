// UI-Tests mit Playwright. Startet einen eigenen kleinen Webserver auf dem
// Repo-Ordner und simuliert alle Supabase-Antworten — es wird nie gegen die
// echte Datenbank getestet. React kommt aus node_modules (kein CDN nötig).
//
//   1. Rundgang Demo-Modus (Handy + Desktop): alle Tabs, Fahrzeugakte, Gesuche
//   2. Chat im echten Modus: läuft nur über pcn-data, keine Tabellenzugriffe
//   3. Admin-Konsole: lädt alles über pcn-data → adminRest
//   4. Lade-Plattform: Kunden-App, Service-App, Auftragsbörse, Dashboard laden fehlerfrei
//
// Aufruf: node tests/ui/run.js   (Screenshots bei Fehlern in tests/ui/out/)
const http = require("http");
const fs = require("fs");
const path = require("path");
const { chromium } = require("playwright");

const ROOT = path.resolve(__dirname, "../..");
const NM = path.resolve(__dirname, "../node_modules");
const OUT = path.join(__dirname, "out");
const TYPES = { ".html": "text/html", ".js": "application/javascript", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml", ".css": "text/css" };

let failed = 0, passed = 0;
const ok = (cond, label) => { cond ? passed++ : failed++; console.log(`${cond ? "✓" : "✗"} ${label}`); };

function serve() {
  return new Promise((resolve) => {
    const srv = http.createServer((req, res) => {
      const p = decodeURIComponent(req.url.split("?")[0]);
      let file = path.join(ROOT, p.endsWith("/") ? p + "index.html" : p);
      if (!file.startsWith(ROOT) || !fs.existsSync(file)) { res.writeHead(404); return res.end(); }
      // pcn_config.js ist nicht im Repo — Test-Konfiguration ausliefern
      res.writeHead(200, { "Content-Type": TYPES[path.extname(file)] || "application/octet-stream" });
      fs.createReadStream(file).pipe(res);
    });
    srv.listen(0, () => resolve(srv));
  });
}

async function basePage(browser, viewport) {
  const p = await browser.newPage({ viewport });
  const errs = [];
  p.on("pageerror", (e) => errs.push(String(e).slice(0, 200)));
  // Reihenfolge: zuletzt registrierte Route gewinnt
  await p.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, (r) => r.fulfill({ status: 200, contentType: "text/plain", body: "" }));
  await p.route(/unpkg\.com\/react@18/, (r) => r.fulfill({ path: NM + "/react/umd/react.production.min.js", contentType: "application/javascript" }));
  await p.route(/unpkg\.com\/react-dom@18/, (r) => r.fulfill({ path: NM + "/react-dom/umd/react-dom.production.min.js", contentType: "application/javascript" }));
  await p.route(/\/pcn\/pcn_config\.js/, (r) => r.fulfill({ contentType: "application/javascript",
    body: 'window.PCN_CONFIG={supabaseUrl:"https://test.supabase.co",supabaseKey:"test-anon-key",backend:"supabase"};' }));
  return { p, errs };
}

const closeDemoBanner = (p) => p.evaluate(() => {
  const t = [...document.querySelectorAll("div")].find((d) => d.textContent.includes("Demo-Modus aktiv") && d.querySelector("button") && d.textContent.length < 400);
  const btn = t && [...t.querySelectorAll("button")].find((x) => /[×✕]/.test(x.textContent)); if (btn) btn.click();
});

async function demoTour(browser, base, vp, name) {
  const { p, errs } = await basePage(browser, vp);
  await p.route(/supabase\.co/, (r) => r.fulfill({ status: 200, contentType: "application/json", body: "[]" }));
  const day = (o) => { const d = new Date(); d.setDate(d.getDate() + o); return d.toISOString().slice(0, 10); };
  await p.route(/supabase\.co\/rest\/v1\/events/, (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify([
    { id: "ev_past", name: "Testfahrt Vergangen", date: day(-20), location: "A", category: "Ausfahrt", max_participants: 30 },
    { id: "ev_future", name: "Testfahrt Zukunft", date: day(10), location: "B", category: "Track", max_participants: 30 }]) }));
  await p.goto(base + "/pcn/", { waitUntil: "domcontentloaded" });
  await p.waitForSelector("text=Demo ansehen", { timeout: 20000 });
  await p.click("text=Demo ansehen");
  await p.waitForTimeout(5000);
  await closeDemoBanner(p);
  let tabs = 0;
  for (const t of ["Start", "Events", "Community", "Chats", "Profil"]) {
    const l = p.getByText(t, { exact: true }).last();
    if (await l.count()) { await l.click({ timeout: 5000 }).then(() => tabs++).catch(() => {}); await p.waitForTimeout(900); }
  }
  ok(tabs === 5, `${name}: alle 5 Tabs erreichbar (${tabs}/5)`);
  // Events: nur heute/Zukunft, Vergangene ausgegraut hinter einem Knopf
  await p.getByText("Events", { exact: true }).last().click(); await p.waitForTimeout(800);
  await p.getByText("☰ Liste").click().catch(() => {}); await p.waitForTimeout(500);
  const evTxt = await p.evaluate(() => document.body.innerText);
  ok(evTxt.includes("Testfahrt Zukunft") && !evTxt.includes("Testfahrt Vergangen"), `${name}: Event-Liste zeigt nur kommende Events`);
  await p.locator("text=Vergangene Veranstaltungen anzeigen").click().catch(() => {}); await p.waitForTimeout(500);
  ok(await p.locator("text=Testfahrt Vergangen >> visible=true").count() > 0 && await p.locator("text=Vorbei >> visible=true").count() > 0, `${name}: vergangene Events separat, als „Vorbei“`);
  await p.locator("text=Zurück zu kommenden Veranstaltungen").click().catch(() => {}); await p.waitForTimeout(300);
  // Gesuche in der Community
  await p.getByText("Community", { exact: true }).last().click();
  await p.waitForTimeout(900);
  ok(await p.locator("text=🔎 Gesuche >> visible=true").count() > 0, `${name}: Gesuche-Bereich in der Community`);
  // Fahrzeugakte mit allen Abschnitten
  await p.getByText("Start", { exact: true }).last().click(); await p.waitForTimeout(900);
  const card = p.locator(".veh-card >> visible=true").first();
  if (await card.count()) await card.click(); else await p.locator("text=911 >> visible=true").first().click().catch(() => {});
  await p.waitForTimeout(1500);
  let opened = 0;
  const sections = ["Notfall", "Verkaufsbörse", "Service & Dokumente", "Mängel", "Veranstaltungshistorie", "Versicherungen", "Gutachten"];
  for (const s of sections) {
    const l = p.locator(`text=${s} >> visible=true`).first();
    if (await l.count()) { await l.click({ timeout: 3000 }).then(() => opened++).catch(() => {}); await p.waitForTimeout(300); }
  }
  ok(opened === sections.length, `${name}: Fahrzeugakte, alle Abschnitte (${opened}/${sections.length})`);
  ok(await p.locator("text=Ich suche etwas für dieses Fahrzeug >> visible=true").count() > 0, `${name}: „Ich suche“ in der Verkaufsbörse der Akte`);
  // Fahrten (GPS-Kilometerzähler)
  const fahrten = p.locator("text=Fahrten >> visible=true").first();
  if (await fahrten.count()) { await fahrten.click().catch(() => {}); await p.waitForTimeout(500); }
  ok(await p.locator("text=Ausfahrt Eifel >> visible=true").count() > 0, `${name}: Fahrten-Liste in der Akte`);
  ok(await p.locator("text=Kilometergrenze >> visible=true").count() > 0, `${name}: Kilometergrenze sichtbar`);
  await p.locator("text=Ausfahrt Eifel >> visible=true").first().click().catch(() => {});
  await p.waitForTimeout(600);
  ok(await p.locator("text=Fahrt löschen >> visible=true").count() > 0, `${name}: Fahrt-Detail öffnet`);
  await p.locator(".overlay >> visible=true").first().click({ position: { x: 5, y: 5 } }).catch(() => {});
  await p.waitForTimeout(400);
  await p.locator("text=GO — Fahrt starten >> visible=true").first().click().catch(() => {});
  await p.waitForTimeout(600);
  ok(await p.locator("text=Aktueller Kilometerstand (Tacho) >> visible=true").count() > 0, `${name}: GO öffnet den Fahrtenrecorder`);
  await p.locator("button:has-text('✕') >> visible=true").first().click().catch(() => {});
  await p.waitForTimeout(400);
  await p.locator("text=Tripmaster (Rallye) >> visible=true").first().click().catch(() => {});
  await p.waitForTimeout(600);
  ok(await p.locator("text=ZWISCHEN NULL >> visible=true").count() > 0 && await p.locator("text=Schnitt vorgeben >> visible=true").count() > 0 && await p.locator("text=Soll-km eingeben >> visible=true").count() > 0, `${name}: Tripmaster öffnet (Zähler, Schnitt, Soll-km)`);
  // Öffentliche Vorschau: "Nachricht senden" muss sichtbar sein (Standard AN)
  await p.locator("button:has-text('✕') >> visible=true").first().click().catch(() => {});
  await p.waitForTimeout(300);
  await p.locator("text=Beenden ohne Speichern >> visible=true").first().click().catch(() => {});
  await p.waitForTimeout(400);
  await p.locator("text=Vorschau öffentliche Akte >> visible=true").first().click().catch(() => {});
  await p.waitForTimeout(800);
  ok(await p.locator("text=Nachricht an Fahrer(in) senden >> visible=true").count() > 0, `${name}: öffentliche Akte zeigt „Nachricht senden“`);
  ok(errs.length === 0, `${name}: keine JS-Fehler${errs.length ? " — " + errs.slice(0, 3).join(" | ") : ""}`);
  if (failed) await p.screenshot({ path: path.join(OUT, `demo_${name}.png`) }).catch(() => {});
  await p.close();
}

async function chatReal(browser, base) {
  const U = "11111111-1111-4111-8111-111111111111", O = "22222222-2222-4222-8222-222222222222", T1 = "99999999-9999-4999-8999-999999999999";
  const { p, errs } = await basePage(browser, { width: 390, height: 844 });
  const rest = [], calls = [];
  const msgs = [{ id: "m1", from: O, text: "Hallo vom Halter", ts: "10:00", created_at: "2026-12-03T10:00:00Z", read: false, isSystem: false, payload: null }];
  await p.route(/supabase\.co\/rest\/v1\/(.*)/, async (r) => {
    const pth = r.request().url().split("/rest/v1/")[1];
    rest.push(r.request().method() + " " + pth.split("?")[0]);
    const body = pth.startsWith("users") ? [{ id: U, email: "test@pcn.de", name: "Test Mitglied", role: "member" }, { id: O, email: "o@pcn.de", name: "Olaf Halter", role: "member" }] : [];
    await r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
  });
  await p.route(/supabase\.co\/functions\/v1\/([a-z-]+)/, async (r) => {
    const fn = r.request().url().split("/functions/v1/")[1];
    const b = JSON.parse(r.request().postData() || "{}");
    calls.push(`${fn}:${b.action}:${b.st ? "st" : "-"}`);
    let res = {};
    if (fn === "pcn-data") {
      if (b.action === "chatList") res = { threads: [{ id: T1, participants: [U, O], vehicleId: null, vehicleName: "Porsche 911", messages: msgs }] };
      else if (b.action === "chatSend") { const m = { id: "m" + (msgs.length + 1), from: U, text: b.text, ts: "10:01", created_at: new Date().toISOString(), read: false, isSystem: false, payload: null }; msgs.push(m); res = { message: m }; }
      else if (b.action === "reactList") res = { reactions: [] };
      else res = { ok: true };
    } else if (fn === "pcn-secure" && b.action === "wantedList") res = { ads: [] };
    else if (fn === "pcn-secure" && b.action === "membersList") res = { members: [{ id: U, name: "Test Mitglied", isAdmin: false }, { id: O, name: "Olaf Halter", isAdmin: false }], pausedIds: [] };
    else if (fn === "pcn-secure" && b.action === "profileGet") res = { user: { id: U, email: "test@pcn.de", name: "Test Mitglied", role: "member", member_nr: "PCN-0001", welcome_seen: true } };
    await r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(res) });
  });
  await p.route(/supabase\.co\/realtime/, (r) => r.abort());
  await p.addInitScript(([U]) => localStorage.setItem("pcn_session", JSON.stringify({ id: U, email: "test@pcn.de", name: "Test Mitglied", role: "member", memberNr: "PCN-0001", st: "test-token", welcomeSeen: true })), [U]);
  await p.goto(base + "/pcn/", { waitUntil: "domcontentloaded" });
  await p.waitForTimeout(5000);
  await p.getByText("Chats", { exact: true }).last().click();
  await p.waitForTimeout(1200);
  await p.locator("text=Hallo vom Halter >> visible=true").first().click();
  await p.waitForTimeout(1200);
  const inp = p.locator('input[placeholder="Nachricht…"] >> visible=true');
  ok(await inp.count() > 0, "Chat: Unterhaltung geöffnet");
  if (await inp.count()) { await inp.fill("Antwort aus dem Test"); await inp.press("Enter"); await p.waitForTimeout(1200); }
  ok(await p.locator("text=Antwort aus dem Test >> visible=true").count() > 0, "Chat: gesendete Nachricht erscheint");
  ok(calls.includes("pcn-data:chatList:st") && calls.includes("pcn-data:chatSend:st"), "Chat: Lesen und Senden über pcn-data mit Sitzung");
  ok(calls.includes("pcn-secure:membersList:st"), "Mitgliedernamen über pcn-secure (ohne E-Mail/Telefon)");
  const direct = rest.filter((x) => /^(GET|POST|PATCH|DELETE) (threads|messages|message_reactions|wanted_ads|logbook|vehicle_documents|users|vehicle_transfers)$/.test(x));
  ok(direct.length === 0, `Chat: kein direkter Zugriff auf gesperrte Tabellen${direct.length ? " — " + direct.slice(0, 3).join(", ") : ""}`);
  ok(errs.length === 0, `Chat: keine JS-Fehler${errs.length ? " — " + errs.slice(0, 3).join(" | ") : ""}`);
  if (failed) await p.screenshot({ path: path.join(OUT, "chat.png") }).catch(() => {});
  await p.close();
}

async function adminConsole(browser, base) {
  const { p, errs } = await basePage(browser, { width: 1440, height: 900 });
  const rest = [], paths = [];
  await p.route(/supabase\.co\/rest\/v1\/(.*)/, (r) => { rest.push(r.request().url().split("/rest/v1/")[1]); r.fulfill({ status: 200, contentType: "application/json", body: "[]" }); });
  await p.route(/supabase\.co\/functions\/v1\/([a-z-]+)/, async (r) => {
    const b = JSON.parse(r.request().postData() || "{}");
    let res = {};
    if (b.action === "adminRest") {
      paths.push(b.path.split("?")[0]);
      const d = b.path.startsWith("users") ? [{ id: "u1", name: "Erika Mitglied", email: "e@pcn.de", role: "member", created_at: "2026-10-01T00:00:00Z" }] : [];
      res = { status: 200, data: d };
    }
    await r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(res) });
  });
  await p.addInitScript(() => { sessionStorage.setItem("pcn_adm", "1"); sessionStorage.setItem("pcn_adm_since", String(Date.now())); sessionStorage.setItem("pcn_adm_name", "Vorstand"); sessionStorage.setItem("pcn_crm_st", "admin-token"); });
  await p.goto(base + "/pcn/admin.html", { waitUntil: "domcontentloaded" });
  await p.waitForTimeout(4000);
  ok(["users", "vehicles", "messages", "threads"].every((t) => paths.includes(t)), "Admin: Daten über pcn-data → adminRest geladen");
  ok(rest.length === 0, `Admin: keine direkten Tabellenzugriffe${rest.length ? " — " + rest.slice(0, 3).join(", ") : ""}`);
  ok(errs.length === 0, `Admin: keine JS-Fehler${errs.length ? " — " + errs.slice(0, 3).join(" | ") : ""}`);
  if (failed) await p.screenshot({ path: path.join(OUT, "admin.png") }).catch(() => {});
  await p.close();
}

// 4. Lade-Plattform: alle vier Apps laden ohne Skriptfehler und zeigen ihren Einstieg
//    (Server-Antworten simuliert; das Dashboard zusätzlich angemeldet mit Plattform-Rechten)
async function chargeApps(browser, base) {
  const me = { role: "admin", role_label: "Administrator", user: { id: "u", email: "a@b.example", name: "Test" }, roles: { admin: "Administrator", dispo: "Disposition", viewer: "Nur lesen" },
    platform: true, tenant_status: "active", shared_login_allowed: true, brand: { name: "TEST STROM", color: "#1d4ed8", accent: "#e11d48" } };
  const fake = (a) => a === "login" ? { token: "a.b" } : a === "me" ? me : a === "station" ? { station: { id: "T-1", project_id: "T-1", connectors: [{ n: 1, t: "CCS" }], chargers: [], incidents: [], brand: me.brand } }
    : a === "brand" ? { brand: me.brand } : a === "jobs" ? { jobs: [], registered: false, certs: {}, cats: {} } : a === "pf_tenants" ? { tenants: [] } : a === "users_list" ? { users: [] }
    : a === "signup_get" ? { enabled: false, domains: [], link: "x" } : a === "brand_get" ? { brand: me.brand } : { stations: [], incidents: [], sessions: [], items: [], defects: [], jobs: [] };
  const apps = [["/laden/#T-1", "#brandName", "Kunden-App"], ["/laden/service/#T-1", "#brandT", "Service-App"], ["/laden/auftraege/", "#home", "Auftragsbörse"], ["/laden/admin/", "#lf", "Dashboard"]];
  for (const [url, sel, label] of apps) {
    const p = await browser.newPage({ viewport: { width: 1200, height: 900 } });
    const errs = []; p.on("pageerror", (e) => errs.push(String(e).slice(0, 200)));
    await p.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, (r) => r.fulfill({ status: 200, contentType: "text/plain", body: "" }));
    await p.route(/supabase\.co\/functions\/v1\//, (r) => { const a = JSON.parse(r.request().postData() || "{}").action; r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(fake(a)) }); });
    await p.goto(base + url, { waitUntil: "domcontentloaded" });
    const shown = await p.waitForSelector(sel, { timeout: 8000 }).then(() => true).catch(() => false);
    ok(shown, `${label}: Einstieg sichtbar (${sel})`);
    if (label === "Kunden-App" || label === "Service-App") {
      await p.waitForTimeout(600);
      ok(/TEST STROM/.test(await p.textContent(sel)), `${label}: Marke des Betreibers übernommen`);
    }
    if (label === "Dashboard" && shown) {
      await p.fill("#pw", "x"); await p.click("#lf button.btn"); await p.waitForTimeout(800);
      const view = async (v) => { await p.evaluate((x) => go(x), v).catch((e) => errs.push(String(e))); await p.waitForTimeout(500); };
      await view("overview");
      await view("settings"); ok(!!(await p.$("#brBox")), "Dashboard: Einstellungen mit Branding öffnen sich");
      await view("platform"); ok(!!(await p.$("#pfList")), "Dashboard: Plattform-Verwaltung öffnet sich");
    }
    ok(errs.length === 0, `${label}: keine JS-Fehler${errs.length ? " — " + errs.slice(0, 3).join(" | ") : ""}`);
    if (errs.length || !shown) await p.screenshot({ path: path.join(OUT, "laden-" + label.replace(/\W+/g, "_") + ".png") }).catch(() => {});
    await p.close();
  }
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const srv = await serve();
  const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = await chromium.launch();
  try {
    await demoTour(browser, base, { width: 390, height: 844 }, "Handy");
    await demoTour(browser, base, { width: 1440, height: 900 }, "Desktop");
    await chatReal(browser, base);
    await adminConsole(browser, base);
    await chargeApps(browser, base);
  } catch (e) {
    failed++; console.log("✗ Abbruch: " + String(e.message || e).slice(0, 300));
  } finally {
    await browser.close(); srv.close();
  }
  console.log(`\n${passed} bestanden, ${failed} fehlgeschlagen`);
  process.exit(failed ? 1 : 0);
})();
