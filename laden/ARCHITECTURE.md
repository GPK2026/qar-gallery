# Lade-Plattform – Architektur, Bewertung und Fahrplan zur Marktreife

Stand: 26.12.2026 · Verantwortlich für Architektur und Codequalität: Claude (mit Freigabe durch den Inhaber)

Dieses Dokument beschreibt ehrlich, **was trägt**, **was technische Schuld ist** und **in welcher Reihenfolge**
wir sie abbauen, damit der Markteintritt (fremde Betreiber, Asset-Owner, gemeinsame Auftragsbörse) nicht zu
einem Umbau führt. Es ist die Grundlage für alle weiteren Entscheidungen; Abweichungen werden hier als
Entscheidung (ADR) festgehalten.

---

## 1. Systemüberblick (heute)

```
 Endkunde (QR)        Techniker            Betriebe/Bieter        Betreiber-Team / Plattform
 laden/index.html     laden/service/       laden/auftraege/       laden/admin/  (GitHub Pages, statisch)
      │                    │                     │                      │
      ▼                    ▼                     ▼                      ▼
 charge-support       charge-field          charge-market          charge-admin · charge-park · charge-sim
 (Supabase Edge Functions, Deno; je Funktion ein POST-Endpunkt mit „action“)
      │                    │                     │                      │
      └──────────── Postgres (Supabase): charge_* Tabellen, jede mit tenant_id ─────────────┘
                    Storage: charge-public (Bilder, Logos), charge-field / charge-market (privat)
                    Externe Dienste: Resend (Mail), Telegram, Anthropic (KI-Chat, Simulation)
```

**Mandantenmodell:** Shared Database, Shared Schema, Spalte `tenant_id` in allen 28+ `charge_*`-Tabellen.
Betriebe der Auftragsbörse sind bewusst plattformweit (`charge_market_providers`), die Beziehung
Betreiber ↔ Betrieb liegt in `charge_tenant_providers`.

**Identität:** Eigene, HMAC-signierte Tokens je App (`charge-admin-v1`, `charge-field-v1`, `charge-market-v1`,
`charge-sim-v1`). Dashboard-Konten in `charge_admin_users` (PBKDF2, Rollen admin/dispo/viewer), Rolle und
Betreiber-Status werden bei **jeder** Anfrage aus der Datenbank geprüft (`_shared/admin-auth.ts`).

## 2. Was trägt (behalten)

| Entscheidung | Warum sie trägt |
|---|---|
| Ein Schema, `tenant_id` überall, mandantenbezogene Eindeutigkeit | Skaliert gut bis in die Tausende Betreiber; einfache Auswertungen über die Plattform; kein Schema-Drift je Kunde. |
| Betriebe plattformweit, Beziehungen je Betreiber | Genau das Modell eines Marktplatzes: einmal verifiziert, viele Auftraggeber. |
| Rolle + Status je Anfrage aus der DB | Sperren/Rollenwechsel wirken sofort – Pflicht im B2B. |
| Server prüft alle Eingaben selbst (Branding, Links, Logos, PINs) | Die Apps sind nie die Sicherheitsgrenze. |
| Tests gegen jede Funktion (371 Server-, 47 Oberflächen-Prüfungen) + Health-Check live | Jede Änderung ist nachprüfbar; Regressionen fallen vor dem Ausliefern auf. |
| Ausgelieferte Datei = getestete Datei (gebaut aus dem Repo, an den Commit gebunden) | Keine Abschrift, kein „läuft nur bei mir“. |

## 3. Technische Schuld – Register (ehrlich)

Schwere: 🔴 vor dem ersten fremden Betreiber beheben · 🟠 vor dem Skalieren · 🟡 laufend

