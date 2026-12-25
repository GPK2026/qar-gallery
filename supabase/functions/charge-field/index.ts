// ════════════════════════════════════════════════════════════════════════
// SUPABASE EDGE FUNCTION — charge-field: Service-App (Field-Service) der Lade-Plattform
//
// Quelle: bis v17 nur komprimiert deployt; hier formatiert ins Repo übernommen
// (Bezeichner stammen aus der Komprimierung). Neu: Mandantenfähigkeit
// (Whitelabel, laden/WHITELABEL.md) – systematisch statt Stelle für Stelle:
//   • resolveTenant(): Mandant aus Dashboard-Token (charge-admin-v1, Claim t),
//     aus dem Techniker-Token (Mandant des Mitarbeiters) oder aus der Station.
//   • scopeTenant(): Datenbank-Client, der an JEDE Abfrage auf charge_*-Tabellen
//     .eq("tenant_id", T) hängt und jedem Insert/Upsert tenant_id = T setzt.
//   • Einstellungen (charge_support_config) je Mandant; CRON_SECRET plattformweit.
//   • PIN-Anmeldung am QR-Code sucht nur Mitarbeiter des Stations-Mandanten.
//   • Erinnerungen (Zeitplan) laufen für jeden aktiven Mandanten.
// ════════════════════════════════════════════════════════════════════════
import { createClient as Lt } from "npm:@supabase/supabase-js@2";
import { adminContext, mayDo, denied } from "../_shared/admin-auth.ts";
import { publicBrand } from "../_shared/brand.ts";
const kt = [
    "https://qar.gallery",
    "https://www.qar.gallery",
    "http://localhost:3000",
    "http://localhost:\
8765",
  ],
  Tt = [
    { k: "technik", l: "Techniker", g: "Service & Technik", resolve: !0, repair: !0, rate: 85 },
    { k: "fremdfirma", l: "Servicefirma", g: "Service & Technik", resolve: !0, repair: !0, rate: 95 },
    { k: "elektro", l: "Elektrofachkraft", g: "Service & Technik", resolve: !0, repair: !0, rate: 90 },
    { k: "reinigung", l: "Reinigung / Hausmeister", g: "Service & Technik", repair: !0, rate: 35 },
    { k: "dienstleister", l: "Dienstleister", g: "Service & Technik", repair: !0, rate: 60 },
    { k: "autohaus", l: "Autohaus", g: "Service & Technik", resolve: !0, repair: !0, rate: 80 },
    { k: "stadtwerke", l: "Stadtwerke", g: "Service & Technik", resolve: !0, repair: !0, rate: 90 },
    { k: "vnb", l: "Verteilnetzbetreiber", g: "Service & Technik", resolve: !0, repair: !0, rate: 95 },
    { k: "partner", l: "Partner", g: "Partner & Standort", rate: 0 },
    { k: "standortpartner", l: "Standortpartner", g: "Partner & Standort", rate: 0 },
    {
      k: "eigentuemer",
      l: "Sta\
ndorteigent\xFCmer",
      g: "Partner & Standort",
      rate: 0,
    },
    { k: "agentur", l: "Agentur", g: "Partner & Standort", rate: 90 },
    { k: "fotograf", l: "Fotograf", g: "Partner & Standort", rate: 75 },
    { k: "security", l: "Security", g: "Partner & Standort", repair: !0, rate: 45 },
    { k: "behoerde", l: "Beh\xF6rde", g: "Beh\xF6rden & Einsatzkr\xE4fte", rate: 0 },
    {
      k: "polizei",
      l: "Pol\
izei",
      g: "Beh\xF6rden & Einsatzkr\xE4fte",
      rate: 0,
    },
    { k: "feuerwehr", l: "Feuerwehr", g: "Beh\xF6rden & Einsatzkr\xE4fte", rate: 0 },
    {
      k: "thw",
      l: "THW",
      g: "Beh\xF6rden & Einsatzk\
r\xE4fte",
      rate: 0,
    },
    { k: "sanitaeter", l: "Arzt / Sanit\xE4ter", g: "Beh\xF6rden & Einsatzkr\xE4fte", rate: 0 },
    { k: "lief_hardware", l: "Lieferant Hardware", g: "Lieferanten", rate: 0 },
    { k: "lief_material", l: "Lieferant Material / Ersatzteile", g: "Lieferanten", rate: 0 },
    { k: "lief_energie", l: "Energielieferant", g: "Lieferanten", rate: 0 },
    { k: "lief_sonstige", l: "Lieferant sonstige", g: "Lieferanten", rate: 0 },
  ],
  Ft = [
    { k: "kunde_privat", l: "Ladekarten-Kunde privat" },
    { k: "kunde_gewerblich", l: "Ladekarten-Kunde gewerblich / Flotte" },
  ],
  Ee = { full: "Name + Kontaktdaten", name: "nur Name", none: "anonym" },
  Rt = {
    technik: "full",
    fremdfirma: "full",
    elektro: "full",
    autohaus: "full",
    stadtwerke: "full",
    vnb: "full",
    behoerde:
      "\
name",
    polizei: "full",
    feuerwehr: "name",
    thw: "name",
    sanitaeter: "name",
  },
  Be = {
    termin: "Termin",
    wartung: "Wartung",
    pruefung: "Pr\xFCfung",
    begehung: "Begehung",
    reinigung:
      "R\
einigung",
    foto: "Fotoshooting",
    behoerde: "Beh\xF6rdentermin",
    lieferung: "Lieferung / Montage",
    sonstiges: "Sonstiges",
  },
  jt = ["check", "text", "number", "photo", "choice"],
  Q = "charge-field",
  Ct = 12 * 36e5,
  wt = "Europe/Berlin",
  nt = new TextEncoder(),
  Ue = (u) =>
    Array.from(new Uint8Array(u))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join(""),
  Ie = async (u) => Ue(await crypto.subtle.digest("SHA-256", nt.encode(u)));
