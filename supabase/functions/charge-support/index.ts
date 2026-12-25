// ════════════════════════════════════════════════════════════════════════
// SUPABASE EDGE FUNCTION — charge-support: Kunden-App am QR-Code der Ladesäule
//
// Lesbare Neufassung der bis v14 nur komprimiert vorliegenden Funktion –
// gleiches Verhalten, zusätzlich mandantenfähig (siehe laden/WHITELABEL.md):
//   • Der Mandant ergibt sich aus der Station (charge_stations.tenant_id).
//     Besuche, Ereignisse, Störungen und Mails bekommen ihn mit.
//   • Einstellungen je Mandant (charge_support_config.tenant_id): Telegram-Gruppe,
//     Mail-Absender/-Empfänger, Hotline, KI-Chat. Plattformweite Schlüssel
//     (CRON_SECRET, TELEGRAM_WEBHOOK_SECRET, EXTRA_ORIGINS, SUMMARY_DELAY_MIN)
//     kommen aus dem Plattform-Mandanten „hc“.
//   • Ein Telegram-Bot für alle; jeder Mandant hat seine Gruppe. Antworten aus
//     einer Gruppe erreichen nur Kunden dieses Mandanten.
//   • Stations-IDs sind plattformweit eindeutig; eine Projekt-ID wird nur
//     akzeptiert, wenn sie eindeutig ist (Projekt-IDs gelten je Mandant).
//
// Aktionen (POST JSON): station · event · plus_one · poll · chat
//   sweep / tg_setup (Zeitplan, Header x-cron-key) · Telegram-Webhook
//   (Header x-telegram-bot-api-secret-token).
// Deployment: verify_jwt = false.
// ════════════════════════════════════════════════════════════════════════

import { createClient } from "npm:@supabase/supabase-js@2";

const BASE_ORIGINS = ["https://qar.gallery", "https://www.qar.gallery", "http://localhost:3000"];
const PHOTO_BUCKET = "charge-support";
const MAX_BODY = 6 * 1024 * 1024;
const MAX_PHOTO = 3 * 1024 * 1024;
const TZ = "Europe/Berlin";
const AI_MODEL = "claude-haiku-5-5";
const PLATFORM = "hc"; // Plattform-Mandant (plattformweite Schlüssel, Standard für unbekannte Stationen)
const PLATFORM_KEYS = ["CRON_SECRET", "TELEGRAM_WEBHOOK_SECRET", "EXTRA_ORIGINS", "SUMMARY_DELAY_MIN"];
const TG_TOKEN = Deno.env.get("TELEGRAM_BOT_TOKEN") || "";

const EVENT_LABEL: Record<string, string> = {
  page_open: "QR-Code gescannt / Seite geöffnet", connector_select: "Ladepunkt gewählt", tab: "Bereich gewechselt", flow_start: "Störung angeklickt",
  step_ok: "Schritt hat geholfen", step_fail: "Schritt hat NICHT geholfen", step_back: "Zurück", solved: "✅ Problem gelöst", feedback: "Bewertung",
  ticket_open: "Störungsformular geöffnet", ticket_submit: "🧾 Störung gemeldet", danger_open: "⚠️ Beschädigung / Gefahr gewählt",
  hotline_click: "📞 Hotline-Anruf gestartet", hotline_copy: "Stations-ID kopiert", chat_open: "Chat geöffnet", chat_user: "💬 Kunde",
  chat_bot: "🤖 Assistent", chat_team: "👩‍🔧 Team (Telegram)", lang: "Sprache gewechselt", known_shown: "Hinweis „Störung bekannt“ angezeigt",
  incident_plus: "➕ Bekannte Störung bestätigt",
};
const URGENT_EVENTS = new Set(["danger_open", "ticket_submit", "hotline_click"]);
const OUTCOME_RANK: Record<string, number> = { open: 0, chat: 1, solved: 2, hotline: 3, ticket: 4, danger: 5 };
const OUTCOME_OF: Record<string, string> = { solved: "solved", ticket_submit: "ticket", danger_open: "danger", hotline_click: "hotline", chat_user: "chat" };
const OUTCOME_LABEL: Record<string, string> = { open: "ohne Ergebnis verlassen", chat: "Chat genutzt", solved: "vom Kunden gelöst", hotline: "Hotline angerufen",
  ticket: "Störung gemeldet", danger: "GEFAHR / Beschädigung" };
const LIMITS: Record<string, number> = { plus_one: 30, station: 120, event: 400, chat: 60, poll: 2000, sweep: 120, tg_setup: 10 };

// ── Einstellungen (60 s Zwischenspeicher) ───────────────────────────────
let cfgCache: Record<string, Record<string, string>> = {};
let cfgAt = 0;
function cfg(tenant: string, key: string): string {
  const own = cfgCache[tenant]?.[key];
  if (own !== undefined) return own;
  if (PLATFORM_KEYS.includes(key) || tenant === PLATFORM) return cfgCache[PLATFORM]?.[key] ?? Deno.env.get(key) ?? "";
  return ""; // Mandanten erben keine Gruppen/Empfänger eines anderen Mandanten
}

// ── Hilfen ──────────────────────────────────────────────────────────────
const hits = new Map<string, number[]>();
function limited(key: string, limit: number) {
  const now = Date.now(), list = (hits.get(key) || []).filter((t) => now - t < 36e5);
  if (list.length >= limit) return true;
  list.push(now); hits.set(key, list); return false;
}
const str = (v: unknown, max: number) => { if (typeof v !== "string") return null; const t = v.trim(); return t ? t.slice(0, max) : null; };
const isUuid = (v: unknown) => typeof v === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const isStationRef = (v: unknown) => typeof v === "string" && /^[A-Za-z0-9._-]{3,40}$/.test(v);
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" } as any)[c]);
const fmt = (d: string) => new Date(d).toLocaleString("de-DE", { timeZone: TZ, dateStyle: "short", timeStyle: "medium" });
const isEmail = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v);

