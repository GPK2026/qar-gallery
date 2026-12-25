// charge-support (Kunden-App): Mandant aus der Station, Einstellungen je Mandant, Telegram-Routing
import { tables, rpcs } from "./mock.ts";
import { handle } from "./.build/charge-support.ts";
tables.charge_tenants = [{ id: "hc", brand: { name: "HAPPY CHARGING" }, active: true }, { id: "t2", brand: { name: "ZWEI STROM" }, active: true }, { id: "t3", brand: {}, active: false }];
tables.charge_support_config = [
  { tenant_id: "hc", key: "TELEGRAM_CHAT_ID", value: "-100111" }, { tenant_id: "hc", key: "NOTIFY_EMAIL", value: "team@hc.example" },
  { tenant_id: "hc", key: "TELEGRAM_WEBHOOK_SECRET", value: "wh-secret" }, { tenant_id: "hc", key: "CRON_SECRET", value: "cron-secret" },
  { tenant_id: "t2", key: "TELEGRAM_CHAT_ID", value: "-100222" },
];
const CC = [{ n: 1, t: "CCS", charger: 1 }, { n: 2, t: "CCS", charger: 1 }];
tables.charge_stations = [
  { id: "HC-ST1", tenant_id: "hc", project_id: "P-100", active: true, connectors: CC, chargers: [{ n: 1, label: "LS#1" }], notify_email: null },
  { id: "T2-ST1", tenant_id: "t2", project_id: "P-100", active: true, connectors: CC, chargers: [{ n: 1, label: "A" }], notify_email: null },
  { id: "T2-ST2", tenant_id: "t2", project_id: "UNIQ-7", active: true, connectors: CC, chargers: [], notify_email: null },
  { id: "T3-ST1", tenant_id: "t3", project_id: "X", active: true, connectors: CC, chargers: [] },
];
tables.charge_support_sessions = []; tables.charge_support_events = []; tables.charge_support_incidents = []; tables.charge_support_mails = []; tables.charge_support_tg_map = [];
let linkArgs: any = null;
rpcs.charge_link_customer = (a: any) => { linkArgs = a; return { id: "c1", known: false, by: "new" }; };

const call = async (body: any, h: Record<string, string> = {}) => { const r = await handle(new Request("http://x", { method: "POST", headers: h, body: JSON.stringify(body) })); return [r.status, await r.json()] as [number, any]; };
const ok = (c: boolean, m: string) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) Deno.exitCode = 1; };
const sid = (n: number) => "00000000-0000-4000-8000-" + String(9000 + n).padStart(12, "0");

let [s, d] = await call({ action: "station", station: "HC-ST1" }); ok(d.station?.id === "HC-ST1", "Station über ID");
[s, d] = await call({ action: "station", station: "P-100" }); ok(d.station === null, "doppelte Projekt-ID (zwei Betreiber) → keine Station");
[s, d] = await call({ action: "station", station: "UNIQ-7" }); ok(d.station?.id === "T2-ST2" && d.station.brand?.name === "ZWEI STROM", "eindeutige Projekt-ID → Station + Marke des Betreibers");
[s, d] = await call({ action: "station", station: "T3-ST1" }); ok(d.station === null, "gesperrter Betreiber → Station nicht verfügbar");

[s, d] = await call({ action: "event", sid: sid(1), station: "T2-ST1", cp: 1, type: "ticket_submit", lang: "de",
  data: { flow: "nostart", title: "Ladevorgang startet nicht", email: "kunde@example.com", card: "DE-ABC-123", desc: "geht nicht" } });
const inc = tables.charge_support_incidents.find((x) => x.station_id === "T2-ST1");
ok(s === 200 && d.ticketNo && inc?.tenant_id === "t2", "Störung an t2-Station bekommt Mandant t2");
ok(tables.charge_support_sessions.find((x) => x.id === sid(1))?.tenant_id === "t2", "Besuch bekommt Mandant t2");
ok(tables.charge_support_events.filter((x) => x.session_id === sid(1)).every((x) => x.tenant_id === "t2"), "Ereignisse bekommen Mandant t2");
ok(linkArgs?.p_tenant === "t2", "Kundenzuordnung mit Mandant t2");
const t2mails = tables.charge_support_mails.filter((x) => x.session_id === sid(1));
ok(t2mails.length > 0 && t2mails.every((x) => x.tenant_id === "t2"), "Mail-Protokoll mit Mandant t2");
ok(!t2mails.some((x) => String(x.recipient).includes("team@hc.example")), "t2 erbt die Empfänger von hc nicht");
ok(t2mails.some((x) => x.kind === "customer" && /ZWEI STROM/.test(x.subject)), "Kundenmail trägt die Marke des Betreibers");

