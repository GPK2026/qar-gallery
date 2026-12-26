// ════════════════════════════════════════════════════════════════════════
// SUPABASE EDGE FUNCTION — charge-admin: Betreiber-Dashboard der Lade-Plattform
//
// Lesbare Neufassung der bis v13 nur komprimiert vorliegenden Funktion –
// gleiches Verhalten, zusätzlich mandantenfähig (Whitelabel, siehe
// laden/WHITELABEL.md):
//   • Das Sitzungs-Token trägt den Mandanten (Claim „t“). Alte Tokens ohne
//     Mandant gelten für „hc“ (Happy Charging) – laufende Sitzungen bleiben gültig.
//   • JEDE Abfrage filtert auf tenant_id, jeder neue Datensatz bekommt sie.
//   • Datenbank-Funktionen (charge_admin_*, charge_cust_json) bekommen p_tenant.
//   • Stations-IDs bleiben plattformweit eindeutig (QR-Aufkleber zeigen darauf).
//
// Simulation: Ein gültiges „sim“-Token (charge-sim) schaltet auf is_sim-Daten;
// schreibende Aktionen sind dann gesperrt.
//
// Benutzerkonten (Whitelabel Schritt 3): Anmeldung per E-Mail + Passwort, Rollen
// admin / dispo / viewer (siehe ../_shared/admin-auth.ts). Das gemeinsame Passwort
// bleibt als Administrator-Zugang gültig.
//
// Deployment: verify_jwt = false (eigene Anmeldung per Passwort + HMAC-Token).
// ════════════════════════════════════════════════════════════════════════

import { createClient } from "npm:@supabase/supabase-js@2";
import { adminContext, mayDo, denied, ROLES, hashPassword, verifyPassword, newCode, codeHash } from "../_shared/admin-auth.ts";
import { cleanBrand, publicBrand } from "../_shared/brand.ts";

const ORIGINS = ["https://qar.gallery", "https://www.qar.gallery", "http://localhost:3000", "http://localhost:8765"];
const TOKEN_TTL_MS = 12 * 36e5;
const ID_RE = /^[A-Za-z0-9._-]{1,40}$/;
const CONNECTOR_TYPES = ["CCS", "CHAdeMO", "MCS", "Typ 2", "Typ 2 (Kabel)", "Schuko", "Tesla"];
const DEFAULT_TENANT = "hc";
const TENANT_RE = /^[a-z0-9][a-z0-9-]{1,30}$/;

// ── Rate-Limits (pro Instanz) ───────────────────────────────────────────
const hits = new Map<string, number[]>();
function limited(key: string, limit: number, windowMs = 36e5): boolean {
  const now = Date.now();
  const list = (hits.get(key) || []).filter((t) => now - t < windowMs);
  if (list.length >= limit) return true;
  list.push(now);
  hits.set(key, list);
  return false;
}

