# Lade-Plattform als Whitelabel-Lösung

Ziel: Andere Betreiber nutzen die Plattform unter eigener Marke und pflegen Standorte,
Ladepunkte, Checklisten, Kontakte und Prozesse selbst. Neue Mandanten legt der
Plattform-Betreiber an (kein Self-Signup).

| Schritt | Inhalt | Stand |
|---|---|---|
| 1 | Mandanten im Datenmodell: `charge_tenants`, `tenant_id` auf allen 28 `charge_*`-Tabellen, Bestand = `hc` | ✅ live (25.12.2026) |
| 2 | Server-Funktionen (`charge-admin/-field/-market/-park/-support/-sim`) lesbar ins Repo, Tests, jede Abfrage nach `tenant_id` filtern; Mandant im Sitzungs-Token; RPCs `charge_*` mit Mandant | offen |
| 3 | Benutzerkonten je Mandant (E-Mail + Passwort, Rollen Admin / Disposition / Lesen) statt eines Admin-Passworts | offen |
| 4 | Branding je Mandant aus `charge_tenants.brand` (Name, Logo, Farben, Mail-Absender, Domain) in Kunden-App, Dashboard, Service-App, Auftragsbörse | offen |
| 5 | Plattform-Verwaltung: Mandant anlegen, Branding, ersten Admin einladen, sperren | offen |

## Offene Designfragen
- Auftragsbörse: Betriebe mandantenübergreifend (ein Marktplatz für alle Betreiber) oder je Mandant getrennt?
- QR-Codes: Stations-IDs bleiben global eindeutig (bestehende Aufkleber gültig); Mandant ergibt sich aus der Station.
- Eigene Domains je Mandant (CNAME) oder Unterpfade `qar.gallery/laden/<mandant>/`.