let simKey: CryptoKey | null = null;
async function isSimToken(tok: unknown) {
  if (typeof tok !== "string" || !tok.includes(".") || tok.length > 400) return false;
  const enc = new TextEncoder();
  simKey ||= await crypto.subtle.importKey("raw", await crypto.subtle.digest("SHA-256", enc.encode("charge-sim-v1:" + Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"))),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const [p, sig] = tok.split(".");
  const want = Array.from(new Uint8Array(await crypto.subtle.sign("HMAC", simKey, enc.encode(p)))).map((x) => x.toString(16).padStart(2, "0")).join("");
  if (want.length !== sig.length) return false;
  let r = 0; for (let i = 0; i < want.length; i++) r |= want.charCodeAt(i) ^ sig.charCodeAt(i);
  if (r) return false;
  try { return JSON.parse(atob(p.replace(/-/g, "+").replace(/_/g, "/"))).e > Date.now(); } catch { return false; }
}

async function telegramApi(method: string, body: unknown) {
  if (!TG_TOKEN) return null;
  try {
    const j = await (await fetch(`https://api.telegram.org/bot${TG_TOKEN}/${method}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })).json();
    if (!j.ok) console.error("telegram", method, JSON.stringify(j).slice(0, 300));
    return j.ok ? j.result : null;
  } catch (e) { console.error("telegram", method, String(e)); return null; }
}

// Ereignis-Daten aus der App: flach, begrenzt, ohne Foto
function cleanData(d: unknown) {
  const out: Record<string, unknown> = {};
  if (!d || typeof d !== "object" || Array.isArray(d)) return out;
  for (const [k, v] of Object.entries(d).slice(0, 15)) {
    if (k === "photo") continue;
    const key = String(k).slice(0, 30);
    if (typeof v === "string") out[key] = v.slice(0, 2000);
    else if (typeof v === "number" || typeof v === "boolean") out[key] = v;
    else if (Array.isArray(v)) out[key] = v.slice(0, 20).map((x) => String(x).slice(0, 200));
  }
  return out;
}
function jpegBytes(v: unknown) {
  if (typeof v !== "string") return null;
  const m = v.match(/^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/);
  if (!m) return null;
  const raw = atob(m[1]);
  if (raw.length > MAX_PHOTO) return null;
  const b = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) b[i] = raw.charCodeAt(i);
  return b[0] === 0xff && b[1] === 0xd8 ? b : null;
}
const toB64 = (b: Uint8Array) => { let s = ""; for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode(...b.subarray(i, i + 32768)); return btoa(s); };

function describe(type: string, d: any): string {
  switch (type) {
    case "connector_select": return d.label || (d.charger_label ? `${d.charger_label}` : `Ladepunkt ${d.cp ?? ""}`);
    case "tab": return ({ help: "Störung", chat: "Chat", call: "Hotline" } as any)[d.tab] || d.tab || "";
    case "flow_start": return d.title || d.flow || "";
    case "step_ok": case "step_fail": return `${d.flow_title ? d.flow_title + " · " : ""}Schritt ${d.n ?? ""}: ${d.step ?? ""}`;
    case "feedback": return d.value === 1 ? "👍 hilfreich" : "👎 nicht hilfreich";
    case "ticket_submit": return [d.ticketNo && `Vorgang ${d.ticketNo}`, d.name && `Name: ${d.name}`, (d.card || d.emsp) && `Ladekarte ${[d.emsp, d.card].filter(Boolean).join(" ")}`,
      d.desc && `„${d.desc}“`, d.contact && `Kontakt: ${d.contact}`, d.photo ? "📷 Foto angehängt" : ""].filter(Boolean).join(" · ");
    case "chat_user": case "chat_bot": return d.text || "";
    case "chat_team": return `${d.from ? d.from + ": " : ""}${d.text || ""}`;
    case "lang": return d.lang || "";
    case "incident_plus": return [d.ticketNo && `Vorgang ${d.ticketNo}`, d.email && `Info an ${d.email}`].filter(Boolean).join(" · ");
    case "known_shown": return d.ticketNo ? `Vorgang ${d.ticketNo}` : "";
    default: return d.title || d.step || "";
  }
}
const evseOf = (st: any, n: number | null) => ((st?.connectors || []).find((c: any) => c.n === n) || {}).evse || "";
function cpLabel(st: any, n: number | null) {
  if (n == null) return "–";
  const cps = st?.connectors || [], c = cps.find((x: any) => x.n === n);
  if (!c || !c.charger) return `LP ${n}`;
  const ch = (st?.chargers || []).find((x: any) => x.n === c.charger);
  const idx = cps.filter((x: any) => x.charger === c.charger).findIndex((x: any) => x.n === n) + 1;
  const multi = (st?.chargers || []).length > 1 || cps.some((x: any) => x.charger && x.charger !== c.charger);
  return `${multi ? (ch?.label || `Charger ${c.charger}`) + " · " : ""}LP ${idx}`;
}

function customerMail(a: any) {
  const t = a.en
    ? { h: "Thank you – we've received your report", p: "Our service team will check the charging point. Please quote your reference number if you contact us.", no: "Reference number", st: "Station", cp: "Connector", is: "Issue", hl: "Hotline", ft: "This is an automatic confirmation." }
    : { h: "Danke – wir haben Ihre Meldung erhalten", p: "Unser Service-Team prüft den Ladepunkt. Bitte nennen Sie Ihre Vorgangsnummer, wenn Sie uns kontaktieren.", no: "Vorgangsnummer", st: "Station", cp: "Ladepunkt", is: "Problem", hl: "Hotline", ft: "Dies ist eine automatische Bestätigung." };
  const row = (k: string, v: unknown) => v ? `<tr><td style="color:#666;padding:4px 14px 4px 0">${esc(k)}</td><td style="padding:4px 0"><b>${esc(v)}</b></td></tr>` : "";
  return `<!doctype html><html><body style="margin:0;background:#f4f6f5;font-family:Arial,Helvetica,sans-serif;color:#14201b">
  <div style="max-width:560px;margin:0 auto;padding:20px">
    <div style="font-size:20px;font-weight:bold;margin:6px 0 14px"><span style="color:#F08C00">⚡</span> ${esc(a.brand)} <span style="font-weight:normal">Support</span></div>
    <div style="background:#fff;border-radius:12px;padding:20px">
      <div style="font-size:18px;font-weight:bold;margin-bottom:8px">${esc(t.h)}</div>
      <div style="font-size:14px;line-height:1.5;color:#444;margin-bottom:14px">${a.existing ? esc(a.en ? "This fault was already known – your report has been added to it. " : "Diese Störung war bereits bekannt – Ihre Meldung wurde ergänzt. ") : ""}${esc(t.p)} ${esc(a.en ? "We'll e-mail you as soon as the connector works again." : "Sobald der Ladepunkt wieder funktioniert, informieren wir Sie per E-Mail.")}</div>
      <div style="font-size:13px;color:#666">${esc(t.no)}</div>
      <div style="font-family:Menlo,Consolas,monospace;font-size:24px;font-weight:bold;letter-spacing:1px;background:#e3f4ec;color:#08603d;border-radius:10px;padding:12px;text-align:center;margin:6px 0 16px">${esc(a.ticketNo)}</div>
      <table style="font-size:14px;line-height:1.5">
        ${row(t.st, (a.st?.project_id || a.stationId) + (a.st?.address ? " – " + a.st.address : ""))}
        ${row(t.cp, a.cpl.replace(/\bLP\b/, a.en ? "Connector" : "Ladepunkt") + (a.evse ? " · EVSE-ID " + a.evse : ""))}
        ${row(t.is, a.issue)}
        ${row(a.en ? "Charging card" : "Ladekarte", [a.emsp, a.card].filter(Boolean).join(" · "))}
        ${row(t.hl, a.hotline)}
      </table>
    </div>
    <div style="font-size:11px;color:#999;margin-top:12px;text-align:center">${esc(t.ft)}</div>
  </div></body></html>`;
}
function protocolMail(a: any) {
  const { headline, color, session: s, station: st, events, highlight } = a;
  const rows = events.map((e: any) => `<tr>
    <td style="padding:6px 10px;border-bottom:1px solid #eee;white-space:nowrap;color:#666;vertical-align:top">${esc(fmt(e.at).split(", ")[1] || fmt(e.at))}</td>
    <td style="padding:6px 10px;border-bottom:1px solid #eee;white-space:nowrap;vertical-align:top"><b>${esc(EVENT_LABEL[e.type] || e.type)}</b>${e.connector ? ` <span style="color:#888">${esc(cpLabel(st, e.connector))}</span>` : ""}</td>
    <td style="padding:6px 10px;border-bottom:1px solid #eee;vertical-align:top;white-space:pre-wrap">${esc(describe(e.type, e.data || {}))}</td></tr>`).join("");
  return `<!doctype html><html><body style="margin:0;background:#f4f6f5;font-family:Arial,Helvetica,sans-serif;color:#14201b">
  <div style="max-width:680px;margin:0 auto;padding:20px">
    <div style="background:${color};color:#fff;border-radius:12px 12px 0 0;padding:16px 20px;font-size:18px;font-weight:bold">${esc(headline)}</div>
    <div style="background:#fff;border-radius:0 0 12px 12px;padding:18px 20px">
      ${highlight ? `<div style="background:#fff6db;border-radius:8px;padding:12px 14px;margin-bottom:14px;white-space:pre-wrap">${highlight}</div>` : ""}
      <table style="font-size:14px;line-height:1.6;margin-bottom:14px">
        <tr><td style="color:#666;padding-right:14px">Station</td><td><b>${esc(s.station_id)}</b>${st?.name ? " – " + esc(st.name) : ""}${st?.project_id ? ` · Projekt-ID <b>${esc(st.project_id)}</b>` : ""}${s.station_known ? "" : " <span style='color:#b42318'>(nicht im System hinterlegt)</span>"}</td></tr>
        ${st?.address ? `<tr><td style="color:#666">Adresse</td><td>${esc(st.address)}</td></tr>` : ""}
        <tr><td style="color:#666">Ladepunkt</td><td><b>${esc(cpLabel(st, s.connector))}</b>${evseOf(st, s.connector) ? ` · EVSE-ID <b>${esc(evseOf(st, s.connector))}</b>` : ""}</td></tr>
        <tr><td style="color:#666">Ergebnis</td><td>${esc(OUTCOME_LABEL[s.outcome || "open"])}</td></tr>
        ${a.ticketNo || s.ticket_no ? `<tr><td style="color:#666">Vorgang</td><td><b>${esc(a.ticketNo || s.ticket_no)}</b></td></tr>` : ""}
        ${s.contact ? `<tr><td style="color:#666">Kontakt</td><td>${esc(s.contact)}</td></tr>` : ""}
        <tr><td style="color:#666">Besuch</td><td>${esc(fmt(s.started_at))} · ${events.length} Ereignisse</td></tr>
        <tr><td style="color:#666">Gerät</td><td style="color:#888;font-size:12px">${esc((s.user_agent || "").slice(0, 140))}</td></tr>
      </table>
      <div style="font-weight:bold;margin:8px 0">Protokoll</div>
      <table style="width:100%;border-collapse:collapse;font-size:13px">${rows}</table>
      <div style="color:#999;font-size:11px;margin-top:16px">Besuchs-ID ${esc(s.id)} · automatisch erzeugt vom Ladesäulen-Support</div>
    </div></div></body></html>`;
}

export async function handle(req: Request): Promise<Response> {
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  if (Date.now() - cfgAt > 60e3) {
    const { data } = await db.from("charge_support_config").select("tenant_id,key,value");
    if (data) {
      cfgCache = {};
      for (const r of data) (cfgCache[r.tenant_id || PLATFORM] ||= {})[r.key] = r.value;
      cfgAt = Date.now();
    }
  }
  const origins = [...BASE_ORIGINS, ...cfg(PLATFORM, "EXTRA_ORIGINS").split(",").map((x) => x.trim()).filter(Boolean)];
  const origin = req.headers.get("origin");
  const headers = {
    "Access-Control-Allow-Origin": origin && origins.includes(origin) ? origin : origins[0],
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, apikey, Authorization, x-cron-key",
    "Content-Type": "application/json", "Cache-Control": "no-store", Vary: "Origin",
  };
  const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers });
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers });
  if (req.method !== "POST") return json({ error: "Nur POST erlaubt" }, 405);
  if (Number(req.headers.get("content-length") || 0) > MAX_BODY) return json({ error: "Anfrage zu groß" }, 413);
  let b: any;
  try { b = JSON.parse(await req.text()); } catch { return json({ error: "Ungültiges JSON" }, 400); }

  const tenantName = async (t: string) => ((await db.from("charge_tenants").select("brand").eq("id", t).maybeSingle()).data?.brand?.name) || "HAPPY CHARGING";

  // ── Telegram-Webhook: Antworten des Service-Teams ─────────────────────
  const tgSecret = req.headers.get("x-telegram-bot-api-secret-token");
  if (tgSecret !== null) {
    const want = cfg(PLATFORM, "TELEGRAM_WEBHOOK_SECRET");
    if (!want || tgSecret !== want) return json({ ok: false }, 401);
    const m = b?.message;
    // Mandant aus der Gruppe ermitteln
    const chatTenant = m ? Object.entries(cfgCache).find(([, c]) => c.TELEGRAM_CHAT_ID && String(c.TELEGRAM_CHAT_ID) === String(m.chat?.id))?.[0] || null : null;
    if (m && typeof m.text === "string" && /^\/id(@\w+)?$/.test(m.text.trim())) {
      const isGroup = m.chat?.type === "group" || m.chat?.type === "supergroup";
      const platformChat = String(cfg(PLATFORM, "TELEGRAM_CHAT_ID") || "");
      // Wie bisher: die erste Gruppe wird automatisch Team-Gruppe der Plattform (hc). Weitere Mandanten richtet die Plattform ein.
      const adopt = isGroup && (!platformChat || !platformChat.startsWith("-"));
      if (adopt) {
        const { data: ex } = await db.from("charge_support_config").select("key").eq("tenant_id", PLATFORM).eq("key", "TELEGRAM_CHAT_ID").maybeSingle();
        const row = { value: String(m.chat.id), updated_at: new Date().toISOString() };
        if (ex) await db.from("charge_support_config").update(row).eq("tenant_id", PLATFORM).eq("key", "TELEGRAM_CHAT_ID");
        else await db.from("charge_support_config").insert({ tenant_id: PLATFORM, key: "TELEGRAM_CHAT_ID", ...row });
        cfgAt = 0;
      }
      await telegramApi("sendMessage", { chat_id: m.chat.id, ...(m.message_thread_id ? { message_thread_id: m.message_thread_id } : {}),
        text: `Chat-ID: ${m.chat.id} (${m.chat.type}${m.chat.is_forum ? ", Themen an" : ""})`
          + (adopt ? `\n✅ Als Team-Gruppe für den Ladesäulen-Support übernommen.` : chatTenant ? `\n✅ Das ist die aktive Team-Gruppe.` : "")
          + (isGroup && !m.chat.is_forum ? `\nTipp: In den Gruppeneinstellungen „Themen“ einschalten – dann bekommt jeder Kunde ein eigenes Thema.` : "") });
      return json({ ok: true });
    }
    if (!m || !chatTenant || m.from?.is_bot || typeof m.text !== "string" || m.text.startsWith("/")) return json({ ok: true });
    let sid: string | null = null;
    if (m.message_thread_id) {
      const { data } = await db.from("charge_support_sessions").select("id").eq("tenant_id", chatTenant).eq("tg_thread_id", m.message_thread_id).maybeSingle();
      sid = data?.id || null;
    }
    if (!sid && m.reply_to_message?.message_id) {
      const { data } = await db.from("charge_support_tg_map").select("session_id").eq("tenant_id", chatTenant).eq("tg_message_id", m.reply_to_message.message_id).maybeSingle();
      sid = data?.session_id || null;
    }
    if (!sid) return json({ ok: true });
    const from = [m.from?.first_name, m.from?.last_name].filter(Boolean).join(" ") || m.from?.username || "Team";
    const { data: s } = await db.from("charge_support_sessions").select("event_count,connector,outcome,human_takeover_at").eq("id", sid).single();
    await db.from("charge_support_events").insert({ tenant_id: chatTenant, session_id: sid, type: "chat_team", connector: s?.connector, data: { text: m.text.slice(0, 2000), from } });
    await db.from("charge_support_sessions").update({ last_event_at: new Date().toISOString(), event_count: (s?.event_count || 0) + 1, summary_sent_at: null,
      human_takeover_at: s?.human_takeover_at || new Date().toISOString() }).eq("id", sid);
    return json({ ok: true });
  }

  const action = b?.action;
  const sim = await isSimToken(b?.sim);
  if (!(action in LIMITS)) return json({ error: "Unbekannte Aktion" }, 400);
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  if (limited(`${action}:${ip}`, LIMITS[action])) return json({ error: "Zu viele Anfragen" }, 429);

  // Station über die plattformweit eindeutige ID, sonst über eine eindeutige Projekt-ID
  const COLS = "id,tenant_id,project_id,name,address,connectors,chargers,review_url,notify_email,active,extras";
  async function stationOf(ref: string) {
    if (!isStationRef(ref) && !/^[A-Za-z0-9._-]{1,40}$/.test(ref)) return null;
    const { data: byId } = await db.from("charge_stations").select(COLS).eq("id", ref).limit(1);
    if (byId?.[0]) return byId[0];
    const { data: byProject } = await db.from("charge_stations").select(COLS).eq("project_id", ref).limit(2);
    return byProject?.length === 1 ? byProject[0] : null;
  }
  async function openIncidents(stationId: string) {
    const { data } = await db.from("charge_support_incidents").select("ticket_no,connector,created_at,reports,flow")
      .eq("station_id", stationId).neq("status", "erledigt").gt("connector", 0).eq("is_sim", sim);
    return (data || []).map((i: any) => ({ cp: i.connector, since: i.created_at, reports: i.reports, flow: i.flow }));
  }
  const addSubscriber = (list: unknown, email: unknown, lang: string | null) => {
    const l = Array.isArray(list) ? list : [];
    return typeof email !== "string" || !email || l.some((x: any) => x.email === email) ? l : [...l, { email, lang: lang || "de", at: new Date().toISOString() }].slice(-50);
  };
  async function mail(tenant: string, kind: string, sessionId: string | null, subject: string, html: string, o: any = {}) {
    const key = Deno.env.get("RESEND_API_KEY"), from = cfg(tenant, "MAIL_FROM");
    const to = String(o.to || cfg(tenant, "NOTIFY_EMAIL") || "").split(",").map((x) => x.trim()).filter(Boolean);
    const log = async (status: string, error?: string) => await db.from("charge_support_mails").insert({ tenant_id: tenant, session_id: sessionId, kind, recipient: to.join(", "),
      subject, status, error: error?.slice(0, 1000) });
    if (sim || to.every((x) => /\.invalid$/i.test(x))) { await log("sim", "Simulation – nicht versendet"); return true; }
    if (!key || !from || !to.length) { await log("skipped", "RESEND_API_KEY / MAIL_FROM / NOTIFY_EMAIL fehlt"); return false; }
    try {
      const r = await fetch("https://api.resend.com/emails", { method: "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
        body: JSON.stringify({ from, to, subject, html, ...(o.replyTo ? { reply_to: o.replyTo } : {}), ...(o.attachments?.length ? { attachments: o.attachments } : {}) }) });
      if (r.ok) { await log("sent"); return true; }
      await log("failed", `${r.status} ${await r.text()}`); return false;
    } catch (e) { await log("failed", String(e)); return false; }
  }
  async function loadSession(id: string) {
    const { data: s } = await db.from("charge_support_sessions").select("*").eq("id", id).single();
    const { data: events } = await db.from("charge_support_events").select("at,type,connector,data").eq("session_id", id).order("at").limit(500);
    return { s, events: events || [], st: await stationOf(s.station_id) };
  }
  // Nachricht an die Team-Gruppe des Mandanten (je Besuch ein Forum-Thema)
  async function toTeam(sessionId: string, html: string) {
    if (sim || !TG_TOKEN) return;
    const { s, events, st } = await loadSession(sessionId);
    const tenant = s.tenant_id || PLATFORM, chat = cfg(tenant, "TELEGRAM_CHAT_ID");
    if (!chat) return;
    let thread = s.tg_thread_id;
    if (!thread && !s.tg_started_at) {
      await db.from("charge_support_sessions").update({ tg_started_at: new Date().toISOString() }).eq("id", sessionId);
      const topic = await telegramApi("createForumTopic", { chat_id: chat,
        name: `⚡ ${(st?.project_id || s.station_id) + " · " + cpLabel(st, s.connector)} · ${fmt(s.started_at).split(", ")[1]?.slice(0, 5) || ""}`.slice(0, 128) });
      if (topic?.message_thread_id) { thread = topic.message_thread_id; await db.from("charge_support_sessions").update({ tg_thread_id: thread }).eq("id", sessionId); }
      const log = events.filter((e: any) => !["chat_user", "chat_bot", "chat_team"].includes(e.type)).slice(-12)
        .map((e: any) => `${fmt(e.at).split(", ")[1]?.slice(0, 5)} ${esc(EVENT_LABEL[e.type] || e.type)}${describe(e.type, e.data || {}) ? " – " + esc(describe(e.type, e.data || {}).slice(0, 120)) : ""}`).join("\n");
      const intro = `<b>Neuer Kundenkontakt</b>\nStation <b>${esc(s.station_id)}</b>${st?.name ? " – " + esc(st.name) : ""}${st?.project_id ? `\nProjekt-ID <b>${esc(st.project_id)}</b>` : ""}\n${st?.address ? esc(st.address) + "\n" : ""}Ladepunkt <b>${esc(cpLabel(st, s.connector))}</b>${evseOf(st, s.connector) ? `\nEVSE-ID <code>${esc(evseOf(st, s.connector))}</code>` : ""}\n\n${log}\n\n<i>${thread ? "Antworten einfach hier im Thema schreiben – der Kunde sieht sie live." : "Zum Antworten bitte auf eine Kundennachricht „Antworten“ tippen."}</i>`;
      const sent = await telegramApi("sendMessage", { chat_id: chat, text: intro, parse_mode: "HTML", ...(thread ? { message_thread_id: thread } : {}) });
      if (sent?.message_id) await db.from("charge_support_tg_map").insert({ tenant_id: tenant, tg_message_id: sent.message_id, session_id: sessionId });
    }
    const prefix = thread ? "" : `<b>${esc((st?.project_id || s.station_id) + " · " + cpLabel(st, s.connector))}</b>\n`;
    const sent = await telegramApi("sendMessage", { chat_id: chat, text: prefix + html, parse_mode: "HTML", ...(thread ? { message_thread_id: thread } : {}) });
    if (sent?.message_id) await db.from("charge_support_tg_map").insert({ tenant_id: tenant, tg_message_id: sent.message_id, session_id: sessionId });
  }
  // Alle Ladepunkte eines Chargers gestört → „Charger aus“ eskalieren
  async function checkChargerDown(st: any, inc: any, sessionId: string) {
    const c = (st?.connectors || []).find((x: any) => x.n === inc.connector);
    if (!c?.charger) return;
    const siblings = (st.connectors || []).filter((x: any) => x.charger === c.charger).map((x: any) => x.n);
    if (siblings.length < 2) return;
    const { data: open } = await db.from("charge_support_incidents").select("id,ticket_no,connector,escalated_at")
      .eq("station_id", st.id).neq("status", "erledigt").eq("is_sim", sim).in("connector", siblings);
    if ((open || []).length < siblings.length || (open || []).some((x: any) => x.escalated_at)) return;
    await db.from("charge_support_incidents").update({ escalated_at: new Date().toISOString() }).in("id", open!.map((x: any) => x.id));
    const head = `🚨 ${(st.chargers || []).find((x: any) => x.n === c.charger)?.label || "Charger " + c.charger} komplett gestört`;
    const text = `Alle ${siblings.length} Ladepunkte dieses Chargers sind als gestört gemeldet:\n${open!.map((x: any) => `${cpLabel(st, x.connector)} – ${x.ticket_no}`).join("\n")}\nBitte Charger prüfen (Stromversorgung / Backend-Verbindung?).`;
    await toTeam(sessionId, `<b>${esc(head)}</b>\n${esc(text)}`);
    const { s, events } = await loadSession(sessionId);
    await mail(st.tenant_id || PLATFORM, "urgent", sessionId, `${head} · ${st.project_id || st.id}`,
      protocolMail({ headline: head, color: "#b42318", session: s, station: st, events, highlight: esc(text) }), { to: st.notify_email });
  }
  // Ereignis speichern (legt den Besuch beim ersten Ereignis an)
  async function record(sid: string, stationRef: string, cp: number | null, type: string, data: any, lang: string | null) {
    let { data: s } = await db.from("charge_support_sessions").select("*").eq("id", sid).maybeSingle();
    if (s && s.station_id !== stationRef) throw Object.assign(new Error("station mismatch"), { status: 400 });
    if (!s) {
      const st = await stationOf(stationRef);
      const ins = await db.from("charge_support_sessions").insert({ id: sid, tenant_id: st?.tenant_id || PLATFORM, station_id: stationRef, station_known: !!st, connector: cp,
        lang, user_agent: str(req.headers.get("user-agent"), 300), outcome: "open", is_sim: sim }).select("*").single();
      if (ins.error) throw new Error(ins.error.message);
      s = ins.data;
    }
    const outcome = OUTCOME_OF[type];
    const patch: any = { last_event_at: new Date().toISOString(), event_count: (s.event_count || 0) + 1, summary_sent_at: null };
    if (cp) patch.connector = cp;
    if (outcome && (OUTCOME_RANK[outcome] ?? 0) >= (OUTCOME_RANK[s.outcome || "open"] ?? 0)) patch.outcome = outcome;
    if (data.ticketNo) patch.ticket_no = data.ticketNo;
    if (data.contact) patch.contact = data.contact;
    await db.from("charge_support_sessions").update(patch).eq("id", sid);
    const ev = await db.from("charge_support_events").insert({ tenant_id: s.tenant_id || PLATFORM, session_id: sid, type, connector: cp, data });
    if (ev.error) throw new Error(ev.error.message);
    return s.tenant_id || PLATFORM;
  }

  try {
    // ── Station für die Kunden-App ────────────────────────────────────
    if (action === "station") {
      if (typeof b.station !== "string" || !/^[A-Za-z0-9._-]{1,40}$/.test(b.station)) return json({ station: null });
      const st = await stationOf(b.station);
      const { data: tn } = st ? await db.from("charge_tenants").select("active,brand").eq("id", st.tenant_id || PLATFORM).maybeSingle() : { data: null };
      if (!st || !st.active || tn?.active === false) return json({ station: null });
      return json({ station: { id: st.id, project_id: st.project_id, address: st.address, connectors: st.connectors,
        chargers: (st.chargers || []).map((c: any) => ({ n: c.n, label: c.label })), review_url: st.review_url || null, extras: st.extras || {},
        incidents: await openIncidents(st.id), brand: tn?.brand || null } });
    }

    // ── Zeitplan: Protokoll-Mails und Erinnerungen (alle Mandanten) ────
    if (action === "sweep") {
      const secret = cfg(PLATFORM, "CRON_SECRET");
      if (!secret || req.headers.get("x-cron-key") !== secret) return json({ error: "Nicht erlaubt" }, 401);
      const quietSince = new Date(Date.now() - (Number(cfg(PLATFORM, "SUMMARY_DELAY_MIN")) || 10) * 6e4).toISOString();
      const notOlder = new Date(Date.now() - 3 * 864e5).toISOString();
      const { data: due } = await db.from("charge_support_sessions").select("id,event_count,tenant_id").is("summary_sent_at", null)
        .lt("last_event_at", quietSince).gt("started_at", notOlder).eq("is_sim", false).limit(25);
      let sent = 0, skipped = 0;
      for (const d of due || []) {
        const { data: claimed } = await db.from("charge_support_sessions").update({ summary_sent_at: new Date().toISOString() }).eq("id", d.id).is("summary_sent_at", null).select("id");
        if (!claimed?.length) continue;
        const tenant = d.tenant_id || PLATFORM;
        if (d.event_count <= 1 && cfg(tenant, "MAIL_EMPTY_VISITS") !== "true") { skipped++; continue; }
        const { s, events, st } = await loadSession(d.id);
        const icon = ({ solved: "✅", ticket: "🧾", danger: "⚠️", hotline: "📞", chat: "💬", open: "ℹ️" } as any)[s.outcome] || "ℹ️";
        const subject = `${icon} Protokoll ${st?.project_id || s.station_id} · ${cpLabel(st, s.connector)} · ${OUTCOME_LABEL[s.outcome || "open"]}`;
        const color = s.outcome === "danger" ? "#b42318" : s.outcome === "solved" ? "#0a8f5a" : "#33413b";
        await mail(tenant, "summary", d.id, subject, protocolMail({ headline: `Kundenbesuch ${s.station_id} – ${OUTCOME_LABEL[s.outcome || "open"]}`, color, session: s, station: st, events }), { to: st?.notify_email });
        sent++;
      }
      const dayAgo = new Date(Date.now() - 24 * 36e5).toISOString();
      const { data: stale } = await db.from("charge_support_incidents").select("*").neq("status", "erledigt").eq("is_sim", false).lt("last_report_at", dayAgo)
        .or(`reminded_at.is.null,reminded_at.lt.${dayAgo}`).limit(20);
      let reminded = 0;
      for (const inc of stale || []) {
        await db.from("charge_support_incidents").update({ reminded_at: new Date().toISOString() }).eq("id", inc.id);
        const st = await stationOf(inc.station_id);
        const text = `⏰ Störung ${inc.ticket_no} (${st?.project_id || inc.station_id} · ${cpLabel(st, inc.connector)}) ist seit ${fmt(inc.created_at)} offen – seit 24 h keine neue Meldung. Noch aktuell? Sonst im Dashboard auf „erledigt“ setzen.`;
        if (inc.first_session) {
          await toTeam(inc.first_session, esc(text));
          await mail(inc.tenant_id || PLATFORM, "summary", inc.first_session, `⏰ Noch offen: ${inc.ticket_no} · ${st?.project_id || inc.station_id} · ${cpLabel(st, inc.connector)}`,
            `<div style="font-family:Arial,sans-serif;font-size:15px;max-width:560px;padding:20px">${esc(text)}<br><br><a href="https://qar.gallery/laden/admin/">Zum Dashboard</a></div>`, { to: st?.notify_email });
        }
        reminded++;
      }
      return json({ sent, skipped, reminded });
    }
    if (action === "tg_setup") {
      const secret = cfg(PLATFORM, "CRON_SECRET");
      if (!secret || req.headers.get("x-cron-key") !== secret) return json({ error: "Nicht erlaubt" }, 401);
      const hook = await telegramApi("setWebhook", { url: `${Deno.env.get("SUPABASE_URL")}/functions/v1/charge-support`, secret_token: cfg(PLATFORM, "TELEGRAM_WEBHOOK_SECRET"), allowed_updates: ["message"] });
      const chat = await telegramApi("getChat", { chat_id: cfg(PLATFORM, "TELEGRAM_CHAT_ID") });
      return json({ webhook: !!hook, chat: chat ? { title: chat.title, is_forum: !!chat.is_forum } : null });
    }

    // ── Ab hier: Aktionen eines Besuchs ───────────────────────────────
    if (!isUuid(b.sid) || !isStationRef(b.station)) return json({ error: "Ungültige Anfrage" }, 400);
    const sid = b.sid, stationRef = b.station;
    const cp = Number.isInteger(b.cp) && b.cp > 0 && b.cp < 200 ? b.cp : null;
    const lang = str(b.lang, 5);

    if (action === "event") {
      const type = String(b.type || "");
      if (!(type in EVENT_LABEL) || (type.startsWith("chat_") && type !== "chat_open") || type === "incident_plus") return json({ error: "Unbekanntes Ereignis" }, 400);
      const data: any = cleanData(b.data);
      let attachments: any[] = [], ticketNo: string | undefined, inc: any = null, existing = false;
      const st0 = await stationOf(stationRef);
      const tenant0 = st0?.tenant_id || PLATFORM;
      if (type === "ticket_submit") {
        const email = str(b.data?.email, 200); if (email && isEmail(email)) data.email = email; else delete data.email;
        const card = (str(b.data?.card, 60) || "").toUpperCase().replace(/\s+/g, ""); if (/^[A-Z0-9*\-]{4,40}$/.test(card)) data.card = card; else delete data.card;
        const emsp = str(b.data?.emsp, 60); if (emsp) data.emsp = emsp; else delete data.emsp;
        const name = str(b.data?.name, 80); if (name) data.name = name; else delete data.name;
        const findOpen = async () => cp ? (await db.from("charge_support_incidents").select("*").eq("station_id", stationRef).eq("connector", cp).neq("status", "erledigt").eq("is_sim", sim).maybeSingle()).data : null;
        inc = await findOpen();
        if (inc) existing = true;
        else {
          const no = `ST-${new Date().toISOString().slice(2, 10).replace(/-/g, "")}-${crypto.randomUUID().slice(0, 5).toUpperCase()}`;
          const ins = await db.from("charge_support_incidents").insert({ tenant_id: tenant0, ticket_no: no, station_id: stationRef, connector: cp || 0, flow: data.flow || null,
            title: data.title || null, first_session: sid, subscribers: addSubscriber([], data.email, lang), is_sim: sim }).select("*").single();
          if (ins.error) { inc = await findOpen(); if (!inc) throw new Error(ins.error.message); } else inc = ins.data;
          existing = !!ins.error; // parallele Meldung → als ergänzt behandeln
        }
        if (existing) {
          await db.from("charge_support_incidents").update({ reports: (inc.reports || 1) + 1, last_report_at: new Date().toISOString(),
            subscribers: addSubscriber(inc.subscribers, data.email, lang) }).eq("id", inc.id);
          data.attached = true;
        }
        ticketNo = inc.ticket_no; data.ticketNo = ticketNo;
        const contact = [data.email, str(b.data?.phone, 60)].filter(Boolean).join(" · ") || str(b.data?.contact, 200);
        if (contact) data.contact = contact;
        const photo = jpegBytes(b.data?.photo);
        if (photo) {
          const path = `${stationRef}/${sid}/${ticketNo}-${Date.now().toString(36)}.jpg`;
          await db.storage.createBucket(PHOTO_BUCKET, { public: false }).catch(() => {});
          if (!(await db.storage.from(PHOTO_BUCKET).upload(path, photo, { contentType: "image/jpeg", upsert: true })).error) data.photo = path;
          attachments = [{ filename: `${ticketNo}.jpg`, content: toB64(photo) }];
        }
      }
      const tenant = await record(sid, stationRef, cp, type, data, lang);
      let customerLine = "";
      if (type === "ticket_submit") {
        const { data: lc } = await db.rpc("charge_link_customer", { p_session: sid, p_email: data.email || null, p_phone: str(b.data?.phone, 60), p_card: data.card || null,
          p_emsp: data.emsp || null, p_name: data.name || null, p_tenant: tenant });
        if (lc) customerLine = (lc.known ? `✓ Bekannter Kunde: ${lc.name || "–"}${lc.company ? " (" + lc.company + ")" : ""}` : `Neuer Kontakt${data.name ? ": " + data.name : ""}`)
          + (data.card ? (lc.card ? ` · Karte ${lc.card.no}${lc.card.emsp ? " (" + lc.card.emsp + ")" : ""} – Status: ${lc.card.status}` : ` · Karte ${data.card} nicht im Kundenstamm`) : "");
      }
      if (type === "ticket_submit" && existing) {
        await toTeam(inc.first_session || sid, `<b>➕ Weitere Meldung zu ${esc(ticketNo)}</b> (${(inc.reports || 1) + 1}. Meldung)\n${esc(describe("ticket_submit", data))}${customerLine ? "\n👤 " + esc(customerLine) : ""}`);
      } else if (URGENT_EVENTS.has(type)) {
        const { s, events, st } = await loadSession(sid);
        const where = cpLabel(st, s.connector);
        const u = ({
          danger_open: { subj: `🚨 GEFAHR gemeldet · ${st?.project_id || stationRef} · ${where}`, head: "⚠️ Beschädigung / Gefahr an der Ladesäule", color: "#b42318",
            hl: "Der Kunde hat <b>Beschädigung / Gefahr</b> ausgewählt. Bitte Ladepunkt prüfen und ggf. sperren." },
          ticket_submit: { subj: `🧾 Störung ${ticketNo} · ${st?.project_id || stationRef} · ${where}`, head: `Störungsmeldung ${ticketNo}`, color: "#9a6700",
            hl: esc(describe("ticket_submit", data)) + (customerLine ? "\n👤 " + esc(customerLine) : "") },
          hotline_click: { subj: `📞 Hotline-Anruf · ${st?.project_id || stationRef} · ${where}`, head: "Kunde ruft gerade die Hotline an", color: "#1d4ed8",
            hl: "Der Kunde hat soeben auf <b>Hotline anrufen</b> getippt. Das bisherige Protokoll hilft beim Gespräch." },
        } as any)[type];
        await db.from("charge_support_sessions").update({ urgent_mails: (s.urgent_mails || 0) + 1 }).eq("id", sid);
        const replyTo = (String(s.contact || "").match(/[^\s@·]+@[^\s@·]+\.[^\s@·]+/) || [null])[0];
        await toTeam(sid, `<b>${esc(u.head)}</b>\n${u.hl}`);
        await mail(tenant, "urgent", sid, u.subj, protocolMail({ ticketNo: type === "ticket_submit" ? ticketNo : undefined, headline: u.head, color: u.color, session: s, station: st, events, highlight: u.hl }),
          { to: st?.notify_email, replyTo, attachments });
        if (type === "ticket_submit" && inc) await checkChargerDown(st, inc, sid);
      }
      let customerMailStatus: string | undefined;
      if (type === "ticket_submit" && data.email) {
        const st = await stationOf(stationRef), en = (lang || "de").startsWith("en"), brand = await tenantName(tenant);
        customerMailStatus = await mail(tenant, "customer", sid, en ? `Your issue report ${ticketNo} – ${brand} Support` : `Ihre Störungsmeldung ${ticketNo} – ${brand} Support`,
          customerMail({ brand, emsp: data.emsp, card: data.card, existing, en, ticketNo, st, stationId: stationRef, cp, cpl: cp ? cpLabel(st, cp) : "", evse: evseOf(st, cp),
            issue: String(data.title_local || data.title || ""), hotline: cfg(tenant, "HOTLINE") }), { to: String(data.email) }) ? "sent" : "failed";
      }
      return json({ ok: true, ...(ticketNo ? { ticketNo, existing } : {}), ...(customerMailStatus ? { customerMail: customerMailStatus } : {}) });
    }

    // Bekannte Störung bestätigen („Ich bin auch betroffen“)
    if (action === "plus_one") {
      if (!cp) return json({ error: "Ladepunkt fehlt" }, 400);
      const { data: inc } = await db.from("charge_support_incidents").select("*").eq("station_id", stationRef).eq("connector", cp).neq("status", "erledigt").eq("is_sim", sim).maybeSingle();
      if (!inc) return json({ ok: false, gone: true });
      let email = str(b.email, 200);
      if (email && !isEmail(email)) email = null;
      const { data: prev } = await db.from("charge_support_events").select("id").eq("session_id", sid).eq("type", "incident_plus").eq("data->>ticketNo", inc.ticket_no).limit(1);
      const first = !prev?.length;
      const tenant = await record(sid, stationRef, cp, "incident_plus", { ticketNo: inc.ticket_no, ...(email ? { email, contact: email } : {}) }, lang);
      if (email) await db.rpc("charge_link_customer", { p_session: sid, p_email: email, p_phone: null, p_card: null, p_emsp: null, p_name: null, p_tenant: tenant });
      const reports = (inc.reports || 1) + (first ? 1 : 0);
      await db.from("charge_support_incidents").update({ reports, last_report_at: new Date().toISOString(), subscribers: addSubscriber(inc.subscribers, email, lang) }).eq("id", inc.id);
      if (first) await toTeam(inc.first_session || sid, `➕ <b>Weiterer Kunde betroffen</b> · ${esc(inc.ticket_no)} · jetzt ${reports} Meldungen${email ? "\nmöchte informiert werden: " + esc(email) : ""}`);
      return json({ ok: true, ticketNo: inc.ticket_no, reports });
    }

    // Antworten des Teams abholen (Live-Chat)
    if (action === "poll") {
      const { data: s } = await db.from("charge_support_sessions").select("station_id,human_takeover_at").eq("id", sid).maybeSingle();
      if (!s || s.station_id !== stationRef) return json({ messages: [] });
      const after = Number.isInteger(b.after) ? b.after : 0;
      const { data } = await db.from("charge_support_events").select("id,at,data").eq("session_id", sid).eq("type", "chat_team").gt("id", after).order("id").limit(50);
      return json({ messages: (data || []).map((e: any) => ({ id: e.id, at: e.at, text: e.data?.text || "", from: e.data?.from || "Team" })), human: !!s.human_takeover_at });
    }

    // KI-Chat (First Level), danach Team über Telegram
    if (action === "chat") {
      const msgs = (Array.isArray(b.messages) ? b.messages : []).slice(-16)
        .map((m: any) => ({ role: m?.role === "assistant" ? "assistant" : "user", content: str(m?.content, 2000) || "" })).filter((m: any) => m.content);
      while (msgs.length && msgs[0].role !== "user") msgs.shift();
      if (!msgs.length || msgs[msgs.length - 1].role !== "user") return json({ error: "Keine Nachricht" }, 400);
      const text = msgs[msgs.length - 1].content;
      const tenant = await record(sid, stationRef, cp, "chat_user", { text }, lang);
      await toTeam(sid, `👤 <b>Kunde:</b> ${esc(text)}`);
      const teamLive = !!(TG_TOKEN && cfg(tenant, "TELEGRAM_CHAT_ID"));
      const { data: s } = await db.from("charge_support_sessions").select("human_takeover_at").eq("id", sid).single();
      if (s?.human_takeover_at || cfg(tenant, "CHAT_AI_FIRST") === "false") return json({ text: null, human: true, live: teamLive });
      const st = await stationOf(stationRef), ctx = b.context || {}, hotline = cfg(tenant, "HOTLINE");
      const system = `Du bist der First-Level-Support-Assistent für öffentliche E-Auto-Ladesäulen. Antworte kurz (max. 4 Sätze), freundlich, in der Sprache des Kunden (Standard Deutsch), in einfachen Worten für Autofahrer, die vor Ort am Handy stehen.
Kontext: Station ${st?.project_id || stationRef}${st?.address ? ` (${st.address})` : ""}, Ladepunkt ${cp ? cpLabel(st, cp) : "unbekannt"}${str(ctx.flow, 100) ? `, gewähltes Problem: ${str(ctx.flow, 100)}` : ""}${Array.isArray(ctx.tried) && ctx.tried.length ? `, bereits erfolglos versucht: ${ctx.tried.slice(0, 10).map((x: unknown) => String(x).slice(0, 120)).join("; ")}` : ""}.
Häufige Ursachen: Stecker nicht vollständig eingesteckt, Fahrzeug verriegelt, Ladelimit/Timer im Auto, Ladekarte falsch vorgehalten oder nicht freigeschaltet (Roaming), am Kreditkarten-Terminal nicht zuerst den Ladepunkt gewählt, Display im Ruhemodus. Gib eine Lösung nach der anderen.
Du kannst KEINE Aktionen an der Säule auslösen und versprichst keine (kein Neustart, kein Fernstart, keine Entriegelung). Wenn die Tipps nicht helfen: Kunde soll im Tab "Störung" eine Störungsmeldung abschicken – das Service-Team bearbeitet sie – oder die Hotline anrufen${hotline ? ` (${hotline})` : ""}.
Sicherheit: Bei beschädigtem Kabel, Funken, Rauch, Brandgeruch oder Wasser in der Buchse sofort: Säule nicht berühren, Abstand halten, bei Gefahr Notruf 112, Hotline anrufen.
Erfinde keine Preise, Tarife, Erstattungen oder Zusagen. Bleib beim Thema Laden.`;
      let answer = "";
      const key = Deno.env.get("ANTHROPIC_API_KEY");
      if (key) {
        try {
          const r = await fetch("https://api.anthropic.com/v1/messages", { method: "POST",
            headers: { "Content-Type": "application/json", "x-api-key": key, "anthropic-version": "2023-06-01" },
            body: JSON.stringify({ model: AI_MODEL, max_tokens: 400, system, messages: msgs }) });
          const j = await r.json();
          answer = (j?.content || []).filter((c: any) => c.type === "text").map((c: any) => c.text).join("").trim();
          if (!r.ok) console.error("chat anthropic", r.status, JSON.stringify(j).slice(0, 300));
        } catch (e) { console.error("chat", String(e)); }
      }
      if (answer) {
        await record(sid, stationRef, cp, "chat_bot", { text: answer.slice(0, 2000) }, lang);
        await toTeam(sid, `🤖 <i>KI:</i> ${esc(answer)}`);
        return json({ text: answer });
      }
      return teamLive ? json({ text: null, human: true, live: true }) : json({ error: "Chat nicht verfügbar", fallback: true }, 503);
    }

    return json({ error: "Unbekannte Aktion" }, 400);
  } catch (e) {
    console.error("charge-support:", action, String((e as any)?.message || e));
    return json({ error: (e as any)?.status === 400 ? "Ungültige Anfrage" : "Serverfehler" }, (e as any)?.status || 500);
  }
}

Deno.serve(handle);
