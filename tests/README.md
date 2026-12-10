# Tests

Alles läuft gegen eine **simulierte Datenbank** — nie gegen echte Daten.
Automatisch bei jedem Push auf `main` (`.github/workflows/tests.yml`).

| Befehl (im Ordner `tests/`) | Was |
|---|---|
| `npm ci` | Werkzeuge installieren (feste Versionen) |
| `npm run build` | `PCN_MVP.jsx` und `qar_dashboard.jsx` kompilieren — **nach jeder JSX-Änderung** |
| `npm run check-build` | prüft, ob die kompilierten Dateien zum Quelltext passen |
| `npm run test:edge` | Server-Funktionen `pcn-data`, `pcn-secure` (braucht Deno) |
| `npx playwright install chromium && npm run test:ui` | Rundgang Demo-Modus, Chat, Admin-Konsole |

Der Live-Betrieb wird zusätzlich zweimal täglich vom Health-Check geprüft
(`.github/workflows/healthcheck.yml`), inkl. Chat Ende-zu-Ende.