| # | Thema | Befund | Risiko | Schwere |
|---|---|---|---|---|
| S1 | **Mandantentrennung nur im Anwendungscode** | Alle Funktionen arbeiten mit dem Service-Schlüssel (umgeht RLS). Die Trennung leistet ein Proxy (`scopeTenant`) bzw. explizite `.eq("tenant_id")`. Ein vergessener Filter = Datenleck zwischen Betreibern. | Datenschutz-Vorfall, Vertrauensverlust im Markt | 🔴 |
| S2 | **Keine Staging-Umgebung, Tests nur gegen Mock-Datenbank** | Der Mock bildet Postgres nur nach (Beispiele heute: fehlende Tabellenrechte, Standardwerte – erst live aufgefallen). | Fehler erreichen Produktion | 🔴 |
| S3 | **Auslieferung von Hand und über jsDelivr** | Deploys per Einzelaufruf; die Funktion lädt ihren Code beim Kaltstart von einem fremden CDN aus einem öffentlichen Repo. Migrationen werden von Hand angewendet. | Ausfall bei CDN-Störung, keine reproduzierbaren Releases, kein Rollback auf Knopfdruck | 🔴 |
| S4 | **Drei Funktionen aus komprimiertem Altcode** | `charge-field` (3,4 k Zeilen), `charge-market` (2,9 k), `charge-park` (0,9 k) haben Kurz-Bezeichner (`i`, `s`, `$` …) aus der Komprimierung. Funktioniert und ist getestet, aber schwer wartbar. | Langsame, fehleranfällige Weiterentwicklung | 🟠 |
| S5 | **Frontends als große Einzeldateien** | Dashboard 3,2 k Zeilen in einer HTML-Datei, globale Namen (heute: Namenskonflikt `TST` hätte das Dashboard lahmgelegt – vom neuen UI-Test abgefangen). Gleiche Hilfsfunktionen (API, Marke, Escaping) in vier Kopien. | Seiteneffekte, doppelte Pflege | 🟠 |
| S6 | **Ratenbegrenzung im Speicher je Instanz** | Bei mehreren Instanzen bzw. Neustarts wirkungslos (Login-, Registrierungs-, PIN-Schutz). | Brute-Force/Spam bei Wachstum | 🟠 |
| S7 | **Kein Audit-Log** | Wer hat wann Standort, Rolle, Branding, Auftrag geändert? Nur teilweise in Notizen. | B2B-Kunden und Prüfer verlangen Nachvollziehbarkeit | 🟠 |
| S8 | **Gemeinsames Passwort (Altlast)** | Gesalzenes SHA-256, ein Passwort für alle. Ist abschaltbar, für Happy Charging noch an. | Schwächster Zugang | 🟠 |
| S9 | **Beobachtbarkeit** | Kein Fehler-Tracking (z. B. Sentry), keine strukturierten Logs, keine Metriken je Betreiber. Health-Check prüft nur von außen. | Fehler werden spät bemerkt | 🟡 |
| S10 | **DSGVO-Betrieb je Betreiber** | Auftragsverarbeitung (AVV), Löschkonzept/Aufbewahrung je Betreiber, Export, vollständiges Offboarding (Daten eines Betreibers löschen) fehlen als Funktionen. | Vertragliche Pflicht im Markt | 🔴 (vor Vertragsabschluss) |
| S11 | **API-Verträge** | Ein Endpunkt je App mit `action` und freien JSON-Feldern; Schemas nur implizit im Code. | Brüche zwischen App und Server, schwierige Fremd-Integrationen (CPMS, Parkraum) | 🟡 |
| S12 | **Kopplung an Supabase-Spezifika** | Proxy auf den Supabase-Client, Storage-Pfade. Akzeptabel, aber bewusst halten. | Anbieterwechsel teuer | 🟡 (bewusst akzeptiert) |

## 4. Zielbild (ohne Neubau erreichbar)

1. **Datenbank erzwingt die Trennung (S1):** Jede Anfrage läuft mit einem kurzlebigen Datenbank-Token, das den
   Betreiber als Claim trägt; RLS-Policies `tenant_id = auth.jwt()->>'tenant'` auf allen `charge_*`-Tabellen.
   Der Service-Schlüssel bleibt nur für klar markierte Plattform-Aufgaben (Zeitpläne, Plattform-Verwaltung).
   Der heutige Proxy bleibt als zweite Verteidigungslinie.
2. **Echte Pipeline (S2, S3):** Supabase CLI + GitHub Actions: Migrationen und Funktionen werden aus dem Repo
   gebaut und ausgeliefert – erst Staging (eigenes Projekt), automatische Tests gegen echtes Postgres
   (`supabase start` im CI), dann Produktion per Freigabe. Kein CDN-Laden zur Laufzeit, Rollback = vorheriger Release.
