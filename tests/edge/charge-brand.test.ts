// Branding je Mandant (Whitelabel Schritt 4): Pflege in charge-admin, Anzeige in Service-App und Börse
import { tables, storageLog } from "./mock.ts";
import { handle as admin } from "./.build/charge-admin.ts";
import { handle as field } from "./.build/charge-field.ts";
import { handle as market } from "./.build/charge-market.ts";
import { hashPassword } from "../../supabase/functions/_shared/admin-auth.ts";

tables.charge_tenants = [
  { id: "hc", name: "Happy Charging", brand: { name: "HAPPY CHARGING" }, active: true, market_mode: "connected" },
  { id: "t2", name: "Zwei", brand: { name: "ZWEI STROM" }, active: true, market_mode: "connected" },
];
tables.charge_support_config = [{ tenant_id: "hc", key: "HOTLINE", value: "+49 211 95599332" }, { tenant_id: "hc", key: "FIELD_GEO_MODE", value: "aus" }];
const U = (n: string) => "00000000-0000-4000-8000-0000000000" + n;
tables.charge_admin_users = [
  { id: U("a1"), tenant_id: "t2", email: "chefin@t2.example", role: "admin", active: true, approval: "ok", pw_hash: await hashPassword("chefin-passwort-1") },
  { id: U("d1"), tenant_id: "t2", email: "dispo@t2.example", role: "dispo", active: true, approval: "ok", pw_hash: await hashPassword("dispo-passwort-1") },
];
tables.charge_stations = [{ id: "T2-ST1", tenant_id: "t2", project_id: "P2", active: true, connectors: [{ n: 1 }], chargers: [] }];
const now = new Date().toISOString(), fut = new Date(Date.now() + 864e5).toISOString();
tables.charge_market_jobs = [{ id: U("j1"), tenant_id: "t2", job_no: "AU-T2", title: "T2", title_public: "Wartung", status: "offen", is_sim: false, published_at: now, bid_deadline: fut, qualifications: [], invite: [], photos: [], visibility: "public" }];
for (const t of ["charge_field_staff", "charge_market_bids", "charge_market_providers", "charge_tenant_providers", "charge_market_changes", "charge_market_ratings"]) tables[t] ??= [];

let ipN = 0;
const mk = (h: any) => async (body: any) => { const r = await h(new Request("http://x", { method: "POST", headers: { "x-forwarded-for": "10.1.0." + (++ipN % 250) }, body: JSON.stringify(body) })); return [r.status, await r.json().catch(() => ({}))] as [number, any]; };
const A = mk(admin), F = mk(field), M = mk(market);
const ok = (c: boolean, m: string) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) Deno.exitCode = 1; };
const t2 = () => tables.charge_tenants.find((t) => t.id === "t2");

let [s, d] = await A({ action: "login", email: "chefin@t2.example", password: "chefin-passwort-1" }); const ADM = d.token;
[s, d] = await A({ action: "login", email: "dispo@t2.example", password: "dispo-passwort-1" }); const DISPO = d.token;
[s, d] = await A({ action: "login", password: "x" }); // (kein gemeinsames Passwort hinterlegt)

[s, d] = await A({ action: "brand_get", token: DISPO }); ok(s === 200 && d.brand.name === "ZWEI STROM" && d.brand.color === "#0a8f5a", "Marke lesen (auch Disposition), mit Standardfarben");
[s, d] = await A({ action: "brand_save", token: DISPO, brand: { name: "X" } }); ok(s === 403, "nur Administratoren ändern die Marke");
[s, d] = await A({ action: "brand_save", token: ADM, brand: { name: "Zwei <b>Strom</b>", color: "#1D4ED8", accent: "rot", hotline: "+49 30 123456<script>", privacy_url: "javascript:alert(1)", imprint_url: "https://zwei.example/impressum", logo: "https://evil.example/x.png", email: "kontakt@zwei.example" } });
const b = t2().brand;
ok(s === 200 && b.name === "Zwei bStrom/b" && b.color === "#1d4ed8" && b.accent === "#F08C00", "Name ohne HTML, gültige Farbe übernommen, ungültige → Standard");
ok(b.hotline === "+49 30 123456" && b.privacy_url === "" && b.imprint_url === "https://zwei.example/impressum" && b.email === "kontakt@zwei.example", "Hotline bereinigt, nur https-Links");
ok(b.logo === null, "fremde Logo-Adresse wird nicht übernommen");
ok(tables.charge_support_config.some((c) => c.tenant_id === "t2" && c.key === "HOTLINE" && c.value === "+49 30 123456"), "Hotline auch für Kunden-Mails/KI-Chat (Einstellung) gespeichert");
ok(tables.charge_tenants.find((t) => t.id === "hc").brand.name === "HAPPY CHARGING" && tables.charge_support_config.find((c) => c.tenant_id === "hc" && c.key === "HOTLINE").value === "+49 211 95599332", "andere Betreiber unverändert");

// Logo
[s, d] = await A({ action: "brand_logo", token: ADM, data: "data:image/svg+xml;base64," + btoa("<svg onload=alert(1)>") }); ok(s === 400, "SVG-Logo abgelehnt");
[s, d] = await A({ action: "brand_logo", token: ADM, data: "data:image/png;base64," + btoa("kein png") }); ok(s === 400, "Datei ohne PNG-Kennung abgelehnt");
const png = "data:image/png;base64," + btoa(String.fromCharCode(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3));
[s, d] = await A({ action: "brand_logo", token: ADM, data: png });
ok(s === 200 && /\/charge-public\/brands\/t2-[0-9a-f]{8}\.png$/.test(d.logo) && t2().brand.logo === d.logo && t2().brand.name === "Zwei bStrom/b", "PNG-Logo gespeichert (Pfad je Betreiber), übrige Marke bleibt");
const firstLogo = d.logo;
[s, d] = await A({ action: "brand_logo", token: ADM, data: png });
ok(storageLog.some((x) => x[0] === "remove" && String(x[2]).includes(firstLogo.split("/charge-public/")[1])), "altes Logo wird beim Ersetzen gelöscht");
const secondLogo = d.logo;
[s, d] = await A({ action: "brand_save", token: ADM, brand: { logo: secondLogo, color: "#123456" } }); ok(s === 200 && t2().brand.logo === secondLogo && t2().brand.color === "#123456", "eigenes Logo bleibt beim Speichern erhalten");
[s, d] = await A({ action: "me", token: DISPO }); ok(s === 200 && d.brand.color === "#123456" && d.brand.logo === t2().brand.logo, "Dashboard bekommt die Marke über „me“");

// Service-App: Marke aus der Station
[s, d] = await F({ action: "brand", station: "T2-ST1" }); ok(s === 200 && d.brand.name === "Zwei bStrom/b" && d.brand.color === "#123456", "Service-App: Marke über die Station");
[s, d] = await F({ action: "brand", station: "XX-UNBEKANNT" }); ok(s === 200 && d.brand.name === "HAPPY CHARGING", "unbekannte Station → Plattform-Marke");

// Auftragsbörse: Auftraggeber je Auftrag
[s, d] = await M({ action: "jobs" }); ok(s === 200 && d.jobs?.[0]?.operator === "Zwei bStrom/b", "Börse zeigt den Auftraggeber");
