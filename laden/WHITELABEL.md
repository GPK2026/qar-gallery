# Lade-Plattform als Whitelabel-Lösung

Ziel: Andere Betreiber nutzen die Plattform unter eigener Marke und pflegen Standorte,
Ladepunkte, Checklisten, Kontakte und Prozesse selbst. Neue Mandanten legt der
Plattform-Betreiber an (kein Self-Signup).

| Schritt | Inhalt | Stand |
|---|---|---|
| 1 | Mandanten im Datenmodell: `charge_tenants`, `tenant_id` auf allen 28 `charge_*`-Tabellen, Bestand = `hc` | ✅ live (25.12.2026) |
| 2 | Server-Funktionen lesbar ins Repo, Tests, jede Abfrage nach `tenant_id`; Mandant im Token; RPCs mit Mandant | ✅ fertig (25.12.2026): Datenbank-Funktionen ✅ · `charge-admin` ✅ (v14) · `charge-support` ✅ (v15) · `charge-field` ✅ (v19, 25.12.2026) · `charge-market` ✅ (v9, 25.12.2026) · `charge-sim` ✅ (v2) · `charge-park` ✅ (v3, 25.12.2026) · globale Eindeutigkeit abgelöst + PINs plattformweit eindeutig ✅ |
| 3 | Benutzerkonten je Mandant (E-Mail + Passwort, Rollen Admin / Disposition / Lesen) statt eines Admin-Passworts | ✅ live inkl. Zugang beantragen (25.12.2026: charge-admin v16, -field v21, -market v11, -park v5, -sim v4) – Details unten |
| 4 | Branding je Mandant aus `charge_tenants.brand` (Name, Logo, Farben, Mail-Absender, Domain) in Kunden-App, Dashboard, Service-App, Auftragsbörse | ✅ live (26.12.2026: charge-admin v17, -field v22, -market v12) – Details unten |
| 5 | Plattform-Verwaltung: Mandant anlegen, Branding, ersten Admin einladen, sperren | ✅ live (26.12.2026: charge-admin v18, -field v23, -market v13, -park v6, -sim v5) – Details unten |

## Auftragsbörse: ein gemeinsamer Marktplatz (Entscheidung 25.12.2026)
Zielbild: eine große Bidding-Plattform, an die Betreiber und Asset-Owner sich anschließen
können – wer nicht will, vergibt nur intern.

- **Mandant-Einstellung „Börse“:** `intern` (Standard) oder `angeschlossen`.
- **Je Auftrag Sichtbarkeit:**
  - `intern` – nur die eigenen Kontakte/Techniker und vom Mandanten freigegebenen Betriebe sehen und bieten.
  - `öffentlich` – zusätzlich alle verifizierten Betriebe der Plattform (nur wenn der Mandant angeschlossen ist).
- **Betriebe (Bieter) sind plattformweit:** ein Konto, Verifizierung (Dokumente, Crefo, Zertifikate) einmal durch die Plattform, Bewertungen über alle Mandanten hinweg.
  Mandanten pflegen dazu eigene Beziehungen: Favoriten, gesperrt, „intern freigegeben“.
- **Daten im Auftrag:** Bieter sehen nur, was für die Ausführung nötig ist (Ort grob öffentlich, Details nach Registrierung, Kundendaten nie).
- **Dispatch-Vorschlag:** bei `intern` nur eigene Techniker/Betriebe; bei `angeschlossen` als Rückfall die öffentliche Börse.
- Datenmodell: `charge_market_providers` wird mandantenübergreifend (kein Mandantenfilter beim Bieter-Login),
  neue Tabelle `charge_tenant_providers` (tenant_id, provider_id, status: freigegeben/favorit/gesperrt),
  `charge_market_jobs.visibility` (`intern`/`public`), `charge_tenants.market_mode` (`intern`/`connected`).
  ✅ Migration `20261225c_charge_market_tenants.sql` (hc = `connected`, bestehende Aufträge `public` → Verhalten unverändert).