3. **Lesbare Module (S4, S5):** Schrittweise Neufassung der drei Altfunktionen nach dem Muster von `charge-admin`
   (Aktion → Handler, gemeinsame Bausteine in `_shared/`), abgesichert durch die bestehenden Tests.
   Frontends: gemeinsames `laden/shared/` (API, Marke, Escaping, i18n) als ES-Module, danach Aufteilung des
   Dashboards in Bereiche; TypeScript mit geteilten Typen für Anfragen/Antworten (S11).
4. **Betriebsfähigkeit (S6, S7, S9):** Ratenbegrenzung in Postgres, Audit-Tabelle `charge_audit` (wer, was,
   vorher/nachher) für alle schreibenden Dashboard-Aktionen, Fehler-Tracking.
5. **Rechtssicherheit (S10):** Betreiber-Export und -Löschung, Aufbewahrungsfristen je Datenart, AVV-Vorlage.

## 5. Fahrplan

| Phase | Inhalt | Ergebnis |
|---|---|---|
| **A – Fundament** (vor dem ersten fremden Betreiber) | A1 Pipeline + Staging + Tests gegen echtes Postgres (S2, S3) · A2 RLS je Betreiber (S1) · A3 Audit-Log (S7) · A4 Export/Löschung/Aufbewahrung (S10) · A5 gemeinsames Passwort bei hc abschalten (S8) | Sicher verkaufbar |
| **B – Wartbarkeit** (parallel zu ersten Kunden) | B1 Neufassung charge-field, charge-market, charge-park (S4) · B2 gemeinsame Frontend-Module + Dashboard aufteilen (S5) · B3 Ratenbegrenzung in Postgres (S6) · B4 Fehler-Tracking (S9) | Schnelle, sichere Weiterentwicklung |
| **C – Wachstum** | API-Verträge/Schnittstellen für CPMS und Parkraum (S11) · eigene Domains je Betreiber · Tarife/Abrechnung · Metriken je Betreiber | Skalierung und Integrationen |

**Reihenfolge-Begründung:** A1 zuerst, weil alle weiteren Umbauten (RLS, Neufassungen) nur mit echter Datenbank
im Test und reproduzierbaren Releases risikoarm sind. A2 direkt danach, weil es das einzige Risiko mit
Außenwirkung (Datenleck) strukturell schließt.

## 6. Arbeitsregeln (gelten ab sofort)

- Jede Änderung: Tests zuerst grün (Server + Oberfläche), dann ausliefern, dann Health-Check und Logs prüfen.
- Neue Tabellen: `tenant_id`, RLS an, Rechte für `service_role` explizit, Eintrag im Health-Check.
- Keine Geheimnisse oder Kundendaten in Logs, Tests oder dem (öffentlichen) Repo.
- Neue Server-Logik nur lesbar und modular (kein Weiterbauen im komprimierten Stil); gemeinsame Bausteine in `_shared/`.
- Datenbankfehler nie still schlucken – lieber Serverfehler als falsche Antwort.
- Architektur-Entscheidungen werden hier dokumentiert.

## 7. Entscheidungen (ADR-Kurzform)

| Datum | Entscheidung | Begründung |
|---|---|---|
| 25.12.2026 | Shared Schema mit `tenant_id` statt Datenbank/Schema je Betreiber | Marktplatz braucht plattformweite Betriebe und Auswertungen; Betriebskosten. |
| 25.12.2026 | Betriebe plattformweit, Prüfung durch die Plattform | Einmal verifizieren, mehrfach beauftragen. |
| 25.12.2026 | Betreiber werden von der Plattform angelegt **oder** registrieren sich im Testmodus | Wachstum ohne Kontrollverlust (Testmodus begrenzt, Freischaltung durch die Plattform). |
| 26.12.2026 | Rolle/Status je Anfrage aus der DB statt im Token | Sofortige Wirkung von Sperren; Kosten: eine Abfrage je Anfrage (akzeptiert). |
| 26.12.2026 | Fahrplan A → B → C, beginnend mit Pipeline/Staging | Siehe Abschnitt 5. |
