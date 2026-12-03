// ═══════════════════════════════════════════════════════════════════════════
// SUPABASE EDGE FUNCTION — pcn-data: Chats, Systemnachrichten, Admin-Datenzugang
//
// WARUM
// Die App spricht Supabase mit dem öffentlichen Schlüssel an. Alles, was dieser
// Schlüssel lesen darf, kann jeder lesen. threads / messages / message_reactions
// sind deshalb für anon gesperrt; nur diese Funktion (service_role) greift zu.
//
// ZUGRIFF
// Jede Aktion braucht das Sitzungs-Token (st) aus pcn-secure (gleicher Schlüssel,
// gleiche Ableitung). Chats: nur Teilnehmer. Systemnachrichten (Scan-Anfrage,
// Übertragung, Werkstatt-Zugang) erzeugt der Server selbst — nach Prüfung, dass
// der Absender dazu berechtigt ist. adminRest: nur Konten mit users.is_admin.
//
// ── DEPLOYMENT ─────────────────────────────────────────────────────────────
//   npx supabase functions deploy pcn-data --no-verify-jwt
//
// ── AKTIONEN (POST, JSON, immer mit st) ───────────────────────────────────
//   chatList        {}                                        → { threads }
//   chatGet         { threadId }                              → { thread }
//   chatCreate      { participants, vehicleId?, vehicleName? } → { thread }
//   chatSend        { threadId, text, system? }               → { message }
//   chatMarkRead    { threadId }                              → { ok }
//   chatDelete      { threadId }                              → { ok }
//   chatDeleteMessage { messageId }                           → { ok }
//   reactSet        { messageId, emoji }                      → { reaction }
//   reactRemove     { messageId }                             → { ok }
//   reactList       { threadId }                              → { reactions }
//   chatAnonymizeForTransfer { vehicleId, sellerUserId }      → { cleaned }
//   notify          { type, vehicleId, ... }                  → { ok, ... }
//     type: scan_request | scan_confirm | transfer_requested |
//           transfer_seller_confirmed | workshop_access_requested |
//           workshop_access_decided
//   adminRest       { path, method, body?, prefer? }          → { status, data }
// ═══════════════════════════════════════════════════════════════════════════

import { createClient } from "jsr:@supabase/supabase-js@2";

const ALLOWED_ORIGINS = ["https://qar.gallery", "https://www.qar.gallery", "http://localhost:3000"];
const ADMIN_UUID = "00000000-0000-0000-0000-000000000000";
const CLUB_CHANNEL_ID = "c1b00000-0000-4000-8000-000000000001";
const SCAN_POINTS = 150;
const MAX_TEXT = 4000;
const EMOJI_MAX = 16;

// Tabellen, die die Admin-Konsole über adminRest erreichen darf. Bewusst NICHT:
// user_credentials, emergency_*, accident_*, crm_* (eigene Funktion club-crm),
// logbook / vehicle_documents / vehicle_findings / repair_briefings (pcn-secure).
const ADMIN_TABLES = new Set([
  "users", "vehicles", "events", "participants", "threads", "messages", "message_reactions",
  "news", "point_events", "vehicle_status", "reminders", "event_history", "live_groups",
  "live_group_members", "vehicle_listings", "vehicle_transfers", "vehicle_scan_locations",
  "dashboard_state", "wanted_ads", "workshop_access",
]);

const LIMITS: Record<string, number> = {
  chatList: 2400, chatGet: 2400, chatCreate: 120, chatSend: 600, chatMarkRead: 2400,
  chatDelete: 120, chatDeleteMessage: 300, reactSet: 600, reactRemove: 600, reactList: 2400,
  chatAnonymizeForTransfer: 30, notify: 120, adminRest: 6000,
};
const WINDOW_MS = 60 * 60 * 1000;
const hits = new Map<string, number[]>();
function limited(key: string, limit: number) {
  const now = Date.now();
  const list = (hits.get(key) || []).filter((t) => now - t < WINDOW_MS);
  if (list.length >= limit) return true;
  list.push(now);
  hits.set(key, list);
  return false;
}

