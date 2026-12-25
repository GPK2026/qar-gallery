// charge-market (Auftragsbörse): Betriebe plattformweit, Aufträge je Mandant,
// Sichtbarkeit nach Anschluss an die Börse / Freigabe / Sperre / Einladung.
import { tables } from "./mock.ts";
import { handle } from "./.build/charge-market.ts";
const enc = new TextEncoder();
const hex = (b: ArrayBuffer) => Array.from(new Uint8Array(b)).map((x) => x.toString(16).padStart(2, "0")).join("");
async function tok(label: string, payload: any) {
  const key = await crypto.subtle.importKey("raw", await crypto.subtle.digest("SHA-256", enc.encode(label + ":" + Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"))), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const p = btoa(JSON.stringify(payload)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  return p + "." + hex(await crypto.subtle.sign("HMAC", key, enc.encode(p)));
}
const exp = Date.now() + 36e5;
const ADM_HC = await tok("charge-admin-v1", { e: exp }), ADM_T2 = await tok("charge-admin-v1", { e: exp, t: "t2" });
const P1 = "00000000-0000-4000-8000-0000000000a1", P2 = "00000000-0000-4000-8000-0000000000b2";
const TOK_P1 = await tok("charge-market-v1", { e: exp, p: P1 }), TOK_P2 = await tok("charge-market-v1", { e: exp, p: P2 });
const J = (n: string) => "00000000-0000-4000-8000-00000000" + n;
const fut = new Date(Date.now() + 7 * 864e5).toISOString(), now = new Date().toISOString();

tables.charge_tenants = [
  { id: "hc", brand: { name: "HAPPY CHARGING" }, active: true, market_mode: "connected" },
  { id: "t2", brand: { name: "ZWEI STROM" }, active: true, market_mode: "intern" },
  { id: "t3", brand: { name: "DREI NETZ" }, active: true, market_mode: "connected" },
];
tables.charge_support_config = [
  { tenant_id: "hc", key: "NOTIFY_EMAIL", value: "hc@example.com" },
  { tenant_id: "hc", key: "MAIL_FROM", value: "hc <noreply@hc.example>" },
  { tenant_id: "t2", key: "NOTIFY_EMAIL", value: "t2@example.com" },
];
const prov = (id: string, company: string, email: string) => ({ id, company, email, status: "geprueft", crefo_index: 180, crefo_checked_at: now, certs: [], categories: [], is_sim: false, favorites: [], tenant_id: "hc" });
tables.charge_market_providers = [prov(P1, "Elektro Eins", "eins@example.com"), prov(P2, "Zwei Technik", "zwei@example.com")];
tables.charge_tenant_providers = [
  { tenant_id: "t2", provider_id: P1, status: "freigegeben" },
  { tenant_id: "t3", provider_id: P2, status: "gesperrt" },
];
const job = (id: string, tenant_id: string, job_no: string, visibility = "public") => ({ id, tenant_id, job_no, title: job_no + " Titel", title_public: job_no, status: "offen", is_sim: false, published_at: now, bid_deadline: fut, qualifications: [], invite: [], photos: [], visibility, price_type: "fix", source_type: "frei" });
tables.charge_market_jobs = [
  job(J("0000hc01"), "hc", "AU-HC"),
  job(J("0000t201"), "t2", "AU-T2"),
  job(J("0000t301"), "t3", "AU-T3-INT", "intern"),
  job(J("0000t302"), "t3", "AU-T3-PUB"),
];
for (const t of ["charge_market_bids", "charge_market_changes", "charge_market_ratings", "charge_field_staff", "charge_customers", "charge_stations", "charge_support_incidents", "charge_field_defects", "charge_checklists", "charge_field_appointments", "charge_sim_log"]) tables[t] = [];

Deno.env.set("RESEND_API_KEY", "test");
const sent: { to: string; html: string }[] = [];
globalThis.fetch = (async (_u: any, init: any) => { try { const b = JSON.parse(init?.body || "{}"); if (b.to) sent.push({ to: [].concat(b.to).join(","), html: b.html || "" }); } catch { /* */ } return new Response("{}", { status: 200 }); }) as any;
const call = async (body: any) => { const r = await handle(new Request("http://x", { method: "POST", body: JSON.stringify(body) })); return [r.status, await r.json().catch(() => ({}))] as [number, any]; };
const ok = (c: boolean, m: string) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) Deno.exitCode = 1; };
const nos = (d: any) => (d.jobs || []).map((x: any) => x.job_no).sort().join(",");

// ── Sichtbarkeit in der Börse ──
let [s, d] = await call({ action: "jobs" });
ok(s === 200 && nos(d) === "AU-HC,AU-T3-PUB", "anonym: nur öffentliche Aufträge angeschlossener Mandanten (" + nos(d) + ")");
[s, d] = await call({ action: "jobs", token: TOK_P1 });
ok(s === 200 && nos(d) === "AU-HC,AU-T2,AU-T3-PUB", "Betrieb 1: zusätzlich Aufträge des Mandanten, der ihn freigegeben hat (" + nos(d) + ")");
[s, d] = await call({ action: "jobs", token: TOK_P2 });
ok(s === 200 && nos(d) === "AU-HC", "Betrieb 2: von t3 gesperrt → keine t3-Aufträge (" + nos(d) + ")");
[s, d] = await call({ action: "job", token: TOK_P2, id: J("0000t201") }); ok(s === 404, "Betrieb 2: interner t2-Auftrag direkt aufgerufen → 404");
[s, d] = await call({ action: "job", token: TOK_P1, id: "AU-T2" }); ok(s === 200 && d.job?.job_no === "AU-T2", "Betrieb 1: t2-Auftrag per Nummer abrufbar");

// Einladung macht einen internen Auftrag für genau diesen Betrieb sichtbar
tables.charge_market_jobs[2].invite = [{ type: "provider", id: P1, selected: true }];
[s, d] = await call({ action: "jobs", token: TOK_P1 }); ok(nos(d).includes("AU-T3-INT"), "eingeladener Betrieb sieht den internen t3-Auftrag");
[s, d] = await call({ action: "jobs" }); ok(!nos(d).includes("AU-T3-INT"), "anonym weiterhin nicht");

// ── Angebote bekommen den Mandanten des Auftrags ──
sent.length = 0;
[s, d] = await call({ action: "bid", token: TOK_P1, job_id: J("0000t201"), bid: { price: 450 } });
const bid = tables.charge_market_bids.at(-1);
ok(s === 200 && bid?.tenant_id === "t2" && bid.provider_id === P1, "Angebot auf t2-Auftrag → tenant_id t2");
ok(sent.some((m) => m.to === "t2@example.com") && !sent.some((m) => m.to === "hc@example.com"), "Benachrichtigung an t2, nicht an hc (" + sent.map((m) => m.to).join(" | ") + ")");
ok(sent.some((m) => m.html.includes("ZWEI STROM")), "Mail trägt die Marke des Mandanten");
[s, d] = await call({ action: "bid", token: TOK_P2, job_id: J("0000t302"), bid: { price: 300 } }); ok(s === 400 && !tables.charge_market_bids.some((b) => b.provider_id === P2), "gesperrter Betrieb kann bei t3 nicht bieten");
[s, d] = await call({ action: "bid", token: TOK_P2, job_id: J("0000hc01"), bid: { price: 300 } });
ok(s === 200 && tables.charge_market_bids.at(-1)?.tenant_id === "hc", "Angebot auf hc-Auftrag → tenant_id hc");
[s, d] = await call({ action: "my", token: TOK_P1 }); ok(s === 200 && d.items?.length === 1 && d.items[0].job?.job_no === "AU-T2", "„Meine Angebote“ mandantenübergreifend");

// ── Dashboard je Mandant ──
[s, d] = await call({ action: "m_jobs", token: ADM_T2 }); ok(s === 200 && nos(d) === "AU-T2" && d.jobs[0].bids === 1, "t2-Dashboard: nur eigene Aufträge, mit eigenem Angebot");
[s, d] = await call({ action: "m_jobs", token: ADM_HC }); ok(s === 200 && nos(d) === "AU-HC" && d.jobs[0].bids === 1, "hc-Dashboard: nur eigene Aufträge");
[s, d] = await call({ action: "m_job", token: ADM_T2, id: J("0000hc01") }); ok(s === 404, "t2 kann hc-Auftrag nicht öffnen");
[s, d] = await call({ action: "m_settings", token: ADM_T2 }); ok(s === 200 && d.tenant === "t2" && d.platform === false && d.market_mode === "intern", "Einstellungen zeigen Mandant und Börsen-Modus");
[s, d] = await call({ action: "m_providers", token: ADM_T2 });
ok(s === 200 && d.providers?.map((x: any) => x.company).join() === "Elektro Eins" && d.providers[0].link?.status === "freigegeben", "t2 (intern) sieht nur eigene Betriebe");
[s, d] = await call({ action: "m_providers", token: ADM_HC }); ok(s === 200 && d.providers?.length === 2, "Plattform sieht alle Betriebe");
[s, d] = await call({ action: "m_provider_set", token: ADM_T2, id: P1, provider: { status: "gesperrt" } });
ok(s === 403 && tables.charge_market_providers[0].status === "geprueft", "nur die Plattform prüft/sperrt Betriebe global");
[s, d] = await call({ action: "m_provider_link", token: ADM_T2, id: P2, status: "favorit" }); ok(s === 404, "unbekannten Betrieb per id verknüpfen → 404");
[s, d] = await call({ action: "m_provider_link", token: ADM_T2, email: "zwei@example.com", status: "favorit" });
ok(s === 200 && tables.charge_tenant_providers.some((x) => x.tenant_id === "t2" && x.provider_id === P2 && x.status === "favorit"), "bekannten Betrieb per E-Mail als Favorit verknüpfen");
[s, d] = await call({ action: "jobs", token: TOK_P2 }); ok(nos(d).includes("AU-T2"), "Favorit sieht jetzt die t2-Aufträge");
[s, d] = await call({ action: "m_provider_link", token: ADM_T2, id: P2, status: "gesperrt" });
[s, d] = await call({ action: "jobs", token: TOK_P2 }); ok(!nos(d).includes("AU-T2"), "nach Sperre durch t2 wieder unsichtbar");

// ── Zuschlag: Kontakt und Service-Zugang beim Mandanten ──
[s, d] = await call({ action: "m_award", token: ADM_T2, bid: bid.id });
const staff = tables.charge_field_staff.at(-1), link = tables.charge_tenant_providers.find((x) => x.tenant_id === "t2" && x.provider_id === P1);
ok(s === 200 && staff?.tenant_id === "t2" && link?.staff_id === staff.id, "Zuschlag t2: Service-Zugang bei t2, Verknüpfung gespeichert (" + s + " " + (d.error || "") + ")");
ok(!tables.charge_market_providers[0].staff_id, "plattformweiter Betrieb bleibt ohne t2-Zugang");
ok(tables.charge_customers.length > 0 && tables.charge_customers.every((c) => c.tenant_id === "t2"), "CRM-Kontakte bei t2 angelegt");
[s, d] = await call({ action: "service_pin", token: TOK_P1 });
ok(s === 200 && /^\d{6}$/.test(d.pin || "") && tables.charge_field_staff.find((x) => x.id === staff.id)?.pin_hint === "••" + d.pin.slice(-2), "Service-PIN findet den t2-Zugang");
[s, d] = await call({ action: "m_award", token: ADM_HC, bid: bid.id }); ok(s === 400, "hc kann t2-Angebot nicht vergeben");
