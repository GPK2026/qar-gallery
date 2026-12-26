// SUPABASE EDGE FUNCTION — Simulation mit KI-Agenten (Kunden, Admin, Dienstleister, Field-Service)
//
// Jede Persona ist ein Claude-Agent mit Rolle, Charakter und Werkzeugen. Die Werkzeuge rufen die ECHTEN
// Schnittstellen auf (charge-support, charge-admin, charge-field, charge-market) – mit SIM-Token:
//   • alle erzeugten Daten sind als SIM markiert (is_sim) und mit einem Klick löschbar
//   • Mails/Telegram werden nicht versendet, sondern nur protokolliert
//   • SIM-Agenten sehen und ändern ausschließlich SIM-Daten
// Ablauf schrittweise (das Dashboard ruft „step“ wiederholt auf), alles wird live protokolliert.
//
// Dashboard (Admin-Token): catalog · start · step · runs · run · stop · cleanup
//
// Mandanten (Whitelabel, laden/WHITELABEL.md): Die Simulation ist vorerst der Plattform (hc)
// vorbehalten. Alle Abfragen laufen über einen auf hc begrenzten Datenbank-Client – so kann
// weder ein Lauf noch das Aufräumen Daten anderer Mandanten berühren.

import { createClient } from "npm:@supabase/supabase-js@2";
import { adminContext, mayDo, denied } from "../_shared/admin-auth.ts";

