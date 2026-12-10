(function (global, factory) {
  if (typeof define === "function" && define.amd) {
    define(["exports", "react"], factory);
  } else if (typeof exports !== "undefined") {
    factory(exports, require("react"));
  } else {
    var mod = {
      exports: {}
    };
    factory(mod.exports, global.React);
    global.qar_dashboard = mod.exports;
  }
})(typeof globalThis !== "undefined" ? globalThis : typeof self !== "undefined" ? self : this, function (_exports, _react) {
  "use strict";

  Object.defineProperty(_exports, "__esModule", {
    value: true
  });
  _exports.default = App;
  const T = {
    black: "#0a0a0a",
    dark: "#111111",
    card: "#161616",
    border: "#222222",
    red: "#D5001C",
    gold: "#C8A96E",
    white: "#F0F0F0",
    muted: "#555555",
    green: "#16A34A",
    amber: "#D97706",
    blue: "#2563EB",
    purple: "#7C3AED",
    cyan: "#0891B2"
  };
  const css = `
  @import url('https://fonts.googleapis.com/css2?family=Barlow+Condensed:wght@700;800;900&family=Barlow:wght@400;500;600;700&family=JetBrains+Mono:wght@500&display=swap');
  *{box-sizing:border-box;margin:0;padding:0}
  body{background:#0a0a0a;color:#F0F0F0;font-family:'Barlow',sans-serif;-webkit-font-smoothing:antialiased}
  ::-webkit-scrollbar{width:4px}::-webkit-scrollbar-thumb{background:#2a2a2a;border-radius:99px}
  @keyframes fadeIn{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:translateY(0)}}
  @keyframes pulse{0%,100%{opacity:1}50%{opacity:.4}}
  .fade{animation:fadeIn .25s ease}
  .cond{font-family:'Barlow Condensed',sans-serif}
  .mono{font-family:'JetBrains Mono',monospace}
  .tag{display:inline-flex;align-items:center;padding:2px 8px;border-radius:4px;font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:.5px}
  .btn{border:none;border-radius:8px;padding:9px 15px;font-weight:700;font-size:13px;cursor:pointer;font-family:'Barlow',sans-serif;transition:opacity .15s}
  .btn:hover{opacity:.82}.btn:active{opacity:.65}
  .inp{background:#161616;border:1px solid #222;border-radius:8px;padding:9px 12px;color:#F0F0F0;font-size:13px;width:100%;font-family:'Barlow',sans-serif}
  .inp:focus{outline:none;border-color:#D5001C}
  .card{background:#161616;border:1px solid #222;border-radius:12px;padding:18px}
  select.inp option{background:#111;color:#F0F0F0}
  textarea.inp{resize:vertical}
  table{border-collapse:collapse;width:100%}
  th,td{text-align:left;padding:9px 12px;border-bottom:1px solid #222;font-size:12px}
  th{font-size:9px;font-weight:700;text-transform:uppercase;letter-spacing:.5px;color:#444;background:#111}
`;
  const SK = "qar_dash_v4";

  // ── Persistenz: Supabase (geräteübergreifend) mit localStorage-Fallback ──
  // window.storage gibt es nur in Claude-Artifacts — auf qar.gallery brauchen
  // wir eine echte Quelle. Tabelle: dashboard_state (key TEXT PK, value JSONB)
  const CFG = () => typeof window !== "undefined" && window.PCN_CONFIG || {};
  const sbHeaders = () => ({
    "apikey": CFG().supabaseKey || "",
    "Authorization": "Bearer " + (CFG().supabaseKey || ""),
    "Content-Type": "application/json"
  });
  async function load() {
    const cfg = CFG();
    // 1. Supabase versuchen
    if (cfg.supabaseUrl && cfg.supabaseKey) {
      try {
        const r = await fetch(`${cfg.supabaseUrl}/rest/v1/dashboard_state?key=eq.${SK}&select=value`, {
          headers: sbHeaders()
        });
        if (r.ok) {
          const rows = await r.json();
          if (rows?.[0]?.value) {
            try {
              localStorage.setItem(SK, JSON.stringify(rows[0].value));
            } catch (e) {}
            return rows[0].value;
          }
        }
      } catch (e) {
        console.warn("Dashboard: Supabase nicht erreichbar, nutze lokalen Stand", e);
      }
    }
    // 2. Lokaler Fallback
    try {
      const l = localStorage.getItem(SK);
      if (l) return JSON.parse(l);
    } catch (e) {}
    // 3. Artifact-Umgebung
    try {
      if (window.storage) {
        const r = await window.storage.get(SK);
        if (r?.value) return JSON.parse(r.value);
      }
    } catch (e) {}
    return null;
  }
  async function persist(s) {
    // Immer lokal — sofort und offline verfügbar
    try {
      localStorage.setItem(SK, JSON.stringify(s));
    } catch (e) {}
    const cfg = CFG();
    if (cfg.supabaseUrl && cfg.supabaseKey) {
      try {
        await fetch(`${cfg.supabaseUrl}/rest/v1/dashboard_state?on_conflict=key`, {
          method: "POST",
          headers: {
            ...sbHeaders(),
            "Prefer": "resolution=merge-duplicates"
          },
          body: JSON.stringify({
            key: SK,
            value: s,
            updated_at: new Date().toISOString()
          })
        });
      } catch (e) {
        console.warn("Dashboard: Speichern in Supabase fehlgeschlagen", e);
      }
    }
    try {
      if (window.storage) await window.storage.set(SK, JSON.stringify(s));
    } catch (e) {}
  }
  const INITIAL = {
    kpis: {
      clubs: 0,
      clubs_t: 5,
      vehicles: 7,
      vehicles_t: 500,
      mrr: 0,
      mrr_t: 1500,
      scans: 0,
      scans_t: 100,
      conv: 0,
      conv_t: 15,
      readiness: 8.2
    },
    dd_status: {},
    goals_done: {},
    journal: [{
      id: "J_20261210e",
      date: "10. Dezember 2026",
      type: "update",
      title: "Feinschliff nach Test am Handy: Fahrten oben, ICE, Favoriten, Events, Club-Kanal",
      text: "✅ Fahrten-Abschnitt ganz oben in der Akte (vor QR-Code & Aktionen), doppelter roter GO-Knopf entfernt.\n✅ Notfallprofile (ICE) oben im Notfall-Abschnitt, mit ICE-Zeichen und rotem „Notfallprofil anlegen“; Profile laden automatisch; nur Eigentümer.\n✅ Onboarding: „3 Favoriten in der Community wählen“ (+150, einmalig).\n✅ Events: nur heute/Zukunft in der Liste; Vergangene separat, grau mit „Vorbei“ (vorher fälschlich „Heute“).\n✅ Club-Kanal: jedes Mitglied hakt Nachrichten persönlich als gelesen ab (Vorstand +25, Mitglieder +5, auch „Alle abhaken“); roter Punkt/Zähler richtet sich danach. Nur Nachrichten der letzten 14 Tage. DB: point_events um Typ club_read erweitert."
    }, {
      id: "J_20261210d",
      date: "10. Dezember 2026",
      type: "update",
      title: "Tripmaster: Schnittwechsel und Soll-km-Liste",
      text: "⏱️ Schnittwechsel innerhalb einer Prüfung: Schnitt ab Start plus beliebig viele Wechsel (ab km X auf Y km/h). Die Sollzeit wird abschnittsweise gerechnet; Hinweis „Schnittwechsel bei … noch … m“. Schnitte lassen sich während der Prüfung ändern, ohne dass Zeit und Strecke verloren gehen.\n📋 Soll-km-Liste (Bordbuch): eine Zeile pro Punkt („2,35 Kreisel 3. Ausfahrt“). Anzeige nächster Punkt mit Restmeter und danach folgendem Punkt. Abgleich-Knopf in der Nähe eines Punktes setzt Gesamt/Zwischen/GLP auf den Soll-km; zeigt die Korrektur und empfiehlt ggf. neu zu eichen. Liste bleibt je Fahrzeug gespeichert.\n🧪 Simuliert: 180 → 90 km/h bei 0,30 km, Abweichung bleibt konsistent; Abgleich −50 m korrekt übernommen."
    }, {
      id: "J_20261210c",
      date: "10. Dezember 2026",
      type: "milestone",
      title: "Neu: Tripmaster für Rallyes",
      text: "🏁 Im Abschnitt „Fahrten“: Tripmaster wie bei Oldtimer-/Gleichmäßigkeitsrallyes.\n✅ Gesamt- und Zwischenzähler mit 2 Nachkommastellen (10 m), großer Knopf „Zwischen Null“ mit Zeit seit Reset, Uhrzeit mit Sekunden, Geschwindigkeit.\n✅ Rückwärtszählen bei Verfahren, HALT (Zähler einfrieren), Korrektur ±10/±100 m.\n✅ Eichung: Eichstrecke laut Bordbuch fahren, Sollstrecke eintragen → Eichfaktor je Fahrzeug gespeichert (oder direkt eingeben).\n✅ Schnitt/GLP: Sollschnitt vorgeben, Start sofort oder zur vollen Minute; laufend Soll-Ist in Sekunden und Metern (grün/gelb/rot), Ø-Geschwindigkeit.\n✅ Stand bleibt bei Neuladen erhalten; am Ende optional als Fahrt speichern (zählt zur Kilometergrenze, Tacho-km bleibt).\nGrenze: GPS statt Radsensor — mit Eichung brauchbar für Training und Touristik-Wertungen, kein zugelassenes Messgerät."
    }, {
      id: "J_20261210b",
      date: "10. Dezember 2026",
      type: "milestone",
      title: "Neu: Fahrten mit GPS-Kilometerzähler (GO)",
      text: "🚗 In der Fahrzeugakte: Abschnitt „Fahrten“ mit großem GO-Knopf. Start-km eingeben, losfahren: Geschwindigkeit, Strecke, mitlaufender Kilometerstand, Fahrzeit, Max. STOP mit Bestätigung.\n✅ Nach der Fahrt: Kilometerstand der Akte aktualisieren, Logbuch-Eintrag „Fahrt“, Strecke optional als Karte speichern.\n✅ Fahrtenliste mit Detail und Karte; Kilometergrenze der Versicherung mit Fortschrittsbalken und Warnung ab 80 %.\n✅ Unterbrochene Fahrt (App geschlossen, Akku) wird beim nächsten Öffnen zum Fortsetzen angeboten. Bildschirm bleibt während der Fahrt an.\n🔒 vehicle_trips / vehicle_trip_settings für anon gesperrt, Zugriff nur über pcn-secure (v13), nur Eigentümer; im Health-Check ergänzt.\n🧪 Server-Tests 120/120 (neu 19 für Fahrten), UI-Tests 27/27, GPS-Fahrt im Browser simuliert.\nHinweis: GPS-Strecke ±1–3 %, kein geeichter Tacho."
    }, {
      id: "J_20261210",
      date: "10. Dezember 2026",
      type: "update",
      title: "Gesamtprüfung: Tests, Live-Check, Datenbank-Hinweise",
      text: "✅ Live-Health-Check: 13 Sperren greifen, NEU Chat Ende-zu-Ende live (2 Test-Gäste: anlegen, senden, lesen, gelesen, Fremdzugriff/ungültige Sitzung abgelehnt, löschen) — läuft ab jetzt zweimal täglich mit.\n✅ Server-Tests 54/54 (pcn-data 40, Gast-Sitzung 8, Gesuche 6).\n✅ Oberfläche Demo-Modus Handy + Desktop: alle 5 Tabs, alle 7 Akte-Abschnitte, Zurück-Button — 0 JS-Fehler. Chat und Admin-Konsole ohne direkte Tabellenzugriffe.\n✅ Live-Logs: pcn-data seit Umstellung ohne Fehler; bisher nur Lesezugriffe echter Nutzer (noch keine neue Nachricht seit 03.12.).\n🔧 user_credentials per Fremdschlüssel an users gekoppelt (keine verwaisten Zugangsdaten).\n⚠ Offen: doppelter Index auf threads (Löschen wartet auf Bestätigung), Supabase-Hinweise „Leaked Password Protection“ (betrifft Supabase Auth, aktuell ungenutzt) und charge_sim_flag (anderes Projekt)."
    }, {
      id: "J_20261203",
      date: "3. Dezember 2026",
      type: "milestone",
      title: "Absicherung Welle A, Teil 1: Chats nur noch über den Server",
      text: "ANLASS: Vorbereitung auf Creator/Spotter-Konten (Mother-App) — vorher müssen die offenen Tabellen dicht sein.\n🔒 threads / messages / message_reactions für den öffentlichen Schlüssel gesperrt. Neue Edge Function pcn-data: Chat-Liste, Senden, Lesen, Löschen, Reaktionen nur für Teilnehmer; Club-Kanal schreibt nur der Vorstand.\n🔒 Systemnachrichten (Scan-Anfrage/-Bestätigung, Übertragung, Werkstatt-Zugang) formuliert jetzt der Server nach Berechtigungsprüfung — vorher konnte jeder Nachrichten im Namen des Vorstands einschleusen. Punkte für bestätigte Scans vergibt der Server.\n🐞 Behoben: Scan-Bestätigung hat nie funktioniert (Spalte payload fehlte, jede Anfrage wurde verworfen).\n👤 Gäste (Kontakt über die öffentliche Akte) bekommen eine Server-Sitzung, gebunden an einen Geräteschlüssel.\n🛠 Admin-Konsole: gesamter Datenzugriff über pcn-data → adminRest (nur is_admin) — T26 damit für alle Tabellen erledigt; Diagnose prüft Sperren weiterhin von außen.\n🧪 Server-Tests 48/48, Oberflächentests App-Chat und Admin-Konsole ohne direkte Tabellenzugriffe.\nNÄCHSTES: vehicle_transfers, users (Welle A), dann Welle B/C."
    }, {
      id: "J_20261202",
      date: "2. Dezember 2026",
      type: "milestone",
      title: "Verkaufsbörse: „Ich suche“ (Gesuche) zusätzlich zu „Anbieten“",
      text: "NEU: Mitglieder können Gesuche aufgeben — Kategorie (Fahrzeug, Felgen/Reifen, Teile, Sonstiges), Beschreibung, optional Budget „bis … €“ und eigenes Fahrzeug, für das gesucht wird.\n✅ Community: Bereich „🔎 Gesuche“ mit „+ Ich suche“; fremde Gesuche mit „💬 Anbieten“ (startet Chat mit dem Suchenden), eigene mit Bearbeiten/Löschen und Hinweis auf passende Angebote in der Börse.\n✅ Fahrzeugakte → Verkaufsbörse: „Ich suche etwas für dieses Fahrzeug“ (Fahrzeug vorausgewählt).\n🔒 Von Anfang an abgesichert: neue Tabelle wanted_ads für den öffentlichen Schlüssel gesperrt, Zugriff nur über pcn-secure (wantedList/-Save/-Delete; Lesen nur angemeldet, Ändern/Löschen nur Ersteller, max. 20 Gesuche je Konto). Health-Check prüft die Sperre.\n🧪 Server-Tests 11/11, Oberflächentest Handy + Desktop im Demo-Modus ohne Fehler."
    }, {
      id: "J_20261028",
      date: "28. Oktober 2026",
      type: "milestone",
      title: "Club-CRM für den Vorstand (Admin-Konsole)",
      text: "NEU: Reiter „CRM“ in der Admin-Konsole.\n✅ Personen (Mitglieder, Gäste, Werkstätten) mit Phase Kontakt → Gast → Probe-Event → Mitglied → Inaktiv (automatisch aus dem Konto, manuell überschreibbar), Schlagworten, Notizen, Wiedervorlagen und Kontaktverlauf (Registrierung, Fahrzeuge, Event-Anmeldungen, Beitrag, Einwilligungen, letzte Aktivität).\n✅ Wiedervorlagen-Liste (überfällig / heute / demnächst), Partnerliste (Werkstatt, Versicherung, Kanzlei, Gutachter, Sponsor, Händler) mit eigenen Notizen und Wiedervorlagen.\nSICHERHEIT: Eigener Admin-Login (App-Konto mit is_admin), Daten nur über die Edge Function club-crm, Tabellen für den öffentlichen Schlüssel gesperrt. Dabei gefunden und geschlossen: is_admin war mit dem öffentlichen Schlüssel setzbar (T25). Löschen eines Kontos löscht seine CRM-Daten mit."
    }, {
      id: "J_20261027",
      date: "27. Oktober 2026",
      type: "milestone",
      title: "Regulierungsweg nach Unfall: neutrale Fakten statt Verzicht",
      text: "ANLASS: Berichte über ein Pilotprojekt von Versicherer und Karosserieverband — Haftpflichtschäden bis 3.000 € ohne Gutachter/Anwalt, Werkstatt erhält Pauschale für den Kostenvoranschlag. Kritik: Wer sichert Beweise, wer klärt über Wertminderung und verdeckte Schäden auf?\nUMGESETZT:\n✅ Unfallmeldung: neuer Schritt „Wie soll reguliert werden?“ (nur wenn das Mitglied nicht Verursacher ist) — fünf neutrale Fakten (Gutachter, Wertminderung, verdeckte Schäden, Anwalt, schnelle Abwicklung), Wahl Gutachter / Kostenvoranschlag / Angebot der Versicherung / offen. Wahl wird mitgesendet (accident_reports.settlement_choice) und steht in der PDF-Unfallmappe.\n✅ Klassiker/hochwertig (≥30 Jahre, H-Kennzeichen oder Marktwert ≥50.000 €): Hinweis zur Wertminderung + Verweis auf Logbuch und Mängelliste als Nachweis des Vorzustands.\n✅ Reiter „Gutachten“: Info zu unabhängigen Sachverständigen + Suche in der Nähe.\n✅ Reparatur-Briefing: Werkstatt wird gebeten, verdeckte Schäden vor dem Weiterarbeiten mit Foto zu melden und Mehrkosten freigeben zu lassen.\nGRUNDSATZ: Keine Rechtsberatung (RDG) — Informationen, Entscheidung beim Mitglied. Texte zur Prüfung: B15."
    }, {
      id: "J_20261013C",
      date: "13. Oktober 2026 · 14:45 Uhr",
      type: "milestone",
      title: "Reparatur-Briefing: Werkstatt dokumentiert, Rückfragen, Freigabe mit Kostenrahmen",
      text: "ABLAUF (Mängelliste → Werkstatt → Logbuch):\n✅ Eigentümer wählt Mängel (Fotos, bis 2 Videos je Punkt, Beschreibung) und erzeugt einen Link — 30 Tage gültig, jederzeit zurückziehbar, neue Freigabe = neuer Link; er sieht, ob/wann die Werkstatt geöffnet hat\n✅ Werkstatt öffnet ohne Login (qar.gallery/pcn/briefing.html), dokumentiert je Punkt: erledigt / nicht erledigt (Begründung Pflicht) / Rückfrage, Teile, Kosten, Nachher-Fotos, Name des Bearbeiters\n✅ Rückfrage-Dialog pro Punkt (protokolliert, nur Klärung)\n✅ Zusätzliche Leistung: Werkstatt fragt Freigabe an (Leistung + Schätzung) → Eigentümer gibt in der App „kostenpflichtig frei bis max. X €“ oder lehnt ab; Text wird beim Freigeben eingefroren; Widerruf bis die Werkstatt den Empfang bestätigt\n✅ Zusätzlich festgestellte Mängel = Hinweis, kein Auftrag; Eigentümer kann sie in seine Mängelliste übernehmen\n✅ Abschluss erst ohne offene Punkte/Rückfragen/Freigabe-Anfragen, danach gesperrt\n✅ Übernahme ins Logbuch als „Reparatur (Werkstatt dokumentiert)“ inkl. Freigaben und Dialog; erledigte Mängel → behoben\n\nTECHNIK:\nEigene Edge Function repair-briefing (getrennt vom Login in pcn-secure), Tabelle repair_briefings (für anon gesperrt), Link-Token nur als SHA-256-Hash gespeichert, Videos im gesperrten Bucket finding-media über signierte Upload-URLs.\n\nOFFEN:\n• Benachrichtigung bei neuer Rückfrage/Freigabe-Anfrage (hängt am Mailversand)\n• Rechtliche Freigabe der Texte durch debug (Freigabe-Text, Werkstatt-Hinweis, Nutzungsbedingungen: QAR.Gallery nur Übermittler)\n• Live-Test mit echter Werkstatt, Video-Upload auf echtem Gerät"
    }, {
      id: "J_20261013B",
      date: "13. Oktober 2026 · 12:30 Uhr",
      type: "decision",
      title: "Rechtliche Leitplanken: keine digitale Abnahme, Beauftragung nur per Freigabe",
      text: "ENTSCHEIDUNGEN (Peter, 13.10.):\n1. Keine digitale Abnahme. Die Abnahme (§ 640 BGB) erfolgt vor Ort nach Sichtprüfung. In der App heißt es nur „Dokumentation abschließen“ (Werkstatt) und „ins Logbuch übernehmen“ (Eigentümer), jeweils mit Hinweis „keine Abnahme“; optional Datum der Prüfung vor Ort.\n2. Zusätzlich festgestellte Mängel der Werkstatt sind Hinweise, keine Auftragsvergabe.\n3. Beauftragung ist möglich — wie in der Praxis per Telefon, aber besser belegt: nur durch ausdrückliche Freigabe des angemeldeten Eigentümers mit Kostenrahmen, nie über den Werkstatt-Link. Nachrichten im Dialog sind reine Klärung.\n4. Der Vertrag kommt zwischen Eigentümer und Werkstatt zustande; QAR.Gallery übermittelt und dokumentiert nur.\n\nTODO: debug Rechtsanwälte prüfen Freigabe-Text, Hinweise und einen Passus in den Nutzungsbedingungen."
    }, {
      id: "J_20261013A",
      date: "13. Oktober 2026 · 10:00 Uhr",
      type: "milestone",
      title: "Mängelliste, Einführung mit Punkten, Sprachsteuerung, Desktop-Ansicht",
      text: "NEU IN DER CLUB-APP:\n✅ Mängel & Feststellungen je Fahrzeug: Kategorie (Lack, Delle, Felge/Bordstein, Reifen, Glas, Innenraum, Technik), Position, Fotos, Videos, km, Status offen/beobachten/behoben; Behobenes optional als Reparatur ins Logbuch (nur Eigentümer, Tabelle vehicle_findings gesperrt)\n✅ Geführte Einführung nach der Registrierung: 8 Erklär-Schritte, jeder mit „Verstanden“ bestätigt (+50 Punkte, Abschluss +150 = 550), später fortsetzbar; Eintrag in der Willkommens-Checkliste\n✅ Sprachsteuerung Stufe 1 (Browser-Spracherkennung, keine KI): Navigation („Öffne den 964“, „Unfall melden“, „Mangel erfassen“ …) und Diktat ins aktive Feld inkl. Satzzeichen und Kennzeichen; Datenschutzhinweis beim ersten Benutzen; Speichern/Senden bleiben ein Tipp\n✅ Desktop-Ansicht ab 1024 px: Seitenleiste statt Tab-Leiste, Startseite und Fahrzeugakte zweispaltig; Handy unverändert\n✅ Blau (#178BFF) als systemweite Aktiv-Farbe: Auswahl, Fokus, aktive Navigation, geöffnete Reiter, Hover-Rahmen auf allen anklickbaren Karten\n\nSTUFE 2 SPRACHE (offen): KI füllt ganze Formulare aus einem Satz (Fahrzeug anlegen, Logbuch, Unfall)."
    }, {
      id: "J_20261012",
      date: "12. Oktober 2026 · 18:00 Uhr",
      type: "milestone",
      title: "Unfall-Ablauf: Europäischer Unfallbericht digital, Entwürfe, Fälle am Konto",
      text: "✅ Geführter Unfall-Ablauf (Slideshow) nach Vorgabe debug: Sicherheit → Kennzeichen des Gegners → Fotos (Gegner mit Kennzeichen zuerst) → Polizei/Unfallbericht → Schuldanerkenntnis (optional, digital unterschrieben, Text eingefroren) → Zeugen → Hergang → Prüfen & Absenden\n✅ Europäischer Unfallbericht digital (Ziff. 1–15, eigene Umsetzung — Original-Formular © Insurance Europe nicht reproduziert): A aus Akte vorbelegt, B aus Kennzeichen-Schritt, Umstände 1–17, Anstoßstelle, Skizze, Unterschriften beider Fahrer; Änderungen nach Unterschrift machen sie ungültig; PDF-Exemplar für den Unfallgegner; vorher Abfrage digital / Papier / überspringen\n✅ Entwurf wird laufend auf dem Gerät gesichert (IndexedDB) — nach Absturz/Neuladen „Fortsetzen“\n✅ Fälle am Mitgliedskonto (geprüftes Sitzungs-Token), auf jedem Gerät abrufbar; Unfallakte zusätzlich in „Service & Dokumente“ (nur Verweis, keine Kopie in die offene Dokumentenablage)"
    }, {
      id: "J_20261005C",
      date: "5. Oktober 2026 · 23:30 Uhr",
      type: "risk",
      title: "Lehre: Login-Ausfall, weil die App-Veröffentlichung hing",
      text: "WAS PASSIERT IST:\nDie Datenbank wurde gesperrt (Passwort-Hashes aus der öffentlichen Spalte entfernt), während GitHub Pages die neue App-Version noch gar nicht ausgeliefert hatte. Drei Veröffentlichungen ab ca. 20:00 Uhr wurden abgebrochen, weil kein GitHub-Runner frei wurde (15 Min Wartezeit → Abbruch), die vierte schlug aus demselben Grund fehl.\n\nFOLGE:\nCa. 1 Stunde konnte sich niemand neu anmelden — die alte App fand nur noch den Platzhalter und meldete „Falsches Passwort“ (aufgefallen bei Michael Brandt). Bereits eingeloggte Mitglieder waren nicht betroffen.\n\nWIE GEFUNDEN:\nSupabase-Edge-Logs zeigten: Login-Anfragen kamen noch im alten Muster (direkte users-Abfrage), die neue Server-Funktion wurde nie aufgerufen → Deploy-Status geprüft → hängender Pages-Build.\n\nBEHOBEN:\nPages-Build neu angestoßen (21:28 live), angeheftete Info „Sicherheitsupdate: bitte App einmal neu laden“ an alle Mitglieder.\n\nKONSEQUENZ:\n• Datenbank-Umstellungen erst NACH bestätigt erfolgreicher Veröffentlichung, nicht nach dem Push.\n• Health-Check prüft bisher nur /pcn/-Dateien, nicht den Login — Login-Prüfung über pcn-secure ergänzen."
    }, {
      id: "J_20261005B",
      date: "5. Oktober 2026 · 22:45 Uhr",
      type: "milestone",
      title: "Sofort-Härtung: Passwörter und Notfalldaten nicht mehr öffentlich",
      text: "AUSGANGSLAGE (Prüfung 5.10.):\nMit dem öffentlichen App-Schlüssel ließen sich fast alle Tabellen lesen, ändern und löschen — darunter Passwort-Hashes (users.pw_hash), Notfallprofile mit Blutgruppe/Allergien/Medikamenten, Notfall-Codes und Übertragungscodes. Konten waren über die API änderbar.\n\nUMGESETZT:\n✅ Neue Server-Funktion pcn-secure: Login, Registrierung, Werkstatt-Registrierung, Passwortwechsel, Notfallprofile\n✅ Passwort-Hashes in gesperrter Tabelle user_credentials (7 Konten, Format unverändert — niemand musste ein neues Passwort setzen)\n✅ Öffentliche Spalte mit Platzhalter überschrieben, Trigger verhindert neue Hashes dort\n✅ Notfallprofile/-kontakte für den öffentlichen Schlüssel gesperrt; Notfall-Code-Zugang mit Begrenzung der Fehlversuche\n✅ Signiertes Sitzungs-Token (30 Tage) für Eigentümer-Aktionen\n✅ Passwortlose Anmeldung (nur E-Mail) abgeschaltet\n✅ Ungenutzte Tabelle workshop_signup_requests gesperrt\n\nWEITERHIN OFFEN (braucht Supabase Auth, blockiert durch fehlenden Mailversand):\n• Fahrzeuge, Logbuch, Chats, Termine, Übertragungen weiterhin les- und änderbar\n• Sitzung im Browser außerhalb von pcn-secure nicht fälschungssicher\n• Admin-Code und Club-Code stehen im öffentlichen Quelltext\n• dashboard_state (dieses Dashboard) ebenfalls öffentlich les-/schreibbar"
    }, {
      id: "J_20261005A",
      date: "5. Oktober 2026 · 22:15 Uhr",
      type: "milestone",
      title: "Unfallmeldung: Fotos, PDF-Unfallmappe, sichere Übermittlung",
      text: "IN DER CLUB-APP (Notfall-, Pannen- & Unfallhilfe → Nach einem Unfall):\n✅ Formular mit Fahrzeugauswahl (Daten aus der Akte: FIN, Kennzeichen, km, QAR-ID)\n✅ Bis zu 10 Unfallfotos (Kamera/Galerie)\n✅ Unfallmappe als PDF (Fahrzeug, Unfall, Hergang, Gegner, Einwilligung, Fotos) — herunterladen oder teilen\n✅ Übermittlung an Supabase über Edge Function accident-report; Tabellen und Foto-Bucket für die App gesperrt, Zugriff nur mit Fall-Token\n✅ Einwilligung nennt Gesundheitsdaten (Art. 9 DSGVO), Unfallgegner, Fotos, Widerruf; „Fall löschen“ löscht serverseitig\n\nNEUTRALER DATENSATZ:\nEmpfänger als eigene Einträge (accident_report_dispatches): heute debug Rechtsanwälte (Status „vorgemerkt“), später auch Versicherer — ohne Umbau.\n\nOFFEN:\n• Mailversand an debug (Mail-Dienst, Absender-Domain mit SPF/DKIM, Empfängeradresse der Kanzlei)\n• Freigabe des Einwilligungstexts durch debug / Datenschutz\n• Freigabe der Werbeaussage „kostenlose Ersteinschätzung“ durch die Kanzlei"
    }, {
      id: "J_20261001",
      date: "1. Oktober 2026 · 20:00 Uhr",
      type: "partner",
      title: "debug Rechtsanwälte als erster Kooperationspartner integriert",
      text: "UMGESETZT:\n✅ Rechtliche Ersteinschätzung in QAR.Gallery (Schadenshistorie, Fahrzeugakte) und in der PCN-App (Abschnitt umbenannt in „Notfall-, Pannen- & Unfallhilfe“)\n✅ Drittservice-Hinweis: debug ist unabhängiger Partner, kein Teil von QAR.Gallery\n✅ Nebenbei gefunden und behoben: Fuhrpark-Tab auf qar.gallery stürzte ab (Recharts brauchte prop-types)\n\nSTRATEGISCHE EINORDNUNG:\nZiel ist, dass Versicherer die App später kaufen wollen. Eine Kanzlei für Geschädigte arbeitet gegen Versicherer — direkt an sie zu routen wäre für Versicherer eher ein Kostenrisiko. Deshalb: Unfallmeldung als neutraler Datensatz, der dem Mitglied gehört; es entscheidet über Empfänger (Kanzlei, eigene Versicherung, beide). Für Versicherer zählt: schnelle strukturierte Schadenmeldung + belegte Vorschadens-/Wertdokumentation aus der Akte.\n\nRECHTLICH BEACHTEN:\nProvisionsverbot für Mandatsvermittlung (§ 49b BRAO) — Vergütung pro Fall vermutlich unzulässig; eher feste Partnerschaft/Werbung."
    }, {
      id: "J_20260716",
      date: "16. Juli 2026 · 01:30 Uhr",
      type: "milestone",
      title: "Pilot-Readiness: Demo-fähig, zwei Blocker vor Echtbetrieb",
      text: "STAND VOR DER VORSTANDS-DEMO BEIM PCN\n\nFERTIG UND GETESTET:\n✅ Fahrzeugakte, QR-Scan, öffentliche Seite mit Privacy pro Feld\n✅ Events: Kalender-first, Anmeldung, Bestätigung durch Vorstand\n✅ Chat: Direktnachrichten, anonyme QR-Anfragen, Club-Kanal, Admin-Mitteilungen\n✅ Punktesystem: Kurs 911:3, permanenter Zähler im Header mit +X Animation\n✅ Live-Status mit Countdown-Ticker (30s), Dauer wird immer abgefragt\n✅ Admin: Dringlichkeiten-Erkennung (Gäste, Beiträge, Geburtstage, unvollst. Akten)\n✅ Admin: Mitglieder-Dropdowns mit Handlungsbedarf + Smart-Reminder\n✅ Admin: Nachrichten-Tab — Vorstand kann Chats LESEN (fehlte komplett)\n✅ Admin: System-Selbsttest prüft alle DB-Operationen mit echten Schreibvorgängen\n\n⚠️ BLOCKER 1 — DATENBANK-RECHTE:\nSystematisches RLS-Audit ergab: 9 von 21 Policies blockieren lautlos.\nUrsache: Policies prüfen auth.uid(), App nutzt aber Custom-Sessions → immer NULL.\nBetroffen: Live-Status, Logbuch, Event-Anmeldung, Anmeldung bestätigen, Profil speichern.\nFIX: fix_all_rls_policies.sql — 2 Minuten. MUSS vor der Demo laufen.\n\n⚠️ BLOCKER 2 — DSGVO:\nUnverändert offen. Kennzeichen + Geburtstag sind personenbezogene Daten.\nBraucht: Datenschutzerklärung, Einwilligung im Registrierungsflow, AV-Vertrag PCN↔QAR.\n\nDEMO-EMPFEHLUNG:\nSQL vorher ausführen → Vorstand kann live selbst ein Fahrzeug anlegen.\nZeigen: Demo-Account, QR-Scan, Fahrzeugakte, Admin-Dashboard, Reminder.\nNICHT zeigen: Fotoerkennung (deaktiviert), Stripe (kein Link), Punkte-Einlösung (kein Ledger).\n\nDIE WICHTIGSTE FRAGE FÜR DEN TERMIN:\nWer im Vorstand übernimmt das Onboarding? Eine gepflegte Akte kostet 30–60 Min.\nOhne aktive Begleitung bleiben Akten leer — dann funktioniert weder QR noch Community\nnoch Stickyness. Hebt darauf niemand die Hand, ist das ein wichtigeres Signal\nals jede Funktionsdemo."
    }, {
      id: "J_20260716B",
      date: "16. Juli 2026 · 00:45 Uhr",
      type: "risk",
      title: "Lehre: Vier Bugs, eine Ursache — RLS-Policies für falsches Auth-Modell",
      text: "WAS PASSIERT IST:\nÜber mehrere Stunden traten scheinbar unabhängige Fehler auf:\n• Beitrags-Toggle im Admin schlug fehl (PGRST204)\n• Chats ließen sich nicht löschen (kein Fehler, passierte nur nichts)\n• Admin-Reminder kamen nie an (Erfolgsmeldung, aber nichts in der DB)\n• Fahrzeug anlegen funktionierte nicht\n\nGEMEINSAME URSACHE:\nDie RLS-Policies wurden für Supabase-Auth geschrieben und prüfen auth.uid() = user_id.\nDie App nutzt aber eigene Sessions (localStorage + anon key) → auth.uid() ist IMMER NULL.\nPostgres blockiert dann lautlos: 204 No Content statt Fehler. Der Code sah korrekt aus\nund tat trotzdem nichts.\n\nZWEITE URSACHE (parallel):\nFehlende Spalten (beitrag_bezahlt, images, phone) → PGRST204 beim INSERT.\nUngültige UUIDs: 'admin-{uuid}' und 'c1ub0000-...' — u ist kein Hex-Zeichen → 22P02.\n\nWAS ICH DARAUS GELERNT HABE:\n1. Fehler nie mit catch(e){} verschlucken. Jeder dieser Bugs war stundenlang unsichtbar,\n   weil der Fehlertext weggeworfen wurde.\n2. Löschungen VERIFIZIEREN. RLS blockiert mit 204 = Erfolg. Ohne Rückfrage merkt man nichts.\n3. Nicht einzeln nachziehen, sondern systematisch prüfen. Nach dem vierten Bug habe ich ein\n   Audit über ALLE Policies gemacht — und fünf weitere kaputte Funktionen gefunden,\n   die noch niemandem aufgefallen waren.\n\nKONSEQUENZ:\nSystem-Selbsttest in der Admin-Console gebaut. Testet jede DB-Operation mit echten\nSchreibvorgängen und räumt auf. Findet solche Probleme künftig VOR den Mitgliedern.\n\nSICHERHEITS-SCHULD (bewusst eingegangen):\nDie neuen Policies vertrauen der App-Schicht, nicht der DB (USING true).\nFür den Pilot vertretbar: geschlossene Community, Zugang nur per Club-Code.\nVOR ROLLOUT auf weitere Clubs: echte Supabase-Auth. Steht als Roadmap im SQL."
    }, {
      id: "J_20260715",
      date: "15. Juli 2026 · 23:50 Uhr",
      type: "decision",
      title: "KI-Fotoerkennung: gebaut, getestet, deaktiviert",
      text: "IDEE: Foto hochladen → Modell, Farbe, Kennzeichen automatisch erkennen.\nZiel war die größte Onboarding-Hürde: 30–60 Min Dateneingabe pro Fahrzeugakte.\n\nWAS SCHIEFGING:\nIch habe den API-Call gebaut wie in einem Claude-Artifact — fetch('api.anthropic.com')\nohne Key. Das funktioniert NUR dort, weil ein Proxy die Auth übernimmt.\nAuf qar.gallery: HTTP 401 'x-api-key header is required'. Das Feature konnte nie funktionieren.\n\nZWISCHENDIAGNOSE WAR EINE NEBELKERZE:\nIch hatte zuerst die Bildkompression als Ursache identifiziert (600px/72% → Kennzeichen\nunlesbar) und eine Hi-Res-Variante gebaut. Stimmte auch — war aber nicht DAS Problem.\nLehre: erst prüfen ob der Call überhaupt durchgeht, dann optimieren.\n\nENTSCHEIDUNG:\nFeature sauber hinter Feature-Flag deaktiviert. Erscheint gar nicht erst in der App,\nsolange kein Proxy konfiguriert ist. Kein kaputter Button, keine Fehlermeldung.\n\nVORBEREITET FÜR SPÄTER:\n• analyze-vehicle-function.ts — Supabase Edge Function als sicherer Proxy\n  (API-Key serverseitig, Rate-Limit 10/h/IP, max 5MB gegen Kostenexplosion)\n• AI_SETUP.md — Schritt-für-Schritt-Anleitung, ~20 Min Aufwand\n• Reifeprüfung im Admin: misst Trefferquote, Freigabe als Premium erst ab 80%/20 Versuche\n\nWARUM NICHT JETZT:\nNice-to-have, kein Kernfeature. Ein KI-Feature das mal klappt und mal nicht ist als\nBezahlfeature toxisch — der Ärger landet beim Vorstand, nicht bei uns.\nKosten: ~1-2 ct/Foto, bei 150 Mitgliedern einmalig ~3 €. Nicht der Blocker."
    }, {
      id: "SEED_J3",
      date: "3. Juli 2026 · 18:15 Uhr",
      type: "decision",
      title: "Entscheidung: Share-Links künftig via qar.codes",
      text: "KONTEXT: Beim Teilen der öffentlichen Fahrzeugakte aus der App ist qar.codes/v/[ID] die bessere URL als qar.gallery/pcn/?v=[ID].\n\nGRÜNDE:\n• Kürzer (28 vs 36+ Zeichen) — wichtig für QR-Code-Qualität auf Aufklebern bei Regen/Dreck\n• Markenunabhängig — funktioniert für Porsche, BMW, Versicherung, ADAC identisch  \n• Professioneller beim Teilen via WhatsApp/E-Mail — sieht aus wie eigenständige Plattform\n• Partner-Isolation: neuer Partner = neue Routing-Regel, kein neuer Aufkleber je nötig\n\nTECHNISCHE UMSETZUNG:\nCloudflare Worker auf qar.codes deployen.\n301 Redirect: qar.codes/v/[QAR-ID] → qar.gallery/pcn/?v=[QAR-ID]\nAufwand: ~2 Stunden. Kosten: €0 (Cloudflare Free Tier bis 100k Requests/Tag)\n\nTIMING: Nach erstem unterzeichneten Pilotvertrag — nicht blockierend für MVP.\n\nBIS DAHIN: Share-Links laufen direkt auf qar.gallery/pcn/?v=[ID]. Funktioniert, ist nur nicht optimal für die Marke."
    }, {
      id: "SEED_J2",
      date: "3. Juli 2026 · 16:44 Uhr",
      type: "investor",
      title: "Advisor Assessment: Würde ich jetzt investieren?",
      text: "KURZANTWORT: Ja — mit zwei nicht-verhandelbaren Bedingungen.\n\nWAS ÜBERZEUGT:\nDer physische QR-Aufkleber schafft strukturellen Lock-in der sich nicht durch eine bessere App brechen lässt. Das Produkt funktioniert nachweislich — QR-Code scannbar, Chat live, Supabase-Backend stabil. Kein Slide-Deck. Die bestätigten Pilotkunden mit 12-Monats-Commitment sind das stärkste Signal: das sind Entscheider die zahlen wollen, nicht Absichtsbekundungen. Der RWA-Token-Ansatz löst ein echtes strukturelles Problem im Fahrzeugmarkt — nicht weil Blockchain cool ist, sondern weil Unveränderlichkeit und Transfer-Nachweisbarkeit genau das liefern was fehlt.\n\nBEDINGUNG 1: Supabase Auth + RLS müssen vor Geldfluss live sein. Mit aktuellem Auth-Stand und einem echten Kundenvertrag wäre ich als Investor rechtlich exponiert falls Kundendaten kompromittiert werden.\n\nBEDINGUNG 2: Unterzeichneter Pilotvertrag auf dem Tisch — nicht mündliche Zusage. Der Unterschied zwischen \"bereit zu unterzeichnen\" und \"unterzeichnet\" ist der Unterschied zwischen Absicht und Realität.\n\nKONDITIONEN:\n• Pre-Seed jetzt: €150–300k für 8–12% Equity @ €1.5–2.5M pre-money\n• Seed in 3 Wochen (nach Verträgen + Auth-Fix): €400–750k für 10–15%\n\nHAUPTRISIKO: Single Founder. Alles — Produkt, Strategie, BizDev, Investor Relations — kommt von einer Person. Vor Seed-Runde: technischer Co-Founder oder CTO-as-a-Service als Bedingung. Nicht weil du es nicht kannst — sondern weil Investoren einzelne Gründer als existenzielles Risiko bewerten.\n\nFAZIT: Ja, investieren. Aber nicht heute — in drei Wochen, nach unterzeichneten Verträgen und Auth-Fix."
    }, {
      id: "SEED_J1",
      date: "3. Juli 2026 · 16:30 Uhr",
      type: "decision",
      title: "Architektur-Entscheidung: QAR.gallery vs. QAR.codes",
      text: "KERNPRINZIP: QAR.gallery ist die Plattform (wo Daten leben). QAR.codes ist das Interface (wie Daten abgerufen werden). Kein Datum liegt auf QAR.codes — nur Routing-Logik.\n\nDATENFLUSS:\nScan → qar.codes/v/QAR-ID (<1ms Cloudflare Edge)\n  → Browser ohne Token      → Redirect → qar.gallery/public/[ID]\n  → Werkstatt-Token         → qar.gallery/api/v1/vehicle/[ID]?view=workshop\n  → Versicherungs-API-Key   → qar.gallery/api/v1/vehicle/[ID]?view=insurance\n  → Gutachter-Zertifikat    → qar.gallery/api/v1/vehicle/[ID]?view=expert\n  → Händler-Partner-Token   → qar.gallery/api/v1/vehicle/[ID]?view=dealer\nAlle Daten kommen IMMER aus QAR.gallery. QAR.codes speichert nichts.\n\nWARUM DIESE TRENNUNG — 3 KONKRETE GRÜNDE:\n\n1. QR-CODE-QUALITÄT: \"qar.codes/v/QAR-X7K2M9P4\" = 28 Zeichen. \"qar.gallery/pcn/?v=QAR-X7K2M9P4\" = 36+ Zeichen. Bei einem Aufkleber auf einer Windschutzscheibe bei Regen und Dreck ist das der Unterschied zwischen funktioniert und funktioniert nicht.\n\n2. MARKENUNABHÄNGIGKEIT: QAR.codes ist neutral — für Porsche-Club, BMW-Händler, Versicherung identisch. Der physische Aufkleber trägt nie einen Club-Namen. Die Plattform kann sich entwickeln, der Aufkleber bleibt identisch.\n\n3. PARTNER-ISOLATION: Neuer Partner (AutoScout24, HUK, ADAC) = neue Routing-Regel in Cloudflare Workers, 5 Minuten Aufwand, kein neuer Aufkleber, kein Nutzer merkt etwas.\n\nTECHNISCHE UMSETZUNG:\n• QAR.codes: Cloudflare Workers, <1ms Latenz, kostenlos bis 100k Requests/Tag\n• Kein eigener Server, kein eigenes Hosting nötig\n• Kontext-Erkennung via HTTP-Header (Authorization, X-Partner-ID, User-Agent)\n• QAR.gallery: Supabase + React App, alle Daten, alle Logik, alle APIs"
    }, {
      id: "J_20260708",
      date: "8. Juli 2026 · 21:20 Uhr",
      type: "milestone",
      title: "Wochensprint abgeschlossen — MVP ready for Pilot",
      text: "HEUTE FERTIGGESTELLT:\n✅ ICS-Export für Events + Erinnerungen (Apple, Google, Outlook) mit 24h-Alarm\n✅ Nachrichten-Zeitstempel (Heute/Gestern/Datum · Uhrzeit)\n✅ Chats löschbar + persistent (localStorage, kommen nicht zurück)\n✅ Fahrzeug bearbeitbar + löschbar (alle Felder inkl. Marktwert, FIN)\n✅ Gast-Modus eingeschränkt (nur Chats-Tab + Fahrzeugakte)\n✅ Demo-Fahrzeuge in Supabase — Live-Status cross-device funktioniert\n✅ Status-Banner: Zeitstempel + Countdown + Rot-Urgency bei <5 Min\n✅ 5s Live-Sync: Fahrzeugdaten + Privacy-Änderungen auf öffentlicher Seite\n✅ Galerie-Thumbnails direkt unter Hero, Swipe-Funktion, Lightbox\n✅ 911 GTS Demo-Bilder von Prestige Imports (9 Fotos konsistent)\n✅ Öffentliche Seite: QR-Code anzeigen, Teilen-Bereich ganz unten\n✅ Duplicate-Thread-Fix, kein Spam mehr im Chat-Tab\n\nMVP-STATUS: Alle Core-Features funktionieren cross-device.\nDemo ready für Pilotpräsentation beim PCN.\n\nNÄCHSTE WOCHE (Prio):\n• Pilotvertrag PCN unterzeichnen ⚠️\n• DSGVO-Anwalt beauftragen ⚠️  \n• PostHog Key + Stripe Payment Link (je 10-30 Min)\n• qar.codes Cloudflare Worker (nach Pilotvertrag)\n• 2. Pilotclub identifizieren"
    }]
  };
  const MISSION = "Jeden Fahrzeug-Moment digital erlebbar machen — vom ersten Scan bis zum letzten Eigentümerwechsel.";
  const VISION = "Die globale Infrastruktur für verifizierte Fahrzeugidentitäten werden: unveränderlich, markenunabhängig, für jeden Kontext.";
  const POSITIONING = "QAR ist nicht ein weiteres Auto-Portal. QAR ist die Schicht unter allen Auto-Portalen.";
  const QAR_CODES = {
    role: "Universeller physischer Einstiegspunkt — kurz, scanoptimiert, kontextsensitiv. Cloudflare Edge Router <1ms.",
    routing: [["Consumer", "Fahrzeugseite (App)", T.green], ["Werkstatt", "Technische Akte (Auth-Token)", T.amber], ["Versicherung", "Strukturiertes JSON (API-Key)", T.blue], ["Gutachter", "Vollständige Historie (zertifiziert)", T.purple], ["Händler", "RWA Token + Werthistorie", T.gold]],
    vs: "QAR.gallery = Plattform (wo Daten leben) · QAR.codes = Interface (wie Daten abgerufen werden). Neuer Partner = neue Routing-Regel, kein neuer QR-Aufkleber."
  };
  const LAYERS = [{
    layer: "Layer 4",
    name: "Marktplätze & Partner",
    color: T.purple,
    items: ["AutoScout24", "Mobile.de", "Banken/Leasing", "Versicherungen"],
    flow: "Lesen verifizierte Daten per API. Zahlen pro Datenpunkt/Transaktion."
  }, {
    layer: "Layer 3",
    name: "QAR Token / RWA",
    color: T.gold,
    items: ["EVM-Chain (Polygon/Base)", "Account Abstraction", "Token = Ownership", "Transfer bei Verkauf"],
    flow: "On-Chain-Historie. Kein Wallet für Nutzer nötig."
  }, {
    layer: "Layer 2",
    name: "Verifikations-Netzwerk",
    color: T.amber,
    items: ["TÜV / DEKRA", "Werkstätten", "Gutachter", "Versicherungen"],
    flow: "Nur akkreditierte Partner signieren Einträge. Macht Daten werthaltig."
  }, {
    layer: "Layer 1",
    name: "QAR.Gallery + QAR.codes",
    color: T.red,
    items: ["Consumer App", "Club-Features", "QR-Sticker", "Edge Router"],
    flow: "Consumer-Touchpoint. Erzeugt Daten, schafft Netzwerkeffekte."
  }];

  // ─── Marktteilnehmer-Problem-Fit ────────────────────────────────────────
  // Wo QAR.Gallery echten Mehrwert liefert — je Teilnehmer: das konkrete
  // Problem, was wir TATSAECHLICH gebaut haben das es loest, und eine
  // ehrliche Fit-Einschaetzung (nicht ueberall ist der Fit gleich stark).
  const MARKET_FIT = [{
    group: "Gebrauchtwagenhändler",
    fit: "stark",
    color: T.gold,
    problem: "Beim Ankauf fehlt oft eine verlässliche, lückenlose Herkunfts- und Wartungshistorie — Angaben des Verkäufers sind ungeprüft, Vertrauen entsteht nur durch Reputation oder teure Gutachten.",
    solution: "Digitales Logbuch mit KI-gescannten Belegen plus die Eigentumsübertragung (QAR-ID bleibt wie eine FIN erhalten) liefern eine lückenlose, glaubwürdige Historie direkt beim Ankauf — kein Aufbau von Grund auf nötig, Historie ist vom Vorbesitzer bereits gepflegt.",
    evidence: "Logbuch + KI-Dokumenten-Scanner + Eigentumsübertragung sind fertige, getestete Features — aber: kein dedizierter Händler-Workflow (z.B. Massenankauf, Flotten-Ansicht) existiert bisher, nur die Einzelfahrzeug-Perspektive."
  }, {
    group: "Fahrzeugfinanzierer (z.B. Santander)",
    fit: "stark, aber unbestätigt",
    color: T.gold,
    problem: "Finanzierte Fahrzeuge bleiben bis zur letzten Rate sicherungsübereignet — die Bank trägt über die gesamte Laufzeit ein Werterhalt- und Zustandsrisiko, aktuell verschärft durch dokumentierte Probleme mit Restwert-Prognosen in der Branche.",
    solution: "Laufend gepflegte, verifizierbare Fahrzeughistorie (Wartung, Zustand, Fotos) könnte objektivere Grundlage für Restwert-Einschätzung sein als reine Marktdaten-Modelle — bislang aber nur eine Hypothese, keine konkrete Schnittstelle oder Pilotgespräch.",
    evidence: "Recherche bestätigt: Santander verlangt die Zulassungsbescheinigung Teil II als Sicherheit und hatte laut Presseberichten 2026 spürbare Probleme mit Restwert-Prognosen — ein echter, aktueller Schmerzpunkt. Aber: kein Kontakt, keine API, rein konzeptionell."
  }, {
    group: "Versicherungen — differenziert betrachtet",
    fit: "schwach für Marktführer wie HUK",
    color: T.muted,
    problem: "Bei HUK (größter dt. Kfz-Versicherer) liegt der digitale Fokus nachweislich auf Telematik-Fahrverhalten (Bremsen, Beschleunigung, gefahrene Strecken über eigene Sensoren/App) — nicht auf Fahrzeug-Dokumentationshistorie.",
    solution: "Unsere Datenbasis (Wartungshistorie, Zustand, Fotos) adressiert ein anderes Datenproblem als das, was HUK aktuell aktiv ausbaut — kein direkter Ersatz oder Ergänzung zu deren bestehendem Telematik-Ansatz.",
    evidence: "Aktuelle Recherche (2026): HUK-Investitionen fließen in Telematik-Sensorik und eine eigene Datenschutz-Tochtergesellschaft (HDD GmbH) — die vorherige Einschätzung 'unbewiesen' wird durch die Recherche eher noch abgeschwächt, nicht bestätigt. Kleinere, spezialisierte Oldtimer-/Klassiker-Versicherer könnten ein besserer Fit sein als Marktführer wie HUK, aber auch das ist ungeprüft."
  }, {
    group: "Porsche-/Markenclubs",
    fit: "sehr stark",
    color: T.red,
    problem: "Mitgliederverwaltung, Fahrzeughistorie und Community-Funktionen laufen heute über Excel-Listen, WhatsApp-Gruppen und Papier-Fahrtenbücher — keine zentrale, digitale Akte pro Fahrzeug.",
    solution: "White-Label-App direkt für den Club, Punktesystem als Mitglieder-Bindung, digitales Logbuch, Community-Marktplatz, Event-Historie — vollständig fertig und im Pilotbetrieb (PCN).",
    evidence: "Aktueller Pilot-Club, Kernprodukt seit Monaten im Aufbau, heute u.a. um Eigentumsübertragung und Live-Ausfahrt-Karte erweitert."
  }, {
    group: "Einzelne Fahrzeugbesitzer (Sammler, Klassiker-Fans)",
    fit: "stark",
    color: T.gold,
    problem: "Wartungshistorie, Kaufbelege und Fotos verteilen sich über Ordner, E-Mails und private Notizen — bei einem Verkauf geht die gesamte Dokumentation verloren oder wird nicht glaubwürdig übergeben.",
    solution: "QAR-ID verhält sich wie eine FIN — Akte bleibt bei Fahrzeugverkauf lebenslang erhalten, Übertragung mit beidseitiger Zustimmung, KI-Dokumenten-Scanner digitalisiert auch alte Belege rückwirkend.",
    evidence: "Eigentumsübertragung (Weg A/B) und KI-Beleg-Scanner heute/kürzlich fertiggestellt und getestet."
  }, {
    group: "Angehörige & Ersthelfer im Notfall",
    fit: "stark",
    color: T.red,
    problem: "Bei einem Unfall haben Rettungskräfte oft keinen Zugriff auf Kontaktdaten, Blutgruppe oder Vorerkrankungen der verletzten Person — Handy ist gesperrt oder nicht auffindbar.",
    solution: "IN CASE OF EMERGENCY-Zugang direkt über den Fahrzeug-QR-Code, geschützt durch physisch verborgenen Code — keine App, kein Login nötig für Ersthelfer.",
    evidence: "Heute vollständig gebaut: Notfallprofile, Code-Zugang, Anruf-Buttons für Notfallkontakte."
  }, {
    group: "Werkstätten & Gutachter",
    fit: "mittel bis stark — B2B-Zugang jetzt gebaut",
    color: T.gold,
    problem: "Bei Anfrage/Übergabe fehlt oft eine verlässliche, lückenlose Fahrzeughistorie — Kunde muss Papierbelege suchen oder Angaben sind ungeprüft.",
    solution: "Seit Sep 2026 tatsächlich umgesetzt: Werkstätten registrieren sich selbst als eigener B2B-Kontotyp, beantragen fahrzeugweise Zugang, der Eigentümer entscheidet einmalig oder dauerhaft — Werkstatt sieht dabei ausschließlich ihre eigenen Einträge, keine anderer Werkstätten (Wettbewerbsschutz).",
    evidence: "Vollständiger Antrags-/Freigabe-/Eintrags-Workflow gebaut und gegen die Datenbank getestet, inkl. Sichtbarkeits-Isolation zwischen konkurrierenden Werkstätten. Noch offen: kein Pilotkontakt zu einer echten Werkstatt, keine rechtliche Grundlage (Nutzungsbedingungen) für diese neue B2B-Beziehung."
  }, {
    group: "Versicherungen",
    fit: "mittel, noch unbewiesen",
    color: T.amber,
    problem: "Risikoeinschätzung und Schadensfall-Historie basieren auf Selbstauskunft — keine verifizierte, laufend gepflegte Fahrzeugdokumentation als Datenquelle.",
    solution: "Perspektivisch: API-Zugriff auf verifizierte Fahrzeughistorie könnte Basis für Prämienmodelle sein — bislang aber nur als Konzept in der Revenue-Strategie, keine konkrete Schnittstelle gebaut oder Partner angesprochen.",
    evidence: "Rein konzeptionell (siehe Revenue Streams R4/R5) — kein Pilotkontakt, keine technische Vorarbeit über die generelle Datenbasis hinaus."
  }, {
    group: "Pannenhilfe-Anbieter (ADAC, AvD)",
    fit: "schwach, aber Anknüpfungspunkt vorhanden",
    color: T.muted,
    problem: "Kein akutes Problem, das wir für diese Anbieter selbst lösen — sie haben etablierte, funktionierende Prozesse.",
    solution: "Wir integrieren SIE als Service für unsere Nutzer (Kontaktdaten, Direktwahl), nicht umgekehrt — echte Kooperation (z.B. Co-Branding, Datenaustausch) ist ein möglicher, aber unbestätigter nächster Schritt.",
    evidence: "Heute gebaut: Anruf-Integration mit verifizierten Nummern — einseitig, keine Gegenleistung oder Vereinbarung mit ADAC/AvD."
  }, {
    group: "Spezialisierte Verkehrsrechts-Kanzleien",
    fit: "mittel bis stark, erste konkrete Anfrage bewertet",
    color: T.gold,
    problem: "Bei Unfallregulierung von Oldtimern entscheidet die Beweisführung (Matching Numbers, Originalität, Vorbesitzerkette) — genau diese Rekonstruktion aus verstreuten Papierbelegen kostet in der Fallvorbereitung am meisten Zeit.",
    solution: "Fahrzeugakte-Handover im Schadensfall (Logbuch, Belege, Approval-Status) nach dem bereits bestehenden, mehrfach genutzten Freigabe-Muster (wie bei Werkstatt-Zugang, Kalender-Export) — Nutzer entscheidet je Fall freiwillig, kein Automatismus.",
    evidence: "Erster konkreter Kandidat identifiziert (debug Rechtsanwälte, Fokus Oldtimer-Schadensregulierung) — inhaltliche Passung anhand von deren eigenem Fachartikel geprüft. Vier Nutzenpunkte herausgearbeitet, Synopse für Erstgespräch erstellt. Noch unverbindlich: kein Kontakt, keine technische Umsetzung, berufsrechtliche Zulässigkeit (§ 49b BRAO) ungeklärt."
  }];
  const MARKET_SEGS = [{
    name: "Club SaaS",
    phase: 1,
    color: T.red,
    model: "White-Label SaaS",
    price: "€99–799/Mo",
    timeline: "2026",
    tam_de: "35 Clubs",
    tam_eu: "180 Clubs",
    size_de: "€2.2M",
    size_eu: "€12M",
    size_g: "€80M",
    pen: "15%"
  }, {
    name: "Consumer App",
    phase: 2,
    color: T.amber,
    model: "Freemium + €4.99/Mo",
    price: "€4.99/Mo",
    timeline: "2027",
    tam_de: "48M Fzg",
    tam_eu: "280M Fzg",
    size_de: "€240M",
    size_eu: "€1.4B",
    size_g: "€7B",
    pen: "1–3%"
  }, {
    name: "B2B Distribution",
    phase: 2,
    color: T.gold,
    model: "Revenue-Share + API",
    price: "€0.10–2/Call",
    timeline: "2027",
    tam_de: "Werkst./Vers.",
    tam_eu: "Pan-EU",
    size_de: "€50M",
    size_eu: "€300M",
    size_g: "€2B",
    pen: "5–10%"
  }, {
    name: "Verified Network",
    phase: 3,
    color: T.green,
    model: "€2–5/Eintrag",
    price: "€2–5/Eintrag",
    timeline: "2027–28",
    tam_de: "TÜV/Gutachter",
    tam_eu: "EU",
    size_de: "€80M",
    size_eu: "€500M",
    size_g: "€3B",
    pen: "verifiz. Eintr."
  }, {
    name: "RWA + Marktplatz",
    phase: 4,
    color: T.purple,
    model: "Token Mint + Provision",
    price: "€15–50 + 0.5–1%",
    timeline: "2028+",
    tam_de: "€180B Markt",
    tam_eu: "€1T",
    size_de: "€500M+",
    size_eu: "€3B+",
    size_g: "€20B+",
    pen: "0.3–1%"
  }];
  const SCENARIOS = [{
    name: "Konservativ",
    c: T.muted,
    y1: "€18k",
    y2: "€120k",
    y3: "€480k",
    y5: "€2.4M",
    note: "5 Clubs, 500 Consumer"
  }, {
    name: "Base Case",
    c: T.amber,
    y1: "€36k",
    y2: "€320k",
    y3: "€1.8M",
    y5: "€12M",
    note: "15 Clubs, 2 B2B-Partner"
  }, {
    name: "Optimistisch",
    c: T.green,
    y1: "€90k",
    y2: "€800k",
    y3: "€6M",
    y5: "€50M",
    note: "30 Clubs, ADAC-Deal"
  }, {
    name: "Metaplattform",
    c: T.purple,
    y1: "€90k",
    y2: "€1.2M",
    y3: "€15M",
    y5: "€200M+",
    note: "RWA live, 500k Fahrzeuge"
  }];

  // ─── Vertriebsstrategie ─────────────────────────────────────────────────
  // Direkt aus der Marktteilnehmer-Fit-Analyse abgeleitet — Priorisierung
  // nach Fit-Staerke UND danach, was heute schon ein fertiges Produkt ist
  // vs. reines Konzept.
  const SALES_STRATEGY = [{
    prio: 1,
    target: "Weitere Markenclubs (wie PCN)",
    color: T.red,
    approach: "Direktansprache über bestehende Club-Netzwerke und Verbände, mit dem laufenden PCN-Piloten als Referenz. Der 'Land-and-Expand'-Ansatz: ein Club als Leuchtturm, dann warme Empfehlung an Schwesterclubs (911er-, Youngtimer-, Regionalclubs).",
    next: "PCN-Pilotvertrag abschließen, danach 2-3 strukturell ähnliche Clubs (Größe, Struktur) gezielt mit dokumentierten PCN-Ergebnissen ansprechen."
  }, {
    prio: 2,
    target: "Einzelne Sammler / Klassiker-Community",
    color: T.gold,
    approach: "Community-getriebenes Wachstum statt Kaltakquise: jeder physische QR-Code am Fahrzeug ist ein Werbeträger bei Treffen und Ausfahrten. Eigentumsübertragung als virales Element — neuer Eigentümer wird selbst zum Nutzer.",
    next: "Sichtbarkeit auf Szene-Plattformen (Foren, Instagram-Communities) erhöhen; Eigentumsübertragung als 'das bleibt bei jedem Verkauf erhalten'-Kernbotschaft kommunizieren."
  }, {
    prio: 3,
    target: "Notfall-Feature als eigenständiges Verkaufsargument",
    color: T.red,
    approach: "IN CASE OF EMERGENCY ist ein Alleinstellungsmerkmal mit emotionaler, nicht nur funktionaler Überzeugungskraft — eignet sich für gezielte Aufklärungskommunikation (auch außerhalb der Kernzielgruppe Youngtimer).",
    next: "Kurze, klare Erklärung des Features als eigenständigen Kommunikationsbaustein aufbereiten — Sicherheitsaspekt eignet sich für Club-Vorstände als Zusatzargument bei der internen Überzeugung."
  }, {
    prio: 4,
    target: "Werkstätten & Gutachter",
    fit: "mittel",
    color: T.amber,
    approach: "Kein Direktvertrieb jetzt — Grundlage (Logbuch-Daten) existiert, aber kein fertiges Produkt für diese Zielgruppe. Erst nach Validierung im Consumer-/Club-Segment sinnvoll anzugehen.",
    next: "Zurückstellen, bis genug reale Logbuch-Daten für eine überzeugende Demo vorhanden sind — dann gezielte Pilotgespräche mit 1-2 Partnerwerkstätten."
  }, {
    prio: 5,
    target: "Versicherungen",
    color: T.muted,
    approach: "Zu früh für aktiven Vertrieb — kein belastbarer Proof of Concept, keine API. Würde aktuell nur Ressourcen von den stärkeren Fits abziehen.",
    next: "Nicht aktiv verfolgen, bis Consumer-/Club-Basis groß genug ist, um Versicherungen überhaupt interessant als Datenpartner zu machen."
  }];
  const REVENUE = [{
    id: "R1",
    ph: 1,
    name: "Club SaaS",
    type: "Recurring",
    c: T.red,
    price: "€99–799/Mo",
    margin: "85%",
    y1: "€6k–48k",
    y3: "€120k–480k",
    y5: "€600k–2.4M",
    trigger: "Vertragsabschluss",
    desc: "White-Label App pro Club. Preistier nach Mitgliederzahl."
  }, {
    id: "R2",
    ph: 2,
    name: "Consumer Premium",
    type: "Recurring",
    c: T.amber,
    price: "€4.99/Mo",
    margin: "90%",
    y1: "€0",
    y3: "€30k–300k",
    y5: "€300k–3M",
    trigger: "Erste 1.000 Nutzer",
    desc: "Freemium gratis. Premium: KI-Marktwert, Gutachten, erweiterte Galerie."
  }, {
    id: "R3",
    ph: 2,
    name: "QR-Sticker",
    type: "Einmalig",
    c: T.cyan,
    price: "€3–8/Stk",
    margin: "60%",
    y1: "€3k–8k",
    y3: "€30k–200k",
    y5: "€150k–1M",
    trigger: "Werkstatt-Partner",
    desc: "Physischer QR-Aufkleber. Vertrieb via Werkstätten, Versicherungen, Post."
  }, {
    id: "R4",
    ph: 2,
    name: "B2B API-Lizenz",
    type: "Transaktional",
    c: T.gold,
    price: "€0.10–2/Call",
    margin: "95%",
    y1: "€0",
    y3: "€20k–200k",
    y5: "€120k–2.4M",
    trigger: "Erster Unternehmensvertrag",
    desc: "REST-API für Versicherungen, Händler, Leasinggesellschaften."
  }, {
    id: "R5",
    ph: 3,
    name: "Verifikations-Fee",
    type: "Transaktional",
    c: T.green,
    price: "€2–5/Eintrag",
    margin: "80%",
    y1: "€0",
    y3: "€20k–500k",
    y5: "€120k–5M",
    trigger: "TÜV/Werkstatt-Integration",
    desc: "Jeder verifizierte Eintrag von akkreditiertem Partner. QAR nimmt 70%."
  }, {
    id: "R6",
    ph: 3,
    name: "Gutachten-Provision",
    type: "Transaktional",
    c: "#22C55E",
    price: "5–15%",
    margin: "70%",
    y1: "€0",
    y3: "€10k–100k",
    y5: "€100k–1M",
    trigger: "Gutachter-Netzwerk",
    desc: "Digitale Gutachten in der Akte. Provision bei Vermittlung."
  }, {
    id: "R7",
    ph: 4,
    name: "Token Mint-Fee",
    type: "Einmalig",
    c: T.purple,
    price: "€15–50/Fzg",
    margin: "75%",
    y1: "€0",
    y3: "€0",
    y5: "€150k–50M",
    trigger: "Blockchain live",
    desc: "Einmalige Gebühr beim Tokenisieren. Premium-NFT mit Verifikations-Badge."
  }, {
    id: "R8",
    ph: 4,
    name: "Marktplatz-Provision",
    type: "Transaktional",
    c: "#A855F7",
    price: "0.5–1%",
    margin: "85%",
    y1: "€0",
    y3: "€0",
    y5: "€1M–200M",
    trigger: "Autohandel-Partner",
    desc: "Provision bei Fahrzeugverkauf über QAR-verifizierten Datensatz."
  }];
  const DD_BIZ = [{
    id: "B1",
    cat: "Vision",
    sev: "positive",
    finding: "QAR = permanenter digitaler Zwilling. Infrastruktur unter allen Auto-Portalen. RWA-Token bei Eigentümerwechsel.",
    status: "validated"
  }, {
    id: "B2",
    cat: "Markt",
    sev: "positive",
    finding: "48M Fahrzeuge DE. €180B Jahresmarkt. 3% Penetration = €200–500M Revenue-Potential DE allein.",
    status: "validated"
  }, {
    id: "B3",
    cat: "QAR.codes",
    sev: "positive",
    finding: "Kontextsensitiver Edge-Router: gleicher QR-Code, verschiedene Antworten je Aufrufer. Neue Partner = neue Routing-Regel.",
    status: "validated"
  }, {
    id: "B4",
    cat: "Flywheel",
    sev: "positive",
    finding: "Physischer Aufkleber = struktureller Moat. Einmal geklebt, immer QAR. Netzwerkeffekt wächst mit jedem Fahrzeug.",
    status: "validated"
  }, {
    id: "B5",
    cat: "Pilotkunden",
    sev: "positive",
    finding: "Mehrere Club-Entscheider bereit für 12-Monats-Pilotvertrag.",
    status: "validated"
  }, {
    id: "B6",
    cat: "Wettbewerb",
    sev: "positive",
    finding: "Carfax/Carvertical: statische Reports. QAR: lebendiger Token. Kein direkter Wettbewerber mit RWA-Ansatz.",
    status: "noted"
  }, {
    id: "B7",
    cat: "RISIKO",
    sev: "critical",
    finding: "Noch kein unterzeichneter Vertrag. Kein Unternehmen ohne signierten Pilotvertrag diese Woche.",
    status: "open"
  }, {
    id: "B8",
    cat: "RISIKO",
    sev: "critical",
    finding: "DSGVO: Fahrzeughalter + Chat + Versicherungs- und jetzt Unfall-/Gesundheitsdaten = komplex. Okt 2026: Notfall- und Unfalldaten technisch gesperrt, Einwilligung nach Art. 9 formuliert — Freigabe durch Anwalt/Datenschutz steht aus. Anwalt sofort beauftragen.",
    status: "open"
  }, {
    id: "B9",
    cat: "RISIKO",
    sev: "medium",
    finding: "MiCA/RWA: Token-Regulatorik in EU noch unklar. Erstgespräch Rechtsanwalt für digitale Assets.",
    status: "open"
  }, {
    id: "B10",
    cat: "Metriken",
    sev: "medium",
    finding: "Keine Nutzungsdaten. PostHog sofort einbinden. Funnel-Daten = Pflicht für Investor-Pitch.",
    status: "open"
  }, {
    id: "B11",
    cat: "Pricing",
    sev: "medium",
    finding: "Kein definiertes Pricing-Dokument. Basic €99 / Pro €299 / Enterprise €799 empfohlen.",
    status: "open"
  }, {
    id: "B12",
    cat: "Versicherer",
    sev: "medium",
    finding: "Ziel: Versicherer als Käufer. Konflikt: debug vertritt Geschädigte gegen Versicherer. Lösung: Unfallmeldung als neutraler, mitgliedseigener Datensatz mit wählbaren Empfängern; Wert für Versicherer = schnelle strukturierte Schadenmeldung + belegte Fahrzeughistorie. Vergütung der Kanzlei pro Fall wegen § 49b BRAO vermutlich unzulässig.",
    status: "noted"
  }, {
    id: "B13",
    cat: "Werkstätten",
    sev: "positive",
    finding: "Reparatur-Briefing macht Werkstätten zu Nutzern ohne eigenes Konto: Link → Dokumentation → Freigabe mit Kostenrahmen. Ergebnis ist eine von der Werkstatt dokumentierte Fahrzeughistorie mit Vorher/Nachher-Fotos — Wertargument für Wiederverkauf und für Versicherer (B12). Ansatz für späteres B2B-Angebot an Werkstätten.",
    status: "noted"
  }, {
    id: "B14",
    cat: "Recht",
    sev: "high",
    finding: "Vor Echtbetrieb von debug prüfen lassen: Einwilligungstext Unfallmeldung (Art. 9 DSGVO), Schuldanerkenntnis-Text, Hinweis Europäischer Unfallbericht, Freigabe-Text (Beauftragung mit Kostenrahmen), Hinweise „keine Abnahme“ / „kein Auftrag“, Passus Nutzungsbedingungen (QAR.Gallery nur Übermittler), Datenschutzerklärung (Sprachsteuerung, Werkstatt-Links).",
    status: "open"
  }, {
    id: "B15",
    cat: "Recht",
    sev: "high",
    finding: "Von debug prüfen lassen: Texte zum Regulierungsweg in der Unfallmeldung (SETTLEMENT_FACTS/OPTIONS/DISCLAIMER in PCN_MVP.jsx), Info-Karte „Unabhängiger Kfz-Sachverständiger“ (Reiter Gutachten) und Werkstatt-Hinweis zu verdeckten Schäden (briefing.html). Insbesondere: Formulierungen „in der Regel“ zu Kostenübernahme Gutachter/Anwalt, Bagatellgrenze, Wertminderung — keine Rechtsberatung (RDG).",
    status: "open"
  }, {
    id: "B16",
    cat: "Recht",
    sev: "high",
    finding: "Datenschutzerklärung um das Club-CRM ergänzen (Zweck: Mitgliederbetreuung/Vereinsverwaltung, Art. 6 Abs. 1 b/f DSGVO; Kategorien: Notizen, Schlagworte, Wiedervorlagen; Zugriff nur Vorstand; Löschung mit dem Konto) und interne Regel für Notizen festlegen (sachlich, keine Gesundheitsdaten, Auskunftsrecht).",
    status: "open"
  }];
  const DD_TECH = [{
    id: "T1",
    cat: "Auth",
    sev: "critical",
    finding: "Kein echtes Auth — Sitzung liegt unsigniert im Browser. TEILWEISE ENTSCHÄRFT (Okt 2026): Login, Registrierung und Passwortwechsel laufen über die Server-Funktion pcn-secure, die ein signiertes Sitzungs-Token ausgibt; passwortlose Anmeldung abgeschaltet. Vollständige Umstellung auf Supabase Auth weiterhin VOR 2. Club nötig — blockiert durch fehlenden Mailversand (Magic Link / Passwort-Reset).",
    status: "progress"
  }, {
    id: "T2",
    cat: "RLS",
    sev: "critical",
    finding: "BEWUSSTE SCHULD: Policies nutzen USING(true) — die DB vertraut der App-Schicht. Gesperrt (nur über Server-Funktionen): Passwort-Hashes, Notfallprofile, Unfallmeldungen, Mängel, Reparatur-Briefings, Medien, Logbuch, Dokumente, Werkstatt-Zugang, CRM, Gesuche und seit 03.12.2026 Chats (threads/messages/reactions). Weiterhin offen les-/schreibbar: users-Profile (inkl. E-Mail), vehicles, vehicle_transfers (Übertragungscodes), events, participants, point_events, reminders, vehicle_scan_locations, live_groups, dashboard_state u. a. Plan: Welle A (users, vehicle_transfers) → B → C, Voraussetzung für Creator-Konten.",
    status: "progress"
  }, {
    id: "T3",
    cat: "Security",
    sev: "high",
    finding: "Kein Error Monitoring. Rate-Limiting jetzt in den Server-Funktionen pcn-secure (Login, Notfall-Code) und accident-report (In-Memory pro Instanz). Für die direkten Tabellenzugriffe der App weiterhin keins. Input-Sanitization: escapeHtml() im Admin-Chat vorhanden, App-Seite noch offen.",
    status: "open"
  }, {
    id: "T10",
    cat: "Fehlerkultur",
    sev: "high",
    finding: "BEHOBEN, aber lehrreich: catch(e){} verschluckte Fehler an mehreren Stellen — 4 Bugs blieben stundenlang unsichtbar. RLS blockiert mit 204 = Erfolg, ohne Verifikation merkt man nichts. Konsequenz: Löschungen werden jetzt verifiziert, Fehler durchgereicht.",
    status: "resolved"
  }, {
    id: "T11",
    cat: "Diagnose",
    sev: "positive",
    finding: "System-Selbsttest in der Admin-Console: prüft alle DB-Operationen mit echten Schreibvorgängen und räumt auf. Übersetzt Fehlercodes (42501 → RLS-Policy blockiert). Findet Probleme vor den Mitgliedern.",
    status: "resolved"
  }, {
    id: "T12",
    cat: "Schema",
    sev: "medium",
    finding: "Wiederkehrendes Muster: App sendet Felder die es in der DB nicht gibt (beitrag_bezahlt, images, phone, geburtstag) → PGRST204. saveVehicle hat jetzt Retry-Logik die unbekannte Spalten entfernt. Schema und Code sollten systematisch abgeglichen werden.",
    status: "progress"
  }, {
    id: "T4",
    cat: "qar.codes",
    sev: "medium",
    finding: "Ursprünglicher Plan bestätigt und im Sep 2026 präzisiert: qar.codes ist als reine Weiterleitungsebene konzipiert (Cloudflare Worker, 301 Redirect qar.codes/v/[QAR-ID] → qar.gallery/pcn/?v=[QAR-ID]), keine eigene Datenhaltung. Kürzere URL (28 vs. 36+ Zeichen) verbessert QR-Code-Robustheit auf Aufklebern messbar. ~2h Aufwand, technisch schon vor dem Pilotvertrag risikofrei umsetzbar, kein Breaking Change an der laufenden App.",
    status: "open"
  }, {
    id: "T15",
    cat: "qar.codes — Rollen-Routing",
    sev: "info",
    finding: "Zielarchitektur sieht vor, dass qar.codes je nach Zugriffskontext (Werkstatt-Token, Versicherungs-API-Key, Gutachter-Zertifikat, Händler-Partner-Token) auf unterschiedliche Ansichten derselben Fahrzeugakte weiterleitet — architektonisch sauber (Plattform hält Daten, Interface routet nur), aber erst sinnvoll baubar, sobald die erste dieser Partnerrollen technisch tatsächlich existiert. Heute läuft z.B. der Werkstatt-Zugriff über normale App-Anmeldung, nicht über einen Token-Routing-Layer. Bewusst an einen konkreten Meilenstein gekoppelt (erste echte Partnerintegration), nicht vorab spekulativ gebaut.",
    status: "noted"
  }, {
    id: "T16",
    cat: "Blockchain / RWA-Token",
    sev: "info",
    finding: "Digitaler Fahrzeugpass auf Blockchain-Basis ist als späteres, für einen Investorenpitch hochrelevantes Zukunftsfeature vorgesehen — bewusst nach der ersten Testphase mit dem Porsche Club Nürburgring, nicht davor. Architektonisch bewusst von der qar.codes-Weiterleitung entkoppelt: eigene, deutlich größere Entscheidung (Blockchain-Infrastruktur, Wallet-Anbindung, regulatorische Fragen), die nicht an die einfache Redirect-Funktion gebunden werden sollte, um keinen falschen Abhängigkeits-Eindruck zwischen beiden Themen entstehen zu lassen.",
    status: "noted"
  }, {
    id: "T14",
    cat: "QR-Onboarding",
    sev: "medium",
    finding: "Konzept für die geplante Aufkleber-Charge (Druckerei, Mindestmenge, Vorlaufzeit) steht: Codes werden vorab als 'frei' angelegt, erst beim ersten Scan einem Fahrzeug zugeordnet, FIN-Endziffern als Sicherheitsabfrage statt Aufdruck. Voraussetzung fehlt noch: aktuell speichert die QAR-ID ausschließlich als Feld auf einem bereits existierenden Fahrzeugdatensatz — eine neue, eigenständige Tabelle für vorab reservierte, unzugeordnete Codes ist nicht gebaut.",
    status: "open"
  }, {
    id: "T5",
    cat: "Realtime",
    sev: "medium",
    finding: "5s-Polling statt Supabase WebSocket. Skaliert nicht. 1 Tag Aufwand.",
    status: "open"
  }, {
    id: "T6",
    cat: "Architektur",
    sev: "medium",
    finding: "Auf 13.500+ Zeilen JSX-Monolith gewachsen (945 KB, Stand 13.10.2026) + 210 KB Admin-HTML. Funktioniert weiterhin, aber jede Änderung erfordert Vollkompilierung, Wachstum beschleunigt sich.",
    status: "open"
  }, {
    id: "T7",
    cat: "Testing",
    sev: "medium",
    finding: "Zero Tests. Jeder Deploy ist riskant. Vitest + GitHub Actions.",
    status: "open"
  }, {
    id: "T8",
    cat: "Blockchain",
    sev: "info",
    finding: "Phase 4: ERC-4337 Account Abstraction. Nutzer brauchen kein Wallet. Polygon/Base.",
    status: "noted"
  }, {
    id: "T13",
    cat: "KI-Analyse",
    sev: "resolved",
    finding: "Fotoerkennung und Dokumenten-Scanner (Wartung/Reparatur/Rechnung/Versicherung) sind seit Aug 2026 aktiv — Edge-Function-Proxy (ai-proxy) läuft produktiv, Direktaufruf-Problem gelöst. Dokumente lassen sich seitdem auch ohne sofortige KI-Auswertung ablegen, Analyse jederzeit über 'KI auslesen'-Button nachholbar.",
    status: "resolved"
  }, {
    id: "T9",
    cat: "Security",
    sev: "resolved",
    finding: "API Key rotiert, aus Code entfernt, .gitignore gesetzt.",
    status: "resolved"
  }, {
    id: "T17",
    cat: "Unfallmeldung",
    sev: "positive",
    finding: "Unfallmeldung mit Fotos und PDF-Unfallmappe (Okt 2026). Daten liegen gesperrt in accident_reports / accident_report_dispatches / Bucket accident-reports, Zugriff nur über Edge Function accident-report mit Fall-Token. Neutraler Datensatz: Empfänger (Kanzlei, später Versicherer) als eigene Einträge. Mailversand an debug noch offen (Fälle stehen auf „vorgemerkt“). 12.10.: geführter Ablauf, digitaler Europäischer Unfallbericht, Entwürfe auf dem Gerät, Fälle am Mitgliedskonto (member_verified).",
    status: "progress"
  }, {
    id: "T18",
    cat: "Deployment",
    sev: "high",
    finding: "GitHub Pages ist der einzige Deploy-Weg und kann ohne Meldung hängen (5.10.: Runner-Engpass, 4 Veröffentlichungen abgebrochen/fehlgeschlagen → ca. 1 Std Login-Ausfall nach DB-Umstellung). Regel: DB-Änderungen erst nach bestätigtem Deploy. Health-Check prüft den Login noch nicht.",
    status: "open"
  }, {
    id: "T19",
    cat: "Abhängigkeiten",
    sev: "resolved",
    finding: "Fuhrpark-Tab auf qar.gallery stürzte ab: Recharts-UMD braucht window.PropTypes, das nie geladen wurde. prop-types vor Recharts eingebunden (Okt 2026).",
    status: "resolved"
  }, {
    id: "T20",
    cat: "Dokumentenablage",
    sev: "resolved",
    finding: "vehicle_documents (Belege der Fahrzeugakte) war mit dem öffentlichen Schlüssel les- und löschbar. Seit 13.10.2026 nur noch über pcn-secure (docList/docUpload/docMarkAnalyzed/docDelete) mit Sitzungs-Token und Eigentümer-Prüfung; anon/authenticated haben keine Rechte mehr.",
    status: "resolved"
  }, {
    id: "T24",
    cat: "Service-Logbuch",
    sev: "resolved",
    finding: "logbook war mit dem öffentlichen Schlüssel les-, änder- und löschbar (Grundlage für Siegel und Marktwert). Seit 13.10.2026 nur noch über pcn-secure (logList/logAdd): Eigentümer sieht alles, Werkstatt nur eigene Einträge und schreibt nur mit aktivem Zugang. Healthcheck und Admin-Konsole prüfen jetzt, dass die Tabelle gesperrt ist.",
    status: "resolved"
  }, {
    id: "T25",
    cat: "Admin-Rechte",
    sev: "resolved",
    finding: "users.is_admin war mit dem öffentlichen Schlüssel änderbar — jeder hätte sich selbst zum Admin machen können. Seit 28.10.2026 setzt der Trigger users_protect_is_admin Änderungen über anon/authenticated zurück; nur Server bzw. Datenbankverwaltung können Admins ernennen.",
    status: "resolved"
  }, {
    id: "T27",
    cat: "Werkstatt-Zugang",
    sev: "resolved",
    finding: "workshop_access war mit dem öffentlichen Schlüssel beschreibbar — eine Werkstatt hätte sich ohne Zustimmung des Eigentümers freischalten und ins Logbuch schreiben können. Seit 29.10.2026 nur noch über die Edge Function workshop-access (Antrag nur als Werkstatt, Entscheidung/Widerruf nur durch den Eigentümer); Tabelle für anon gesperrt.",
    status: "resolved"
  }, {
    id: "T26",
    cat: "Admin-Konsole",
    sev: "medium",
    finding: "Erledigt (03.12.2026): Anmeldung mit App-Konto (is_admin), und der gesamte Datenzugriff der Konsole läuft über pcn-data → adminRest (Sitzungs-Token + is_admin, Tabellen-Whitelist, keine Passwort-/Notfall-/Unfalldaten). Der öffentliche Schlüssel wird nur noch für die Sperr-Diagnose genutzt.",
    status: "resolved"
  }, {
    id: "T21",
    cat: "Edge Functions",
    sev: "positive",
    finding: "Sensible Abläufe laufen über drei getrennte Server-Funktionen mit gleichem Sitzungs-Token: pcn-secure (Login, Passwörter, Notfall, Mängel, Video-Upload), accident-report (Unfallfälle, Fall-Token + Konto), repair-briefing (Werkstatt-Link, Freigaben). Trennung schützt den Login vor Änderungen an Nebenfunktionen.",
    status: "resolved"
  }, {
    id: "T22",
    cat: "Sprachsteuerung",
    sev: "info",
    finding: "Stufe 1 nutzt die Web Speech API des Browsers: Audio geht an Google (Chrome/Android) bzw. Apple (Safari); Firefox ohne Unterstützung (Button ausgeblendet); iOS-Homescreen-App unzuverlässig. Datenschutzhinweis beim ersten Benutzen, in die Datenschutzerklärung aufnehmen.",
    status: "noted"
  }, {
    id: "T23",
    cat: "Benachrichtigungen",
    sev: "medium",
    finding: "Kein Push/Mail: Rückfragen und Freigabe-Anfragen der Werkstatt, neue Unfallfälle (debug) und Werkstatt-Abschlüsse sieht man nur beim Öffnen der App. Mailversand (Anbieter, Absender-Domain SPF/DKIM) als nächster Infrastruktur-Schritt.",
    status: "open"
  }];
  const WEEKS = [{
    w: 1,
    dates: "30.6–6.7",
    theme: "Fundament & Vertragsabschluss",
    goals: [{
      id: "G1",
      text: "Pilotvertrag PCN unterzeichnen (12 Mo, Pricing festlegen)",
      own: "Business"
    }, {
      id: "G2",
      text: "Supabase Magic Link Auth einbauen",
      own: "Tech"
    }, {
      id: "G3",
      text: "RLS Policies korrekt konfigurieren",
      own: "Tech"
    }, {
      id: "G4",
      text: "Sentry Error Monitoring einbinden",
      own: "Tech"
    }, {
      id: "G5",
      text: "DSGVO-Erstprüfung: Anwalt beauftragen",
      own: "Legal"
    }, {
      id: "G6",
      text: "2. Pilotclub identifizieren und Gespräch führen",
      own: "Business"
    }]
  }, {
    w: 2,
    dates: "7.–13.7",
    theme: "Analytics & Revenue",
    goals: [{
      id: "G7",
      text: "PostHog Analytics: QR-Scan → Gast → Mitglied Funnel live",
      own: "Tech"
    }, {
      id: "G8",
      text: "Stripe Beitragszahlung im Profil live",
      own: "Tech"
    }, {
      id: "G9",
      text: "qar.codes: Cloudflare Worker einrichten (NACH Pilotvertrag) — qar.codes/v/[ID] → qar.gallery/pcn/?v=[ID], dann Share-Links in App umstellen",
      own: "Tech"
    }, {
      id: "G10",
      text: "2. Pilotvertrag unterzeichnen",
      own: "Business"
    }, {
      id: "G11",
      text: "QR-Sticker Hersteller anfragen, Muster bestellen",
      own: "Business"
    }, {
      id: "G12",
      text: "Input Sanitization / XSS-Fix im Chat",
      own: "Tech"
    }]
  }, {
    w: 3,
    dates: "14.–20.7",
    theme: "Demo-Readiness & Stabilität",
    goals: [{
      id: "G13",
      text: "🔴 fix_all_rls_policies.sql in Supabase ausführen — BLOCKER vor Demo (9 Policies blockieren Live-Status, Logbuch, Anmeldung, Profil)",
      own: "Tech"
    }, {
      id: "G14",
      text: "🔴 Live-Demo beim PCN-Vorstand — Ziel: grundsätzliches Ja zum Pilot, kein Vertrag",
      own: "Business"
    }, {
      id: "G15",
      text: "🔴 DSGVO-Anwalt beauftragen — Datenschutzerklärung, Einwilligung, AV-Vertrag",
      own: "Legal"
    }, {
      id: "G16",
      text: "Onboarding-Verantwortlichen im Vorstand benennen lassen (kritischste Frage im Termin)",
      own: "Business"
    }, {
      id: "G17",
      text: "Pilotvertrag auf einer Seite formulieren",
      own: "Business"
    }, {
      id: "G18",
      text: "QR-Sticker Muster bestellen (für Pilotgruppe 5–10 Fahrzeuge)",
      own: "Business"
    }]
  }, {
    w: "3b",
    dates: "Erledigt in W3",
    theme: "Ungeplant, aber nötig",
    goals: [{
      id: "D1",
      text: "✅ RLS-Vollaudit: 9 blockierte Policies gefunden (nur 4 waren bekannt)",
      own: "Tech"
    }, {
      id: "D2",
      text: "✅ System-Selbsttest in Admin — testet alle DB-Operationen mit echten Writes",
      own: "Tech"
    }, {
      id: "D3",
      text: "✅ Admin-Nachrichten-Tab: Vorstand konnte Chats nicht lesen — jetzt möglich",
      own: "Tech"
    }, {
      id: "D4",
      text: "✅ Club-Kanal an echte DB angebunden (war komplett hardcoded)",
      own: "Tech"
    }, {
      id: "D5",
      text: "✅ Dringlichkeiten-Dashboard: Gäste, Beiträge, Geburtstage, unvollst. Akten",
      own: "Tech"
    }, {
      id: "D6",
      text: "✅ Punktesystem überarbeitet: Kurs 911:3, Marktplatz-Modell, permanenter Zähler",
      own: "Business"
    }, {
      id: "D7",
      text: "✅ KI-Fotoerkennung: gebaut, als undurchführbar erkannt, sauber deaktiviert",
      own: "Tech"
    }]
  }, {
    w: 4,
    dates: "21.–27.7",
    theme: "Pilotstart klein",
    goals: [{
      id: "G19",
      text: "Pilotgruppe 5–10 Mitglieder — nicht alle 150 auf einmal",
      own: "Business"
    }, {
      id: "G20",
      text: "Onboarding-Session mit Pilotgruppe: Akten gemeinsam anlegen",
      own: "Business"
    }, {
      id: "G21",
      text: "QR-Aufkleber für Pilotgruppe produzieren und anbringen",
      own: "Business"
    }, {
      id: "G22",
      text: "PostHog Analytics: QR-Scan → Gast → Mitglied Funnel",
      own: "Tech"
    }, {
      id: "G23",
      text: "Feedback der Pilotgruppe einsammeln, Fehler beheben",
      own: "Tech"
    }]
  }, {
    w: 5,
    dates: "28.7–10.8",
    theme: "Rollout & Skalierung",
    goals: [{
      id: "G24",
      text: "Rollout auf alle 150 Mitglieder (wenn Pilotgruppe zufrieden)",
      own: "Business"
    }, {
      id: "G25",
      text: "Vorstellung beim Clubabend + Onboarding-Aktion",
      own: "Business"
    }, {
      id: "G26",
      text: "Supabase Auth statt Custom-Sessions — vor 2. Club Pflicht",
      own: "Tech"
    }, {
      id: "G27",
      text: "2. Pilotclub identifizieren (Empfehlung durch PCN)",
      own: "Business"
    }, {
      id: "G28",
      text: "Porsche Zentrum Koblenz: Sponsorgespräch",
      own: "Business"
    }, {
      id: "G29",
      text: "30-Tage KPIs: DAU, Retention, Akten-Vollständigkeit",
      own: "Business"
    }]
  }];
  const pct = (a, b) => Math.min(100, Math.round(a / Math.max(b, 1) * 100));

  // ─── SOM (Serviceable Obtainable Market) ────────────────────────────────
  // SOM ist der Teil des SAM, den wir in der Praxis realistisch erreichen
  // können — nicht nur "adressierbar" (SAM), sondern tatsächlich gewinnbar,
  // gegeben Vertriebskapazität, Wettbewerb und Zeithorizont.
  // Berechnung: SOM = SAM × Penetrationsrate (aus MARKET_SEGS.pen).
  // Bewusst KEINE erfundene Zahl bei "Verified Network" — dort ist die
  // Penetrationsangabe keine Prozentzahl (Anzahl verifizierter Einträge),
  // daher wird dort ehrlich "nicht direkt vergleichbar" ausgewiesen statt
  // eine Prozentzahl zu unterstellen, die es dort nicht gibt.
  function parseCurrencyToNumber(text) {
    // "€12M" -> 12_000_000 | "€2.2M" -> 2_200_000 | "€500M+" -> 500_000_000 | "€1T" -> 1_000_000_000_000
    const m = /€\s*([\d.]+)\s*([MBT]?)\+?/i.exec(text || "");
    if (!m) return null;
    const num = parseFloat(m[1]);
    const unit = (m[2] || "").toUpperCase();
    const mult = unit === "T" ? 1e12 : unit === "B" ? 1e9 : unit === "M" ? 1e6 : 1;
    return num * mult;
  }
  function formatCurrencyFromNumber(n) {
    const trimZero = s => s.replace(/\.0$/, "");
    if (n >= 1e9) return "€" + trimZero((n / 1e9).toFixed(n >= 10e9 ? 0 : 1)) + "B";
    if (n >= 1e6) return "€" + trimZero((n / 1e6).toFixed(n >= 10e6 ? 0 : 1)) + "M";
    if (n >= 1e3) return "€" + (n / 1e3).toFixed(0) + "k";
    return "€" + Math.round(n);
  }
  function parsePenetrationRange(text) {
    // "15%" -> [15,15] | "1–3%" -> [1,3] | "0.3–1%" -> [0.3,1] | "verifiz. Eintr." -> null
    const m = /([\d.]+)(?:[–-]([\d.]+))?\s*%/.exec(text || "");
    if (!m) return null;
    const lo = parseFloat(m[1]);
    const hi = m[2] ? parseFloat(m[2]) : lo;
    return [lo, hi];
  }
  function calcSOM(samText, penText) {
    const sam = parseCurrencyToNumber(samText);
    const range = parsePenetrationRange(penText);
    if (sam == null || range == null) return null; // ehrlich: nicht berechenbar statt geraten
    const [lo, hi] = range;
    return {
      lo: sam * lo / 100,
      hi: sam * hi / 100
    };
  }
  function formatSOM(samText, penText) {
    const som = calcSOM(samText, penText);
    if (!som) return null;
    const loStr = formatCurrencyFromNumber(som.lo);
    const hiStr = formatCurrencyFromNumber(som.hi);
    return loStr === hiStr ? loStr : `${loStr}–${hiStr}`;
  }
  const OC = {
    Tech: T.blue,
    Business: T.red,
    Legal: T.amber
  };
  const SEV = {
    critical: {
      bg: "#D5001C18",
      border: "#D5001C55",
      tx: "#D5001C",
      lb: "Kritisch"
    },
    high: {
      bg: "#D9770618",
      border: "#D9770655",
      tx: "#D97706",
      lb: "Hoch"
    },
    medium: {
      bg: "#ffffff0a",
      border: "#ffffff18",
      tx: "#666",
      lb: "Mittel"
    },
    low: {
      bg: "#ffffff06",
      border: "#ffffff0f",
      tx: "#444",
      lb: "Niedrig"
    },
    positive: {
      bg: "#16A34A18",
      border: "#16A34A55",
      tx: "#16A34A",
      lb: "Positiv"
    },
    info: {
      bg: "#2563EB18",
      border: "#2563EB44",
      tx: "#2563EB",
      lb: "Info"
    },
    resolved: {
      bg: "#ffffff05",
      border: "#ffffff0d",
      tx: "#444",
      lb: "Behoben"
    }
  };
  const STAT = {
    open: {
      lb: "Offen",
      c: "#D97706"
    },
    progress: {
      lb: "In Arbeit",
      c: "#2563EB"
    },
    done: {
      lb: "Erledigt",
      c: "#16A34A"
    },
    blocked: {
      lb: "Blockiert",
      c: "#D5001C"
    },
    noted: {
      lb: "Notiert",
      c: "#555"
    },
    validated: {
      lb: "Validiert",
      c: "#16A34A"
    },
    resolved: {
      lb: "Behoben",
      c: "#16A34A"
    }
  };
  const JICONS = {
    update: "📊",
    milestone: "🏆",
    risk: "⚠️",
    decision: "📋",
    investor: "💼",
    partner: "🤝"
  };
  function Bar({
    label,
    value,
    target,
    unit = "",
    color = T.red
  }) {
    const p = pct(value, target);
    return /*#__PURE__*/React.createElement("div", {
      style: {
        marginBottom: 11
      }
    }, /*#__PURE__*/React.createElement("div", {
      style: {
        display: "flex",
        justifyContent: "space-between",
        marginBottom: 3
      }
    }, /*#__PURE__*/React.createElement("span", {
      style: {
        fontSize: 11,
        color: T.muted
      }
    }, label), /*#__PURE__*/React.createElement("span", {
      style: {
        fontSize: 11,
        fontWeight: 700,
        color: T.white
      }
    }, unit, typeof value === "number" ? value.toLocaleString("de-DE") : value, " ", /*#__PURE__*/React.createElement("span", {
      style: {
        color: T.muted,
        fontWeight: 400
      }
    }, "/ ", unit, typeof target === "number" ? target.toLocaleString("de-DE") : target))), /*#__PURE__*/React.createElement("div", {
      style: {
        height: 4,
        background: T.border,
        borderRadius: 99,
        overflow: "hidden"
      }
    }, /*#__PURE__*/React.createElement("div", {
      style: {
        height: "100%",
        width: `${p}%`,
        background: color,
        borderRadius: 99,
        transition: "width .5s ease"
      }
    })));
  }
  function DDRow({
    item,
    onToggle
  }) {
    const s = SEV[item.sev] || SEV.medium,
      st = STAT[item.status] || STAT.open;
    return /*#__PURE__*/React.createElement("div", {
      style: {
        background: s.bg,
        border: `1px solid ${s.border}`,
        borderRadius: 9,
        padding: "11px 13px",
        marginBottom: 7
      }
    }, /*#__PURE__*/React.createElement("div", {
      style: {
        display: "flex",
        gap: 10,
        alignItems: "flex-start"
      }
    }, /*#__PURE__*/React.createElement("div", {
      style: {
        flex: 1
      }
    }, /*#__PURE__*/React.createElement("div", {
      style: {
        display: "flex",
        gap: 5,
        flexWrap: "wrap",
        marginBottom: 5
      }
    }, /*#__PURE__*/React.createElement("span", {
      className: "tag",
      style: {
        background: `${s.tx}22`,
        color: s.tx
      }
    }, s.lb), /*#__PURE__*/React.createElement("span", {
      style: {
        fontSize: 10,
        color: T.muted
      }
    }, item.cat), /*#__PURE__*/React.createElement("span", {
      className: "tag",
      style: {
        background: `${st.c}18`,
        color: st.c
      }
    }, st.lb)), /*#__PURE__*/React.createElement("div", {
      style: {
        fontSize: 13,
        color: ["resolved", "validated", "noted"].includes(item.status) ? T.muted : T.white,
        lineHeight: 1.6
      }
    }, item.finding)), /*#__PURE__*/React.createElement("select", {
      value: item.status,
      onChange: e => onToggle(item.id, e.target.value),
      className: "inp",
      style: {
        width: 106,
        flexShrink: 0,
        fontSize: 11,
        padding: "4px 6px"
      }
    }, Object.entries(STAT).map(([k, v]) => /*#__PURE__*/React.createElement("option", {
      key: k,
      value: k
    }, v.lb)))));
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // ZUGANGSSCHUTZ
  //
  // EHRLICHER HINWEIS: Das ist ein Sichtschutz, keine echte Sicherheit.
  // Der Hash steht im Quelltext — wer ihn findet und knackt, kommt rein.
  // Es hält zufällige Besucher fern, keinen entschlossenen Angreifer.
  // Für echten Schutz: Cloudflare Access oder Supabase Auth vorschalten.
  // ═══════════════════════════════════════════════════════════════════════════
  const PW_HASH = "bc311c5d6adc9e42d6b4ba14ec62028ac1d7d65d7ffd3fb5e44a8deeb1c293a0";
  const AUTH_KEY = "qar_dash_auth";
  const SESSION_HOURS = 12;
  async function sha256(text) {
    const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
    return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, "0")).join("");
  }
  function hasValidSession() {
    try {
      const s = JSON.parse(localStorage.getItem(AUTH_KEY) || "null");
      if (!s?.until) return false;
      if (Date.now() > s.until) {
        localStorage.removeItem(AUTH_KEY);
        return false;
      }
      return true;
    } catch (e) {
      return false;
    }
  }
  function LoginGate({
    onOk
  }) {
    const [pw, setPw] = (0, _react.useState)("");
    const [err, setErr] = (0, _react.useState)("");
    const [busy, setBusy] = (0, _react.useState)(false);
    const submit = async () => {
      if (!pw.trim()) return;
      setBusy(true);
      setErr("");
      const h = await sha256(pw.trim());
      if (h === PW_HASH) {
        localStorage.setItem(AUTH_KEY, JSON.stringify({
          until: Date.now() + SESSION_HOURS * 3600 * 1000
        }));
        onOk();
      } else {
        setErr("Falsches Passwort");
        setPw("");
        // Kleine Verzögerung gegen Brute-Force per Skript
        await new Promise(r => setTimeout(r, 600));
      }
      setBusy(false);
    };
    return /*#__PURE__*/React.createElement("div", {
      style: {
        minHeight: "100vh",
        background: T.black,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 20,
        fontFamily: "'Barlow',sans-serif"
      }
    }, /*#__PURE__*/React.createElement("style", null, css), /*#__PURE__*/React.createElement("div", {
      style: {
        width: "100%",
        maxWidth: 360
      }
    }, /*#__PURE__*/React.createElement("div", {
      style: {
        textAlign: "center",
        marginBottom: 28
      }
    }, /*#__PURE__*/React.createElement("div", {
      className: "cond",
      style: {
        fontSize: 34,
        fontWeight: 900,
        color: T.white,
        letterSpacing: -.5
      }
    }, /*#__PURE__*/React.createElement("span", {
      style: {
        color: T.red
      }
    }, "QAR"), ".GALLERY"), /*#__PURE__*/React.createElement("div", {
      style: {
        fontSize: 11,
        color: T.muted,
        letterSpacing: 2,
        textTransform: "uppercase",
        marginTop: 2
      }
    }, "Founder Dashboard")), /*#__PURE__*/React.createElement("div", {
      className: "card",
      style: {
        padding: 22
      }
    }, /*#__PURE__*/React.createElement("div", {
      style: {
        fontSize: 12,
        color: T.muted,
        marginBottom: 14,
        lineHeight: 1.6
      }
    }, "Interner Bereich — Strategie, KPIs und Journal."), /*#__PURE__*/React.createElement("input", {
      className: "inp",
      type: "password",
      placeholder: "Passwort",
      value: pw,
      onChange: e => {
        setPw(e.target.value);
        setErr("");
      },
      onKeyDown: e => {
        if (e.key === "Enter") submit();
      },
      autoFocus: true,
      style: {
        marginBottom: err ? 6 : 12,
        borderColor: err ? T.red : undefined
      }
    }), err && /*#__PURE__*/React.createElement("div", {
      style: {
        fontSize: 12,
        color: T.red,
        marginBottom: 10
      }
    }, err), /*#__PURE__*/React.createElement("button", {
      className: "btn",
      onClick: submit,
      disabled: busy || !pw.trim(),
      style: {
        width: "100%",
        background: T.red,
        color: "#fff",
        opacity: busy || !pw.trim() ? .5 : 1,
        padding: "12px"
      }
    }, busy ? "Prüfe…" : "Anmelden"), /*#__PURE__*/React.createElement("div", {
      style: {
        fontSize: 10,
        color: "#333",
        marginTop: 12,
        lineHeight: 1.5,
        textAlign: "center"
      }
    }, "Sitzung bleibt ", SESSION_HOURS, " Stunden aktiv")), /*#__PURE__*/React.createElement("div", {
      style: {
        fontSize: 10,
        color: "#2a2a2a",
        textAlign: "center",
        marginTop: 18,
        lineHeight: 1.6
      }
    }, "Zugangsschutz auf Browser-Ebene — kein Ersatz für echte Authentifizierung.")));
  }
  function Dashboard({
    onLogout
  }) {
    const [data, setData] = (0, _react.useState)(null);
    const [tab, setTab] = (0, _react.useState)("overview");
    const [kpiEdit, setKpiEdit] = (0, _react.useState)(false);
    const [kpiD, setKpiD] = (0, _react.useState)({});
    const [ji, setJi] = (0, _react.useState)({
      title: "",
      text: "",
      type: "update"
    });
    const [saving, setSaving] = (0, _react.useState)(false);
    (0, _react.useEffect)(() => {
      load().then(d => {
        if (!d) {
          setData(INITIAL);
          return;
        }
        // Migration: inject seed entries if not present
        const existingIds = (d.journal || []).map(e => e.id);
        const missing = INITIAL.journal.filter(e => !existingIds.includes(e.id));
        if (missing.length > 0) {
          const merged = {
            ...d,
            journal: [...missing, ...(d.journal || [])]
          };
          setData(merged);
          persist(merged);
        } else {
          setData(d);
        }
      });
    }, []);
    const save = async nd => {
      setSaving(true);
      setData(nd);
      await persist(nd);
      setTimeout(() => setSaving(false), 600);
    };
    const updDD = (id, status) => save({
      ...data,
      dd_status: {
        ...data.dd_status,
        [id]: status
      }
    });
    const toggleG = id => save({
      ...data,
      goals_done: {
        ...data.goals_done,
        [id]: !data.goals_done[id]
      }
    });
    const saveKPIs = () => {
      save({
        ...data,
        kpis: {
          ...data.kpis,
          ...kpiD
        }
      });
      setKpiEdit(false);
    };
    const addJ = () => {
      if (!ji.title.trim()) return;
      const e = {
        id: "J" + Date.now(),
        date: new Date().toLocaleDateString("de-DE", {
          day: "2-digit",
          month: "short",
          year: "numeric"
        }),
        ...ji
      };
      save({
        ...data,
        journal: [e, ...data.journal]
      });
      setJi({
        title: "",
        text: "",
        type: "update"
      });
    };
    if (!data) return /*#__PURE__*/React.createElement("div", {
      style: {
        minHeight: "100vh",
        background: T.black,
        display: "flex",
        alignItems: "center",
        justifyContent: "center"
      }
    }, /*#__PURE__*/React.createElement("style", null, css), /*#__PURE__*/React.createElement("div", {
      style: {
        textAlign: "center",
        color: T.muted
      }
    }, /*#__PURE__*/React.createElement("div", {
      style: {
        fontSize: 28,
        animation: "pulse 1.5s infinite"
      }
    }, "⚡"), /*#__PURE__*/React.createElement("div", {
      style: {
        marginTop: 8,
        fontSize: 13
      }
    }, "Lade…")));
    const {
      kpis,
      dd_status,
      goals_done,
      journal
    } = data;
    const allG = WEEKS.flatMap(w => w.goals);
    const doneG = allG.filter(g => goals_done[g.id]).length;
    const critOpen = [...DD_BIZ, ...DD_TECH].filter(i => i.sev === "critical" && (dd_status[i.id] || i.status) === "open").length;
    const TABS = [{
      id: "overview",
      lb: "Übersicht"
    }, {
      id: "vision",
      lb: "Vision & Mission"
    }, {
      id: "architecture",
      lb: "🗺 Architektur"
    }, {
      id: "market",
      lb: "Marktanalyse"
    }, {
      id: "revenue",
      lb: "Revenue Streams"
    }, {
      id: "roadmap",
      lb: "Roadmap"
    }, {
      id: "dd_biz",
      lb: "Business DD"
    }, {
      id: "dd_tech",
      lb: "Tech DD"
    }, {
      id: "journal",
      lb: "Journal"
    }];
    return /*#__PURE__*/React.createElement("div", {
      style: {
        minHeight: "100vh",
        background: T.black,
        paddingBottom: 60
      }
    }, /*#__PURE__*/React.createElement("style", null, css), /*#__PURE__*/React.createElement("div", {
      style: {
        background: T.dark,
        borderBottom: `3px solid ${T.red}`,
        padding: "11px 20px",
        position: "sticky",
        top: 0,
        zIndex: 100
      }
    }, /*#__PURE__*/React.createElement("div", {
      style: {
        maxWidth: 1060,
        margin: "0 auto",
        display: "flex",
        justifyContent: "space-between",
        alignItems: "center"
      }
    }, /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("div", {
      className: "cond",
      style: {
        fontSize: 19,
        fontWeight: 900,
        color: T.white
      }
    }, "QAR.GALLERY ", /*#__PURE__*/React.createElement("span", {
      style: {
        color: T.red
      }
    }, "·"), " STRATEGIC COMMAND"), /*#__PURE__*/React.createElement("div", {
      style: {
        fontSize: 10,
        color: T.muted
      }
    }, "Metaplattform · Digitaler Fahrzeugzwilling · Pre-Seed")), /*#__PURE__*/React.createElement("div", {
      style: {
        display: "flex",
        gap: 7,
        alignItems: "center"
      }
    }, saving && /*#__PURE__*/React.createElement("span", {
      style: {
        fontSize: 10,
        color: T.muted,
        animation: "pulse 1s infinite"
      }
    }, "💾"), critOpen > 0 && /*#__PURE__*/React.createElement("span", {
      className: "tag",
      style: {
        background: `${T.red}22`,
        color: T.red
      }
    }, critOpen, " kritisch"), /*#__PURE__*/React.createElement("span", {
      className: "tag",
      style: {
        background: `${T.green}22`,
        color: T.green
      }
    }, doneG, "/", allG.length, " Ziele"), onLogout && /*#__PURE__*/React.createElement("button", {
      onClick: onLogout,
      title: "Abmelden",
      style: {
        background: "none",
        border: `1px solid ${T.border}`,
        borderRadius: 6,
        padding: "4px 9px",
        color: T.muted,
        fontSize: 11,
        cursor: "pointer",
        fontFamily: "'Barlow',sans-serif",
        fontWeight: 600
      }
    }, "Abmelden")))), /*#__PURE__*/React.createElement("div", {
      style: {
        background: T.dark,
        borderBottom: `1px solid ${T.border}`,
        overflowX: "auto"
      }
    }, /*#__PURE__*/React.createElement("div", {
      style: {
        maxWidth: 1060,
        margin: "0 auto",
        display: "flex",
        minWidth: "max-content"
      }
    }, TABS.map(t => /*#__PURE__*/React.createElement("button", {
      key: t.id,
      onClick: () => setTab(t.id),
      style: {
        background: "none",
        border: "none",
        borderBottom: `2px solid ${tab === t.id ? T.red : "transparent"}`,
        padding: "10px 13px",
        color: tab === t.id ? T.white : T.muted,
        cursor: "pointer",
        fontSize: 12,
        fontWeight: 700,
        fontFamily: "'Barlow',sans-serif",
        transition: "all .15s",
        whiteSpace: "nowrap"
      }
    }, t.lb)))), /*#__PURE__*/React.createElement("div", {
      style: {
        maxWidth: 1060,
        margin: "0 auto",
        padding: "20px"
      },
      className: "fade"
    }, tab === "overview" && /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("div", {
      style: {
        background: "linear-gradient(135deg,#160404,#1e0606,#160a16)",
        border: `1px solid ${T.red}44`,
        borderRadius: 16,
        padding: "22px",
        marginBottom: 18
      }
    }, /*#__PURE__*/React.createElement("div", {
      style: {
        display: "flex",
        justifyContent: "space-between",
        flexWrap: "wrap",
        gap: 14,
        marginBottom: 14
      }
    }, /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("div", {
      style: {
        fontSize: 10,
        color: T.muted,
        textTransform: "uppercase",
        letterSpacing: 2,
        marginBottom: 6
      }
    }, "Investment Readiness"), /*#__PURE__*/React.createElement("div", {
      style: {
        display: "flex",
        alignItems: "baseline",
        gap: 8,
        marginBottom: 6
      }
    }, /*#__PURE__*/React.createElement("span", {
      className: "cond",
      style: {
        fontSize: 64,
        fontWeight: 900,
        color: T.red,
        lineHeight: 1
      }
    }, kpis.readiness), /*#__PURE__*/React.createElement("span", {
      style: {
        fontSize: 20,
        color: T.muted
      }
    }, "/10"), /*#__PURE__*/React.createElement("span", {
      style: {
        fontSize: 13,
        color: T.gold,
        marginLeft: 4
      }
    }, "↑ von 4/10")), /*#__PURE__*/React.createElement("div", {
      style: {
        fontSize: 13,
        color: T.muted
      }
    }, "Pilotkunden bestätigt · Metaplattform-Vision definiert · QAR.codes als Edge-Router")), /*#__PURE__*/React.createElement("div", {
      style: {
        display: "grid",
        gridTemplateColumns: "1fr 1fr 1fr",
        gap: 7
      }
    }, [["✅ Pilotkunden", "Bereit", T.green], ["⚠️ Auth", "Kritisch", T.red], ["⚠️ DSGVO", "Prüfung", T.amber], ["🔮 RWA Token", "Vision", T.purple], ["📝 Verträge", "In Vorb.", T.blue], ["❌ Tests", "Keine", T.red]].map(([l, v, c]) => /*#__PURE__*/React.createElement("div", {
      key: l,
      style: {
        background: "rgba(0,0,0,.4)",
        borderRadius: 8,
        padding: "8px 10px"
      }
    }, /*#__PURE__*/React.createElement("div", {
      style: {
        fontSize: 9,
        color: T.muted
      }
    }, l), /*#__PURE__*/React.createElement("div", {
      style: {
        fontSize: 11,
        fontWeight: 700,
        color: c,
        marginTop: 2
      }
    }, v))))), /*#__PURE__*/React.createElement("div", {
      style: {
        display: "grid",
        gridTemplateColumns: "repeat(4,1fr)",
        gap: 8
      }
    }, [["Clubs", "0", "Ziel: 5", T.red], ["Fahrzeuge", "2", "Ziel: 500", T.blue], ["MRR", "€0", "Ziel: €1.5k", T.gold], ["QR-Scans", "0/Wo", "Ziel: 100/Wo", T.green]].map(([l, v, t, c]) => /*#__PURE__*/React.createElement("div", {
      key: l,
      style: {
        background: "rgba(0,0,0,.3)",
        borderRadius: 10,
        padding: "10px",
        textAlign: "center"
      }
    }, /*#__PURE__*/React.createElement("div", {
      className: "cond",
      style: {
        fontSize: 22,
        fontWeight: 900,
        color: c
      }
    }, v), /*#__PURE__*/React.createElement("div", {
      style: {
        fontSize: 10,
        color: T.muted,
        marginTop: 1
      }
    }, l), /*#__PURE__*/React.createElement("div", {
      style: {
        fontSize: 9,
        color: "#444"
      }
    }, t))))), /*#__PURE__*/React.createElement("div", {
      style: {
        display: "grid",
        gridTemplateColumns: "1fr 1fr",
        gap: 14,
        marginBottom: 16
      }
    }, /*#__PURE__*/React.createElement("div", {
      className: "card"
    }, /*#__PURE__*/React.createElement("div", {
      style: {
        display: "flex",
        justifyContent: "space-between",
        marginBottom: 12
      }
    }, /*#__PURE__*/React.createElement("div", {
      style: {
        fontSize: 10,
        color: T.muted,
        textTransform: "uppercase",
        letterSpacing: 1
      }
    }, "KPIs"), /*#__PURE__*/React.createElement("button", {
      className: "btn",
      onClick: () => {
        setKpiD({
          ...kpis
        });
        setKpiEdit(true);
      },
      style: {
        background: T.card,
        color: T.muted,
        border: `1px solid ${T.border}`,
        fontSize: 10,
        padding: "4px 9px"
      }
    }, "✏️ Update")), /*#__PURE__*/React.createElement(Bar, {
      label: "Clubs mit Vertrag",
      value: kpis.clubs,
      target: kpis.clubs_t,
      color: T.green
    }), /*#__PURE__*/React.createElement(Bar, {
      label: "Fahrzeuge",
      value: kpis.vehicles,
      target: kpis.vehicles_t,
      color: T.blue
    }), /*#__PURE__*/React.createElement(Bar, {
      label: "MRR (€)",
      value: kpis.mrr,
      target: kpis.mrr_t,
      unit: "€",
      color: T.gold
    }), /*#__PURE__*/React.createElement(Bar, {
      label: "QR-Scans/Wo",
      value: kpis.scans,
      target: kpis.scans_t,
      color: T.red
    }), /*#__PURE__*/React.createElement(Bar, {
      label: "Gast→Mitglied %",
      value: kpis.conv,
      target: kpis.conv_t,
      color: T.purple
    })), /*#__PURE__*/React.createElement("div", {
      className: "card"
    }, /*#__PURE__*/React.createElement("div", {
      style: {
        fontSize: 10,
        color: T.muted,
        textTransform: "uppercase",
        letterSpacing: 1,
        marginBottom: 12
      }
    }, "ARR Szenarien — Jahr 5"), SCENARIOS.map(s => /*#__PURE__*/React.createElement("div", {
      key: s.name,
      style: {
        display: "flex",
        gap: 10,
        alignItems: "center",
        padding: "7px 0",
        borderBottom: `1px solid ${T.border}`
      }
    }, /*#__PURE__*/React.createElement("div", {
      style: {
        width: 3,
        height: 32,
        background: s.c,
        borderRadius: 99,
        flexShrink: 0
      }
    }), /*#__PURE__*/React.createElement("div", {
      style: {
        flex: 1
      }
    }, /*#__PURE__*/React.createElement("div", {
      style: {
        fontSize: 12,
        fontWeight: 700,
        color: T.white
      }
    }, s.name), /*#__PURE__*/React.createElement("div", {
      style: {
        fontSize: 10,
        color: T.muted
      }
    }, s.note)), /*#__PURE__*/React.createElement("div", {
      className: "cond",
      style: {
        fontSize: 16,
        fontWeight: 900,
        color: s.c,
        flexShrink: 0
      }
    }, s.y5))))), /*#__PURE__*/React.createElement("div", {
      style: {
        display: "grid",
        gridTemplateColumns: "1fr 1fr",
        gap: 14
      }
    }, [["Business", DD_BIZ, "dd_biz"], ["Tech", DD_TECH, "dd_tech"]].map(([l, items, tid]) => {
      const open = items.filter(i => (dd_status[i.id] || i.status) === "open");
      const crit = open.filter(i => i.sev === "critical");
      return /*#__PURE__*/React.createElement("div", {
        key: l,
        className: "card",
        style: {
          cursor: "pointer"
        },
        onClick: () => setTab(tid)
      }, /*#__PURE__*/React.createElement("div", {
        style: {
          fontSize: 10,
          color: T.muted,
          marginBottom: 6
        }
      }, l, " DD"), /*#__PURE__*/React.createElement("div", {
        style: {
          display: "flex",
          gap: 12,
          alignItems: "baseline"
        }
      }, /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("span", {
        className: "cond",
        style: {
          fontSize: 32,
          fontWeight: 900,
          color: crit.length ? T.red : T.white
        }
      }, open.length), /*#__PURE__*/React.createElement("span", {
        style: {
          fontSize: 12,
          color: T.muted,
          marginLeft: 3
        }
      }, "offen")), crit.length > 0 && /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("span", {
        className: "cond",
        style: {
          fontSize: 20,
          fontWeight: 900,
          color: T.red
        }
      }, crit.length), /*#__PURE__*/React.createElement("span", {
        style: {
          fontSize: 10,
          color: T.red,
          marginLeft: 2
        }
      }, "kritisch"))), /*#__PURE__*/React.createElement("div", {
        style: {
          fontSize: 11,
          color: T.muted,
          marginTop: 6
        }
      }, "Details →"));
    }))), tab === "vision" && /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("div", {
      style: {
        background: "linear-gradient(135deg,#0a0a0a,#160a16)",
        border: `1px solid ${T.purple}44`,
        borderRadius: 16,
        padding: "26px",
        marginBottom: 20
      }
    }, /*#__PURE__*/React.createElement("div", {
      className: "cond",
      style: {
        fontSize: 11,
        color: T.purple,
        textTransform: "uppercase",
        letterSpacing: 3,
        marginBottom: 14
      }
    }, "Mission & Vision"), /*#__PURE__*/React.createElement("div", {
      style: {
        marginBottom: 18
      }
    }, /*#__PURE__*/React.createElement("div", {
      style: {
        fontSize: 10,
        color: T.muted,
        marginBottom: 5,
        textTransform: "uppercase",
        letterSpacing: 1
      }
    }, "Mission"), /*#__PURE__*/React.createElement("div", {
      className: "cond",
      style: {
        fontSize: 22,
        fontWeight: 800,
        color: T.white,
        lineHeight: 1.3
      }
    }, MISSION)), /*#__PURE__*/React.createElement("div", {
      style: {
        marginBottom: 18
      }
    }, /*#__PURE__*/React.createElement("div", {
      style: {
        fontSize: 10,
        color: T.muted,
        marginBottom: 5,
        textTransform: "uppercase",
        letterSpacing: 1
      }
    }, "Vision"), /*#__PURE__*/React.createElement("div", {
      className: "cond",
      style: {
        fontSize: 22,
        fontWeight: 800,
        color: T.gold,
        lineHeight: 1.3
      }
    }, VISION)), /*#__PURE__*/React.createElement("div", {
      style: {
        borderTop: `1px solid ${T.border}`,
        paddingTop: 14
      }
    }, /*#__PURE__*/React.createElement("div", {
      style: {
        fontSize: 10,
        color: T.muted,
        marginBottom: 5,
        textTransform: "uppercase",
        letterSpacing: 1
      }
    }, "Positionierung"), /*#__PURE__*/React.createElement("div", {
      style: {
        fontSize: 17,
        fontWeight: 700,
        color: T.red,
        lineHeight: 1.5,
        fontStyle: "italic"
      }
    }, "„", POSITIONING, "\""))), /*#__PURE__*/React.createElement("div", {
      style: {
        display: "grid",
        gridTemplateColumns: "1fr 1fr",
        gap: 12,
        marginBottom: 24
      }
    }, [["🔍", "Transparenz", "Jeder Eintrag nachvollziehbar. Keine versteckte Fahrzeughistorie."], ["🔒", "Vertrauen", "Verifizierte Daten durch akkreditierte Partner."], ["⚡", "Einfachheit", "Web3-Infrastruktur unsichtbar. Scannen, fertig."], ["🌐", "Offenheit", "API-first. Partner nutzen QAR-Daten mit Halter-Erlaubnis."]].map(([icon, title, text]) => /*#__PURE__*/React.createElement("div", {
      key: title,
      className: "card"
    }, /*#__PURE__*/React.createElement("div", {
      style: {
        fontSize: 26,
        marginBottom: 8
      }
    }, icon), /*#__PURE__*/React.createElement("div", {
      style: {
        fontWeight: 800,
        fontSize: 15,
        color: T.white,
        marginBottom: 5
      }
    }, title), /*#__PURE__*/React.createElement("div", {
      style: {
        fontSize: 13,
        color: T.muted,
        lineHeight: 1.6
      }
    }, text)))), /*#__PURE__*/React.createElement("div", {
      className: "cond",
      style: {
        fontSize: 12,
        color: T.muted,
        letterSpacing: 2,
        marginBottom: 10
      }
    }, "QAR.CODES — STRATEGISCHE ROLLE"), /*#__PURE__*/React.createElement("div", {
      style: {
        background: T.card,
        border: `1px solid ${T.cyan}44`,
        borderRadius: 14,
        padding: "20px",
        marginBottom: 20
      }
    }, /*#__PURE__*/React.createElement("div", {
      style: {
        fontWeight: 800,
        fontSize: 15,
        color: T.white,
        marginBottom: 6
      }
    }, QAR_CODES.role), /*#__PURE__*/React.createElement("div", {
      style: {
        background: T.dark,
        borderRadius: 10,
        padding: "14px",
        marginBottom: 14,
        fontFamily: "'JetBrains Mono',monospace",
        fontSize: 11,
        lineHeight: 2
      }
    }, /*#__PURE__*/React.createElement("div", {
      style: {
        color: T.cyan
      }
    }, "qar.codes/v/QAR-R4T8W3NX"), QAR_CODES.routing.map(([ctx, dest, c]) => /*#__PURE__*/React.createElement("div", {
      key: ctx,
      style: {
        paddingLeft: 16
      }
    }, "├── ", /*#__PURE__*/React.createElement("span", {
      style: {
        color: "#888"
      }
    }, ctx.padEnd(15)), "→ ", /*#__PURE__*/React.createElement("span", {
      style: {
        color: c
      }
    }, dest)))), /*#__PURE__*/React.createElement("div", {
      style: {
        fontSize: 13,
        color: T.muted,
        lineHeight: 1.7
      }
    }, QAR_CODES.vs)), /*#__PURE__*/React.createElement("div", {
      className: "cond",
      style: {
        fontSize: 12,
        color: T.muted,
        letterSpacing: 2,
        marginBottom: 10
      }
    }, "METAPLATTFORM ARCHITEKTUR"), LAYERS.map((l, i) => /*#__PURE__*/React.createElement("div", {
      key: i,
      style: {
        background: T.card,
        border: `1px solid ${l.color}33`,
        borderRadius: 11,
        padding: "13px 15px",
        marginBottom: 9,
        display: "flex",
        gap: 12,
        alignItems: "flex-start"
      }
    }, /*#__PURE__*/React.createElement("span", {
      className: "tag",
      style: {
        background: `${l.color}22`,
        color: l.color,
        flexShrink: 0
      }
    }, l.layer), /*#__PURE__*/React.createElement("div", {
      style: {
        flex: 1
      }
    }, /*#__PURE__*/React.createElement("div", {
      style: {
        fontWeight: 800,
        fontSize: 14,
        color: T.white,
        marginBottom: 3
      }
    }, l.name), /*#__PURE__*/React.createElement("div", {
      style: {
        fontSize: 12,
        color: T.muted,
        marginBottom: 7
      }
    }, l.flow), /*#__PURE__*/React.createElement("div", {
      style: {
        display: "flex",
        gap: 5,
        flexWrap: "wrap"
      }
    }, l.items.map((it, j) => /*#__PURE__*/React.createElement("span", {
      key: j,
      style: {
        background: T.dark,
        border: `1px solid ${T.border}`,
        borderRadius: 5,
        padding: "2px 7px",
        fontSize: 10,
        color: "#777"
      }
    }, it))))))), tab === "architecture" && /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("div", {
      className: "cond",
      style: {
        fontSize: 22,
        fontWeight: 900,
        color: T.white,
        marginBottom: 4
      }
    }, "SYSTEM ARCHITEKTUR & DATENFLUSS"), /*#__PURE__*/React.createElement("div", {
      style: {
        fontSize: 13,
        color: T.muted,
        marginBottom: 24,
        lineHeight: 1.7
      }
    }, "Wo liegen welche Daten, warum — und wie fließen sie beim QR-Scan."), /*#__PURE__*/React.createElement("div", {
      className: "cond",
      style: {
        fontSize: 11,
        color: T.muted,
        letterSpacing: 2,
        marginBottom: 12
      }
    }, "DOMAIN-ARCHITEKTUR"), /*#__PURE__*/React.createElement("div", {
      style: {
        display: "grid",
        gridTemplateColumns: "1fr auto 1fr",
        gap: 0,
        alignItems: "center",
        marginBottom: 28
      }
    }, /*#__PURE__*/React.createElement("div", {
      style: {
        background: `${T.cyan}12`,
        border: `2px solid ${T.cyan}66`,
        borderRadius: 14,
        padding: "20px"
      }
    }, /*#__PURE__*/React.createElement("div", {
      className: "cond mono",
      style: {
        fontSize: 22,
        fontWeight: 900,
        color: T.cyan,
        marginBottom: 8
      }
    }, "QAR.codes"), /*#__PURE__*/React.createElement("div", {
      className: "tag",
      style: {
        background: `${T.cyan}22`,
        color: T.cyan,
        marginBottom: 12
      }
    }, "Edge Router"), /*#__PURE__*/React.createElement("div", {
      style: {
        fontSize: 12,
        color: T.muted,
        lineHeight: 1.8,
        marginBottom: 12
      }
    }, "Cloudflare Workers", /*#__PURE__*/React.createElement("br", null), "<1ms Latenz weltweit", /*#__PURE__*/React.createElement("br", null), "Kein eigener Server", /*#__PURE__*/React.createElement("br", null), "Kein Datenspeicher"), /*#__PURE__*/React.createElement("div", {
      style: {
        borderTop: `1px solid ${T.cyan}33`,
        paddingTop: 10
      }
    }, /*#__PURE__*/React.createElement("div", {
      style: {
        fontSize: 10,
        color: T.muted,
        marginBottom: 6
      }
    }, "ENTHÄLT"), ["Routing-Logik", "Kontext-Erkennung", "Token-Validierung", "Redirect-Regeln", "Partner-Konfiguration"].map(i => /*#__PURE__*/React.createElement("div", {
      key: i,
      style: {
        display: "flex",
        gap: 6,
        alignItems: "center",
        marginBottom: 3
      }
    }, /*#__PURE__*/React.createElement("div", {
      style: {
        width: 5,
        height: 5,
        borderRadius: "50%",
        background: T.cyan,
        flexShrink: 0
      }
    }), /*#__PURE__*/React.createElement("span", {
      style: {
        fontSize: 11,
        color: "#888"
      }
    }, i)))), /*#__PURE__*/React.createElement("div", {
      style: {
        marginTop: 10,
        padding: "8px",
        background: `${T.cyan}0f`,
        borderRadius: 8,
        fontSize: 10,
        color: T.cyan
      }
    }, "qar.codes/v/QAR-XXXXXXXX", /*#__PURE__*/React.createElement("br", null), /*#__PURE__*/React.createElement("span", {
      style: {
        color: T.muted
      }
    }, "28 Zeichen · optimal scanbar"))), /*#__PURE__*/React.createElement("div", {
      style: {
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        padding: "0 16px",
        gap: 6
      }
    }, /*#__PURE__*/React.createElement("div", {
      style: {
        fontSize: 10,
        color: T.muted,
        textAlign: "center",
        whiteSpace: "nowrap"
      }
    }, "alle Daten"), /*#__PURE__*/React.createElement("div", {
      style: {
        fontSize: 28,
        color: T.border
      }
    }, "⟷"), /*#__PURE__*/React.createElement("div", {
      style: {
        fontSize: 10,
        color: T.muted,
        textAlign: "center",
        whiteSpace: "nowrap"
      }
    }, "kein Storage")), /*#__PURE__*/React.createElement("div", {
      style: {
        background: `${T.red}0f`,
        border: `2px solid ${T.red}55`,
        borderRadius: 14,
        padding: "20px"
      }
    }, /*#__PURE__*/React.createElement("div", {
      className: "cond mono",
      style: {
        fontSize: 22,
        fontWeight: 900,
        color: T.red,
        marginBottom: 8
      }
    }, "QAR.gallery"), /*#__PURE__*/React.createElement("div", {
      className: "tag",
      style: {
        background: `${T.red}22`,
        color: T.red,
        marginBottom: 12
      }
    }, "Plattform & Daten"), /*#__PURE__*/React.createElement("div", {
      style: {
        fontSize: 12,
        color: T.muted,
        lineHeight: 1.8,
        marginBottom: 12
      }
    }, "Supabase (PostgreSQL)", /*#__PURE__*/React.createElement("br", null), "GitHub Pages (App)", /*#__PURE__*/React.createElement("br", null), "React Frontend", /*#__PURE__*/React.createElement("br", null), "REST API"), /*#__PURE__*/React.createElement("div", {
      style: {
        borderTop: `1px solid ${T.red}33`,
        paddingTop: 10
      }
    }, /*#__PURE__*/React.createElement("div", {
      style: {
        fontSize: 10,
        color: T.muted,
        marginBottom: 6
      }
    }, "ENTHÄLT"), ["Nutzerkonten & Auth", "Fahrzeugakten", "Logbuch / Historie", "Club-Features", "Chat / Threads", "Medien / Bilder", "API-Endpunkte", "Admin-Panel"].map(i => /*#__PURE__*/React.createElement("div", {
      key: i,
      style: {
        display: "flex",
        gap: 6,
        alignItems: "center",
        marginBottom: 3
      }
    }, /*#__PURE__*/React.createElement("div", {
      style: {
        width: 5,
        height: 5,
        borderRadius: "50%",
        background: T.red,
        flexShrink: 0
      }
    }), /*#__PURE__*/React.createElement("span", {
      style: {
        fontSize: 11,
        color: "#888"
      }
    }, i)))))), /*#__PURE__*/React.createElement("div", {
      className: "cond",
      style: {
        fontSize: 11,
        color: T.muted,
        letterSpacing: 2,
        marginBottom: 12
      }
    }, "DATENFLUSS BEIM QR-SCAN"), /*#__PURE__*/React.createElement("div", {
      style: {
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        marginBottom: 4
      }
    }, /*#__PURE__*/React.createElement("div", {
      style: {
        background: T.card,
        border: `2px solid ${T.border}`,
        borderRadius: 12,
        padding: "14px 20px",
        textAlign: "center",
        width: "100%",
        maxWidth: 320
      }
    }, /*#__PURE__*/React.createElement("div", {
      style: {
        fontSize: 24,
        marginBottom: 4
      }
    }, "📷"), /*#__PURE__*/React.createElement("div", {
      style: {
        fontWeight: 800,
        fontSize: 15,
        color: T.white
      }
    }, "QR-Code Scan"), /*#__PURE__*/React.createElement("div", {
      className: "mono",
      style: {
        fontSize: 11,
        color: T.muted,
        marginTop: 4
      }
    }, "qar.codes/v/QAR-R4T8W3NX")), /*#__PURE__*/React.createElement("div", {
      style: {
        width: 2,
        height: 20,
        background: T.border
      }
    }), /*#__PURE__*/React.createElement("div", {
      style: {
        fontSize: 10,
        color: T.muted
      }
    }, "HTTP Request"), /*#__PURE__*/React.createElement("div", {
      style: {
        width: 2,
        height: 20,
        background: T.border
      }
    })), /*#__PURE__*/React.createElement("div", {
      style: {
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        marginBottom: 4
      }
    }, /*#__PURE__*/React.createElement("div", {
      style: {
        background: `${T.cyan}12`,
        border: `2px solid ${T.cyan}66`,
        borderRadius: 12,
        padding: "14px 20px",
        width: "100%",
        maxWidth: 440
      }
    }, /*#__PURE__*/React.createElement("div", {
      style: {
        display: "flex",
        justifyContent: "space-between",
        alignItems: "center",
        marginBottom: 8
      }
    }, /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("div", {
      style: {
        fontWeight: 800,
        fontSize: 14,
        color: T.cyan
      }
    }, "⚡ Cloudflare Edge Worker"), /*#__PURE__*/React.createElement("div", {
      style: {
        fontSize: 11,
        color: T.muted,
        marginTop: 2
      }
    }, "qar.codes · <1ms · weltweit")), /*#__PURE__*/React.createElement("span", {
      className: "tag",
      style: {
        background: `${T.cyan}22`,
        color: T.cyan
      }
    }, "QAR.codes")), /*#__PURE__*/React.createElement("div", {
      style: {
        fontSize: 12,
        color: T.muted,
        lineHeight: 1.6
      }
    }, "Liest HTTP-Header: ", /*#__PURE__*/React.createElement("span", {
      style: {
        color: T.white
      }
    }, "Authorization · X-Partner-ID · User-Agent"), /*#__PURE__*/React.createElement("br", null), "Entscheidet Kontext → leitet weiter")), /*#__PURE__*/React.createElement("div", {
      style: {
        width: 2,
        height: 16,
        background: T.border
      }
    })), /*#__PURE__*/React.createElement("div", {
      style: {
        background: `${T.border}44`,
        border: `1px solid ${T.border}`,
        borderRadius: 10,
        padding: "10px 14px",
        marginBottom: 12,
        textAlign: "center",
        fontSize: 12,
        color: T.muted
      }
    }, "🔀 Kontexterkennung — wer fragt an?"), /*#__PURE__*/React.createElement("div", {
      style: {
        display: "grid",
        gridTemplateColumns: "repeat(5,1fr)",
        gap: 8,
        marginBottom: 4
      }
    }, [{
      ctx: "Browser",
      icon: "👤",
      label: "Consumer",
      dest: "Fahrzeugseite",
      color: T.green,
      view: "public"
    }, {
      ctx: "Werkstatt-Token",
      icon: "🔧",
      label: "Werkstatt",
      dest: "Technische Akte",
      color: T.amber,
      view: "workshop"
    }, {
      ctx: "Versicherungs-Key",
      icon: "🏢",
      label: "Versicherung",
      dest: "Strukturiertes JSON",
      color: T.blue,
      view: "insurance"
    }, {
      ctx: "Gutachter-Zert.",
      icon: "📋",
      label: "Gutachter",
      dest: "Vollst. Historie",
      color: T.purple,
      view: "expert"
    }, {
      ctx: "Händler-Token",
      icon: "🏎️",
      label: "Händler",
      dest: "RWA + Wert",
      color: T.gold,
      view: "dealer"
    }].map(p => /*#__PURE__*/React.createElement("div", {
      key: p.ctx,
      style: {
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        gap: 0
      }
    }, /*#__PURE__*/React.createElement("div", {
      style: {
        width: 2,
        height: 16,
        background: T.border
      }
    }), /*#__PURE__*/React.createElement("div", {
      style: {
        background: T.card,
        border: `1.5px solid ${p.color}55`,
        borderRadius: 10,
        padding: "10px 8px",
        width: "100%",
        textAlign: "center"
      }
    }, /*#__PURE__*/React.createElement("div", {
      style: {
        fontSize: 18,
        marginBottom: 4
      }
    }, p.icon), /*#__PURE__*/React.createElement("div", {
      style: {
        fontWeight: 700,
        fontSize: 11,
        color: p.color,
        marginBottom: 2
      }
    }, p.label), /*#__PURE__*/React.createElement("div", {
      style: {
        fontSize: 9,
        color: T.muted,
        lineHeight: 1.4
      }
    }, p.dest), /*#__PURE__*/React.createElement("div", {
      className: "mono",
      style: {
        fontSize: 8,
        color: "#444",
        marginTop: 4
      }
    }, "?view=", p.view))))), /*#__PURE__*/React.createElement("div", {
      style: {
        display: "flex",
        justifyContent: "center",
        gap: 0,
        marginBottom: 0
      }
    }, [T.green, T.amber, T.blue, T.purple, T.gold].map((c, i) => /*#__PURE__*/React.createElement("div", {
      key: i,
      style: {
        flex: 1,
        display: "flex",
        flexDirection: "column",
        alignItems: "center"
      }
    }, /*#__PURE__*/React.createElement("div", {
      style: {
        width: 2,
        height: 20,
        background: c
      }
    })))), /*#__PURE__*/React.createElement("div", {
      style: {
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        marginBottom: 4
      }
    }, /*#__PURE__*/React.createElement("div", {
      style: {
        background: `${T.red}0f`,
        border: `2px solid ${T.red}55`,
        borderRadius: 12,
        padding: "14px 20px",
        width: "100%"
      }
    }, /*#__PURE__*/React.createElement("div", {
      style: {
        display: "flex",
        justifyContent: "space-between",
        alignItems: "center",
        marginBottom: 8
      }
    }, /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("div", {
      style: {
        fontWeight: 800,
        fontSize: 14,
        color: T.red
      }
    }, "🗄 QAR.gallery API"), /*#__PURE__*/React.createElement("div", {
      style: {
        fontSize: 11,
        color: T.muted,
        marginTop: 2
      }
    }, "Supabase · PostgreSQL · REST")), /*#__PURE__*/React.createElement("span", {
      className: "tag",
      style: {
        background: `${T.red}22`,
        color: T.red
      }
    }, "QAR.gallery")), /*#__PURE__*/React.createElement("div", {
      style: {
        display: "grid",
        gridTemplateColumns: "repeat(5,1fr)",
        gap: 6
      }
    }, [{
      label: "Public View",
      cols: ["Modell", "Baujahr", "Fotos", "Events", "Status"],
      c: T.green
    }, {
      label: "Workshop",
      cols: ["Logbuch", "Service", "Technisch", "FIN", "Logbuch"],
      c: T.amber
    }, {
      label: "Insurance",
      cols: ["Halter", "Schäden", "TÜV", "Wert", "Vollkasko"],
      c: T.blue
    }, {
      label: "Expert",
      cols: ["Alle Daten", "Signaturen", "Blockchain", "Gutachten", "Zertifikat"],
      c: T.purple
    }, {
      label: "Dealer",
      cols: ["RWA-Token", "Werthistorie", "Eigentümer", "Vollständig", "Verifiziert"],
      c: T.gold
    }].map(v => /*#__PURE__*/React.createElement("div", {
      key: v.label,
      style: {
        background: T.dark,
        borderRadius: 8,
        padding: "8px"
      }
    }, /*#__PURE__*/React.createElement("div", {
      style: {
        fontSize: 9,
        fontWeight: 700,
        color: v.c,
        marginBottom: 5
      }
    }, v.label), v.cols.map(col => /*#__PURE__*/React.createElement("div", {
      key: col,
      style: {
        fontSize: 8,
        color: "#555",
        marginBottom: 2,
        display: "flex",
        gap: 3,
        alignItems: "center"
      }
    }, /*#__PURE__*/React.createElement("div", {
      style: {
        width: 3,
        height: 3,
        borderRadius: "50%",
        background: v.c,
        flexShrink: 0
      }
    }), col)))))), /*#__PURE__*/React.createElement("div", {
      style: {
        width: 2,
        height: 20,
        background: T.border
      }
    })), /*#__PURE__*/React.createElement("div", {
      style: {
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        marginBottom: 28
      }
    }, /*#__PURE__*/React.createElement("div", {
      style: {
        background: T.card,
        border: `1px solid ${T.green}44`,
        borderRadius: 12,
        padding: "14px 20px",
        width: "100%",
        maxWidth: 380,
        textAlign: "center"
      }
    }, /*#__PURE__*/React.createElement("div", {
      style: {
        fontWeight: 800,
        fontSize: 14,
        color: T.green,
        marginBottom: 4
      }
    }, "✓ Response an Aufrufer"), /*#__PURE__*/React.createElement("div", {
      style: {
        fontSize: 12,
        color: T.muted
      }
    }, "HTML · JSON · RWA-Link — je nach Kontext"))), /*#__PURE__*/React.createElement("div", {
      className: "cond",
      style: {
        fontSize: 11,
        color: T.muted,
        letterSpacing: 2,
        marginBottom: 10
      }
    }, "DATEN: WAS LIEGT WO UND WARUM"), /*#__PURE__*/React.createElement("div", {
      style: {
        background: T.card,
        border: `1px solid ${T.border}`,
        borderRadius: 12,
        overflow: "hidden",
        marginBottom: 20
      }
    }, /*#__PURE__*/React.createElement("table", null, /*#__PURE__*/React.createElement("thead", null, /*#__PURE__*/React.createElement("tr", null, /*#__PURE__*/React.createElement("th", null, "Datenkategorie"), /*#__PURE__*/React.createElement("th", null, "Liegt auf"), /*#__PURE__*/React.createElement("th", null, "Warum dort"), /*#__PURE__*/React.createElement("th", null, "Wer kann zugreifen"))), /*#__PURE__*/React.createElement("tbody", null, [["Nutzerkonten, Auth", "QAR.gallery (Supabase)", "Datenbank mit RLS — nur eigene Daten sichtbar", "Nur der Nutzer selbst"], ["Fahrzeugakte, Logbuch", "QAR.gallery (Supabase)", "Relationale Daten, verknüpft mit Nutzer + Events", "Nutzer + verifizierte Partner (je View)"], ["Fotos / Medien", "QAR.gallery (Supabase Storage)", "CDN-fähig, direkt mit Fahrzeug verknüpft", "Je nach pub_gallery Setting"], ["QR-Code-URL", "QAR.codes (nur Routing)", "Kurz, neutral, markenunabhängig — kein Datenspeicher", "Öffentlich (jeder kann scannen)"], ["Routing-Regeln", "QAR.codes (Cloudflare KV)", "Edge-nah, <1ms, kein Server-Roundtrip", "Nur QAR.codes Worker"], ["Partner-Tokens", "QAR.gallery (Supabase)", "Sicher verwaltet, rotierbar, auditierbar", "Nur QAR-Admin + Partner selbst"], ["RWA-Token (Phase 4)", "Blockchain (Polygon/Base)", "Unveränderlich, transferierbar, kein Single Point of Failure", "Öffentlich verifizierbar"], ["Session / Auth-Token", "Browser (localStorage)", "Client-seitig für Performance", "Nur der Browser des Nutzers"]].map(([cat, where, why, who]) => /*#__PURE__*/React.createElement("tr", {
      key: cat
    }, /*#__PURE__*/React.createElement("td", {
      style: {
        color: T.white,
        fontWeight: 600
      }
    }, cat), /*#__PURE__*/React.createElement("td", null, /*#__PURE__*/React.createElement("span", {
      className: "tag",
      style: {
        background: where.includes("codes") ? `${T.cyan}22` : where.includes("Blockchain") ? `${T.purple}22` : `${T.red}22`,
        color: where.includes("codes") ? T.cyan : where.includes("Blockchain") ? T.purple : T.red
      }
    }, where.split(" ")[0] + " " + where.split(" ")[1])), /*#__PURE__*/React.createElement("td", {
      style: {
        color: T.muted
      }
    }, why), /*#__PURE__*/React.createElement("td", {
      style: {
        color: "#666"
      }
    }, who)))))), /*#__PURE__*/React.createElement("div", {
      style: {
        background: "linear-gradient(135deg,#0a0f16,#0a160f)",
        border: `1px solid ${T.cyan}44`,
        borderRadius: 12,
        padding: "16px 18px"
      }
    }, /*#__PURE__*/React.createElement("div", {
      style: {
        fontWeight: 800,
        fontSize: 14,
        color: T.white,
        marginBottom: 6
      }
    }, "💡 Das zentrale Designprinzip"), /*#__PURE__*/React.createElement("div", {
      style: {
        fontSize: 13,
        color: T.muted,
        lineHeight: 1.8
      }
    }, /*#__PURE__*/React.createElement("strong", {
      style: {
        color: T.cyan
      }
    }, "QAR.codes"), " kennt keine Daten — es kennt nur Kontext.", /*#__PURE__*/React.createElement("br", null), /*#__PURE__*/React.createElement("strong", {
      style: {
        color: T.red
      }
    }, "QAR.gallery"), " kennt keine Aufrufer — es kennt nur Daten.", /*#__PURE__*/React.createElement("br", null), "Die Intelligenz liegt im Routing. Das macht das System erweiterbar ohne je einen QR-Aufkleber zu ersetzen."))), tab === "market" && /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("div", {
      className: "cond",
      style: {
        fontSize: 22,
        fontWeight: 900,
        color: T.white,
        marginBottom: 4
      }
    }, "BUSINESS EVALUATION"), /*#__PURE__*/React.createElement("div", {
      style: {
        fontSize: 13,
        color: T.muted,
        marginBottom: 20,
        lineHeight: 1.7
      }
    }, "Simulierte Marktbewertung basierend auf quantitativen Marktdaten, Segment-TAMs und Phasenpotentialen."), (() => {
      const computable = MARKET_SEGS.filter(s => calcSOM(s.size_de, s.pen));
      const excluded = MARKET_SEGS.filter(s => !calcSOM(s.size_de, s.pen));
      const totalLo = computable.reduce((sum, s) => sum + calcSOM(s.size_de, s.pen).lo, 0);
      const totalHi = computable.reduce((sum, s) => sum + calcSOM(s.size_de, s.pen).hi, 0);
      return /*#__PURE__*/React.createElement("div", {
        style: {
          background: T.card,
          border: `1.5px solid ${T.red}55`,
          borderRadius: 12,
          padding: "16px 18px",
          marginBottom: 16
        }
      }, /*#__PURE__*/React.createElement("div", {
        style: {
          fontSize: 11,
          color: T.muted,
          fontWeight: 700,
          letterSpacing: 1,
          marginBottom: 4
        }
      }, "GESAMT-SOM (DE) · SUMME DER REALISTISCH ERREICHBAREN SEGMENTE"), /*#__PURE__*/React.createElement("div", {
        className: "cond",
        style: {
          fontSize: 28,
          fontWeight: 900,
          color: T.red,
          marginBottom: 6
        }
      }, formatCurrencyFromNumber(totalLo), "–", formatCurrencyFromNumber(totalHi)), /*#__PURE__*/React.createElement("div", {
        style: {
          fontSize: 11,
          color: T.muted,
          lineHeight: 1.6
        }
      }, "Aus ", computable.length, " von ", MARKET_SEGS.length, " Segmenten (SAM × Penetrationsrate).", excluded.length > 0 && /*#__PURE__*/React.createElement(React.Fragment, null, " \"", excluded.map(s => s.name).join(", "), "\" bewusst nicht enthalten — dort liegt keine Prozent-Penetration vor, eine Summierung würde falsche Genauigkeit vortäuschen.")));
    })(), /*#__PURE__*/React.createElement("div", {
      className: "cond",
      style: {
        fontSize: 12,
        color: T.muted,
        letterSpacing: 2,
        marginBottom: 10
      }
    }, "WO WIR ECHTEN MEHRWERT LIEFERN"), /*#__PURE__*/React.createElement("div", {
      style: {
        fontSize: 11,
        color: T.muted,
        marginBottom: 14,
        lineHeight: 1.6
      }
    }, "Je Marktteilnehmer: das konkrete Problem, was wir tatsächlich gebaut haben (nicht nur geplant), und eine ehrliche Fit-Einschätzung."), MARKET_FIT.map((m, i) => /*#__PURE__*/React.createElement("div", {
      key: i,
      style: {
        background: T.card,
        border: `1px solid ${m.color}33`,
        borderRadius: 11,
        padding: "14px 16px",
        marginBottom: 10
      }
    }, /*#__PURE__*/React.createElement("div", {
      style: {
        display: "flex",
        justifyContent: "space-between",
        alignItems: "center",
        marginBottom: 8,
        gap: 8,
        flexWrap: "wrap"
      }
    }, /*#__PURE__*/React.createElement("div", {
      style: {
        fontWeight: 800,
        fontSize: 14,
        color: T.white
      }
    }, m.group), /*#__PURE__*/React.createElement("span", {
      className: "tag",
      style: {
        background: `${m.color}22`,
        color: m.color
      }
    }, "Fit: ", m.fit)), /*#__PURE__*/React.createElement("div", {
      style: {
        fontSize: 12,
        color: T.muted,
        lineHeight: 1.6,
        marginBottom: 8
      }
    }, /*#__PURE__*/React.createElement("span", {
      style: {
        color: "#999",
        fontWeight: 700
      }
    }, "Problem: "), m.problem), /*#__PURE__*/React.createElement("div", {
      style: {
        fontSize: 12,
        color: T.muted,
        lineHeight: 1.6,
        marginBottom: 8
      }
    }, /*#__PURE__*/React.createElement("span", {
      style: {
        color: "#999",
        fontWeight: 700
      }
    }, "Unsere Lösung: "), m.solution), /*#__PURE__*/React.createElement("div", {
      style: {
        fontSize: 10,
        color: "#666",
        lineHeight: 1.6,
        fontStyle: "italic"
      }
    }, m.evidence))), /*#__PURE__*/React.createElement("div", {
      className: "cond",
      style: {
        fontSize: 12,
        color: T.muted,
        letterSpacing: 2,
        marginBottom: 10,
        marginTop: 20
      }
    }, "VERTRIEBSSTRATEGIE"), SALES_STRATEGY.map((s, i) => /*#__PURE__*/React.createElement("div", {
      key: i,
      style: {
        background: T.card,
        border: `1px solid ${s.color}33`,
        borderRadius: 11,
        padding: "14px 16px",
        marginBottom: 10
      }
    }, /*#__PURE__*/React.createElement("div", {
      style: {
        display: "flex",
        gap: 8,
        alignItems: "center",
        marginBottom: 8
      }
    }, /*#__PURE__*/React.createElement("span", {
      className: "tag",
      style: {
        background: `${s.color}22`,
        color: s.color
      }
    }, "Priorität ", s.prio), /*#__PURE__*/React.createElement("div", {
      style: {
        fontWeight: 800,
        fontSize: 14,
        color: T.white
      }
    }, s.target)), /*#__PURE__*/React.createElement("div", {
      style: {
        fontSize: 12,
        color: T.muted,
        lineHeight: 1.6,
        marginBottom: 8
      }
    }, /*#__PURE__*/React.createElement("span", {
      style: {
        color: "#999",
        fontWeight: 700
      }
    }, "Ansatz: "), s.approach), /*#__PURE__*/React.createElement("div", {
      style: {
        fontSize: 11,
        color: s.color,
        lineHeight: 1.6,
        fontWeight: 700
      }
    }, "→ ", s.next))), /*#__PURE__*/React.createElement("div", {
      className: "cond",
      style: {
        fontSize: 12,
        color: T.muted,
        letterSpacing: 2,
        marginBottom: 10,
        marginTop: 20
      }
    }, "MARKTSEGMENTE"), MARKET_SEGS.map((seg, i) => /*#__PURE__*/React.createElement("div", {
      key: i,
      style: {
        background: T.card,
        border: `1px solid ${seg.color}33`,
        borderRadius: 11,
        padding: "14px 16px",
        marginBottom: 10
      }
    }, /*#__PURE__*/React.createElement("div", {
      style: {
        display: "flex",
        justifyContent: "space-between",
        flexWrap: "wrap",
        gap: 10,
        marginBottom: 10
      }
    }, /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("div", {
      style: {
        display: "flex",
        gap: 7,
        alignItems: "center",
        marginBottom: 4
      }
    }, /*#__PURE__*/React.createElement("span", {
      className: "tag",
      style: {
        background: `${seg.color}22`,
        color: seg.color
      }
    }, "Phase ", seg.phase), /*#__PURE__*/React.createElement("span", {
      style: {
        fontSize: 10,
        color: T.muted
      }
    }, seg.timeline, " · ", seg.price)), /*#__PURE__*/React.createElement("div", {
      style: {
        fontWeight: 800,
        fontSize: 15,
        color: T.white
      }
    }, seg.name), /*#__PURE__*/React.createElement("div", {
      style: {
        fontSize: 12,
        color: T.muted,
        marginTop: 2
      }
    }, seg.model, " · Penetration: ", seg.pen)), /*#__PURE__*/React.createElement("div", {
      style: {
        display: "flex",
        gap: 10
      }
    }, [["DE", seg.size_de], ["EU", seg.size_eu], ["Global", seg.size_g]].map(([l, v]) => /*#__PURE__*/React.createElement("div", {
      key: l,
      style: {
        textAlign: "center"
      }
    }, /*#__PURE__*/React.createElement("div", {
      style: {
        fontSize: 9,
        color: T.muted
      }
    }, l), /*#__PURE__*/React.createElement("div", {
      className: "cond",
      style: {
        fontSize: 15,
        fontWeight: 900,
        color: seg.color
      }
    }, v), /*#__PURE__*/React.createElement("div", {
      style: {
        fontSize: 8,
        color: "#444"
      }
    }, "SAM"))))), /*#__PURE__*/React.createElement("div", {
      style: {
        display: "flex",
        gap: 7,
        flexWrap: "wrap",
        marginBottom: 8
      }
    }, [seg.tam_de, seg.tam_eu].map((t, j) => /*#__PURE__*/React.createElement("span", {
      key: j,
      style: {
        background: T.dark,
        border: `1px solid ${T.border}`,
        borderRadius: 5,
        padding: "2px 8px",
        fontSize: 10,
        color: "#777"
      }
    }, "TAM: ", t))), /*#__PURE__*/React.createElement("div", {
      style: {
        background: `${seg.color}0d`,
        border: `1px solid ${seg.color}33`,
        borderRadius: 8,
        padding: "8px 11px",
        display: "flex",
        justifyContent: "space-between",
        alignItems: "center",
        flexWrap: "wrap",
        gap: 6
      }
    }, /*#__PURE__*/React.createElement("span", {
      style: {
        fontSize: 10,
        color: T.muted,
        fontWeight: 700,
        letterSpacing: .5
      }
    }, "SOM (DE) · realistisch erreichbar"), /*#__PURE__*/React.createElement("span", {
      className: "cond",
      style: {
        fontSize: 14,
        fontWeight: 900,
        color: seg.color
      }
    }, formatSOM(seg.size_de, seg.pen) || "nicht direkt vergleichbar")))), /*#__PURE__*/React.createElement("div", {
      className: "cond",
      style: {
        fontSize: 12,
        color: T.muted,
        letterSpacing: 2,
        margin: "22px 0 10px"
      }
    }, "ARR-SZENARIEN (€)"), /*#__PURE__*/React.createElement("div", {
      style: {
        background: T.card,
        border: `1px solid ${T.border}`,
        borderRadius: 12,
        overflow: "hidden",
        marginBottom: 20
      }
    }, /*#__PURE__*/React.createElement("table", null, /*#__PURE__*/React.createElement("thead", null, /*#__PURE__*/React.createElement("tr", null, /*#__PURE__*/React.createElement("th", null, "Szenario"), /*#__PURE__*/React.createElement("th", null, "Jahr 1"), /*#__PURE__*/React.createElement("th", null, "Jahr 2"), /*#__PURE__*/React.createElement("th", null, "Jahr 3"), /*#__PURE__*/React.createElement("th", null, "Jahr 5"), /*#__PURE__*/React.createElement("th", null, "Annahmen"))), /*#__PURE__*/React.createElement("tbody", null, SCENARIOS.map(s => /*#__PURE__*/React.createElement("tr", {
      key: s.name
    }, /*#__PURE__*/React.createElement("td", null, /*#__PURE__*/React.createElement("span", {
      style: {
        fontWeight: 700,
        color: s.c
      }
    }, s.name)), /*#__PURE__*/React.createElement("td", {
      className: "mono",
      style: {
        color: T.white
      }
    }, s.y1), /*#__PURE__*/React.createElement("td", {
      className: "mono",
      style: {
        color: T.white
      }
    }, s.y2), /*#__PURE__*/React.createElement("td", {
      className: "mono",
      style: {
        color: T.white
      }
    }, s.y3), /*#__PURE__*/React.createElement("td", {
      className: "mono",
      style: {
        fontWeight: 800,
        color: s.c,
        fontSize: 13
      }
    }, s.y5), /*#__PURE__*/React.createElement("td", {
      style: {
        color: T.muted
      }
    }, s.note)))))), /*#__PURE__*/React.createElement("div", {
      className: "cond",
      style: {
        fontSize: 12,
        color: T.muted,
        letterSpacing: 2,
        marginBottom: 10
      }
    }, "BEWERTUNGSSIMULATION (SaaS/Platform Multiples)"), /*#__PURE__*/React.createElement("div", {
      style: {
        display: "grid",
        gridTemplateColumns: "repeat(4,1fr)",
        gap: 9,
        marginBottom: 14
      }
    }, [{
      s: "Seed 2026",
      arr: "€36k–90k",
      mult: "15–20x",
      val: "€540k–1.8M",
      c: T.red
    }, {
      s: "Series A 2027",
      arr: "€320k–800k",
      mult: "20–30x",
      val: "€6M–24M",
      c: T.amber
    }, {
      s: "Series B 2028",
      arr: "€1.8M–6M",
      mult: "25–40x",
      val: "€45M–240M",
      c: T.gold
    }, {
      s: "Exit/IPO 2030",
      arr: "€12M–200M+",
      mult: "30–50x",
      val: "€360M–10B",
      c: T.purple
    }].map(v => /*#__PURE__*/React.createElement("div", {
      key: v.s,
      style: {
        background: T.card,
        border: `1px solid ${v.c}33`,
        borderRadius: 11,
        padding: "12px"
      }
    }, /*#__PURE__*/React.createElement("div", {
      style: {
        fontSize: 10,
        color: T.muted,
        marginBottom: 5
      }
    }, v.s), /*#__PURE__*/React.createElement("div", {
      className: "cond",
      style: {
        fontSize: 12,
        fontWeight: 800,
        color: v.c,
        marginBottom: 4
      }
    }, "ARR: ", v.arr), /*#__PURE__*/React.createElement("div", {
      style: {
        fontSize: 10,
        color: T.muted,
        marginBottom: 6
      }
    }, v.mult, " Multiple"), /*#__PURE__*/React.createElement("div", {
      style: {
        borderTop: `1px solid ${T.border}`,
        paddingTop: 6
      }
    }, /*#__PURE__*/React.createElement("div", {
      style: {
        fontSize: 10,
        color: T.muted
      }
    }, "Bewertung"), /*#__PURE__*/React.createElement("div", {
      className: "cond",
      style: {
        fontSize: 14,
        fontWeight: 900,
        color: T.white
      }
    }, v.val))))), /*#__PURE__*/React.createElement("div", {
      style: {
        background: `${T.amber}0f`,
        border: `1px solid ${T.amber}33`,
        borderRadius: 9,
        padding: "11px 13px",
        fontSize: 11,
        color: T.muted,
        lineHeight: 1.7
      }
    }, "⚠️ Simulation auf Basis branchenüblicher Multiples. Keine Finanzberatung. Durch zertifizierten Advisor verifizieren lassen.")), tab === "revenue" && /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("div", {
      className: "cond",
      style: {
        fontSize: 22,
        fontWeight: 900,
        color: T.white,
        marginBottom: 4
      }
    }, "REVENUE STREAMS"), /*#__PURE__*/React.createElement("div", {
      style: {
        fontSize: 13,
        color: T.muted,
        marginBottom: 20
      }
    }, "8 Einnahme-Ströme über 4 Phasen — von Recurring SaaS bis RWA-Provision."), /*#__PURE__*/React.createElement("div", {
      style: {
        display: "grid",
        gridTemplateColumns: "repeat(4,1fr)",
        gap: 8,
        marginBottom: 20
      }
    }, [{
      p: "Phase 1",
      n: "Club SaaS",
      t: "1 Stream",
      v: "€6k–48k/J",
      c: T.red
    }, {
      p: "Phase 2",
      n: "Consumer+B2B",
      t: "3 Streams",
      v: "€33k–256k/J",
      c: T.amber
    }, {
      p: "Phase 3",
      n: "Verified Net",
      t: "2 Streams",
      v: "€50k–800k/J",
      c: T.green
    }, {
      p: "Phase 4",
      n: "RWA+Markt.",
      t: "2 Streams",
      v: "€150k–250M+/J",
      c: T.purple
    }].map(x => /*#__PURE__*/React.createElement("div", {
      key: x.p,
      style: {
        background: T.card,
        border: `1px solid ${x.c}44`,
        borderRadius: 11,
        padding: "12px"
      }
    }, /*#__PURE__*/React.createElement("span", {
      className: "tag",
      style: {
        background: `${x.c}22`,
        color: x.c,
        marginBottom: 6,
        display: "inline-flex"
      }
    }, x.p), /*#__PURE__*/React.createElement("div", {
      style: {
        fontWeight: 700,
        fontSize: 12,
        color: T.white,
        margin: "5px 0 3px"
      }
    }, x.n), /*#__PURE__*/React.createElement("div", {
      className: "cond",
      style: {
        fontSize: 13,
        fontWeight: 800,
        color: x.c
      }
    }, x.v), /*#__PURE__*/React.createElement("div", {
      style: {
        fontSize: 9,
        color: T.muted,
        marginTop: 2
      }
    }, x.t)))), REVENUE.map(rs => /*#__PURE__*/React.createElement("div", {
      key: rs.id,
      style: {
        background: T.card,
        border: `1px solid ${rs.c}33`,
        borderRadius: 11,
        padding: "14px 16px",
        marginBottom: 10
      }
    }, /*#__PURE__*/React.createElement("div", {
      style: {
        display: "flex",
        justifyContent: "space-between",
        flexWrap: "wrap",
        gap: 8,
        marginBottom: 9
      }
    }, /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("div", {
      style: {
        display: "flex",
        gap: 6,
        alignItems: "center",
        marginBottom: 5
      }
    }, /*#__PURE__*/React.createElement("span", {
      className: "tag",
      style: {
        background: `${rs.c}22`,
        color: rs.c
      }
    }, "Phase ", rs.ph), /*#__PURE__*/React.createElement("span", {
      className: "tag",
      style: {
        background: `${T.border}22`,
        color: T.muted
      }
    }, rs.type), /*#__PURE__*/React.createElement("span", {
      style: {
        fontSize: 10,
        color: T.muted
      }
    }, "Margin ", rs.margin, " · Trigger: ", rs.trigger)), /*#__PURE__*/React.createElement("div", {
      style: {
        fontWeight: 800,
        fontSize: 16,
        color: T.white,
        marginBottom: 2
      }
    }, rs.name), /*#__PURE__*/React.createElement("div", {
      style: {
        fontSize: 12,
        color: T.muted
      }
    }, rs.desc)), /*#__PURE__*/React.createElement("div", {
      style: {
        textAlign: "right",
        flexShrink: 0
      }
    }, /*#__PURE__*/React.createElement("div", {
      className: "cond",
      style: {
        fontSize: 20,
        fontWeight: 900,
        color: rs.c
      }
    }, rs.price))), /*#__PURE__*/React.createElement("div", {
      style: {
        display: "grid",
        gridTemplateColumns: "repeat(3,1fr)",
        gap: 7,
        borderTop: `1px solid ${T.border}`,
        paddingTop: 9
      }
    }, [["Jahr 1", rs.y1], ["Jahr 3", rs.y3], ["Jahr 5", rs.y5]].map(([l, v]) => /*#__PURE__*/React.createElement("div", {
      key: l,
      style: {
        background: T.dark,
        borderRadius: 7,
        padding: "7px",
        textAlign: "center"
      }
    }, /*#__PURE__*/React.createElement("div", {
      style: {
        fontSize: 9,
        color: T.muted
      }
    }, l), /*#__PURE__*/React.createElement("div", {
      className: "cond",
      style: {
        fontSize: 13,
        fontWeight: 800,
        color: rs.c
      }
    }, v)))))), /*#__PURE__*/React.createElement("div", {
      style: {
        background: "linear-gradient(135deg,#100a18,#0a100a)",
        border: `1px solid ${T.purple}44`,
        borderRadius: 14,
        padding: "20px",
        marginTop: 20
      }
    }, /*#__PURE__*/React.createElement("div", {
      className: "cond",
      style: {
        fontSize: 15,
        fontWeight: 900,
        color: T.white,
        marginBottom: 14
      }
    }, "KUMULIERTES POTENTIAL (alle 8 Streams)"), /*#__PURE__*/React.createElement("div", {
      style: {
        display: "grid",
        gridTemplateColumns: "repeat(4,1fr)",
        gap: 10
      }
    }, [["Jahr 1", "€9k–56k", T.red], ["Jahr 2", "€100k–450k", T.amber], ["Jahr 3", "€200k–2M", T.gold], ["Jahr 5", "€600k–250M+", T.purple]].map(([y, v, c]) => /*#__PURE__*/React.createElement("div", {
      key: y,
      style: {
        textAlign: "center"
      }
    }, /*#__PURE__*/React.createElement("div", {
      style: {
        fontSize: 10,
        color: T.muted,
        marginBottom: 3
      }
    }, y, " ARR"), /*#__PURE__*/React.createElement("div", {
      className: "cond",
      style: {
        fontSize: 18,
        fontWeight: 900,
        color: c
      }
    }, v), /*#__PURE__*/React.createElement("div", {
      style: {
        fontSize: 8,
        color: "#444",
        marginTop: 2
      }
    }, "konservativ – metaplattform")))))), tab === "roadmap" && /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("div", {
      style: {
        padding: "11px 13px",
        background: T.card,
        border: `1px solid ${T.border}`,
        borderRadius: 9,
        marginBottom: 16,
        fontSize: 13,
        color: T.muted,
        lineHeight: 1.7
      }
    }, /*#__PURE__*/React.createElement("strong", {
      style: {
        color: T.white
      }
    }, "Wöchentlicher Review:"), " Schreib jeden Montag „Wöchentlicher Review\" in diese Konversation. Ich analysiere Fortschritt, identifiziere Blocker und priorisiere die neue Woche."), WEEKS.map(w => {
      const done = w.goals.filter(g => goals_done[g.id]).length;
      const p = pct(done, w.goals.length);
      return /*#__PURE__*/React.createElement("div", {
        key: w.w,
        className: "card",
        style: {
          marginBottom: 12,
          border: w.w === 3 ? `1px solid ${T.red}55` : w.w === "3b" ? `1px solid ${T.green}33` : `1px solid ${T.border}`,
          opacity: w.w === "3b" ? .85 : 1
        }
      }, /*#__PURE__*/React.createElement("div", {
        style: {
          display: "flex",
          justifyContent: "space-between",
          alignItems: "flex-start",
          marginBottom: 9
        }
      }, /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("div", {
        style: {
          display: "flex",
          gap: 7,
          alignItems: "center",
          marginBottom: 2
        }
      }, /*#__PURE__*/React.createElement("span", {
        className: "cond",
        style: {
          fontSize: 17,
          fontWeight: 900,
          color: w.w === "3b" ? T.green : T.white
        }
      }, w.w === "3b" ? "ZUSÄTZLICH" : `WOCHE ${w.w}`), w.w === 3 && /*#__PURE__*/React.createElement("span", {
        className: "tag",
        style: {
          background: `${T.red}22`,
          color: T.red
        }
      }, "← Aktuell"), w.w === "3b" && /*#__PURE__*/React.createElement("span", {
        className: "tag",
        style: {
          background: `${T.green}22`,
          color: T.green
        }
      }, "ungeplant")), /*#__PURE__*/React.createElement("div", {
        style: {
          fontSize: 10,
          color: T.muted
        }
      }, w.dates), /*#__PURE__*/React.createElement("div", {
        style: {
          fontSize: 12,
          color: T.gold,
          fontWeight: 600,
          marginTop: 1
        }
      }, w.theme)), /*#__PURE__*/React.createElement("div", {
        style: {
          textAlign: "right"
        }
      }, /*#__PURE__*/React.createElement("div", {
        className: "cond",
        style: {
          fontSize: 24,
          fontWeight: 900,
          color: p === 100 ? T.green : T.white
        }
      }, done, "/", w.goals.length), /*#__PURE__*/React.createElement("div", {
        style: {
          fontSize: 9,
          color: T.muted
        }
      }, "erledigt"))), /*#__PURE__*/React.createElement("div", {
        style: {
          height: 3,
          background: T.border,
          borderRadius: 99,
          overflow: "hidden",
          marginBottom: 10
        }
      }, /*#__PURE__*/React.createElement("div", {
        style: {
          height: "100%",
          width: `${p}%`,
          background: p === 100 ? T.green : T.red,
          borderRadius: 99,
          transition: "width .4s"
        }
      })), w.goals.map(g => /*#__PURE__*/React.createElement("div", {
        key: g.id,
        style: {
          display: "flex",
          gap: 9,
          alignItems: "center",
          padding: "7px 0",
          borderBottom: `1px solid ${T.border}`
        }
      }, /*#__PURE__*/React.createElement("button", {
        onClick: () => toggleG(g.id),
        style: {
          width: 20,
          height: 20,
          borderRadius: 5,
          border: `2px solid ${goals_done[g.id] ? T.green : T.border}`,
          background: goals_done[g.id] ? T.green : "transparent",
          cursor: "pointer",
          flexShrink: 0,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          color: "#fff",
          fontSize: 10,
          fontWeight: 700
        }
      }, goals_done[g.id] ? "✓" : ""), /*#__PURE__*/React.createElement("span", {
        style: {
          flex: 1,
          fontSize: 12,
          color: goals_done[g.id] ? T.muted : T.white,
          textDecoration: goals_done[g.id] ? "line-through" : "none",
          lineHeight: 1.4
        }
      }, g.text), /*#__PURE__*/React.createElement("span", {
        className: "tag",
        style: {
          background: `${OC[g.own] || T.border}22`,
          color: OC[g.own] || T.muted,
          flexShrink: 0
        }
      }, g.own))));
    })), tab === "dd_biz" && /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("div", {
      className: "cond",
      style: {
        fontSize: 21,
        fontWeight: 900,
        color: T.white,
        marginBottom: 4
      }
    }, "Business Due Diligence"), /*#__PURE__*/React.createElement("div", {
      style: {
        fontSize: 13,
        color: T.muted,
        marginBottom: 16
      }
    }, "Status aktualisieren wenn ein Punkt bearbeitet wurde."), DD_BIZ.map(item => /*#__PURE__*/React.createElement(DDRow, {
      key: item.id,
      item: {
        ...item,
        status: dd_status[item.id] || item.status
      },
      onToggle: updDD
    }))), tab === "dd_tech" && /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("div", {
      className: "cond",
      style: {
        fontSize: 21,
        fontWeight: 900,
        color: T.white,
        marginBottom: 4
      }
    }, "Tech Due Diligence"), /*#__PURE__*/React.createElement("div", {
      style: {
        fontSize: 13,
        color: T.muted,
        marginBottom: 16
      }
    }, "Technische Risiken — priorisiert nach Produktions-Impact."), DD_TECH.map(item => /*#__PURE__*/React.createElement(DDRow, {
      key: item.id,
      item: {
        ...item,
        status: dd_status[item.id] || item.status
      },
      onToggle: updDD
    }))), tab === "journal" && /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("div", {
      className: "cond",
      style: {
        fontSize: 21,
        fontWeight: 900,
        color: T.white,
        marginBottom: 14
      }
    }, "Wöchentliches Journal"), /*#__PURE__*/React.createElement("div", {
      className: "card",
      style: {
        marginBottom: 18,
        border: `1px solid ${T.red}33`
      }
    }, /*#__PURE__*/React.createElement("div", {
      style: {
        fontWeight: 700,
        color: T.white,
        marginBottom: 10
      }
    }, "+ Neuer Eintrag"), /*#__PURE__*/React.createElement("select", {
      className: "inp",
      value: ji.type,
      onChange: e => setJi(p => ({
        ...p,
        type: e.target.value
      })),
      style: {
        marginBottom: 7
      }
    }, Object.entries(JICONS).map(([v, ic]) => /*#__PURE__*/React.createElement("option", {
      key: v,
      value: v
    }, ic, " ", v))), /*#__PURE__*/React.createElement("input", {
      className: "inp",
      placeholder: "Titel…",
      value: ji.title,
      onChange: e => setJi(p => ({
        ...p,
        title: e.target.value
      })),
      style: {
        marginBottom: 7
      }
    }), /*#__PURE__*/React.createElement("textarea", {
      className: "inp",
      rows: 3,
      placeholder: "Was ist passiert? Fortschritte, Entscheidungen, Blocker?",
      value: ji.text,
      onChange: e => setJi(p => ({
        ...p,
        text: e.target.value
      })),
      style: {
        marginBottom: 10
      }
    }), /*#__PURE__*/React.createElement("button", {
      className: "btn",
      onClick: addJ,
      style: {
        background: T.red,
        color: "#fff"
      }
    }, "Speichern")), journal.length === 0 ? /*#__PURE__*/React.createElement("div", {
      style: {
        textAlign: "center",
        padding: "36px",
        color: T.muted
      }
    }, /*#__PURE__*/React.createElement("div", {
      style: {
        fontSize: 28,
        marginBottom: 7
      }
    }, "📓"), "Starte mit dem ersten Wochen-Update.") : journal.map(e => /*#__PURE__*/React.createElement("div", {
      key: e.id,
      className: "card",
      style: {
        marginBottom: 9
      }
    }, /*#__PURE__*/React.createElement("div", {
      style: {
        display: "flex",
        justifyContent: "space-between",
        marginBottom: 7
      }
    }, /*#__PURE__*/React.createElement("div", {
      style: {
        display: "flex",
        gap: 7,
        alignItems: "center"
      }
    }, /*#__PURE__*/React.createElement("span", {
      style: {
        fontSize: 16
      }
    }, JICONS[e.type] || "📝"), /*#__PURE__*/React.createElement("span", {
      style: {
        fontWeight: 700,
        fontSize: 13,
        color: T.white
      }
    }, e.title)), /*#__PURE__*/React.createElement("span", {
      style: {
        fontSize: 10,
        color: T.muted
      }
    }, e.date)), e.text && /*#__PURE__*/React.createElement("div", {
      style: {
        fontSize: 12,
        color: T.muted,
        lineHeight: 1.7,
        whiteSpace: "pre-line"
      }
    }, e.text))))), kpiEdit && /*#__PURE__*/React.createElement("div", {
      style: {
        position: "fixed",
        inset: 0,
        background: "rgba(0,0,0,.92)",
        zIndex: 200,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 20
      },
      onClick: e => e.target === e.currentTarget && setKpiEdit(false)
    }, /*#__PURE__*/React.createElement("div", {
      style: {
        background: T.dark,
        border: `1px solid ${T.border}`,
        borderRadius: 14,
        padding: 22,
        maxWidth: 400,
        width: "100%",
        maxHeight: "88vh",
        overflowY: "auto"
      }
    }, /*#__PURE__*/React.createElement("div", {
      className: "cond",
      style: {
        fontSize: 18,
        fontWeight: 800,
        color: T.white,
        marginBottom: 14
      }
    }, "KPIs aktualisieren"), [["clubs", "Clubs mit Vertrag", 1], ["vehicles", "Fahrzeuge", 1], ["mrr", "MRR (€)", 1], ["scans", "QR-Scans/Woche", 1], ["conv", "Gast→Mitglied %", 0.1], ["readiness", "Investment Readiness /10", 0.5]].map(([k, l, step]) => /*#__PURE__*/React.createElement("div", {
      key: k,
      style: {
        marginBottom: 9
      }
    }, /*#__PURE__*/React.createElement("label", {
      style: {
        fontSize: 11,
        color: T.muted,
        display: "block",
        marginBottom: 3
      }
    }, l), /*#__PURE__*/React.createElement("input", {
      className: "inp",
      type: "number",
      step: step,
      value: kpiD[k] !== undefined ? kpiD[k] : kpis[k],
      onChange: e => setKpiD(p => ({
        ...p,
        [k]: parseFloat(e.target.value) || 0
      }))
    }))), /*#__PURE__*/React.createElement("div", {
      style: {
        display: "flex",
        gap: 8,
        marginTop: 14
      }
    }, /*#__PURE__*/React.createElement("button", {
      className: "btn",
      onClick: () => setKpiEdit(false),
      style: {
        flex: 1,
        background: T.card,
        color: T.muted,
        border: `1px solid ${T.border}`
      }
    }, "Abbrechen"), /*#__PURE__*/React.createElement("button", {
      className: "btn",
      onClick: saveKPIs,
      style: {
        flex: 1,
        background: T.red,
        color: "#fff"
      }
    }, "Speichern ✓")))));
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // EINSTIEGSPUNKT — Login-Gate vor dem Dashboard
  // ═══════════════════════════════════════════════════════════════════════════
  function App() {
    const [authed, setAuthed] = (0, _react.useState)(() => hasValidSession());

    // Sitzung läuft nach 12h ab — prüfen wenn Tab wieder aktiv wird
    (0, _react.useEffect)(() => {
      const check = () => {
        if (!hasValidSession()) setAuthed(false);
      };
      const iv = setInterval(check, 60000);
      document.addEventListener("visibilitychange", check);
      return () => {
        clearInterval(iv);
        document.removeEventListener("visibilitychange", check);
      };
    }, []);
    const logout = () => {
      localStorage.removeItem(AUTH_KEY);
      setAuthed(false);
    };
    if (!authed) return /*#__PURE__*/React.createElement(LoginGate, {
      onOk: () => setAuthed(true)
    });
    return /*#__PURE__*/React.createElement(Dashboard, {
      onLogout: logout
    });
  }
});
