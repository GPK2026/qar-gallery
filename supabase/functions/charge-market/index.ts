// ════════════════════════════════════════════════════════════════════════
// SUPABASE EDGE FUNCTION — charge-market: Auftragsbörse der Lade-Plattform
//
// Quelle: bis v8 nur komprimiert deployt; hier formatiert ins Repo übernommen
// (Bezeichner stammen aus der Komprimierung). Neu: Mandantenfähigkeit
// (Whitelabel, laden/WHITELABEL.md):
//   • Betriebe (charge_market_providers) sind plattformweit – ein Betrieb kann
//     für mehrere Betreiber arbeiten.
//   • Dashboard-Aktionen (m_*) laufen auf einem Datenbank-Client, der jede
//     Abfrage auf charge_*-Tabellen auf den Mandanten des Tokens (Claim t) begrenzt.
//   • Betriebs-Aktionen laufen zunächst plattformweit; sobald ein Auftrag geladen
//     ist, gilt dessen Mandant (Angebote, Nachträge, Termine bekommen ihn).
//   • Sichtbarkeit eines Auftrags für einen Betrieb: eingeladen, ODER vom Mandanten
//     freigegeben/favorisiert, ODER Mandant an die Börse angeschlossen und Auftrag
//     öffentlich – nie, wenn der Mandant den Betrieb gesperrt hat.
//   • Prüfung/Freigabe der Betriebe (Bonität, Nachweise) macht die Plattform (hc).
// ════════════════════════════════════════════════════════════════════════
import { createClient as Ye } from "npm:@supabase/supabase-js@2";
import { adminContext, mayDo, denied } from "../_shared/admin-auth.ts";
const Oe = [
    "https://qar.gallery",
    "https://www.qar.gallery",
    "http://localhost:3000",
    "http://localhost:\
8765",
  ],
  Y = {
    gewerbe: "Gewerbeanmeldung / Handwerksrolle",
    elektro: "Elektrofachbetrieb (Installateurverzeichnis)",
    haftpflicht: "Betriebshaftpflicht-Versicherung",
    dguv: "\
Bef\xE4higte Person DGUV V3 / Pr\xFCfung elektr. Anlagen",
    hv: "Schulung Hochvolt / E-Mobilit\xE4t",
    scc: "SCC / Arbeitsschutz-Zertifikat",
    iso9001: "ISO 9001",
    eup: "E\
lektrotechnisch unterwiesene Person (EuP)",
    eichrecht: "Eichrecht / MID-Z\xE4hler (Ladeeinrichtungen)",
    it_ocpp: "OCPP / Backend-Integration",
    arbeitshoehe:
      "Arbeiten\
 in der H\xF6he / Hubarbeitsb\xFChne (PSAgA)",
    folierung: "Folierer-Zertifizierung (z. B. 3M, Avery, Oracal)",
    bewachung: "Sachkunde / Unterrichtung \xA734a GewO",
    drohne:
      "\
Drohnenf\xFChrerschein (EU A1/A3 bzw. A2)",
    sonstiges: "Sonstiger Nachweis",
  },
  ee = {
    alpitronic: "Alpitronic",
    abb: "ABB",
    kempower: "Kempower",
    tritium: "Tritium",
    compleo:
      "\
Compleo",
    ekoenergetyx: "Ekoenergetyx",
    delta: "Delta",
    siemens: "Siemens",
    mennekes: "Mennekes",
    wallbox: "Wallbox",
    tesla: "Tesla",
    adstec: "ADS-TEC",
    enercharge: "EnerCharge",
    kostad: "Kostad",
    zaptec: "Zaptec",
    easee: "Easee",
    heidelberg: "Heidelberg",
    ebee: "Bender / ebee",
    keba: "KEBA",
    autel: "Autel",
    xcharge: "XCharge",
    circontrol: "Circontrol",
    innogy:
      "\
innogy / Compleo",
    efacec: "Efacec",
    sicon: "SICON",
  },
  W = {
    monta: "Monta",
    hastobe: "has\xB7to\xB7be (Chargepoint)",
    virta: "Virta",
    ampeco: "AMPECO",
    chargepoint: "ChargePoint",
    reev: "reev",
    ecarup: "eCarUp",
    be_energised: "be.ENERGISED",
    driivz: "Driivz",
    ecg: "ECG",
    gireve: "GIREVE",
    hubject: "Hubject",
    sonstige: "anderes Backend",
  },
  fe = (o) =>
    String(o || "")
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[^a-z0-9]+/g, "")
      .slice(0, 30),
  te = (o) =>
    Y[o] ||
    (o.startsWith("hersteller:")
      ? "Herstellerschulung " + (ee[o.slice(11)] || o.slice(11))
      : o.startsWith("software:")
        ? "Backend-Zertifizierung " + (W[o.slice(9)] || o.slice(9))
        : o),
  re = (o) => typeof o == "string" && (!!Y[o] || /^(hersteller|software):[a-z0-9_]{2,30}$/.test(o));