// ── Krypto ──────────────────────────────────────────────────────────────
const enc = new TextEncoder();
const hex = (b: ArrayBuffer) => Array.from(new Uint8Array(b)).map((x) => x.toString(16).padStart(2, "0")).join("");
const sha256 = async (s: string) => hex(await crypto.subtle.digest("SHA-256", enc.encode(s)));
function safeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}
const keyCache: Record<string, CryptoKey> = {};
async function hmac(label: string, msg: string) {
  keyCache[label] ??= await crypto.subtle.importKey("raw",
    await crypto.subtle.digest("SHA-256", enc.encode(label + Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"))),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(await crypto.subtle.sign("HMAC", keyCache[label], enc.encode(msg)));
}
const b64u = (s: string) => btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64u = (s: string) => atob(s.replace(/-/g, "+").replace(/_/g, "/"));

async function issueToken(tenant: string, user?: string) {
  const payload = b64u(JSON.stringify({ e: Date.now() + TOKEN_TTL_MS, t: tenant, ...(user ? { u: user } : {}) }));
  return payload + "." + await hmac("charge-admin-v1:", payload);
}
// → Nutzlast { t: Mandant, u?: Benutzer } oder null
async function verifyToken(tok: unknown): Promise<{ t: string; u?: string; s?: number } | null> {
  if (typeof tok !== "string" || !tok.includes(".") || tok.length > 400) return null;
  const [payload, sig] = tok.split(".");
  if (!safeEqual(sig, await hmac("charge-admin-v1:", payload))) return null;
  try {
    const p = JSON.parse(unb64u(payload));
    if (!(p.e > Date.now())) return null;
    return { t: typeof p.t === "string" && TENANT_RE.test(p.t) ? p.t : DEFAULT_TENANT, ...(typeof p.u === "string" ? { u: p.u } : {}), ...(p.s ? { s: 1 } : {}) };
  } catch { return null; }
}
// Simulations-Token (ausgestellt von charge-sim)
async function isSimToken(tok: unknown): Promise<boolean> {
  if (typeof tok !== "string" || !tok.includes(".") || tok.length > 400) return false;
  const [payload, sig] = tok.split(".");
  if (!safeEqual(sig, await hmac("charge-sim-v1:", payload))) return false;
  try { return JSON.parse(unb64u(payload)).e > Date.now(); } catch { return false; }
}

// ── Eingaben ────────────────────────────────────────────────────────────
const str = (v: unknown, max: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
const day = (v: unknown, endOfDay = false) =>
  typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v)
    ? new Date(v + (endOfDay ? "T23:59:59.999+01:00" : "T00:00:00+01:00")).toISOString() : null;
const num = (v: unknown) => v === null || v === "" || v === undefined ? null : Number.isFinite(Number(v)) ? Number(v) : null;
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" } as any)[c]);

// Charger/Ladepunkte normalisieren: fortlaufende Nummern, gültige Typen
function normChargers(list: unknown) {
  const src = Array.isArray(list) ? list.slice(0, 60) : [];
  let n = 0;
  const chargers = src.map((c: any, idx: number) => {
    const cn = idx + 1;
    const connectors = (Array.isArray(c?.connectors) ? c.connectors.slice(0, 8) : []).map((x: any) => (n++, {
      n, t: CONNECTOR_TYPES.includes(x?.t) ? x.t : "CCS", kw: num(x?.kw), evse: str(x?.evse, 60) || "", ...(x?.man ? { man: true } : {}),
    }));
    return { n: cn, label: str(c?.label, 60) || `Charger ${cn}`, model: str(c?.model, 160) || "",
      ...(str(c?.inv, 300) ? { inv: str(c?.inv, 300) } : {}), connectors };
  });
  return { chargers, flat: chargers.flatMap((c) => c.connectors.map((x: any) => ({ ...x, charger: c.n }))) };
}

function cpLabel(st: any, n: number) {
  const cps = st?.connectors || [];
  const c = cps.find((x: any) => x.n === n);
  if (!c?.charger) return `LP ${n}`;
  const ch = (st.chargers || []).find((x: any) => x.n === c.charger);
  return `${ch?.label || "Charger " + c.charger} · LP ${cps.filter((x: any) => x.charger === c.charger).findIndex((x: any) => x.n === n) + 1}`;
}
function fixedMail(en: boolean, inc: any, st: any, brand: string) {
  const where = cpLabel(st, inc.connector).replace(/\bLP\b/, en ? "Connector" : "Ladepunkt");
  const t = en
    ? { h: "Good news – the connector works again", p: `The fault you reported (${inc.ticket_no}) has been fixed. You can charge at ${where} again.`, ft: "Thank you for your report!" }
    : { h: "Gute Nachricht – der Ladepunkt funktioniert wieder", p: `Die gemeldete Störung (${inc.ticket_no}) ist behoben. Sie können an ${where} wieder laden.`, ft: "Danke für Ihre Meldung!" };
  return `<!doctype html><html><body style="margin:0;background:#f4f6f5;font-family:Arial,Helvetica,sans-serif;color:#14201b"><div style="max-width:560px;margin:0 auto;padding:20px">
      <div style="font-size:20px;font-weight:bold;margin:6px 0 14px"><span style="color:#F08C00">⚡</span> ${esc(brand)} <span style="font-weight:normal">Support</span></div>
      <div style="background:#fff;border-radius:12px;padding:20px"><div style="font-size:18px;font-weight:bold;margin-bottom:8px">✅ ${esc(t.h)}</div>
      <div style="font-size:14px;line-height:1.5;color:#444">${esc(t.p)}</div>
      <div style="font-size:14px;color:#444;margin-top:12px">${esc((st?.project_id || inc.station_id) + (st?.address ? " – " + st.address : ""))}</div></div>
      <div style="font-size:12px;color:#999;margin-top:12px;text-align:center">${esc(t.ft)}</div></div></body></html>`;
}

// wie bisher: in der Simulation gesperrt (Störungen/Kunden bearbeiten bleibt erlaubt – das spielt die Simulation durch)
const SIM_BLOCKED = ["brand_save", "brand_logo", "save", "delete", "set_password", "import_customers", "delete_customer", "upload_image", "delete_image", "set_hero", "update_ticket",
  "catalog_import", "catalog_delete"];
const TICKET_STATUS = ["neu", "in_arbeit", "erledigt"];
// Rollen: was jede Rolle darf (lesen) und was zusätzlich die Disposition darf; alles andere nur admin
const TRIAL_STATIONS = 3; // Testmodus: höchstens so viele Standorte
const READ_ACTIONS = ["me", "me_password", "brand_get", "catalog", "list", "sessions", "session", "incidents", "incident", "search", "overview", "customers", "customer", "list_images"];
const DISPO_ACTIONS = ["update_ticket", "update_incident", "save_customer"];
const EMAIL_RE = /^[^\s@]{1,100}@[^\s@]{1,100}\.[a-z]{2,}$/i;
const DASH_URL = "https://qar.gallery/laden/admin/";

// Mail ohne Sitzungsbezug (Einladung, neues Passwort); Absender des Mandanten, sonst der Plattform
async function plainMail(db: any, tenant: string, to: string, subject: string, html: string) {
  const key = Deno.env.get("RESEND_API_KEY");
  const { data } = await db.from("charge_support_config").select("tenant_id,value").eq("key", "MAIL_FROM").in("tenant_id", [tenant, DEFAULT_TENANT]);
  const from = (data || []).find((r: any) => r.tenant_id === tenant)?.value || (data || []).find((r: any) => r.tenant_id === DEFAULT_TENANT)?.value;
  if (!key || !from || !to || /\.invalid$/i.test(to)) return false;
  try {
    const r = await fetch("https://api.resend.com/emails", { method: "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from, to: [to], subject, html }) });
    return r.ok;
  } catch { return false; }
}
const codeMail = (brand: string, title: string, text: string, link: string, valid: string) =>
  `<div style="font-family:Arial,sans-serif;max-width:560px;padding:20px"><div style="font-size:20px;font-weight:bold;margin-bottom:12px"><span style="color:#F08C00">⚡</span> ${esc(brand)} <span style="font-weight:normal">Dashboard</span></div>
  <div style="background:#fff;border:1px solid #e1e6e3;border-radius:12px;padding:18px;font-size:14px;line-height:1.55"><b>${esc(title)}</b><p>${text}</p>
  <p><a href="${esc(link)}" style="display:inline-block;background:#F08C00;color:#fff;padding:10px 16px;border-radius:8px;text-decoration:none;font-weight:bold">Passwort festlegen ›</a></p>
  <p style="color:#666;font-size:12px">Der Link ist ${esc(valid)} gültig und kann nur einmal verwendet werden. Falls Sie das nicht angefordert haben, ignorieren Sie diese E-Mail.</p></div></div>`;
const userOut = (u: any) => ({ id: u.id, email: u.email, name: u.name, role: u.role, role_label: ROLES[u.role] || u.role, active: u.active !== false,
  has_password: !!u.pw_hash, invite_open: u.approval !== "pending" && !!u.invite_hash && !!u.invite_expires && Date.parse(u.invite_expires) > Date.now(),
  approval: u.approval || "ok", email_verified: !!u.email_verified_at, signup_note: u.signup_note || null,
  created_at: u.created_at, last_login_at: u.last_login_at });

// ── Selbst-Registrierung von Mitarbeitern (je Mandant ein-/ausschaltbar) ──
// Freemail-Domains taugen nicht als „Firmen-Domain“ für automatische Freigabe
const FREEMAIL = new Set(["gmail.com", "googlemail.com", "gmx.de", "gmx.net", "web.de", "t-online.de", "yahoo.com", "yahoo.de", "outlook.com", "outlook.de",
  "hotmail.com", "hotmail.de", "live.com", "live.de", "icloud.com", "me.com", "aol.com", "freenet.de", "mail.de", "posteo.de", "proton.me", "protonmail.com"]);
const DOMAIN_RE = /^(?=.{3,100}$)[a-z0-9-]+(\.[a-z0-9-]+)+$/;
async function signupCfg(db: any, tenant: string) {
  const { data } = await db.from("charge_support_config").select("key,value").eq("tenant_id", tenant).in("key", ["ADMIN_SIGNUP", "ADMIN_SIGNUP_DOMAINS"]);
  const v = (k: string) => (data || []).find((r: any) => r.key === k)?.value || "";
  return { enabled: v("ADMIN_SIGNUP") === "on", domains: v("ADMIN_SIGNUP_DOMAINS").split(",").map((x: string) => x.trim().toLowerCase()).filter((x: string) => DOMAIN_RE.test(x)) };
}
async function setCfg(db: any, tenant: string, key: string, value: string) {
  const { data: ex } = await db.from("charge_support_config").select("key").eq("tenant_id", tenant).eq("key", key).maybeSingle();
  const { error } = ex
    ? await db.from("charge_support_config").update({ value, updated_at: new Date().toISOString() }).eq("tenant_id", tenant).eq("key", key)
    : await db.from("charge_support_config").insert({ tenant_id: tenant, key, value, updated_at: new Date().toISOString() });
  if (error) throw new Error(error.message);
}
const tenantBrand = async (db: any, tenant: string) => ((await db.from("charge_tenants").select("brand").eq("id", tenant).maybeSingle()).data?.brand?.name) || "HAPPY CHARGING";
const simpleMail = (brand: string, title: string, body: string, link?: string, label?: string) =>
  `<div style="font-family:Arial,sans-serif;max-width:560px;padding:20px"><div style="font-size:20px;font-weight:bold;margin-bottom:12px"><span style="color:#F08C00">⚡</span> ${esc(brand)} <span style="font-weight:normal">Dashboard</span></div>
  <div style="background:#fff;border:1px solid #e1e6e3;border-radius:12px;padding:18px;font-size:14px;line-height:1.55"><b>${esc(title)}</b><p>${body}</p>
  ${link ? `<p><a href="${esc(link)}" style="display:inline-block;background:#F08C00;color:#fff;padding:10px 16px;border-radius:8px;text-decoration:none;font-weight:bold">${esc(label || "Öffnen")} ›</a></p>` : ""}</div></div>`;
// Administratoren des Mandanten (sonst die Benachrichtigungsadresse) über eine neue Anfrage informieren
async function notifyAdmins(db: any, tenant: string, subject: string, html: string) {
  const { data: adm } = await db.from("charge_admin_users").select("email").eq("tenant_id", tenant).eq("role", "admin").eq("active", true).eq("approval", "ok");
  let to = (adm || []).map((a: any) => a.email).filter(Boolean);
  if (!to.length) {
    const { data: n } = await db.from("charge_support_config").select("value").eq("tenant_id", tenant).eq("key", "NOTIFY_EMAIL").maybeSingle();
    to = n?.value ? [n.value] : [];
  }
  for (const t of to.slice(0, 10)) await plainMail(db, tenant, t, subject, html);
}

export async function handle(req: Request): Promise<Response> {
  const origin = req.headers.get("origin");
  const headers = {
    "Access-Control-Allow-Origin": origin && ORIGINS.includes(origin) ? origin : ORIGINS[0],
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, apikey, Authorization",
    "Content-Type": "application/json", "Cache-Control": "no-store", Vary: "Origin",
  };
  const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers });
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers });
  if (req.method !== "POST") return json({ error: "Nur POST erlaubt" }, 405);
  let b: any;
  try { b = await req.json(); } catch { return json({ error: "Ungültiges JSON" }, 400); }
  const action = String(b?.action || "");
  const sim = await isSimToken(b?.sim);
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  if (limited(`all:${ip}`, 1500)) return json({ error: "Zu viele Anfragen" }, 429);

  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  // Simulation: nur SIM-Daten; sonst SIM ausgeblendet, außer sim_show
  const simQ = (q: any) => sim ? q.eq("is_sim", true) : b?.sim_show === true ? q : q.eq("is_sim", false);
  const simOk = (row: any) => sim ? !!row?.is_sim : b?.sim_show === true || !row?.is_sim;

  try {
    // ── Anmeldung ─────────────────────────────────────────────────────
    if (action === "login" && b.email) {
      // persönliches Konto: E-Mail ist plattformweit eindeutig, der Mandant ergibt sich daraus
      if (limited(`login:${ip}`, 10)) return json({ error: "Zu viele Anmeldeversuche – bitte später erneut." }, 429);
      const email = String(b.email || "").trim().toLowerCase().slice(0, 200);
      const { data: u, error: uErr } = await db.from("charge_admin_users").select("*").eq("email", email).maybeSingle();
      if (uErr) throw new Error(uErr.message); // Datenbankfehler → 500, nicht „Passwort falsch“
      const okPw = await verifyPassword(b.password, u?.pw_hash);
      if (!u || !okPw || u.active === false) return json({ error: "E-Mail oder Passwort falsch" }, 401);
      if (u.approval === "pending")
        return json({ error: u.email_verified_at ? "Ihr Konto wartet noch auf die Freigabe durch einen Administrator." : "Bitte bestätigen Sie zuerst Ihre E-Mail-Adresse (Link in der Mail).", pending: true }, 403);
      const { data: tn } = await db.from("charge_tenants").select("id,active,status").eq("id", u.tenant_id).maybeSingle();
      if (!tn || tn.active === false || tn.status === "suspended") return json({ error: "E-Mail oder Passwort falsch" }, 401);
      await db.from("charge_admin_users").update({ last_login_at: new Date().toISOString() }).eq("id", u.id);
      return json({ token: await issueToken(u.tenant_id, u.id), tenant: u.tenant_id, role: u.role, name: u.name });
    }
    if (action === "pw_reset_request") {
      // Antwort immer gleich – verrät nicht, ob es das Konto gibt
      if (limited(`reset:${ip}`, 5)) return json({ error: "Zu viele Anfragen – bitte später erneut." }, 429);
      const email = String(b.email || "").trim().toLowerCase().slice(0, 200);
      const { data: u, error: uErr } = EMAIL_RE.test(email) ? await db.from("charge_admin_users").select("id,tenant_id,email,active,approval").eq("email", email).maybeSingle() : { data: null, error: null };
      if (uErr) throw new Error(uErr.message);
      if (u && u.active !== false && (u.approval || "ok") === "ok") {
        const c = await newCode();
        await db.from("charge_admin_users").update({ invite_hash: c.hash, invite_expires: new Date(Date.now() + 2 * 36e5).toISOString() }).eq("id", u.id);
        const brand = ((await db.from("charge_tenants").select("brand").eq("id", u.tenant_id).maybeSingle()).data?.brand?.name) || "HAPPY CHARGING";
        await plainMail(db, u.tenant_id, u.email, "Neues Passwort für das Dashboard",
          codeMail(brand, "Neues Passwort festlegen", "Für Ihr Dashboard-Konto wurde ein neues Passwort angefordert.", `${DASH_URL}#setpw=${c.code}`, "2 Stunden"));
      }
      return json({ ok: true });
    }
    if (action === "pw_set") {
      if (limited(`pwset:${ip}`, 10)) return json({ error: "Zu viele Versuche – bitte später erneut." }, 429);
      const code = String(b.code || "");
      const pw = String(b.password || "");
      if (!/^[0-9a-f]{48}$/.test(code)) return json({ error: "Link ungültig oder abgelaufen" }, 400);
      if (pw.length < 10) return json({ error: "Passwort: mindestens 10 Zeichen" }, 400);
      const { data: u, error: uErr } = await db.from("charge_admin_users").select("*").eq("invite_hash", await codeHash(code)).maybeSingle();
      if (uErr) throw new Error(uErr.message);
      if (!u || !u.invite_expires || Date.parse(u.invite_expires) < Date.now() || u.active === false || (u.approval || "ok") !== "ok")
        return json({ error: "Link ungültig oder abgelaufen" }, 400);
      await db.from("charge_admin_users").update({ pw_hash: await hashPassword(pw), invite_hash: null, invite_expires: null, last_login_at: new Date().toISOString(),
        email_verified_at: u.email_verified_at || new Date().toISOString(),
        updated_at: new Date().toISOString() }).eq("id", u.id);
      return json({ ok: true, token: await issueToken(u.tenant_id, u.id), tenant: u.tenant_id, role: u.role, name: u.name });
    }
    // ── Selbst-Registrierung ──────────────────────────────────────────
    if (action === "signup_info") {
      // Registrierungsseite: Name des Betreibers nur zeigen, wenn die Registrierung dort an ist
      const t = typeof b.tenant === "string" && TENANT_RE.test(b.tenant) ? b.tenant : "";
      const { data: tn } = t ? await db.from("charge_tenants").select("id,name,brand,active").eq("id", t).maybeSingle() : { data: null };
      if (!tn || tn.active === false || !(await signupCfg(db, t)).enabled) return json({ enabled: false });
      return json({ enabled: true, tenant: t, name: tn.brand?.name || tn.name || t });
    }
    if (action === "register") {
      if (limited(`register:${ip}`, 5)) return json({ error: "Zu viele Registrierungen – bitte später erneut." }, 429);
      const email = String(b.email || "").trim().toLowerCase().slice(0, 200);
      const pw = String(b.password || "");
      const name = str(b.name, 120);
      if (!EMAIL_RE.test(email)) return json({ error: "Bitte eine gültige E-Mail angeben" }, 400);
      if (!name) return json({ error: "Bitte Ihren Namen angeben" }, 400);
      if (pw.length < 10) return json({ error: "Passwort: mindestens 10 Zeichen" }, 400);
      const domain = email.split("@")[1];
      // Mandant: aus dem Registrierungs-Link, sonst über die Firmen-Domain
      let tenant = typeof b.tenant === "string" && TENANT_RE.test(b.tenant) ? b.tenant : "";
      let cfgT = tenant ? await signupCfg(db, tenant) : null;
      if (!tenant) {
        const { data: rows } = await db.from("charge_support_config").select("tenant_id,value").eq("key", "ADMIN_SIGNUP_DOMAINS");
        const hit = (rows || []).filter((r: any) => String(r.value || "").toLowerCase().split(",").map((x: string) => x.trim()).includes(domain));
        if (hit.length === 1) { tenant = hit[0].tenant_id; cfgT = await signupCfg(db, tenant); }
      }
      const { data: tn } = tenant ? await db.from("charge_tenants").select("id,active").eq("id", tenant).maybeSingle() : { data: null };
      if (!tenant || !tn || tn.active === false || !cfgT?.enabled)
        return json({ error: "Für diese Adresse ist keine Registrierung freigeschaltet. Bitte den Registrierungs-Link Ihres Unternehmens verwenden oder einen Administrator um eine Einladung bitten." }, 400);
      const brand = await tenantBrand(db, tenant);
      const done = { ok: true, message: "Fast geschafft: Bitte bestätigen Sie Ihre E-Mail-Adresse über den Link, den wir Ihnen geschickt haben (24 Std. gültig)." };
      const { data: ex, error: exErr } = await db.from("charge_admin_users").select("*").eq("email", email).maybeSingle();
      if (exErr) throw new Error(exErr.message);
      if (ex && !(ex.approval === "pending" && !ex.email_verified_at && ex.tenant_id === tenant)) {
        // Konto gibt es schon: gleiche Antwort, Hinweis nur an die Adresse selbst
        await plainMail(db, ex.tenant_id, email, "Ihr Dashboard-Konto", simpleMail(brand, "Sie haben bereits ein Konto",
          "Jemand hat versucht, mit Ihrer E-Mail-Adresse ein neues Konto anzulegen. Sie haben bereits eines – falls Sie Ihr Passwort nicht mehr wissen, nutzen Sie „Passwort vergessen“.", DASH_URL, "Zur Anmeldung"));
        return json(done);
      }
      const c = await newCode();
      const row = { tenant_id: tenant, email, name, role: "viewer", active: true, approval: "pending", pw_hash: await hashPassword(pw), email_verified_at: null,
        invite_hash: c.hash, invite_expires: new Date(Date.now() + 24 * 36e5).toISOString(), signup_note: str(b.note, 300), updated_at: new Date().toISOString() };
      const { error } = ex ? await db.from("charge_admin_users").update(row).eq("id", ex.id) : await db.from("charge_admin_users").insert(row);
      if (error) throw new Error(error.message);
      await plainMail(db, tenant, email, "Bitte bestätigen Sie Ihre E-Mail-Adresse", simpleMail(brand, `Willkommen, ${name}!`,
        `Bitte bestätigen Sie Ihre E-Mail-Adresse für den Zugang zum ${esc(brand)} Dashboard. Danach ${cfgT.domains.includes(domain) ? "können Sie sich direkt anmelden" : "gibt ein Administrator Ihren Zugang frei – Sie erhalten eine E-Mail"}. Der Link ist 24 Stunden gültig.`,
        `${DASH_URL}#verify=${c.code}`, "E-Mail bestätigen"));
      return json(done);
    }
    if (action === "verify_email") {
      if (limited(`verify:${ip}`, 20)) return json({ error: "Zu viele Versuche – bitte später erneut." }, 429);
      const code = String(b.code || "");
      if (!/^[0-9a-f]{48}$/.test(code)) return json({ error: "Link ungültig oder abgelaufen" }, 400);
      const { data: u, error: uErr } = await db.from("charge_admin_users").select("*").eq("invite_hash", await codeHash(code)).maybeSingle();
      if (uErr) throw new Error(uErr.message);
      if (!u || u.approval !== "pending" || u.email_verified_at || !u.invite_expires || Date.parse(u.invite_expires) < Date.now())
        return json({ error: "Link ungültig oder abgelaufen" }, 400);
      const { data: ut } = await db.from("charge_tenants").select("id,name,active,signup_source,contact_email").eq("id", u.tenant_id).maybeSingle();
      if (ut && ut.signup_source === "self" && ut.active === false) {
        // neuer Betreiber (Selbst-Registrierung): nach Bestätigung sofort im Testmodus nutzbar
        const now = new Date().toISOString();
        await db.from("charge_tenants").update({ active: true, status: "trial", market_mode: "intern", updated_at: now }).eq("id", ut.id);
        await db.from("charge_admin_users").update({ email_verified_at: now, invite_hash: null, invite_expires: null, approval: "ok", role: "admin", approved_at: now, last_login_at: now, updated_at: now }).eq("id", u.id);
        await notifyAdmins(db, DEFAULT_TENANT, `Neuer Betreiber im Testmodus: ${ut.name}`, simpleMail("HAPPY CHARGING", "Neuer Betreiber hat sich registriert",
          `<b>${esc(ut.name)}</b> (Kennung <code>${esc(ut.id)}</code>) – ${esc(u.name || "")}, ${esc(u.email)}${u.signup_note ? `<br>Nachricht: ${esc(u.signup_note)}` : ""}<br><br>Der Betreiber nutzt das Dashboard jetzt im <b>Testmodus</b> (max. ${TRIAL_STATIONS} Standorte, nicht an der Auftragsbörse). Freischalten oder sperren unter Plattform.`, DASH_URL, "Zur Plattform-Verwaltung"));
        return json({ ok: true, approved: true, token: await issueToken(ut.id, u.id), tenant: ut.id, role: "admin", name: u.name, trial: true });
      }
      const cfgT = await signupCfg(db, u.tenant_id);
      const auto = cfgT.enabled && cfgT.domains.includes(u.email.split("@")[1]);
      const now = new Date().toISOString();
      await db.from("charge_admin_users").update({ email_verified_at: now, invite_hash: null, invite_expires: null, updated_at: now,
        ...(auto ? { approval: "ok", role: "viewer", approved_at: now } : {}) }).eq("id", u.id);
      const brand = await tenantBrand(db, u.tenant_id);
      if (auto) {
        await notifyAdmins(db, u.tenant_id, `Neuer Benutzer: ${u.name || u.email}`, simpleMail(brand, "Neuer Benutzer (Firmen-Domain)",
          `<b>${esc(u.name || "")}</b> (${esc(u.email)}) hat sich registriert und wurde über die Firmen-Domain automatisch mit der Rolle <b>Nur lesen</b> freigegeben. Rolle ändern oder sperren unter Einstellungen › Benutzer.`, DASH_URL, "Zum Dashboard"));
        await db.from("charge_admin_users").update({ last_login_at: now }).eq("id", u.id);
        return json({ ok: true, approved: true, token: await issueToken(u.tenant_id, u.id), tenant: u.tenant_id, role: "viewer", name: u.name });
      }
      await notifyAdmins(db, u.tenant_id, `Zugangsanfrage: ${u.name || u.email}`, simpleMail(brand, "Neue Zugangsanfrage",
        `<b>${esc(u.name || "")}</b> (${esc(u.email)}) möchte Zugang zum Dashboard.${u.signup_note ? `<br>Nachricht: ${esc(u.signup_note)}` : ""}<br><br>Bitte unter Einstellungen › Benutzer freigeben (mit Rolle) oder ablehnen.`, DASH_URL, "Anfrage prüfen"));
      return json({ ok: true, approved: false, message: "Danke – Ihre E-Mail ist bestätigt. Ein Administrator prüft Ihren Zugang; Sie erhalten eine E-Mail, sobald er freigegeben ist." });
    }

    if (action === "operator_signup") {
      // neue Betreiber registrieren sich selbst; nutzbar nach E-Mail-Bestätigung (Testmodus)
      if (limited(`opsignup:${ip}`, 3)) return json({ error: "Zu viele Registrierungen – bitte später erneut." }, 429);
      const company = str(b.company, 80);
      const name = str(b.name, 120);
      const email = String(b.email || "").trim().toLowerCase().slice(0, 200);
      const pw = String(b.password || "");
      if (!company || company.length < 2) return json({ error: "Bitte den Firmennamen angeben" }, 400);
      if (!name) return json({ error: "Bitte Ihren Namen angeben" }, 400);
      if (!EMAIL_RE.test(email)) return json({ error: "Bitte eine gültige E-Mail angeben" }, 400);
      if (pw.length < 10) return json({ error: "Passwort: mindestens 10 Zeichen" }, 400);
      if (!b.accept) return json({ error: "Bitte die Nutzungsbedingungen bestätigen" }, 400);
      const done = { ok: true, message: "Fast geschafft: Bitte bestätigen Sie Ihre E-Mail-Adresse über den Link, den wir Ihnen geschickt haben (24 Std. gültig). Danach können Sie direkt loslegen." };
      const { data: ex, error: exErr } = await db.from("charge_admin_users").select("id,tenant_id,approval,email_verified_at").eq("email", email).maybeSingle();
      if (exErr) throw new Error(exErr.message);
      if (ex) {
        const { data: et } = await db.from("charge_tenants").select("signup_source,active").eq("id", ex.tenant_id).maybeSingle();
        if (!(ex.approval === "pending" && !ex.email_verified_at && et?.signup_source === "self" && et.active === false)) {
          await plainMail(db, ex.tenant_id, email, "Ihr Dashboard-Konto", simpleMail("HAPPY CHARGING", "Sie haben bereits ein Konto",
            "Mit Ihrer E-Mail-Adresse wurde versucht, einen neuen Betreiber anzulegen. Sie haben bereits ein Konto – falls Sie Ihr Passwort nicht mehr wissen, nutzen Sie „Passwort vergessen“.", DASH_URL, "Zur Anmeldung"));
          return json(done);
        }
        // unbestätigte frühere Registrierung ersetzen
        await db.from("charge_admin_users").delete().eq("id", ex.id);
        await db.from("charge_tenants").delete().eq("id", ex.tenant_id).eq("active", false).eq("signup_source", "self");
      }
      const slug = company.toLowerCase().replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 20) || "betreiber";
      const tid = `${/^[a-z0-9]/.test(slug) ? slug : "b-" + slug}-${crypto.randomUUID().slice(0, 4)}`.slice(0, 31);
      const { error: tErr } = await db.from("charge_tenants").insert({ id: tid, name: company, brand: { name: company.toUpperCase().slice(0, 60) }, active: false, status: "trial",
        market_mode: "intern", shared_login: false, contact_email: email, signup_source: "self", notes: str(b.note, 300) });
      if (tErr) throw new Error(tErr.message);
      const c = await newCode();
      const { error: uErr } = await db.from("charge_admin_users").insert({ tenant_id: tid, email, name, role: "admin", active: true, approval: "pending", pw_hash: await hashPassword(pw),
        invite_hash: c.hash, invite_expires: new Date(Date.now() + 24 * 36e5).toISOString(), signup_note: str(b.note, 300) });
      if (uErr) { await db.from("charge_tenants").delete().eq("id", tid); throw new Error(uErr.message); }
      await plainMail(db, DEFAULT_TENANT, email, "Bitte bestätigen Sie Ihre E-Mail-Adresse", simpleMail("HAPPY CHARGING", `Willkommen, ${name}!`,
        `Bitte bestätigen Sie Ihre E-Mail-Adresse, um das Betreiber-Dashboard für <b>${esc(company)}</b> zu starten. Sie testen zunächst mit bis zu ${TRIAL_STATIONS} Standorten; für den vollen Betrieb schalten wir Sie frei.`,
        `${DASH_URL}#verify=${c.code}`, "E-Mail bestätigen und loslegen"));
      return json(done);
    }

    if (action === "login") {
      const tenant = typeof b.tenant === "string" && TENANT_RE.test(b.tenant) ? b.tenant : DEFAULT_TENANT;
      if (limited(`login:${ip}`, 10)) return json({ error: "Zu viele Anmeldeversuche – bitte später erneut." }, 429);
      const { data: tn } = await db.from("charge_tenants").select("id,active,status,shared_login").eq("id", tenant).maybeSingle();
      if (!tn || tn.active === false || tn.status === "suspended") return json({ error: "Passwort falsch" }, 401);
      if (tn.shared_login === false) return json({ error: "Der gemeinsame Zugang ist abgeschaltet – bitte mit E-Mail und persönlichem Passwort anmelden." }, 401);
      if (!(await checkPassword(db, tenant, b.password))) return json({ error: "Passwort falsch" }, 401);
      return json({ token: await issueToken(tenant), tenant, role: "admin" });
    }

    const TP = await verifyToken(b.token);
    const ctx = TP ? await adminContext(db, TP) : null;
    if (!TP || !ctx) return json({ error: "Bitte neu anmelden" }, 401);
    const T = TP.t;
    if (!mayDo(ctx.role, action, READ_ACTIONS, DISPO_ACTIONS)) return json(denied(ctx.role), 403);
    if (sim && SIM_BLOCKED.includes(action)) return json({ error: "In der Simulation gesperrt" }, 403);

    const cfg = async (key: string) => (await db.from("charge_support_config").select("value").eq("tenant_id", T).eq("key", key).maybeSingle()).data?.value || "";
    const brandName = async () => ((await db.from("charge_tenants").select("brand,name").eq("id", T).maybeSingle()).data?.brand?.name) || "HAPPY CHARGING";
    const T_ = (table: string) => db.from(table); // Lesbarkeit: jede Abfrage unten setzt .eq("tenant_id", T)

    async function sendMail(sessionId: string | null, kind: string, to: string, subject: string, html: string) {
      const key = Deno.env.get("RESEND_API_KEY"), from = await cfg("MAIL_FROM");
      const log = async (status: string, error?: string) => {
        if (sessionId) await T_("charge_support_mails").insert({ tenant_id: T, session_id: sessionId, kind, recipient: to, subject, status, error: error?.slice(0, 1000) });
      };
      if (sim || /\.invalid$/i.test(String(to || ""))) { await log("sim", "Simulation – nicht versendet"); return true; }
      if (!key || !from || !to) { await log("skipped", "RESEND_API_KEY / MAIL_FROM fehlt"); return false; }
      try {
        const r = await fetch("https://api.resend.com/emails", { method: "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
          body: JSON.stringify({ from, to: [to], subject, html }) });
        if (r.ok) { await log("sent"); return true; }
        await log("failed", `${r.status} ${await r.text()}`); return false;
      } catch (e) { await log("failed", String(e)); return false; }
    }
    async function telegram(sessionId: string | null, text: string) {
      const bot = Deno.env.get("TELEGRAM_BOT_TOKEN"), chat = await cfg("TELEGRAM_CHAT_ID");
      if (sim || !bot || !chat || !sessionId) return;
      const { data: s } = await T_("charge_support_sessions").select("tg_thread_id").eq("tenant_id", T).eq("id", sessionId).maybeSingle();
      await fetch(`https://api.telegram.org/bot${bot}/sendMessage`, { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ chat_id: chat, text, ...(s?.tg_thread_id ? { message_thread_id: s.tg_thread_id } : {}) }) }).catch(() => {});
    }

    // ── Inventar-Katalog ──────────────────────────────────────────────
    if (action === "catalog") {
      const items: any[] = [];
      for (let from = 0; from < 50000;) {
        const { data, error } = await T_("charge_inv_catalog").select("c,b,n,art,ean,src").eq("tenant_id", T).order("id").range(from, from + 999);
        if (error) throw new Error(error.message);
        items.push(...(data || []));
        if (!data || data.length < 1000) break;
        from += 1000;
      }
      const sources: Record<string, number> = {};
      for (const it of items) sources[it.src || "–"] = (sources[it.src || "–"] || 0) + 1;
      return json({ items, sources });
    }
    if (action === "catalog_import") {
      const src = str(b.src, 80) || "Import";
      const rows = (Array.isArray(b.rows) ? b.rows : []).slice(0, 1000).map((r: any) => {
        const c = str(r?.c, 30) || "sonst", brand = str(r?.b, 60) || "", name = str(r?.n, 160) || "", art = str(r?.art, 40), ean = str(r?.ean, 20);
        return { tenant_id: T, k: (src + "|" + (art || brand + "|" + name)).toLowerCase().slice(0, 300), c, b: brand, n: name, art, ean, src, wg: str(r?.wg, 40) };
      }).filter((r: any) => r.n);
      if (!rows.length) return json({ error: "Keine gültigen Zeilen" }, 400);
      const { count } = await T_("charge_inv_catalog").select("id", { count: "exact", head: true }).eq("tenant_id", T);
      if ((count || 0) + rows.length > 50000) return json({ error: "Katalog-Limit (50.000 Produkte) erreicht – bitte filtern oder alte Importe löschen." }, 400);
      const { error } = await T_("charge_inv_catalog").upsert(rows, { onConflict: "tenant_id,k" });
      if (error) throw new Error(error.message);
      return json({ ok: true, n: rows.length });
    }
    if (action === "catalog_delete") {
      const src = str(b.src, 80);
      if (!src) return json({ error: "Quelle fehlt" }, 400);
      const { error } = await T_("charge_inv_catalog").delete().eq("tenant_id", T).eq("src", src);
      if (error) throw new Error(error.message);
      return json({ ok: true });
    }

    // ── Projekte / Standorte ──────────────────────────────────────────
    if (action === "list") {
      const { data: st, error } = await T_("charge_stations")
        .select("id,project_id,name,address,chargers,connectors,review_url,lat,lng,notify_email,active,updated_at,extras")
        .eq("tenant_id", T).order("project_id", { ascending: true });
      if (error) throw new Error(error.message);
      const since = new Date(Date.now() - 30 * 864e5).toISOString();
      const { data: ss } = await simQ(T_("charge_support_sessions").select("station_id,outcome,ticket_no").eq("tenant_id", T)).gt("started_at", since).limit(5000);
      const stats: Record<string, any> = {};
      for (const s of ss || []) {
        const m = stats[s.station_id] ||= { visits: 0, tickets: 0, danger: 0 };
        m.visits++; if (s.ticket_no) m.tickets++; if (s.outcome === "danger") m.danger++;
      }
      return json({ stations: (st || []).map((s: any) => ({ ...s, stats: stats[s.id] || { visits: 0, tickets: 0, danger: 0 } })) });
    }
    if (action === "save") {
      const s = b.station || {};
      const id = str(s.id, 40);
      if (!id || !ID_RE.test(id)) return json({ error: "Stations-ID ungültig (nur Buchstaben, Ziffern, . _ -)" }, 400);
      const projectId = str(s.project_id, 40);
      if (projectId && !ID_RE.test(projectId)) return json({ error: "Projekt-ID ungültig" }, 400);
      const { chargers, flat } = normChargers(s.chargers);
      if (!flat.length) return json({ error: "Mindestens ein Charger mit einem Ladepunkt" }, 400);
      const review = str(s.review_url, 400);
      if (review && !/^https:\/\//.test(review)) return json({ error: "Google-Link muss mit https:// beginnen" }, 400);
      const x = s.extras || {};
      const row = {
        id, project_id: projectId, name: str(s.name, 120), address: str(s.address, 200), chargers, connectors: flat, review_url: review,
        lat: num(s.lat), lng: num(s.lng), notify_email: str(s.notify_email, 300), active: s.active !== false, updated_at: new Date().toISOString(),
        extras: {
          parking_info: str(x.parking_info, 2000) || "", tariff_info: str(x.tariff_info, 2000) || "", customer_info: str(x.customer_info, 2000) || "",
          project_name: str(x.project_name, 120) || "", sanitary: !!x.sanitary, cpms: str(x.cpms, 80) || "", ocpp: str(x.ocpp, 20) || "",
          comms: str(x.comms, 60) || "", payment: str(x.payment, 80) || "", inventory_note: str(x.inventory_note, 1000) || "",
          nearby: (Array.isArray(x.nearby) ? x.nearby : []).slice(0, 40).map((f: any) => ({
            cat: /^[a-z]{2,10}$/.test(String(f?.cat)) ? f.cat : "other", name: str(f?.name, 80) || "", sub: str(f?.sub, 80) || "",
            d: Number.isFinite(+f?.d) && f?.d !== null && f?.d !== "" ? Math.max(0, Math.min(50000, Math.round(+f.d))) : null,
            oh: str(f?.oh, 80) || "", note: str(f?.note, 120) || "",
            lat: Number.isFinite(+f?.lat) && f?.lat !== null ? +(+f.lat).toFixed(6) : null,
            lon: Number.isFinite(+f?.lon) && f?.lon !== null ? +(+f.lon).toFixed(6) : null, own: f?.own ? 1 : 0,
          })).filter((f: any) => f.name),
          nearby_at: typeof x.nearby_at === "string" && !isNaN(Date.parse(x.nearby_at)) ? x.nearby_at : null,
          inventory: (Array.isArray(x.inventory) ? x.inventory : []).slice(0, 150).map((f: any) => ({
            c: str(f?.c, 30) || "sonst", b: str(f?.b, 60) || "", n: str(f?.n, 160) || "", q: Math.max(1, Math.min(9999, Math.round(+f?.q || 1))),
            x: !!f?.x, note: str(f?.note, 200) || "", art: str(f?.art, 40) || "",
          })).filter((f: any) => f.n),
        },
      };
      const original = str(s.original_id, 40);
      if (original && original !== id) return json({ error: "Die Stations-ID kann nachträglich nicht geändert werden (QR-Codes zeigen darauf)." }, 400);
      let error: any;
      if (original) {
        const r = await T_("charge_stations").update(row).eq("tenant_id", T).eq("id", original).select("id");
        error = r.error;
        if (!error && !(r.data || []).length) return json({ error: "Projekt nicht gefunden" }, 404);
      } else {
        if (ctx.tenant.status === "trial") {
          const { data: cnt } = await T_("charge_stations").select("id").eq("tenant_id", T);
          if ((cnt || []).length >= TRIAL_STATIONS)
            return json({ error: `Im Testmodus sind höchstens ${TRIAL_STATIONS} Standorte möglich – für mehr bitte die Freischaltung anfragen.` }, 400);
        }
        error = (await T_("charge_stations").insert({ ...row, tenant_id: T })).error;
      }
      if (error) return json({ error: /duplicate|unique/i.test(error.message) ? "Stations- oder Projekt-ID ist schon vergeben" : error.message }, 400);
      return json({ ok: true, station: row });
    }
    if (action === "delete") {
      const id = str(b.id, 40);
      if (!id) return json({ error: "ID fehlt" }, 400);
      const { count } = await T_("charge_support_sessions").select("id", { count: "exact", head: true }).eq("tenant_id", T).eq("station_id", id);
      if (count) {
        await T_("charge_stations").update({ active: false, updated_at: new Date().toISOString() }).eq("tenant_id", T).eq("id", id);
        return json({ ok: true, deactivated: true });
      }
      const { error } = await T_("charge_stations").delete().eq("tenant_id", T).eq("id", id);
      if (error) throw new Error(error.message);
      return json({ ok: true, deleted: true });
    }

    // ── QR-Aufrufe (Sitzungen) ────────────────────────────────────────
    if (action === "sessions") {
      let q = simQ(T_("charge_support_sessions")
        .select("id,station_id,connector,started_at,last_event_at,outcome,ticket_no,ticket_status,contact,event_count,lang").eq("tenant_id", T))
        .order("started_at", { ascending: false }).limit(Math.min(Number(b.limit) || 50, 200));
      if (str(b.station, 40)) q = q.eq("station_id", b.station);
      if (day(b.from)) q = q.gte("started_at", day(b.from));
      if (day(b.to, true)) q = q.lte("started_at", day(b.to, true));
      if (b.only_tickets) q = q.not("ticket_no", "is", null);
      if (TICKET_STATUS.includes(b.status)) q = q.eq("ticket_status", b.status).not("ticket_no", "is", null);
      const term = str(b.q, 80);
      if (term) {
        const clean = term.replace(/[^A-Za-z0-9@._+*\- ]/g, "").trim();
        if (clean) {
          const pat = `*${clean.replace(/[*\s]+/g, "*")}*`;
          const { data: sts } = await T_("charge_stations").select("id,project_id,connectors").eq("tenant_id", T);
          const stIds = (sts || []).filter((s: any) => String(s.project_id || "").toLowerCase() === clean.toLowerCase() || s.id.toLowerCase() === clean.toLowerCase()).map((s: any) => s.id);
          const norm = (v: string) => v.toUpperCase().replace(/[^A-Z0-9]/g, "");
          const evseHits: { id: string; n: number }[] = [];
          if (norm(clean).length >= 3) for (const s of sts || []) for (const c of s.connectors || []) if (c.evse && norm(c.evse).includes(norm(clean))) evseHits.push({ id: s.id, n: c.n });
          const ors = [`ticket_no.ilike.${pat}`, `contact.ilike.${pat}`];
          const { data: ev } = await T_("charge_support_events").select("session_id").eq("tenant_id", T).in("type", ["ticket_submit", "incident_plus"])
            .ilike("data->>ticketNo", pat.replace(/\*/g, "%")).limit(50);
          const sids = [...new Set((ev || []).map((x: any) => x.session_id))];
          if (sids.length) ors.push(`id.in.(${sids.join(",")})`);
          if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(clean)) ors.push(`id.eq.${clean}`);
          if (stIds.length) ors.push(`station_id.in.(${stIds.join(",")})`);
          for (const h of evseHits.slice(0, 20)) ors.push(`and(station_id.eq.${h.id},connector.eq.${h.n})`);
          q = q.or(ors.join(","));
        }
      }
      const { data: rows, error } = await q;
      if (error) throw new Error(error.message);
      const ids = (rows || []).map((r: any) => r.id);
      const tickets: Record<string, string[]> = {};
      if (ids.length) {
        const { data: ev } = await T_("charge_support_events").select("session_id,data").eq("tenant_id", T).in("type", ["ticket_submit", "incident_plus"]).in("session_id", ids);
        for (const e of ev || []) { const no = e.data?.ticketNo; if (no) { tickets[e.session_id] ||= []; if (!tickets[e.session_id].includes(no)) tickets[e.session_id].push(no); } }
      }
      const nos = [...new Set(Object.values(tickets).flat())];
      const status: Record<string, string> = {};
      if (nos.length) for (const i of (await simQ(T_("charge_support_incidents").select("ticket_no,status").eq("tenant_id", T)).in("ticket_no", nos)).data || []) status[i.ticket_no] = i.status;
      return json({ sessions: (rows || []).map((r: any) => ({ ...r, tickets: (tickets[r.id] || []).map((no) => ({ no, status: status[no] || "neu" })) })) });
    }
    if (action === "session") {
      const id = str(b.id, 40);
      const { data: s } = await simQ(T_("charge_support_sessions").select("*").eq("tenant_id", T)).eq("id", id).maybeSingle();
      if (!s) return json({ error: "Nicht gefunden" }, 404);
      const { data: events } = await T_("charge_support_events").select("at,type,connector,data").eq("tenant_id", T).eq("session_id", id).order("at").limit(1000);
      const { data: mails } = await T_("charge_support_mails").select("created_at,kind,recipient,subject,status,error").eq("tenant_id", T).eq("session_id", id).order("created_at");
      const photos: any[] = [];
      for (const e of events || []) {
        const p = e.data?.photo;
        if (typeof p === "string" && p.includes("/")) {
          const { data } = await db.storage.from("charge-support").createSignedUrl(p, 3600);
          if (data?.signedUrl) photos.push({ path: p, url: data.signedUrl });
        }
      }
      const customer = s.customer_id ? (await db.rpc("charge_cust_json", { p_id: s.customer_id, p_tenant: T })).data : null;
      return json({ session: s, events: events || [], mails: mails || [], photos, customer });
    }
    if (action === "update_ticket") {
      const id = str(b.id, 40);
      const { data: s } = await simQ(T_("charge_support_sessions").select("id,notes").eq("tenant_id", T)).eq("id", id).maybeSingle();
      if (!s) return json({ error: "Nicht gefunden" }, 404);
      const patch: any = {};
      if (TICKET_STATUS.includes(b.status)) patch.ticket_status = b.status;
      const note = str(b.note, 2000);
      if (note || patch.ticket_status) patch.notes = [...(Array.isArray(s.notes) ? s.notes : []), { at: new Date().toISOString(), text: note || "", status: patch.ticket_status || null }].slice(-200);
      if (!Object.keys(patch).length) return json({ ok: true });
      const { error } = await T_("charge_support_sessions").update(patch).eq("tenant_id", T).eq("id", id);
      if (error) throw new Error(error.message);
      return json({ ok: true, notes: patch.notes });
    }

    // ── Störungen ─────────────────────────────────────────────────────
    if (action === "incidents") {
      let q = simQ(T_("charge_support_incidents")
        .select("id,ticket_no,station_id,connector,flow,title,status,created_at,last_report_at,reports,subscribers,resolved_at,escalated_at").eq("tenant_id", T))
        .order("created_at", { ascending: false }).limit(200);
      if (b.filter === "open") q = q.neq("status", "erledigt"); else if (b.filter === "erledigt") q = q.eq("status", "erledigt");
      if (day(b.from)) q = q.gte("created_at", day(b.from));
      if (day(b.to, true)) q = q.lte("created_at", day(b.to, true));
      const term = str(b.q, 60);
      if (term) q = q.ilike("ticket_no", `%${term.replace(/[^A-Za-z0-9-]/g, "")}%`);
      const { data, error } = await q;
      if (error) throw new Error(error.message);
      return json({ incidents: (data || []).map((i: any) => ({ ...i, subscribers: (i.subscribers || []).length })) });
    }
    if (action === "search") {
      const term = str(b.q, 80);
      if (!term || term.length < 2) return json({ incidents: [], sessions: [], stations: [] });
      const { data, error } = await db.rpc("charge_admin_search", { q: term, d_from: day(b.from), d_to: day(b.to, true), lim: 40, p_tenant: T });
      if (error) throw new Error(error.message);
      return json(data);
    }
    if (action === "overview") {
      const to = day(b.to, true) || new Date().toISOString();
      const from = day(b.from) || new Date(Date.now() - 30 * 864e5).toISOString();
      const station = str(b.station, 40);
      let sq = T_("charge_stations").select("id,project_id,name,chargers,connectors,active").eq("tenant_id", T).eq("active", true).order("project_id");
      if (station) sq = sq.eq("id", station);
      let iq = simQ(T_("charge_support_incidents").select("ticket_no,station_id,connector,title,status,created_at,resolved_at,reports").eq("tenant_id", T))
        .lte("created_at", to).or(`resolved_at.is.null,resolved_at.gte.${from}`).limit(2000);
      if (station) iq = iq.eq("station_id", station);
      const [{ data: stations }, { data: incidents }, { data: daily, error }] = await Promise.all([sq, iq,
        db.rpc("charge_admin_daily", { d_from: from, d_to: to, station, p_tenant: T })]);
      if (error) throw new Error(error.message);
      return json({ from, to, now: new Date().toISOString(), stations: stations || [], incidents: incidents || [], daily: daily || [] });
    }
    if (action === "incident") {
      const no = str(b.ticket_no, 40);
      const { data: inc } = await simQ(T_("charge_support_incidents").select("*").eq("tenant_id", T)).eq("ticket_no", no).maybeSingle();
      if (!inc) return json({ error: "Nicht gefunden" }, 404);
      const { data: reports } = await T_("charge_support_events").select("session_id,at,type,data").eq("tenant_id", T)
        .in("type", ["ticket_submit", "incident_plus"]).eq("data->>ticketNo", no).order("at");
      const photos: any[] = [];
      for (const e of reports || []) {
        const p = e.data?.photo;
        if (typeof p === "string" && p.includes("/")) {
          const { data } = await db.storage.from("charge-support").createSignedUrl(p, 3600);
          if (data?.signedUrl) photos.push({ url: data.signedUrl });
        }
      }
      const sids = [...new Set((reports || []).map((e: any) => e.session_id))];
      const customers: Record<string, any> = {};
      if (sids.length) {
        const { data: ss } = await simQ(T_("charge_support_sessions").select("id,customer_id").eq("tenant_id", T)).in("id", sids).not("customer_id", "is", null);
        for (const s of ss || []) customers[s.id] = (await db.rpc("charge_cust_json", { p_id: s.customer_id, p_tenant: T })).data;
      }
      return json({ incident: inc, reports: reports || [], photos, customers });
    }
    if (action === "update_incident") {
      const no = str(b.ticket_no, 40);
      const { data: inc } = await simQ(T_("charge_support_incidents").select("*").eq("tenant_id", T)).eq("ticket_no", no).maybeSingle();
      if (!inc) return json({ error: "Nicht gefunden" }, 404);
      const st = TICKET_STATUS.includes(b.status) ? b.status : null;
      const note = str(b.note, 2000);
      const patch: any = {};
      if (st && st !== inc.status) {
        patch.status = st;
        patch.resolved_at = st === "erledigt" ? new Date().toISOString() : null;
        if (st !== "erledigt") { patch.reminded_at = null; patch.escalated_at = null; }
      }
      if (note || patch.status) patch.notes = [...(Array.isArray(inc.notes) ? inc.notes : []), { at: new Date().toISOString(), text: note || "", status: patch.status || null }].slice(-200);
      if (!Object.keys(patch).length) return json({ ok: true });
      const { error } = await T_("charge_support_incidents").update(patch).eq("tenant_id", T).eq("id", inc.id);
      if (error) return json({ error: error.code === "23505" ? "Für diesen Ladepunkt ist bereits eine andere Störung offen." : error.message }, 409);
      let informed = 0;
      if (patch.status === "erledigt") {
        const { data: station } = await T_("charge_stations").select("id,project_id,address,connectors,chargers").eq("tenant_id", T).eq("id", inc.station_id).maybeSingle();
        const brand = await brandName();
        for (const sub of Array.isArray(inc.subscribers) ? inc.subscribers : []) {
          const en = String(sub.lang || "de").startsWith("en");
          if (await sendMail(inc.first_session, "customer", sub.email,
            en ? `✅ Fixed: ${inc.ticket_no} – ${brand} Support` : `✅ Behoben: ${inc.ticket_no} – ${brand} Support`, fixedMail(en, inc, station, brand))) informed++;
        }
        await telegram(inc.first_session, `✅ Störung ${inc.ticket_no} auf „erledigt“ gesetzt${note ? ": " + note : ""}. Ladepunkt ist in der App wieder frei.${informed ? ` ${informed} Kunde(n) per Mail informiert.` : ""}`);
      } else if (patch.status) {
        await telegram(inc.first_session, `Status ${inc.ticket_no}: ${patch.status === "in_arbeit" ? "in Bearbeitung" : patch.status}${note ? " – " + note : ""}`);
      }
      return json({ ok: true, informed });
    }

    // ── Kunden (CRM) ──────────────────────────────────────────────────
    if (action === "customers") {
      const { data, error } = await db.rpc("charge_admin_customers", { q: str(b.q, 80), lim: 300, p_tenant: T });
      if (error) throw new Error(error.message);
      return json({ customers: (data || []).filter(simOk) });
    }
    if (action === "customer") {
      const id = str(b.id, 40);
      if (!id || !/^[0-9a-f-]{36}$/i.test(id)) return json({ error: "ID fehlt" }, 400);
      const { data, error } = await db.rpc("charge_admin_customer", { p_id: id, p_tenant: T });
      if (error) throw new Error(error.message);
      return data ? json({ customer: data }) : json({ error: "Nicht gefunden" }, 404);
    }
    if (action === "save_customer") {
      const c = b.customer || {};
      if (c.email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(c.email).trim())) return json({ error: "E-Mail ungültig" }, 400);
      const { data, error } = await db.rpc("charge_admin_save_customer", { p: {
        id: str(c.id, 40), name: str(c.name, 120), company: str(c.company, 120), email: str(c.email, 200), phone: str(c.phone, 60), notes: str(c.notes, 4000),
        cards: (Array.isArray(c.cards) ? c.cards.slice(0, 200) : []).map((k: any) => ({ card_no: str(k?.card_no, 60), emsp: str(k?.emsp, 80),
          status: ["aktiv", "gesperrt", "unbekannt"].includes(k?.status) ? k.status : "aktiv" })),
      }, p_tenant: T });
      if (error) return json({ error: /email/.test(error.message) && /unique|duplicate/.test(error.message) ? "Diese E-Mail gehört schon zu einem anderen Kunden" : error.message }, 400);
      return json({ ok: true, customer: data });
    }
    if (action === "delete_customer") {
      const id = str(b.id, 40);
      if (!id || !/^[0-9a-f-]{36}$/i.test(id)) return json({ error: "ID fehlt" }, 400);
      const { error } = await T_("charge_customers").delete().eq("tenant_id", T).eq("id", id);
      if (error) throw new Error(error.message);
      return json({ ok: true });
    }
    if (action === "import_customers") {
      const rows = (Array.isArray(b.rows) ? b.rows.slice(0, 5000) : []).map((r: any) => ({
        name: str(r?.name, 120), company: str(r?.company, 120), email: str(r?.email, 200), phone: str(r?.phone, 60), notes: str(r?.notes, 1000),
        card_no: str(r?.card_no, 60), emsp: str(r?.emsp, 80),
        status: ["aktiv", "gesperrt", "unbekannt"].includes(String(r?.status || "").toLowerCase()) ? String(r.status).toLowerCase() : "aktiv",
      }));
      if (!rows.length) return json({ error: "Keine Zeilen" }, 400);
      const { data, error } = await db.rpc("charge_admin_import_customers", { p_rows: rows, p_tenant: T });
      if (error) return json({ error: error.message }, 400);
      return json({ ok: true, ...data });
    }

    // ── Standortfotos ─────────────────────────────────────────────────
    if (["upload_image", "delete_image", "list_images", "set_hero"].includes(action)) {
      const id = str(b.id, 40);
      if (!id || !ID_RE.test(id)) return json({ error: "Stations-ID fehlt" }, 400);
      // Fotos nur für eigene Stationen (eine noch nicht gespeicherte neue ID ist erlaubt)
      const { data: holder } = await T_("charge_stations").select("tenant_id").eq("id", id).maybeSingle();
      if (holder && holder.tenant_id !== T) return json({ error: "Projekt nicht gefunden" }, 404);
      await db.storage.createBucket("charge-public", { public: true, fileSizeLimit: 4 * 1024 * 1024 }).catch(() => {});
      const pub = (p: string) => db.storage.from("charge-public").getPublicUrl(p).data.publicUrl;
      const galleryPath = (p: unknown) => typeof p === "string" && new RegExp(`^stations/${id.replace(/[.]/g, "\\.")}/g-[A-Za-z0-9-]{4,40}\\.jpg$`).test(p) ? p : null;
      if (action === "list_images") {
        const { data } = await db.storage.from("charge-public").list(`stations/${id}`, { limit: 100, sortBy: { column: "created_at", order: "asc" } });
        return json({ images: (data || []).filter((f: any) => /^g-.*\.jpg$/.test(f.name)).map((f: any) => ({ path: `stations/${id}/${f.name}`, url: pub(`stations/${id}/${f.name}`) })),
          hero: pub(`stations/${id}.jpg`) });
      }
      if (action === "set_hero") {
        const p = galleryPath(b.path);
        if (!p) return json({ error: "Bild fehlt" }, 400);
        const { data: file, error: de } = await db.storage.from("charge-public").download(p);
        if (de || !file) return json({ error: "Bild nicht gefunden" }, 404);
        const { error } = await db.storage.from("charge-public").upload(`stations/${id}.jpg`, new Uint8Array(await file.arrayBuffer()), { contentType: "image/jpeg", upsert: true, cacheControl: "300" });
        if (error) throw new Error(error.message);
        return json({ ok: true, url: pub(`stations/${id}.jpg`) + "?v=" + Date.now() });
      }
      if (action === "delete_image") {
        const p = galleryPath(b.path);
        await db.storage.from("charge-public").remove([p || `stations/${id}.jpg`]);
        return json({ ok: true });
      }
      const target = b.gallery ? `stations/${id}/g-${Date.now().toString(36)}-${crypto.randomUUID().slice(0, 4)}.jpg` : `stations/${id}.jpg`;
      const m = String(b.data || "").match(/^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/);
      if (!m) return json({ error: "Bitte ein Foto (JPEG) wählen" }, 400);
      const raw = atob(m[1]);
      if (raw.length > 4 * 1024 * 1024) return json({ error: "Bild zu groß (max. 4 MB)" }, 400);
      const bytes = new Uint8Array(raw.length);
      for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
      const { error } = await db.storage.from("charge-public").upload(target, bytes, { contentType: "image/jpeg", upsert: true, cacheControl: "300" });
      if (error) throw new Error(error.message);
      if (b.gallery && b.hero) await db.storage.from("charge-public").upload(`stations/${id}.jpg`, bytes, { contentType: "image/jpeg", upsert: true, cacheControl: "300" });
      return json({ ok: true, path: target, url: pub(target) + "?v=" + Date.now() });
    }

    // ── Benutzerkonten ────────────────────────────────────────────────
    if (action === "me") {
      const { data: tn } = await db.from("charge_tenants").select("id,name,brand").eq("id", T).maybeSingle();
      return json({ tenant: T, tenant_name: tn?.name || null, brand: publicBrand(tn?.brand, tn?.name), role: ctx.role, role_label: ROLES[ctx.role],
        user: ctx.user, shared_login: !ctx.user, roles: ROLES, platform: ctx.platform, tenant_status: ctx.tenant.status,
        shared_login_allowed: ctx.tenant.shared_login, trial_station_limit: TRIAL_STATIONS });
    }
    if (action === "me_password") {
      if (!ctx.user) return json({ error: "Nur für persönliche Konten – das gemeinsame Passwort ändert ein Administrator unten." }, 400);
      const { data: u } = await db.from("charge_admin_users").select("pw_hash").eq("id", ctx.user.id).maybeSingle();
      if (!(await verifyPassword(b.old, u?.pw_hash))) return json({ error: "Altes Passwort falsch" }, 401);
      const pw = String(b.new || "");
      if (pw.length < 10) return json({ error: "Neues Passwort: mindestens 10 Zeichen" }, 400);
      await db.from("charge_admin_users").update({ pw_hash: await hashPassword(pw), updated_at: new Date().toISOString() }).eq("id", ctx.user.id);
      return json({ ok: true });
    }
    if (action === "users_list") {
      const { data } = await db.from("charge_admin_users").select("*").eq("tenant_id", T).order("created_at");
      return json({ users: (data || []).map(userOut), roles: ROLES });
    }
    const sendInvite = async (u: any, again = false) => {
      const c = await newCode();
      await db.from("charge_admin_users").update({ invite_hash: c.hash, invite_expires: new Date(Date.now() + 7 * 864e5).toISOString() }).eq("id", u.id);
      const brand = await brandName();
      const by = ctx.user?.name || ctx.user?.email || "Ihr Administrator";
      return plainMail(db, T, u.email, again ? "Erinnerung: Ihr Zugang zum Dashboard" : `Einladung zum ${brand} Dashboard`,
        codeMail(brand, `Willkommen${u.name ? ", " + u.name : ""}!`, `${esc(by)} hat Ihnen einen Zugang zum Betreiber-Dashboard eingerichtet (Rolle: <b>${esc(ROLES[u.role] || u.role)}</b>). Bitte legen Sie Ihr Passwort fest.`,
          `${DASH_URL}#setpw=${c.code}`, "7 Tage"));
    };
    if (action === "user_save") {
      const x = b.user || {};
      const role = ROLES[x.role] ? x.role : "dispo";
      const name = str(x.name, 120);
      const id = typeof x.id === "string" && /^[0-9a-f-]{36}$/i.test(x.id) ? x.id : null;
      if (id) {
        const { data: u } = await db.from("charge_admin_users").select("*").eq("id", id).eq("tenant_id", T).maybeSingle();
        if (!u) return json({ error: "Benutzer nicht gefunden" }, 404);
        const active = x.active !== false;
        if (ctx.user?.id === id && (role !== "admin" || !active)) return json({ error: "Eigene Rolle und eigenen Zugang bitte nicht selbst entziehen" }, 400);
        await db.from("charge_admin_users").update({ name, role, active, updated_at: new Date().toISOString(), ...(active ? {} : { invite_hash: null, invite_expires: null }) }).eq("id", id).eq("tenant_id", T);
        return json({ ok: true });
      }
      const email = String(x.email || "").trim().toLowerCase().slice(0, 200);
      if (!EMAIL_RE.test(email)) return json({ error: "Bitte eine gültige E-Mail angeben" }, 400);
      if (limited(`invite:${T}`, 50)) return json({ error: "Zu viele Einladungen – bitte später erneut." }, 429);
      const { data: ex } = await db.from("charge_admin_users").select("id").eq("email", email).maybeSingle();
      if (ex) return json({ error: "Für diese E-Mail gibt es schon ein Konto" }, 400);
      const { data: u, error } = await db.from("charge_admin_users").insert({ tenant_id: T, email, name, role, active: true, approval: "ok", created_by: ctx.user?.id || null }).select("*").single();
      if (error) throw new Error(error.message);
      const mailed = await sendInvite(u);
      return json({ ok: true, id: u.id, mailed });
    }
    if (action === "user_approve") {
      const { data: u } = await db.from("charge_admin_users").select("*").eq("id", String(b.id || "")).eq("tenant_id", T).maybeSingle();
      if (!u || u.approval !== "pending") return json({ error: "Keine offene Anfrage" }, 404);
      const brand = await brandName();
      if (!b.approve) {
        await db.from("charge_admin_users").delete().eq("id", u.id).eq("tenant_id", T);
        if (u.email_verified_at) await plainMail(db, T, u.email, "Ihre Zugangsanfrage", simpleMail(brand, "Zugangsanfrage abgelehnt",
          `Ihre Anfrage für das ${esc(brand)} Dashboard wurde nicht freigegeben.${str(b.note, 300) ? "<br>Hinweis: " + esc(str(b.note, 300)) : ""} Bei Fragen wenden Sie sich bitte an Ihren Ansprechpartner.`));
        return json({ ok: true, removed: true });
      }
      if (!u.email_verified_at) return json({ error: "Die E-Mail-Adresse ist noch nicht bestätigt" }, 400);
      const role = ROLES[b.role] ? b.role : "viewer";
      const now = new Date().toISOString();
      await db.from("charge_admin_users").update({ approval: "ok", role, approved_by: ctx.user?.id || null, approved_at: now, updated_at: now }).eq("id", u.id).eq("tenant_id", T);
      await plainMail(db, T, u.email, "Ihr Zugang ist freigegeben", simpleMail(brand, "Zugang freigegeben",
        `Ihr Zugang zum ${esc(brand)} Dashboard ist freigegeben (Rolle: <b>${esc(ROLES[role])}</b>). Sie können sich jetzt mit Ihrer E-Mail und Ihrem Passwort anmelden.`, DASH_URL, "Anmelden"));
      return json({ ok: true });
    }
    if (action === "signup_get") {
      const c = await signupCfg(db, T);
      return json({ ...c, link: `${DASH_URL}#join=${T}` });
    }
    if (action === "signup_save") {
      const domains = [...new Set((Array.isArray(b.domains) ? b.domains : String(b.domains || "").split(/[\s,;]+/))
        .map((x: unknown) => String(x || "").trim().toLowerCase().replace(/^@/, "")).filter(Boolean))].slice(0, 20) as string[];
      const bad = domains.filter((d) => !DOMAIN_RE.test(d) || FREEMAIL.has(d));
      if (bad.length) return json({ error: `Nicht als Firmen-Domain geeignet: ${bad.join(", ")}` }, 400);
      // Eine Domain darf nur zu einem Mandanten gehören (sonst wäre die Zuordnung mehrdeutig)
      const { data: rows } = await db.from("charge_support_config").select("tenant_id,value").eq("key", "ADMIN_SIGNUP_DOMAINS").neq("tenant_id", T);
      const taken = domains.filter((d) => (rows || []).some((r: any) => String(r.value || "").toLowerCase().split(",").map((x: string) => x.trim()).includes(d)));
      if (taken.length) return json({ error: `Bereits einem anderen Betreiber zugeordnet: ${taken.join(", ")}` }, 400);
      await setCfg(db, T, "ADMIN_SIGNUP", b.enabled ? "on" : "off");
      await setCfg(db, T, "ADMIN_SIGNUP_DOMAINS", domains.join(","));
      return json({ ok: true, ...(await signupCfg(db, T)), link: `${DASH_URL}#join=${T}` });
    }
    if (action === "user_invite") {
      const { data: u } = await db.from("charge_admin_users").select("*").eq("id", String(b.id || "")).eq("tenant_id", T).maybeSingle();
      if (!u || u.active === false) return json({ error: "Benutzer nicht gefunden oder gesperrt" }, 404);
      if (u.approval === "pending") return json({ error: "Offene Anfrage – bitte zuerst freigeben oder ablehnen" }, 400);
      if (limited(`invite:${T}`, 50)) return json({ error: "Zu viele Einladungen – bitte später erneut." }, 429);
      return json({ ok: true, mailed: await sendInvite(u, !!u.pw_hash) });
    }
    if (action === "user_delete") {
      const id = String(b.id || "");
      if (ctx.user?.id === id) return json({ error: "Das eigene Konto kann nicht gelöscht werden" }, 400);
      const { data: u } = await db.from("charge_admin_users").select("id").eq("id", id).eq("tenant_id", T).maybeSingle();
      if (!u) return json({ error: "Benutzer nicht gefunden" }, 404);
      await db.from("charge_admin_users").delete().eq("id", id).eq("tenant_id", T);
      return json({ ok: true });
    }

    // ── Branding (Whitelabel Schritt 4) ───────────────────────────────
    if (action === "brand_get") {
      const { data: tn } = await db.from("charge_tenants").select("name,brand").eq("id", T).maybeSingle();
      const b0 = publicBrand(tn?.brand, tn?.name);
      if (!tn?.brand?.hotline) b0.hotline = await cfg("HOTLINE"); // bisher nur als Einstellung gepflegt
      return json({ brand: b0 });
    }
    if (action === "brand_save") {
      const { data: tn } = await db.from("charge_tenants").select("brand").eq("id", T).maybeSingle();
      const nb = cleanBrand(b.brand || {}, tn?.brand || {});
      // Logo nur aus dem eigenen Speicherbereich (hochgeladen über brand_logo)
      if (nb.logo && !nb.logo.includes(`/charge-public/brands/${T}-`)) nb.logo = tn?.brand?.logo || null;
      const { error } = await db.from("charge_tenants").update({ brand: nb, updated_at: new Date().toISOString() }).eq("id", T);
      if (error) throw new Error(error.message);
      // Hotline wird auch von Kunden-Mails und KI-Chat (charge-support) gelesen
      if (nb.hotline) {
        const { data: ex } = await db.from("charge_support_config").select("key").eq("tenant_id", T).eq("key", "HOTLINE").maybeSingle();
        ex ? await db.from("charge_support_config").update({ value: nb.hotline, updated_at: new Date().toISOString() }).eq("tenant_id", T).eq("key", "HOTLINE")
          : await db.from("charge_support_config").insert({ tenant_id: T, key: "HOTLINE", value: nb.hotline, updated_at: new Date().toISOString() });
      }
      return json({ ok: true, brand: nb });
    }
    if (action === "brand_logo") {
      // PNG/JPEG/WebP (kein SVG – könnte Skripte enthalten), max. 1 MB
      const m = typeof b.data === "string" ? b.data.match(/^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/) : null;
      if (!m) return json({ error: "Bitte ein Bild als PNG, JPG oder WebP" }, 400);
      const raw = atob(m[2]);
      if (raw.length > 1024 * 1024) return json({ error: "Logo: höchstens 1 MB" }, 400);
      const bytes = new Uint8Array(raw.length);
      for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
      const sig = m[1] === "png" ? bytes[0] === 0x89 && bytes[1] === 0x50 : m[1] === "jpeg" ? bytes[0] === 0xff && bytes[1] === 0xd8 : raw.slice(8, 12) === "WEBP";
      if (!sig) return json({ error: "Die Datei ist kein gültiges Bild" }, 400);
      await db.storage.createBucket("charge-public", { public: true, fileSizeLimit: 4 * 1024 * 1024 }).catch(() => {});
      const path = `brands/${T}-${crypto.randomUUID().slice(0, 8)}.${m[1] === "jpeg" ? "jpg" : m[1]}`;
      const { error } = await db.storage.from("charge-public").upload(path, bytes, { contentType: `image/${m[1]}`, upsert: false, cacheControl: "86400" });
      if (error) throw new Error(error.message);
      const url = db.storage.from("charge-public").getPublicUrl(path).data.publicUrl;
      const { data: tn } = await db.from("charge_tenants").select("brand").eq("id", T).maybeSingle();
      const old = tn?.brand?.logo || "";
      const nb = { ...cleanBrand({}, tn?.brand || {}), logo: url };
      await db.from("charge_tenants").update({ brand: nb, updated_at: new Date().toISOString() }).eq("id", T);
      const oldPath = old.split("/charge-public/")[1];
      if (oldPath && oldPath.startsWith(`brands/${T}-`)) await db.storage.from("charge-public").remove([oldPath]).catch(() => {});
      return json({ ok: true, logo: url, brand: nb });
    }

    // ── Gemeinsamer Zugang an/aus (Administrator mit persönlichem Konto) ──
    if (action === "shared_login_set") {
      if (!ctx.user) return json({ error: "Bitte mit Ihrem persönlichen Administrator-Konto anmelden, um den gemeinsamen Zugang abzuschalten – sonst sperren Sie sich aus." }, 400);
      await db.from("charge_tenants").update({ shared_login: !!b.enabled, updated_at: new Date().toISOString() }).eq("id", T);
      return json({ ok: true, shared_login: !!b.enabled });
    }

    // ── Plattform-Verwaltung (nur Administratoren von Happy Charging) ──
    if (action.startsWith("pf_")) {
      if (!ctx.platform) return json(denied(ctx.role), 403);
      if (action === "pf_tenants") {
        const { data: ts } = await db.from("charge_tenants").select("id,name,brand,active,status,market_mode,shared_login,contact_email,notes,signup_source,created_at").order("created_at");
        const { data: st } = await db.from("charge_stations").select("tenant_id");
        const { data: us } = await db.from("charge_admin_users").select("tenant_id,role,approval,email,name,last_login_at");
        return json({ tenants: (ts || []).map((t: any) => {
          const users = (us || []).filter((u: any) => u.tenant_id === t.id);
          return { ...t, unverified: t.signup_source === "self" && t.active === false, stations: (st || []).filter((x: any) => x.tenant_id === t.id).length,
            users: users.length, admins: users.filter((u: any) => u.role === "admin" && u.approval !== "pending").map((u: any) => ({ email: u.email, name: u.name, last_login_at: u.last_login_at })),
            last_login_at: users.map((u: any) => u.last_login_at).filter(Boolean).sort().pop() || null };
        }) });
      }
      if (action === "pf_tenant_save") {
        const x = b.tenant || {};
        const id = String(x.id || "").trim().toLowerCase();
        if (!TENANT_RE.test(id)) return json({ error: "Kennung: 2–31 Zeichen, Kleinbuchstaben, Ziffern, Bindestrich" }, 400);
        const status = ["trial", "active", "suspended"].includes(x.status) ? x.status : "active";
        if (id === DEFAULT_TENANT && status !== "active") return json({ error: "Die Plattform selbst kann nicht gesperrt oder in den Testmodus gesetzt werden" }, 400);
        const { data: ex } = await db.from("charge_tenants").select("*").eq("id", id).maybeSingle();
        const row: any = { status, active: status !== "suspended", updated_at: new Date().toISOString(),
          market_mode: status === "active" && x.market_mode === "connected" ? "connected" : "intern", notes: str(x.notes, 500) };
        if (str(x.name, 80)) row.name = str(x.name, 80);
        if (typeof x.shared_login === "boolean") row.shared_login = x.shared_login;
        if (ex) {
          if (ex.signup_source === "self" && ex.active === false) return json({ error: "Registrierung noch unbestätigt – der Betreiber muss zuerst seine E-Mail bestätigen" }, 400);
          await db.from("charge_tenants").update(row).eq("id", id);
          return json({ ok: true, created: false });
        }
        if (!row.name) return json({ error: "Bitte einen Namen angeben" }, 400);
        const { error } = await db.from("charge_tenants").insert({ id, ...row, brand: { name: row.name.toUpperCase().slice(0, 60) }, signup_source: "platform", shared_login: false,
          contact_email: EMAIL_RE.test(String(x.contact_email || "")) ? String(x.contact_email).toLowerCase() : null });
        if (error) return json({ error: /duplicate|unique/i.test(error.message) ? "Diese Kennung ist schon vergeben" : error.message }, 400);
        return json({ ok: true, created: true });
      }
      if (action === "pf_tenant_invite") {
        // ersten (oder weiteren) Administrator eines Betreibers einladen
        const id = String(b.id || "");
        const { data: tn } = await db.from("charge_tenants").select("id,name,brand,active,signup_source").eq("id", id).maybeSingle();
        if (!tn) return json({ error: "Betreiber nicht gefunden" }, 404);
        const email = String(b.email || "").trim().toLowerCase().slice(0, 200);
        if (!EMAIL_RE.test(email)) return json({ error: "Bitte eine gültige E-Mail angeben" }, 400);
        const { data: ex } = await db.from("charge_admin_users").select("id").eq("email", email).maybeSingle();
        if (ex) return json({ error: "Für diese E-Mail gibt es schon ein Konto" }, 400);
        const c = await newCode();
        const { error } = await db.from("charge_admin_users").insert({ tenant_id: id, email, name: str(b.name, 120), role: "admin", active: true, approval: "ok",
          created_by: ctx.user?.id || null, invite_hash: c.hash, invite_expires: new Date(Date.now() + 7 * 864e5).toISOString() });
        if (error) throw new Error(error.message);
        const brand = tn.brand?.name || tn.name;
        const mailed = await plainMail(db, id, email, `Einladung zum ${brand} Dashboard`, codeMail(brand, `Willkommen${str(b.name, 120) ? ", " + str(b.name, 120) : ""}!`,
          `Für <b>${esc(tn.name)}</b> wurde ein Betreiber-Dashboard eingerichtet. Sie sind als <b>Administrator</b> eingetragen und können Standorte, Benutzer und Branding verwalten. Bitte legen Sie Ihr Passwort fest.`,
          `${DASH_URL}#setpw=${c.code}`, "7 Tage"));
        return json({ ok: true, mailed });
      }
      if (action === "pf_tenant_delete") {
        // nur unbestätigte Selbst-Registrierungen (ohne Daten) – alles andere wird gesperrt, nicht gelöscht
        const { data: tn } = await db.from("charge_tenants").select("id,active,signup_source").eq("id", String(b.id || "")).maybeSingle();
        if (!tn || !(tn.signup_source === "self" && tn.active === false)) return json({ error: "Nur unbestätigte Registrierungen können gelöscht werden – sonst bitte sperren" }, 400);
        await db.from("charge_admin_users").delete().eq("tenant_id", tn.id);
        await db.from("charge_tenants").delete().eq("id", tn.id);
        return json({ ok: true });
      }
      return json({ error: "Unbekannte Aktion" }, 400);
    }

    // ── Gemeinsames Passwort ändern (Administrator) ───────────────────
    if (action === "set_password") {
      if (!(await checkPassword(db, T, b.old))) return json({ error: "Altes Passwort falsch" }, 401);
      const pw = String(b.new || "");
      if (pw.length < 10) return json({ error: "Neues Passwort: mindestens 10 Zeichen" }, 400);
      const salt = hex(crypto.getRandomValues(new Uint8Array(8)).buffer);
      const value = salt + "$" + await sha256(salt + ":" + pw);
      const { data: ex } = await T_("charge_support_config").select("key").eq("tenant_id", T).eq("key", "ADMIN_PW_HASH").maybeSingle();
      const { error } = ex
        ? await T_("charge_support_config").update({ value, updated_at: new Date().toISOString() }).eq("tenant_id", T).eq("key", "ADMIN_PW_HASH")
        : await T_("charge_support_config").insert({ tenant_id: T, key: "ADMIN_PW_HASH", value, updated_at: new Date().toISOString() });
      if (error) throw new Error(error.message);
      return json({ ok: true });
    }

    return json({ error: "Unbekannte Aktion" }, 400);
  } catch (e) {
    console.error("charge-admin:", action, String((e as Error)?.message || e));
    return json({ error: "Serverfehler" }, 500);
  }
}

async function checkPassword(db: any, tenant: string, pw: unknown) {
  const { data } = await db.from("charge_support_config").select("value").eq("tenant_id", tenant).eq("key", "ADMIN_PW_HASH").maybeSingle();
  const stored = data?.value || "";
  if (!stored || typeof pw !== "string" || !pw) return false;
  const [salt, hash] = stored.split("$");
  return safeEqual(hash || "", await sha256(salt + ":" + pw));
}

Deno.serve(handle);
