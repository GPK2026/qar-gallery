// ════════════════════════════════════════════════════════════════════════
// SUPABASE EDGE FUNCTION — charge-park: Parken während des Ladens
//
// Quelle: bis v2 nur komprimiert deployt; hier formatiert ins Repo übernommen
// (Bezeichner stammen aus der Komprimierung). Neu: Mandantenfähigkeit
// (Whitelabel, laden/WHITELABEL.md):
//   • Mandant aus Dashboard-Token (Claim t), aus dem API-Schlüssel (Partner-/
//     Backend-Schlüssel sind je Mandant hinterlegt) oder aus der Station.
//   • Danach begrenzt ein Datenbank-Client jede Abfrage auf charge_*-Tabellen
//     auf diesen Mandanten (wie scopeTenant in charge-field).
//   • Stations-Kennungen: zuerst die ID; eine Projekt-ID nur, wenn sie eindeutig ist.
// ════════════════════════════════════════════════════════════════════════
import { createClient as ee } from "npm:@supabase/supabase-js@2";
import { adminContext, mayDo, denied } from "../_shared/admin-auth.ts";
const Y = [
    "https://qar.gallery",
    "https://www.qar.gallery",
    "http://localhost:3000",
    "http://localhost:8\
765",
  ],
  C = new TextEncoder(),
  H = (c) =>
    Array.from(new Uint8Array(c))
      .map((f) => f.toString(16).padStart(2, "0"))
      .join(""),
  F = async (c) => H(await crypto.subtle.digest("SHA-256", C.encode(c)));
