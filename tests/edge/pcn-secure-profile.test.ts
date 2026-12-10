// Profil, Mitgliederliste, Konto löschen über pcn-secure
import { tables } from "./mock.ts";
import { tok } from "./token.ts";
import { handler } from "./.build/pcn-secure.ts";
const M = "11111111-1111-4111-8111-111111111111", G = "22222222-2222-4222-8222-222222222222", P = "33333333-3333-4333-8333-333333333333";
const T: Record<string, string> = { M: await tok(M), G: await tok(G) };
tables.users = [
  { id: M, name: "Mara", email: "mara@x.de", phone: "0170", role: "member", is_admin: false, beitrag_bezahlt: false, ical_token: "geheim" },
  { id: G, name: "Gast", email: "gast@x.de", role: "guest" },
  { id: P, name: "Pausiert", email: "p@x.de", role: "member", paused: true },
];
tables.user_credentials = []; tables.threads = [{ id: "t1", participants: [G, M] }]; tables.messages = [{ id: "m1", thread_id: "t1", from_id: G, text: "hi" }]; tables.message_reactions = [];
const call = async (body: any) => { const r = await handler(new Request("http://x", { method: "POST", body: JSON.stringify(body) })); return [r.status, await r.json()]; };
const ok = (c: boolean, m: string) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) Deno.exitCode = 1; };

let [s, d]: any = await call({ action: "profileGet" }); ok(s === 401, "Profil ohne Sitzung abgelehnt");
[s, d] = await call({ action: "profileGet", st: T.M }); ok(s === 200 && d.user.name === "Mara" && d.user.ical_token === undefined, "eigenes Profil ohne Kalender-Token");
[s, d] = await call({ action: "profileUpdate", st: T.M, patch: { city: "Adenau", bio: "911er", bg_theme: "strecke" } }); ok(s === 200 && d.user.city === "Adenau", "Profil ändern");
[s, d] = await call({ action: "profileUpdate", st: T.M, patch: { role: "admin", is_admin: true, beitrag_bezahlt: true, email: "neu@x.de" } }); ok(s === 400, "Rolle/Admin/Beitrag/E-Mail nicht änderbar");
const u = tables.users.find((x: any) => x.id === M);
ok(u.is_admin === false && u.role === "member" && u.beitrag_bezahlt === false && u.email === "mara@x.de", "geschützte Felder unverändert");
[s, d] = await call({ action: "profileUpdate", st: T.M, patch: { name: "  " } }); ok(s === 400, "leerer Name abgelehnt");
[s, d] = await call({ action: "profileUpdate", st: T.M, patch: { bg_theme: "<script>" } }); ok(s === 400, "ungültiges Theme abgelehnt");
[s, d] = await call({ action: "profileUpdate", st: T.M, patch: { avatar: "javascript:alert(1)" } }); ok(s === 200 && d.user.avatar === null, "unsicheres Avatar-Format verworfen");
[s, d] = await call({ action: "profileUpdate", st: T.M, patch: {}, consent: true }); ok(s === 200 && !!u.consent_at && u.consent_version === "pilot-2026-07", "Einwilligung protokolliert");
const first = u.consent_at;
await call({ action: "profileUpdate", st: T.M, patch: { city: "Nürburg" }, consent: true }); ok(u.consent_at === first, "Einwilligungszeitpunkt bleibt beim ersten Mal");
[s, d] = await call({ action: "membersList", st: T.G }); ok(s === 200 && d.members.length === 2 && d.members.every((m: any) => !("email" in m) && !("phone" in m)), "Mitgliederliste ohne E-Mail/Telefon");
ok(d.pausedIds.length === 1 && d.pausedIds[0] === P, "pausierte Mitglieder markiert");
[s, d] = await call({ action: "accountDelete", st: T.M }); ok(s === 403 && tables.users.some((x: any) => x.id === M), "Mitgliedskonto nicht selbst löschbar");
[s, d] = await call({ action: "accountDelete", st: T.G }); ok(s === 200 && !tables.users.some((x: any) => x.id === G), "Gastkonto löscht sich selbst");
ok(!tables.threads.length && !tables.messages.length, "Chats des Gastes mitgelöscht");
