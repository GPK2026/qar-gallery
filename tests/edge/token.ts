// Erzeugt Sitzungs-Tokens exakt wie pcn-secure (issueToken), damit die Tests
// die echte Token-Prüfung der Funktionen durchlaufen.
const hex = (b: ArrayBuffer) => Array.from(new Uint8Array(b)).map((x) => x.toString(16).padStart(2, "0")).join("");
export async function tok(userId: string, days = 30): Promise<string> {
  const base = Deno.env.get("PCN_SESSION_SECRET") || ("pcn-session-v1:" + Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"));
  const raw = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(base));
  const key = await crypto.subtle.importKey("raw", raw, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const payload = btoa(JSON.stringify({ u: userId, e: Date.now() + days * 864e5 })).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  return payload + "." + hex(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(payload)));
}