const ORIGINS = ["https://qar.gallery", "https://www.qar.gallery", "http://localhost:3000", "http://localhost:8765"];
const enc = new TextEncoder();
const hex = (b: ArrayBuffer) => Array.from(new Uint8Array(b)).map((x) => x.toString(16).padStart(2, "0")).join("");
const sha256 = async (s: string) => hex(await crypto.subtle.digest("SHA-256", enc.encode(s)));
const keys: Record<string, CryptoKey> = {};
async function hmac(scope: string, s: string) {
  if (!keys[scope]) keys[scope] = await crypto.subtle.importKey("raw", await crypto.subtle.digest("SHA-256", enc.encode(scope + ":" + Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"))), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(await crypto.subtle.sign("HMAC", keys[scope], enc.encode(s)));
}
const b64u = (s: string) => btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64u = (s: string) => atob(s.replace(/-/g, "+").replace(/_/g, "/"));
async function makeToken(scope: string, data: Record<string, unknown>, ttl = 6 * 3600_000) { const p = b64u(JSON.stringify({ e: Date.now() + ttl, ...data })); return p + "." + await hmac(scope, p); }
async function readToken(scope: string, t: unknown): Promise<any> {
  if (typeof t !== "string" || !t.includes(".") || t.length > 400) return null;
  const [p, s] = t.split(".");
  if (s !== await hmac(scope, p)) return null;
  try { const o = JSON.parse(unb64u(p)); return o.e > Date.now() ? o : null; } catch { return null; }
}
const DAY = 864e5;
const today = (d = 0) => new Date(Date.now() + d * DAY).toISOString().slice(0, 10);
const clip = (v: unknown, n = 2400) => { const s = typeof v === "string" ? v : JSON.stringify(v); return s.length > n ? s.slice(0, n) + " …[gekürzt]" : s; };
// Platzhalter-Nachweis (kleines PDF) für Registrierungen
const pdf = (title: string) => "data:application/pdf;base64," + btoa(`%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj 3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 120]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>endobj 4 0 obj<</Length 60>>stream\nBT /F1 12 Tf 20 60 Td (SIM-Nachweis: ${title.replace(/[()\\]/g, "").slice(0, 30)}) Tj ET\nendstream endobj 5 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF`);

// ── Personas: je Rolle 1–2 Agenten ─────────────────────────────────────────
type Persona = { key: string; name: string; group: string; role: "kunde" | "dispo" | "pruefer" | "anbieter" | "field"; who: string; char: string;
  company?: string; contact?: string; cats?: string[]; certs?: string[]; crefo?: number | null; city?: string; zip?: string; fieldRole?: string; email?: string; phone?: string; card?: string; emsp?: string };
const PERSONAS: Persona[] = [
  { key: "kunde_laura", group: "Kunden", role: "kunde", name: "Laura Becker (SIM)", who: "Privatkundin, fährt einen VW ID.3, nutzt die Säule zum ersten Mal",
    char: "ungeduldig, technisch wenig versiert, liest Texte nur grob, tippt am Handy, schreibt kurze Sätze", email: "laura.becker@sim.invalid", phone: "+49 151 0000001" },
  { key: "kunde_demir", group: "Kunden", role: "kunde", name: "Murat Demir (SIM)", who: "Fuhrparkleiter einer Logistikfirma (gewerblich, Flottenkarten), lädt Transporter",
    char: "sachlich, erwartet schnelle Lösungen und Rückmeldung, nennt Kartennummer und Firma", email: "m.demir@sim.invalid", phone: "+49 160 0000002", card: "DE-SIM-F00042-7", emsp: "EnBW mobility+" },
  { key: "dispo_sabine", group: "Admin", role: "dispo", name: "Sabine Wolff (SIM)", who: "Disponentin im Backoffice: sichtet Störungen und Mängel, schreibt Aufträge aus, vergibt sie und schließt ab",
    char: "strukturiert, achtet auf Kosten, Fristen und klare Auftragstexte; prüft die vorgeschlagenen Nachweise kritisch, bevor sie bestätigt" },
  { key: "pruefer_jonas", group: "Admin", role: "pruefer", name: "Jonas Hartmann (SIM)", who: "Backoffice-Prüfer: prüft neue Betriebe (Nachweise, Gültigkeit, Creditreform) und gibt sie frei oder sperrt sie",
    char: "gründlich und regeltreu; gibt nur frei, wenn Pflichtnachweise vorliegen und die Bonität gut ist (Index ≤ 249)" },
  { key: "tech_nordlicht", group: "Techniker", role: "anbieter", name: "Elektro Nordlicht GmbH (SIM)", company: "Elektro Nordlicht GmbH (SIM)", contact: "Kai Petersen", cats: ["technik", "elektro"],
    certs: ["gewerbe", "haftpflicht", "elektro", "hv", "hersteller:alpitronic", "dguv"], crefo: 182, city: "Berlin", zip: "10969",
    who: "Elektrofachbetrieb mit 12 Mitarbeitern, Alpitronic-Servicepartner", char: "erfahren, kalkuliert realistisch (Stundensatz 85–95 €), schreibt kurze, präzise Angebote" },
  { key: "tech_volt", group: "Techniker", role: "anbieter", name: "Volt & Söhne e.K. (SIM)", company: "Volt & Söhne e.K. (SIM)", contact: "Rainer Volt", cats: ["technik"],
    certs: ["gewerbe", "haftpflicht", "elektro"], crefo: 318, city: "Potsdam", zip: "14467",
    who: "kleiner Elektrobetrieb, wenig Erfahrung mit DC-Schnellladern", char: "bietet günstig, ist ungeduldig mit Formularen, versteht nicht sofort, warum er nicht bieten darf" },
  { key: "svc_chargecare", group: "Servicefirma", role: "anbieter", name: "ChargeCare Service GmbH (SIM)", company: "ChargeCare Service GmbH (SIM)", contact: "Nina Albrecht", cats: ["fremdfirma", "technik"],
    certs: ["gewerbe", "haftpflicht", "elektro", "hv", "hersteller:alpitronic", "hersteller:abb", "scc", "software:monta"], crefo: 205, city: "Hamburg", zip: "20097",
    who: "überregionale Servicefirma für HPC-Ladeparks", char: "professionell, etwas teurer, bietet Pauschalen inkl. Anfahrt, nennt Reaktionszeiten" },
  { key: "elek_weber", group: "Elektrofachkraft", role: "anbieter", name: "Prüfdienst Weber (SIM)", company: "Prüfdienst Weber (SIM)", contact: "Thomas Weber", cats: ["elektro"],
    certs: ["gewerbe", "haftpflicht", "elektro", "dguv"], crefo: 231, city: "Berlin", zip: "12099",
    who: "Ein-Mann-Prüfdienst für DGUV-V3-Prüfungen", char: "pedantisch, fragt nach Umfang (Anzahl Ladepunkte), bietet je Ladepunkt kalkuliert pauschal" },
  { key: "fol_wrapwerk", group: "Folierer", role: "anbieter", name: "WrapWerk Folientechnik (SIM)", company: "WrapWerk Folientechnik (SIM)", contact: "Lena Kraus", cats: ["folierung"],
    certs: ["gewerbe", "haftpflicht", "folierung", "arbeitshoehe"], crefo: 199, city: "Leipzig", zip: "04109",
    who: "Werbetechnik-Betrieb, 3M-zertifizierter Verarbeiter", char: "kreativ, fragt nach Druckdaten und Maßen, bietet pauschal je Säule" },
  { key: "fol_klebekunst", group: "Folierer", role: "anbieter", name: "Klebekunst UG (SIM)", company: "Klebekunst UG (SIM)", contact: "Dennis Klein", cats: ["folierung"],
    certs: ["gewerbe"], crefo: null, city: "Berlin", zip: "13353",
    who: "junges Start-up, ohne Versicherungsnachweis und ohne Crefonummer", char: "motiviert, aber unorganisiert; liest Hinweise nicht genau" },
  { key: "rein_glanz", group: "Reinigung", role: "anbieter", name: "Glanzpunkt Facility (SIM)", company: "Glanzpunkt Facility (SIM)", contact: "Svetlana Petrova", cats: ["reinigung"],
    certs: ["gewerbe", "haftpflicht"], crefo: 240, city: "Berlin", zip: "10247", who: "Gebäudereinigung und Hausmeisterdienst", char: "freundlich, bietet niedrige Stundensätze (35–42 €)" },
  { key: "foto_lichtblick", group: "Fotograf", role: "anbieter", name: "Lichtblick Fotografie (SIM)", company: "Lichtblick Fotografie (SIM)", contact: "Jana Licht", cats: ["fotograf"],
    certs: ["gewerbe", "haftpflicht", "drohne"], crefo: 210, city: "Berlin", zip: "10435", who: "Architektur- und Drohnenfotografin", char: "detailverliebt, fragt nach Tageszeit und Nutzungsrechten" },
  { key: "sec_nachtwache", group: "Security", role: "anbieter", name: "Nachtwache Sicherheitsdienst (SIM)", company: "Nachtwache Sicherheitsdienst (SIM)", contact: "Oliver Brandt", cats: ["security"],
    certs: ["gewerbe", "haftpflicht", "bewachung"], crefo: 262, city: "Berlin", zip: "12043", who: "Wach- und Streifendienst", char: "direkt, bietet Stundensätze um 30 €" },
  { key: "it_ocppworks", group: "IT / Backend", role: "anbieter", name: "OCPP Works GmbH (SIM)", company: "OCPP Works GmbH (SIM)", contact: "Felix Brenner", cats: ["it"],
    certs: ["gewerbe", "haftpflicht", "it_ocpp", "software:monta"], crefo: 190, city: "München", zip: "80331", who: "Backend- und OCPP-Spezialisten (remote)", char: "technisch, fragt nach Logs und Backend-Zugang, bietet nach Stunden" },
  { key: "lief_express", group: "Lieferant", role: "anbieter", name: "Ersatzteil-Express (SIM)", company: "Ersatzteil-Express (SIM)", contact: "Björn Hansen", cats: ["lief_hardware", "lief_material"],
    certs: ["gewerbe", "haftpflicht"], crefo: 225, city: "Hannover", zip: "30159", who: "Großhändler für Ladekabel, Stecker und Ersatzteile", char: "verkäuferisch, nennt Lieferzeiten" },
  { key: "field_tom", group: "Techniker intern (Service-App)", role: "field", name: "Tom Krüger (SIM)", company: "HAPPY CHARGING Technik (SIM)", fieldRole: "technik",
    who: "interner Techniker, macht Rundgänge und behebt Störungen über die Service-App", char: "praktisch, füllt Checklisten zügig aus, meldet Mängel mit kurzen Notizen" },
  { key: "field_autohaus", group: "Standortpartner (Service-App)", role: "field", name: "Petra Schmidt (SIM)", company: "Autohaus Schmidt (SIM)", fieldRole: "autohaus",
    who: "Mitarbeiterin des Autohauses am Standort, meldet Auffälligkeiten", char: "hilfsbereit, aber technisch Laie; beschreibt Probleme umgangssprachlich" },
  { key: "field_stadtnetz", group: "Netzbetreiber (Service-App)", role: "field", name: "Ralf Ostermann (SIM)", company: "Stadtnetz Berlin (SIM)", fieldRole: "vnb",
    who: "Netzmonteur des Verteilnetzbetreibers", char: "knapp, fachlich, meldet Netzthemen und Abschaltungen" },
];
const P = (k: string) => PERSONAS.find((p) => p.key === k)!;

// ── Szenarien: Phasen = (Agent, Ziel) ──────────────────────────────────────
type Phase = { a: string; goal: string };
const REG = (k: string): Phase => ({ a: k, goal: "Registriere deinen Betrieb in der Auftragsbörse (Werkzeug register – falls schon registriert, wirst du angemeldet). Lade deine Nachweise hoch, prüfe danach mit me(), ob du bieten darfst, und melde unklare Hinweise als finding." });
const BID = (k: string, what: string): Phase => ({ a: k, goal: `Sieh dir die offenen Aufträge an (jobs) und öffne ${what} (job). Wenn du bieten darfst und der Auftrag zu dir passt, gib ein realistisches Angebot ab (pauschal ODER Stundensatz mit geschätzten Stunden, frühester Termin, kurze Anmerkung). Wenn du nicht bieten darfst: lies die Gründe, versuche sie zu verstehen und melde, ob die Erklärung verständlich ist.` });
const SCENARIOS: Record<string, { label: string; desc: string; phases: Phase[] }> = {
  stoerung: { label: "Störung: Kunde → Ausschreibung → Reparatur", desc: "Zwei Kunden melden Probleme, die Disposition schreibt aus, Prüfer gibt Betriebe frei, Techniker bieten, Zuschlag, Reparatur per Service-App, Abschluss mit Bewertung.",
    phases: [
      { a: "kunde_laura", goal: "Du stehst an der Ladesäule, der Ladevorgang startet nicht. Hole dir die Standortinfos (station_info), probiere den KI-Chat mit 1–2 Fragen und melde dann eine Störung an einem CCS-Ladepunkt mit deiner E-Mail." },
      { a: "kunde_demir", goal: "Deine Flottenkarte wird an einem anderen Ladepunkt nicht erkannt. Melde das als Störung (Problem card) mit Kartennummer, Anbieter, Firma und E-Mail. Wenn am gleichen Ladepunkt schon eine Störung offen ist, nutze plus_one." },
      { a: "dispo_sabine", goal: "Sichte die offenen Störungen (incidents). Nimm die Störung von Laura: setze sie auf „in_arbeit“ mit Notiz, lege daraus einen Auftrag an (market_prefill), prüfe die vorgeschlagenen Nachweise kritisch (passen sie zu Hardware/Software und Aufgabe?), ergänze/entferne begründet, bestätige sie (quals_confirmed) und schreibe mit Angebotsfrist in 2 Tagen aus (market_save + market_publish)." },
      REG("tech_nordlicht"), REG("tech_volt"), REG("svc_chargecare"),
      { a: "pruefer_jonas", goal: "Prüfe alle neuen Betriebe (providers status neu): öffne jeden (provider), hole die Creditreform-Auskunft (crefo_lookup mit der Crefonummer), markiere plausible Nachweise als geprüft, trage Index und Prüfdatum ein und gib frei – oder lasse sie in Prüfung/sperre mit Begründung, wenn Pflichtnachweise fehlen oder der Index über 249 liegt." },
      BID("tech_nordlicht", "die ausgeschriebene Störung"), BID("tech_volt", "die ausgeschriebene Störung"), BID("svc_chargecare", "die ausgeschriebene Störung"),
      { a: "dispo_sabine", goal: "Öffne den ausgeschriebenen Auftrag (market_jobs, market_job), vergleiche die Angebote (Preis, ≈ Gesamtkosten, Bewertung, Bonität, Voraussetzungen) und erteile dem sinnvollsten Angebot den Zuschlag (market_award). Begründe kurz." },
      { a: "@winner", goal: "Du hast den Zuschlag. Melde dich im Service-Zugang an (field_login), öffne den Standort (field_home), starte die passende Checkliste zur Störungsbehebung und schicke sie ab (field_submit) – mit realistischer Arbeitszeit, Anfahrt, ggf. Material und resolve=true für das Ticket." },
      { a: "dispo_sabine", goal: "Prüfe, ob die Störung erledigt ist (incident), markiere den Auftrag als erledigt und bewerte den Betrieb (market_done)." },
    ] },
  folierung: { label: "Folierung: freier Auftrag", desc: "Freier Auftrag Neufolierung, zwei Folierer (einer ohne Nachweise), Prüfung, Angebote, Zuschlag.",
    phases: [
      { a: "dispo_sabine", goal: "Lege einen freien Auftrag an: Neufolierung von 2 Ladesäulen im neuen Corporate Design am Standort (Kategorie folierung, Abrechnung pauschal). Hole Vorschläge (market_suggest), prüfe und bestätige die Nachweise, Frist in 3 Tagen, ausschreiben." },
      REG("fol_wrapwerk"), REG("fol_klebekunst"),
      { a: "pruefer_jonas", goal: "Prüfe die neuen Folierer (providers status neu) gründlich: Nachweise, Crefo-Auskunft, freigeben oder begründet in Prüfung lassen." },
      BID("fol_wrapwerk", "den Folierungs-Auftrag"), BID("fol_klebekunst", "den Folierungs-Auftrag"),
      { a: "dispo_sabine", goal: "Vergleiche die Angebote zum Folierungs-Auftrag und erteile den Zuschlag. Markiere ihn danach als erledigt mit Bewertung." },
    ] },
  wartung: { label: "Wartung: DGUV-V3-Prüfung", desc: "Checkliste DGUV zur Vergabe, Prüfdienst und Techniker bieten, Prüfung per Service-App.",
    phases: [
      { a: "dispo_sabine", goal: "Suche die DGUV-Checkliste (checklists) und stelle sie für den Standort zur Vergabe (market_prefill type checkliste). Prüfe die Nachweise (DGUV, Elektro, Hersteller?), bestätige, Frist in 2 Tagen, ausschreiben." },
      REG("elek_weber"), REG("tech_nordlicht"),
      { a: "pruefer_jonas", goal: "Prüfe neue Betriebe (providers status neu) und gib geeignete frei." },
      BID("elek_weber", "die DGUV-Prüfung"), BID("tech_nordlicht", "die DGUV-Prüfung"),
      { a: "dispo_sabine", goal: "Vergleiche die Angebote zur DGUV-Prüfung und erteile den Zuschlag." },
      { a: "@winner", goal: "Melde dich im Service-Zugang an, öffne den Standort und führe die DGUV-Checkliste durch (field_submit) – mit realistischen Messwerten bzw. k. A., Arbeitszeit und Anfahrt." },
    ] },
  vorort: { label: "Vor Ort: Service-App & Standortpartner", desc: "Interner Techniker macht einen Rundgang, Autohaus und Netzbetreiber melden Auffälligkeiten, Kundin meldet Verschmutzung, Disposition sichtet.",
    phases: [
      { a: "field_tom", goal: "Melde dich an (field_login), öffne den Standort (field_home) und führe die Sichtprüfung durch (field_submit). Dabei fällt dir an einem Charger ein beschädigtes Kabel auf – setze diesen Punkt auf nicht ok mit Notiz." },
      { a: "field_autohaus", goal: "Melde dich an, schau dir den Standort an und melde einen Mangel: die Beschilderung „Nur für E-Fahrzeuge“ ist umgefahren (field_report_defect, Priorität passend)." },
      { a: "field_stadtnetz", goal: "Melde dich an und melde eine geplante Netzabschaltung als Störung „Standort allgemein“ (field_report_incident) mit Datum und Uhrzeit." },
      { a: "kunde_laura", goal: "Am Standort liegt viel Müll und eine Leuchte flackert. Melde das über die Kundenseite (report_site_issue)." },
      { a: "dispo_sabine", goal: "Sichte die neuen Mängel (defects) und Störungen: priorisiere sie, setze Fälligkeiten/Status mit Notiz. Schreibe den dringendsten passenden Mangel aus (market_prefill type mangel), prüfe und bestätige die Nachweise und veröffentliche." },
    ] },
  dienstleister: { label: "Dienstleister-Mix", desc: "Reinigung, Fotos mit Drohne, Bewachung, Backend-Problem und Ersatzteile – fünf Betriebe, Prüfung, Angebote, Zuschläge.",
    phases: [
      { a: "dispo_sabine", goal: "Lege vier freie Aufträge an und schreibe sie aus (je market_suggest, Nachweise prüfen/bestätigen, Frist 2 Tage): 1) Grundreinigung des Standorts (reinigung, stundensatz), 2) Fotos inkl. Drohnen-Luftbild (fotograf, pauschal), 3) Nachtbewachung nach Vandalismus 3 Nächte (security, stundensatz), 4) Ersatz von 2 CCS-Ladekabeln liefern (lief_hardware, pauschal)." },
      REG("rein_glanz"), REG("foto_lichtblick"), REG("sec_nachtwache"), REG("it_ocppworks"), REG("lief_express"),
      { a: "pruefer_jonas", goal: "Prüfe alle neuen Betriebe (providers status neu) inkl. Crefo-Auskunft und gib geeignete frei, andere begründet nicht." },
      BID("rein_glanz", "den Reinigungs-Auftrag"), BID("foto_lichtblick", "den Foto-Auftrag"), BID("sec_nachtwache", "den Bewachungs-Auftrag"), BID("lief_express", "den Ersatzteil-Auftrag"), BID("it_ocppworks", "einen passenden Auftrag"),
      { a: "dispo_sabine", goal: "Gehe alle ausgeschriebenen Aufträge durch und erteile, wo sinnvoll, den Zuschlag. Wo niemand bieten durfte, notiere warum (finding) und brich ggf. ab (market_cancel)." },
    ] },
};
SCENARIOS.alle = { label: "Alle Rollen (lang)", desc: "Alle Szenarien nacheinander – alle Personas kommen vor.",
  phases: [...SCENARIOS.stoerung.phases, ...SCENARIOS.vorort.phases, ...SCENARIOS.folierung.phases, ...SCENARIOS.dienstleister.phases, ...SCENARIOS.wartung.phases] };

// ── Werkzeuge je Rolle ─────────────────────────────────────────────────────
const T = (name: string, description: string, props: Record<string, any> = {}, required: string[] = []) => ({ name, description, input_schema: { type: "object", properties: props, required } });
const S = { type: "string" }, N = { type: "number" }, B = { type: "boolean" };
const COMMON = [
  T("finding", "Auffälligkeit melden: Fehler, unverständlicher Text, fehlende Funktion, unlogischer Ablauf, Verbesserungsidee. Bitte konkret.", { severity: { type: "string", enum: ["idee", "ux", "fehler", "kritisch"] }, area: S, text: S }, ["severity", "text"]),
  T("done", "Ziel dieser Phase erreicht (oder nicht erreichbar). Kurze Zusammenfassung, was du getan hast und was dir auffiel.", { summary: S }, ["summary"]),
];
const TOOLS: Record<string, any[]> = {
  kunde: [
    T("station_info", "Standortinfos wie in der Kunden-App (Ladepunkte, gestörte Ladepunkte, Parken, Tarife)."),
    T("chat", "Frage an den KI-Support-Chat der Kunden-App.", { connector: N, message: S }, ["message"]),
    T("report_problem", "Störung am Ladepunkt melden. flow: nostart (startet nicht), abort (bricht ab), card (Karte/App wird nicht erkannt), credit (Kreditkarte/Terminal), stuck (Stecker steckt fest), danger (Beschädigung/Gefahr), other.",
      { connector: N, flow: { type: "string", enum: ["nostart", "abort", "card", "credit", "stuck", "danger", "other"] }, title: S, description: S, email: S, phone: S, card: S, emsp: S, company: S }, ["connector", "flow", "description"]),
    T("plus_one", "„Betrifft mich auch“ zu einer bereits offenen Störung am Ladepunkt.", { connector: N, email: S }, ["connector"]),
    T("report_site_issue", "Standort-Meldung (kein Ladepunkt-Defekt): dirty (verschmutzt), light (Beleuchtung), blocked (zugeparkt), access (Zufahrt), parking, sanitary, billing (Abrechnung), other.",
      { flow: { type: "string", enum: ["dirty", "light", "blocked", "access", "parking", "sanitary", "billing", "other"] }, title: S, description: S, spot: S, email: S }, ["flow", "description"]),
  ],
  dispo: [
    T("incidents", "Störungen im Dashboard.", { filter: { type: "string", enum: ["open", "all"] } }),
    T("incident", "Störungsakte öffnen.", { ticket_no: S }, ["ticket_no"]),
    T("update_incident", "Störung Status/Notiz setzen.", { ticket_no: S, status: { type: "string", enum: ["neu", "in_arbeit", "erledigt"] }, note: S }, ["ticket_no", "status"]),
    T("defects", "Mängel-Liste (offen)."),
    T("update_defect", "Mangel bearbeiten.", { id: S, status: { type: "string", enum: ["offen", "in_arbeit", "behoben"] }, priority: { type: "string", enum: ["A", "B", "C"] }, due_at: S, note: S }, ["id"]),
    T("checklists", "Checklisten (Wartung/Prüfung) auflisten."),
    T("market_prefill", "Auftrag aus Störung/Mangel/Checkliste vorbereiten – liefert Entwurf inkl. vorgeschlagener Nachweise mit Begründung (aus Hardware/Software-Inventar und Aufgabe).",
      { type: { type: "string", enum: ["stoerung", "mangel", "checkliste"] }, ref: S, station: S }, ["type", "ref"]),
    T("market_suggest", "Nachweis-Vorschläge für einen (freien) Auftragsentwurf berechnen.", { job: { type: "object" } }, ["job"]),
    T("market_save", "Auftrag speichern (neu ohne id). Felder: title, description, station_id, location_public, category, price_type (fix|stunde|offen), desired_from, desired_to, bid_deadline (ISO), price_hint, qualifications (Liste Schlüssel), quals_suggested, quals_confirmed (true = Admin hat Nachweise geprüft), source_type, source_ref, recurring_days.",
      { job: { type: "object" } }, ["job"]),
    T("market_publish", "Auftrag ausschreiben (benötigt Frist und bestätigte Nachweise).", { id: S }, ["id"]),
    T("market_jobs", "Aufträge der Börse.", { status: S }),
    T("market_job", "Auftrag mit allen Angeboten (Preis, Bewertung, Bonität, Voraussetzungen).", { id: S }, ["id"]),
    T("market_award", "Zuschlag für ein Angebot erteilen.", { bid_id: S, force: B }, ["bid_id"]),
    T("market_done", "Vergebenen Auftrag als erledigt markieren und bewerten (1–5).", { id: S, quality: N, punctuality: N, communication: N, comment: S }, ["id"]),
    T("market_cancel", "Auftrag zurückziehen.", { id: S }, ["id"]),
  ],
  pruefer: [
    T("providers", "Betriebe der Auftragsbörse.", { status: { type: "string", enum: ["neu", "geprueft", "gesperrt"] } }),
    T("provider", "Betrieb öffnen (Angaben, Nachweise, Status).", { id: S }, ["id"]),
    T("crefo_lookup", "Creditreform-Bonitätsauskunft zur Crefonummer abrufen (Bonitätsindex 100–600, ≤ 249 = gut).", { crefo_no: S }, ["crefo_no"]),
    T("provider_set", "Betrieb aktualisieren: status (neu|geprueft|gesperrt), status_note, crefo_no, crefo_index, crefo_checked_at (YYYY-MM-DD), certs [{id, verified, valid_until, remove}].",
      { id: S, status: S, status_note: S, crefo_no: S, crefo_index: N, crefo_checked_at: S, certs: { type: "array", items: { type: "object" } } }, ["id"]),
  ],
  anbieter: [
    T("register", "Betrieb registrieren (Firmendaten und Nachweise kommen aus deinem Profil) oder anmelden, falls schon vorhanden.", { about: S }),
    T("me", "Eigenes Profil, Prüfstatus und ob du bieten darfst (inkl. Gründe)."),
    T("jobs", "Offene Aufträge (öffentliche Liste)."),
    T("job", "Auftrag öffnen (Details nur für freigegebene Betriebe).", { id: S }, ["id"]),
    T("bid", "Angebot abgeben/ändern.", { job_id: S, price_type: { type: "string", enum: ["fix", "stunde"] }, price: N, hours_est: N, earliest_date: S, note: S }, ["job_id", "price_type", "price"]),
    T("withdraw", "Angebot zurückziehen.", { job_id: S }, ["job_id"]),
    T("my", "Meine Angebote und Aufträge."),
  ],
  field: [
    T("field_login", "Im Service-Zugang mit deiner PIN anmelden."),
    T("field_home", "Standort im Service-Zugang öffnen: Checklisten (mit Prüfpunkten), offene Störungen, Mängel, Termine."),
    T("field_submit", "Checkliste abschicken. answers: [{id, ok:true|false, value, na:true, note}] passend zu den Prüfpunkten. work_minutes = tatsächliche Arbeitszeit.",
      { checklist_id: S, answers: { type: "array", items: { type: "object" } }, work_minutes: N, travel_minutes: N, km: N, material_text: S, material_cost: N, notes: S, ticket_no: S, resolve: B, defect_id: S, charger: N, connector: N }, ["checklist_id", "answers"]),
    T("field_report_defect", "Mangel melden.", { title: S, desc: S, priority: { type: "string", enum: ["A", "B", "C"] }, charger: N, connector: N }, ["title", "desc"]),
    T("field_report_incident", "Störung melden (connector 0 = Standort allgemein).", { connector: N, title: S, desc: S }, ["title", "desc"]),
    T("field_resolve_defect", "Mangel als behoben/in Arbeit melden.", { id: S, status: { type: "string", enum: ["behoben", "in_arbeit"] }, note: S }, ["id"]),
  ],
};
const toolsFor = (p: Persona, st: any) => [...(TOOLS[p.role] || []), ...(p.role === "anbieter" && st.creds?.[p.key]?.pin ? TOOLS.field : []), ...COMMON];

// ── Mandanten ──────────────────────────────────────────────────────────
const PLATFORM = "hc";
const GLOBAL_TABLES = new Set(["charge_tenants", "charge_market_providers"]);
function scopeTenant(db: any, tenant: string) {
  const withT = (p: any) => (Array.isArray(p) ? p.map((r) => ({ ...r, tenant_id: tenant })) : { ...p, tenant_id: tenant });
  return new Proxy(db, {
    get(target, prop) {
      if (prop !== "from") { const v = target[prop]; return typeof v === "function" ? v.bind(target) : v; }
      return (table: string) => {
        const q = target.from(table);
        if (GLOBAL_TABLES.has(table) || !String(table).startsWith("charge_")) return q;
        return new Proxy(q, {
          get(qt, qp) {
            const v = qt[qp];
            if (qp === "select" || qp === "update" || qp === "delete") return (...a: any[]) => v.apply(qt, a).eq("tenant_id", tenant);
            if (qp === "insert" || qp === "upsert") return (p: any, o: any) => v.call(qt, withT(p), o);
            return typeof v === "function" ? v.bind(qt) : v;
          },
        });
      };
    },
  });
}

export const handle = async (req: Request) => {
  const origin = req.headers.get("origin");
  const headers = { "Access-Control-Allow-Origin": origin && ORIGINS.includes(origin) ? origin : ORIGINS[0], "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, apikey, Authorization", "Content-Type": "application/json", "Cache-Control": "no-store", "Vary": "Origin" };
  const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers });
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers });
  if (req.method !== "POST") return json({ error: "Nur POST erlaubt" }, 405);
  let body: any; try { body = await req.json(); } catch { return json({ error: "Ungültiges JSON" }, 400); }
  const action = String(body?.action || "");
  const adm: any = await readToken("charge-admin-v1", body.token);
  if (!adm) return json({ error: "Bitte neu anmelden" }, 401);
  const ACtx = await adminContext(createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } }), adm);
  if (!ACtx) return json({ error: "Bitte neu anmelden" }, 401);
  if (!mayDo(ACtx.role, action, ["catalog", "runs", "run"], [])) return json(denied(ACtx.role), 403);
  if ((typeof adm.t === "string" ? adm.t : PLATFORM) !== PLATFORM) return json({ error: "Die Simulation steht derzeit nur der Plattform zur Verfügung" }, 403);
  const db = scopeTenant(createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } }), PLATFORM);
  const FN = Deno.env.get("SUPABASE_URL") + "/functions/v1/";
  const cfg = async (k: string) => (await db.from("charge_support_config").select("value").eq("key", k).maybeSingle()).data?.value || "";

  try {
    if (action === "catalog") {
      const { data: stations } = await db.from("charge_stations").select("id,project_id,name,address").eq("active", true).order("project_id");
      return json({ personas: PERSONAS.map(({ key, name, group, role, who, char, cats, certs, crefo }) => ({ key, name, group, role, who, char, cats, certs, crefo })),
        scenarios: Object.entries(SCENARIOS).map(([k, v]) => ({ k, label: v.label, desc: v.desc, phases: v.phases.length, personas: [...new Set(v.phases.map((p) => p.a).filter((a) => a[0] !== "@"))] })),
        stations: stations || [], model: (await cfg("SIM_MODEL")) || "claude-sonnet-5-5", has_key: !!Deno.env.get("ANTHROPIC_API_KEY") });
    }
    if (action === "runs") {
      const { data } = await db.from("charge_sim_runs").select("id,scenario,status,phase,steps,max_steps,tokens_in,tokens_out,findings,created_at,finished_at,state->station,state->phases").order("created_at", { ascending: false }).limit(20);
      return json({ runs: (data || []).map((r: any) => ({ ...r, phases: Array.isArray(r.phases) ? r.phases.length : 0 })) });
    }
    if (action === "run") {
      const { data: r } = await db.from("charge_sim_runs").select("*").eq("id", String(body.id || "")).maybeSingle();
      if (!r) return json({ error: "Lauf nicht gefunden" }, 404);
      const after = Number.isInteger(body.after) ? body.after : 0;
      const { data: log } = await db.from("charge_sim_log").select("id,at,agent,role,kind,text,data").eq("run_id", r.id).gt("id", after).order("id").limit(400);
      const { state, ...rest } = r;
      return json({ run: { ...rest, station: state.station, phases: (state.phases || []).map((p: any, i: number) => ({ a: p.a, name: P(p.a === "@winner" ? (state.winner || "dispo_sabine") : p.a)?.name || p.a, goal: p.goal, done: i < r.phase, summary: p.summary || null })), facts: state.facts }, log: log || [] });
    }
    if (action === "stop") {
      await db.from("charge_sim_runs").update({ status: "abgebrochen", finished_at: new Date().toISOString() }).eq("id", String(body.id || "")).eq("status", "laeuft");
      return json({ ok: true });
    }
    if (action === "cleanup") {
      const n: Record<string, number> = {};
      const del = async (t: string, f: (q: any) => any) => { const { count } = await f(db.from(t).delete({ count: "exact" })); n[t] = count || 0; };
      const simJobs = ((await db.from("charge_market_jobs").select("id").eq("is_sim", true)).data || []).map((x: any) => x.id);
      const simProv = ((await db.from("charge_market_providers").select("id").eq("is_sim", true)).data || []).map((x: any) => x.id);
      if (simJobs.length) { await del("charge_market_bids", (q) => q.in("job_id", simJobs)); await del("charge_market_ratings", (q) => q.in("job_id", simJobs)); }
      if (simProv.length) { await del("charge_market_bids", (q) => q.in("provider_id", simProv)); await del("charge_market_ratings", (q) => q.in("provider_id", simProv)); }
      await del("charge_market_jobs", (q) => q.eq("is_sim", true));
      await del("charge_market_providers", (q) => q.eq("is_sim", true));
      await del("charge_field_appointments", (q) => q.eq("is_sim", true));
      await del("charge_field_defects", (q) => q.eq("is_sim", true));
      await del("charge_field_reports", (q) => q.eq("is_sim", true));
      const simSess = ((await db.from("charge_support_sessions").select("id").eq("is_sim", true)).data || []).map((x: any) => x.id);
      await del("charge_support_incidents", (q) => q.eq("is_sim", true));
      for (let i = 0; i < simSess.length; i += 200) { const ids = simSess.slice(i, i + 200);
        await del("charge_support_events", (q) => q.in("session_id", ids)); await del("charge_support_mails", (q) => q.in("session_id", ids)); }
      await del("charge_support_sessions", (q) => q.eq("is_sim", true));
      const simCust = ((await db.from("charge_customers").select("id").eq("is_sim", true)).data || []).map((x: any) => x.id);
      if (simCust.length) { await del("charge_customer_cards", (q) => q.in("customer_id", simCust)); await db.from("charge_field_staff").update({ contact_id: null }).in("contact_id", simCust);
        await db.from("charge_customers").update({ parent_id: null }).in("id", simCust); await del("charge_customers", (q) => q.eq("is_sim", true)); }
      await del("charge_field_staff", (q) => q.eq("is_sim", true));
      for (const t of ["charge_checklists"]) { const { data: ls } = await db.from(t).select("id,assign_companies"); for (const l of ls || []) { const keep = (l.assign_companies || []).filter((c: string) => !/\(SIM\)/.test(c)); if (keep.length !== (l.assign_companies || []).length) await db.from(t).update({ assign_companies: keep }).eq("id", l.id); } }
      if (body.runs) await del("charge_sim_runs", (q) => q.neq("status", "laeuft"));
      return json({ ok: true, deleted: n });
    }
    if (action === "start") {
      const sc = SCENARIOS[String(body.scenario || "")];
      if (!sc) return json({ error: "Szenario unbekannt" }, 400);
      if (!Deno.env.get("ANTHROPIC_API_KEY")) return json({ error: "ANTHROPIC_API_KEY fehlt in den Supabase-Secrets" }, 400);
      const { data: running } = await db.from("charge_sim_runs").select("id").eq("status", "laeuft").limit(1);
      if (running?.length) return json({ error: "Es läuft bereits eine Simulation – bitte erst beenden.", run: running[0].id }, 400);
      const skip = new Set<string>(Array.isArray(body.skip) ? body.skip : []);
      const phases = sc.phases.filter((p) => !skip.has(p.a));
      const { data: st } = await db.from("charge_stations").select("id,project_id,address").eq("id", String(body.station || "")).maybeSingle();
      const station = st || (await db.from("charge_stations").select("id,project_id,address").eq("active", true).order("project_id").limit(1)).data?.[0];
      if (!station) return json({ error: "Kein aktiver Standort" }, 400);
      const state = { phases, station: { id: station.id, project_id: station.project_id, address: station.address }, msgs: [], turns: 0, facts: { tickets: [], jobs: [], providers: [], awards: [], defects: [] }, creds: {}, winner: null };
      const { data: run, error } = await db.from("charge_sim_runs").insert({ scenario: body.scenario, personas: [...new Set(phases.map((p) => p.a))], state, max_steps: Math.min(400, Math.max(10, +body.max_steps || 150)) }).select("id").single();
      if (error) throw new Error(error.message);
      await db.from("charge_sim_log").insert({ run_id: run.id, agent: "System", role: "system", kind: "info", text: `Simulation „${sc.label}“ gestartet · Standort ${station.project_id || station.id} · ${phases.length} Phasen` });
      return json({ ok: true, id: run.id });
    }
    if (action === "step") {
      const id = String(body.id || "");
      const now = new Date();
      const { data: locked } = await db.from("charge_sim_runs").update({ locked_until: new Date(Date.now() + 70_000).toISOString() }).eq("id", id).eq("status", "laeuft")
        .or(`locked_until.is.null,locked_until.lt.${now.toISOString()}`).select("*").maybeSingle();
      if (!locked) { const { data: r } = await db.from("charge_sim_runs").select("status").eq("id", id).maybeSingle(); return json({ busy: r?.status === "laeuft", status: r?.status || "unbekannt" }); }
      const run: any = locked; const st: any = run.state;
      const simTok = await makeToken("charge-sim-v1", { r: run.id });
      const admTok = await makeToken("charge-admin-v1", { s: 1 }); // interner Simulationszugang (gilt auch bei abgeschaltetem gemeinsamem Passwort)
      const model = (await cfg("SIM_MODEL")) || "claude-sonnet-5-5";
      const log = async (agent: string, role: string, kind: string, text: string, data: unknown = null) => { await db.from("charge_sim_log").insert({ run_id: run.id, agent, role, kind, text: String(text).slice(0, 4000), data }); };
      const call = async (fn: string, payload: Record<string, unknown>) => {
        const r = await fetch(FN + fn, { method: "POST", headers: { "Content-Type": "application/json", Origin: "https://qar.gallery" }, body: JSON.stringify({ sim: simTok, ...payload }) });
        const j = await r.json().catch(() => ({ error: "keine JSON-Antwort" }));
        return r.ok ? j : { error: j.error || `HTTP ${r.status}`, status: r.status, ...(j.why ? { why: j.why } : {}) };
      };
      const t0 = Date.now();
      let turns = 0;
      while (Date.now() - t0 < 42_000 && run.status === "laeuft") {
        if (run.phase >= st.phases.length) { run.status = "fertig"; break; }
        if (run.steps >= run.max_steps) { run.status = "fertig"; await log("System", "system", "info", `Schrittlimit (${run.max_steps}) erreicht – Simulation beendet.`); break; }
        const ph = st.phases[run.phase];
        const pk = ph.a === "@winner" ? st.winner : ph.a;
        if (!pk) { await log("System", "system", "info", "Kein Zuschlag erteilt – Phase „Ausführung“ entfällt."); run.phase++; st.msgs = []; st.turns = 0; continue; }
        const p = P(pk);
        if (!st.msgs.length) {
          await log(p.name, p.role, "phase", `Phase ${run.phase + 1}/${st.phases.length}: ${ph.goal}`);
          if (p.role === "field" && !st.creds[p.key]) {           // interne Service-App-Zugänge für die Simulation anlegen
            const pin = String(100000 + (crypto.getRandomValues(new Uint32Array(1))[0] % 900000)), salt = hex(crypto.getRandomValues(new Uint8Array(8)).buffer);
            const { data: ex } = await db.from("charge_field_staff").select("id").eq("name", p.name).eq("is_sim", true).maybeSingle();
            const row = { name: p.name, company: p.company, role: p.fieldRole, active: true, stations: [st.station.id], pin_hash: salt + "$" + await sha256(salt + ":" + pin), pin_hint: "••" + pin.slice(-2), is_sim: true };
            if (ex) await db.from("charge_field_staff").update(row).eq("id", ex.id); else await db.from("charge_field_staff").insert(row);
            st.creds[p.key] = { pin };
          }
          st.msgs = [{ role: "user", content: `Los geht's. Dein Ziel in dieser Phase:\n${ph.goal}` }];
          st.turns = 0;
        }
        const sys = `Du bist ${p.name} – ${p.who}. Charakter: ${p.char}.
Du testest ein echtes Software-System (HAPPY CHARGING Support: Kunden-App für Ladesäulen, Admin-Dashboard, Service-App für Techniker/Partner, Auftragsbörse für Dienstleister) in einer Simulation. Verhalte dich wie diese Person, realistisch und auf Deutsch. Handle nur über deine Werkzeuge.
Standort der Simulation: Projekt ${st.station.project_id || st.station.id} (${st.station.address || ""}), Stations-ID ${st.station.id}. Heute ist ${today()}.
${p.role === "anbieter" ? `Dein Profil: Firma ${p.company}, Ansprechpartner ${p.contact}, ${p.zip} ${p.city}; Gewerke ${p.cats?.join(", ")}; Nachweise ${p.certs?.join(", ")}; Crefonummer ${p.crefo ? "SIM" + String(p.crefo).padStart(7, "0") : "keine"}.\n` : ""}${p.role === "kunde" ? `Deine Kontaktdaten: E-Mail ${p.email}, Telefon ${p.phone}${p.card ? `, Ladekarte ${p.card} (${p.emsp})` : ""}.\n` : ""}Bekannte Vorgänge aus der Simulation (JSON): ${clip(st.facts, 1800)}
Regeln: Arbeite zielgerichtet, höchstens ca. 10 Werkzeugaufrufe. Melde mit „finding“ alles, was ein echter Nutzer als Fehler, unverständlich, umständlich oder fehlend empfinden würde (konkret, mit Bereich). Erfinde keine Ergebnisse – nutze die Antworten der Werkzeuge. Wenn das Ziel erreicht ist oder nicht erreichbar ist, rufe „done“ mit kurzer Zusammenfassung.`;
        let res: any;
        try {
          const r = await fetch("https://api.anthropic.com/v1/messages", { method: "POST", headers: { "Content-Type": "application/json", "x-api-key": Deno.env.get("ANTHROPIC_API_KEY")!, "anthropic-version": "2023-06-01" },
            body: JSON.stringify({ model, max_tokens: 1500, system: sys, tools: toolsFor(p, st), messages: st.msgs }) });
          res = await r.json();
          if (!r.ok) throw new Error(res?.error?.message || `Anthropic HTTP ${r.status}`);
        } catch (e: any) { await log("System", "system", "error", "KI-Aufruf fehlgeschlagen: " + String(e?.message || e)); run.status = "fehler"; break; }
        run.tokens_in += res.usage?.input_tokens || 0; run.tokens_out += res.usage?.output_tokens || 0; run.steps++; st.turns++; turns++;
        st.msgs.push({ role: "assistant", content: res.content });
        const txt = (res.content || []).filter((c: any) => c.type === "text").map((c: any) => c.text).join("\n").trim();
        if (txt) await log(p.name, p.role, "think", txt);
        const uses = (res.content || []).filter((c: any) => c.type === "tool_use");
        if (!uses.length) { st.msgs.push({ role: "user", content: "Bitte nutze deine Werkzeuge oder beende die Phase mit „done“." }); }
        const results: any[] = [];
        let phaseDone = false;
        for (const u of uses) {
          const out = await exec(p, u.name, u.input || {});
          if (u.name === "done") { phaseDone = true; st.phases[run.phase].summary = String(u.input?.summary || "").slice(0, 1000); }
          results.push({ type: "tool_result", tool_use_id: u.id, content: clip(out, 3500) });
        }
        if (results.length) st.msgs.push({ role: "user", content: results });
        if (!phaseDone && st.turns >= 14) { await log("System", "system", "info", `Phase ${run.phase + 1} nach 14 Zügen beendet (Ziel nicht vollständig erreicht).`); phaseDone = true; }
        if (phaseDone) { run.phase++; st.msgs = []; st.turns = 0; }
        await db.from("charge_sim_runs").update({ phase: run.phase, steps: run.steps, tokens_in: run.tokens_in, tokens_out: run.tokens_out, findings: run.findings, state: st, updated_at: new Date().toISOString() }).eq("id", run.id);
        const { data: chk } = await db.from("charge_sim_runs").select("status").eq("id", run.id).maybeSingle();
        if (chk?.status !== "laeuft") { run.status = chk?.status || "abgebrochen"; break; }
      }
      if (run.phase >= st.phases.length && run.status === "laeuft") run.status = "fertig";
      if (run.status !== "laeuft") await log("System", "system", "info", `Simulation ${run.status} · ${run.steps} Züge · ${run.findings} Befunde · ${Math.round((run.tokens_in + run.tokens_out) / 1000)}k Tokens`);
      await db.from("charge_sim_runs").update({ status: run.status, phase: run.phase, steps: run.steps, tokens_in: run.tokens_in, tokens_out: run.tokens_out, findings: run.findings, state: st, locked_until: null, updated_at: new Date().toISOString(),
        ...(run.status !== "laeuft" ? { finished_at: new Date().toISOString() } : {}) }).eq("id", run.id);
      return json({ ok: true, status: run.status, phase: run.phase, steps: run.steps, turns });

      // ── Werkzeuge ausführen (echte Schnittstellen) ───────────────────────
      async function exec(p: Persona, name: string, a: any): Promise<unknown> {
        const L = (kind: string, text: string, data: unknown = null) => log(p.name, p.role, kind, text, data);
        const creds = (st.creds[p.key] ||= {});
        const show = (r: any) => (r?.error ? `❌ ${r.error}${r.why ? " · " + r.why.join(" · ") : ""}` : "✓");
        let out: any;
        try {
          if (name === "finding") { run.findings++; await L("finding", `[${a.severity || "ux"}] ${a.area ? a.area + ": " : ""}${a.text}`, { severity: a.severity || "ux", area: a.area || null }); return { ok: true }; }
          if (name === "done") { await L("done", String(a.summary || "")); return { ok: true }; }
          // Kunde
          const sid = (creds.sid ||= crypto.randomUUID());
          const sta = st.station.id;
          if (name === "station_info") out = await call("charge-support", { action: "station", station: sta });
          else if (name === "chat") { creds.chat = [...(creds.chat || []), { role: "user", content: String(a.message || "") }].slice(-10);
            out = await call("charge-support", { action: "chat", sid, station: sta, cp: a.connector || null, lang: "de", messages: creds.chat, context: {} });
            if (out?.text) creds.chat.push({ role: "assistant", content: out.text }); }
          else if (name === "report_problem") {
            const cp = Number.isInteger(+a.connector) ? +a.connector : null;
            for (const t of ["page_open", "connector_select", "flow_start", "ticket_open"]) await call("charge-support", { action: "event", sid, station: sta, cp, type: t, lang: "de", data: t === "flow_start" ? { flow: a.flow } : {} });
            out = await call("charge-support", { action: "event", sid, station: sta, cp, type: "ticket_submit", lang: "de",
              data: { flow: a.flow, title: a.title || a.flow, title_local: a.title || a.flow, desc: a.description, name: p.name, email: a.email || p.email, phone: a.phone || p.phone, card: a.card || p.card, emsp: a.emsp || p.emsp, contact: [a.email || p.email, a.phone || p.phone].filter(Boolean).join(" · ") } });
            if (out?.ticketNo) st.facts.tickets.push({ ticket_no: out.ticketNo, by: p.name, connector: cp, flow: a.flow, existing: !!out.existing });
          }
          else if (name === "plus_one") out = await call("charge-support", { action: "plus_one", sid, station: sta, cp: +a.connector, email: a.email || p.email, lang: "de" });
          else if (name === "report_site_issue") { out = await call("charge-field", { action: "site_report", sid, station: sta, flow: a.flow, title: a.title || a.flow, desc: a.description, spot: a.spot || null, name: p.name, email: a.email || p.email, lang: "de" });
            if (out?.ticketNo) st.facts.defects.push({ no: out.ticketNo, kind: out.kind, by: p.name, flow: a.flow }); }
          // Disposition / Admin
          else if (name === "incidents") out = await call("charge-admin", { action: "incidents", token: admTok, filter: a.filter || "open" });
          else if (name === "incident") out = await call("charge-admin", { action: "incident", token: admTok, ticket_no: a.ticket_no });
          else if (name === "update_incident") out = await call("charge-admin", { action: "update_incident", token: admTok, ticket_no: a.ticket_no, status: a.status, note: a.note || "" });
          else if (name === "defects") out = await call("charge-field", { action: "defect_list", token: admTok, status: "open" });
          else if (name === "update_defect") out = await call("charge-field", { action: "defect_update", token: admTok, id: a.id, status: a.status, priority: a.priority, due_at: a.due_at || null, note: a.note || "" });
          else if (name === "checklists") { const r = await call("charge-field", { action: "checklist_list", token: admTok }); out = r?.checklists ? { checklists: r.checklists.map((l: any) => ({ id: l.id, title: l.title, roles: l.roles, interval_days: l.interval_days, items: (l.items || []).length })) } : r; }
          else if (name === "market_prefill") out = await call("charge-market", { action: "m_source", token: admTok, type: a.type, ref: a.ref, station: a.station || sta });
          else if (name === "market_suggest") out = await call("charge-market", { action: "m_suggest", token: admTok, job: { station_id: sta, ...(a.job || {}) } });
          else if (name === "market_save") { const j = { station_id: sta, ...(a.job || {}) }; if (j.title && !/\(SIM\)/.test(j.title)) j.title = j.title + " (SIM)";
            out = await call("charge-market", { action: "m_job_save", token: admTok, job: j });
            if (out?.job) { const f = st.facts.jobs.find((x: any) => x.id === out.job.id); if (f) Object.assign(f, { title: out.job.title, status: out.job.status }); else st.facts.jobs.push({ id: out.job.id, job_no: out.job.job_no, title: out.job.title, status: out.job.status }); } }
          else if (name === "market_publish") { out = await call("charge-market", { action: "m_publish", token: admTok, id: a.id }); const f = st.facts.jobs.find((x: any) => x.id === a.id); if (f && out?.ok) f.status = "offen"; }
          else if (name === "market_jobs") { const r = await call("charge-market", { action: "m_jobs", token: admTok, status: a.status || undefined });
            out = r?.jobs ? { jobs: r.jobs.map((j: any) => ({ id: j.id, job_no: j.job_no, title: j.title, status: j.status, category: j.category, bids: j.bids, best: j.best, bid_deadline: j.bid_deadline, qualifications: j.qualifications, quals_confirmed: j.quals_confirmed })) } : r; }
          else if (name === "market_job") out = await call("charge-market", { action: "m_job", token: admTok, id: a.id });
          else if (name === "market_award") {
            out = await call("charge-market", { action: "m_award", token: admTok, bid: a.bid_id, force: !!a.force });
            if (out?.ok) { const { data: b } = await db.from("charge_market_bids").select("provider_id,job_id").eq("id", a.bid_id).maybeSingle();
              const { data: pr } = b ? await db.from("charge_market_providers").select("company").eq("id", b.provider_id).maybeSingle() : { data: null as any };
              const winner = PERSONAS.find((x) => x.company === pr?.company);
              if (winner) { st.winner = winner.key; (st.creds[winner.key] ||= {}).pin = out.pin || st.creds[winner.key]?.pin || null; if (!out.pin && !st.creds[winner.key].pin) st.creds[winner.key].pin_missing = true; }
              st.facts.awards.push({ job_id: b?.job_id, company: pr?.company, pin_sent: !!out.pin });
              out = { ...out, pin: out.pin ? "••••••(per E-Mail an den Betrieb)" : null }; } }
          else if (name === "market_done") out = await call("charge-market", { action: "m_done", token: admTok, id: a.id, rating: { quality: a.quality, punctuality: a.punctuality, communication: a.communication, comment: a.comment } });
          else if (name === "market_cancel") out = await call("charge-market", { action: "m_cancel", token: admTok, id: a.id });
          // Prüfer
          else if (name === "providers") { const r = await call("charge-market", { action: "m_providers", token: admTok, status: a.status || undefined });
            out = r?.providers ? { providers: r.providers.map((x: any) => ({ id: x.id, company: x.company, status: x.status, crefo_no: x.crefo_no, crefo_index: x.crefo_index, certs: (x.certs || []).map((c: any) => ({ id: c.id, type: c.type, label: c.label, verified: c.verified, valid_until: c.valid_until })), eligible: x.eligible })) } : r; }
          else if (name === "provider") { const r = await call("charge-market", { action: "m_provider", token: admTok, id: a.id }); if (r?.provider) r.provider.certs = (r.provider.certs || []).map(({ url, path, ...c }: any) => ({ ...c, datei: url ? "vorhanden (PDF)" : "fehlt" })); out = r; }
          else if (name === "crefo_lookup") { const no = String(a.crefo_no || ""); const per = PERSONAS.find((x) => x.crefo && "SIM" + String(x.crefo).padStart(7, "0") === no);
            out = per ? { crefo_no: no, firma: per.company, bonitaetsindex: per.crefo, stand: today(), hinweis: per.crefo! <= 249 ? "gute Bonität" : per.crefo! <= 299 ? "mittlere Bonität" : "schwache Bonität" } : { error: "Keine Auskunft zu dieser Crefonummer (simuliert)" }; }
          else if (name === "provider_set") out = await call("charge-market", { action: "m_provider_set", token: admTok, id: a.id, provider: { status: a.status, status_note: a.status_note, crefo_no: a.crefo_no, crefo_index: a.crefo_index, crefo_checked_at: a.crefo_checked_at, ...(Array.isArray(a.certs) ? { certs: a.certs } : {}) } });
          // Anbieter (Auftragsbörse)
          else if (name === "register") {
            if (!creds.pw) creds.pw = "Sim-" + crypto.randomUUID().slice(0, 12);
            const email = `${p.key}@sim.invalid`;
            const reg = await call("charge-market", { action: "register", provider: { company: p.company, email, password: creds.pw, contact_name: p.contact, phone: "+49 30 " + (1000000 + Math.floor(Math.random() * 8999999)),
              street: "Simulationsweg 1", zip: p.zip, city: p.city, legal_form: (p.company || "").match(/GmbH|UG|e\.K\./)?.[0] || null, crefo_no: p.crefo ? "SIM" + String(p.crefo).padStart(7, "0") : null,
              radius_km: 120, categories: p.cats, about: a.about || p.who, accept: true,
              certs: (p.certs || []).map((t) => ({ type: t, name: `${t.replace(":", "-")}.pdf`, valid_until: today(365), data: pdf(t) })) } });
            if (reg?.token) { creds.token = reg.token; out = { ok: true, registriert: true }; }
            else { const lg = await call("charge-market", { action: "login", email, password: creds.pw }); if (lg?.token) { creds.token = lg.token; out = { ok: true, angemeldet: true, hinweis: "Konto existierte bereits" }; } else out = reg; }
            if (creds.token) { const me = await call("charge-market", { action: "me", token: creds.token }); if (me?.me) { if (!st.facts.providers.some((x: any) => x.id === me.me.id)) st.facts.providers.push({ id: me.me.id, company: me.me.company, status: me.me.status }); out = { ...out, me: me.me }; } }
          }
          else if (["me", "jobs", "job", "bid", "withdraw", "my"].includes(name)) {
            if (!creds.token && name !== "jobs") return { error: "Nicht angemeldet – bitte zuerst register." };
            if (name === "bid") out = await call("charge-market", { action: "bid", token: creds.token, job_id: a.job_id, bid: { price_type: a.price_type, price: a.price, hours_est: a.hours_est, earliest_date: a.earliest_date, note: a.note } });
            else out = await call("charge-market", { action: name, token: creds.token, ...(name === "job" ? { id: a.id } : name === "withdraw" ? { job_id: a.job_id } : {}) });
          }
          // Service-App
          else if (name === "field_login") {
            if (!creds.pin) return { error: creds.pin_missing ? "Keine neue PIN erhalten – bestehender Zugang (PIN unbekannt in der Simulation)" : "Keine PIN vorhanden" };
            const r = await call("charge-field", { action: "login", pin: creds.pin, station: sta }); if (r?.token) { creds.ftoken = r.token; out = { ok: true, name: r.name, role: r.role }; } else out = r;
          }
          else if (name.startsWith("field_")) {
            if (!creds.ftoken) return { error: "Nicht im Service-Zugang angemeldet – zuerst field_login." };
            if (name === "field_home") { const r = await call("charge-field", { action: "home", token: creds.ftoken, station: sta });
              out = r?.error ? r : { me: r.me, station: { project_id: r.station?.project_id, chargers: r.station?.chargers, connectors: (r.station?.connectors || []).map((c: any) => ({ n: c.n, t: c.t, kw: c.kw, charger: c.charger })) },
                checklists: (r.checklists || []).map((l: any) => ({ id: l.id, title: l.title, scope: l.scope, next_due: l.next_due, items: (l.items || []).map((i: any) => ({ id: i.id, text: i.text, type: i.type, required: i.required, options: i.options })) })),
                incidents: r.incidents, defects: r.defects, appointments: r.appointments }; }
            else if (name === "field_submit") out = await call("charge-field", { action: "submit", token: creds.ftoken, station: sta, checklist_id: a.checklist_id, answers: a.answers || [],
              started_at: new Date(Date.now() - Math.max(1, +a.work_minutes || 30) * 60_000).toISOString(), pause_minutes: 0, travel_minutes: a.travel_minutes ?? null, km: a.km ?? null,
              material_text: a.material_text || null, material_cost: a.material_cost ?? null, notes: a.notes || null, ticket_no: a.ticket_no || null, resolve: !!a.resolve, defect_id: a.defect_id || null,
              charger: Number.isInteger(a.charger) ? a.charger : null, connector: Number.isInteger(a.connector) ? a.connector : null });
            else if (name === "field_report_defect") out = await call("charge-field", { action: "defect_report", token: creds.ftoken, station: sta, title: a.title, desc: a.desc, priority: a.priority || "B", charger: a.charger ?? null, connector: a.connector ?? null });
            else if (name === "field_report_incident") out = await call("charge-field", { action: "incident_report", token: creds.ftoken, station: sta, connector: a.connector ?? 0, title: a.title, desc: a.desc });
            else if (name === "field_resolve_defect") out = await call("charge-field", { action: "defect_resolve", token: creds.ftoken, station: sta, id: a.id, status: a.status || "behoben", note: a.note || "" });
          }
          else out = { error: "Unbekanntes Werkzeug" };
        } catch (e: any) { out = { error: "Werkzeugfehler: " + String(e?.message || e) }; }
        await L(out?.error ? "error" : "action", `${name}(${clip(a, 300)}) → ${show(out)}`, { tool: name, input: a, result: clip(out ?? null, 6000) });
        return out;
      }
    }
    return json({ error: "Unbekannte Aktion" }, 400);
  } catch (e: any) {
    console.error("charge-sim:", action, String(e?.message || e));
    return json({ error: "Serverfehler: " + String(e?.message || e).slice(0, 200) }, 500);
  }
};
Deno.serve(handle);