- **Umsetzung in `charge-market`:**
  - Sichtbarkeit für Betriebe: eingeladen ODER vom Mandanten freigegeben/Favorit ODER (Mandant angeschlossen UND Auftrag öffentlich); nie bei Sperre durch den Mandanten.
  - Angebote, Nachträge und Termine erhalten den Mandanten des Auftrags; Benachrichtigungen an dessen `NOTIFY_EMAIL`, Mail mit dessen Marke.
  - Prüfung/Freigabe der Betriebe (`m_provider_set`) nur durch die Plattform (hc). Mandanten pflegen ihre Beziehung über `m_provider_link` (per id oder E-Mail des Betriebs).
  - Kontakt und Service-Zugang nach Zuschlag gehören dem Mandanten (bei hc wie bisher am Betrieb, sonst in `charge_tenant_providers`).
  - Börsenregeln (Crefo-Grenze, Nachtrags-Schwellen) und Absender plattformweit aus hc.

## Weitere Designfragen
- QR-Codes: Stations-IDs bleiben global eindeutig (bestehende Aufkleber gültig); Mandant ergibt sich aus der Station.
- Eigene Domains je Mandant (CNAME) oder Unterpfade `qar.gallery/laden/<mandant>/`.

## Sicherheitsregel bis Schritt 2 komplett ist
Alle Funktionen sind mandantenfähig (25.12.2026); ein zweiter Mandant kann technisch angelegt werden (Anlegen/Branding: Schritte 4–5).
- `charge-sim`: Simulation vorerst nur für die Plattform (hc), Datenbank-Client auf hc begrenzt.
- `charge-park`: Mandant aus Station, Partner-/Backend-Schlüssel (je Mandant) oder Dashboard-Token; Ladevorgangs-ID (`ext_id`) nur je Mandant eindeutig (Migration `20261225d`).
 Die globalen Eindeutigkeits-Indizes (Karte, Kunden-E-Mail,
Projekt-ID, Katalog) bleiben, bis alle Funktionen umgestellt sind.
- Techniker-PINs: `charge-field` prüft neue PINs plattformweit (Anmeldung ohne Station sucht mandantenübergreifend), PIN-Vergaben je Mandant begrenzt (30/Stunde), damit fremde PINs nicht ausprobiert werden können.
- Eindeutigkeit: Migration `20261225e` entfernt die plattformweiten Regeln für Ladekarte, Kunden-E-Mail, Projekt-ID, Katalog und Telegram-Thema.
  Die Börse vergibt PINs bereits plattformweit eindeutig; ein Betrieb mit Zugängen bei mehreren Mandanten erhält eine gemeinsame PIN.

## Benutzerkonten und Rollen (Schritt 3)
- Tabelle `charge_admin_users` (Migration `20261226`): E-Mail (plattformweit eindeutig → Anmeldung ohne Mandantenauswahl), Name, Rolle, PBKDF2-Passwort, Einladungs-Code (nur als Hash, einmalig).
- Rollen (`supabase/functions/_shared/admin-auth.ts`, in allen Dashboard-Funktionen eingebaut):
  - **Administrator** – alles, inkl. Benutzer, Standorte, Schlüssel, Einstellungen, PIN-Vergabe, Simulation.
  - **Disposition** – Tagesgeschäft: Störungen, Tickets, Kunden, Termine, Checklisten, Mängel, Aufträge ausschreiben/vergeben, Parken-Konflikte.
  - **Nur lesen** – alles ansehen, nichts ändern.
  - Unbekannte/neue Aktionen sind automatisch nur für Administratoren erlaubt.
- Rolle wird bei jeder Anfrage aus der Datenbank gelesen: Rollenwechsel und Sperren wirken sofort, auch in laufenden Sitzungen.
- Einladung per E-Mail (Link 7 Tage), „Passwort vergessen“ (Link 2 Stunden, Antwort verrät nicht, ob es das Konto gibt).
- Das gemeinsame Passwort bleibt als Administrator-Zugang (Notfall) gültig; Abschalten je Mandant kommt mit Schritt 5.
- Hinweis: Neue Tabellen bekommen in diesem Projekt keine Standardrechte – `service_role` explizit freigeben (Migration `20261226b`). Datenbankfehler bei Konten/Verknüpfungen führen jetzt zu einem Serverfehler statt still als „abgemeldet“/„keine Verknüpfung“ durchzugehen.