function ze(u, b) {
  if (u.length !== b.length) return !1;
  let L = 0;
  for (let s = 0; s < u.length; s++) L |= u.charCodeAt(s) ^ b.charCodeAt(s);
  return L === 0;
}
const rt = {};
async function bt(u, b) {
  return (
    rt[u] ||
      (rt[u] = await crypto.subtle.importKey(
        "raw",
        await crypto.subtle.digest("SHA-256", nt.encode(u + ":" + Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"))),
        { name: "HMAC", hash: "SHA-256" },
        !1,
        ["sign"],
      )),
    Ue(await crypto.subtle.sign("HMAC", rt[u], nt.encode(b)))
  );
}
const Pt = (u) => btoa(u).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""),
  Bt = (u) => atob(u.replace(/-/g, "+").replace(/_/g, "/"));
async function St(u, b) {
  if (typeof b != "string" || !b.includes(".") || b.length > 400) return null;
  const [L, s] = b.split(".");
  if (!ze(s, await bt(u, L))) return null;
  try {
    const t = JSON.parse(Bt(L));
    return t.e > Date.now() ? t : null;
  } catch {
    return null;
  }
}
// ── Mandanten ──────────────────────────────────────────────────────────
const TENANT_RE = /^[a-z0-9][a-z0-9-]{1,30}$/;
const GLOBAL_TABLES = new Set(["charge_tenants", "charge_market_providers"]);
function scopeTenant(db, tenant) {
  const withT = (p) => (Array.isArray(p) ? p.map((r) => ({ ...r, tenant_id: tenant })) : { ...p, tenant_id: tenant });
  return new Proxy(db, {
    get(target, prop) {
      if (prop !== "from") {
        const v = target[prop];
        return typeof v === "function" ? v.bind(target) : v;
      }
      return (table) => {
        const q = target.from(table);
        if (GLOBAL_TABLES.has(table) || !String(table).startsWith("charge_")) return q;
        return new Proxy(q, {
          get(qt, qp) {
            const v = qt[qp];
            if (qp === "select" || qp === "update" || qp === "delete") return (...a) => v.apply(qt, a).eq("tenant_id", tenant);
            if (qp === "insert" || qp === "upsert") return (p, o) => v.call(qt, withT(p), o);
            return typeof v === "function" ? v.bind(qt) : v;
          },
        });
      };
    },
  });
}
async function resolveTenant(raw, t) {
  const adm = await St("charge-admin-v1", t?.token);
  if (adm) return typeof adm.t === "string" && TENANT_RE.test(adm.t) ? adm.t : "hc";
  const fld = await St("charge-field-v1", t?.token);
  if (fld?.s) {
    const { data } = await raw.from("charge_field_staff").select("tenant_id").eq("id", fld.s).maybeSingle();
    if (data?.tenant_id) return data.tenant_id;
  }
  if (t?.action === "reminders" && typeof t.tenant === "string" && TENANT_RE.test(t.tenant)) return t.tenant;
  const ref = typeof t?.station === "string" ? t.station : "";
  if (/^[A-Za-z0-9._-]{1,40}$/.test(ref)) {
    const { data: byId } = await raw.from("charge_stations").select("tenant_id").eq("id", ref).limit(1);
    if (byId?.[0]?.tenant_id) return byId[0].tenant_id;
    const { data: byP } = await raw.from("charge_stations").select("tenant_id").eq("project_id", ref).limit(2);
    if (byP?.length === 1 && byP[0].tenant_id) return byP[0].tenant_id;
  }
  return "hc";
}
const m = (u, b) => (typeof u == "string" && u.trim() ? u.trim().slice(0, b) : null),
  D = (u) => String(u ?? "").replace(/[&<>"]/g, (b) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[b]),
  xe = (u) => new Date(u).toLocaleString("de-DE", { timeZone: wt, dateStyle: "short", timeStyle: "short" }),
  de = /^[A-Za-z0-9._-]{1,40}$/,
  le = (u, b = !1) =>
    typeof u == "string" && /^\d{4}-\d{2}-\d{2}$/.test(u)
      ? new Date(u + (b ? "T23:59:59.999+01:00" : "T00:00:00+01:00")).toISOString()
      : null,
  $t = new Map();
function be(u, b, L = 36e5) {
  const s = Date.now(),
    t = ($t.get(u) || []).filter(($) => s - $ < L);
  return t.length >= b ? !0 : (t.push(s), $t.set(u, t), !1);
}
function Oe(u) {
  if (typeof u != "string") return null;
  const b = u.match(/^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/);
  if (!b) return null;
  const L = atob(b[1]);
  if (L.length > 3 * 1024 * 1024) return null;
  const s = new Uint8Array(L.length);
  for (let t = 0; t < L.length; t++) s[t] = L.charCodeAt(t);
  return s[0] === 255 && s[1] === 216 ? s : null;
}
function it(u, b) {
  if (!b) return "";
  const L = u?.connectors || [],
    s = L.find(($) => $.n === b);
  return s?.charger
    ? `${
        (u.chargers || []).find(($) => $.n === s.charger)?.label || "Charger " + s.charger
      } \xB7 LP ${L.filter(($) => $.charger === s.charger).findIndex(($) => $.n === b) + 1}`
    : `LP ${b}`;
}
const fe = (u, b) =>
    u.all_stations !== !1 ? !(u.excluded_stations || []).includes(b) : (u.stations || []).includes(b),
  qe = (u) => (Array.isArray(u) ? u : []).filter((b) => typeof b == "string" && de.test(b)).slice(0, 1e3),
  Ke = { A: 1, B: 7, C: 30 },
  at = (u) => (typeof u == "string" && Ke[u] ? u : "B"),
  pe = (u, b = Date.now()) => new Date(b + Ke[u] * 864e5).toISOString(),
  Ge = () =>
    `MG-${new Date().toISOString().slice(2, 10).replace(/-/g, "")}-${crypto.randomUUID().slice(0, 5).toUpperCase()}`,
  Ut = { blocked: "B", parking: "B", dirty: "C", light: "B", access: "B", sanitary: "B", other: "B" },
  Y = 864e5,
  X = (u) => (typeof u == "string" && /^\d{4}-\d{2}-\d{2}$/.test(u) ? u : null);
function Se(u, b, L, s) {
  const t = L ? Date.parse(L) : null,
    $ = X((u.due_dates || {})[b]) || X(u.due_date),
    T = [];
  if ($) {
    const _e = Date.parse($ + "T23:59:59+01:00");
    (!t || t < _e - s * Y) && T.push(_e);
  }
  u.interval_days && T.push(t ? t + u.interval_days * Y : $ ? 1 / 0 : Date.now());
  const F = Math.min(...T.filter(Number.isFinite));
  return Number.isFinite(F) ? new Date(F).toISOString() : null;
}
const zt = new Set(["stoerung", "mangel"]),
  vt = (u, b, L) => (u === "connector" ? `cp${L}` : u === "charger" ? `ch${b}` : "site");
function Dt(u, b, L, s) {
  const t = {};
  if (zt.has(u.id) || (!u.interval_days && !X((u.due_dates || {})[b]) && !X(u.due_date))) return t;
  const $ = {};
  for (const T of L) {
    if (T.checklist_id !== u.id) continue;
    const F = vt(u.scope || "site", T.charger, T.connector);
    (!$[F] || T.finished_at > $[F]) && ($[F] = T.finished_at);
  }
  for (const [T, F] of Object.entries($)) {
    const _e = Se(u, b, F, s);
    if (!_e) continue;
    const z = Date.parse(_e) - s * Y;
    z > Date.now() && (t[T] = { last: F, next_due: _e, open_from: new Date(z).toISOString() });
  }
  return t;
}
const At = (u, b, L) =>
    u.checklist_id === b &&
    u.status === "freigegeben" &&
    (!u.valid_until || Date.parse(u.valid_until) > Date.now()) &&
    (!u.unit || u.unit === L),
  Me = (u, b) => {
    const L = u.assign_staff || [],
      s = u.assign_companies || [];
    return !L.length && !s.length
      ? !0
      : L.includes(b.id) ||
          s.some(
            (t) =>
              t.trim().toLowerCase() ===
              String(b.company || "")
                .trim()
                .toLowerCase(),
          );
  },
  Ne = (u) => Math.ceil((Date.parse(u) - Date.now()) / Y);
function Kt(u) {
  return (Array.isArray(u) ? u.slice(0, 80) : []).map((b, L) => ({
    id: m(b?.id, 20) || `i${L + 1}`,
    type: jt.includes(b?.type) ? b.type : "check",
    text: m(b?.text, 300) || `Punkt ${L + 1}`,
    required: !!b?.required,
    ...(b?.type === "check" && Ke[b?.prio] ? { prio: b.prio } : {}),
    ...(m(b?.hint, 600) ? { hint: m(b?.hint, 600) } : {}),
    ...(b?.type === "choice"
      ? {
          options: (Array.isArray(b?.options) ? b.options : String(b?.options || "").split(/\n|;/))
            .map((s) => m(s, 80))
            .filter(Boolean)
            .slice(0, 20),
        }
      : {}),
  }));
}
let st = null;
async function Gt(u) {
  if (typeof u != "string" || !u.includes(".") || u.length > 400) return !1;
  const b = new TextEncoder();
  st ||
    (st = await crypto.subtle.importKey(
      "raw",
      await crypto.subtle.digest("SHA-256", b.encode("charge-sim-v1:" + Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"))),
      { name: "HMAC", hash: "SHA-256" },
      !1,
      ["sign"],
    ));
  const [L, s] = u.split("."),
    t = Array.from(new Uint8Array(await crypto.subtle.sign("HMAC", st, b.encode(L))))
      .map((T) => T.toString(16).padStart(2, "0"))
      .join("");
  if (t.length !== s.length) return !1;
  let $ = 0;
  for (let T = 0; T < t.length; T++) $ |= t.charCodeAt(T) ^ s.charCodeAt(T);
  if ($) return !1;
  try {
    return JSON.parse(atob(L.replace(/-/g, "+").replace(/_/g, "/"))).e > Date.now();
  } catch {
    return !1;
  }
}
export const handle = async (u) => {
  const b = u.headers.get("origin"),
    L = {
      "Access-Control-Allow-Origin": b && kt.includes(b) ? b : kt[0],
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers":
        "\
Content-Type, apikey, Authorization",
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
      Vary: "Origin",
    },
    s = (l, n = 200) => new Response(JSON.stringify(l), { status: n, headers: L });
  if (u.method === "OPTIONS") return new Response(null, { status: 204, headers: L });
  if (u.method !== "POST") return s({ error: "Nur POST erlaubt" }, 405);
  if (Number(u.headers.get("content-length") || 0) > 25 * 1024 * 1024) return s({ error: "Anfrage zu gro\xDF" }, 413);
  let t;
  try {
    t = await u.json();
  } catch {
    return s({ error: "Ung\xFCltiges JSON" }, 400);
  }
  const $ = String(t?.action || "");
  let T = await Gt(t?.sim),
    F = T;
  const _e = () => T || t?.sim_show === !0,
    z = (l) => (T ? l.eq("is_sim", !0) : t?.sim_show === !0 ? l : l.eq("is_sim", !1));
  if (
    T &&
    [
      "checklist_save",
      "checklist_delete",
      "checklist_assign",
      "settings_save",
      "staff_delete",
      "contact_access_save",
      "contact_save_ext",
      "appt_delete",
    ].includes($)
  )
    return new Response(JSON.stringify({ error: "In der Simulation gesperrt" }), {
      status: 403,
      headers: { "Content-Type": "application/json" },
    });
  const He = u.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  if (be(`all:${He}`, 2e3)) return s({ error: "Zu viele Anfragen" }, 429);
  const iRaw = Lt(
      Deno.env.get("SUPABASE_URL"),
      Deno.env.get(
        "SUPABASE_SERVICE_ROLE_K\
EY",
      ),
      { auth: { persistSession: !1 } },
    ),
    TENANT = await resolveTenant(iRaw, t),
    i = scopeTenant(iRaw, TENANT),
    TROW = (await iRaw.from("charge_tenants").select("name,brand").eq("id", TENANT).maybeSingle()).data,
    BRAND_OBJ = publicBrand(TROW?.brand, TROW?.name), // Marke für die App-Anzeige (Whitelabel Schritt 4)
    BRAND = BRAND_OBJ.name,
    Et =
      (
        await iRaw.from("charge_support_config").select("key,value,tenant_id").in("tenant_id", [TENANT, "hc"]).in("key", [
          "MAIL_FROM",
          "NOTIFY_EMAIL",
          "TELEGRAM_CHAT_ID",
          "FIELD_DE\
FAULT_INCIDENTS",
          "FIELD_DEFAULT_DEFECTS",
          "FIELD_RATES",
          "FIELD_ROLES",
          "FIELD_REMIND_DAYS",
          "FIELD_URGENT_DAYS",
          "CRON_SECRET",
          "FIELD_DATA_ACCESS",
          "FIELD_GEO_MODE",
          "FIELD_GEO_RADIUS",
        ])
      ).data || [],
    // Einstellungen des Mandanten; nur CRON_SECRET ist plattformweit (hc)
    K = (l) =>
      (Et.find((n) => n.key === l && n.tenant_id === TENANT) ||
        (l === "CRON_SECRET" ? Et.find((n) => n.key === l && n.tenant_id === "hc") : null))?.value || "",
    me = (() => {
      try {
        const l = JSON.parse(K("FIELD_ROLES") || "null");
        if (Array.isArray(l) && l.length && l.every((n) => /^[a-z_]{2,30}$/.test(n?.k) && n?.l)) return l;
      } catch {}
      return Tt;
    })(),
    V = Math.max(1, +K("FIELD_REMIND_DAYS") || 14),
    J = Math.max(0, +K("FIELD_URGENT_DAYS") || 3),
    re = (l) => (Number.isInteger(l?.remind_days) ? l.remind_days : V),
    he = (l) => (Number.isInteger(l?.urgent_days) ? l.urgent_days : J),
    W = me.map((l) => l.k),
    Z = Object.fromEntries(me.map((l) => [l.k, l.l])),
    ot = new Set(me.filter((l) => l.resolve).map((l) => l.k)),
    $e = me.map((l) => ({ k: l.k, l: l.l, g: l.g || "Weitere", resolve: !!l.resolve, repair: !!l.repair })),
    Le = { ...Object.fromEntries(me.map((l) => [l.k, Number(l.rate) || 0])), km: 0.5 },
    ct = () => [
      { k: "kunden", l: "Kunden", cats: Ft },
      ...Object.entries(
        me.reduce((l, n) => ((l[n.g || "Weitere"] = l[n.g || "Weitere"] || []).push({ k: n.k, l: n.l }), l), {}),
      ).map(([l, n]) => ({
        k:
          {
            "Service & Technik": "service",
            "Partner & Standort": "partner",
            "Beh\xF6rden & Einsatzkr\xE4fte": "behoerden",
            Lieferanten:
              "liefera\
nten",
          }[l] || l.toLowerCase(),
        l,
        cats: n,
      })),
    ],
    ve = () => {
      let l = {};
      try {
        l = JSON.parse(K("FIELD_DATA_ACCESS") || "{}");
      } catch {}
      return Object.fromEntries(W.map((n) => [n, Ee[l[n]] ? l[n] : Rt[n] || "none"]));
    },
    ae = () => {
      try {
        const l = JSON.parse(K("FIELD_RATES") || "{}"),
          n = { ...Le };
        for (const d of Object.keys(Le)) Number.isFinite(+l[d]) && +l[d] >= 0 && (n[d] = +l[d]);
        return n;
      } catch {
        return { ...Le };
      }
    },
    se = (l, n, d) => {
      const e = Math.round(Number(String(l ?? "").replace(",", ".")));
      return l === "" || l == null || !Number.isFinite(e) ? null : Math.min(d, Math.max(n, e));
    },
    ye = (l, n, d) => {
      const e = Number(String(l ?? "").replace(",", "."));
      return l === "" || l == null || !Number.isFinite(e) ? null : Math.min(d, Math.max(n, Math.round(e * 100) / 100));
    },
    Te = (l) => Math.round(l * 100) / 100,
    ie = (l) =>
      K(l)
        .split(",")
        .map((n) => n.trim())
        .filter((n) => W.includes(n)),
    ue = (l, n, d) =>
      !l.field_hidden &&
      ((l.field_staff || []).includes(n.id) ||
        (l.field_roles || []).includes(n.role) ||
        (n.company &&
          (l.field_companies || []).some((e) => e.trim().toLowerCase() === String(n.company).trim().toLowerCase())) ||
        (!(l.field_staff || []).length &&
          !(l.field_roles || []).length &&
          !(l.field_companies || []).length &&
          d.includes(n.role))),
    dt = (l) => ({
      field_roles: (Array.isArray(l?.field_roles) ? l.field_roles : []).filter((n) => W.includes(n)),
      field_staff: (Array.isArray(l?.field_staff) ? l.field_staff : [])
        .filter((n) => typeof n == "string" && /^[0-9a-f-]{36}$/i.test(n))
        .slice(0, 200),
      field_companies: (Array.isArray(l?.field_companies) ? l.field_companies : [])
        .map((n) => m(n, 120))
        .filter(Boolean)
        .slice(0, 50),
      field_hidden: !!l?.field_hidden,
    }),
    Fe = async (l) => {
      if (!de.test(l || "")) return null;
      const { data: n } = await i
        .from("charge_stations")
        .select("id,project_id,name,address,chargers,connectors,notify_email,active,lat,lng")
        .or(
          `id.eq.${l},pr\
oject_id.eq.${l}`,
        )
        .limit(1);
      return n?.[0] || null;
    },
    Ye = ["aus", "hinweis", "foto", "sperre"],
    De = Ye.includes(K("FIELD_GEO_MODE")) ? K("FIELD_GEO_MODE") : "foto",
    Ae = Math.max(50, Math.min(5e3, +K("FIELD_GEO_RADIUS") || 300)),
    It = (l, n, d, e) => {
      const r = Math.PI / 180,
        o = Math.sin(((d - l) * r) / 2) ** 2 + Math.cos(l * r) * Math.cos(d * r) * Math.sin(((e - n) * r) / 2) ** 2;
      return Math.round(2 * 6371e3 * Math.asin(Math.sqrt(o)));
    };
  function lt(l, n) {
    const d = +n?.lat,
      e = +n?.lng,
      a = Math.max(0, Math.round(+n?.acc || 0)),
      r = typeof n?.at == "string" && !isNaN(Date.parse(n.at)) ? n.at : null,
      o =
        n?.lat != null &&
        n?.lng != null &&
        Number.isFinite(d) &&
        Number.isFinite(e) &&
        Math.abs(d) <= 90 &&
        Math.abs(e) <= 180 &&
        !(d === 0 && e === 0),
      c = l?.lat != null && l?.lng != null && Number.isFinite(+l.lat) && Number.isFinite(+l.lng);
    if (!o)
      return { ok: !1, reason: n?.denied ? "Standortfreigabe verweigert" : "kein Standort \xFCbermittelt", radius: Ae };
    const y = { lat: +d.toFixed(6), lng: +e.toFixed(6), acc: a, at: r, radius: Ae };
    if (!c) return { ...y, ok: !1, reason: "Projekt ohne Koordinaten – nicht pr\xFCfbar" };
    const w = It(d, e, +l.lat, +l.lng);
    if (r && Date.now() - Date.parse(r) > 15 * 6e4)
      return { ...y, dist: w, ok: !1, reason: "Standortangabe \xE4lter als 15 Minuten" };
    const v = w <= Ae + Math.min(a, 150);
    return {
      ...y,
      dist: w,
      ok: v,
      reason: v
        ? null
        : `${w >= 1e3 ? (w / 1e3).toFixed(1).replace(".", ",") + " km" : w + " m"} vom Standort entfernt`,
    };
  }
  const xt = (l) =>
    l
      ? l.ok
        ? `✓ vor Ort best\xE4tig\
t (${l.dist} m, Genauigkeit \xB1${l.acc} m)`
        : `⚠ nicht best\xE4tigt – ${l.reason}`
      : "–";
  async function ne(l, n, d, e = null, a = "field") {
    const r = Deno.env.get("RESEND_API_KEY"),
      o = K("MAIL_FROM");
    if (T || /\.invalid$/i.test(String(l || ""))) return !0;
    if (!r || !o || !l) return !1;
    try {
      const c = await fetch(
        "https://api.resend.com/e\
mails",
        {
          method: "POST",
          headers: { Authorization: `Bearer ${r}`, "Content-Type": "application/json" },
          body: JSON.stringify({
            from: o,
            to: l
              .split(",")
              .map((y) => y.trim())
              .filter(Boolean),
            subject: n,
            html: d,
          }),
        },
      );
      return (
        e &&
          (await i
            .from("charge_support_mails")
            .insert({
              session_id: e,
              kind: a,
              recipient: l,
              subject: n,
              status: c.ok ? "sent" : "failed",
              error: c.ok ? null : (await c.text()).slice(0, 500),
            })),
        c.ok
      );
    } catch {
      return !1;
    }
  }
  async function oe(l, n) {
    const d = Deno.env.get("TELEGRAM_BOT_TOKEN"),
      e = K("TELEGRAM_CHAT_ID");
    T ||
      !d ||
      !e ||
      (await fetch(`https://api.telegram.org/bot${d}/sendMessage`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ chat_id: e, text: l, ...(n ? { message_thread_id: n } : {}) }),
      }).catch(() => {}));
  }
  async function ft(l, n, d, e, a = {}) {
    const { data: r } = n
      ? await i
          .from("charge_support_incidents")
          .select("*")
          .eq("station_id", l.id)
          .eq("connector", n)
          .neq("status", "erledigt")
          .maybeSingle()
      : { data: null };
    if (r)
      return (
        await i
          .from("charge_support_incidents")
          .update({
            reports: (r.reports || 1) + 1,
            last_report_at: new Date().toISOString(),
            notes: [...(r.notes || []), e].slice(-200),
          })
          .eq("id", r.id),
        { ticket: r.ticket_no, attached: !0 }
      );
    const o = `ST-${new Date()
        .toISOString()
        .slice(2, 10)
        .replace(/-/g, "")}-${crypto.randomUUID().slice(0, 5).toUpperCase()}`,
      c = await i
        .from("charge_support_incidents")
        .insert({ is_sim: T, ticket_no: o, station_id: l.id, connector: n, flow: "field", title: d, notes: [e], ...a })
        .select("ticket_no")
        .single();
    if (c.error) throw new Error(c.error.message);
    return { ticket: o, attached: !1 };
  }
  const _t = {
    A: "A – sicherheitsrelevant",
    B: "B – funktionsrelevant",
    C: "C – optisch",
  };
  try {
    if ($ === "reminders") {
      const e = K("CRON_SECRET");
      if (
        !e ||
        u.headers.get(
          "x-c\
ron-key",
        ) !== e
      )
        return s({ error: "Nicht erlaubt" }, 401);
      // Plattform-Lauf (ohne tenant): zusätzlich jeden weiteren aktiven Mandanten anstoßen
      if (!t.tenant) {
        const { data: tl } = await iRaw.from("charge_tenants").select("id").eq("active", !0).neq("id", "hc");
        await Promise.allSettled(
          (tl || []).map((x) =>
            fetch(`${Deno.env.get("SUPABASE_URL")}/functions/v1/charge-field`, {
              method: "POST",
              headers: { "Content-Type": "application/json", "x-cron-key": e },
              body: JSON.stringify({ action: "reminders", tenant: x.id }),
            }),
          ),
        );
      }
      const { data: a } = await i
          .from("charge_stations")
          .select("id,project_id,name,address,notify_email")
          .eq("active", !0),
        { data: r } = await i
          .from("charge_checklists")
          .select(
            "id,title,interval_days,due_date,due_dates,remind_days,urgent_days,all_stations,stations,excluded_stations",
          )
          .eq("active", !0),
        { data: o } = await i
          .from("charge_field_reports")
          .select("station_id,checklist_id,finished_at")
          .eq("is_sim", !1)
          .order("finished_at", { ascending: !1 })
          .limit(1e4),
        { data: c } = await i
          .from("charge_field_defects")
          .select("defect_no,station_id,item_text,priority,due_at,status")
          .eq("is_sim", !1)
          .neq("status", "behoben"),
        { data: y } = await i
          .from("charge_field_appointments")
          .select("title,kind,starts_at,station_id")
          .eq("is_sim", !1)
          .eq("done", !1)
          .gte("starts_at", new Date().toISOString())
          .lte("starts_at", new Date(Date.now() + 40 * Y).toISOString()),
        w = {};
      for (const p of o || []) {
        const I = p.station_id + "|" + p.checklist_id;
        w[I] || (w[I] = p.finished_at);
      }
      const v = new Date().toLocaleDateString("en-US", { timeZone: wt, weekday: "short" }) === "Mon",
        O = (p, I, _) => p === I || p === _ || p === 1 || p === 0 || (p < 0 && (v || p === -1)),
        A = {};
      let k = 0;
      for (const p of a || []) {
        const I = [];
        for (const f of r || []) {
          if ((!f.interval_days && !f.due_date && !(f.due_dates || {})[p.id]) || !fe(f, p.id)) continue;
          const q = re(f),
            C = he(f),
            E = Se(f, p.id, w[p.id + "|" + f.id] || null, q);
          if (!E) continue;
          const x = Ne(E);
          O(x, q, C) && I.push({ kind: "Checkliste", title: f.title, due: E, days: x, rm: q, ug: C });
        }
        for (const f of (c || []).filter((q) => q.station_id === p.id && q.due_at)) {
          const q = Ne(f.due_at);
          O(q, V, J) &&
            I.push({
              kind: `Mangel ${f.defect_no} (Prio ${f.priority})`,
              title: f.item_text,
              due: f.due_at,
              days: q,
              rm: V,
              ug: J,
            });
        }
        for (const f of (y || []).filter((q) => q.station_id === p.id)) {
          const q = Ne(f.starts_at);
          (q === V || q === J || q === 1) &&
            I.push({
              kind: `Termin (${Be[f.kind] || f.kind})`,
              title: f.title,
              due: f.starts_at,
              days: q,
              rm: V,
              ug: J,
            });
        }
        if (!I.length) continue;
        I.sort((f, q) => f.days - q.days), (k += I.length);
        const _ = p.notify_email || K("NOTIFY_EMAIL");
        (A[_] = A[_] || []).push({ st: p, items: I });
      }
      const h = (p) => (p.days < 0 ? "#b42318" : p.days <= p.ug ? "#d9534f" : p.days <= p.rm ? "#c26a00" : "#333"),
        S = (p) =>
          p.days < 0 ? `−${-p.days} T. \xFCberf\xE4llig` : p.days === 0 ? "heute f\xE4llig" : `in ${p.days} T.`;
      for (const [p, I] of Object.entries(A)) {
        const _ = `<div style="font-family:Arial,sans-serif;max-width:680px;padding:20px"><div style="font-size:20px;font-we\
ight:bold;margin-bottom:12px"><span style="color:#F08C00">⚡</span> Erinnerung: anstehende Arbeiten</div>
          ${I.map(
            (
              C,
            ) => `<div style="background:#fff;border:1px solid #e1e6e3;border-radius:12px;padding:14px 16px;margin-bottom:12px"><b>${D(
              C.st.project_id || C.st.id,
            )}</b> <span style="color:#666">${D(C.st.address || C.st.name || "")}</span>
            <table style="width:100%;border-collapse:collapse;font-size:14px;margin-top:8px">${C.items
              .map(
                (E) => `<tr><td style="padding:6px 0;border-top:1px solid\
 #eee">${D(E.kind)}<br><b>${D(E.title)}</b></td><td style="padding:6px 0;border-top:1px solid #eee;text-align:right;white-space:nowrap"><b style="color:${h(E)}"\
>${S(E)}</b><br><span style="color:#666">${xe(E.due).split(",")[0]}</span></td></tr>`,
              )
              .join("")}</table></div>`,
          ).join("")}
          <p style="color:#666;font-size:12px">Orange = Erinnerung (Standard 14 Tage vorher) \xB7 Hellrot = dringend (3 Tage vorher) \xB7 Rot = \xFCberf\xE4llig. Einstellun\
gen im Dashboard unter Maintenance.</p></div>`,
          f = I.reduce((C, E) => C + E.items.length, 0),
          q = I.reduce((C, E) => C + E.items.filter((x) => x.days < 0).length, 0);
        await ne(
          p,
          `⏰ ${f}\
 anstehende Arbeit${f > 1 ? "en" : ""}${q ? ` \xB7 ${q} \xFCberf\xE4llig` : ""} – ${BRAND} Maintenance`,
          _,
        );
      }
      return (
        k &&
          (await oe(
            `⏰ Erinnerung: ${k} anstehen\
de Arbeit(en)
` +
              Object.values(A)
                .flat()
                .map((p) => `${p.st.project_id || p.st.id}: ` + p.items.map((I) => `${I.title} (${S(I)})`).join(", "))
                .join(`
`),
          )),
        s({ ok: !0, items: k, mails: Object.keys(A).length })
      );
    }
    if ($ === "site_report") {
      if (be(`site:${He}`, 30)) return s({ error: "Zu viele Meldungen" }, 429);
      const e = m(t.sid, 60),
        a = m(t.flow, 30) || "other";
      if (!e || !/^[A-Za-z0-9-]{8,60}$/.test(e)) return s({ error: "Sitzung fehlt" }, 400);
      const r = await Fe(String(t.station || ""));
      if (!r || !r.active) return s({ error: "Standort unbekannt" }, 404);
      const { data: o } = await i.from("charge_support_sessions").select("*").eq("id", e).maybeSingle();
      if (o && o.station_id !== r.id) return s({ error: "Sitzung passt nicht" }, 400);
      const c = m(t.title, 160) || "Meldung",
        y = m(t.desc, 2e3),
        w = m(t.spot, 120),
        v = m(t.name, 80);
      let O = m(t.email, 200);
      O && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(O) && (O = null);
      const A = m(t.phone, 60),
        k = m(t.lang, 10) || "de",
        h = (m(t.card, 60) || "").toUpperCase().replace(/\s+/g, ""),
        S = m(t.emsp, 60),
        p =
          [O, A].filter(Boolean).join(
            "\
 \xB7 ",
          ) || null,
        I = a === "billing",
        _ = I
          ? `AB-${new Date().toISOString().slice(2, 10).replace(/-/g, "")}-${crypto.randomUUID().slice(0, 5).toUpperCase()}`
          : Ge(),
        f = Oe(t.photo);
      let q = null;
      if (f) {
        await i.storage.createBucket(Q, { public: !1 }).catch(() => {});
        const N = `${r.id}/kunde/${_}.jpg`;
        (
          await i.storage.from(Q).upload(N, f, {
            contentType:
              "im\
age/jpeg",
            upsert: !0,
          })
        ).error || (q = N);
      }
      const C = Ut[a] || "B";
      if (!I) {
        const { error: N } = await i.from("charge_field_defects").insert({
          is_sim: T,
          defect_no: _,
          station_id: r.id,
          checklist_title:
            "\
Kundenmeldung",
          item_text: c,
          note: [w ? "Platz: " + w : "", y].filter(Boolean).join(" \xB7 ") || null,
          photo: q,
          created_by: "Kunde" + (v ? " " + v : ""),
          priority: C,
          due_at: pe(C),
          source:
            "\
kunde",
          session_id: e,
          subscribers: O ? [{ email: O, lang: k }] : [],
          geo: t.geo ? lt(r, t.geo) : null,
        });
        if (N) throw new Error(N.message);
      }
      o ||
        (await i
          .from("charge_support_sessions")
          .insert({
            is_sim: T,
            id: e,
            station_id: r.id,
            station_known: !0,
            lang: k,
            user_agent: m(u.headers.get("user-agent"), 300),
            outcome: "open",
          }));
      const { data: E } = await i
        .from(
          "charge_\
support_sessions",
        )
        .select("event_count,outcome")
        .eq("id", e)
        .maybeSingle();
      await i
        .from("charge_support_sessions")
        .update({
          last_event_at: new Date().toISOString(),
          event_count: (E?.event_count || 0) + 1,
          summary_sent_at: null,
          ticket_no: _,
          ...(p ? { contact: p } : {}),
          ...(["open", "chat", "solved", "hotline"].includes(E?.outcome || "open")
            ? {
                outcome:
                  "\
ticket",
              }
            : {}),
        })
        .eq("id", e),
        await i.from("charge_support_events").insert({
          session_id: e,
          type: "ticket_submit",
          connector: null,
          data: {
            ticketNo: _,
            kind: I
              ? "anliegen"
              : "mang\
el",
            flow: a,
            title: c,
            desc: y,
            spot: w,
            name: v,
            email: O,
            phone: A,
            contact: p,
            card: h || void 0,
            emsp: S || void 0,
            priority: I ? void 0 : C,
          },
        }),
        (O || A || h) &&
          (await i
            .rpc(
              "charge_link_custo\
mer",
              { p_session: e, p_email: O, p_phone: A, p_card: h || null, p_emsp: S, p_name: v, p_tenant: TENANT },
            )
            .then(
              () => {},
              () => {},
            ));
      const x = I ? "Anliegen (Abrechnung)" : `Mangel am Standort \xB7 Priorit\xE4t ${_t[C]}`,
        M = `<div style="font-family:Arial,sans-serif;max-width:640px;padding:20px"><div style="background:${I ? "#1d4ed8" : "#9a6700"};color:#fff;border-radius:12px 12px 0 0\
;padding:14px 18px;font-size:18px;font-weight:bold">${I ? "\u{1F4B6}" : "\u{1F4CD}"} ${D(x)} \xB7 ${D(_)}</div>
        <div style="background:#fff;border:1px solid #e1e6e3;border-top:0;border-radius:0 0 12px 12px;padding:16px 18px"><table style="font-size:14px;line-heigh\
t:1.6">
        <tr><td style="color:#666;padding-right:14px">Standort</td><td>${D((r.project_id || r.id) + (r.address ? " – " + r.address : ""))}</td></tr><tr><td style="co\
lor:#666">Thema</td><td><b>${D(c)}</b></td></tr>
        ${w ? `<tr><td style="color:#666">Platz</td><td>${D(w)}</td></tr>` : ""}<tr><td style="color:#666">Beschreibung</td><td>${D(y || "–")}</td></tr>
        <tr><td style="color:#666">Kunde</td><td>${D([v, p, h ? "Karte " + h + (S ? " (" + S + ")" : "") : ""].filter(Boolean).join(" \xB7 ") || "anonym")}</td></tr></table>
        <p style="color:#666;font-size:13px">${
          I
            ? "Kein technischer Vorgang – bitte mit dem Kunden kl\xE4ren."
            : "Kein Ausfall: Der Ladepunkt bleibt in der Ku\
nden-App verf\xFCgbar. Der Mangel erscheint im Dashboard unter „M\xE4ngel“."
        }</p></div></div>`;
      await ne(
        r.notify_email || K("NOTIFY_EMAIL"),
        `${
          I
            ? "\u{1F4B6} Anl\
iegen"
            : "\u{1F4CD} Mangel"
        } ${_} \xB7 ${r.project_id || r.id} \xB7 ${c}`,
        M,
      ),
        await oe(`${I ? "\u{1F4B6} Anliegen" : "\u{1F4CD} Mangel (Prio " + C + ")"} ${_} \xB7 ${r.project_id || r.id}
${c}${y ? ": " + y : ""}${
          w
            ? `
Platz: ` + w
            : ""
        }`);
      let U;
      if (O) {
        const N = k.startsWith("en");
        U = (await ne(
          O,
          N
            ? `Your report ${_} – ${BRAND} Support`
            : `Ihre Meldung ${_} – ${BRAND} Supp\
ort`,
          `<div style="font-family:Arial,sans-serif;max-width:560px;padding:20px"><div style="font-size:20px;font-weight:bold;margin-bottom:12px"><span style="color:\
#F08C00">⚡</span> ${BRAND} Support</div><div style="background:#fff;border:1px solid #e1e6e3;border-radius:12px;padding:18px"><b>${
            N
              ? "Thank you – we'\
re on it!"
              : "Danke – wir k\xFCmmern uns darum!"
          }</b><p>${N ? "Your reference number" : "Ihre Vorgangsnummer"}: <b>${D(_)}</b></p><p>${D(c)}${y ? "<br>" + D(y) : ""}</\
p><p>${D((r.project_id || r.id) + (r.address ? " – " + r.address : ""))}</p></div></div>`,
          e,
          "customer",
        ))
          ? "sent"
          : "failed";
      }
      return s({ ok: !0, ticketNo: _, kind: I ? "anliegen" : "mangel", ...(U ? { customerMail: U } : {}) });
    }
    // Marke für den Anmeldebildschirm (Mandant aus der Station im QR-Code)
    if ($ === "brand") return s({ brand: BRAND_OBJ });
    if ($ === "login") {
      if (be(`login:${He}`, 12, 15 * 6e4)) return s({ error: "Zu viele Versuche – bitte 15 Minuten warten." }, 429);
      const e = String(t.pin || "");
      if (!/^\d{4,8}$/.test(e)) return s({ error: "PIN falsch" }, 401);
      // Mit Station: nur Mitarbeiter dieses Mandanten; ohne Station: alle Mandanten
      const { data: a } = await (m(t.station, 40) ? i : iRaw)
        .from("charge_field_staff")
        .select(
          "id,name,company,role,tenant_id,pin_hash,sta\
tions,active",
        )
        .eq("active", !0);
      let r = null;
      for (const y of a || []) {
        const [w, v] = String(y.pin_hash || "").split("$");
        if (w && v && ze(v, await Ie(w + ":" + e))) {
          r = y;
          break;
        }
      }
      if (!r) return s({ error: "PIN falsch" }, 401);
      const o = m(t.station, 40) ? await Fe(String(t.station)) : null;
      if (o && r.stations?.length && !r.stations.includes(o.id))
        return s(
          {
            error:
              "\
F\xFCr diesen Standort sind Sie nicht freigeschaltet.",
          },
          403,
        );
      await iRaw.from("charge_field_staff").update({ last_login_at: new Date().toISOString() }).eq("id", r.id);
      const c = Pt(JSON.stringify({ e: Date.now() + Ct, s: r.id })),
        // Anmeldung ohne Station: Marke des Mandanten des Mitarbeiters
        staffBrand =
          r.tenant_id && r.tenant_id !== TENANT
            ? await (async () => {
                const { data: tr } = await iRaw.from("charge_tenants").select("name,brand").eq("id", r.tenant_id).maybeSingle();
                return publicBrand(tr?.brand, tr?.name);
              })()
            : BRAND_OBJ;
      return s({
        token: c + "." + (await bt("charge-field-v1", c)),
        staff: { name: r.name, company: r.company, role: r.role, role_label: Z[r.role] || r.role },
        brand: staffBrand,
      });
    }
    if (
      [
        "staff_list",
        "staff_save",
        "staff_delete",
        "checklist_list",
        "checklist_save",
        "checklist_delete",
        "report_list",
        "report_get",
        "defect_list",
        "defect_upd\
ate",
        "incident_assign",
        "settings_get",
        "settings_save",
        "economics",
        "checklist_assign",
        "incident_field_info",
        "defect_escalate_admin",
        "schedule",
        "appt_save",
        "appt_\
delete",
        "contact_meta",
        "contact_save_ext",
        "contact_access_save",
        "contact_links",
        "report_share",
        "release_list",
        "release_decide",
        "release_grant",
      ].includes($)
    ) {
      const ACtx = await adminContext(iRaw, await St("charge-admin-v1", t.token));
      if (!ACtx) return s({ error: "Bitte neu anmelden" }, 401);
      // Rollen (../_shared/admin-auth.ts): lesen für alle, Tagesgeschäft für Disposition, Rest nur Administrator
      if (
        !mayDo(
          ACtx.role,
          $,
          ["staff_list", "checklist_list", "report_list", "report_get", "defect_list", "settings_get", "economics", "incident_field_info", "schedule", "contact_meta", "contact_links", "release_list"],
          ["checklist_save", "defect_update", "incident_assign", "checklist_assign", "defect_escalate_admin", "appt_save", "appt_delete", "contact_save_ext", "report_share", "release_decide"],
        )
      )
        return s(denied(ACtx.role), 403);
      if ($ === "staff_list") {
        const { data: e } = await z(
            i.from("charge_field_staff").select(
              "id,name,co\
mpany,phone,email,role,pin_hint,stations,active,created_at,last_login_at,hourly_rate,contact_id,history_all,is_sim",
            ),
          ).order("name"),
          { data: a } = await z(
            i
              .from(
                "cha\
rge_field_reports",
              )
              .select("staff_id"),
          ).limit(1e4),
          r = {};
        for (const k of a || []) k.staff_id && (r[k.staff_id] = (r[k.staff_id] || 0) + 1);
        const o = (e || []).map((k) => k.contact_id).filter(Boolean),
          { data: c } = o.length
            ? await i.from("charge_customers").select("id,parent_id,rates,data_access,category").in("id", o)
            : { data: [] },
          y = (c || []).map((k) => k.parent_id).filter(Boolean),
          { data: w } = y.length
            ? await i.from("charge_customers").select("id,company,name,rates").in("id", y)
            : { data: [] },
          v = ae(),
          O = ve(),
          A = (k) => {
            const h = (c || []).find((p) => p.id === k.contact_id),
              S = h && (w || []).find((p) => p.id === h.parent_id);
            return k.hourly_rate != null
              ? { rate: +k.hourly_rate, src: "Person (Zugang)" }
              : h?.rates?.hourly != null
                ? {
                    rate: +h.rates.hourly,
                    src: "Person",
                  }
                : S?.rates?.hourly != null
                  ? { rate: +S.rates.hourly, src: "Firma " + (S.company || S.name) }
                  : { rate: v[k.role] ?? 0, src: "Kategorie " + (Z[k.role] || k.role) };
          };
        return s({
          staff: (e || []).map((k) => {
            const h = (c || []).find((p) => p.id === k.contact_id),
              S = A(k);
            return {
              ...k,
              reports: r[k.id] || 0,
              eff_rate: S.rate,
              rate_src: S.src,
              data_access: h?.data_access || O[k.role] || "none",
              data_src: h?.data_access ? "Kontakt" : "Kategorie",
            };
          }),
          roles: Z,
          role_info: $e,
          rates: ae(),
        });
      }
      if ($ === "staff_save") {
        const e = t.staff || {},
          a = m(e.name, 120);
        if (!a) return s({ error: "Name fehlt" }, 400);
        const r = W.includes(e.role) ? e.role : "technik",
          o = {
            name: a,
            company: m(e.company, 120),
            phone: m(e.phone, 60),
            email: m(e.email, 200),
            role: r,
            active: e.active !== !1,
            hourly_rate: ye(e.hourly_rate, 0, 1e3),
            contact_id: typeof e.contact_id == "string" && /^[0-9a-f-]{36}$/i.test(e.contact_id) ? e.contact_id : null,
            stations: (Array.isArray(e.stations) ? e.stations : [])
              .map((A) => m(A, 40))
              .filter((A) => A && de.test(A))
              .slice(0, 500),
          },
          c = String(e.pin || "");
        if (c) {
          if (!/^\d{4,8}$/.test(c)) return s({ error: "PIN: 4 bis 8 Ziffern" }, 400);
          // PINs sind plattformweit eindeutig (Anmeldung ohne Station sucht über alle Mandanten).
          // Begrenzung je Mandant, damit fremde PINs nicht durch Ausprobieren ermittelt werden können.
          if (be(`pinset:${TENANT}`, 30)) return s({ error: "Zu viele PIN-\xC4nderungen – bitte sp\xE4ter erneut." }, 429);
          const { data: A } = await iRaw.from("charge_field_staff").select("id,pin_hash");
          for (const h of A || []) {
            if (h.id === e.id) continue;
            const [S, p] = String(h.pin_hash || "").split("$");
            if (S && p && ze(p, await Ie(S + ":" + c)))
              return s({ error: "Diese PIN ist schon vergeben – bitte eine andere w\xE4hlen." }, 400);
          }
          const k = Ue(crypto.getRandomValues(new Uint8Array(8)).buffer);
          (o.pin_hash = k + "$" + (await Ie(k + ":" + c))), (o.pin_hint = "••" + c.slice(-2));
        }
        const y = m(e.id, 40);
        if (!y && !c) return s({ error: "Bitte eine PIN vergeben" }, 400);
        const w = y
            ? i.from("charge_field_staff").update(o).eq("id", y).select("id").single()
            : i.from("charge_field_staff").insert(o).select("id").single(),
          { data: v, error: O } = await w;
        if (O) throw new Error(O.message);
        return s({ ok: !0, id: v.id });
      }
      if ($ === "staff_delete") {
        const e = m(t.id, 40),
          { count: a } = await i
            .from("charge_field_reports")
            .select("id", { count: "exact", head: !0 })
            .eq("staff_id", e);
        return a
          ? (await i.from("charge_field_staff").update({ active: !1 }).eq("id", e), s({ ok: !0, deactivated: !0 }))
          : (await i.from("charge_field_staff").delete().eq("id", e), s({ ok: !0, deleted: !0 }));
      }
      if ($ === "checklist_list") {
        const { data: e } = await i
          .from(
            "cha\
rge_checklists",
          )
          .select("*")
          .order("sort")
          .order("title");
        return s({ checklists: e || [], roles: Z, role_info: $e });
      }
      if ($ === "checklist_save") {
        const e = t.checklist || {},
          a = m(e.title, 120);
        if (!a) return s({ error: "Titel fehlt" }, 400);
        let r = m(e.id, 40);
        if (
          (r ||
            (r =
              (a
                .toLowerCase()
                .normalize("NFD")
                .replace(/[̀-ͯ]/g, "")
                .replace(/[^a-z0-9]+/g, "-")
                .replace(/^-|-$/g, "")
                .slice(0, 30) || "liste") +
              "-" +
              crypto.randomUUID().slice(0, 4)),
          !de.test(r))
        )
          return s({ error: "ID ung\xFCltig" }, 400);
        const o = Kt(e.items);
        if (!o.length) return s({ error: "Mindestens ein Pr\xFCfpunkt" }, 400);
        const c = {
          id: r,
          title: a,
          description: m(e.description, 500),
          roles: (Array.isArray(e.roles) ? e.roles : []).filter((w) => W.includes(w)),
          scope: ["site", "charger", "connector"].includes(e.scope) ? e.scope : "charger",
          interval_days: Number.isInteger(+e.interval_days) && +e.interval_days > 0 ? +e.interval_days : null,
          items: o,
          active: e.active !== !1,
          sort: Number.isFinite(+e.sort) ? +e.sort : 100,
          updated_at: new Date().toISOString(),
          all_stations: e.all_stations !== !1,
          stations: qe(e.stations),
          excluded_stations: qe(e.excluded_stations),
          due_date: X(e.due_date),
          due_dates: Object.fromEntries(
            Object.entries(e.due_dates && typeof e.due_dates == "object" ? e.due_dates : {})
              .filter(([w, v]) => de.test(w) && X(v))
              .slice(0, 500),
          ),
          remind_days: se(e.remind_days, 0, 365),
          urgent_days: se(e.urgent_days, 0, 365),
          assign_staff: (Array.isArray(e.assign_staff) ? e.assign_staff : [])
            .filter((w) => typeof w == "string" && /^[0-9a-f-]{36}$/i.test(w))
            .slice(0, 200),
          assign_companies: (Array.isArray(e.assign_companies) ? e.assign_companies : [])
            .map((w) => m(w, 120))
            .filter(Boolean)
            .slice(0, 100),
        };
        if (!c.roles.length) return s({ error: "Mindestens eine Rolle ausw\xE4hlen" }, 400);
        const { error: y } = await i.from("charge_checklists").upsert(c);
        if (y) throw new Error(y.message);
        return s({ ok: !0, id: r });
      }
      if ($ === "checklist_assign") {
        const e = m(t.station, 40);
        if (!e || !de.test(e)) return s({ error: "Standort fehlt" }, 400);
        const a = new Set(qe(t.on)),
          { data: r } = await i.from("charge_checklists").select("id,all_stations,stations,excluded_stations");
        for (const o of r || []) {
          const c = a.has(o.id),
            y = fe(o, e);
          if (c === y) continue;
          const w =
            o.all_stations !== !1
              ? {
                  excluded_stations: c
                    ? (o.excluded_stations || []).filter((v) => v !== e)
                    : [...new Set([...(o.excluded_stations || []), e])],
                }
              : { stations: c ? [...new Set([...(o.stations || []), e])] : (o.stations || []).filter((v) => v !== e) };
          await i.from("charge_checklists").update(w).eq("id", o.id);
        }
        return s({ ok: !0 });
      }
      if ($ === "incident_field_info") {
        const { data: e } = await z(
            i.from("charge_support_incidents").select(
              "reported_by,field_compa\
nies",
            ),
          )
            .eq("ticket_no", m(t.ticket_no, 40))
            .maybeSingle(),
          a = e?.reported_by || null;
        if (a?.photo) {
          const { data: r } = await i.storage.from(Q).createSignedUrl(a.photo, 3600);
          a.photo_url = r?.signedUrl || null;
        }
        return s({ reported_by: a, field_companies: e?.field_companies || [] });
      }
      if ($ === "checklist_delete") {
        const e = m(t.id, 40),
          { count: a } = await i
            .from("charge_field_reports")
            .select("id", { count: "exact", head: !0 })
            .eq("checklist_id", e);
        return a
          ? (await i.from("charge_checklists").update({ active: !1 }).eq("id", e), s({ ok: !0, deactivated: !0 }))
          : (await i.from("charge_checklists").delete().eq("id", e), s({ ok: !0, deleted: !0 }));
      }
      if ($ === "report_list") {
        let e = z(
          i
            .from(
              "charge_field_repo\
rts",
            )
            .select(
              "id,report_no,station_id,charger,connector,checklist_id,checklist_title,staff_name,company,role,finished_at,started_at,result,ticket_no,resolved_ti\
cket,work_started_at,work_minutes,measured_minutes,pause_minutes,time_corrected,travel_minutes,km,material_cost,total_cost,defect_no,geo,geo_photo",
            ),
        )
          .order(
            "fin\
ished_at",
            { ascending: !1 },
          )
          .limit(300);
        m(t.station, 40) && (e = e.eq("station_id", t.station)),
          m(t.checklist, 40) && (e = e.eq("checklist_id", t.checklist)),
          m(t.staff, 40) && (e = e.eq("staff_id", t.staff)),
          ["ok", "maengel", "offen"].includes(t.result) && (e = e.eq("result", t.result)),
          le(t.from) && (e = e.gte("finished_at", le(t.from))),
          le(t.to, !0) && (e = e.lte("finished_at", le(t.to, !0)));
        const a = m(t.q, 60);
        if (a) {
          const c = `*${a.replace(/[^A-Za-z0-9äöüÄÖÜß@._ -]/g, "").replace(/\s+/g, "*")}*`;
          e = e.or(`report_\
no.ilike.${c},staff_name.ilike.${c},company.ilike.${c},notes.ilike.${c},ticket_no.ilike.${c},checklist_title.ilike.${c},defect_no.ilike.${c}`);
        }
        const { data: r, error: o } = await e;
        if (o) throw new Error(o.message);
        return s({ reports: r || [] });
      }
      if ($ === "settings_get")
        return s({
          incidents: ie("FIELD_DEFAULT_INCIDENTS"),
          defects:
            ie(
              "FIELD_DEFAULT_DEFE\
CTS",
            ),
          roles: Z,
          role_info: $e,
          rates: ae(),
          remind: V,
          urgent: J,
          data_access: ve(),
          data_levels: Ee,
          geo_mode: De,
          geo_radius: Ae,
          geo_modes: Ye,
        });
      if ($ === "settings_save") {
        Ye.includes(t.geo_mode) &&
          (await i
            .from("charge_support_config")
            .upsert({ key: "FIELD_GEO_MODE", value: t.geo_mode, updated_at: new Date().toISOString() })),
          t.geo_radius != null &&
            t.geo_radius !== "" &&
            Number.isFinite(+t.geo_radius) &&
            (await i
              .from("charge_support_config")
              .upsert({
                key: "FIELD_GEO_RADIUS",
                value: String(Math.max(50, Math.min(5e3, Math.round(+t.geo_radius)))),
                updated_at: new Date().toISOString(),
              }));
        const e = (a) => (Array.isArray(a) ? a : []).filter((r) => W.includes(r)).join(",");
        if (
          (await i.from("charge_support_config").upsert([
            {
              key: "\
FIELD_DEFAULT_INCIDENTS",
              value: e(t.incidents),
              updated_at: new Date().toISOString(),
            },
            { key: "FIELD_DEFAULT_DEFECTS", value: e(t.defects), updated_at: new Date().toISOString() },
          ]),
          t.remind != null || t.urgent != null)
        ) {
          const a = se(t.remind, 1, 365) ?? V,
            r = Math.min(se(t.urgent, 0, 365) ?? J, a);
          await i.from("charge_support_config").upsert([
            {
              key: "FIELD_REMI\
ND_DAYS",
              value: String(a),
              updated_at: new Date().toISOString(),
            },
            { key: "FIELD_URGENT_DAYS", value: String(r), updated_at: new Date().toISOString() },
          ]);
        }
        if (t.data_access && typeof t.data_access == "object") {
          const a = Object.fromEntries(W.map((r) => [r, Ee[t.data_access[r]] ? t.data_access[r] : ve()[r]]));
          await i
            .from("charge_support_config")
            .upsert({ key: "FIELD_DATA_ACCESS", value: JSON.stringify(a), updated_at: new Date().toISOString() });
        }
        if (t.rates && typeof t.rates == "object") {
          const a = {};
          for (const r of Object.keys(Le)) {
            const o = ye(t.rates[r], 0, 1e3);
            a[r] = o ?? ae()[r];
          }
          await i
            .from("charge_support_config")
            .upsert({ key: "FIELD_RATES", value: JSON.stringify(a), updated_at: new Date().toISOString() });
        }
        return s({ ok: !0 });
      }
      if ($ === "incident_assign") {
        const e = m(t.ticket_no, 40),
          { data: a } = await z(i.from("charge_support_incidents").select("id,notes")).eq("ticket_no", e).maybeSingle();
        if (!a) return s({ error: "Nicht gefunden" }, 404);
        const r = dt(t),
          { error: o } = await i.from("charge_support_incidents").update(r).eq("id", a.id);
        if (o) throw new Error(o.message);
        return s({ ok: !0, ...r });
      }
      if ($ === "defect_list") {
        let e = z(i.from("charge_field_defects").select("*")).order("created_at", { ascending: !1 }).limit(500);
        ["offen", "in_arbeit", "behoben"].includes(t.status)
          ? (e = e.eq("status", t.status))
          : t.status === "open" && (e = e.neq("status", "behoben")),
          m(t.station, 40) && (e = e.eq("station_id", t.station));
        const { data: a, error: r } = await e;
        if (r) throw new Error(r.message);
        const o = [];
        for (const c of a || [])
          if (c.photo) {
            const { data: y } = await i.storage.from(Q).createSignedUrl(c.photo, 3600);
            o.push({ ...c, photo_url: y?.signedUrl || null });
          } else o.push(c);
        return s({ defects: o, remind: V, urgent: J });
      }
      if ($ === "defect_update") {
        const { data: e } = await z(i.from("charge_field_defects").select("*")).eq("id", m(t.id, 40)).maybeSingle();
        if (!e) return s({ error: "Nicht gefunden" }, 404);
        const a = dt(t),
          r = m(t.note, 1e3);
        Ke[t.priority] &&
          t.priority !== e.priority &&
          ((a.priority = t.priority), (a.due_at = pe(t.priority, Date.parse(e.created_at)))),
          typeof t.due_at == "string" &&
            /^\d{4}-\d{2}-\d{2}$/.test(t.due_at) &&
            (a.due_at = new Date(t.due_at + "T18:00:00+01:00").toISOString()),
          ["offen", "in_arbeit", "behoben"].includes(t.status) &&
            t.status !== e.status &&
            ((a.status = t.status),
            t.status === "behoben"
              ? ((a.resolved_at = new Date().toISOString()), (a.resolved_by = "Dashboard"), (a.resolve_note = r))
              : ((a.resolved_at = null), (a.resolved_by = null))),
          (r || a.status) &&
            (a.notes = [
              ...(e.notes || []),
              { at: new Date().toISOString(), text: r || "", status: a.status || null, by: "Dashboard" },
            ].slice(-100));
        const { error: o } = await i
          .from(
            "charg\
e_field_defects",
          )
          .update(a)
          .eq("id", e.id);
        if (o) throw new Error(o.message);
        return s({ ok: !0 });
      }
      if ($ === "defect_escalate_admin") {
        const { data: e } = await z(
          i
            .from(
              "charge\
_field_defects",
            )
            .select("*"),
        )
          .eq("id", m(t.id, 40))
          .maybeSingle();
        if (!e) return s({ error: "Nicht gefunden" }, 404);
        const a = await Fe(e.station_id),
          r =
            Number.isInteger(t.connector) && t.connector > 0
              ? [t.connector]
              : e.connector
                ? [e.connector]
                : e.charger
                  ? (a.connectors || []).filter((c) => c.charger === e.charger).map((c) => c.n)
                  : [];
        if (!r.length) return s({ error: "Bitte einen Ladepunkt w\xE4hlen" }, 400);
        const o = [];
        for (const c of r)
          o.push(
            (
              await ft(
                a,
                c,
                e.item_text,
                {
                  at: new Date().toISOString(),
                  text: `⬆ Aus Mangel ${
                    e.defect_no
                  } eskaliert (Dashboard): ${e.item_text}${e.note ? " – " + e.note : ""}`,
                  status: null,
                  by: "Dashboard",
                },
                {
                  field_roles: e.field_roles || [],
                  field_staff: e.field_staff || [],
                  field_companies: e.field_companies || [],
                },
              )
            ).ticket,
          );
        return (
          await i
            .from("charge_field_defects")
            .update({
              escalated_ticket: o.join(", "),
              status: "behoben",
              resolved_at: new Date().toISOString(),
              resolved_by: "Dashboard",
              resolve_note: "Zur St\xF6rung eskaliert: " + o.join(", "),
              notes: [
                ...(e.notes || []),
                {
                  at: new Date().toISOString(),
                  text:
                    "Zur St\xF6run\
g eskaliert: " + o.join(", "),
                  status: "behoben",
                  by: "Dashboard",
                },
              ].slice(-100),
            })
            .eq("id", e.id),
          s({ ok: !0, tickets: o })
        );
      }
      if ($ === "contact_meta")
        return s({ clusters: ct(), rates: ae(), data_access: ve(), data_levels: Ee, roles: Z, role_info: $e });
      if ($ === "contact_save_ext") {
        const e = t.contact || {},
          a = m(e.id, 40);
        if (!a || !/^[0-9a-f-]{36}$/i.test(a)) return s({ error: "Kontakt fehlt" }, 400);
        const r = new Set(ct().flatMap((S) => S.cats.map((p) => p.k))),
          o = (S, p) => ye(S, 0, p),
          c =
            e.rates && typeof e.rates == "object"
              ? { hourly: o(e.rates.hourly, 1e3), km: o(e.rates.km, 10), flat: o(e.rates.flat, 1e4) }
              : null,
          y =
            e.terms && typeof e.terms == "object"
              ? {
                  customer_no: m(e.terms.customer_no, 60),
                  payment_days: se(e.terms.payment_days, 0, 365),
                  discount: o(e.terms.discount, 100),
                  contract_until: X(e.terms.contract_until),
                  pricelist: m(e.terms.pricelist, 300),
                  note: m(e.terms.note, 500),
                }
              : null,
          w = (S) =>
            S && Object.values(S).some((p) => p != null)
              ? Object.fromEntries(Object.entries(S).filter(([, p]) => p != null))
              : null,
          v =
            typeof e.parent_id == "string" && /^[0-9a-f-]{36}$/i.test(e.parent_id) && e.parent_id !== a
              ? e.parent_id
              : null,
          O = {
            kind: e.kind === "company" ? "company" : "person",
            category: r.has(e.category) ? e.category : null,
            categories: (Array.isArray(e.categories) ? e.categories : [])
              .filter((S) => r.has(S) && S !== e.category)
              .slice(0, 10),
            parent_id: v,
            address: m(e.address, 300),
            website: m(e.website, 200),
            tags: (Array.isArray(e.tags) ? e.tags : String(e.tags || "").split(","))
              .map((S) => m(S, 40))
              .filter(Boolean)
              .slice(0, 20),
            stations: qe(e.stations),
            rates: w(c),
            terms: w(y),
            data_access: Ee[e.data_access] ? e.data_access : null,
            active: e.active !== !1,
            updated_at: new Date().toISOString(),
          },
          { data: A, error: k } = await i
            .from("charge_customers")
            .update(O)
            .eq("id", a)
            .select(
              "id,name,company,em\
ail,phone,parent_id",
            )
            .single();
        if (k) throw new Error(k.message);
        let h = A.company;
        if (v && !h) {
          const { data: S } = await i.from("charge_customers").select("company,name").eq("id", v).maybeSingle();
          (h = S?.company || S?.name || null),
            h && (await i.from("charge_customers").update({ company: h }).eq("id", a));
        }
        return (
          await i
            .from("charge_field_staff")
            .update({ name: A.name || A.company || "Kontakt", company: h, email: A.email, phone: A.phone })
            .eq("contact_id", a),
          s({ ok: !0 })
        );
      }
      if ($ === "contact_access_save") {
        const e = m(t.contact_id, 40);
        if (!e || !/^[0-9a-f-]{36}$/i.test(e)) return s({ error: "Kontakt fehlt" }, 400);
        const { data: a } = await i
          .from("charge_customers")
          .select(
            "id,name,company,email,phone,cate\
gory,categories,parent_id",
          )
          .eq("id", e)
          .maybeSingle();
        if (!a) return s({ error: "Kontakt nicht gefunden" }, 404);
        const { data: r } = await i.from("charge_field_staff").select("id").eq("contact_id", e).maybeSingle(),
          o = W.includes(t.role)
            ? t.role
            : W.includes(a.category)
              ? a.category
              : (a.categories || []).find((A) => W.includes(A));
        if (!o)
          return s(
            {
              error:
                "\
Bitte eine Service-Rolle w\xE4hlen (Kategorie aus Service & Technik, Partner, Lieferanten oder Beh\xF6rden).",
            },
            400,
          );
        const c = {
            contact_id: e,
            name: a.name || a.company || "Kontakt",
            company: a.company,
            email: a.email,
            phone: a.phone,
            role: o,
            active: t.active !== !1,
            stations: qe(t.stations),
            hourly_rate: ye(t.hourly_rate, 0, 1e3),
            history_all: !!t.history_all,
          },
          y = String(t.pin || "");
        if (y) {
          if (!/^\d{4,8}$/.test(y)) return s({ error: "PIN: 4 bis 8 Ziffern" }, 400);
          // PINs sind plattformweit eindeutig (Anmeldung ohne Station sucht über alle Mandanten).
          // Begrenzung je Mandant, damit fremde PINs nicht durch Ausprobieren ermittelt werden können.
          if (be(`pinset:${TENANT}`, 30)) return s({ error: "Zu viele PIN-\xC4nderungen – bitte sp\xE4ter erneut." }, 429);
          const { data: A } = await iRaw.from("charge_field_staff").select("id,pin_hash");
          for (const h of A || []) {
            if (h.id === r?.id) continue;
            const [S, p] = String(h.pin_hash || "").split("$");
            if (S && p && ze(p, await Ie(S + ":" + y)))
              return s(
                {
                  error:
                    "Die\
se PIN ist schon vergeben – bitte eine andere w\xE4hlen.",
                },
                400,
              );
          }
          const k = Ue(crypto.getRandomValues(new Uint8Array(8)).buffer);
          (c.pin_hash = k + "$" + (await Ie(k + ":" + y))), (c.pin_hint = "••" + y.slice(-2));
        }
        if (!r && !y) return s({ error: "Bitte eine PIN vergeben" }, 400);
        const w = r
            ? i.from("charge_field_staff").update(c).eq("id", r.id).select("id").single()
            : i.from("charge_field_staff").insert(c).select("id").single(),
          { data: v, error: O } = await w;
        if (O) throw new Error(O.message);
        return s({ ok: !0, id: v.id });
      }
      if ($ === "contact_links") {
        const e = m(t.id, 40);
        if (!e || !/^[0-9a-f-]{36}$/i.test(e)) return s({ error: "Kontakt fehlt" }, 400);
        const { data: a } = await i
          .from(
            "charge_cust\
omers",
          )
          .select("id,name,company,kind,category,parent_id,rates")
          .eq("id", e)
          .maybeSingle();
        if (!a) return s({ error: "Nicht gefunden" }, 404);
        const { data: r } = await i
            .from("charge_customers")
            .select("id,name,email,phone,category")
            .eq("parent_id", e)
            .order("name"),
          o = [e, ...(r || []).map((_) => _.id)],
          { data: c } = await i
            .from(
              "charge_field_sta\
ff",
            )
            .select("id,name,role,active,contact_id,hourly_rate")
            .in("contact_id", o),
          y = (c || []).map((_) => _.id),
          w = (a.company || "").trim().toLowerCase(),
          { data: v } = await i
            .from("charge_checklists")
            .select("id,title,assign_staff,assign_companies,roles,active")
            .eq("active", !0),
          O = (v || [])
            .filter(
              (_) =>
                (_.assign_staff || []).some((f) => y.includes(f)) ||
                (w && (_.assign_companies || []).some((f) => f.trim().toLowerCase() === w)),
            )
            .map((_) => ({ id: _.id, title: _.title })),
          { data: A } = await z(
            i.from("charge_field_appointments").select(
              "\
id,title,kind,starts_at,station_id,assign_staff,assign_companies,contact_id,done",
            ),
          )
            .gte("starts_at", new Date(Date.now() - 30 * Y).toISOString())
            .order("starts_at")
            .limit(500),
          k = (A || [])
            .filter(
              (_) =>
                _.contact_id === e ||
                (_.assign_staff || []).some((f) => y.includes(f)) ||
                (w && (_.assign_companies || []).some((f) => f.trim().toLowerCase() === w)),
            )
            .map(({ assign_staff: _, assign_companies: f, ...q }) => q),
          { data: h } = y.length
            ? await z(
                i.from("charge_field_reports").select(
                  "report_no,checklist_title,station_id,finished_at\
,work_minutes,total_cost,staff_name",
                ),
              )
                .in("staff_id", y)
                .order("finished_at", { ascending: !1 })
                .limit(200)
            : { data: [] },
          S = ae(),
          p = a.parent_id
            ? (
                await i
                  .from(
                    "charge_cust\
omers",
                  )
                  .select("name,company,rates")
                  .eq("id", a.parent_id)
                  .maybeSingle()
              ).data
            : null,
          I = W.includes(a.category) ? a.category : null;
        return s({
          members: r || [],
          staff: c || [],
          checklists: O,
          appointments: k,
          reports: h || [],
          report_sum: {
            n: (h || []).length,
            minutes: (h || []).reduce((_, f) => _ + (f.work_minutes || 0), 0),
            cost: Te((h || []).reduce((_, f) => _ + (+f.total_cost || 0), 0)),
          },
          rate_chain: {
            category: I ? S[I] : null,
            category_label: I ? Z[I] : null,
            company: p?.rates || null,
            company_name: p ? p.company || p.name : null,
            own: a.rates || null,
            km: S.km,
          },
        });
      }
      if ($ === "appt_save") {
        const e = t.appointment || {},
          a = m(e.title, 160),
          r =
            typeof e.starts_at == "string" && !isNaN(Date.parse(e.starts_at))
              ? new Date(e.starts_at).toISOString()
              : null;
        if (!a || !r) return s({ error: "Titel und Datum fehlen" }, 400);
        const o =
            typeof e.ends_at == "string" && !isNaN(Date.parse(e.ends_at)) && Date.parse(e.ends_at) >= Date.parse(r)
              ? new Date(e.ends_at).toISOString()
              : null,
          c = {
            is_sim: T,
            title: a,
            kind: Be[e.kind] ? e.kind : "termin",
            starts_at: r,
            ends_at: o,
            all_day: !!e.all_day,
            station_id: m(e.station_id, 40) && de.test(e.station_id) ? e.station_id : null,
            assign_staff: (Array.isArray(e.assign_staff) ? e.assign_staff : [])
              .filter((A) => typeof A == "string" && /^[0-9a-f-]{36}$/i.test(A))
              .slice(0, 100),
            assign_companies: (Array.isArray(e.assign_companies) ? e.assign_companies : [])
              .map((A) => m(A, 120))
              .filter(Boolean)
              .slice(0, 50),
            contact_id: typeof e.contact_id == "string" && /^[0-9a-f-]{36}$/i.test(e.contact_id) ? e.contact_id : null,
            checklist_id: m(e.checklist_id, 40) && de.test(e.checklist_id) ? e.checklist_id : null,
            note: m(e.note, 2e3),
            done: !!e.done,
            updated_at: new Date().toISOString(),
          },
          y = m(e.id, 40),
          w = y
            ? i.from("charge_field_appointments").update(c).eq("id", y).select("id").single()
            : i
                .from(
                  "charg\
e_field_appointments",
                )
                .insert(c)
                .select("id")
                .single(),
          { data: v, error: O } = await w;
        if (O) throw new Error(O.message);
        return s({ ok: !0, id: v.id });
      }
      if ($ === "appt_delete")
        return await i.from("charge_field_appointments").delete().eq("id", m(t.id, 40)), s({ ok: !0 });
      if ($ === "schedule") {
        const e = le(t.from) || new Date(Date.now() - 7 * Y).toISOString(),
          a = le(t.to, !0) || new Date(Date.now() + 90 * Y).toISOString(),
          r = Date.parse(e),
          o = Date.parse(a),
          c = m(t.station, 40);
        let y = i
          .from("charge_stations")
          .select(
            "id,project_id,name,addres\
s",
          )
          .eq("active", !0);
        c && (y = y.eq("id", c));
        const { data: w } = await y,
          { data: v } = await i
            .from("charge_checklists")
            .select(
              "id,title,roles,interval_days,due_date,due_dates\
,remind_days,urgent_days,all_stations,stations,excluded_stations,assign_staff,assign_companies",
            )
            .eq("active", !0),
          { data: O } = await z(i.from("charge_field_reports").select("station_id,checklist_id,finished_at"))
            .order("finished_at", { ascending: !1 })
            .limit(1e4),
          A = {};
        for (const _ of O || []) {
          const f = _.station_id + "|" + _.checklist_id;
          A[f] || (A[f] = _.finished_at);
        }
        const k = [];
        for (const _ of w || [])
          for (const f of v || []) {
            if (!fe(f, _.id) || (!f.interval_days && !f.due_date && !(f.due_dates || {})[_.id])) continue;
            const q = re(f),
              C = Se(f, _.id, A[_.id + "|" + f.id] || null, q);
            if (!C) continue;
            const E = X((f.due_dates || {})[_.id]) || X(f.due_date);
            let x = Date.parse(C),
              M = 0;
            if (x < Date.now())
              k.push({
                type: "checkliste",
                id: f.id,
                station_id: _.id,
                title: f.title,
                at: C,
                remind: q,
                urgent: he(f),
                roles: f.roles,
                fixed: E,
                overdue: !0,
                last: A[_.id + "|" + f.id] || null,
              });
            else
              for (
                ;
                x <= o &&
                M < 24 &&
                (x >= r &&
                  k.push({
                    type: "checkliste",
                    id: f.id,
                    station_id: _.id,
                    title: f.title,
                    at: new Date(x).toISOString(),
                    remind: q,
                    urgent: he(f),
                    roles: f.roles,
                    fixed: M === 0 ? E : null,
                    planned: M > 0,
                    last: (M === 0 && A[_.id + "|" + f.id]) || null,
                  }),
                !!f.interval_days);

              )
                (x += f.interval_days * Y), M++;
          }
        let h = z(
          i.from("charge_field_defects").select(
            "id,defect_no,statio\
n_id,item_text,priority,due_at,status,source",
          ),
        )
          .neq("status", "behoben")
          .not("due_at", "is", null)
          .lte("due_at", a);
        c && (h = h.eq("station_id", c));
        const { data: S } = await h;
        for (const _ of S || [])
          k.push({
            type: "mangel",
            id: _.id,
            station_id: _.station_id,
            title: _.item_text,
            at: _.due_at,
            priority: _.priority,
            defect_no: _.defect_no,
            source: _.source,
            remind: V,
            urgent: J,
            overdue: Date.parse(_.due_at) < Date.now(),
          });
        let p = z(i.from("charge_field_appointments").select("*"))
          .gte("starts_at", e)
          .lte("starts_at", a)
          .order("starts_at");
        c && (p = p.eq("station_id", c));
        const { data: I } = await p;
        for (const _ of I || [])
          k.push({
            type: "termin",
            ..._,
            at: _.starts_at,
            remind: V,
            urgent: J,
            checklist_title: (_.checklist_id && (v || []).find((f) => f.id === _.checklist_id)?.title) || null,
          });
        return (
          k.sort((_, f) => Date.parse(_.at) - Date.parse(f.at)),
          s({ from: e, to: a, items: k, kinds: Be, remind: V, urgent: J })
        );
      }
      if ($ === "economics") {
        const e = le(t.from) || new Date(Date.now() - 2592e6).toISOString(),
          a = le(t.to, !0) || new Date().toISOString(),
          r = m(t.station, 40);
        let o = z(
            i.from("charge_field_reports").select(
              "id,report_no,station_id,charger,connector,checklist_id,checklist_title,staff_id,staff_name,company,role,started_at,work_sta\
rted_at,finished_at,work_minutes,measured_minutes,pause_minutes,time_corrected,time_note,travel_minutes,km,material_text,material_cost,hourly_rate,km_rate,labor\
_cost,travel_cost,total_cost,result,ticket_no,resolved_ticket,defect_no",
            ),
          )
            .gte("finished_at", e)
            .lte("finished_at", a)
            .order("finished_at", { ascending: !1 })
            .limit(5e3),
          c = z(
            i
              .from("charge_support_incidents")
              .select("ticket_no,station_id,connector,title,status,created_at,resolved_at,reports"),
          )
            .gte("created_at", e)
            .lte("created_at", a)
            .limit(5e3);
        r && ((o = o.eq("station_id", r)), (c = c.eq("station_id", r)));
        const [{ data: y, error: w }, { data: v, error: O }] = await Promise.all([o, c]);
        if (w || O) throw new Error((w || O).message);
        const A = (v || []).map((x) => x.ticket_no),
          { data: k } = A.length
            ? await z(
                i.from("charge_field_reports").select(
                  "ticket_no,work_started_at,finished_at,resolved_tic\
ket",
                ),
              ).in("ticket_no", A.slice(0, 1e3))
            : { data: [] };
        let h = i.from("charge_stations").select("id,project_id,name,address,connectors,active").eq("active", !0);
        r && (h = h.eq("id", r));
        const { data: S } = await h,
          { data: p } = await i
            .from("charge_checklists")
            .select(
              "id,title,interval_days,roles,all_stations,stations,excluded_stations,due_date,\
due_dates,remind_days,urgent_days",
            )
            .eq("active", !0),
          { data: I } = await z(i.from("charge_field_reports").select("station_id,checklist_id,finished_at"))
            .order(
              "finish\
ed_at",
              { ascending: !1 },
            )
            .limit(5e3),
          _ = {};
        for (const x of I || []) {
          const M = x.station_id + "|" + x.checklist_id;
          _[M] || (_[M] = x.finished_at);
        }
        const f = [],
          q = [];
        for (const x of S || [])
          for (const M of p || []) {
            if (!fe(M, x.id)) continue;
            const U = _[x.id + "|" + M.id],
              N = re(M),
              H = Se(M, x.id, U || null, N);
            if (!H) continue;
            const R = Ne(H),
              B = X((M.due_dates || {})[x.id]) || X(M.due_date),
              G = {
                station_id: x.id,
                project_id: x.project_id,
                checklist_id: M.id,
                checklist_title: M.title,
                interval_days: M.interval_days,
                last: U || null,
                due: H,
                days: R,
                remind: N,
                urgent: he(M),
                fixed: B,
              };
            R <= N && q.push(G), (R < 0 || (!U && !B)) && f.push(G);
          }
        let C = z(
          i.from("charge_field_defects").select(
            "defect_no,station_id,priority,status,created_at,re\
solved_at,due_at,source",
          ),
        )
          .or(`status.neq.behoben,created_at.gte.${e}`)
          .limit(5e3);
        r && (C = C.eq("station_id", r));
        const { data: E } = await C;
        return s({
          from: e,
          to: a,
          rates: ae(),
          reports: y || [],
          incidents: v || [],
          ticket_reports: k || [],
          overdue: f,
          upcoming: q,
          defects: E || [],
          remind: V,
          urgent: J,
          stations: (S || []).map((x) => ({
            id: x.id,
            project_id: x.project_id,
            name: x.name,
            address: x.address,
            connectors: (x.connectors || []).length,
          })),
        });
      }
      if ($ === "release_list") {
        const { data: e } = await z(i.from("charge_checklist_releases").select("*"))
          .order("created_at", { ascending: !1 })
          .limit(100);
        return s({ items: e || [] });
      }
      if ($ === "release_decide" || $ === "release_grant") {
        let e;
        if ($ === "release_grant") {
          const o = m(t.station_id, 40),
            c = m(t.checklist_id, 40);
          if (!o || !c) return s({ error: "Standort/Checkliste fehlt" }, 400);
          const { data: y, error: w } = await i
            .from(
              "charge_checklist_release\
s",
            )
            .insert({
              is_sim: T,
              station_id: o,
              checklist_id: c,
              unit: m(t.unit, 20),
              checklist_title: m(t.checklist_title, 160),
              staff_name: "Disposition",
              reason:
                m(t.note, 500) ||
                "Frei\
gabe durch Disposition",
              status: "angefragt",
            })
            .select("*")
            .single();
          if (w) throw new Error(w.message);
          e = y;
        } else {
          const { data: o } = await z(
            i
              .from(
                "charge_checklist_releas\
es",
              )
              .select("*"),
          )
            .eq("id", m(t.id, 40))
            .maybeSingle();
          e = o;
        }
        if (!e) return s({ error: "Nicht gefunden" }, 404);
        const a = $ === "release_grant" || !!t.approve,
          r = Math.min(30, Math.max(1, +t.days || 7));
        if (
          (await i
            .from("charge_checklist_releases")
            .update({
              status: a ? "freigegeben" : "abgelehnt",
              decided_at: new Date().toISOString(),
              decided_note: m(t.note, 500),
              valid_until: a ? new Date(Date.now() + r * Y).toISOString() : null,
            })
            .eq("id", e.id),
          e.staff_id)
        ) {
          const { data: o } = await i
            .from("charge_field_staff")
            .select(
              "email,n\
ame",
            )
            .eq("id", e.staff_id)
            .maybeSingle();
          o?.email &&
            (await ne(
              o.email,
              a
                ? `✅ Vorziehen freigegeben: ${e.checklist_title || "Pr\xFCfung"}`
                : `Vorziehen abgelehnt: ${e.checklist_title || "Pr\xFCfung"}`,
              a
                ? `<p>Ihre Anfrage wurde freigegeben. Sie k\xF6nnen <b>${D(e.checklist_title || "die Pr\xFCfung")}</b> bis ${new Date(
                    Date.now() + r * Y,
                  ).toLocaleDateString(
                    "de-DE",
                  )} im Service-Zugang durchf\xFChren (einmalig).</p>${t.note ? `<p>Hinweis: ${D(t.note)}</p>` : ""}`
                : `<p>Ihre Anfrage zum Vorziehen von \
<b>${D(e.checklist_title || "der Pr\xFCfung")}</b> wurde abgelehnt.${t.note ? "<br>Begr\xFCndung: " + D(t.note) : ""}</p>`,
            ));
        }
        return s({ ok: !0 });
      }
      if ($ === "report_share") {
        const { error: e } = await i
          .from("charge_field_reports")
          .update({ shared_field: !!t.shared })
          .eq("id", m(t.id, 40));
        if (e) throw new Error(e.message);
        return s({ ok: !0 });
      }
      if (
        $ ===
        "re\
port_get"
      ) {
        const { data: e } = await z(i.from("charge_field_reports").select("*")).eq("id", m(t.id, 40)).maybeSingle();
        if (!e) return s({ error: "Nicht gefunden" }, 404);
        const a = [];
        for (const o of e.answers || [])
          if (o.photo) {
            const { data: c } = await i.storage.from(Q).createSignedUrl(o.photo, 3600);
            a.push({ ...o, photo_url: c?.signedUrl || null });
          } else a.push(o);
        const r = (e.geo_photo && (await i.storage.from(Q).createSignedUrl(e.geo_photo, 3600)).data?.signedUrl) || null;
        return s({ report: { ...e, answers: a, geo_photo_url: r } });
      }
    }
    const l = await St("charge-field-v1", t.token);
    if (!l) return s({ error: "Bitte neu anmelden", relogin: !0 }, 401);
    const { data: n } = await i
      .from("charge_field_staff")
      .select("id,name,company,role,stations,active,hourly_rate,contact_id,history_all,is_sim")
      .eq("id", l.s)
      .maybeSingle();
    if (!n || !n.active) return s({ error: "Zugang gesperrt", relogin: !0 }, 401);
    if ((n.is_sim && (T = !0), (F = !!n.is_sim), $ === "projects")) {
      let e = i
        .from("charge_stations")
        .select("id,project_id,name,address,connectors")
        .eq("active", !0)
        .order("project_id");
      n.stations?.length && (e = e.in("id", n.stations));
      const { data: a } = await e,
        r = (a || []).map((h) => h.id);
      if (!r.length) return s({ projects: [] });
      const [{ data: o }, { data: c }, { data: y }, { data: w }] = await Promise.all([
          i
            .from("charge_support_incidents")
            .select("station_id,field_roles,field_staff,field_companies,field_hidden")
            .eq(
              "\
is_sim",
              F,
            )
            .in("station_id", r)
            .neq("status", "erledigt"),
          i
            .from("charge_field_defects")
            .select("station_id,field_roles,field_staff,field_companies,field_hidden")
            .eq("is_sim", F)
            .in("station_id", r)
            .neq("status", "behoben"),
          i
            .from("charge_checklists")
            .select(
              "id,interval_days,all_stations,stations,excluded_stations,due_date,\
due_dates,remind_days,urgent_days,assign_staff,assign_companies",
            )
            .eq("active", !0)
            .contains("roles", [n.role]),
          i
            .from("charge_field_reports")
            .select(
              "station_id,c\
hecklist_id,finished_at",
            )
            .eq("is_sim", F)
            .in("station_id", r)
            .order("finished_at", { ascending: !1 })
            .limit(5e3),
        ]),
        v = ie("FIELD_DEFAULT_INCIDENTS"),
        O =
          ie(
            "FIELD_DEFAULT\
_DEFECTS",
          ),
        A = {};
      for (const h of w || []) {
        const S = h.station_id + "|" + h.checklist_id;
        A[S] || (A[S] = h.finished_at);
      }
      const k = (a || []).map((h) => {
        const S = (y || [])
            .filter((f) => fe(f, h.id) && Me(f, n))
            .map((f) => {
              const q = Se(f, h.id, A[h.id + "|" + f.id] || null, re(f));
              return q ? { days: Ne(q), rm: re(f), ug: he(f) } : null;
            })
            .filter(Boolean),
          p = S.filter((f) => f.days <= 0).length,
          I = S.filter((f) => f.days > 0 && f.days <= f.rm).length,
          _ = S.filter((f) => f.days > 0 && f.days <= f.ug).length;
        return {
          id: h.id,
          project_id: h.project_id,
          name: h.name,
          address: h.address,
          connectors: (h.connectors || []).length,
          incidents: (o || []).filter((f) => f.station_id === h.id && ue(f, n, v)).length,
          defects: (c || []).filter((f) => f.station_id === h.id && ue(f, n, O)).length,
          due: p,
          soon: I,
          urgent: _,
        };
      });
      return s({ projects: k });
    }
    const d = await Fe(String(t.station || ""));
    if (!d) return s({ error: "Standort unbekannt" }, 404);
    if (n.stations?.length && !n.stations.includes(d.id))
      return s({ error: "F\xFCr diesen Standort sind Sie nicht freigeschaltet." }, 403);
    if ($ === "home") {
      const { data: e } = await i
          .from(
            "charge_check\
lists",
          )
          .select(
            "id,title,description,roles,scope,interval_days,items,sort,all_stations,stations,excluded_stations,due_date,due_dates,remind_days,urgent_days,ass\
ign_staff,assign_companies",
          )
          .eq("active", !0)
          .contains("roles", [n.role])
          .order("sort"),
        { data: a } = await i
          .from("charge_support_incidents")
          .select(
            "ticket_no,connec\
tor,title,status,created_at,reports,flow,reported_by,field_roles,field_staff,field_companies,field_hidden",
          )
          .eq("is_sim", F)
          .eq("station_id", d.id)
          .neq(
            "status",
            "e\
rledigt",
          )
          .order("created_at"),
        { data: r } = n.contact_id
          ? await i.from("charge_customers").select("data_access").eq("id", n.contact_id).maybeSingle()
          : { data: null },
        o = r?.data_access || ve()[n.role] || "none",
        c = (a || []).filter((E) => ue(E, n, ie("FIELD_DEFAULT_INCIDENTS"))),
        y = {};
      if (o !== "none") {
        const E = c.filter((R) => !R.reported_by).map((R) => R.ticket_no),
          { data: x } = E.length
            ? await i
                .from("charge_support_incidents")
                .select("ticket_no,first_session")
                .eq("is_sim", F)
                .in("ticket_no", E)
            : { data: [] },
          M = (x || []).map((R) => R.first_session).filter(Boolean),
          { data: U } = M.length
            ? await i.from("charge_support_sessions").select("id,contact,customer_id").in("id", M)
            : { data: [] },
          N = (U || []).map((R) => R.customer_id).filter(Boolean),
          { data: H } = N.length
            ? await i.from("charge_customers").select("id,name,company,phone,email").in("id", N)
            : { data: [] };
        for (const R of x || []) {
          const B = (U || []).find((te) => te.id === R.first_session),
            G = B && (H || []).find((te) => te.id === B.customer_id),
            ee = G ? G.name || G.company : null,
            ke = G ? [G.phone, G.email].filter(Boolean).join(" \xB7 ") : B?.contact;
          (ee || ke) && (y[R.ticket_no] = o === "full" ? { name: ee, contact: ke } : { name: ee || "Kunde" });
        }
      }
      const w = c.map(
          ({ field_roles: E, field_staff: x, field_companies: M, field_hidden: U, reported_by: N, ...H }) => ({
            ...H,
            reporter: N ? `${N.name}${N.company ? " (" + N.company + ")" : ""}` : null,
            desc: N?.desc || null,
            customer: y[H.ticket_no] || null,
          }),
        ),
        { data: v } = await i
          .from("charge_field_defects")
          .select(
            "id,defect_no,report_no,charger,connector,checklist_title,item_text,note,status,created_at,created_by,priority,due_at,source\
,incident_ticket,field_roles,field_staff,field_companies,field_hidden",
          )
          .eq("is_sim", F)
          .eq("station_id", d.id)
          .neq("status", "behoben")
          .order("priority")
          .order(
            "du\
e_at",
          ),
        O = (v || [])
          .filter((E) => ue(E, n, ie("FIELD_DEFAULT_DEFECTS")))
          .map(({ field_roles: E, field_staff: x, field_companies: M, field_hidden: U, ...N }) => ({
            ...N,
            created_by: N.source === "kunde" && o === "none" ? "Kunde" : N.created_by,
          })),
        { data: A } = await i
          .from("charge_field_reports")
          .select(
            "report_no,checklist_id,checklist_title,staff_id,staff_name,com\
pany,finished_at,result,charger,connector,work_minutes,shared_field",
          )
          .eq("is_sim", F)
          .eq("station_id", d.id)
          .order("finished_at", { ascending: !1 })
          .limit(60),
        k = (E) => n.history_all || E.staff_id === n.id || E.shared_field,
        h = {};
      for (const E of A || [])
        h[E.checklist_id] ||
          (h[E.checklist_id] = k(E) ? E : { finished_at: E.finished_at, staff_name: null, hidden: !0 });
      const { data: S } = await i
          .from("charge_field_reports")
          .select("checklist_id,charger,connector,finished_at")
          .eq("is_sim", F)
          .eq("station_id", d.id)
          .order(
            "\
finished_at",
            { ascending: !1 },
          )
          .limit(1e3),
        { data: p } = await i
          .from("charge_checklist_releases")
          .select("id,checklist_id,unit,status,valid_until,staff_id,created_at")
          .eq("is_sim", F)
          .eq("station_id", d.id)
          .in("status", ["angefragt", "freigegeben"]),
        { data: I } = await i
          .from("charge_field_appointments")
          .select("checklist_id,starts_at")
          .eq("is_sim", F)
          .eq("station_id", d.id)
          .eq("done", !1)
          .not("checklist_id", "is", null)
          .gte("starts_at", new Date(Date.now() - 7 * Y).toISOString())
          .lte("starts_at", new Date(new Date().setHours(23, 59, 59, 999)).toISOString()),
        _ = (E) => {
          const x = Dt(E, d.id, S || [], re(E));
          if (!Object.keys(x).length || (I || []).some((R) => R.checklist_id === E.id)) return null;
          for (const R of Object.keys(x)) (p || []).some((B) => At(B, E.id, R)) && delete x[R];
          const M = E.scope || "site",
            U = M === "site" ? 1 : M === "charger" ? (d.chargers || []).length : (d.connectors || []).length,
            N = Object.keys(x).length;
          if (!N) return null;
          const H = (p || []).find((R) => R.checklist_id === E.id && R.status === "angefragt" && R.staff_id === n.id);
          return {
            all: N >= Math.max(1, U),
            units: x,
            open_from: Object.values(x)
              .map((R) => R.open_from)
              .sort()[0],
            last: Object.values(x)
              .map((R) => R.last)
              .sort()
              .pop(),
            pending: !!H,
          };
        },
        { data: f } = await i
          .from("charge_field_appointments")
          .select("id,title,kind,starts_at,ends_at,all_day,note,checklist_id,assign_staff,assign_companies")
          .eq("is_sim", F)
          .eq("station_id", d.id)
          .eq("done", !1)
          .gte("starts_at", new Date(Date.now() - Y).toISOString())
          .lte("starts_at", new Date(Date.now() + 60 * Y).toISOString())
          .order("starts_at")
          .limit(20),
        q = (f || [])
          .filter((E) => Me(E, n))
          .map(({ assign_staff: E, assign_companies: x, ...M }) => ({ ...M, kind_label: Be[M.kind] || M.kind })),
        { count: C } = n.stations?.length
          ? { count: n.stations.length }
          : await i.from("charge_stations").select("id", { count: "exact", head: !0 }).eq("active", !0);
      return s({
        brand: BRAND_OBJ,
        appointments: q,
        project_count: C || 1,
        me: {
          name: n.name,
          company: n.company,
          role: n.role,
          role_label: Z[n.role] || n.role,
          can_resolve: ot.has(n.role),
        },
        geo: { mode: De, radius: Ae, station_has_coords: d.lat != null && d.lng != null },
        station: {
          id: d.id,
          project_id: d.project_id,
          name: d.name,
          address: d.address,
          lat: d.lat,
          lng: d.lng,
          chargers: (d.chargers || []).map((E) => ({ n: E.n, label: E.label, model: E.model })),
          connectors: d.connectors,
        },
        checklists: (e || [])
          .filter((E) => fe(E, d.id) && Me(E, n))
          .map(
            ({
              all_stations: E,
              stations: x,
              excluded_stations: M,
              due_dates: U,
              due_date: N,
              assign_staff: H,
              assign_companies: R,
              ...B
            }) => ({
              ...B,
              last: h[B.id] || null,
              next_due: Se({ ...B, due_date: N, due_dates: U }, d.id, h[B.id]?.finished_at || null, re(B)),
              fixed: X((U || {})[d.id]) || X(N),
              remind: re(B),
              urgent: he(B),
              lock: _({ ...B, due_date: N, due_dates: U }),
            }),
          ),
        remind: V,
        urgent: J,
        incidents: w,
        defects: O,
        recent: (A || [])
          .filter(k)
          .slice(0, 10)
          .map(({ staff_id: E, shared_field: x, ...M }) => M),
        history: n.history_all
          ? "\
all"
          : "own",
        roles: $e,
        data_access: o,
      });
    }
    if ($ === "early_request") {
      const { data: e } = await i
        .from("charge_checklists")
        .select(
          "id,title,roles,scope,all_stations,stations,e\
xcluded_stations,assign_staff,assign_companies",
        )
        .eq("id", m(t.checklist_id, 40))
        .maybeSingle();
      if (!e || !e.roles.includes(n.role) || !fe(e, d.id) || !Me(e, n))
        return s(
          {
            error:
              "\
Checkliste nicht verf\xFCgbar",
          },
          400,
        );
      if (be(`early:${n.id}`, 10)) return s({ error: "Zu viele Anfragen" }, 429);
      const a = m(t.unit, 20),
        { data: r } = await i
          .from(
            "charge_chec\
klist_releases",
          )
          .select("id")
          .eq("is_sim", F)
          .eq("station_id", d.id)
          .eq("checklist_id", e.id)
          .eq("staff_id", n.id)
          .eq("status", "angefragt")
          .limit(1);
      if ((r || []).length) return s({ ok: !0, already: !0 });
      const o = m(t.reason, 500);
      return (
        await i
          .from("charge_checklist_releases")
          .insert({
            is_sim: F,
            station_id: d.id,
            checklist_id: e.id,
            checklist_title: e.title,
            unit: a,
            staff_id: n.id,
            staff_name: n.name,
            company: n.company,
            reason: o,
            status: "angefragt",
          }),
        await ne(
          d.notify_email || K("NOTIFY_EMAIL"),
          `⏩ Vorziehen angefragt: ${e.title} \xB7 ${d.project_id || d.id}`,
          `<p><b>${D(n.name)}</b>${n.company ? " (" + D(n.company) + ")" : ""} m\xF6chte <b>${D(e.title)}</b> am Standort ${D(d.project_id || d.id)}\
 vor der n\xE4chsten F\xE4lligkeit durchf\xFChren.</p>${o ? `<p>Begr\xFCndung: ${D(o)}</p>` : ""}<p>Freigeben oder ablehnen im Dashboard unter <b>Maintenance &amp; \
Actions</b>.</p>`,
        ),
        s({ ok: !0 })
      );
    }
    if ($ === "incident_report") {
      if (be(`fir:${n.id}`, 40)) return s({ error: "Zu viele Meldungen" }, 429);
      const e =
          Number.isInteger(t.connector) && (d.connectors || []).some((_) => _.n === t.connector) ? t.connector : 0,
        a = m(t.title, 120),
        r = m(t.desc, 2e3);
      if (!a || !r) return s({ error: "Bitte Problem ausw\xE4hlen und beschreiben." }, 400);
      const o = (Array.isArray(t.roles) ? t.roles : []).filter((_) => W.includes(_)),
        c = new Date().toISOString(),
        y = `${n.name}${n.company ? " (" + n.company + ")" : ""}`;
      let w = null;
      const v = Oe(t.photo),
        O = e ? it(d, e) : "Standort allgemein",
        { data: A } = e
          ? await i
              .from("charge_support_incidents")
              .select("*")
              .eq("is_sim", F)
              .eq("station_id", d.id)
              .eq(
                "co\
nnector",
                e,
              )
              .neq("status", "erledigt")
              .maybeSingle()
          : { data: null };
      let k = A,
        h = !!A;
      const S =
        k?.ticket_no || `ST-${c.slice(2, 10).replace(/-/g, "")}-${crypto.randomUUID().slice(0, 5).toUpperCase()}`;
      if (v) {
        await i.storage.createBucket(Q, { public: !1 }).catch(() => {});
        const _ = `${d.id}/incidents/${S}-${Date.now().toString(36)}.jpg`;
        (await i.storage.from(Q).upload(_, v, { contentType: "image/jpeg", upsert: !0 })).error || (w = _);
      }
      const p = {
        at: c,
        text: `\u{1F527} Gemeldet vom Field-Service: ${y} – ${a}: ${r}${
          o.length ? " \xB7 Reparatur durch: " + o.map((_) => Z[_]).join(", ") : ""
        }`,
        status: null,
        by: n.name,
      };
      if (k) {
        const _ = { reports: (k.reports || 1) + 1, last_report_at: c, notes: [...(k.notes || []), p].slice(-200) };
        o.length && !(k.field_roles || []).length && !(k.field_staff || []).length && (_.field_roles = o),
          await i.from("charge_support_incidents").update(_).eq("id", k.id);
      } else {
        const _ = await i
          .from("charge_support_incidents")
          .insert({
            is_sim: T,
            ticket_no: S,
            station_id: d.id,
            connector: e,
            flow: "field",
            title: a,
            notes: [p],
            field_roles: o,
            reported_by: { staff_id: n.id, name: n.name, company: n.company, role: n.role, desc: r, photo: w, at: c },
          })
          .select("*")
          .single();
        if (_.error) throw new Error(_.error.message);
        k = _.data;
      }
      const I = `<div style="font-family:Arial,sans-serif;max-width:640px;padding:20px"><div style="background:#9a6700;color:#fff;border-radius:12px 12px 0 0;paddi\
ng:14px 18px;font-size:18px;font-weight:bold">\u{1F527} St\xF6rung vom Field-Service ${D(S)}${h ? " (an bestehende St\xF6rung angeh\xE4ngt)" : ""}</div>
        <div style="background:#fff;border:1px solid #e1e6e3;border-top:0;border-radius:0 0 12px 12px;padding:16px 18px"><table style="font-size:14px;line-heigh\
t:1.6">
        <tr><td style="color:#666;padding-right:14px">Standort</td><td>${D((d.project_id || d.id) + (d.address ? " – " + d.address : ""))}</td></tr><tr><td style="co\
lor:#666">Bereich</td><td><b>${D(O)}</b></td></tr>
        <tr><td style="color:#666">Problem</td><td><b>${D(a)}</b></td></tr><tr><td style="color:#666">Beschreibung</td><td>${D(r)}</td></tr>
        <tr><td style="color:#666">Gemeldet von</td><td>${D(y)} \xB7 ${D(Z[n.role] || n.role)} \xB7 ${xe(c)}</td></tr>
        <tr><td style="color:#666">Reparatur durch</td><td>${o.length ? D(o.map((_) => Z[_]).join(", ")) : "Standard-Zuweisung (im Dashboard \xE4nderbar)"}</td></tr></t\
able>
        <p style="color:#666;font-size:13px">Der Ladepunkt wird in der Kunden-App als „St\xF6rung bekannt“ angezeigt, bis er erledigt ist.</p></div></div>`;
      return (
        await ne(
          d.notify_email || K("NOTIFY_EMAIL"),
          `\u{1F527} St\xF6rung ${S} vom Field-Service \xB7 ${d.project_id || d.id} \xB7 ${O} \xB7 ${a}`,
          I,
        ),
        await oe(`\u{1F527} S\
t\xF6rung ${S} vom Field-Service (${y})
${d.project_id || d.id} \xB7 ${O}
${a}: ${r}${
          o.length
            ? `
Reparatur: ` + o.map((_) => Z[_]).join(", ")
            : ""
        }`),
        s({ ok: !0, ticket_no: S, attached: h })
      );
    }
    if ($ === "defect_report") {
      if (be(`fdr:${n.id}`, 60))
        return s(
          {
            error:
              "Zu viele Meldung\
en",
          },
          429,
        );
      const e = Number.isInteger(t.charger) && (d.chargers || []).some((h) => h.n === t.charger) ? t.charger : null,
        a =
          e && Number.isInteger(t.connector) && (d.connectors || []).some((h) => h.n === t.connector)
            ? t.connector
            : null,
        r = m(t.title, 160),
        o = m(t.desc, 2e3),
        c = at(t.priority);
      if (!r || !o) return s({ error: "Bitte Mangel ausw\xE4hlen und beschreiben." }, 400);
      const y = (Array.isArray(t.roles) ? t.roles : []).filter((h) => W.includes(h)),
        w = Ge(),
        v = Oe(t.photo);
      let O = null;
      if (v) {
        await i.storage.createBucket(Q, { public: !1 }).catch(() => {});
        const h = `${d.id}/maengel/${w}.jpg`;
        (await i.storage.from(Q).upload(h, v, { contentType: "image/jpeg", upsert: !0 })).error || (O = h);
      }
      const { error: A } = await i
        .from(
          "\
charge_field_defects",
        )
        .insert({
          is_sim: T,
          defect_no: w,
          station_id: d.id,
          charger: e,
          connector: a,
          checklist_title: "Meldung Field-Service",
          item_text: r,
          note: o,
          photo: O,
          created_by: n.name + (n.company ? " (" + n.company + ")" : ""),
          priority: c,
          due_at: pe(c),
          source: "field",
          field_roles: y,
        });
      if (A) throw new Error(A.message);
      const k = a
        ? it(d, a)
        : e
          ? (d.chargers || []).find((h) => h.n === e)?.label || "Charger " + e
          : "Standort allgemein";
      return (
        c === "A" &&
          (await oe(`\u{1F6E0} Mangel ${w} (Prio A – sicherheitsrelevant) \xB7 ${d.project_id || d.id} \xB7 ${k}
${r}: ${o}
Gemeldet von ${n.name}`)),
        await ne(
          d.notify_email || K("NOTIFY_EMAIL"),
          `\u{1F6E0} Mangel ${w} \xB7 Prio ${c} \xB7 ${d.project_id || d.id} \xB7 ${k} \xB7 ${r}`,
          `<div \
style="font-family:Arial,sans-serif;max-width:640px;padding:20px"><div style="background:${c === "A" ? "#b42318" : "#9a6700"};color:#fff;border-radius:12px 12px 0 0;p\
adding:14px 18px;font-size:18px;font-weight:bold">\u{1F6E0} Mangel ${D(w)} \xB7 Priorit\xE4t ${D(_t[c])}</div>
        <div style="background:#fff;border:1px solid #e1e6e3;border-top:0;border-radius:0 0 12px 12px;padding:16px 18px"><table style="font-size:14px;line-heigh\
t:1.6">
        <tr><td style="color:#666;padding-right:14px">Standort</td><td>${D((d.project_id || d.id) + (d.address ? " – " + d.address : ""))}</td></tr><tr><td style="co\
lor:#666">Bereich</td><td><b>${D(k)}</b></td></tr>
        <tr><td style="color:#666">Mangel</td><td><b>${D(r)}</b></td></tr><tr><td style="color:#666">Beschreibung</td><td>${D(o)}</td></tr>
        <tr><td style="color:#666">F\xE4llig bis</td><td>${xe(pe(c))}</td></tr><tr><td style="color:#666">Gemeldet von</td><td>${D(n.name)}${
          n.company ? " \xB7 " + D(n.company) : ""
        }</td></tr>
        <tr><td style="color:#666">Behebung durch</td><td>${y.length ? D(y.map((h) => Z[h]).join(", ")) : "Standard-Zuweisung"}</td></tr></table>
        <p style="color:#666;font-size:13px">Kein Ausfall – der Ladepunkt bleibt f\xFCr Kunden verf\xFCgbar.</p></div></div>`,
        ),
        s({ ok: !0, defect_no: w, due_at: pe(c) })
      );
    }
    if ($ === "defect_escalate") {
      const { data: e } = await i
        .from("charge_field_defects")
        .select("*")
        .eq("is_sim", F)
        .eq("id", m(t.id, 40))
        .eq("station_id", d.id)
        .maybeSingle();
      if (!e || !ue(e, n, ie("FIELD_DEFAULT_DEFECTS"))) return s({ error: "Mangel nicht gefunden" }, 404);
      const a =
        Number.isInteger(t.connector) && t.connector > 0
          ? [t.connector]
          : e.connector
            ? [e.connector]
            : e.charger
              ? (d.connectors || []).filter((c) => c.charger === e.charger).map((c) => c.n)
              : [];
      if (!a.length) return s({ error: "Bitte den betroffenen Ladepunkt w\xE4hlen" }, 400);
      const r = m(t.reason, 500),
        o = [];
      for (const c of a)
        o.push(
          (
            await ft(
              d,
              c,
              e.item_text,
              {
                at: new Date().toISOString(),
                text: `⬆ Aus Mangel ${e.defect_no} eskalier\
t durch ${n.name}: ${e.item_text}${r ? " – " + r : e.note ? " – " + e.note : ""}`,
                status: null,
                by: n.name,
              },
              {
                field_roles: e.field_roles || [],
                field_staff: e.field_staff || [],
                field_companies: e.field_companies || [],
                reported_by: {
                  staff_id: n.id,
                  name: n.name,
                  company: n.company,
                  role: n.role,
                  desc: r || e.note || e.item_text,
                  photo: e.photo,
                  at: new Date().toISOString(),
                },
              },
            )
          ).ticket,
        );
      return (
        await i
          .from("charge_field_defects")
          .update({
            escalated_ticket: o.join(", "),
            status: "behoben",
            resolved_at: new Date().toISOString(),
            resolved_by: n.name,
            resolve_note: "Zur St\xF6rung eskaliert: " + o.join(", "),
            notes: [
              ...(e.notes || []),
              {
                at: new Date().toISOString(),
                text: "Zur St\xF6rung eskaliert: " + o.join(", ") + (r ? " – " + r : ""),
                status: "behoben",
                by: n.name,
              },
            ].slice(-100),
          })
          .eq("id", e.id),
        await ne(
          d.notify_email || K("NOTIFY_EMAIL"),
          `⬆ Mangel ${e.defect_no}\
 → St\xF6rung ${o.join(", ")} \xB7 ${d.project_id || d.id}`,
          `<p>${D(n.name)} hat den Mangel <b>${D(e.defect_no)}</b> (${D(e.item_text)}) zur St\xF6rung eskalier\
t: <b>${D(o.join(", "))}</b>.</p>${r ? `<p>${D(r)}</p>` : ""}<p>Der Ladepunkt wird in der Kunden-App als gest\xF6rt angezeigt.</p>`,
        ),
        await oe(`⬆ Mangel ${e.defect_no}\
 → St\xF6rung ${o.join(", ")} \xB7 ${d.project_id || d.id} \xB7 ${n.name}`),
        s({ ok: !0, tickets: o })
      );
    }
    if ($ === "defect_resolve") {
      const { data: e } = await i
        .from(
          "charge_\
field_defects",
        )
        .select("*")
        .eq("is_sim", F)
        .eq("id", m(t.id, 40))
        .eq("station_id", d.id)
        .maybeSingle();
      if (!e || !ue(e, n, ie("FIELD_DEFAULT_DEFECTS")))
        return s(
          {
            error:
              "\
Mangel nicht gefunden",
          },
          404,
        );
      const a = m(t.note, 1e3),
        r = t.status === "in_arbeit" ? "in_arbeit" : "behoben";
      return (
        await i
          .from("charge_field_defects")
          .update({
            status: r,
            ...(r === "behoben" ? { resolved_at: new Date().toISOString(), resolved_by: n.name, resolve_note: a } : {}),
            notes: [...(e.notes || []), { at: new Date().toISOString(), text: a || "", status: r, by: n.name }].slice(
              -100,
            ),
          })
          .eq("id", e.id),
        s({ ok: !0, status: r })
      );
    }
    if ($ === "submit") {
      const { data: e } = await i.from("charge_checklists").select("*").eq("id", m(t.checklist_id, 40)).maybeSingle();
      if (!e || !e.roles.includes(n.role) || !fe(e, d.id) || !Me(e, n))
        return s({ error: "Checkliste nicht verf\xFCgbar" }, 400);
      const a = Number.isInteger(t.charger) ? t.charger : null,
        r = Number.isInteger(t.connector) ? t.connector : null;
      let o = null;
      if (!m(t.ticket_no, 40) && !m(t.defect_id, 40)) {
        const { data: g } = await i
            .from(
              "charge_field_r\
eports",
            )
            .select("checklist_id,charger,connector,finished_at")
            .eq("is_sim", F)
            .eq("station_id", d.id)
            .eq("checklist_id", e.id)
            .order("finished_at", { ascending: !1 })
            .limit(300),
          P = vt(e.scope || "site", a, r),
          j = Dt(e, d.id, g || [], re(e))[P];
        if (j) {
          const { data: ce } = await i
            .from("charge_checklist_releases")
            .select("*")
            .eq("is_sim", F)
            .eq(
              "station\
_id",
              d.id,
            )
            .eq("checklist_id", e.id)
            .eq("status", "freigegeben");
          o = (ce || []).find((tt) => At(tt, e.id, P)) || null;
          const { data: Pe } = o
            ? { data: [] }
            : await i
                .from(
                  "charge_field_app\
ointments",
                )
                .select("id")
                .eq("is_sim", F)
                .eq("station_id", d.id)
                .eq("checklist_id", e.id)
                .eq("done", !1)
                .gte("starts_at", new Date(Date.now() - 7 * Y).toISOString())
                .lte("starts_at", new Date(new Date().setHours(23, 59, 59, 999)).toISOString())
                .limit(1);
          if (!o && !(Pe || []).length)
            return s(
              {
                error: `Bereits am ${new Date(j.last).toLocaleDateString(
                  "de-DE",
                )} durchgef\xFChrt – wieder m\xF6glich ab ${new Date(j.open_from).toLocaleDateString("de-DE")} (f\xE4llig ${new Date(
                  j.next_due,
                ).toLocaleDateString("de-DE")}). Vorziehen nur nach Freigabe durch die Disposition.`,
                locked: !0,
              },
              409,
            );
        }
      }
      const c = De === "aus" ? null : lt(d, t.geo),
        y = Oe(t.geo_photo);
      if (c && !c.ok && De === "sperre")
        return s(
          {
            error: `Standort nicht best\xE4tigt (${c.reason}). Protokolle k\xF6nnen nur vor Ort abgeschlossen werden – bitte Standortfreigabe erlauben und am Standort\
 erneut senden.`,
            geo_block: !0,
            geo: c,
          },
          412,
        );
      if (c && !c.ok && De === "foto" && !y)
        return s(
          {
            error: `Standort nicht best\xE4tigt (${c.reason}). Bitte ein aktuelles Foto der \
Lades\xE4ule mit sichtbarer Projekt- oder EVSE-Nummer als Beleg aufnehmen.`,
            need_photo: !0,
            geo: c,
          },
          412,
        );
      c && y && (c.photo_taken = typeof t.geo_photo_ts == "string" ? t.geo_photo_ts.slice(0, 40) : null);
      const v = `FS-${new Date().toISOString().slice(2, 10).replace(/-/g, "")}-${crypto.randomUUID().slice(0, 5).toUpperCase()}`,
        O = {};
      for (const g of Array.isArray(t.answers) ? t.answers.slice(0, 100) : [])
        g && typeof g.id == "string" && (O[g.id] = g);
      const A = [];
      let k = 0,
        h = 0;
      await i.storage.createBucket(Q, { public: !1 }).catch(() => {});
      for (const g of e.items || []) {
        const P = O[g.id] || {},
          j = { id: g.id, type: g.type, text: g.text };
        g.type === "check"
          ? ((j.ok = P.ok === !0 ? !0 : P.ok === !1 ? !1 : null), P.na && (j.na = !0))
          : g.type === "number"
            ? (j.value =
                P.value === "" || P.value == null || !Number.isFinite(+String(P.value).replace(",", "."))
                  ? null
                  : +String(P.value).replace(",", "."))
            : g.type === "choice"
              ? (j.value = (g.options || []).includes(P.value) ? P.value : null)
              : g.type === "text" && (j.value = m(P.value, 2e3)),
          P.na && g.type !== "check" && ((j.na = !0), (j.value = null));
        const ce = m(P.note, 1e3);
        ce && (j.note = ce);
        const Pe = Oe(P.photo);
        if (Pe) {
          const yt = `${d.id}/${v}/${g.id}.jpg`;
          (await i.storage.from(Q).upload(yt, Pe, { contentType: "image/jpeg", upsert: !0 })).error || (j.photo = yt);
        }
        (j.ok === !1 || (g.type === "choice" && /nicht bestanden/i.test(j.value || ""))) && k++;
        const tt = j.na ? !1 : g.type === "check" ? j.ok == null : g.type === "photo" ? !j.photo : j.value == null;
        g.required && tt && h++, A.push(j);
      }
      if (h) return s({ error: `Bitte noch ${h} Pflichtpunkt(e) ausf\xFCllen.` }, 400);
      const S = k ? "maengel" : "ok",
        p = m(t.ticket_no, 40),
        I = m(t.notes, 4e3),
        { data: _ } = m(t.defect_id, 40)
          ? await i
              .from("charge_field_defects")
              .select("*")
              .eq("is_sim", F)
              .eq("id", t.defect_id)
              .eq("station_id", d.id)
              .maybeSingle()
          : { data: null },
        f = Date.now(),
        q = typeof t.started_at == "string" ? Date.parse(t.started_at) : NaN,
        C = Number.isFinite(q) && q <= f + 6e4 && f - q <= 16 * 36e5 ? Math.min(q, f) : f,
        E = new Date(C).toISOString(),
        x = Math.round((f - C) / 6e4),
        M = Math.min(se(t.pause_minutes, 0, 1440) ?? 0, x),
        U = Math.max(x - M, x > 0 ? 1 : 0),
        N = se(t.work_minutes_corrected, 0, 1440),
        H = m(t.time_note, 500),
        R = N != null && N !== U;
      if (R && !H) return s({ error: "Bitte begr\xFCnden, warum die Arbeitszeit korrigiert wurde." }, 400);
      const B = R ? N : U,
        G = se(t.travel_minutes, 0, 1440),
        ee = ye(t.km, 0, 5e3),
        ke = m(t.material_text, 1e3),
        te = ye(t.material_cost, 0, 1e5),
        ut = ae(),
        { data: Ze } = n.contact_id
          ? await i.from("charge_customers").select("rates,parent_id").eq("id", n.contact_id).maybeSingle()
          : { data: null },
        { data: Ot } = Ze?.parent_id
          ? await i.from("charge_customers").select("rates").eq("id", Ze.parent_id).maybeSingle()
          : { data: null },
        Ve = (g, P) =>
          [g === "hourly" ? n.hourly_rate : null, Ze?.rates?.[g], Ot?.rates?.[g]].find(
            (j) => j != null && Number.isFinite(+j),
          ) ?? P,
        Re = +Ve("hourly", ut[n.role] ?? 0),
        gt = +Ve("km", ut.km ?? 0),
        qt = +Ve("flat", 0),
        Je = Te((B / 60) * Re),
        We = Te(((G || 0) / 60) * Re + (ee || 0) * gt + (G || ee ? qt : 0)),
        Qe = Te(Je + We + (te || 0)),
        ge = (g) => `${Math.floor(g / 60)}:${String(g % 60).padStart(2, "0")}\
 h`,
        we = (g) => g.toLocaleString("de-DE", { style: "currency", currency: "EUR" });
      let je = !1;
      if (p && t.resolve && ot.has(n.role)) {
        const { data: g } = await i
          .from(
            "charge_support_inci\
dents",
          )
          .select("*")
          .eq("is_sim", F)
          .eq("ticket_no", p)
          .eq("station_id", d.id)
          .maybeSingle();
        if (g && g.status !== "erledigt" && ue(g, n, ie("FIELD_DEFAULT_INCIDENTS"))) {
          const P = {
            at: new Date().toISOString(),
            text: `Vor Ort erledigt durch ${n.name}${n.company ? " (" + n.company + ")" : ""} – Protokoll ${v} \xB7 Arbeitszeit ${ge(B)}${I ? ": " + I : ""}`,
            status: "erledigt",
          };
          await i
            .from("charge_support_incidents")
            .update({
              status: "erledigt",
              resolved_at: new Date().toISOString(),
              notes: [...(g.notes || []), P].slice(-200),
            })
            .eq("id", g.id),
            (je = !0);
          for (const j of Array.isArray(g.subscribers) ? g.subscribers : []) {
            const ce = String(j.lang || "de").startsWith("en");
            await ne(
              j.email,
              ce
                ? `✅ Fixed: ${g.ticket_no} – ${BRAND} Support`
                : `✅ Behoben: ${g.ticket_no} – ${BRAND} Support`,
              `<div style="font-family:Arial,sans-serif;max-width:560\
px;padding:20px"><div style="font-size:20px;font-weight:bold;margin-bottom:12px"><span style="color:#F08C00">⚡</span> ${BRAND} Support</div><div style="ba\
ckground:#fff;border:1px solid #e1e6e3;border-radius:12px;padding:18px"><b>✅ ${
                ce
                  ? "Good news – the connector works again"
                  : "Gute Nachricht – der Ladepu\
nkt funktioniert wieder"
              }</b><p>${D(ce ? `The fault you reported (${g.ticket_no}) has been fixed.` : `Die gemeldete St\xF6rung (${g.ticket_no}) ist behoben.`)}</p><\
p>${D((d.project_id || d.id) + (d.address ? " – " + d.address : ""))}</p></div></div>`,
              g.first_session,
              "customer",
            );
          }
          if (g.first_session) {
            const { data: j } = await i
              .from(
                "ch\
arge_support_sessions",
              )
              .select("tg_thread_id")
              .eq("id", g.first_session)
              .maybeSingle();
            await oe(
              `✅ ${g.ticket_no} vor Ort erledigt durch ${n.name} – Protoko\
ll ${v} \xB7 ${ge(B)}`,
              j?.tg_thread_id,
            );
          } else await oe(`✅ ${g.ticket_no} vor Ort erledigt durch ${n.name} – Protokoll ${v} \xB7 ${ge(B)}`);
        }
      } else if (p) {
        const { data: g } = await i
          .from("charge_support_incidents")
          .select("id,notes,status")
          .eq("is_sim", F)
          .eq("ticket_no", p)
          .eq("station_id", d.id)
          .maybeSingle();
        g &&
          (await i
            .from("charge_support_incidents")
            .update({
              status: g.status === "neu" ? "in_arbeit" : g.status,
              notes: [
                ...(g.notes || []),
                {
                  at: new Date().toISOString(),
                  text: `Einsatz ${n.name}\
 (${ge(B)} vor Ort)${I ? ": " + I : ""} – Protokoll ${v}`,
                  status: g.status === "neu" ? "in_arbeit" : null,
                },
              ].slice(-200),
            })
            .eq("id", g.id));
      }
      const pt = {
        is_sim: T,
        report_no: v,
        station_id: d.id,
        charger: a,
        connector: r,
        checklist_id: e.id,
        checklist_title: e.title,
        staff_id: n.id,
        staff_name: n.name,
        company: n.company,
        role: n.role,
        started_at: E,
        answers: A,
        result: S,
        notes: I,
        ticket_no: p,
        resolved_ticket: je,
        work_started_at: E,
        work_minutes: B,
        measured_minutes: U,
        pause_minutes: M,
        time_corrected: R,
        time_note: H,
        travel_minutes: G,
        km: ee,
        material_text: ke,
        material_cost: te,
        hourly_rate: Re,
        km_rate: gt,
        labor_cost: Je,
        travel_cost: We,
        total_cost: Qe,
        defect_no: _?.defect_no || null,
        geo: c,
        geo_photo: null,
      };
      if (y) {
        const g = `${d.id}/${v}\
/standort.jpg`;
        (await i.storage.from(Q).upload(g, y, { contentType: "image/jpeg", upsert: !0 })).error || (pt.geo_photo = g);
      }
      const { data: mt, error: Xe } = await i
        .from(
          "charge_f\
ield_reports",
        )
        .insert(pt)
        .select("id")
        .single();
      if (
        (!Xe &&
          o &&
          (await i.from("charge_checklist_releases").update({ status: "verbraucht", used_report: v }).eq("id", o.id)),
        Xe)
      )
        throw new Error(Xe.message);
      const ht = A.filter((g) => g.ok === !1).map((g) => {
        const P = at(O[g.id]?.prio || (e.items || []).find((j) => j.id === g.id)?.prio);
        return (
          (g.prio = P),
          {
            is_sim: T,
            defect_no: Ge(),
            report_id: mt.id,
            report_no: v,
            station_id: d.id,
            charger: a,
            connector: r,
            checklist_title: e.title,
            item_text: g.text,
            note: g.note || null,
            photo: g.photo || null,
            created_by: n.name,
            priority: P,
            due_at: pe(P),
            source: "checkliste",
          }
        );
      });
      ht.length && (await i.from("charge_field_defects").insert(ht));
      const Ce = t.rest && m(t.rest.text, 500);
      if (Ce) {
        const g = at(t.rest.priority);
        await i
          .from("charge_field_defects")
          .insert({
            is_sim: T,
            defect_no: Ge(),
            report_id: mt.id,
            report_no: v,
            station_id: d.id,
            charger: a,
            connector: r,
            checklist_title: "Restmangel nach St\xF6rung",
            item_text: Ce,
            note: p ? `Aus St\xF6rung ${p}` : null,
            created_by: n.name,
            priority: g,
            due_at: pe(g),
            source: "restmangel",
            incident_ticket: p,
          });
      }
      if (_) {
        const g = String(A.find((j) => j.type === "choice")?.value || ""),
          P = /vollständig/i.test(g) || !g;
        await i
          .from("charge_field_defects")
          .update({
            status: P
              ? "behoben"
              : "in_\
arbeit",
            ...(P
              ? { resolved_at: new Date().toISOString(), resolved_by: n.name, resolve_note: `Protokoll ${v}` }
              : {}),
            notes: [
              ...(_.notes || []),
              {
                at: new Date().toISOString(),
                text: `\
Einsatz ${n.name} (${ge(B)}): ${g || "erledigt"} – Protokoll ${v}`,
                status: P ? "behoben" : "in_arbeit",
                by: n.name,
              },
            ].slice(-100),
          })
          .eq("id", _.id);
      }
      const et = r
          ? it(d, r)
          : a
            ? (d.chargers || []).find((g) => g.n === a)?.label || "Charger " + a
            : "Gesamter Standort",
        Mt = (g) =>
          g.na
            ? "k. A."
            : g.type === "check"
              ? g.ok === !0
                ? "✓ in Ordnung"
                : g.ok === !1
                  ? "✗ Mang\
el" + (g.prio ? " (Prio " + g.prio + ")" : "")
                  : "–"
              : g.type === "photo"
                ? g.photo
                  ? "\u{1F4F7} Foto"
                  : "–"
                : (g.value ?? "–"),
        Nt = `<div style="font-family:Arial,sans-serif;\
max-width:680px;padding:20px"><div style="background:${S === "ok" ? "#0a8f5a" : "#b42318"};color:#fff;border-radius:12px 12px 0 0;padding:14px 18px;font-size:18px;fon\
t-weight:bold">\u{1F527} ${D(e.title)} \xB7 ${S === "ok" ? "ohne M\xE4ngel" : k + " Mangel/M\xE4ngel"}</div>
        <div style="background:#fff;border:1px solid #e1e6e3;border-top:0;border-radius:0 0 12px 12px;padding:16px 18px"><table style="font-size:14px;line-heigh\
t:1.6">
        <tr><td style="color:#666;padding-right:14px">Protokoll</td><td><b>${v}</b></td></tr><tr><td style="color:#666">Standort</td><td>${D(
          (d.project_id || d.id) + (d.address ? " – " + d.address : ""),
        )}</td></tr>
        <tr><td style="color:#666">Bereich</td><td>${D(et)}</td></tr><tr><td style="color:#666">Durchgef\xFChrt von</td><td>${D(n.name)}${
          n.company ? " \xB7 " + D(n.company) : ""
        } (${D(Z[n.role] || n.role)})</td></tr>
        <tr><td style="color:#666">Vor Ort</td><td>${xe(E)} – ${xe(new Date())}</td></tr>
        <tr><td style="color:#666">Arbeitszeit</td><td><b>${ge(B)}</b>${M ? ` (abzgl. ${M} Min. Pause)` : ""}${
          R
            ? ` \xB7 <span style="color:#9a6700">korrigiert, gemesse\
n ${ge(U)}: ${D(H)}</span>`
            : ""
        }</td></tr>
        ${G || ee ? `<tr><td style="color:#666">Anfahrt</td><td>${G ? G + " Min." : ""}${G && ee ? " \xB7 " : ""}${ee ? ee + " km" : ""}</td></tr>` : ""}
        ${ke || te ? `<tr><td style="color:#666">Material</td><td>${D(ke || "")}${te ? " \xB7 " + we(te) : ""}</td></tr>` : ""}
        ${
          c
            ? `<tr><td style="color:#666">Standort</td><td style="color:${c.ok ? "#08603d" : "#b42318"}">${D(xt(c))}${
                !c.ok && y ? " \xB7 \u{1F4F7} Foto-Beleg liegt vor" : ""
              }</td></tr>`
            : ""
        }
        <tr><td style="color:#666">Kosten</td><td><b>${we(Qe)}</b> <span style="color:#666">(Arbeit ${we(Je)} \xB7 Anfahrt ${we(We)}${
          te ? " \xB7 Material " + we(te) : ""
        } \xB7 Satz ${we(Re)}/h)</span></td></tr>${
          p
            ? `<tr><td style="color:#666">St\xF6rung</td><td>${D(p)}${je ? " – auf „erledigt“ gesetzt" : ""}</td></t\
r>`
            : ""
        }${_ ? `<tr><td style="color:#666">Mangel</td><td>${D(_.defect_no)} – ${D(_.item_text)}</td></tr>` : ""}${
          Ce
            ? `<tr><td style="color:#666">Restmangel</td><\
td>${D(Ce)}</td></tr>`
            : ""
        }</table>
        <table style="width:100%;border-collapse:collapse;font-size:13px;margin-top:12px">${A.map(
          (g) =>
            `<tr><td style="padding:6px;border-bottom:1px solid #eee">${D(
              g.text,
            )}${g.note ? `<br><span style="color:#b42318">${D(g.note)}</span>` : ""}</td><td style="padding:6px;border-bottom:1px solid #eee;white-space:nowrap;${
              g.ok === !1 ? "color:#b42318;font-weight:bold" : ""
            }">${D(String(Mt(g)))}</td></tr>`,
        ).join("")}</table>
        ${I ? `<p style="margin-top:12px"><b>Bemerkung:</b> ${D(I)}</p>` : ""}</div></div>`;
      return (
        await ne(
          d.notify_email || K("NOTIFY_EMAIL"),
          `\u{1F527} ${e.title} ${
            S === "ok" ? "✓" : "⚠ M\xE4ngel"
          } \xB7 ${d.project_id || d.id} \xB7 ${et} \xB7 ${n.name}`,
          Nt,
        ),
        k &&
          (await oe(`\u{1F527} ${e.title} an ${d.project_id || d.id} (${et}) d\
urch ${n.name}: ${k} Mangel/M\xE4ngel – Protokoll ${v}`)),
        s({
          ok: !0,
          report_no: v,
          result: S,
          defects: k,
          resolved: je,
          work_minutes: B,
          measured_minutes: U,
          pause_minutes: M,
          travel_minutes: G,
          total_cost: Qe,
          defect_resolved: !!_,
        })
      );
    }
    return s({ error: "Unbekannte Aktion" }, 400);
  } catch (l) {
    return console.error("charge-field:", $, String(l?.message || l)), s({ error: "Serverfehler" }, 500);
  }
};

Deno.serve(handle);
