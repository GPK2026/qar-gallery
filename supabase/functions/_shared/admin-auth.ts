// ════════════════════════════════════════════════════════════════════════
// Gemeinsam genutzt von charge-admin, charge-field, charge-market, charge-park, charge-sim:
// Benutzerkonten und Rollen im Betreiber-Dashboard (Whitelabel Schritt 3).
//
// Das Dashboard-Token (charge-admin-v1) trägt den Mandanten (t) und – bei
// persönlichen Konten – die Benutzer-ID (u). Die Rolle wird bei JEDER Anfrage
// aus der Datenbank gelesen: Rollenwechsel und Sperren wirken sofort.
// Tokens ohne u (gemeinsames Passwort, ältere Sitzungen, Simulation) = Administrator.
//
// Rollen:
//   admin  – alles, inkl. Benutzer, Standorte, Schlüssel und Einstellungen
//   dispo  – Tagesgeschäft: Störungen, Tickets, Kunden, Termine, Aufträge vergeben
//   viewer – nur lesen
// ════════════════════════════════════════════════════════════════════════

export const ROLES: Record<string, string> = { admin: "Administrator", dispo: "Disposition", viewer: "Nur lesen" };
const UUID_RE = /^[0-9a-f-]{36}$/i;

export type AdminCtx = {
  role: string;
  user: { id: string; name: string | null; email: string; role: string } | null;
  tenant: { id: string; status: string; shared_login: boolean };
  platform: boolean; // Administrator der Plattform (Mandant hc, Rolle admin)
};
export const PLATFORM_TENANT = "hc";

// p = geprüfte Token-Nutzlast (oder null). db = Client OHNE Mandantenfilter.
// Prüft bei jeder Anfrage: Betreiber nicht gesperrt; gemeinsamer Zugang (Token ohne u) nur, wenn erlaubt;
// persönliches Konto aktiv, freigegeben und beim richtigen Betreiber.
export async function adminContext(db: any, p: any): Promise<AdminCtx | null> {
  if (!p) return null;
  const tenant = typeof p.t === "string" ? p.t : PLATFORM_TENANT;
  const { data: tn, error: tErr } = await db.from("charge_tenants").select("id,active,status,shared_login").eq("id", tenant).maybeSingle();
  if (tErr) throw new Error("charge_tenants: " + tErr.message);
  if (!tn || tn.active === false || tn.status === "suspended") return null;
  const T = { id: tn.id, status: tn.status || "active", shared_login: tn.shared_login !== false };
  if (!p.u) {
    // gemeinsames Passwort bzw. ältere Sitzung; Simulations-Token (s) stellt nur der Server aus
    if (!p.s && !T.shared_login) return null;
    return { role: "admin", user: null, tenant: T, platform: tenant === PLATFORM_TENANT };
  }
  if (typeof p.u !== "string" || !UUID_RE.test(p.u)) return null;
  const { data, error } = await db.from("charge_admin_users").select("id,tenant_id,name,email,role,active,approval").eq("id", p.u).maybeSingle();
  if (error) throw new Error("charge_admin_users: " + error.message); // Datenbankfehler nicht als „abgemeldet“ tarnen
  if (!data || data.active === false || (data.approval && data.approval !== "ok") || data.tenant_id !== tenant || !ROLES[data.role]) return null;
  return { role: data.role, user: { id: data.id, name: data.name, email: data.email, role: data.role }, tenant: T,
    platform: tenant === PLATFORM_TENANT && data.role === "admin" };
}

// read: Aktionen, die jede Rolle darf; dispo: zusätzlich für Disposition. Alles andere nur admin.
export function mayDo(role: string, action: string, read: string[], dispo: string[]) {
  return role === "admin" || read.includes(action) || (role === "dispo" && dispo.includes(action));
}

export const denied = (role: string) => ({ error: `Keine Berechtigung für diese Aktion (Rolle: ${ROLES[role] || role})`, forbidden: true });

// ── Passwörter: PBKDF2-SHA256 ──────────────────────────────────────────
const enc = new TextEncoder();
const hex = (b: ArrayBuffer) => Array.from(new Uint8Array(b)).map((x) => x.toString(16).padStart(2, "0")).join("");
const PBKDF2_ITER = 100_000;
async function pbkdf2(pw: string, salt: string, iter: number) {
  const key = await crypto.subtle.importKey("raw", enc.encode(pw), "PBKDF2", false, ["deriveBits"]);
  return hex(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: enc.encode(salt), iterations: iter }, key, 256));
}
export async function hashPassword(pw: string) {
  const salt = hex(crypto.getRandomValues(new Uint8Array(16)).buffer);
  return `pbkdf2$${PBKDF2_ITER}$${salt}$${await pbkdf2(pw, salt, PBKDF2_ITER)}`;
}
export async function verifyPassword(pw: unknown, stored: unknown) {
  if (typeof pw !== "string" || !pw || typeof stored !== "string") return false;
  const [kind, iter, salt, hash] = stored.split("$");
  if (kind !== "pbkdf2" || !salt || !hash || !(+iter >= 1000)) return false;
  const got = await pbkdf2(pw, salt, +iter);
  if (got.length !== hash.length) return false;
  let r = 0;
  for (let i = 0; i < got.length; i++) r |= got.charCodeAt(i) ^ hash.charCodeAt(i);
  return r === 0;
}
// Einmal-Code für Einladung / neues Passwort: nur der SHA-256-Wert wird gespeichert
export async function newCode() {
  const code = hex(crypto.getRandomValues(new Uint8Array(24)).buffer);
  return { code, hash: hex(await crypto.subtle.digest("SHA-256", enc.encode(code))) };
}
export const codeHash = async (code: string) => hex(await crypto.subtle.digest("SHA-256", enc.encode(code)));