## Zugang beantragen (Schritt 3b, Mitarbeiter-Registrierung)
- Je Mandant ein-/ausschaltbar (Standard: aus) unter Einstellungen › Zugang beantragen; Registrierungs-Link `…/laden/admin/#join=<mandant>`.
- Optional Firmen-Domains (keine Freemail-Domains, jede Domain nur bei einem Mandanten): Registrierung dann auch ohne Link; nach E-Mail-Bestätigung automatisch „Nur lesen“.
- Ablauf sonst: Registrieren → Bestätigungsmail (24 Std.) → Administratoren werden benachrichtigt → Freigabe mit Rolle oder Ablehnung (Mail an den Antragsteller).
- Schutz: gleiche Antwort für bestehende Adressen (Inhaber wird informiert, Passwort bleibt), Bestätigungscode taugt nicht zum Passwort-Setzen, Ratenbegrenzung, offene Anfragen können sich nicht anmelden.
- Migration `20261226c` (Spalten approval, email_verified_at, approved_by/at, signup_note).

## Branding je Betreiber (Schritt 4)
- `charge_tenants.brand` (jsonb): Name, Hauptfarbe, Akzentfarbe, Logo, Hotline + Erreichbarkeit, Kontakt-E-Mail, Website, Datenschutz-/Impressum-Link.
  Prüfung beim Speichern (`supabase/functions/_shared/brand.ts`): Farben nur `#rrggbb`, Links nur https, kein HTML; Logo nur PNG/JPG/WebP (kein SVG), max. 1 MB, im eigenen Speicherpfad `charge-public/brands/<mandant>-…`.
- Pflege: Dashboard › Einstellungen › Branding (nur Administratoren), mit Live-Vorschau. Die Hotline wird zusätzlich als Einstellung `HOTLINE` gespeichert (Kunden-Mails, KI-Chat).
- Anzeige: Kunden-App (Marke aus der Station), Service-App (Station bzw. Anmeldung), Dashboard (eigener Betreiber), E-Mails. Die Apps prüfen die Werte vor der Anzeige nochmals.
- Auftragsbörse: bleibt Plattform-Marke, zeigt je Auftrag den Auftraggeber.

## Plattform-Verwaltung (Schritt 5)
- Migration `20261226d`: `charge_tenants.status` (trial / active / suspended), `shared_login`, `contact_email`, `notes`, `signup_source` (platform / self). `active` bleibt die überall geprüfte Freigabe (= nicht gesperrt).
- **Plattform-Admins** = Administratoren von Happy Charging (Mandant hc). Dashboard › Plattform: alle Betreiber mit Status, Standorten, Administratoren, letzter Aktivität;
  anlegen (Kennung, Name, Status), ersten Administrator einladen, Status umschalten, an die Börse anschließen (nur aktive Betreiber), unbestätigte Registrierungen löschen. Aktive Betreiber werden gesperrt, nie gelöscht.
- **Sperre wirkt sofort:** Jede Anfrage prüft den Betreiber (`_shared/admin-auth.ts`), laufende Sitzungen enden; QR-Seiten und Börse blenden ihn aus.
- **Selbst-Registrierung neuer Betreiber** (Dashboard › „Als Betreiber kostenlos testen“, `#start`): Firma + Konto → Bestätigungsmail → sofort nutzbar im **Testmodus** (max. 3 Standorte, Börse nur intern, kein gemeinsamer Zugang). Plattform-Admins werden benachrichtigt und schalten frei.
- **Gemeinsames Passwort je Betreiber abschaltbar** (Einstellungen, nur mit persönlichem Administrator-Konto); laufende Sitzungen damit enden sofort. Die Simulation nutzt einen eigenen internen Zugang (Token-Kennzeichen `s`).
- Neue Betreiber (angelegt oder selbst registriert) starten ohne gemeinsames Passwort – nur persönliche Konten.
- UI-Tests: Kunden-App, Service-App, Auftragsbörse und Dashboard laufen jetzt im Playwright-Test mit (Skriptfehler, Einstieg, Marke, Plattform-/Einstellungsseiten).
