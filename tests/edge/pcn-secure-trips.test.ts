// Fahrten (GPS-Kilometerzähler) über pcn-secure
import { tables } from "./mock.ts";
import { tok } from "./token.ts";
import { handler } from "./.build/pcn-secure.ts";
const O = "11111111-1111-4111-8111-111111111111", X = "22222222-2222-4222-8222-222222222222";
const T: Record<string, string> = { O: await tok(O), X: await tok(X) };
tables.users = [{ id: O, name: "Olaf", role: "member" }, { id: X, name: "Xaver", role: "member" }];
tables.vehicles = [{ id: "V1", user_id: O, kilometerstand: "32.400" }];
tables.vehicle_trips = []; tables.vehicle_trip_settings = []; tables.logbook = [];
const call = async (body: any) => { const r = await handler(new Request("http://x", { method: "POST", body: JSON.stringify(body) })); return [r.status, await r.json()]; };
const ok = (c: boolean, m: string) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) Deno.exitCode = 1; };
const now = Date.now();
const trip = (over: any = {}) => ({ title: "Ausfahrt Eifel", startedAt: new Date(now - 3600e3).toISOString(), endedAt: new Date(now - 600e3).toISOString(),
  startKm: 32400, endKm: 32487, distanceKm: 87.34, movingS: 2900, avgKmh: 62.3, maxKmh: 131.2, route: [[50.33, 6.94], [50.34, 6.95], [50.35, 6.97]], ...over });

let [s, d]: any = await call({ action: "tripList", st: T.X, vehicleId: "V1" }); ok(s === 403, "Fremder sieht keine Fahrten");
[s, d] = await call({ action: "tripList", st: T.O, vehicleId: "V1" }); ok(s === 200 && d.trips.length === 0 && d.odometer === 32400 && d.usage === null, "leere Liste, Kilometerstand erkannt (32.400)");
[s, d] = await call({ action: "tripSave", st: T.X, vehicleId: "V1", trip: trip() }); ok(s === 403, "Fremder kann keine Fahrt speichern");
[s, d] = await call({ action: "tripSave", st: T.O, vehicleId: "V1", trip: trip({ endKm: 32000 }) }); ok(s === 400, "End-km kleiner als Start abgelehnt");
[s, d] = await call({ action: "tripSave", st: T.O, vehicleId: "V1", trip: trip({ endedAt: new Date(now + 3600e3).toISOString() }) }); ok(s === 400, "Fahrt in der Zukunft abgelehnt");
[s, d] = await call({ action: "tripSave", st: T.O, vehicleId: "V1", trip: trip({ distanceKm: 99999 }) }); ok(s === 400, "unplausible Strecke abgelehnt");
[s, d] = await call({ action: "tripSave", st: T.O, vehicleId: "V1", trip: trip(), updateOdometer: true, addLogbook: true });
ok(s === 200 && d.trip.distanceKm === 87.3 && d.trip.hasRoute && d.odometerUpdated && d.odometer === 32487, "Fahrt gespeichert, Kilometerstand aktualisiert");
const tid = d.trip.id;
ok(tables.vehicles[0].kilometerstand === "32.487", "Kilometerstand im Format der Akte (32.487)");
ok(tables.logbook.length === 1 && tables.logbook[0].type === "Fahrt" && tables.logbook[0].source === "trip" && tables.logbook[0].km === "32487", "Logbuch-Eintrag „Fahrt“ angelegt");
[s, d] = await call({ action: "tripSave", st: T.O, vehicleId: "V1", trip: trip({ startKm: 30000, endKm: 30010, route: null, title: "alt" }), updateOdometer: true });
ok(s === 200 && !d.odometerUpdated && tables.vehicles[0].kilometerstand === "32.487" && !d.trip.hasRoute, "Kilometerstand läuft nie rückwärts; ohne Route gespeichert");
[s, d] = await call({ action: "tripList", st: T.O, vehicleId: "V1" }); ok(d.trips.length === 2 && d.trips.every((t: any) => !("route" in t)), "Liste ohne Routendaten");
[s, d] = await call({ action: "tripGet", st: T.O, tripId: tid }); ok(s === 200 && d.trip.route.length === 3, "Detail mit Route");
[s, d] = await call({ action: "tripGet", st: T.X, tripId: tid }); ok(s === 403, "Fremder sieht keine Route");
// Kilometergrenze
[s, d] = await call({ action: "tripSettingsSave", st: T.X, vehicleId: "V1", kmLimit: 3000 }); ok(s === 403, "Fremder ändert keine Einstellungen");
[s, d] = await call({ action: "tripSettingsSave", st: T.O, vehicleId: "V1", kmLimit: "3.000", periodStart: null }); ok(s === 200 && d.usage.limit === 3000 && d.usage.source === "trips" && d.usage.used === 174.6, "Limit 3.000 km, Verbrauch aus Fahrten (2 × 87,3)");
const ps = new Date(); ps.setUTCMonth(ps.getUTCMonth() - 2); const psIso = new Date(Date.UTC(ps.getUTCFullYear(), ps.getUTCMonth(), 1)).toISOString().slice(0, 10);
[s, d] = await call({ action: "tripSettingsSave", st: T.O, vehicleId: "V1", kmLimit: 3000, periodStart: psIso, periodStartKm: 31000 });
ok(d.usage.source === "odometer" && d.usage.used === 1487 && d.usage.remaining === 1513 && d.usage.periodStart === psIso, "Verbrauch aus Kilometerstand seit Periodenbeginn (32.487 − 31.000)");
[s, d] = await call({ action: "tripList", st: T.O, vehicleId: "V1" }); ok(d.settings.kmLimit === 3000 && d.usage.percent === 49.6, "Einstellungen und Prozent in der Liste");
[s, d] = await call({ action: "tripDelete", st: T.X, tripId: tid }); ok(s === 403, "Fremder löscht keine Fahrt");
[s, d] = await call({ action: "tripDelete", st: T.O, tripId: tid }); ok(s === 200 && tables.vehicle_trips.length === 1, "Eigentümer löscht Fahrt");