const hex = (b: ArrayBuffer | Uint8Array) =>
  Array.from(b instanceof Uint8Array ? b : new Uint8Array(b)).map((x) => x.toString(16).padStart(2, "0")).join("");
function safeEqual(a: string, b: string) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}
let hmacKey: CryptoKey | null = null;
async function getHmacKey() {
  if (hmacKey) return hmacKey;
  const base = Deno.env.get("PCN_SESSION_SECRET") || ("pcn-session-v1:" + Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"));
  const raw = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(base));
  hmacKey = await crypto.subtle.importKey("raw", raw, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hmacKey;
}
async function verifySession(st: unknown): Promise<string | null> {
  if (typeof st !== "string" || st.length > 500 || !st.includes(".")) return null;
  const [payload, sig] = st.split(".");
  const mac = hex(await crypto.subtle.sign("HMAC", await getHmacKey(), new TextEncoder().encode(payload)));
  if (!safeEqual(sig, mac)) return null;
  try {
    const { u, e } = JSON.parse(atob(payload.replace(/-/g, "+").replace(/_/g, "/")));
    return typeof u === "string" && typeof e === "number" && e > Date.now() ? u : null;
  } catch { return null; }
}

const str = (v: unknown, max: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
const isUuid = (v: unknown) => typeof v === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const adminThreadId = (userId: string) => {
  const h = String(userId || "").toLowerCase().replace(/[^0-9a-f]/g, "");
  return `ad000000-0000-4000-8000-${h.slice(-12).padStart(12, "0")}`;
};
const fmtMsg = (m: any) => ({
  id: m.id, from: m.from_id, text: m.text, created_at: m.created_at,
  ts: new Date(m.created_at).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" }),
  read: m.read, isSystem: m.is_system, payload: m.payload ? JSON.stringify(m.payload) : null,
});
const fmtThread = (t: any) => ({
  id: t.id, participants: t.participants || [], vehicleId: t.vehicle_id || null, vehicle_id: t.vehicle_id || null,
  vehicleName: t.vehicle_name || "", vehicle_name: t.vehicle_name || "", anonymous: t.anonymous, created_at: t.created_at,
  messages: (t.messages || []).sort((a: any, b: any) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime()).map(fmtMsg),
});

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("origin");
  const headers = {
    "Access-Control-Allow-Origin": origin && ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0],
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, apikey, Authorization",
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
  };
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers });
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers });
  if (req.method !== "POST") return json({ error: "Nur POST erlaubt" }, 405);
  if (Number(req.headers.get("content-length") || 0) > 2 * 1024 * 1024) return json({ error: "Anfrage zu groß" }, 413);

  let b: any;
  try { b = await req.json(); } catch { return json({ error: "Ungültiges JSON" }, 400); }
  const action = b?.action;
  if (!(action in LIMITS)) return json({ error: "Unbekannte Aktion" }, 400);
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  if (limited(`${action}:${ip}`, LIMITS[action])) return json({ error: "Zu viele Anfragen – bitte später erneut versuchen." }, 429);

  const SB_URL = Deno.env.get("SUPABASE_URL")!, SB_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const db = createClient(SB_URL, SB_KEY, { auth: { persistSession: false } });

  try {
    const uid = await verifySession(b.st);
    if (!uid) return json({ error: "Sitzung abgelaufen – bitte einmal ab- und wieder anmelden.", code: "session" }, 401);

    const getUser = async (id: string) => {
      const { data } = await db.from("users").select("id,name,role,is_admin,workshop_name").eq("id", id).maybeSingle();
      return data;
    };
    const vehicleOwner = async (vehicleId: string) => {
      const { data } = await db.from("vehicles").select("user_id,hersteller,modell,qar_id").eq("id", vehicleId).maybeSingle();
      return data;
    };
    const loadThread = async (threadId: string) => {
      const { data } = await db.from("threads").select("*").eq("id", threadId).maybeSingle();
      return data;
    };
    const isParticipant = (t: any) => (t?.participants || []).includes(uid);
    const ensureAdminThread = async (userId: string) => {
      const id = adminThreadId(userId);
      const t = await loadThread(id);
      if (!t) {
        const { error } = await db.from("threads").insert({
          id, participants: [userId, ADMIN_UUID], vehicle_name: "PCN Vorstand", anonymous: false, created_at: new Date().toISOString(),
        });
        if (error && !String(error.message).includes("duplicate")) throw new Error(error.message);
      }
      return id;
    };
    const systemToUser = async (userId: string, text: string, payload: Record<string, unknown>) => {
      const threadId = await ensureAdminThread(userId);
      const { error } = await db.from("messages").insert({
        thread_id: threadId, from_id: ADMIN_UUID, text, is_system: true, payload, created_at: new Date().toISOString(),
      });
      if (error) throw new Error(error.message);
    };

    // ── Admin-Datenzugang (Konsole) ─────────────────────────────────────
    if (action === "adminRest") {
      const me = await getUser(uid);
      if (!me?.is_admin) return json({ error: "Kein Admin-Zugang" }, 403);
      const path = typeof b.path === "string" ? b.path : "";
      const m = path.match(/^([a-z_]+)(\?[^#\s]*)?$/);
      if (!m || !ADMIN_TABLES.has(m[1])) return json({ error: "Tabelle nicht erlaubt" }, 400);
      const method = ["GET", "POST", "PATCH", "DELETE"].includes(b.method) ? b.method : "GET";
      if ((method === "PATCH" || method === "DELETE") && !(m[2] || "").includes("=")) return json({ error: "Filter erforderlich" }, 400);
      const prefer = ["return=representation", "return=minimal", "resolution=merge-duplicates,return=representation"]
        .includes(b.prefer) ? b.prefer : (method === "GET" ? undefined : "return=representation");
      const r = await fetch(`${SB_URL}/rest/v1/${path}`, {
        method,
        headers: {
          apikey: SB_KEY, Authorization: "Bearer " + SB_KEY, "Content-Type": "application/json",
          ...(prefer ? { Prefer: prefer } : {}),
        },
        body: method === "GET" || method === "DELETE" ? undefined : JSON.stringify(b.body ?? {}),
      });
      const text = await r.text();
      let data: unknown = null;
      try { data = text ? JSON.parse(text) : null; } catch { data = text; }
      return json({ status: r.status, data });
    }

    // ── Chats ───────────────────────────────────────────────────────────
    if (action === "chatList") {
      const { data, error } = await db.from("threads").select("*,messages(*)").contains("participants", [uid])
        .order("created_at", { ascending: false }).limit(200);
      if (error) throw new Error(error.message);
      return json({ threads: (data || []).map(fmtThread) });
    }

    if (action === "chatGet") {
      if (!isUuid(b.threadId)) return json({ error: "Chat fehlt" }, 400);
      const { data } = await db.from("threads").select("*,messages(*)").eq("id", b.threadId).maybeSingle();
      if (!data || !isParticipant(data)) return json({ thread: null });
      return json({ thread: fmtThread(data) });
    }

    if (action === "chatCreate") {
      const parts = [...new Set((Array.isArray(b.participants) ? b.participants : []).filter(isUuid))] as string[];
      if (!parts.includes(uid)) parts.unshift(uid);
      if (parts.length < 2 || parts.length > 10) return json({ error: "Ungültige Teilnehmer" }, 400);
      if (parts.includes(ADMIN_UUID)) return json({ error: "Vorstands-Chats legt der Server an" }, 400);
      const { data: known } = await db.from("users").select("id").in("id", parts);
      if ((known || []).length !== parts.length) return json({ error: "Teilnehmer nicht gefunden" }, 404);
      const { data, error } = await db.from("threads").insert({
        participants: parts, vehicle_id: str(b.vehicleId, 100), vehicle_name: str(b.vehicleName, 160),
        anonymous: true, created_at: new Date().toISOString(),
      }).select("*").single();
      if (error) throw new Error(error.message);
      return json({ thread: fmtThread({ ...data, messages: [] }) });
    }

    if (action === "chatSend") {
      if (!isUuid(b.threadId)) return json({ error: "Chat fehlt" }, 400);
      const text = str(b.text, MAX_TEXT);
      if (!text) return json({ error: "Nachricht fehlt" }, 400);
      const t = await loadThread(b.threadId);
      if (!t || !isParticipant(t)) return json({ error: "Kein Zugriff auf diesen Chat" }, 403);
      if (t.id === CLUB_CHANNEL_ID) return json({ error: "Im Club-Kanal schreibt nur der Vorstand" }, 403);
      // "system" = Hinweiszeile im eigenen Chat (z. B. "Kontakt über QAR-ID …")
      const asSystem = b.system === true;
      const { data, error } = await db.from("messages").insert({
        thread_id: t.id, from_id: asSystem ? "system" : uid, text, is_system: asSystem, created_at: new Date().toISOString(),
      }).select("*").single();
      if (error) throw new Error(error.message);
      return json({ message: fmtMsg(data) });
    }

    if (action === "chatMarkRead") {
      if (!isUuid(b.threadId)) return json({ error: "Chat fehlt" }, 400);
      const t = await loadThread(b.threadId);
      if (!t || !isParticipant(t)) return json({ error: "Kein Zugriff auf diesen Chat" }, 403);
      const { error } = await db.from("messages").update({ read: true, read_at: new Date().toISOString() })
        .eq("thread_id", t.id).neq("from_id", uid);
      if (error) throw new Error(error.message);
      return json({ ok: true });
    }

    if (action === "chatDelete") {
      if (!isUuid(b.threadId)) return json({ error: "Chat fehlt" }, 400);
      const t = await loadThread(b.threadId);
      if (!t || !isParticipant(t)) return json({ error: "Kein Zugriff auf diesen Chat" }, 403);
      if (t.id === CLUB_CHANNEL_ID) return json({ error: "Der Club-Kanal kann nicht gelöscht werden" }, 403);
      const { data: ids } = await db.from("messages").select("id").eq("thread_id", t.id);
      const msgIds = (ids || []).map((x: any) => x.id);
      if (msgIds.length) await db.from("message_reactions").delete().in("message_id", msgIds);
      await db.from("messages").delete().eq("thread_id", t.id);
      const { error } = await db.from("threads").delete().eq("id", t.id);
      if (error) throw new Error(error.message);
      return json({ ok: true });
    }

    if (action === "chatDeleteMessage") {
      if (!isUuid(b.messageId)) return json({ error: "Nachricht fehlt" }, 400);
      const { data: m } = await db.from("messages").select("id,from_id").eq("id", b.messageId).maybeSingle();
      if (!m) return json({ error: "Nachricht nicht gefunden" }, 404);
      if (m.from_id !== uid) return json({ error: "Nur eigene Nachrichten können gelöscht werden" }, 403);
      await db.from("message_reactions").delete().eq("message_id", m.id);
      const { error } = await db.from("messages").delete().eq("id", m.id);
      if (error) throw new Error(error.message);
      return json({ ok: true });
    }

    if (action === "reactSet" || action === "reactRemove") {
      if (!isUuid(b.messageId)) return json({ error: "Nachricht fehlt" }, 400);
      const { data: m } = await db.from("messages").select("id,thread_id").eq("id", b.messageId).maybeSingle();
      if (!m) return json({ error: "Nachricht nicht gefunden" }, 404);
      const t = await loadThread(m.thread_id);
      if (!t || !isParticipant(t)) return json({ error: "Kein Zugriff auf diesen Chat" }, 403);
      await db.from("message_reactions").delete().eq("message_id", m.id).eq("user_id", uid);
      if (action === "reactRemove") return json({ ok: true });
      const emoji = str(b.emoji, EMOJI_MAX);
      if (!emoji) return json({ error: "Emoji fehlt" }, 400);
      const { data, error } = await db.from("message_reactions").insert({ message_id: m.id, user_id: uid, emoji }).select("*").single();
      if (error) throw new Error(error.message);
      return json({ reaction: data });
    }

    if (action === "reactList") {
      if (!isUuid(b.threadId)) return json({ error: "Chat fehlt" }, 400);
      const t = await loadThread(b.threadId);
      if (!t || !isParticipant(t)) return json({ reactions: [] });
      const { data: ids } = await db.from("messages").select("id").eq("thread_id", t.id);
      const msgIds = (ids || []).map((x: any) => x.id);
      if (!msgIds.length) return json({ reactions: [] });
      const { data } = await db.from("message_reactions").select("*").in("message_id", msgIds);
      return json({ reactions: data || [] });
    }

    // Bei Fahrzeugübertragung: eigene Nachrichten des Verkäufers in den Chats
    // zu DIESEM Fahrzeug unkenntlich machen. Nur Beteiligte einer Übertragung.
    if (action === "chatAnonymizeForTransfer") {
      const vehicleId = str(b.vehicleId, 100), seller = str(b.sellerUserId, 100);
      if (!vehicleId || !seller) return json({ error: "Angaben fehlen" }, 400);
      const { data: tr } = await db.from("vehicle_transfers").select("id,from_user_id,to_user_id")
        .eq("vehicle_id", vehicleId).eq("from_user_id", seller).limit(5);
      if (!(tr || []).some((x: any) => x.from_user_id === uid || x.to_user_id === uid)) return json({ error: "Keine Übertragung gefunden" }, 403);
      const { data: ths } = await db.from("threads").select("id").eq("vehicle_id", vehicleId);
      let cleaned = 0;
      for (const t of ths || []) {
        const { error } = await db.from("messages").update({ text: "Nachricht wurde bei Fahrzeugübertragung entfernt", is_system: false })
          .eq("thread_id", t.id).eq("from_id", seller);
        if (!error) cleaned++;
      }
      return json({ cleaned });
    }

    // ── Systemnachrichten (vom Server formuliert, nach Berechtigungsprüfung) ──
    if (action === "notify") {
      const type = String(b.type || "");
      const vehicleId = str(b.vehicleId, 100);
      if (!vehicleId) return json({ error: "Fahrzeug fehlt" }, 400);
      const v = await vehicleOwner(vehicleId);
      if (!v) return json({ error: "Fahrzeug nicht gefunden" }, 404);
      const vLabel = `${v.hersteller || ""} ${v.modell || ""}`.trim() || "Fahrzeug";
      const me = await getUser(uid);
      const myName = me?.workshop_name || me?.name || "Ein Mitglied";

      if (type === "scan_request") {
        if (!v.user_id || v.user_id === uid) return json({ error: "Eigenes Fahrzeug" }, 400);
        const since = new Date(Date.now() - 864e5).toISOString();
        const { data: recent } = await db.from("messages").select("id").eq("thread_id", adminThreadId(v.user_id))
          .contains("payload", { type: "scan_request", scannerId: uid, vehicleId }).gte("created_at", since).limit(1);
        if (recent?.length) return json({ ok: true, duplicate: true });
        await systemToUser(v.user_id,
          `🔍 QR-Scan-Bestätigung: ${myName} hat deinen ${vLabel} (${v.qar_id || ""}) gescannt. Bitte bestätige den Scan — ${myName} erhält dann ${SCAN_POINTS} Punkte.`,
          { type: "scan_request", scannerId: uid, scannerName: myName, vehicleId, vehicleName: vLabel, qarId: v.qar_id || null });
        return json({ ok: true });
      }

      if (type === "scan_confirm") {
        const scannerId = str(b.scannerId, 100);
        if (!scannerId) return json({ error: "Scanner fehlt" }, 400);
        if (v.user_id !== uid) return json({ error: "Nur der Halter kann den Scan bestätigen" }, 403);
        const { data: reqs } = await db.from("messages").select("id").eq("thread_id", adminThreadId(uid))
          .contains("payload", { type: "scan_request", scannerId, vehicleId }).limit(1);
        if (!reqs?.length) return json({ error: "Keine offene Scan-Anfrage gefunden" }, 404);
        const refId = `${scannerId}:${vehicleId}`;
        const { error: pe } = await db.from("point_events").insert({ user_id: scannerId, event_type: "qr_scan", ref_id: refId, points: SCAN_POINTS });
        if (pe && String(pe.message).includes("duplicate")) return json({ ok: true, alreadyRecorded: true });
        if (pe) throw new Error(pe.message);
        await systemToUser(scannerId, `✅ Dein QR-Scan wurde bestätigt! Du erhältst +${SCAN_POINTS} Punkte. 🏎️`,
          { type: "scan_confirmed", vehicleId, scannerId });
        return json({ ok: true, points: SCAN_POINTS });
      }

      if (type === "transfer_requested") {
        if (!v.user_id || v.user_id === uid) return json({ error: "Eigenes Fahrzeug" }, 400);
        const { data: tr } = await db.from("vehicle_transfers").select("id").eq("vehicle_id", vehicleId)
          .or(`requested_by_user_id.eq.${uid},to_user_id.eq.${uid}`).limit(1);
        if (!tr?.length) return json({ error: "Kein Übernahme-Antrag gefunden" }, 404);
        await systemToUser(v.user_id, `🔑 Jemand möchte ${vLabel} übernehmen — bitte den Antrag in deiner Fahrzeugakte bestätigen oder ablehnen.`,
          { type: "transfer_requested", vehicleId });
        return json({ ok: true });
      }

      if (type === "transfer_seller_confirmed") {
        const buyer = str(b.buyerUserId, 100);
        if (!buyer) return json({ error: "Käufer fehlt" }, 400);
        const { data: tr } = await db.from("vehicle_transfers").select("id").eq("vehicle_id", vehicleId)
          .eq("from_user_id", uid).eq("to_user_id", buyer).limit(1);
        if (!tr?.length) return json({ error: "Keine Übertragung gefunden" }, 404);
        await systemToUser(buyer, `✅ Der Verkäufer hat die Übertragung von ${vLabel} bestätigt — bitte gib jetzt deine finale Bestätigung, um die Übernahme abzuschließen.`,
          { type: "transfer_seller_confirmed", vehicleId });
        return json({ ok: true });
      }

      if (type === "workshop_access_requested") {
        if (!v.user_id) return json({ error: "Kein Halter" }, 400);
        const { data: wa } = await db.from("workshop_access").select("id").eq("vehicle_id", vehicleId)
          .eq("workshop_user_id", uid).eq("status", "pending").limit(1);
        if (!wa?.length) return json({ error: "Keine offene Anfrage gefunden" }, 404);
        await systemToUser(v.user_id, `🔧 ${myName} möchte einen Service-Eintrag für dein Fahrzeug erstellen — bitte in deiner Fahrzeugakte bestätigen oder ablehnen.`,
          { type: "workshop_access_requested", vehicleId });
        return json({ ok: true });
      }

      if (type === "workshop_access_decided") {
        const ws = str(b.workshopUserId, 100);
        if (!ws) return json({ error: "Werkstatt fehlt" }, 400);
        if (v.user_id !== uid) return json({ error: "Nur der Halter entscheidet" }, 403);
        const { data: wa } = await db.from("workshop_access").select("id").eq("vehicle_id", vehicleId).eq("workshop_user_id", ws).limit(1);
        if (!wa?.length) return json({ error: "Keine Anfrage gefunden" }, 404);
        const accepted = b.accepted === true;
        const text = accepted
          ? `✅ Zugang für ${vLabel} bestätigt (${b.scope === "ongoing" ? "dauerhaft, bis widerrufen" : "für einen Eintrag"}) — du kannst jetzt einen Service-Eintrag erstellen.`
          : `❌ Die Anfrage für ${vLabel} wurde abgelehnt.`;
        await systemToUser(ws, text, { type: "workshop_access_decided", vehicleId, accepted });
        return json({ ok: true });
      }

      return json({ error: "Unbekannter Nachrichtentyp" }, 400);
    }

    return json({ error: "Unbekannte Aktion" }, 400);
  } catch (e) {
    console.error("pcn-data:", action, String((e as Error)?.message || e));
    return json({ error: "Serverfehler – bitte später erneut versuchen." }, 500);
  }
});