function V(c, f) {
  if (c.length !== f.length) return !1;
  let k = 0;
  for (let r = 0; r < c.length; r++) k |= c.charCodeAt(r) ^ f.charCodeAt(r);
  return k === 0;
}
const T = {};
async function te(c, f) {
  return (
    T[c] ||
      (T[c] = await crypto.subtle.importKey(
        "raw",
        await crypto.subtle.digest("SHA-256", C.encode(c + ":" + Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"))),
        {
          name: "HM\
AC",
          hash: "SHA-256",
        },
        !1,
        ["sign"],
      )),
    H(await crypto.subtle.sign("HMAC", T[c], C.encode(f)))
  );
}
async function J(c, f) {
  if (typeof f != "string" || !f.includes(".") || f.length > 400) return null;
  const [k, r] = f.split(".");
  if (!V(r, await te(c, k))) return null;
  try {
    const n = JSON.parse(atob(k.replace(/-/g, "+").replace(/_/g, "/")));
    return n.e > Date.now() ? n : null;
  } catch {
    return null;
  }
}
const W = new Map();
function M(c, f, k = 36e5) {
  const r = Date.now(),
    n = (W.get(c) || []).filter((b) => r - b < k);
  return n.length >= f ? !0 : (n.push(r), W.set(c, n), !1);
}
const v = (c, f) => (typeof c == "string" && c.trim() ? c.trim().slice(0, f) : null),
  G = /^[A-Za-z0-9._-]{1,40}$/,
  N = 6e4,
  S = (c) => new Date(c).toISOString(),
  O = (c, f, k, r) => {
    const n = Math.round(Number(c));
    return Number.isFinite(n) ? Math.min(k, Math.max(f, n)) : r;
  };
function L(c, f = !1) {
  const k = String(c ?? "")
    .toUpperCase()
    .replace(/[\s\-–·.:]/g, "")
    .replace(/[^A-Z0-9ÄÖÜ]/g, "");
  return f
    ? /^[A-Z0-9ÄÖÜ]{2,12}$/.test(k)
      ? k
      : null
    : /^[A-ZÄÖÜ]{1,3}(DEMO|TEST)[1-9][0-9]{0,3}$/.test(k) || /^[A-ZÄÖÜ]{1,3}[A-Z]{1,2}[1-9][0-9]{0,3}[EH]?$/.test(k)
      ? k
      : null;
}
const ne = (c) => /DEMO|TEST/.test(c),
  ae = (c) => (c.length <= 4 ? c : c.slice(0, c.length - 3) + "•••");
// ── Mandanten ──────────────────────────────────────────────────────────
const TENANT_RE = /^[a-z0-9][a-z0-9-]{1,30}$/;
const PLATFORM = "hc";
const GLOBAL_TABLES = new Set(["charge_tenants", "charge_market_providers"]);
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
export const handle = async (c) => {
  const f = c.headers.get("origin"),
    k = {
      "Access-Control-Allow-Origin": f && Y.includes(f) ? f : Y[0],
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers":
        "Content-Type, apikey, Au\
thorization, x-api-key",
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
      Vary: "Origin",
    },
    r = (d, u = 200) => new Response(JSON.stringify(d), { status: u, headers: k });
  if (c.method === "OPTIONS") return new Response(null, { status: 204, headers: k });
  if (c.method !== "POST") return r({ error: "Nur POST erlaubt" }, 405);
  let n;
  try {
    n = await c.json();
  } catch {
    return r({ error: "Ung\xFCltiges JSON" }, 400);
  }
  const b = String(n?.action || ""),
    j = c.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  if (M(`all:${j}`, 3e3)) return r({ error: "Zu viele Anfragen" }, 429);
  let CUR_T = null; // Mandant der Anfrage (null = noch unbekannt)
  const lRaw = ee(Deno.env.get("SUPABASE_URL"), Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"), {
      auth: { persistSession: !1 },
    }),
    l = scopeTenantDyn(lRaw, () => CUR_T),
    Q =
      (
        await lRaw
          .from("charge_support_config")
          .select("key,value,tenant_id")
          .in("key", ["PARK_PARTNER_KEY_HASH", "PARK_BACKEND_KEY_HASH", "PARK_RETENTION_DAYS"])
      ).data || [],
    // Einstellung des Mandanten; Aufbewahrungsdauer plattformweit (hc)
    z = (d) =>
      Q.find((u) => u.key === d && u.tenant_id === (d === "PARK_RETENTION_DAYS" ? PLATFORM : CUR_T || PLATFORM))?.value || "",
    R = !!(n.sim && (await J("charge-sim-v1", n.sim))),
    $ = Math.max(1, +z("PARK_RETENTION_DAYS") || 30);
  if (Math.random() < 0.05) {
    const d = S(Date.now() - $ * 864e5);
    (await lRaw.from("charge_park_claims").delete().lt("claimed_at", d),
      await lRaw.from("charge_park_checks").delete().lt("at", d));
  }
  const x = async (d) => {
      if (!G.test(d || "")) return null;
      const cols = "id,project_id,name,address,connectors,chargers,active,tenant_id",
        { data: byId } = await l.from("charge_stations").select(cols).eq("id", d).limit(1),
        { data: byP } = byId?.length ? { data: [] } : await l.from("charge_stations").select(cols).eq("project_id", d).limit(2),
        e = byId?.[0] || (byP?.length === 1 ? byP[0] : null);
      if (!e) return null;
      CUR_T ||= e.tenant_id || PLATFORM;
      const { data: t } = await l.from("charge_park_sites").select("*").eq("station_id", e.id).maybeSingle();
      return {
        st: e,
        site: t || {
          station_id: e.id,
          enabled: !1,
          grace_min: 15,
          max_min: 60,
          after_min: 15,
          claim_window_min: 20,
          proof: "zeit",
          bay_max: {},
        },
      };
    },
    U = (d, u) => O(d?.bay_max?.[String(u)], 5, 1440, d?.max_min || 60),
    D = (d, u) => {
      const e = (d.connectors || []).find((s) => s.n === u);
      if (!e) return `LP ${u}`;
      const t = (d.chargers || []).find((s) => s.n === e.charger),
        i = (d.connectors || []).filter((s) => s.charger === e.charger).findIndex((s) => s.n === u) + 1;
      return `${t?.label || "Charger " + e.charger} \xB7 LP ${i}`;
    },
    X = (d, u) => {
      const e = Date.parse(d.started_at),
        t = U(u, d.connector) * N,
        i = (u?.after_min ?? 15) * N,
        s = d.ended_at ? Date.parse(d.ended_at) : null,
        o = e + t,
        m = s ? Math.min(s, o) + i : o;
      return { from: S(e), to: S(m), charging_until: s ? S(s) : null, max_until: S(o), active: d.status === "aktiv" };
    },
    P = (d, u, e, t) => {
      if (d.status === "konflikt")
        return {
          status: "pruefung",
          label: "In Pr\xFCfung – Ladepunkt war bereits einem anderen Kennzeichen zugeordnet",
        };
      if (
        d.status ===
        "abgele\
hnt"
      )
        return { status: "gebuehrenpflichtig", label: "Zuordnung abgelehnt" };
      if (!u) {
        const o = Date.parse(d.claimed_at) + (e?.grace_min ?? 15) * N;
        return t <= o
          ? {
              status: "karenz",
              label:
                "\
Vorgemerkt – Ladevorgang muss bis " +
                new Date(o).toLocaleTimeString("de-DE", {
                  timeZone: "Europe/Berlin",
                  hour: "2-digit",
                  minute: "2-digit",
                }) +
                " Uhr starten",
              until: S(o),
            }
          : { status: "gebuehrenpflichtig", label: "Kein Ladevorgang innerhalb der Karenzzeit gestartet" };
      }
      const i = X(u, e),
        s = Date.parse(i.to);
      return t < Date.parse(i.from)
        ? {
            status:
              "\
karenz",
            label: "Ladevorgang beginnt",
            until: i.from,
            window: i,
          }
        : t <= s
          ? {
              status: "frei",
              label:
                u.status === "aktiv"
                  ? "L\xE4dt – Parken frei"
                  : "Ladevorgang beendet – Nach\
laufzeit",
              until: i.to,
              window: i,
              over_max_soon: u.status === "aktiv" && Date.parse(i.max_until) - t < 10 * N,
            }
          : {
              status: u.status === "aktiv" ? "ueberschritten" : "gebuehrenpflichtig",
              label:
                u.status === "aktiv"
                  ? "Max. Parkdauer am Ladeplatz \xFCberschritten (l\xE4dt noch)"
                  : "Freie Zeit abgelaufen – regul\xE4re Parkgeb\xFChren",
              window: i,
            };
    };
  async function Z(d, u) {
    const e = S(Date.parse(d.started_at) - (u?.grace_min ?? 15) * N),
      { data: t } = await l
        .from("charge_park_claims")
        .select("*")
        .eq("station_id", d.station_id)
        .eq("connector", d.connector)
        .eq("status", "vorgemerkt")
        .is("session_id", null)
        .gte("claimed_at", e)
        .lte("claimed_at", d.started_at)
        .order("claimed_at", { ascending: !1 });
    if (!t?.length) return;
    const [i, ...s] = t;
    await l
      .from("charge_park_claims")
      .update({
        session_id: d.id,
        status: s.length ? "konflikt" : "frei",
        linked_at: new Date().toISOString(),
        reason: s.length ? "Mehrere Kennzeichen f\xFCr denselben Ladevorgang vorgemerkt" : null,
      })
      .eq("id", i.id);
    for (const o of s)
      await l
        .from("charge_park_claims")
        .update({
          session_id: d.id,
          status:
            "\
konflikt",
          reason: "Mehrere Kennzeichen f\xFCr denselben Ladevorgang vorgemerkt",
        })
        .eq("id", o.id);
  }
  try {
    if (b === "site") {
      const e = await x(String(n.station || ""));
      if (!e || !e.st.active) return r({ enabled: !1 });
      const { site: t, st: i } = e;
      return r({
        enabled: !!t.enabled,
        grace_min: t.grace_min,
        max_min: t.max_min,
        after_min: t.after_min,
        note: t.note || null,
        bays: (i.connectors || []).map((s) => ({ n: s.n, label: D(i, s.n), max_min: U(t, s.n), evse: s.evse || null })),
      });
    }
    if (b === "claim") {
      if (M(`claim:${j}`, 30))
        return r(
          {
            error:
              "Zu vie\
le Versuche – bitte sp\xE4ter erneut.",
          },
          429,
        );
      const e = await x(String(n.station || ""));
      if (!e || !e.st.active || !e.site.enabled)
        return r(
          {
            error:
              "An diesem Standor\
t ist das Parken w\xE4hrend des Ladens nicht freigeschaltet.",
          },
          400,
        );
      const { st: t, site: i } = e,
        s = Number(n.connector);
      if (!(t.connectors || []).some((K) => K.n === s))
        return r({ error: "Bitte den Ladepunkt w\xE4hlen, an dem Sie laden." }, 400);
      const o = L(n.plate, !!n.foreign);
      if (!o)
        return r(
          {
            error: n.foreign
              ? "Kennzeichen ung\xFCltig (2–12 Zeich\
en)."
              : "Kennzeichen ung\xFCltig – bitte z. B. „B-AB 1234“ eingeben.",
          },
          400,
        );
      const m = ne(o) || R,
        p = Date.now(),
        { data: w } = await l
          .from("charge_park_claims")
          .select("*")
          .eq("station_id", t.id)
          .eq("plate", o)
          .in("status", ["vorgemerkt", "frei", "konflikt"])
          .gte("claimed_at", S(p - 12 * 36e5))
          .order("claimed_at", { ascending: !1 })
          .limit(1);
      if (w?.[0] && w[0].connector === s) {
        const K = w[0].session_id
            ? (await l.from("charge_sessions").select("*").eq("id", w[0].session_id).maybeSingle()).data
            : null,
          B = P(w[0], K, i, p);
        if (B.status !== "gebuehrenpflichtig") return r({ ok: !0, id: w[0].id, plate: o, bay: D(t, s), ...B });
      }
      const E = S(p - (i.claim_window_min ?? 20) * N),
        { data: A } = await l
          .from("charge_sessions")
          .select("*")
          .eq("station_id", t.id)
          .eq("connector", s)
          .eq("status", "aktiv")
          .order("started_at", { ascending: !1 })
          .limit(1),
        _ = A?.[0] || null;
      let a =
          "vo\
rgemerkt",
        h = null,
        g = null;
      if (_)
        if (_.started_at < E)
          ((g = `Ladevorgang l\xE4uft bereits seit mehr als ${i.claim_window_min} Min. – Kennzeichen bitte direkt nach dem Lade\
start eintragen.`),
            (a = "konflikt"),
            (h = _.id));
        else {
          const { data: K } = await l
            .from("charge_park_claims")
            .select("id,plate")
            .eq("session_id", _.id)
            .neq("plate", o)
            .in("status", ["frei", "konflikt"]);
          ((h = _.id),
            K?.length
              ? ((a = "konflikt"), (g = "Ladevorgang ist bereits einem anderen Kennzeichen zugeordnet"))
              : (a = "frei"));
        }
      const y =
          n.geo && Number.isFinite(+n.geo.lat)
            ? { lat: +(+n.geo.lat).toFixed(5), lng: +(+n.geo.lng).toFixed(5), acc: Math.round(+n.geo.acc || 0) }
            : null,
        { data: I, error: q } = await l
          .from("charge_park_claims")
          .insert({
            is_sim: R,
            station_id: t.id,
            connector: s,
            plate: o,
            plate_demo: m,
            session_id: h,
            status: a,
            linked_at: h ? new Date().toISOString() : null,
            reason: g,
            source: "app",
            sid: v(n.sid, 60),
            geo: y,
          })
          .select("*")
          .single();
      if (q) throw new Error(q.message);
      return r({ ok: !0, id: I.id, plate: o, bay: D(t, s), ...P(I, _, i, p) });
    }
    if (b === "claim_status") {
      const e = v(n.id, 40);
      if (!e || !/^[0-9a-f-]{36}$/.test(e)) return r({ error: "Unbekannt" }, 400);
      const { data: t } = await l.from("charge_park_claims").select("*").eq("id", e).maybeSingle();
      if (!t) return r({ error: "Nicht gefunden" }, 404);
      CUR_T = t.tenant_id || PLATFORM;
      const i = await x(t.station_id),
        s = t.session_id
          ? (await l.from("charge_sessions").select("*").eq("id", t.session_id).maybeSingle()).data
          : null;
      return r({
        ok: !0,
        id: t.id,
        plate: t.plate,
        bay: i ? D(i.st, t.connector) : `LP ${t.connector}`,
        ...P(t, s, i?.site, Date.now()),
      });
    }
    const d = c.headers.get("x-api-key") || String(n.api_key || ""),
      // Schlüssel prüfen und daraus den Mandanten bestimmen (Schlüssel sind je Mandant hinterlegt)
      u = async (e) => {
        if (!d) return !1;
        const h = await F(d),
          row = Q.find((w) => w.key === e && w.value && V(w.value, h));
        return row ? ((CUR_T = row.tenant_id || PLATFORM), !0) : !1;
      };
    if (b === "session_event") {
      if (!(await u("PARK_BACKEND_KEY_HASH")) && !R)
        return r(
          {
            error:
              "\
Nicht erlaubt",
          },
          401,
        );
      let e = v(n.station, 40),
        t = Number(n.connector) || null;
      const i = v(n.evse, 60);
      if (i && (!e || !t)) {
        const _ = i.toUpperCase().replace(/[^A-Z0-9]/g, ""),
          { data: a } = await l.from("charge_stations").select("id,connectors").eq("active", !0);
        for (const h of a || []) {
          const g = (h.connectors || []).find(
            (y) =>
              String(y.evse || "")
                .toUpperCase()
                .replace(/[^A-Z0-9]/g, "") === _,
          );
          if (g) {
            ((e = h.id), (t = g.n));
            break;
          }
        }
      }
      const s = e ? await x(e) : null;
      if (!s || !t) return r({ error: "Ladepunkt unbekannt (EVSE-ID oder station + connector)" }, 404);
      const o = v(n.session_id, 80) || v(n.ext_id, 80),
        m = String(n.event || n.status || "").toLowerCase(),
        p =
          typeof n.at == "string" && !isNaN(Date.parse(n.at)) ? new Date(n.at).toISOString() : new Date().toISOString(),
        w = Number.isFinite(+n.kwh) ? +(+n.kwh).toFixed(3) : null,
        E = v(n.auth_hint, 12),
        { data: A } = o
          ? await l
              .from("charge_sessions")
              .select("*")
              .eq(
                "ext_\
id",
                o,
              )
              .maybeSingle()
          : { data: null };
      if (/start|aktiv|charging|begin/.test(m)) {
        if (A) return r({ ok: !0, id: A.id, already: !0 });
        await l
          .from("charge_sessions")
          .update({
            status:
              "\
beendet",
            ended_at: p,
            updated_at: new Date().toISOString(),
          })
          .eq("station_id", s.st.id)
          .eq("connector", t)
          .eq("status", "aktiv");
        const { data: _, error: a } = await l
          .from(
            "ch\
arge_sessions",
          )
          .insert({
            is_sim: R,
            ext_id: o,
            station_id: s.st.id,
            connector: t,
            evse: i,
            status: "aktiv",
            started_at: p,
            kwh: w,
            auth_hint: E,
            source: R ? "simulation" : "backend",
          })
          .select("*")
          .single();
        if (a) throw new Error(a.message);
        return (await Z(_, s.site), r({ ok: !0, id: _.id }));
      }
      if (/stop|end|beendet|finish/.test(m)) {
        let _ = A;
        if (!_) {
          const { data: a } = await l
            .from("charge_sessions")
            .select("*")
            .eq("station_id", s.st.id)
            .eq("connector", t)
            .eq("status", "aktiv")
            .order("started_at", { ascending: !1 })
            .limit(1);
          _ = a?.[0];
        }
        return _
          ? (await l
              .from("charge_sessions")
              .update({ status: "beendet", ended_at: p, kwh: w ?? _.kwh, updated_at: new Date().toISOString() })
              .eq("id", _.id),
            r({ ok: !0, id: _.id }))
          : r({ ok: !0, none: !0 });
      }
      return /meter|update/.test(m) && A
        ? (await l.from("charge_sessions").update({ kwh: w, updated_at: new Date().toISOString() }).eq("id", A.id),
          r({ ok: !0 }))
        : r(
            {
              error:
                "\
event: start | stop | update",
            },
            400,
          );
    }
    if (b === "check") {
      if (!(await u("PARK_PARTNER_KEY_HASH"))) return r({ error: "Nicht erlaubt" }, 401);
      if (M(`check:${d.slice(0, 8)}`, 2e4)) return r({ error: "Zu viele Anfragen" }, 429);
      const e = (Array.isArray(n.plates) ? n.plates : [n.plate]).slice(0, 200),
        t = typeof n.at == "string" && !isNaN(Date.parse(n.at)) ? Date.parse(n.at) : Date.now(),
        i = typeof n.since == "string" && !isNaN(Date.parse(n.since)) ? Date.parse(n.since) : t - 12 * 36e5,
        s = v(n.station, 40),
        o = s ? await x(s) : null,
        m = [];
      for (const p of e) {
        const w = L(p) || L(p, !0);
        if (!w) {
          m.push({ plate: p, status: "ungueltig" });
          continue;
        }
        let E = l
          .from("charge_park_claims")
          .select("*")
          .eq("plate", w)
          .gte("claimed_at", S(i - 15 * N))
          .lte("claimed_at", S(t))
          .order("claimed_at", { ascending: !1 })
          .limit(10);
        o && (E = E.eq("station_id", o.st.id));
        const { data: A } = await E,
          _ = [];
        let a = null;
        for (const g of A || []) {
          const y = o || (await x(g.station_id)),
            I = g.session_id
              ? (await l.from("charge_sessions").select("*").eq("id", g.session_id).maybeSingle()).data
              : null,
            q = P(g, I, y?.site, t);
          q.window &&
            g.status === "frei" &&
            _.push({
              from: q.window.from,
              to: q.window.to,
              charging_until: q.window.charging_until,
              station: y?.st.project_id || g.station_id,
              bay: y ? D(y.st, g.connector) : g.connector,
              connector: g.connector,
              kwh: I?.kwh ?? null,
            });
          const K = { frei: 5, karenz: 4, pruefung: 3, ueberschritten: 2, gebuehrenpflichtig: 1 };
          (!a || (K[q.status] || 0) > (K[a.status] || 0)) &&
            (a = {
              ...q,
              connector: g.connector,
              bay: y ? D(y.st, g.connector) : null,
              station: y?.st.project_id || g.station_id,
              demo: g.plate_demo,
            });
        }
        const h = a
          ? {
              plate: w,
              status: a.status,
              label: a.label,
              until: a.until || null,
              station: a.station,
              bay: a.bay,
              connector: a.connector,
              free_periods: _,
              demo: a.demo || void 0,
            }
          : {
              plate: w,
              status:
                "kein_la\
devorgang",
              label: "Kein Ladevorgang zugeordnet – regul\xE4re Parkraumbewirtschaftung",
              free_periods: [],
            };
        (m.push(h),
          await l.from("charge_park_checks").insert({
            plate: w,
            station_id: o?.st.id || null,
            result: h.status,
            detail: { at: S(t), periods: _.length },
            caller: "partner",
          }));
      }
      return r(Array.isArray(n.plates) ? { at: S(t), results: m } : { at: S(t), ...m[0] });
    }
    if (!b.startsWith("p_")) return r({ error: "Unbekannte Aktion" }, 400);
    const adm = await J("charge-admin-v1", n.token),
      ACtx = await adminContext(lRaw, adm);
    if (!adm || !ACtx) return r({ error: "Bitte neu anmelden" }, 401);
    if (!mayDo(ACtx.role, b, ["p_overview", "p_lookup"], ["p_resolve", "p_session"])) return r(denied(ACtx.role), 403);
    CUR_T = typeof adm.t === "string" && TENANT_RE.test(adm.t) ? adm.t : PLATFORM;
    if (b === "p_overview") {
      const e = O(n.days, 1, 60, 7),
        t = S(Date.now() - e * 864e5),
        i = (a) => (n.sim_show ? a : a.eq("is_sim", !1)),
        [{ data: s }, { data: o }, { data: m }, { data: p }, { data: w }] = await Promise.all([
          l.from("charge_park_sites").select("*"),
          l
            .from("charge_stations")
            .select("id,project_id,name,connectors,chargers,active")
            .eq("active", !0)
            .order("project_id"),
          i(
            l
              .from("charge_sessions")
              .select("*")
              .gte("started_at", t)
              .order("started_at", { ascending: !1 })
              .limit(1e3),
          ),
          i(
            l
              .from("charge_park_claims")
              .select("*")
              .gte(
                "claim\
ed_at",
                t,
              )
              .order("claimed_at", { ascending: !1 })
              .limit(1e3),
          ),
          l.from("charge_park_checks").select("result,at").gte("at", t).limit(1e4),
        ]),
        E = (a) => (s || []).find((h) => h.station_id === a),
        A = (p || []).map((a) => {
          const h = (m || []).find((y) => y.id === a.session_id) || null,
            g = (o || []).find((y) => y.id === a.station_id);
          return {
            ...a,
            bay: g ? D(g, a.connector) : `LP ${a.connector}`,
            project: g?.project_id || a.station_id,
            session: h,
            now: P(a, h, E(a.station_id), Date.now()),
          };
        }),
        _ = new Set(A.filter((a) => a.session_id && a.status === "frei").map((a) => a.session_id));
      return r({
        days: e,
        sites: s || [],
        stations: (o || []).map((a) => ({
          id: a.id,
          project_id: a.project_id,
          name: a.name,
          bays: (a.connectors || []).map((h) => ({ n: h.n, label: D(a, h.n), evse: h.evse || null })),
        })),
        sessions: (m || []).map((a) => ({
          ...a,
          linked: _.has(a.id),
          bay: (() => {
            const h = (o || []).find((g) => g.id === a.station_id);
            return h ? D(h, a.connector) : `LP ${a.connector}`;
          })(),
        })),
        claims: A,
        checks: {
          total: (w || []).length,
          frei: (w || []).filter((a) => a.result === "frei").length,
          kein: (w || []).filter((a) => a.result === "kein_ladevorgang").length,
        },
        keys: { partner: !!z("PARK_PARTNER_KEY_HASH"), backend: !!z("PARK_BACKEND_KEY_HASH") },
        retention_days: $,
      });
    }
    if (b === "p_sites_save") {
      const e = n.site || {},
        t = v(e.station_id, 40);
      if (!t || !G.test(t)) return r({ error: "Standort fehlt" }, 400);
      // nur eigene Standorte (der Client ist auf den Mandanten begrenzt)
      const own = await x(t);
      if (!own || own.st.id !== t) return r({ error: "Standort nicht gefunden" }, 404);
      const i = {};
      for (const [m, p] of Object.entries(e.bay_max || {}))
        /^\d{1,3}$/.test(m) && p !== "" && p != null && (i[m] = O(p, 5, 1440, 60));
      const s = {
          station_id: t,
          enabled: !!e.enabled,
          grace_min: O(e.grace_min, 0, 120, 15),
          max_min: O(e.max_min, 5, 1440, 60),
          after_min: O(e.after_min, 0, 120, 15),
          claim_window_min: O(e.claim_window_min, 2, 120, 20),
          proof: ["zeit", "karte"].includes(e.proof) ? e.proof : "zeit",
          bay_max: i,
          note: v(e.note, 300),
          updated_at: new Date().toISOString(),
        },
        { error: o } = await l.from("charge_park_sites").upsert(s);
      if (o) throw new Error(o.message);
      return r({ ok: !0 });
    }
    if (b === "p_resolve") {
      const { data: e } = await l.from("charge_park_claims").select("*").eq("id", v(n.id, 40)).maybeSingle();
      if (!e) return r({ error: "Nicht gefunden" }, 404);
      const t = !!n.approve;
      return (
        await l
          .from("charge_park_claims")
          .update({
            status: t ? "frei" : "abgelehnt",
            resolved_by: "Dashboard",
            resolved_at: new Date().toISOString(),
            reason: v(n.note, 300) || e.reason,
          })
          .eq("id", e.id),
        t &&
          e.session_id &&
          (await l
            .from(
              "ch\
arge_park_claims",
            )
            .update({
              status: "abgelehnt",
              resolved_by: "Dashboard",
              resolved_at: new Date().toISOString(),
              reason: "Zugunsten " + ae(e.plate) + " entschieden",
            })
            .eq(
              "\
session_id",
              e.session_id,
            )
            .neq("id", e.id)
            .in("status", ["frei", "konflikt"])),
        r({ ok: !0 })
      );
    }
    if (b === "p_session") {
      const e = await x(String(n.station || "")),
        t = Number(n.connector);
      if (!e || !(e.st.connectors || []).some((o) => o.n === t)) return r({ error: "Ladepunkt unbekannt" }, 400);
      if (n.stop)
        return (
          await l
            .from("charge_sessions")
            .update({
              status:
                "been\
det",
              ended_at: new Date().toISOString(),
              kwh: +(Math.random() * 30 + 5).toFixed(2),
            })
            .eq("station_id", e.st.id)
            .eq("connector", t)
            .eq("status", "aktiv"),
          r({ ok: !0 })
        );
      await l
        .from("charge_sessions")
        .update({ status: "beendet", ended_at: new Date().toISOString() })
        .eq("station_id", e.st.id)
        .eq("connector", t)
        .eq("status", "aktiv");
      const { data: i, error: s } = await l
        .from("charge_sessions")
        .insert({
          is_sim: !0,
          ext_id: "DEMO-" + crypto.randomUUID().slice(0, 8),
          station_id: e.st.id,
          connector: t,
          status: "aktiv",
          started_at: new Date().toISOString(),
          source: "demo",
        })
        .select("*")
        .single();
      if (s) throw new Error(s.message);
      return (await Z(i, e.site), r({ ok: !0, id: i.id }));
    }
    if (b === "p_keys") {
      const e = n.which === "backend" ? "PARK_BACKEND_KEY_HASH" : "PARK_PARTNER_KEY_HASH",
        t = (n.which === "backend" ? "hcb_" : "hcp_") + H(crypto.getRandomValues(new Uint8Array(24)).buffer);
      return (
        await l
          .from("charge_support_config")
          .upsert({ key: e, value: await F(t), updated_at: new Date().toISOString() }),
        r({ ok: !0, key: t })
      );
    }
    if (b === "p_lookup") {
      const e = L(n.plate) || L(n.plate, !0);
      if (!e) return r({ error: "Kennzeichen ung\xFCltig" }, 400);
      const { data: t } = await l
          .from("charge_park_claims")
          .select("*")
          .eq("plate", e)
          .order("claimed_at", { ascending: !1 })
          .limit(20),
        i = [];
      for (const o of t || []) {
        const m = await x(o.station_id),
          p = o.session_id
            ? (await l.from("charge_sessions").select("*").eq("id", o.session_id).maybeSingle()).data
            : null;
        i.push({
          ...o,
          bay: m ? D(m.st, o.connector) : o.connector,
          project: m?.st.project_id,
          session: p,
          now: P(o, p, m?.site, Date.now()),
        });
      }
      const { data: s } = await l
        .from(
          "char\
ge_park_checks",
        )
        .select("at,result,caller")
        .eq("plate", e)
        .order("at", { ascending: !1 })
        .limit(20);
      return r({ plate: e, claims: i, checks: s || [] });
    }
    return r(
      {
        error:
          "Unbeka\
nnte Aktion",
      },
      400,
    );
  } catch (d) {
    return (console.error("charge-park:", b, String(d?.message || d)), r({ error: "Serverfehler" }, 500));
  }
};
Deno.serve(handle);
