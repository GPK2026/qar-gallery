// Fahrzeug-Übertragung über pcn-data: Abläufe und Angriffsfälle
import { tables } from "./mock.ts";
import { tok } from "./token.ts";
import { handler } from "./.build/pcn-data.ts";
const S = "11111111-1111-4111-8111-111111111111"; // Verkäufer
const K = "22222222-2222-4222-8222-222222222222"; // Käufer
const X = "33333333-3333-4333-8333-333333333333"; // Unbeteiligter
const T: Record<string, string> = { S: await tok(S), K: await tok(K), X: await tok(X) };
tables.users = [{ id: S, name: "Sven" }, { id: K, name: "Kim" }, { id: X, name: "Xaver" }];
tables.vehicles = [{ id: "V1", user_id: S, hersteller: "Porsche", modell: "964" }, { id: "V2", user_id: S, hersteller: "Porsche", modell: "993", qr_locked: true }];
tables.vehicle_transfers = []; tables.threads = []; tables.messages = [];
const call = async (body: any) => { const r = await handler(new Request("http://x", { method: "POST", body: JSON.stringify(body) })); return [r.status, await r.json()]; };
const ok = (c: boolean, m: string) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) Deno.exitCode = 1; };

let [s, d]: any = await call({ action: "transferStart", st: T.S, vehicleId: "V1" }); ok(s === 400, "eigenes Fahrzeug nicht übernehmbar");
[s, d] = await call({ action: "transferStart", st: T.K, vehicleId: "V2" }); ok(s === 409, "gesperrter QR-Code verhindert Übernahme");
[s, d] = await call({ action: "transferStart", st: T.K, vehicleId: "V1" }); ok(s === 200 && /^TRF-[A-Z2-9]{10}$/.test(d.code), "Käufer startet Übernahme (Code vom Server)");
const tid = d.id;
[s, d] = await call({ action: "transferStart", st: T.K, vehicleId: "V1" }); ok(d.id === tid, "erneuter Scan liefert denselben Vorgang");
[s, d] = await call({ action: "transferRequest", st: T.X, vehicleId: "V1" }); ok(s === 409, "zweiter Interessent blockiert, solange Vorgang läuft");
[s, d] = await call({ action: "transferPending", st: T.X, vehicleId: "V1" }); ok(d.transfer === null, "Unbeteiligter sieht Vorgang und Code nicht");
[s, d] = await call({ action: "transferPending", st: T.S, vehicleId: "V1" }); ok(d.transfer?.id === tid && !!d.transfer.code, "Verkäufer sieht Vorgang");
[s, d] = await call({ action: "transferPendingForOwner", st: T.S }); ok(d.transfers.length === 1, "offene Anträge für Eigentümer");
// Angriffe
[s, d] = await call({ action: "transferConfirmBuyer", st: T.X, transferId: tid, agreed: true }); ok(s === 403, "Unbeteiligter kann nicht als Käufer bestätigen");
[s, d] = await call({ action: "transferConfirmSeller", st: T.K, transferId: tid, agreed: true }); ok(s === 403, "Käufer kann nicht für den Verkäufer bestätigen");
[s, d] = await call({ action: "transferCancel", st: T.X, transferId: tid }); ok(s === 403, "Unbeteiligter kann nicht abbrechen");
[s, d] = await call({ action: "transferConfirmSeller", st: T.S, transferId: tid, agreed: false }); ok(s === 400, "ohne Zustimmung keine Bestätigung");
// Ablauf
[s, d] = await call({ action: "transferConfirmSeller", st: T.S, transferId: tid, agreed: true }); ok(s === 200 && d.requestedByUserId === K && !d.completed, "Verkäufer bestätigt");
ok(tables.vehicles.find((v: any) => v.id === "V1").user_id === S, "noch kein Eigentümerwechsel nach einer Seite");
[s, d] = await call({ action: "transferPendingBuyer", st: T.K }); ok(d.transfers.length === 1, "Käufer wird zur finalen Bestätigung aufgefordert");
tables.threads.push({ id: "t1", vehicle_id: "V1", participants: [S, X] });
tables.messages.push({ id: "m1", thread_id: "t1", from_id: S, text: "privat vom Verkäufer" }, { id: "m2", thread_id: "t1", from_id: X, text: "vom Interessenten" });
[s, d] = await call({ action: "transferConfirmBuyer", st: T.K, transferId: tid, agreed: true, visibility: { gallery: true } }); ok(s === 200 && d.vehicleId === "V1" && d.completed, "Käufer bestätigt → Übertragung vollzogen");
ok(tables.vehicles.find((v: any) => v.id === "V1").user_id === K, "Fahrzeug gehört jetzt dem Käufer");
ok(tables.vehicle_transfers.find((t: any) => t.id === tid).status === "completed", "Vorgang abgeschlossen");
ok(tables.messages.find((m: any) => m.id === "m1").text.includes("entfernt") && tables.messages.find((m: any) => m.id === "m2").text === "vom Interessenten", "nur Nachrichten des Verkäufers anonymisiert");
[s, d] = await call({ action: "transferConfirmBuyer", st: T.K, transferId: tid, agreed: true }); ok(s === 409, "abgeschlossener Vorgang nicht erneut nutzbar");
// Eigentümer wechselt zwischendurch → alter Vorgang ungültig
tables.vehicles.push({ id: "V3", user_id: S, hersteller: "Porsche", modell: "356" });
[s, d] = await call({ action: "transferRequest", st: T.K, vehicleId: "V3" }); const t3 = d.id;
tables.vehicles.find((v: any) => v.id === "V3").user_id = X;
[s, d] = await call({ action: "transferConfirmSeller", st: T.S, transferId: t3, agreed: true }); ok(s === 409, "Vorgang ungültig, wenn der Eigentümer inzwischen gewechselt hat");
// Abgelaufen
tables.vehicles.push({ id: "V4", user_id: S });
[s, d] = await call({ action: "transferRequest", st: T.K, vehicleId: "V4" }); const t4 = d.id;
tables.vehicle_transfers.find((t: any) => t.id === t4).expires_at = "2020-01-01T00:00:00Z";
[s, d] = await call({ action: "transferConfirmSeller", st: T.S, transferId: t4, agreed: true }); ok(s === 409, "abgelaufener Vorgang abgelehnt");
[s, d] = await call({ action: "transferCancel", st: T.K, transferId: t3 }); ok(s === 200 && tables.vehicle_transfers.find((t: any) => t.id === t3).status === "cancelled", "Käufer bricht eigenen Antrag ab");