[s, d] = await call({ action: "event", sid: sid(2), station: "T2-ST1", cp: 1, type: "ticket_submit", data: { title: "x" } });
ok(d.existing === true && d.ticketNo === inc.ticket_no, "zweite Meldung am selben Ladepunkt wird ergänzt");
[s, d] = await call({ action: "event", sid: sid(3), station: "HC-ST1", cp: 1, type: "ticket_submit", data: { title: "y" } });
ok(d.existing === false && tables.charge_support_incidents.find((x) => x.ticket_no === d.ticketNo)?.tenant_id === "hc", "gleicher Ladepunkt-Index bei hc → eigene Störung, Mandant hc");
[s, d] = await call({ action: "event", sid: sid(4), station: "UNBEKANNT-9", type: "page_open", data: {} });
const unk = tables.charge_support_sessions.find((x) => x.id === sid(4));
ok(s === 200 && unk?.tenant_id === "hc" && unk.station_known === false, "unbekannte Station → Plattform-Mandant, als unbekannt markiert");
[s, d] = await call({ action: "event", sid: sid(1), station: "HC-ST1", type: "page_open", data: {} }); ok(s === 400, "Besuch kann die Station nicht wechseln");

// Telegram: Antwort aus der t2-Gruppe
tables.charge_support_sessions.find((x) => x.id === sid(1)).tg_thread_id = 77;
tables.charge_support_sessions.find((x) => x.id === sid(3)).tg_thread_id = 88;
const tg = (chat: string, thread: number, text: string) => call({ message: { chat: { id: Number(chat), type: "supergroup" }, message_thread_id: thread, from: { first_name: "Tina" }, text } }, { "x-telegram-bot-api-secret-token": "wh-secret" });
[s, d] = await call({ message: { chat: { id: -100222 }, text: "hi" } }, { "x-telegram-bot-api-secret-token": "falsch" }); ok(s === 401, "Webhook mit falschem Geheimnis → 401");
await tg("-100222", 77, "Wir schicken jemanden");
ok(tables.charge_support_events.some((x) => x.session_id === sid(1) && x.type === "chat_team" && x.tenant_id === "t2"), "Antwort aus t2-Gruppe erreicht den t2-Kunden");
await tg("-100222", 88, "falscher Betreiber");
ok(!tables.charge_support_events.some((x) => x.session_id === sid(3) && x.type === "chat_team"), "t2-Gruppe kann keinem hc-Kunden schreiben");
await tg("-100999", 77, "fremde Gruppe");
ok(tables.charge_support_events.filter((x) => x.session_id === sid(1) && x.type === "chat_team").length === 1, "unbekannte Gruppe wird ignoriert");

tables.charge_support_events.forEach((x, i) => { x.id = i + 1; }); // echte DB: fortlaufende Nummern
[s, d] = await call({ action: "poll", sid: sid(1), station: "T2-ST1" }); ok(d.messages.length === 1 && d.human === true, "Kunde sieht die Team-Antwort (Live-Chat)");
[s, d] = await call({ action: "plus_one", sid: sid(5), station: "T2-ST1", cp: 1, email: "auch@example.com" });
ok(d.ok && d.reports === 3 && linkArgs.p_tenant === "t2", "„Auch betroffen“ zählt mit und ordnet im Mandanten zu");
[s, d] = await call({ action: "sweep" }); ok(s === 401, "Zeitplan ohne Schlüssel → 401");
[s, d] = await call({ action: "sweep" }, { "x-cron-key": "cron-secret" }); ok(s === 200 && typeof d.sent === "number", "Zeitplan mit Schlüssel läuft");