function Be(o) {
  const w = fe(o);
  if (!w || /bitteergnzen|unbekannt|demo/.test(w)) return null;
  for (const A of Object.keys(ee)) if (w.includes(A) || w.includes(fe(ee[A]))) return A;
  return /^hyc/.test(w) ? "alpitronic" : null;
}
const We = new Set(["technik", "fremdfirma", "elektro"]);
function Ce(o, w) {
  const A = [],
    n = (q, D) => {
      A.some((U) => U.k === q) || A.push({ k: q, l: te(q), why: D });
    },
    l =
      `${o.title || ""} ${o.description || ""} ${o.checklist?.title || ""} ${(o.checklist?.items || []).map((q) => q.text).join(" ")}`.toLowerCase(),
    b = o.category || "",
    x = (q) => q.test(l);
  n("gewerbe", "Grundvoraussetzung jeder Beauftragung"),
    n(
      "haftpflicht",
      "Grundvoraussetzung: Arbeiten an fremder Anlage im \xF6ffentli\
chen Raum",
    );
  const i = b === "folierung" || x(/foli|wrap|beklebung|branding|aufkleber|beschriftung/),
    T = b === "reinigung" || (x(/reinig|säuber|kehren|müll/) && !x(/defekt|stecker tausch|reparatur/)),
    j =
      We.has(b) ||
      ((o.source_type === "stoerung" || (o.source_type === "mangel" && o.priority === "A")) && !i && !T) ||
      x(
        /elektr|kabel|stecker|schütz|sicherung|fi-schalter|rcd|leistungsmodul|platine|modul|zähler|anschluss|spannung|isolations/,
      );
  j && n("elektro", "Arbeiten an elektrischen Anlagen (DIN VDE 0100 / 0105) – nur eingetragener Elektrofachbetrieb");
  const ae = w?.chargers || [],
    se = o.connector ? (w?.connectors || []).find((q) => q.n === o.connector) : null,
    B = se ? ae.filter((q) => q.n === se.charger) : o.charger ? ae.filter((q) => q.n === o.charger) : ae,
    H = B.some(
      (q) =>
        (q.connectors || []).some((D) => +D.kw >= 50 || /ccs|chademo/i.test(D.t || "")) ||
        /hpc|hyc|dc/i.test(q.model || ""),
    );
  if (
    (j &&
      H &&
      n(
        "hv",
        `DC-Schnellladetechnik im Umfang (${Math.max(
          0,
          ...B.flatMap((q) => (q.connectors || []).map((D) => +D.kw || 0)),
        )} kW) – Hochvolt-Qualifikation`,
      ),
    j || x(/firmware|hersteller|garantie|ersatzteil|tausch/))
  ) {
    const q = {};
    for (const D of B) {
      const U = Be(D.model || "");
      U && ((q[U] ||= { n: 0, models: new Set() }).n++, q[U].models.add(String(D.model).split(/[·(]/)[0].trim()));
    }
    for (const [D, U] of Object.entries(q))
      n(
        "hersteller:" + D,
        `Hardware im ${se ? "betroffenen Ladepunkt" : "Projekt"}: ${[...U.models].join(", ")} (${U.n}\xD7) – Herstellerschulung n\xF6tig f\xFCr Diagnose, Ersatzteile und Garantie`,
      );
  }
  const V = fe(w?.extras?.cpms || ""),
    Z = Object.keys(W).find((q) => V && (V.includes(q) || V.includes(fe(W[q]))));
  return (
    (b === "it" ||
      x(
        /backend|ocpp|software|firmware|konfigur|parametr|freischalt|ladekarte|rfid|app wird nicht|autoris|roaming|tarif|preis|verbindung|offline|kommunikation|lte|sim-karte|netzwerk/,
      ) ||
      (o.source_type === "stoerung" && /karte|app|terminal|bezahl/.test(l))) &&
      (Z
        ? n(
            "software:" + Z,
            `Fehlerbild betrifft Backend / Autorisierung – Projekt l\xE4uft \xFCber ${W[Z]}${
              w?.extras?.ocpp ? " (OCPP " + w.extras.ocpp + ")" : ""
            }`,
          )
        : n("it_ocpp", "Fehlerbild betrifft Backend / OCPP-Kommunikation (Backend im Projekt nicht hinterlegt)")),
    x(
      /dguv|v3|wiederholungsprüfung|e-check|vde 0105|prüfprotokoll|isolationswiderstand|schleifenimpedanz|elektr.*prüf/,
    ) && n("dguv", "Pr\xFCfung ortsfester elektrischer Anlagen (DGUV V3) – bef\xE4higte Person nach TRBS 1203"),
    x(/eich|mid|zähler|messkapsel|kwh.*abweich|abrechnung|transparenz/) &&
      (j || x(/eich/)) &&
      n("eichrecht", "Eingriff an eichrechtskonformer Messung – Eichrecht / MID beachten"),
    i &&
      n(
        "folierung",
        "Folierung / Beklebung von Lades\xE4ulen \
– Verarbeitergarantie des Folienherstellers",
      ),
    x(/dach|überdach|mast|pylon|höhe|leuchte|beleuchtung|schild|werbetafel|carport/) &&
      !T &&
      n(
        "arbeitshoehe",
        "Arb\
eiten \xFCber 2 m H\xF6he (\xDCberdachung, Leuchten, Pylon/Schild)",
      ),
    (b === "security" || x(/bewach|security|sicherheitsdienst|streife|objektschutz/)) &&
      n("bewachung", "Bewachungst\xE4tigkeit – \xA734a GewO"),
    x(/drohne|luftaufnahme|luftbild/) && n("drohne", "Luftaufnahmen mit Drohne"),
    o.source_type === "checkliste" &&
      !j &&
      !T &&
      !i &&
      x(/sicht|kontroll|rundgang/) &&
      n("eup", "Sichtkontrolle an elektrischen Betriebsmitteln – mindestens unterwiesene Person"),
    A
  );
}
const Je = {
  technik:
    "Technischer S\
ervice an Ladeinfrastruktur",
  fremdfirma: "Service an Ladeinfrastruktur",
  elektro: "Elektroarbeiten an Ladeinfrastruktur",
  reinigung:
    "Reinigung / Pflege eines Ladepa\
rks",
  dienstleister: "Dienstleistung an einem Ladepark",
  folierung: "Folierung / Beschriftung von Lades\xE4ulen",
  it: "IT- / Backend-Service f\xFCr Ladeinfrastruktur",
  security: "Bewachung eines Ladeparks",
  fotograf: "Foto- / Videoaufnahmen eines Ladeparks",
  lief_hardware: "Lieferung von Ladetechnik",
  lief_material:
    "Lieferung von Ma\
terial / Ersatzteilen",
  agentur: "Agenturleistung rund um einen Ladepark",
  stadtwerke: "Leistung f\xFCr einen Ladepark",
  vnb: "Netzanschluss-Leistung f\xFCr einen Ladepa\
rk",
  autohaus: "Leistung f\xFCr einen Ladepark",
  lief_sonstige: "Lieferung f\xFCr einen Ladepark",
};
function be(o) {
  const w = o.category || "";
  return o.source_type ===
    "che\
ckliste" && ["technik", "fremdfirma", "elektro", ""].includes(w)
    ? o.recurring_days
      ? "Wiederkehrende Wartung / Pr\xFCfung von Ladeinfrastruktur"
      : "Wartung / Pr\xFCfung von \
Ladeinfrastruktur"
    : (o.source_type === "stoerung" || o.source_type === "mangel") &&
        ["technik", "fremdfirma", "elektro", ""].includes(w)
      ? w === "elektro"
        ? "Instandsetzung an La\
deinfrastruktur (Elektro)"
        : "Instandsetzung an Ladeinfrastruktur"
      : Je[w] || "Auftrag an einem Ladepark";
}
function Ne(o, w) {
  const A = [],
    n = (i, T) => {
      A.some((j) => j.k === i) || A.push({ k: i, why: T });
    },
    l = `${o.title || ""} ${o.description || ""}`.toLowerCase(),
    b = new Set(w || []);
  o.category && n(o.category, "Gewerk des Auftrags");
  const x = (i) => [...b].some((T) => i.test(T));
  return (
    (b.has("elektro") || b.has("hv") || x(/^hersteller:/)) &&
      (n("technik", "Elektro-/Hersteller-Nachweis gefordert"),
      n(
        "fremdfirma",
        "Servicefirmen f\xFCr\
 Ladetechnik",
      )),
    b.has("dguv") && n("elektro", "DGUV-Pr\xFCfung durch Elektrofachkraft"),
    (b.has("it_ocpp") || x(/^software:/)) && n("it", "Backend / OCPP betroffen"),
    b.has("folierung") && n("folierung", "Folierung / Beschriftung"),
    b.has("bewachung") && n("security", "Bewachung"),
    (b.has("drohne") || /foto|bilder|luftbild/.test(l)) &&
      n(
        "foto\
graf",
        "Foto-/Drohnenaufnahmen",
      ),
    /reinig|säuber|müll|winterdienst/.test(l) && n("reinigung", "Reinigung / Hausmeister"),
    /liefer|ersatzteil|kabel tauschen|ersatz von/.test(l) &&
      n("lief_hardware", "Lieferung von Hardware / Ersatzteilen"),
    A.length || n("dienstleister", "allgemeiner Dienstleister"),
    A.filter((i) => C[i.k]).slice(0, 6)
  );
}
const C = {
    technik: "Techniker",
    fremdfirma: "Servicefirma",
    elektro: "Elektrofachkraft",
    reinigung: "Reinigung / Hausmeister",
    dienstleister: "Dienstleister",
    autohaus: "Autohaus",
    stadtwerke:
      "\
Stadtwerke",
    vnb: "Verteilnetzbetreiber",
    agentur: "Agentur",
    fotograf: "Fotograf",
    security: "Security",
    lief_hardware: "Lieferant Hardware",
    lief_material:
      "Lieferant Mat\
erial / Ersatzteile",
    lief_sonstige: "Lieferant sonstige",
    folierung: "Folierung / Beschriftung",
    it: "Software / Backend / IT",
  },
  ye = {
    stoerung: "St\xF6rung",
    mangel:
      "Man\
gel",
    checkliste: "Wartung / Checkliste",
    frei: "Auftrag",
  },
  Xe = { stoerung: "termin", mangel: "termin", checkliste: "wartung", frei: "sonstiges" },
  Qe = 12 * 36e5,
  we = 864e5,
  _e =
    "char\
ge-public",
  me = "charge-market",
  de = new TextEncoder(),
  le = (o) =>
    Array.from(new Uint8Array(o))
      .map((w) => w.toString(16).padStart(2, "0"))
      .join(""),
  Re = async (o) => le(await crypto.subtle.digest("SHA-256", de.encode(o)));
function ke(o, w) {
  if (o.length !== w.length) return !1;
  let A = 0;
  for (let n = 0; n < o.length; n++) A |= o.charCodeAt(n) ^ w.charCodeAt(n);
  return A === 0;
}
const Se = {};
async function Me(o, w) {
  return (
    Se[o] ||
      (Se[o] = await crypto.subtle.importKey(
        "raw",
        await crypto.subtle.digest("SHA-256", de.encode(o + ":" + Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"))),
        { name: "HMAC", hash: "SHA-256" },
        !1,
        ["sign"],
      )),
    le(await crypto.subtle.sign("HMAC", Se[o], de.encode(w)))
  );
}
const et = (o) => btoa(o).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""),
  tt = (o) => atob(o.replace(/-/g, "+").replace(/_/g, "/"));
async function he(o, w) {
  if (typeof w != "string" || !w.includes(".") || w.length > 400) return null;
  const [A, n] = w.split(".");
  if (!ke(n, await Me(o, A))) return null;
  try {
    const l = JSON.parse(tt(A));
    return l.e > Date.now() ? l : null;
  } catch {
    return null;
  }
}
async function Le(o, w) {
  const A = et(JSON.stringify({ e: Date.now() + Qe, ...w }));
  return A + "." + (await Me(o, A));
}
async function Pe(o, w, A = 12e4) {
  const n = await crypto.subtle.importKey("raw", de.encode(o), "PBKDF2", !1, ["deriveBits"]);
  return le(
    await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: de.encode(w), iterations: A }, n, 256),
  );
}
const Te = async (o) => {
    const w = le(crypto.getRandomValues(new Uint8Array(12)).buffer);
    return `pbkdf2$120000$${w}$${await Pe(o, w)}`;
  },
  rt = async (o, w) => {
    const [, A, n, l] = String(w || "").split("$");
    return !!l && ke(l, await Pe(o, n, +A));
  },
  h = (o, w) => (typeof o == "string" && o.trim() ? o.trim().slice(0, w) : null),
  y = (o) =>
    String(o ?? "").replace(
      /[&<>"]/g,
      (w) =>
        ({
          "&": "&amp;",
          "<": "&lt\
;",
          ">": "&gt;",
          '"': "&quot;",
        })[w],
    ),
  J = (o) => (typeof o == "string" && /^\d{4}-\d{2}-\d{2}$/.test(o) ? o : null),
  G = (o, w, A) => {
    const n = Number(String(o ?? "").replace(",", "."));
    return o === "" || o == null || !Number.isFinite(n) ? null : Math.min(A, Math.max(w, Math.round(n * 100) / 100));
  },
  ve = /^[0-9a-f-]{36}$/i,
  it = /^[A-Za-z0-9._-]{1,40}$/,
  nt = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/,
  $e = (o) => (typeof o == "string" && o && !isNaN(Date.parse(o)) ? new Date(o).toISOString() : null),
  Ue = (o) =>
    o
      ? new Date(o).toLocaleString("de-DE", {
          timeZone: "Europe/Berlin",
          day: "2-di\
git",
          month: "2-digit",
          year: "numeric",
          hour: "2-digit",
          minute: "2-digit",
        }) + " Uhr"
      : "–",
  ie = (o) => (o ? new Date(o).toLocaleDateString("de-DE", { timeZone: "Europe/Berlin" }) : "–"),
  N = (o) => Number(o).toLocaleString("de-DE", { style: "currency", currency: "EUR" }),
  Fe = new Map();
function ne(o, w, A = 36e5) {
  const n = Date.now(),
    l = (Fe.get(o) || []).filter((b) => n - b < A);
  return l.length >= w ? !0 : (l.push(n), Fe.set(o, l), !1);
}
function Ae(o, w = 5) {
  if (typeof o != "string") return null;
  const A = o.match(/^data:(image\/jpeg|image\/png|application\/pdf);base64,([A-Za-z0-9+/=]+)$/);
  if (!A) return null;
  const n = atob(A[2]);
  if (n.length > w * 1024 * 1024) return null;
  const l = new Uint8Array(n.length);
  for (let b = 0; b < n.length; b++) l[b] = n.charCodeAt(b);
  return {
    bytes: l,
    type: A[1],
    ext: A[1] === "application/pdf" ? "pdf" : A[1] === "image/png" ? "png" : "jpg",
  };
}
const qe = (o) => {
  const w = String(o || "").match(/\b\d{5}\s+([^,]+)/);
  return w
    ? w[1].trim()
    : (
        String(o || "")
          .split(",")
          .pop() || ""
      ).trim() || null;
};
// ── Mandanten ──────────────────────────────────────────────────────────
const TENANT_RE = /^[a-z0-9][a-z0-9-]{1,30}$/;
const PLATFORM = "hc";
const GLOBAL_TABLES = new Set(["charge_tenants", "charge_market_providers"]);
// Wie scopeTenant in charge-field, aber der Mandant wird bei jeder Abfrage neu
// gelesen (getT); null = plattformweit (noch kein Auftrag/Mandant bekannt).
function scopeTenantDyn(db, getT) {
  const withT = (p, t) => (Array.isArray(p) ? p.map((r) => ({ ...r, tenant_id: t })) : { ...p, tenant_id: t });
  return new Proxy(db, {
    get(target, prop) {
      if (prop !== "from") {
        const v = target[prop];
        return typeof v === "function" ? v.bind(target) : v;
      }
      return (table) => {
        const q = target.from(table),
          t = getT();
        if (!t || GLOBAL_TABLES.has(table) || !String(table).startsWith("charge_")) return q;
        return new Proxy(q, {
          get(qt, qp) {
            const v = qt[qp];
            if (qp === "select" || qp === "update" || qp === "delete") return (...a) => v.apply(qt, a).eq("tenant_id", t);
            if (qp === "insert" || qp === "upsert") return (p, o) => v.call(qt, withT(p, t), o);
            return typeof v === "function" ? v.bind(qt) : v;
          },
        });
      };
    },
  });
}
const LINK_OK = new Set(["freigegeben", "favorit"]);
export const handle = async (o) => {
  const w = o.headers.get("origin"),
    A = {
      "Access-Control-Allow-Origin": w && Oe.includes(w) ? w : Oe[0],
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, apikey, Authorization",
      "Content-Type": "application/json",
      "C\
ache-Control": "no-store",
      Vary: "Origin",
    },
    n = (s, S = 200) => new Response(JSON.stringify(s), { status: S, headers: A });
  if (o.method === "OPTIONS") return new Response(null, { status: 204, headers: A });
  if (o.method !== "POST") return n({ error: "Nur POST erlaubt" }, 405);
  if (Number(o.headers.get("content-length") || 0) > 30 * 1024 * 1024)
    return n(
      {
        error:
          "Anfrage zu\
 gro\xDF",
      },
      413,
    );
  let l;
  try {
    l = await o.json();
  } catch {
    return n({ error: "Ung\xFCltiges JSON" }, 400);
  }
  const b = String(l?.action || ""),
    x = o.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  if (ne(`all:${x}`, 1500)) return n({ error: "Zu viele Anfragen" }, 429);
  let CUR_T = null; // Mandant der laufenden Anfrage (null = plattformweit)
  const iRaw = Ye(
      Deno.env.get("SUPABASE_URL"),
      Deno.env.get(
        "SUPABASE_SERVI\
CE_ROLE_KEY",
      ),
      { auth: { persistSession: !1 } },
    ),
    i = scopeTenantDyn(iRaw, () => CUR_T),
    T = l.sim ? await he("charge-sim-v1", l.sim) : null;
  let j = !!T;
  const ae = async (s, S = null) => {
      T?.r &&
        (await i
          .from("charge_sim_log")
          .insert({ run_id: T.r, agent: "System", role: "system", kind: "mail", text: s, data: S }));
    },
    se =
      (
        await iRaw
          .from("charge_support_config")
          .select("key,value,tenant_id")
          .in("key", [
            "MAIL_FROM",
            "NOTIFY_EMAIL",
            "MARKET_CREFO_MAX",
            "MARKET_CREFO_AGE_DAYS",
            "MARKET_CO_LIMIT_EUR",
            "MARKET_CO_LIMIT_PCT",
          ])
      ).data || [],
    // Einstellung des aktuellen Mandanten; Börsenregeln und Absender fallen auf
    // die Plattform (hc) zurück, die Benachrichtigungsadresse nicht.
    B = (s) =>
      (se.find((S) => S.key === s && S.tenant_id === (CUR_T || PLATFORM)) ||
        (s !== "NOTIFY_EMAIL" || !CUR_T ? se.find((S) => S.key === s && S.tenant_id === PLATFORM) : null))?.value || "",
    TEN = new Map(),
    tenantInfo = async (t) => {
      if (!TEN.has(t))
        TEN.set(t, (await iRaw.from("charge_tenants").select("id,name,brand,active,market_mode").eq("id", t).maybeSingle()).data || null);
      return TEN.get(t);
    },
    LINKS = new Map(),
    // Beziehung Mandant ↔ Betrieb (freigegeben / favorit / gesperrt)
    linkOf = async (t, pid) => {
      const k = t + "|" + pid;
      if (!LINKS.has(k))
        LINKS.set(
          k,
          await (async () => {
            const { data, error } = await iRaw.from("charge_tenant_providers").select("*").eq("tenant_id", t).eq("provider_id", pid).maybeSingle();
            if (error) throw new Error("charge_tenant_providers: " + error.message); // sonst stilles „keine Verknüpfung“ (inkl. Sperren!)
            return data || null;
          })(),
        );
      return LINKS.get(k);
    },
    preloadLinks = async (pid) => {
      if (pid) {
        const { data: rows, error } = await iRaw.from("charge_tenant_providers").select("*").eq("provider_id", pid);
        if (error) throw new Error("charge_tenant_providers: " + error.message);
        for (const r of rows || []) LINKS.set(r.tenant_id + "|" + pid, r);
      }
      const { data: ts } = await iRaw.from("charge_tenants").select("id,name,brand,active,market_mode");
      for (const t of ts || []) TEN.set(t.id, t);
    },
    // Darf der Betrieb (oder ein anonymer Besucher, prov = null) den Auftrag sehen?
    visibleTo = async (job, prov) => {
      const t = job.tenant_id || PLATFORM,
        ti = await tenantInfo(t);
      if (!ti || ti.active === !1) return !1;
      const link = prov ? await linkOf(t, prov.id) : null;
      if (link?.status === "gesperrt") return !1;
      if (prov && (job.invite || []).some((c) => c.type === "provider" && c.selected && c.id === prov.id)) return !0;
      if (link && LINK_OK.has(link.status)) return !0;
      return ti.market_mode === "connected" && (job.visibility || "public") === "public";
    },
    // Betriebe, die ein Mandant beim Ausschreiben ansprechen darf
    mayReach = async (job, prov) => {
      const t = job.tenant_id || CUR_T || PLATFORM,
        link = await linkOf(t, prov.id);
      if (link?.status === "gesperrt") return !1;
      if (link && LINK_OK.has(link.status)) return !0;
      return (await tenantInfo(t))?.market_mode === "connected" && (job.visibility || "public") === "public";
    },
    H =
      +B(
        "MA\
RKET_CREFO_MAX",
      ) || 249,
    V = +B("MARKET_CREFO_AGE_DAYS") || 365,
    Z = (s) => i.storage.from(_e).getPublicUrl(s).data.publicUrl,
    q = "https://qar.gallery/laden";
  async function D(s, S, u) {
    const R = Deno.env.get("RESEND_API_KEY"),
      a = B("MAIL_FROM");
    if (j || /\.invalid$/i.test(s || ""))
      return (
        await ae(`\u{1F4E7} Mail an ${s || "–"} (nur protokolliert): ${S}`, {
          html: u
            .replace(/<[^>]+>/g, " ")
            .replace(/\s+/g, " ")
            .slice(0, 600),
        }),
        !0
      );
    if (!R || !a || !s) return !1;
    try {
      return (
        await fetch("https://api.resend.com/emails", {
          method:
            "POS\
T",
          headers: { Authorization: `Bearer ${R}`, "Content-Type": "application/json" },
          body: JSON.stringify({
            from: a,
            to: [s],
            subject: S,
            html: `<div style="font-family:Arial,sans\
-serif;max-width:620px;padding:20px"><div style="font-size:20px;font-weight:bold;margin-bottom:12px"><span style="color:#F08C00">⚡</span> ${y(((await tenantInfo(CUR_T || PLATFORM))?.brand?.name) || "HAPPY CHARGING")} Auftrag\
sb\xF6rse</div><div style="background:#fff;border:1px solid #e1e6e3;border-radius:12px;padding:18px;font-size:14px;line-height:1.55">${u}</div></div>`,
          }),
        })
      ).ok;
    } catch {
      return !1;
    }
  }
  const U = B("MARKET_CO_LIMIT_EUR") !== "" ? +B("MARKET_CO_LIMIT_EUR") : 250,
    je = B("MARKET_CO_LIMIT_PCT") !== "" ? +B("MARKET_CO_LIMIT_PCT") : 10,
    ue = {
      exec_at:
        "Ausf\xFChr\
ungstermin",
      desired_from: "Termin ab",
      desired_to: "Termin bis",
      location_public: "Ort",
      description: "Leistungsbeschreibung",
    },
    X = {
      zusatz:
        "Zus\xE4tzliche Leistung (\xA7 2 Abs\
. 6 VOB/B)",
      geaendert: "Ge\xE4nderte Leistung (\xA7 2 Abs. 5 VOB/B)",
      stunden: "Stundenlohnarbeiten (\xA7 2 Abs. 10 VOB/B)",
      zeit: "Behinderung / Mehrzeit (\xA7 6 VOB/B\
)",
    },
    Ie = (s) =>
      `${s === "nachtrag" ? "NT" : "AE"}-${new Date().toISOString().slice(2, 10).replace(/-/g, "")}-${crypto.randomUUID().slice(0, 4).toUpperCase()}`,
    He = (s, S) =>
      s ===
      "\
exec_at"
        ? $e(S)
        : s.startsWith("desired_")
          ? J(S)
          : h(S, s === "description" ? 6e3 : 120),
    Ee = (s, S) =>
      S == null || S === ""
        ? "–"
        : s === "exec_at"
          ? Ue(String(S))
          : s.startsWith(
                "desired\
_",
              )
            ? ie(String(S))
            : s === "description"
              ? String(S).slice(0, 400) + (String(S).length > 400 ? " …" : "")
              : String(S),
    De = (s) => `<table style="border-collapse:collapse;font-size\
:13px;width:100%">${Object.entries(s || {})
      .map(
        ([
          S,
          u,
        ]) => `<tr><td style="padding:5px;border-top:1px solid #eee;color:#666">${y(ue[S] || S)}</td><td style="padding:5\
px;border-top:1px solid #eee;text-decoration:line-through;color:#999">${y(Ee(S, u.from))}</td><td style="padding:5px;border-top:1px solid #eee"><b>${y(Ee(S, u.to))}\
</b></td></tr>`,
      )
      .join("")}</table>`,
    ze = (s) => {
      const S = s?.price_type === "fix" && s?.price ? (+s.price * je) / 100 : 1 / 0;
      return Math.round(Math.min(U, S) * 100) / 100;
    },
    pe = (s, S) => {
      const u = S.filter((a) => a.kind === "nachtrag" && a.status === "freigegeben"),
        R = u.reduce((a, m) => a + (+(m.approved_amount ?? m.amount) || 0), 0);
      return {
        base: s ? +s.price : null,
        base_type: s?.price_type || null,
        approved: Math.round(R * 100) / 100,
        approved_n: u.length,
        contract: s?.price_type === "fix" ? Math.round((+s.price + R) * 100) / 100 : null,
        pending: S.filter(
          (a) =>
            a.kind ===
              "nacht\
rag" && a.status === "angemeldet",
        ).length,
        open_changes: S.filter((a) => a.kind === "aenderung" && a.status === "offen").length,
        days: S.filter((a) => a.status === "freigegeben" || a.status === "bestaetigt").reduce(
          (a, m) => a + (m.time_days || 0),
          0,
        ),
        limit: ze(s),
        limit_eur: U,
        limit_pct: je,
      };
    },
    oe = (s) => ({
      id: s.id,
      change_no: s.change_no,
      kind: s.kind,
      title: s.title,
      description: s.description,
      changes: s.changes,
      amount: s.amount,
      time_days: s.time_days,
      basis: s.basis,
      basis_label: X[s.basis] || null,
      before_execution: s.before_execution,
      needs_approval: s.needs_approval,
      status: s.status,
      created_by: s.created_by,
      created_at: s.created_at,
      decided_at: s.decided_at,
      decided_by: s.decided_by,
      decision_note: s.decision_note,
      approved_amount: s.approved_amount,
      has_attachment: !!s.attachment,
    }),
    at = (s) =>
      s.crefo_index != null &&
      s.crefo_index <= H &&
      s.crefo_checked_at &&
      Date.now() - Date.parse(s.crefo_checked_at) <= V * we,
    Ve = (s, S) =>
      (s.certs || []).some(
        (u) => u.type === S && u.verified && (!u.valid_until || Date.parse(u.valid_until + "T23:59:59") >= Date.now()),
      );
  function F(s, S) {
    const u = [];
    s.status !== "geprueft" &&
      u.push(s.status === "gesperrt" ? "Zugang gesperrt" : "Betrieb noch nicht gepr\xFCft und freigegeben"),
      s.crefo_index == null
        ? u.push(
            "Creditreform-Bonit\xE4t noc\
h nicht hinterlegt",
          )
        : s.crefo_index > H
          ? u.push(`Creditreform-Bonit\xE4tsindex \xFCber ${H}`)
          : (!s.crefo_checked_at || Date.now() - Date.parse(s.crefo_checked_at) > V * we) &&
            u.push("Creditreform-Pr\xFCfung \xE4lter als " + Math.round(V / 30) + " Monate");
    for (const R of S?.qualifications || [])
      Ve(s, R) ||
        u.push(
          "Nachweis fehlt / nicht gepr\xFCft \
/ abgelaufen: " + te(R),
        );
    return { ok: !u.length, why: u };
  }
  async function xe() {
    // plattformweit eindeutig (alle Mandanten), damit die PIN-Anmeldung eindeutig bleibt
    const { data: s } = await iRaw.from("charge_field_staff").select("pin_hash"),
      S = async (a) => {
        for (const m of s || []) {
          const [p, v] = String(m.pin_hash || "").split("$");
          if (p && v && ke(v, await Re(p + ":" + a))) return !0;
        }
        return !1;
      };
    let u;
    do u = String(1e5 + (crypto.getRandomValues(new Uint32Array(1))[0] % 9e5));
    while (await S(u));
    const R = le(crypto.getRandomValues(new Uint8Array(8)).buffer);
    return { pin: u, pin_hash: R + "$" + (await Re(R + ":" + u)), pin_hint: "••" + u.slice(-2) };
  }
  // Auftraggeber (Marke des Mandanten) – Mandanten sind nach preloadLinks im Zwischenspeicher
  const opName = (s) => {
    const t = TEN.get(s.tenant_id || PLATFORM);
    return t?.brand?.name || t?.name || null;
  };
  const Ze = (s) => ({
      operator: opName(s),
      published_at: s.published_at,
      job_no: s.job_no,
      activity: h(s.title_public, 120) || be(s),
      category: s.category,
      location: s.location_public,
      desired_from: s.desired_from,
      desired_to: s.desired_to,
      exec_at: s.exec_at,
      recurring_days: s.recurring_days,
      bid_deadline: s.bid_deadline,
    }),
    ge = (s, S, u = 0) => ({
      operator: opName(s),
      activity: h(s.title_public, 120) || be(s),
      id: s.id,
      job_no: s.job_no,
      title: s.title,
      category: s.category,
      category_label: C[s.category] || s.category || null,
      source_label: ye[s.source_type],
      location: s.location_public,
      desired_from: s.desired_from,
      desired_to: s.desired_to,
      exec_at: s.exec_at,
      bid_deadline: s.bid_deadline,
      published_at: s.published_at,
      recurring_days: s.recurring_days,
      qualifications: (s.qualifications || []).map((R) => ({ k: R, l: te(R) })),
      price_type: s.price_type,
      bids: u,
      ...(S
        ? { description: s.description, price_hint: s.price_hint, photos: (s.photos || []).map(Z) }
        : { photos_count: (s.photos || []).length }),
    }),
    Ge = (s) => s.eq("status", "offen").or(`bid_deadline.is.null,bid_deadline.gt.${new Date().toISOString()}`);
  try {
    if (b === "jobs") {
      const k = await he("charge-market-v1", l.token),
        { data: e } = k
          ? await i.from("charge_market_providers").select("*").eq("id", k.p).maybeSingle()
          : { data: null },
        r = !!e && e.status !== "gesperrt" && !!e.is_sim === j,
        { data: a0 } = await Ge(i.from("charge_market_jobs").select("*"))
          .eq("is_sim", j)
          .order("published_at", { ascending: !1 })
          .limit(400);
      await preloadLinks(r ? e.id : null);
      const a = [];
      for (const t of a0 || []) if (a.length < 200 && (await visibleTo(t, r ? e : null))) a.push(t);
      const m = a.map((t) => t.id),
        { data: p } = m.length
          ? await i.from("charge_market_bids").select("job_id").in("job_id", m).eq("status", "abgegeben")
          : { data: [] },
        v = {};
      for (const t of p || []) v[t.job_id] = (v[t.job_id] || 0) + 1;
      return n({
        registered: r,
        jobs: (a || []).map((t) =>
          r ? { ...ge(t, !1, v[t.id] || 0), fav: (e.favorites || []).includes(t.id), eligible_ok: F(e, t).ok } : Ze(t),
        ),
        certs: Y,
        cats: C,
        brands: ee,
        software: W,
        crefo_max: H,
      });
    }
    if (b === "register") {
      if (ne(`reg:${x}`, 8)) return n({ error: "Zu viele Registrierungen – bitte sp\xE4ter erneut." }, 429);
      const a = l.provider || {},
        m = h(a.company, 160),
        p = (h(a.email, 200) || "").toLowerCase(),
        v = String(a.password || "");
      if (!m || !nt.test(p))
        return n(
          {
            error:
              "Firma und g\xFCltige E-Mail angeb\
en",
          },
          400,
        );
      if (v.length < 10) return n({ error: "Passwort: mindestens 10 Zeichen" }, 400);
      if (!a.accept)
        return n(
          {
            error:
              "Bitte Teilnahmebedingungen und Datenschutz best\xE4t\
igen",
          },
          400,
        );
      const { data: k } = await i.from("charge_market_providers").select("id").eq("email", p).maybeSingle();
      if (k)
        return n(
          {
            error:
              "F\xFCr diese E-Mail gibt es schon \
ein Konto – bitte anmelden.",
          },
          400,
        );
      const e = {
        company: m,
        email: p,
        pw_hash: await Te(v),
        contact_name: h(a.contact_name, 120),
        phone: h(a.phone, 60),
        street: h(a.street, 160),
        zip: h(a.zip, 10),
        city: h(a.city, 80),
        legal_form: h(a.legal_form, 40),
        vat_id: h(a.vat_id, 30),
        website: h(a.website, 200),
        about: h(a.about, 1500),
        crefo_no: h(a.crefo_no, 20),
        radius_km: G(a.radius_km, 0, 2e3),
        categories: (Array.isArray(a.categories) ? a.categories : []).filter((d) => C[d]).slice(0, 10),
      };
      j && (e.is_sim = !0);
      const { data: r, error: t } = await i.from("charge_market_providers").insert(e).select("*").single();
      if (t) throw new Error(t.message);
      const g = await s(r.id, a.certs, []);
      return (
        g.length &&
          (await i
            .from(
              "c\
harge_market_providers",
            )
            .update({ certs: g })
            .eq("id", r.id)),
        await D(
          B("NOTIFY_EMAIL"),
          `\u{1F195} Neuer Betrieb registriert: ${m}`,
          `<b>${y(m)}</b> (${y(p)}) hat sic\
h f\xFCr die Auftragsb\xF6rse registriert.<br>Nachweise: ${g.length} \xB7 Crefonummer: ${y(e.crefo_no || "–")}<br><br>Bitte im Dashboard unter <b>Auftragsb\xF6r\
se › Betriebe</b> pr\xFCfen und freigeben.`,
        ),
        await D(
          p,
          "Ihre Registrierung bei der HAPPY CHARGING Auftragsb\xF6rse",
          `Danke f\xFCr Ihre Registrierung, ${y(
            e.contact_name || m,
          )}!<br><br>Wir pr\xFCfen Ihre Angaben, Nachweise und die Creditreform-Bonit\xE4t. Sobald Ihr Betrieb freigegeben ist, k\xF6nnen Sie Angebote abgeben – wir\
 informieren Sie per E-Mail.`,
        ),
        n({ ok: !0, token: await Le("charge-market-v1", { p: r.id }) })
      );
    }
    if (b === "login") {
      if (ne(`login:${x}`, 15, 15 * 6e4))
        return n(
          {
            error:
              "Zu viele Ve\
rsuche – bitte 15 Minuten warten.",
          },
          429,
        );
      const a = (h(l.email, 200) || "").toLowerCase(),
        { data: m } = await i
          .from("charge_market_providers")
          .select(
            "id,pw_hash,sta\
tus",
          )
          .eq("email", a)
          .maybeSingle();
      return !m || !(await rt(String(l.password || ""), m.pw_hash))
        ? n({ error: "E-Mail oder Passwort falsch" }, 401)
        : m.status === "gesperrt"
          ? n(
              {
                error:
                  "\
Zugang gesperrt – bitte Kontakt aufnehmen.",
              },
              403,
            )
          : (await i.from("charge_market_providers").update({ last_login_at: new Date().toISOString() }).eq("id", m.id),
            n({ token: await Le("charge-market-v1", { p: m.id }) }));
    }
    async function s(a, m, p) {
      const v = [...p];
      for (const k of (Array.isArray(m) ? m : []).slice(0, 10)) {
        const e = re(k?.type) ? k.type : "sonstiges",
          r = Ae(k?.data);
        if (!r) continue;
        await i.storage.createBucket(me, { public: !1 }).catch(() => {});
        const t = `providers/${a}/${e}-${Date.now().toString(36)}\
-${crypto.randomUUID().slice(0, 4)}.${r.ext}`;
        (await i.storage.from(me).upload(t, r.bytes, { contentType: r.type, upsert: !0 })).error ||
          v.push({
            id: crypto.randomUUID().slice(0, 8),
            type: e,
            label: te(e),
            name: h(k?.name, 120),
            valid_until: J(k?.valid_until),
            path: t,
            verified: !1,
            at: new Date().toISOString(),
          });
      }
      return v.slice(-30);
    }
    if (
      b.startsWith(
        "\
m_",
      )
    ) {
      const adm = await he("charge-admin-v1", l.token),
        ACtx = await adminContext(iRaw, adm);
      if (!adm || !ACtx) return n({ error: "Bitte neu anmelden" }, 401);
      if (
        !mayDo(
          ACtx.role,
          b,
          ["m_settings", "m_jobs", "m_job", "m_suggest", "m_source", "m_providers", "m_provider"],
          ["m_job_save", "m_photo", "m_photo_delete", "m_publish", "m_cancel", "m_award", "m_change", "m_change_withdraw", "m_co_decide", "m_done"],
        )
      )
        return n(denied(ACtx.role), 403);
      CUR_T = typeof adm.t === "string" && TENANT_RE.test(adm.t) ? adm.t : PLATFORM;
      const isPlatform = CUR_T === PLATFORM,
        // Betriebe, die dieser Mandant sehen darf: Plattform alle; sonst verknüpfte,
        // solche mit Angeboten auf eigene Aufträge und – wenn angeschlossen – geprüfte.
        provVisible = async (pv) => {
          if (isPlatform) return !0;
          const lk = await linkOf(CUR_T, pv.id);
          if (lk) return !0;
          if ((await tenantInfo(CUR_T))?.market_mode === "connected" && pv.status === "geprueft") return !0;
          const { data: bb } = await i.from("charge_market_bids").select("id").eq("provider_id", pv.id).limit(1);
          return !!bb?.length;
        };
      const a = async (e) => (await i.storage.from(me).createSignedUrl(e, 3600)).data?.signedUrl || null,
        m = async (e) => {
          const { data: r } = e.length
              ? await i
                  .from("charge_market_ratings")
                  .select("provider_id,quality,punctuality,communication")
                  .in("provider_id", e)
              : { data: [] },
            t = {};
          for (const g of r || []) {
            const d = (g.quality + g.punctuality + g.communication) / 3,
              c = (t[g.provider_id] ||= { n: 0, avg: 0 });
            (c.avg = (c.avg * c.n + d) / (c.n + 1)), c.n++;
          }
          return t;
        };
      if (b === "m_settings")
        return n({
          certs: Y,
          cats: C,
          src: ye,
          brands: ee,
          software: W,
          crefo_max: H,
          crefo_age: V,
          tenant: CUR_T,
          platform: isPlatform,
          market_mode: (await tenantInfo(CUR_T))?.market_mode || "intern",
        });
      if (b === "m_jobs") {
        let e = i.from("charge_market_jobs").select("*").order("created_at", { ascending: !1 }).limit(300);
        ["entwurf", "offen", "vergeben", "erledigt", "abgebrochen"].includes(l.status) &&
          (e = e.eq("status", l.status)),
          j
            ? (e = e.eq(
                "\
is_sim",
                !0,
              ))
            : l.sim_show || (e = e.eq("is_sim", !1));
        const { data: r } = await e,
          t = (r || []).map((c) => c.id),
          { data: g } = t.length
            ? await i
                .from("charge_market_bids")
                .select(
                  "job_id,p\
rice,price_type,status",
                )
                .in("job_id", t)
            : { data: [] },
          { data: d } = t.length
            ? await i
                .from("charge_market_changes")
                .select("job_id,kind,status")
                .in("job_id", t)
                .in("status", ["offen", "angemeldet"])
            : { data: [] };
        return n({
          jobs: (r || []).map((c) => {
            const _ = (g || []).filter((f) => f.job_id === c.id && f.status !== "zurueckgezogen");
            return {
              ...c,
              ch_open: (d || []).filter((f) => f.job_id === c.id && f.kind === "aenderung").length,
              nt_open: (d || []).filter((f) => f.job_id === c.id && f.kind === "nachtrag").length,
              photo_urls: (c.photos || []).map(Z),
              bids: _.length,
              best: _.filter((f) => f.price_type === "fix").reduce(
                (f, E) => (f == null || +E.price < f ? +E.price : f),
                null,
              ),
            };
          }),
          certs: Y,
          cats: C,
          src: ye,
          crefo_max: H,
        });
      }
      if (b === "m_job") {
        const { data: e } = await (
          j ? i.from("charge_market_jobs").select("*").eq("is_sim", !0) : i.from("charge_market_jobs").select("*")
        )
          .eq("id", h(l.id, 40))
          .maybeSingle();
        if (!e) return n({ error: "Nicht gefunden" }, 404);
        const { data: r } = await i.from("charge_market_bids").select("*").eq("job_id", e.id).order("price"),
          t = (r || []).map((I) => I.provider_id),
          { data: g } = t.length
            ? await i
                .from("charge_market_providers")
                .select("id,company,contact_name,email,phone,city,status,crefo_index,crefo_checked_at,certs,categories")
                .in("id", t)
            : { data: [] },
          d = await m(t),
          { data: c } = await i.from("charge_market_ratings").select("*").eq("job_id", e.id).maybeSingle(),
          { data: _ } = await i
            .from(
              "charge_marke\
t_changes",
            )
            .select("*")
            .eq("job_id", e.id)
            .order("created_at", { ascending: !1 }),
          f = [];
        for (const I of _ || []) f.push({ ...oe(I), attachment_url: I.attachment ? await a(I.attachment) : null });
        const E = (r || []).find((I) => I.id === e.awarded_bid) || null;
        return n({
          job: { ...e, photo_urls: (e.photos || []).map(Z) },
          rating: c,
          changes: f,
          co: pe(E, _ || []),
          co_basis: X,
          ch_fields: ue,
          bids: (r || []).map((I) => {
            const z = (g || []).find((L) => L.id === I.provider_id) || {};
            return {
              ...I,
              provider: {
                id: z.id,
                company: z.company,
                contact_name: z.contact_name,
                email: z.email,
                phone: z.phone,
                city: z.city,
                status: z.status,
                crefo_index: z.crefo_index,
                crefo_checked_at: z.crefo_checked_at,
                rating: d[z.id] || null,
                eligible: F(z, e),
              },
            };
          }),
        });
      }
      const p = async (e) =>
          e
            ? (
                await i
                  .from("charge_stations")
                  .select("id,project_id,address,connectors,chargers,extras")
                  .eq("id", e)
                  .maybeSingle()
              ).data
            : null,
        v = async (e, r) => {
          const t = [],
            { data: g } = await i
              .from("charge_market_providers")
              .select("id,company,email,status,categories,certs,crefo_index,crefo_checked_at,is_sim")
              .eq("is_sim", !!(e.is_sim ?? j))
              .neq("status", "gesperrt")
              .limit(500);
          for (const _ of g || []) {
            const f = _.categories || [],
              E = f.filter((z) => r.includes(z));
            if (r.length && f.length && !E.length) continue;
            if (!(await mayReach(e, _))) continue;
            const I = F(_, e);
            t.push({
              type: "provider",
              id: _.id,
              name: _.company,
              email: _.email,
              selected: I.ok,
              eligible: I.ok,
              why: I.ok
                ? `Freigegebener Betrieb \xB7 ${
                    E.map((z) => C[z]).join(", ") ||
                    "alle Gewerk\
e"
                  } \xB7 alle Nachweise erf\xFCllt`
                : "Nicht berechtigt: " + I.why.slice(0, 2).join(" \xB7 "),
            });
          }
          const d = new Set((g || []).map((_) => String(_.email || "").toLowerCase())),
            { data: c } = await i
              .from("charge_customers")
              .select("id,name,company,email,category,categories,is_sim,active")
              .eq("is_sim", !!(e.is_sim ?? j))
              .not("email", "is", null)
              .limit(1e3);
          for (const _ of c || []) {
            if (_.active === !1) continue;
            const f = [_.category, ...(_.categories || [])].filter(Boolean),
              E = f.filter((I) => r.includes(I));
            !E.length ||
              d.has(String(_.email).toLowerCase()) ||
              t.push({
                type: "contact",
                id: _.id,
                name: _.company || _.name,
                email: _.email,
                selected: !1,
                eligible: !1,
                why: `Kontakt aus dem CRM (${E.map((I) => C[I]).join(", ")}) – noch nicht\
 registriert: erh\xE4lt eine Einladung zur Registrierung`,
              });
          }
          return (
            t.sort((_, f) => (f.eligible ? 1 : 0) - (_.eligible ? 1 : 0) || (_.type === "provider" ? -1 : 1)),
            t.slice(0, 60)
          );
        },
        k = async (e, r, t = {}) => {
          const g = Ce({ ...e, ...t }, r),
            d = g.map((f) => f.k),
            c = Ne(e, d),
            _ = await v(
              { ...e, qualifications: d },
              c.map((f) => f.k),
            );
          return {
            ...e,
            title_public_auto: be(e),
            qualifications: d,
            quals_suggested: g,
            target_cats: c.map((f) => f.k),
            cats_suggested: c,
            invite: _,
          };
        };
      if (b === "m_suggest") {
        const e = l.job || {};
        let r = {};
        if (e.source_type === "stoerung" && e.source_ref) {
          const { data: f } = await i
            .from("charge_support_incidents")
            .select("connector")
            .eq("ticket_no", e.source_ref)
            .maybeSingle();
          r.connector = f?.connector || null;
        }
        if (e.source_type === "mangel" && e.source_ref) {
          const { data: f } = await i
            .from("charge_field_defects")
            .select("connector,charger,priority")
            .eq("id", e.source_ref)
            .maybeSingle();
          r = { connector: f?.connector, charger: f?.charger, priority: f?.priority };
        }
        if (e.source_type === "checkliste" && e.source_ref) {
          const { data: f } = await i
            .from("charge_checklists")
            .select("title,items")
            .eq("id", e.source_ref)
            .maybeSingle();
          r.checklist = f;
        }
        const t = await p(h(e.station_id, 40)),
          g = Ce(
            { category: e.category, source_type: e.source_type, title: e.title, description: e.description, ...r },
            t,
          ),
          d =
            Array.isArray(e.qualifications) && e.qualifications.length
              ? e.qualifications.filter(re)
              : g.map((f) => f.k),
          c = Ne(e, d),
          _ =
            Array.isArray(e.target_cats) && e.target_cats.length
              ? e.target_cats.filter((f) => C[f])
              : c.map((f) => f.k);
        return n({
          suggested: g,
          cats_suggested: c,
          recipients: await v({ ...e, qualifications: d }, _),
          inventory: t
            ? {
                chargers: (t.chargers || []).map((f) => ({
                  label: f.label,
                  model: f.model,
                  brand: Be(f.model || ""),
                  kw: Math.max(0, ...(f.connectors || []).map((E) => +E.kw || 0)),
                })),
                cpms: t.extras?.cpms || null,
                ocpp: t.extras?.ocpp || null,
                payment: t.extras?.payment || null,
                comms: t.extras?.comms || null,
              }
            : null,
        });
      }
      if (b === "m_source") {
        const e = h(l.type, 20),
          r = h(l.ref, 60);
        if (e === "stoerung") {
          const { data: t } = await (
            j
              ? i
                  .from("charge_support_incidents")
                  .select("ticket_no,station_id,connector,title,notes,reported_by,flow")
                  .eq("is_sim", !0)
              : i
                  .from(
                    "charge_su\
pport_incidents",
                  )
                  .select("ticket_no,station_id,connector,title,notes,reported_by,flow")
          )
            .eq("ticket_no", r)
            .maybeSingle();
          if (!t)
            return n(
              {
                error:
                  "St\xF6rung nicht ge\
funden",
              },
              404,
            );
          const g = await p(t.station_id),
            d = (t.notes || [])
              .map((_) => _.text)
              .filter(Boolean)
              .slice(-3).join(`
`),
            c = /card|app|pay/.test(t.flow || "") || /karte|app|terminal/i.test(t.title || "");
          return n({
            prefill: await k(
              {
                source_type: "stoerung",
                source_ref: t.ticket_no,
                station_id: t.station_id,
                title: `St\xF6rung beheben: ${t.title || "Ladepunkt " + t.connector}`,
                category: c ? "technik" : "fremdfirma",
                description: `Ladepunkt ${t.connector} ist gest\xF6rt \
(${t.ticket_no}).
${t.reported_by?.desc || ""}
${d}`.trim(),
                location_public: qe(g?.address),
                price_type: "fix",
                photo_src: t.reported_by?.photo ? { bucket: "charge-field", path: t.reported_by.photo } : null,
              },
              g,
              { connector: t.connector },
            ),
          });
        }
        if (e === "mangel") {
          const { data: t } = await (
            j ? i.from("charge_field_defects").select("*").eq("is_sim", !0) : i.from("charge_field_defects").select("*")
          )
            .eq(
              "\
id",
              r,
            )
            .maybeSingle();
          if (!t) return n({ error: "Mangel nicht gefunden" }, 404);
          const g = await p(t.station_id);
          return n({
            prefill: await k(
              {
                source_type: "mangel",
                source_ref: t.id,
                station_id: t.station_id,
                title: `Mangel beheben: ${t.item_text}`,
                category: t.priority === "A" ? "elektro" : "dienstleister",
                description: `${t.defect_no} \xB7 Priorit\xE4t ${t.priority}
${t.note || ""}`.trim(),
                location_public: qe(g?.address),
                desired_to: t.due_at ? String(t.due_at).slice(0, 10) : null,
                price_type: "fix",
                photo_src: t.photo
                  ? {
                      bucket:
                        "charge-fi\
eld",
                      path: t.photo,
                    }
                  : null,
              },
              g,
              { connector: t.connector, charger: t.charger, priority: t.priority },
            ),
          });
        }
        if (e === "checkliste") {
          const { data: t } = await i.from("charge_checklists").select("*").eq("id", r).maybeSingle();
          if (!t) return n({ error: "Checkliste nicht gefunden" }, 404);
          const g = h(l.station, 40),
            d = await p(g);
          return n({
            prefill: await k(
              {
                source_type:
                  "\
checkliste",
                source_ref: t.id,
                station_id: g,
                title: t.title,
                category: (t.roles || [])[0] || "fremdfirma",
                recurring_days: t.interval_days,
                description: `${t.description || ""}
Pr\xFCfpunkte:
${(t.items || []).map((c) => "• " + c.text).join(`
`)}`.trim(),
                location_public: qe(d?.address),
                price_type: "fix",
              },
              d,
              { checklist: t },
            ),
          });
        }
        return n({ error: "Quelle unbekannt" }, 400);
      }
      if (b === "m_job_save") {
        const e = l.job || {},
          r = h(e.id, 40),
          t = h(e.title, 160);
        if (!t) return n({ error: "Titel fehlt" }, 400);
        const g = {
          title: t,
          title_public: h(e.title_public, 120),
          description: h(e.description, 6e3),
          category: C[e.category] ? e.category : null,
          qualifications: [...new Set((Array.isArray(e.qualifications) ? e.qualifications : []).filter(re))],
          location_public: h(e.location_public, 120),
          desired_from: J(e.desired_from),
          desired_to: J(e.desired_to),
          exec_at: $e(e.exec_at),
          bid_deadline:
            typeof e.bid_deadline == "string" && !isNaN(Date.parse(e.bid_deadline))
              ? new Date(e.bid_deadline).toISOString()
              : null,
          price_hint: G(e.price_hint, 0, 1e7),
          price_type: ["fix", "stunde", "offen"].includes(e.price_type) ? e.price_type : "fix",
          recurring_days: Number.isInteger(+e.recurring_days) && +e.recurring_days > 0 ? +e.recurring_days : null,
          station_id: h(e.station_id, 40) && it.test(e.station_id) ? e.station_id : null,
          updated_at: new Date().toISOString(),
          quals_suggested: (Array.isArray(e.quals_suggested) ? e.quals_suggested : [])
            .filter((c) => re(c?.k))
            .slice(0, 20)
            .map((c) => ({ k: c.k, l: te(c.k), why: h(c.why, 300) })),
          quals_confirmed: !!e.quals_confirmed,
          quals_confirmed_at: e.quals_confirmed ? new Date().toISOString() : null,
          target_cats: (Array.isArray(e.target_cats) ? e.target_cats : []).filter((c) => C[c]).slice(0, 10),
          visibility: e.visibility === "intern" ? "intern" : "public",
          invite: (Array.isArray(e.invite) ? e.invite : [])
            .filter((c) => ["provider", "contact"].includes(c?.type) && ve.test(String(c?.id)))
            .slice(0, 100)
            .map((c) => ({
              type: c.type,
              id: c.id,
              name: h(c.name, 160),
              email: h(c.email, 200),
              why: h(c.why, 300),
              selected: !!c.selected,
              eligible: !!c.eligible,
            })),
        };
        let d;
        if (r) {
          const { data: c, error: _ } = await i.from("charge_market_jobs").update(g).eq("id", r).select("*").single();
          if (_) throw new Error(_.message);
          d = c;
        } else {
          (g.job_no = `AU-${new Date()
            .toISOString()
            .slice(2, 10)
            .replace(/-/g, "")}-${crypto.randomUUID().slice(0, 5).toUpperCase()}`),
            (g.source_type = ["stoerung", "mangel", "checkliste", "frei"].includes(e.source_type)
              ? e.source_type
              : "frei"),
            (g.source_ref = h(e.source_ref, 60)),
            j && (g.is_sim = !0);
          const { data: c, error: _ } = await i.from("charge_market_jobs").insert(g).select("*").single();
          if (_) throw new Error(_.message);
          if (
            ((d = c),
            e.photo_src?.path &&
              /^[\w./-]+$/.test(e.photo_src.path) &&
              ["charge-field", "charge-support"].includes(e.photo_src.bucket))
          ) {
            const { data: f } = await i.storage.from(e.photo_src.bucket).download(e.photo_src.path);
            if (f) {
              const E = `market/${d.job_no}/${crypto.randomUUID().slice(0, 8)}.jpg`;
              (
                await i.storage
                  .from(_e)
                  .upload(E, new Uint8Array(await f.arrayBuffer()), { contentType: "image/jpeg", upsert: !0 })
              ).error ||
                (await i
                  .from("charge_market_jobs")
                  .update({ photos: [E] })
                  .eq("id", d.id),
                (d.photos = [E]));
            }
          }
        }
        return n({ ok: !0, job: d });
      }
      if (b === "m_photo" || b === "m_photo_delete") {
        const { data: e } = await (
          j
            ? i.from("charge_market_jobs").select("id,job_no,photos").eq("is_sim", !0)
            : i.from("charge_market_jobs").select("id,job_no,photos")
        )
          .eq("id", h(l.id, 40))
          .maybeSingle();
        if (!e) return n({ error: "Nicht gefunden" }, 404);
        let r = [...(e.photos || [])];
        if (b === "m_photo_delete") {
          const t = r.find((g) => g === l.path);
          t && (await i.storage.from(_e).remove([t]), (r = r.filter((g) => g !== t)));
        } else {
          const t = Ae(l.data, 4);
          if (!t || t.type === "application/pdf") return n({ error: "Bitte ein Foto (JPG/PNG)" }, 400);
          const g = `market/${e.job_no}/${crypto.randomUUID().slice(0, 8)}.${t.ext}`,
            d = await i.storage.from(_e).upload(g, t.bytes, { contentType: t.type, upsert: !0 });
          if (d.error) throw new Error(d.error.message);
          r.push(g);
        }
        return (
          await i
            .from("charge_market_jobs")
            .update({ photos: r.slice(0, 12) })
            .eq("id", e.id),
          n({ ok: !0, photos: r.map(Z), paths: r })
        );
      }
      if (b === "m_publish") {
        const { data: e } = await (
          j ? i.from("charge_market_jobs").select("*").eq("is_sim", !0) : i.from("charge_market_jobs").select("*")
        )
          .eq("id", h(l.id, 40))
          .maybeSingle();
        if (!e) return n({ error: "Nicht gefunden" }, 404);
        if (!["entwurf", "abgebrochen", "offen"].includes(e.status))
          return n({ error: "Auftrag ist bereits vergeben" }, 400);
        if (!e.bid_deadline) return n({ error: "Bitte eine Angebotsfrist setzen" }, 400);
        if (!e.quals_confirmed)
          return n(
            {
              error:
                "Bitte Nachweise, Gewerke und Empf\xE4nger pr\xFCfen und best\xE4tigen (Admin-Freigabe der Ausschreibung).",
            },
            400,
          );
        await i
          .from(
            "charge_market_jo\
bs",
          )
          .update({ status: "offen", published_at: e.published_at || new Date().toISOString() })
          .eq("id", e.id);
        let r = 0,
          t = 0;
        const g = (e.invite || []).filter((c) => c.selected),
          d = `${q}\
/auftraege/#${y(e.job_no)}`;
        if (e.status !== "offen" && g.length)
          for (const c of g)
            if (c.type === "provider") {
              const { data: _ } = await i
                .from("charge_market_providers")
                .select("*")
                .eq("id", c.id)
                .eq("is_sim", !!e.is_sim)
                .maybeSingle();
              if (!_ || !F(_, e).ok || (await linkOf(CUR_T, _.id))?.status === "gesperrt") continue;
              (await D(
                _.email,
                `Neuer Auftrag: ${e.title} (${e.location_public || ""})`,
                `Ein \
neuer Auftrag passt zu Ihrem Betrieb:<br><br><b>${y(e.title)}</b><br>${y(e.location_public || "")} \xB7 ${y((e.target_cats || []).map((f) => C[f]).join(", "))}<br>Angeb\
otsfrist: <b>${ie(e.bid_deadline)}</b><br><br><a href="${d}">Auftrag ansehen und Angebot abgeben ›</a>`,
              )) && r++;
            } else
              c.email &&
                (await D(
                  c.email,
                  `Einladung zur \
Ausschreibung: ${e.title}`,
                  `Guten Tag${c.name ? " " + y(c.name) : ""},<br><br>wir haben einen Auftrag ausgeschrieben, der zu Ihrem Betrieb passt:<br><b>${y(e.title)}<\
/b> \xB7 ${y(e.location_public || "")}<br>Angebotsfrist: <b>${ie(e.bid_deadline)}</b><br><br>Angebote k\xF6nnen gepr\xFCfte Fachbetriebe \xFCber unsere Auftragsb\xF6rse abgeb\
en. Die Registrierung ist kostenlos:<br><a href="${d}">Auftrag ansehen und registrieren ›</a>`,
                )) &&
                t++;
        else if (e.status !== "offen") {
          const { data: c } = await i
            .from("charge_market_providers")
            .select("*")
            .eq("status", "geprueft")
            .eq("is_sim", !!e.is_sim)
            .limit(300);
          for (const _ of c || []) {
            const f = (e.target_cats || []).length ? e.target_cats : e.category ? [e.category] : [];
            if (
              !(f.length && (_.categories || []).length && !(_.categories || []).some((E) => f.includes(E))) &&
              F(_, e).ok &&
              (await mayReach(e, _)) &&
              ((await D(
                _.email,
                `Neuer Auftrag: ${e.title} (${e.location_public || ""})`,
                `Ein neuer Auftrag passt zu Ihrem Betrieb:<br><br><b>${y(e.title)}</b><br>${y(e.location_public || "")} \xB7 ${y(
                  C[e.category] || "",
                )}<br>Angebotsfrist: <b>${ie(e.bid_deadline)}</b><br><br><a href="${q}/auftraege/#${y(e.job_no)}">Auftrag ansehen und Angebot abgeben ›</a>`,
              )) && r++,
              r >= 100)
            )
              break;
          }
        }
        return n({ ok: !0, notified: r, invited: t });
      }
      if (b === "m_cancel") {
        const { data: e } = await (
          j
            ? i.from("charge_market_jobs").select("id,job_no,title,status").eq("is_sim", !0)
            : i.from("charge_market_jobs").select("id,job_no,title,status")
        )
          .eq("id", h(l.id, 40))
          .maybeSingle();
        if (!e || e.status === "vergeben" || e.status === "erledigt") return n({ error: "Nicht m\xF6glich" }, 400);
        await i.from("charge_market_jobs").update({ status: "abgebrochen" }).eq("id", e.id);
        const { data: r } = await i
          .from("charge_market_bids")
          .select("provider_id")
          .eq("job_id", e.id)
          .eq("status", "abgegeben");
        for (const t of r || []) {
          const { data: g } = await (
            j
              ? i.from("charge_market_providers").select("email").eq("is_sim", !0)
              : i.from("charge_market_providers").select("email")
          )
            .eq("id", t.provider_id)
            .maybeSingle();
          await D(
            g?.email,
            `Auftrag zur\xFCckgezogen: ${e.title}`,
            `De\
r Auftrag <b>${y(e.job_no)} – ${y(e.title)}</b> wurde zur\xFCckgezogen. Danke f\xFCr Ihr Angebot!`,
          );
        }
        return n({ ok: !0 });
      }
      if (b === "m_award") {
        const { data: e } = await i.from("charge_market_bids").select("*").eq("id", h(l.bid, 40)).maybeSingle();
        if (!e || e.status !== "abgegeben") return n({ error: "Angebot nicht verf\xFCgbar" }, 400);
        const { data: r } = await (
          j ? i.from("charge_market_jobs").select("*").eq("is_sim", !0) : i.from("charge_market_jobs").select("*")
        )
          .eq("id", e.job_id)
          .maybeSingle();
        if (!r || r.status !== "offen") return n({ error: "Auftrag ist nicht offen" }, 400);
        const { data: t } = await (
          j
            ? i.from("charge_market_providers").select("*").eq("is_sim", !0)
            : i
                .from(
                  "charge_marke\
t_providers",
                )
                .select("*")
        )
          .eq("id", e.provider_id)
          .maybeSingle();
        if (!t) return n({ error: "Betrieb nicht gefunden" }, 404);
        const g = F(t, r);
        if (!g.ok && !l.force)
          return n({ error: "Betrieb erf\xFCllt die Voraussetzungen nicht: " + g.why.join(" \xB7 "), why: g.why }, 400);
        const { data: d } = r.station_id
            ? await i
                .from("charge_stations")
                .select(
                  "\
id,project_id,name,address",
                )
                .eq("id", r.station_id)
                .maybeSingle()
            : { data: null },
          c =
            { folierung: "dienstleister", it: "technik" }[r.category || ""] ||
            r.category ||
            (t.categories || [])[0] ||
            "dienstleister";
        // Kontakt und Service-Zugang gehören dem Mandanten: bei hc am Betrieb, sonst in charge_tenant_providers
        const tl = isPlatform ? null : await linkOf(CUR_T, t.id);
        let _ = null,
          f = isPlatform ? t.contact_id : tl?.contact_id || null;
        const { data: E } = await i
          .from("charge_customers")
          .select("id,rates,terms,categories,category")
          .eq("kind", "company")
          .ilike("company", t.company)
          .limit(1);
        if (E?.[0]) _ = E[0].id;
        else {
          const { data: $ } = await i
            .from("charge_customers")
            .insert({
              company: t.company,
              kind: "company",
              category: c,
              email: t.email,
              phone: t.phone,
              address: [t.street, [t.zip, t.city].filter(Boolean).join(" ")].filter(Boolean).join(", ") || null,
              website: t.website,
              tags: ["Auftragsb\xF6rse"],
              source: "manual",
              notes: "Aus der Auftragsb\xF6rse \xFCbernommen",
            })
            .select("id")
            .single();
          _ = $?.id || null;
        }
        if (!f) {
          const { data: $ } = await i
            .from("charge_customers")
            .insert({
              name: t.contact_name || t.company,
              company: t.company,
              kind: "person",
              category: c,
              parent_id: _,
              email: t.email,
              phone: t.phone,
              tags: ["Auftragsb\xF6rse"],
              source: "manual",
            })
            .select("id")
            .single();
          f = $?.id || null;
        }
        if (_) {
          const { data: $ } = await i.from("charge_customers").select("rates,terms,tags").eq("id", _).maybeSingle(),
            M = { tags: [...new Set([...($?.tags || []), "Auftragsb\xF6rse"])] };
          e.price_type === "stunde" && (M.rates = { ...($?.rates || {}), hourly: +e.price }),
            (M.terms = {
              ...($?.terms || {}),
              note: [
                $?.terms?.note,
                `${r.job_no}:\
 ${e.price_type === "stunde" ? N(+e.price) + "/h" : "Pauschal " + N(+e.price)}`,
              ]
                .filter(Boolean)
                .join(" \xB7 ")
                .slice(0, 500),
            }),
            await i.from("charge_customers").update(M).eq("id", _);
        }
        let I = null,
          z = isPlatform ? t.staff_id : tl?.staff_id || null;
        const { data: L } = z
          ? await i.from("charge_field_staff").select("id,stations,active").eq("id", z).maybeSingle()
          : { data: null };
        if (L) {
          const $ =
            r.station_id && (L.stations || []).length
              ? [...new Set([...(L.stations || []), r.station_id])]
              : L.stations;
          await i.from("charge_field_staff").update({ stations: $, active: !0 }).eq("id", L.id);
        } else {
          const $ = await xe();
          I = $.pin;
          const { data: M, error: ce } = await i
            .from("charge_field_staff")
            .insert({
              name: t.contact_name || t.company,
              company: t.company,
              email: t.email,
              phone: t.phone,
              role: c,
              active: !0,
              stations: r.station_id ? [r.station_id] : ["__ohne_standort__"],
              pin_hash: $.pin_hash,
              pin_hint: $.pin_hint,
              contact_id: f,
            })
            .select("id")
            .single();
          if (ce) throw new Error(ce.message);
          z = M.id;
        }
        isPlatform
          ? await i.from("charge_market_providers").update({ contact_id: f, staff_id: z }).eq("id", t.id)
          : await i.from("charge_tenant_providers").upsert(
              {
                provider_id: t.id,
                status: tl?.status || "freigegeben",
                contact_id: f,
                staff_id: z,
                updated_at: new Date().toISOString(),
              },
              { onConflict: "tenant_id,provider_id" },
            );
        const P = ($) => [...new Set([...($ || []), t.company])];
        if (r.source_type === "stoerung" && r.source_ref) {
          const { data: $ } = await i
            .from("charge_support_incidents")
            .select("id,field_companies,notes")
            .eq("ticket_no", r.source_ref)
            .maybeSingle();
          $ &&
            (await i
              .from("charge_support_incidents")
              .update({
                field_companies: P($.field_companies),
                notes: [
                  ...($.notes || []),
                  {
                    at: new Date().toISOString(),
                    text: `\xDCber Auftragsb\xF6rse vergeben an ${t.company} (${r.job_no})`,
                    status: null,
                    by: "Auftragsb\xF6rse",
                  },
                ].slice(-200),
              })
              .eq("id", $.id));
        }
        if (r.source_type === "mangel" && r.source_ref) {
          const { data: $ } = await i
            .from("charge_field_defects")
            .select("id,field_companies,notes,status")
            .eq("id", r.source_ref)
            .maybeSingle();
          $ &&
            (await i
              .from("charge_field_defects")
              .update({
                field_companies: P($.field_companies),
                status: $.status === "offen" ? "in_arbeit" : $.status,
                notes: [
                  ...($.notes || []),
                  {
                    at: new Date().toISOString(),
                    text: `\xDCber Auftragsb\xF6rse vergeben an ${t.company} (${r.job_no})`,
                    status: null,
                    by: "Auftragsb\xF6rse",
                  },
                ].slice(-100),
              })
              .eq("id", $.id));
        }
        if (
          r.source_type ===
            "check\
liste" &&
          r.source_ref
        ) {
          const { data: $ } = await i
            .from("charge_checklists")
            .select("id,assign_companies,roles")
            .eq("id", r.source_ref)
            .maybeSingle();
          $ &&
            (await i
              .from(
                "c\
harge_checklists",
              )
              .update({ assign_companies: P($.assign_companies), roles: [...new Set([...($.roles || []), c])] })
              .eq("id", $.id));
        }
        const K = r.exec_at
          ? String(r.exec_at).slice(0, 10)
          : e.earliest_date || r.desired_from || new Date(Date.now() + 3 * we).toISOString().slice(0, 10);
        await i.from("charge_field_appointments").insert({
          title: `${r.job_no} \
\xB7 ${r.title}`.slice(0, 160),
          kind: Xe[r.source_type] || "sonstiges",
          starts_at: r.exec_at ? new Date(r.exec_at).toISOString() : new Date(K + "T08:00:00+01:00").toISOString(),
          all_day: !r.exec_at,
          station_id: r.station_id,
          assign_companies: [t.company],
          contact_id: f,
          checklist_id: r.source_type === "checkliste" ? r.source_ref : null,
          note: `Vergeben \
\xFCber Auftragsb\xF6rse an ${t.company} \xB7 ${e.price_type === "stunde" ? N(+e.price) + "/h" : "Pauschal " + N(+e.price)}${e.note ? " \xB7 " + e.note : ""}`.slice(
            0,
            2e3,
          ),
        }),
          await i
            .from("charge_market_bids")
            .update({ status: "angenommen", updated_at: new Date().toISOString() })
            .eq("id", e.id);
        const { data: Q } = await i
          .from("charge_market_bids")
          .select("id,provider_id")
          .eq("job_id", r.id)
          .eq("status", "abgegeben");
        await i
          .from("charge_market_bids")
          .update({ status: "abgelehnt", updated_at: new Date().toISOString() })
          .eq("job_id", r.id)
          .eq("status", "abgegeben"),
          await i
            .from("charge_market_jobs")
            .update({ status: "vergeben", awarded_bid: e.id, awarded_at: new Date().toISOString() })
            .eq("id", r.id);
        const O = d ? `${q}/service/#${encodeURIComponent(d.project_id || d.id)}` : `${q}/service/`;
        await D(
          t.email,
          `✅ Zuschlag: ${r.job_no} – ${r.title}`,
          `Gl\xFCckwunsch – Sie haben den Zuschlag erhalten!<br><br><b>${y(r.title)}</b> (${y(r.job_no)})<br>Vereinbart: <b>${
            e.price_type === "stunde"
              ? N(+e.price) +
                " p\
ro Stunde"
              : "Pauschal " + N(+e.price)
          }</b><br>
          Standort: <b>${y(d ? (d.project_id || d.id) + (d.address ? " – " + d.address : "") : r.location_public || "")}</b><br>${
            r.exec_at ? `Ausf\xFChrungstermin: <b>${Ue(r.exec_at)}</b>` : `Termin ab: ${ie(K)}`
          }<br><br>
          Service-Zugang: <a href="${O}">${O}</a><br>${
            I
              ? `Ihre pers\xF6nliche PIN: <b style="font-size:18px;letter-spacing:2px">${I}</b><br>Bitte vertraulich be\
handeln.`
              : `Melden Sie sich mit Ihrer bekannten PIN an – der Standort ist freigeschaltet. PIN nicht mehr zur Hand? In der Auftragsb\xF6rse unter <a href="${q}\
/auftraege/">Meine Angebote</a> erzeugen Sie jederzeit eine neue.`
          }<br><br>
          Vor Ort: Checkliste im Service-Zugang starten – Arbeitszeit, Fotos und Protokoll werden dort erfasst.`,
        );
        for (const $ of Q || []) {
          const { data: M } = await (
            j
              ? i.from("charge_market_providers").select("email").eq("is_sim", !0)
              : i.from("charge_market_providers").select("email")
          )
            .eq("id", $.provider_id)
            .maybeSingle();
          await D(
            M?.email,
            `Auftrag vergeben: ${r.title}`,
            `Der Auftrag <b>${y(r.job_no)} – ${y(r.title)}</b> wurde an einen anderen Betrieb vergeben. Danke f\xFCr Ihr Angebot –\
 wir freuen uns auf die n\xE4chste Ausschreibung!`,
          );
        }
        return n({ ok: !0, pin: I, contact_id: f, company_id: _, staff_id: z });
      }
      if (b === "m_change" || b === "m_change_withdraw" || b === "m_co_decide") {
        if (b === "m_change") {
          const { data: _ } = await (
            j ? i.from("charge_market_jobs").select("*").eq("is_sim", !0) : i.from("charge_market_jobs").select("*")
          )
            .eq(
              "i\
d",
              h(l.id, 40),
            )
            .maybeSingle();
          if (!_ || _.status !== "vergeben")
            return n({ error: "\xC4nderungen \xFCber diesen Weg nur bei vergebenen Auftr\xE4gen" }, 400);
          const { data: f } = await i
            .from("charge_market_changes")
            .select("change_no")
            .eq("job_id", _.id)
            .eq("kind", "aenderung")
            .eq("status", "offen")
            .limit(1);
          if ((f || []).length)
            return n(
              {
                error: `\xC4nde\
rung ${f[0].change_no} wartet noch auf Best\xE4tigung – bitte abwarten oder zur\xFCckziehen.`,
              },
              400,
            );
          const { data: E } = await i.from("charge_market_bids").select("*").eq("id", _.awarded_bid).maybeSingle();
          if (!E) return n({ error: "Zuschlag nicht gefunden" }, 400);
          const I = {};
          for (const M of Object.keys(ue))
            if (l.changes && M in l.changes) {
              const ce = He(M, l.changes[M]),
                Ke = M === "exec_at" ? $e(_[M]) : _[M];
              (ce ?? null) !== (Ke ?? null) && (I[M] = { from: _[M] ?? null, to: ce });
            }
          const z = h(l.note, 2e3),
            L = G(l.amount, -1e7, 1e7),
            P = Number.isInteger(+l.time_days) ? Math.max(-365, Math.min(365, +l.time_days)) : null;
          if (!Object.keys(I).length && !L && !P) return n({ error: "Keine \xC4nderung erkannt" }, 400);
          if (!z) return n({ error: "Bitte die \xC4nderung kurz begr\xFCnden" }, 400);
          const K = {
              is_sim: !!_.is_sim,
              change_no: Ie("aenderung"),
              job_id: _.id,
              bid_id: E.id,
              provider_id: E.provider_id,
              kind: "aenderung",
              title: h(l.title, 160) || "\xC4nderung durch Auftraggeber",
              description: z,
              changes: I,
              amount: L,
              time_days: P,
              needs_approval: !0,
              status: "offen",
              created_by: "Disposition",
            },
            { data: Q, error: O } = await i.from("charge_market_changes").insert(K).select("*").single();
          if (O) throw new Error(O.message);
          const { data: $ } = await i
            .from("charge_market_providers")
            .select("email,company")
            .eq("id", E.provider_id)
            .maybeSingle();
          return (
            await D(
              $?.email,
              `✏️ \xC4nderung zu ${_.job_no} – \
bitte best\xE4tigen`,
              `Zum beauftragten Auftrag <b>${y(_.job_no)} – ${y(_.title)}</b> gibt es eine \xC4nderung (<b>${y(Q.change_no)}</b>):<br><br>${De(I)}
            ${L ? `<p>Verg\xFCtung: <b>${L > 0 ? "+" : ""}${N(L)}</b></p>` : ""}${P ? `<p>Ausf\xFChrungszeit: <b>${P > 0 ? "+" : ""}${P} Tag(e)</b></p>` : ""}<p><b>Begr\xFCndung:</b> ${y(
              z,
            )}</p>
            <p>Bis zu Ihrer Best\xE4tigung gilt die bisherige Fassung. Bitte best\xE4tigen oder ablehnen unter <a href="${q}/auftraege/#meine">Meine Angebote</a\
>. Entstehen Ihnen durch die \xC4nderung Mehrkosten, melden Sie diese dort bitte <b>vor der Ausf\xFChrung</b> als Nachtrag an.</p>`,
            ),
            n({ ok: !0, change: oe(Q) })
          );
        }
        const { data: e } = await i.from("charge_market_changes").select("*").eq("id", h(l.id, 40)).maybeSingle();
        if (!e || (j && !e.is_sim)) return n({ error: "Nicht gefunden" }, 404);
        const { data: r } = await i
            .from("charge_market_jobs")
            .select("id,job_no,title")
            .eq("id", e.job_id)
            .maybeSingle(),
          { data: t } = await i
            .from("charge_market_providers")
            .select("email,company")
            .eq("id", e.provider_id)
            .maybeSingle();
        if (b === "m_change_withdraw")
          return e.kind !== "aenderung" || e.status !== "offen"
            ? n({ error: "Nicht mehr offen" }, 400)
            : (await i
                .from(
                  "ch\
arge_market_changes",
                )
                .update({ status: "zurueckgezogen", decided_at: new Date().toISOString(), decided_by: "Disposition" })
                .eq("id", e.id),
              await D(
                t?.email,
                `\xC4nderung ${e.change_no} zur\xFCckgezogen`,
                `Die \xC4nderung <b>${y(e.change_no)}</b> zu ${y(r?.job_no)} – ${y(r?.title)} wurde zur\xFCckgezogen. Es gilt weiterhin die bishe\
rige Fassung.`,
              ),
              n({ ok: !0 }));
        if (e.kind !== "nachtrag" || !["angemeldet", "freigegeben"].includes(e.status))
          return n({ error: "Nachtrag ist bereits entschieden" }, 400);
        const g = !!l.approve,
          d = h(l.note, 1e3),
          c = g ? (G(l.amount, -1e7, 1e7) ?? e.amount) : null;
        return !g && !d
          ? n({ error: "Bitte die Ablehnung begr\xFCnden" }, 400)
          : (await i
              .from(
                "charge_market_chan\
ges",
              )
              .update({
                status: g ? "freigegeben" : "abgelehnt",
                approved_amount: c,
                decision_note: d,
                decided_at: new Date().toISOString(),
                decided_by: "Disposition",
              })
              .eq("id", e.id),
            await D(
              t?.email,
              g ? `✅ Nachtrag ${e.change_no} freigegeben` : `Nachtrag ${e.change_no} abgelehnt`,
              g
                ? `Ihr Nachtrag <b>${y(e.change_no)} – ${y(e.title)}</b\
> zu ${y(r?.job_no)} wurde freigegeben${c != null ? ` \xFCber <b>${N(+c)}</b>${+c != +e.amount ? ` (angemeldet: ${N(+e.amount)})` : ""}` : ""}. Sie k\xF6nnen die Leistung ausf\
\xFChren.${d ? `<p>Hinweis: ${y(d)}</p>` : ""}`
                : `Ihr Nachtrag <b>${y(e.change_no)} – ${y(e.title)}</b> zu ${y(r?.job_no)} wurde abgelehnt. Bitte f\xFChren Sie die\
 Leistung <b>nicht</b> aus.<p>Begr\xFCndung: ${y(d)}</p>`,
            ),
            n({ ok: !0 }));
      }
      if (b === "m_done") {
        const { data: e } = await (
          j
            ? i
                .from("charge_market_jobs")
                .select(
                  "id,awarded_bi\
d,status",
                )
                .eq("is_sim", !0)
            : i.from("charge_market_jobs").select("id,awarded_bid,status")
        )
          .eq("id", h(l.id, 40))
          .maybeSingle();
        if (!e || e.status !== "vergeben") return n({ error: "Nur vergebene Auftr\xE4ge" }, 400);
        const { count: r } = await i
          .from("charge_market_changes")
          .select("id", { count: "exact", head: !0 })
          .eq("job_id", e.id)
          .in("status", ["offen", "angemeldet"]);
        if (r && !l.force)
          return n(
            {
              error: `Es gibt noch ${r} offene \xC4nderung(en)/Nachtr\xE4ge – bitte zuerst entscheiden.`,
              open_changes: r,
            },
            400,
          );
        const { data: t } = await i
            .from("charge_market_bids")
            .select("provider_id")
            .eq("id", e.awarded_bid)
            .maybeSingle(),
          g = l.rating || {},
          d = (c) => (Number.isInteger(+c) && +c >= 1 && +c <= 5 ? +c : null);
        return (
          t &&
            (d(g.quality) || d(g.punctuality) || d(g.communication)) &&
            (await i
              .from("charge_market_ratings")
              .upsert(
                {
                  job_id: e.id,
                  provider_id: t.provider_id,
                  quality: d(g.quality) || 3,
                  punctuality: d(g.punctuality) || 3,
                  communication: d(g.communication) || 3,
                  comment: h(g.comment, 1e3),
                },
                { onConflict: "job_id" },
              )),
          await i
            .from(
              "charg\
e_market_jobs",
            )
            .update({ status: "erledigt", done_at: new Date().toISOString() })
            .eq("id", e.id),
          n({ ok: !0 })
        );
      }
      if (b === "m_providers") {
        let e = i
          .from(
            "charge_market_provider\
s",
          )
          .select(
            "id,company,contact_name,email,phone,city,zip,categories,status,crefo_no,crefo_index,crefo_checked_at,certs,created_at,verified_at,last_login_at,cont\
act_id",
          )
          .order("created_at", { ascending: !1 })
          .limit(500);
        ["neu", "geprueft", "gesperrt"].includes(l.status) && (e = e.eq("status", l.status)),
          j ? (e = e.eq("is_sim", !0)) : l.sim_show || (e = e.eq("is_sim", !1));
        const { data: r0 } = await e,
          r = [];
        for (const d of r0 || []) if (await provVisible(d)) r.push(d);
        const t = await m(r.map((d) => d.id)),
          { data: g } = await i.from("charge_market_bids").select("provider_id,status").limit(1e4),
          { data: lk } = await i.from("charge_tenant_providers").select("provider_id,status,note");
        return n({
          tenant: CUR_T,
          platform: isPlatform,
          market_mode: (await tenantInfo(CUR_T))?.market_mode || "intern",
          providers: r.map((d) => ({
            ...d,
            link: (lk || []).find((x) => x.provider_id === d.id) || null,
            rating: t[d.id] || null,
            eligible: F(d),
            bids: (g || []).filter((c) => c.provider_id === d.id).length,
            won: (g || []).filter((c) => c.provider_id === d.id && c.status === "angenommen").length,
          })),
          certs: Y,
          cats: C,
          crefo_max: H,
          crefo_age: V,
        });
      }
      if (b === "m_provider") {
        const { data: e } = await (
          j
            ? i.from("charge_market_providers").select("*").eq("is_sim", !0)
            : i.from("charge_market_providers").select("*")
        )
          .eq("id", h(l.id, 40))
          .maybeSingle();
        if (!e || !(await provVisible(e))) return n({ error: "Nicht gefunden" }, 404);
        const r = [];
        for (const c of e.certs || []) r.push({ ...c, url: c.path ? await a(c.path) : null });
        const { data: t } = await i
            .from("charge_market_bids")
            .select("id,job_id,price,price_type,status,created_at")
            .eq("provider_id", e.id)
            .order("created_at", { ascending: !1 })
            .limit(50),
          { pw_hash: g, ...d } = e;
        return n({
          provider: { ...d, certs: r, eligible: F(e), link: await linkOf(CUR_T, e.id) },
          bids: t || [],
          rating: (await m([e.id]))[e.id] || null,
        });
      }
      if (b === "m_provider_link") {
        // Beziehung des eigenen Mandanten zu einem Betrieb: freigegeben / favorit / gesperrt / entfernen
        // per id (sichtbarer Betrieb) oder per E-Mail (eigener, bekannter Betrieb)
        const em = (h(l.email, 200) || "").toLowerCase(),
          { data: e } = em
            ? await i.from("charge_market_providers").select("id,status,is_sim").eq("email", em).maybeSingle()
            : ve.test(String(l.id))
              ? await i.from("charge_market_providers").select("id,status,is_sim").eq("id", l.id).maybeSingle()
              : { data: null };
        if (!e || !!e.is_sim !== j || (!em && !(await provVisible(e)))) return n({ error: "Betrieb nicht gefunden" }, 404);
        const pid = e.id;
        const st = String(l.status || "");
        if (st === "entfernen") {
          const old = await linkOf(CUR_T, pid);
          if (old && (old.staff_id || old.contact_id)) {
            // Verknüpfungen zu Kontakt/Service-Zugang behalten, nur die Freigabe zurücknehmen
            await i.from("charge_tenant_providers").update({ status: "freigegeben", note: null, updated_at: new Date().toISOString() }).eq("provider_id", pid);
          } else await i.from("charge_tenant_providers").delete().eq("provider_id", pid);
          return n({ ok: !0 });
        }
        if (!["freigegeben", "favorit", "gesperrt"].includes(st)) return n({ error: "Ung\xFCltiger Status" }, 400);
        const { error: g } = await i
          .from("charge_tenant_providers")
          .upsert({ provider_id: pid, status: st, note: h(l.note, 500), updated_at: new Date().toISOString() }, { onConflict: "tenant_id,provider_id" });
        if (g) throw new Error(g.message);
        return n({ ok: !0 });
      }
      if (b === "m_provider_set") {
        // Prüfung und Freigabe der Betriebe ist Sache der Plattform
        if (!isPlatform) return n({ error: "Nur die Plattform pr\xFCft und gibt Betriebe frei" }, 403);
        const { data: e } = await (
          j
            ? i.from("charge_market_providers").select("*").eq("is_sim", !0)
            : i
                .from(
                  "charge_market_provid\
ers",
                )
                .select("*")
        )
          .eq("id", h(l.id, 40))
          .maybeSingle();
        if (!e) return n({ error: "Nicht gefunden" }, 404);
        const r = l.provider || {},
          t = {};
        if (
          (["neu", "geprueft", "gesperrt"].includes(r.status) &&
            ((t.status = r.status),
            r.status === "geprueft" && e.status !== "geprueft" && (t.verified_at = new Date().toISOString())),
          "status_note" in r && (t.status_note = h(r.status_note, 500)),
          "crefo_no" in r && (t.crefo_no = h(r.crefo_no, 20)),
          "crefo_index" in r)
        ) {
          const d = r.crefo_index === "" || r.crefo_index == null ? null : Math.round(+r.crefo_index);
          if (d != null && (d < 100 || d > 600)) return n({ error: "Bonit\xE4tsindex 100–600" }, 400);
          t.crefo_index = d;
        }
        "crefo_checked_at" in r && (t.crefo_checked_at = J(r.crefo_checked_at)),
          Array.isArray(r.certs) &&
            (t.certs = (e.certs || [])
              .map((d) => {
                const c = r.certs.find((_) => _.id === d.id);
                return c
                  ? {
                      ...d,
                      verified: !!c.verified,
                      valid_until: J(c.valid_until) ?? d.valid_until,
                      type: re(c.type) ? c.type : d.type,
                      label: re(c.type) ? te(c.type) : d.label,
                    }
                  : d;
              })
              .filter((d) => !r.certs.find((c) => c.id === d.id)?.remove)),
          Array.isArray(r.categories) && (t.categories = r.categories.filter((d) => C[d]));
        const { error: g } = await i.from("charge_market_providers").update(t).eq("id", e.id);
        if (g) throw new Error(g.message);
        return (
          t.status === "geprueft" &&
            e.status !== "geprueft" &&
            (await D(
              e.email,
              "✅ Ihr Betrieb ist freigegeben",
              `Ihr Betrieb <b>${y(e.company)}</b> ist f\xFCr die HAPPY CHARGING Auftragsb\xF6rse freigegeb\
en. Sie k\xF6nnen jetzt Angebote abgeben:<br><a href="${q}/auftraege/">${q}/auftraege/</a>`,
            )),
          t.status === "gesperrt" &&
            e.status !== "gesperrt" &&
            (await D(
              e.email,
              "Ihr \
Zugang zur Auftragsb\xF6rse",
              `Ihr Zugang f\xFCr <b>${y(e.company)}</b> wurde gesperrt.${t.status_note ? "<br>Hinweis: " + y(t.status_note) : ""}`,
            )),
          n({ ok: !0 })
        );
      }
      return n({ error: "Unbekannte Aktion" }, 400);
    }
    const S = await he("charge-market-v1", l.token);
    if (!S) return n({ error: "Bitte anmelden", relogin: !0 }, 401);
    const { data: u } = await i.from("charge_market_providers").select("*").eq("id", S.p).maybeSingle();
    if (!u || u.status === "gesperrt") return n({ error: "Zugang gesperrt", relogin: !0 }, 401);
    u.is_sim && (j = !0);
    await preloadLinks(u.id);
    // Eigenes Angebot vorhanden? (dann bleibt der Auftrag auch ohne Sichtbarkeit erreichbar)
    const myBid = async (jid) =>
      !!(await iRaw.from("charge_market_bids").select("id").eq("job_id", jid).eq("provider_id", u.id).limit(1)).data?.length;
    const R = () => {
      const { pw_hash: a, staff_id: m, contact_id: p, ...v } = u;
      return {
        ...v,
        has_service: !!m,
        certs: (u.certs || []).map(({ path: k, ...e }) => e),
        eligible: F(u),
        crefo_max: H,
      };
    };
    if (b === "me") return n({ me: R(), certs: Y, cats: C, brands: ee, software: W });
    if (b === "profile_save") {
      const a = l.provider || {},
        m = {
          contact_name: h(a.contact_name, 120),
          phone: h(a.phone, 60),
          street: h(a.street, 160),
          zip: h(a.zip, 10),
          city: h(a.city, 80),
          website: h(a.website, 200),
          about: h(a.about, 1500),
          radius_km: G(a.radius_km, 0, 2e3),
          categories: (Array.isArray(a.categories) ? a.categories : []).filter((p) => C[p]).slice(0, 10),
        };
      if ((h(a.crefo_no, 20) && !u.crefo_index && (m.crefo_no = h(a.crefo_no, 20)), a.password)) {
        if (String(a.password).length < 10) return n({ error: "Passwort: mindestens 10 Zeichen" }, 400);
        m.pw_hash = await Te(String(a.password));
      }
      return await i.from("charge_market_providers").update(m).eq("id", u.id), n({ ok: !0 });
    }
    if (b === "doc_upload") {
      const a = await s(u.id, l.certs, u.certs || []);
      return (
        await i.from("charge_market_providers").update({ certs: a }).eq("id", u.id),
        await D(
          B("NOTIFY_EMAIL"),
          `\u{1F4CE} Neuer Nachweis: ${u.company}`,
          `${y(u.company)} hat Nachweise hochgeladen – bitte unter Auftragsb\xF6rse › Betriebe pr\xFCfe\
n.`,
        ),
        n({ ok: !0, certs: a.map(({ path: m, ...p }) => p) })
      );
    }
    if (b === "job") {
      const { data: a } = await i
        .from("charge_market_jobs")
        .select("*")
        .or(
          `id.eq.${
            ve.test(String(l.id)) ? l.id : "00000000-0000-0000-0000-000000000000"
          },job_no.eq.${String(l.id || "").replace(/[^A-Z0-9-]/gi, "")}`,
        )
        .maybeSingle();
      if (
        !a ||
        !["offen", "vergeben", "erledigt"].includes(a.status) ||
        !!a.is_sim != !!u.is_sim ||
        !((await visibleTo(a, u)) || (await myBid(a.id)))
      )
        return n({ error: "Auftrag nicht gefunden" }, 404);
      CUR_T = a.tenant_id || PLATFORM;
      const m = F(u, a),
        { data: p } = await i
          .from("charge_market_bids")
          .select("*")
          .eq(
            "job_\
id",
            a.id,
          )
          .eq("provider_id", u.id)
          .maybeSingle(),
        v = p?.status === "angenommen";
      let k = null;
      if (v && a.station_id) {
        const { data: r } = await i
          .from("charge_stations")
          .select(
            "i\
d,project_id,name,address",
          )
          .eq("id", a.station_id)
          .maybeSingle();
        k = r
          ? {
              project_id: r.project_id || r.id,
              address: r.address,
              service_url: `${q}/service/#${encodeURIComponent(r.project_id || r.id)}`,
            }
          : null;
      }
      const { data: e } = v
        ? await i
            .from("charge_market_changes")
            .select("*")
            .eq("job_id", a.id)
            .eq("provider_id", u.id)
            .order("created_at", { ascending: !1 })
        : { data: [] };
      return n({
        job: { ...ge(a, !0), status: a.status, fav: (u.favorites || []).includes(a.id) },
        eligible: m,
        my_bid: p || null,
        site: k,
        ...(v ? { changes: (e || []).map(oe), co: pe(p, e || []), co_basis: X } : {}),
      });
    }
    if (b === "bid" || b === "withdraw") {
      const { data: a } = await i.from("charge_market_jobs").select("*").eq("id", h(l.job_id, 40)).maybeSingle();
      if (
        !a ||
        a.status !== "offen" ||
        (a.bid_deadline && Date.parse(a.bid_deadline) < Date.now()) ||
        !!a.is_sim != !!u.is_sim ||
        !(b === "withdraw" ? await myBid(a.id) : await visibleTo(a, u))
      )
        return n(
          {
            error:
              "Angebotsfrist abgelaufen oder Auftrag nicht m\
ehr offen",
          },
          400,
        );
      CUR_T = a.tenant_id || PLATFORM;
      if (b === "withdraw")
        return (
          await i
            .from("charge_market_bids")
            .update({ status: "zurueckgezogen", updated_at: new Date().toISOString() })
            .eq("job_id", a.id)
            .eq("provider_id", u.id)
            .eq("status", "abgegeben"),
          n({ ok: !0 })
        );
      const m = F(u, a);
      if (!m.ok) return n({ error: "Angebot nicht m\xF6glich: " + m.why.join(" \xB7 "), why: m.why }, 403);
      if (ne(`bid:${u.id}`, 60)) return n({ error: "Zu viele Angebote" }, 429);
      const p = l.bid || {},
        v = G(p.price, 1, 1e7);
      if (!v) return n({ error: "Bitte einen Preis angeben" }, 400);
      const k = {
          job_id: a.id,
          provider_id: u.id,
          price: v,
          price_type: p.price_type === "stunde" ? "stunde" : "fix",
          hours_est: G(p.hours_est, 0, 1e4),
          earliest_date: J(p.earliest_date),
          note: h(p.note, 2e3),
          status: "abgegeben",
          updated_at: new Date().toISOString(),
        },
        { error: e } = await i.from("charge_market_bids").upsert(k, { onConflict: "job_id,provider_id" });
      if (e) throw new Error(e.message);
      return (
        await D(
          B("NOTIFY_EMAIL"),
          `\u{1F4B6} Neues Angebot: ${a.job_no} \xB7 ${u.company}`,
          `<b>${y(u.company)}</b> bietet f\xFCr <b>${y(
            a.title,
          )}</b>: ${k.price_type === "stunde" ? N(v) + "/h" + (k.hours_est ? " (ca. " + k.hours_est + " h)" : "") : N(v) + " pauschal"}${
            k.earliest_date ? " \xB7 ab " + ie(k.earliest_date) : ""
          }.`,
        ),
        n({ ok: !0 })
      );
    }
    if (b === "service_pin") {
      // Service-Zugänge des Betriebs bei allen Mandanten (hc: am Betrieb, sonst je Verknüpfung)
      const ids = [u.staff_id, ...[...LINKS.values()].filter((x) => x.provider_id === u.id).map((x) => x.staff_id)].filter(Boolean),
        { data: a } = await i
          .from("charge_market_bids")
          .select("id")
          .eq("provider_id", u.id)
          .eq("status", "angenommen")
          .limit(1);
      if (!ids.length || !(a || []).length)
        return n({ error: "Eine Service-PIN gibt es nach dem ersten Zuschlag." }, 400);
      if (ne(`pin:${u.id}`, 5))
        return n({ error: "Zu viele PIN-Anfragen – bitte sp\xE4ter erneut." }, 429);
      const { data: m } = await iRaw.from("charge_field_staff").select("id,active,tenant_id").in("id", ids);
      if (!(m || []).length) return n({ error: "Service-Zugang nicht gefunden – bitte Kontakt aufnehmen." }, 404);
      const p = await xe();
      for (const st of m) {
        await iRaw
          .from("charge_field_staff")
          .update({ pin_hash: p.pin_hash, pin_hint: p.pin_hint, active: !0 })
          .eq("id", st.id)
          .eq("tenant_id", st.tenant_id);
        CUR_T = st.tenant_id || PLATFORM;
        await D(
          B("NOTIFY_EMAIL"),
          `\u{1F511} Service-PIN neu vergeben: ${u.company}`,
          `${y(u.company)} hat sich in der Auftragsb\xF6rse eine neue Service-PIN erzeugt (endet auf ${p.pin.slice(-2)}).`,
        );
      }
      CUR_T = null;
      return n({ ok: !0, pin: p.pin, service_url: `${q}/service/` });
    }
    if (b === "fav") {
      const a = h(l.job_id, 40);
      if (!a || !ve.test(a)) return n({ error: "Auftrag fehlt" }, 400);
      const { data: m } = await i
        .from("charge_market_jobs")
        .select("id,status,is_sim,tenant_id,visibility,invite")
        .eq("id", a)
        .maybeSingle();
      let p = (u.favorites || []).filter((v) => v !== a);
      if (l.on) {
        if (
          !m ||
          !["offen", "vergeben", "erledigt"].includes(m.status) ||
          !!m.is_sim != !!u.is_sim ||
          !((await visibleTo(m, u)) || (await myBid(m.id)))
        )
          return n(
            {
              error:
                "Auftrag nicht gefun\
den",
            },
            404,
          );
        p = [a, ...p].slice(0, 200);
      }
      return (
        await i.from("charge_market_providers").update({ favorites: p }).eq("id", u.id),
        n({ ok: !0, fav: !!l.on, favorites: p })
      );
    }
    if (
      b ===
      "\
favs"
    ) {
      const a = u.favorites || [],
        { data: m } = a.length
          ? await i
              .from("charge_market_jobs")
              .select("*")
              .in("id", a)
              .in("status", ["offen", "vergeben", "erledigt"])
              .eq(
                "is_s\
im",
                !!u.is_sim,
              )
          : { data: [] },
        { data: p } = a.length
          ? await i
              .from("charge_market_bids")
              .select("job_id,status,price,price_type")
              .eq("provider_id", u.id)
              .in("job_id", a)
          : { data: [] },
        m2 = [];
      for (const k of m || [])
        ((p || []).some((e) => e.job_id === k.id) || (await visibleTo(k, u))) && m2.push(k);
      const v = m2.sort((k, e) => a.indexOf(k.id) - a.indexOf(e.id));
      return n({
        items: v.map((k) => ({
          ...ge(k, !0),
          status: k.status,
          fav: !0,
          my_bid: (p || []).find((e) => e.job_id === k.id) || null,
        })),
      });
    }
    if (b === "change_ack") {
      const { data: a } = await i
        .from("charge_market_changes")
        .select("*")
        .eq("id", h(l.id, 40))
        .eq("provider_id", u.id)
        .maybeSingle();
      if (
        !a ||
        a.kind !==
          "a\
enderung" ||
        a.status !== "offen"
      )
        return n({ error: "\xC4nderung nicht mehr offen" }, 400);
      CUR_T = a.tenant_id || PLATFORM;
      const { data: m } = await i.from("charge_market_jobs").select("*").eq("id", a.job_id).maybeSingle();
      if (!m) return n({ error: "Auftrag nicht gefunden" }, 404);
      const p = !!l.accept,
        v = h(l.note, 1e3);
      if (!p && !v)
        return n(
          {
            error:
              "Bitte kurz begr\xFCnden, warum Sie\
 die \xC4nderung ablehnen",
          },
          400,
        );
      if (p) {
        const k = { version: (m.version || 1) + 1, updated_at: new Date().toISOString() };
        for (const [r, t] of Object.entries(a.changes || {})) ue[r] && (k[r] = t.to);
        await i.from("charge_market_jobs").update(k).eq("id", m.id);
        const e = a.changes?.exec_at
          ? a.changes.exec_at.to
            ? { starts_at: a.changes.exec_at.to, all_day: !1 }
            : null
          : a.changes?.desired_from?.to && !(k.exec_at ?? m.exec_at)
            ? { starts_at: new Date(a.changes.desired_from.to + "T08:00:00+01:00").toISOString(), all_day: !0 }
            : null;
        if (e) {
          const { data: r } = await i
            .from("charge_field_appointments")
            .select("id")
            .like("title", `${m.job_no}%`)
            .eq("done", !1);
          for (const t of r || [])
            await i
              .from(
                "charge_field_\
appointments",
              )
              .update({ ...e, updated_at: new Date().toISOString() })
              .eq("id", t.id);
        }
      }
      return (
        await i
          .from("charge_market_changes")
          .update({
            status: p
              ? "bestaetigt"
              : "abg\
elehnt",
            decided_at: new Date().toISOString(),
            decided_by: u.company,
            decision_note: v,
          })
          .eq("id", a.id),
        await D(
          B("NOTIFY_EMAIL"),
          `${
            p ? "✅ \xC4nderung best\xE4tigt" : "⛔ \xC4nderung abgelehnt"
          }: ${a.change_no} \xB7 ${m.job_no} \xB7 ${u.company}`,
          `<b>${y(u.company)}</b> hat die \xC4nderung <b>${y(a.change_no)}</b> zu ${y(
            m.job_no,
          )} – ${y(m.title)} <b>${p ? "best\xE4tigt" : "abgelehnt"}</b>.${v ? `<p>${y(v)}</p>` : ""}${De(a.changes)}
        ${
          p
            ? `<p>Die \xC4nderung ist jetzt Vertragsstand (Version ${(m.version || 1) + 1})${
                a.changes?.desired_from || a.changes?.exec_at
                  ? ", der Termin wurde verschobe\
n"
                  : ""
              }.</p>`
            : "<p>Es gilt weiterhin die bisherige Fassung. Bitte mit dem Betrieb kl\xE4ren oder den Auftrag neu ausschreiben.</p>"
        }`,
        ),
        n({ ok: !0 })
      );
    }
    if (
      b ===
        "co_submi\
t" ||
      b === "co_withdraw"
    ) {
      if (b === "co_withdraw") {
        const { data: O } = await i
          .from("charge_market_changes")
          .select("id,status,kind")
          .eq("id", h(l.id, 40))
          .eq("provider_id", u.id)
          .maybeSingle();
        return !O || O.kind !== "nachtrag" || O.status !== "angemeldet"
          ? n({ error: "Nicht mehr m\xF6glich" }, 400)
          : (await i
              .from("charge_market_changes")
              .update({
                status:
                  "\
zurueckgezogen",
                decided_at: new Date().toISOString(),
                decided_by: u.company,
              })
              .eq("id", O.id),
            n({ ok: !0 }));
      }
      const { data: a } = await i.from("charge_market_jobs").select("*").eq("id", h(l.job_id, 40)).maybeSingle(),
        { data: m } = a
          ? await i
              .from("charge_market_bids")
              .select("*")
              .eq("job_id", a.id)
              .eq("provider_id", u.id)
              .eq("status", "angenommen")
              .maybeSingle()
          : { data: null };
      if (!a || !m || a.status !== "vergeben")
        return n({ error: "Nachtr\xE4ge sind nur zu Ihren laufenden, beauftragten Auftr\xE4gen m\xF6glich" }, 400);
      CUR_T = a.tenant_id || PLATFORM;
      if (ne(`co:${u.id}`, 30)) return n({ error: "Zu viele Nachtr\xE4ge" }, 429);
      const p = l.co || {},
        v = h(p.title, 160),
        k = h(p.description, 3e3),
        e = G(p.amount, 0, 1e7),
        r = Number.isInteger(+p.time_days) && +p.time_days > 0 ? Math.min(365, +p.time_days) : null,
        t = X[p.basis] ? p.basis : "zusatz",
        g = p.before_execution !== !1;
      if (!v || !k)
        return n(
          {
            error:
              "Bitte Leistung \
und Begr\xFCndung angeben",
          },
          400,
        );
      if (e == null && !r) return n({ error: "Bitte Mehrkosten (oder Mehrzeit) angeben" }, 400);
      const { data: d } = await i
          .from(
            "charge_market_chang\
es",
          )
          .select("kind,status,amount,approved_amount")
          .eq("job_id", a.id)
          .eq("provider_id", u.id),
        c = ze(m),
        _ = (d || [])
          .filter(
            (O) =>
              O.kind === "nachtrag" &&
              O.status ===
                "freigege\
ben",
          )
          .reduce((O, $) => O + (+($.approved_amount ?? $.amount) || 0), 0),
        f = !g || !!r || t === "zeit" || (e || 0) > c || _ + (e || 0) > c * 3,
        E = Ie("nachtrag");
      let I = null;
      const z = Ae(p.attachment, 8);
      if (z) {
        const O = `changes/${a.job_no}/${E}.${z.ext}`;
        (await i.storage.from(me).upload(O, z.bytes, { contentType: z.type, upsert: !0 })).error || (I = O);
      }
      const L = {
          is_sim: !!a.is_sim,
          change_no: E,
          job_id: a.id,
          bid_id: m.id,
          provider_id: u.id,
          kind: "nachtrag",
          title: v,
          description: k,
          amount: e,
          time_days: r,
          basis: t,
          before_execution: g,
          attachment: I,
          needs_approval: f,
          status: f ? "angemeldet" : "freigegeben",
          created_by: u.company,
          ...(f
            ? {}
            : { decided_at: new Date().toISOString(), decided_by: `automatisch (bis ${N(c)})`, approved_amount: e }),
        },
        { data: P, error: K } = await i.from("charge_market_changes").insert(L).select("*").single();
      if (K) throw new Error(K.message);
      const Q = new Date(P.created_at).toLocaleString("de-DE", { timeZone: "Europe/Berlin" });
      return (
        await D(
          B("NOTIFY_EMAIL"),
          `${f ? "\u{1F4DD} Nachtrag zur Freigabe" : "\u{1F4DD} Nachtrag (automatisch freigegeben)"}: ${E}\
 \xB7 ${a.job_no} \xB7 ${u.company} \xB7 ${e != null ? N(e) : "–"}`,
          `<b>${y(u.company)}</b> meldet zu <b>${y(a.job_no)} – ${y(a.title)}</b> einen Nachtrag a\
n:<br><br><b>${y(v)}</b><br>${y(X[t])}<br>Mehrkosten: <b>${e != null ? N(e) : "–"}</b>${r ? ` \xB7 Mehrzeit: <b>${r} Tag(e)</b>` : ""}<p>${y(k)}</p>
        ${g ? "" : '<p style="color:#b42318"><b>⚠ Laut Betrieb bereits ausgef\xFChrt</b> – die Anzeige erfolgte nicht vor der Ausf\xFChrung.</p>'}
        <p>${
          f
            ? `<b>Freigabe erforderlich</b> (\xFCber der Schwelle von ${N(c)} oder mit Mehrzeit/nachtr\xE4glicher Anzeige). Bitte im Dashboard unter Auftragsb\xF6rse\
 entscheiden.`
            : `Unter der Freigabeschwelle (${N(c)}) – automatisch freigegeben. Im Dashboard jederzeit einsehbar.`
        }</p>`,
        ),
        await D(
          u.email,
          `Nachtrag ${E} ${f ? "angemeldet" : "freigegeben"} – ${a.job_no}`,
          `Ihr Nachtrag <b>${y(E)} – ${y(v)}</b> (${e != null ? N(e) : "–"}) zu ${y(a.job_no)} ist am <b>${Q}</b> bei \
uns eingegangen.
        <p>${
          f
            ? "Er muss noch freigegeben werden. <b>Bitte f\xFChren Sie die Leistung erst nach der Freigabe aus.</b> Sie erhalten eine E-Mail."
            : "Er liegt unter \
der Freigabeschwelle und ist damit freigegeben – Sie k\xF6nnen die Leistung ausf\xFChren."
        }</p><p style="color:#666;font-size:12px">Diese E-Mail dient Ihne\
n als Nachweis der Anzeige.</p>`,
        ),
        n({ ok: !0, change: oe(P) })
      );
    }
    if (b === "my") {
      const { data: a } = await i
          .from("charge_market_bids")
          .select("*")
          .eq("provider_id", u.id)
          .order("updated_at", { ascending: !1 })
          .limit(200),
        m = (a || []).map((k) => k.job_id),
        { data: p } = m.length ? await i.from("charge_market_jobs").select("*").in("id", m) : { data: [] },
        { data: v } = await i
          .from("charge_market_changes")
          .select("*")
          .eq("provider_id", u.id)
          .order("created_at", { ascending: !1 })
          .limit(500);
      return n({
        co_basis: X,
        items: (a || []).map((k) => {
          const e = (p || []).find((t) => t.id === k.job_id),
            r = k.status === "angenommen" ? (v || []).filter((t) => t.job_id === k.job_id) : [];
          return {
            bid: k,
            job: e ? { ...ge(e, !0), status: e.status, version: e.version || 1 } : null,
            ...(k.status === "angenommen" ? { changes: r.map(oe), co: pe(k, r) } : {}),
          };
        }),
      });
    }
    return n({ error: "Unbekannte Aktion" }, 400);
  } catch (s) {
    return (
      console.error(
        "charge-market\
:",
        b,
        String(s?.message || s),
      ),
      n({ error: "Serverfehler" }, 500)
    );
  }
};
Deno.serve(handle);
