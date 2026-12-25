// ════════════════════════════════════════════════════════════════════════
// Marke je Mandant (Whitelabel Schritt 4) – gespeichert in charge_tenants.brand (jsonb).
// Wird von charge-admin (Pflege) und den App-Antworten (Anzeige) genutzt.
// Nur geprüfte, harmlose Werte verlassen den Server: Farben als #rrggbb, Links nur https.
// ════════════════════════════════════════════════════════════════════════

export const BRAND_DEFAULT = {
  name: "HAPPY CHARGING",
  color: "#0a8f5a",   // Hauptfarbe (Buttons, Auswahl)
  accent: "#F08C00",  // Akzent (Blitz-Logo, Hervorhebungen)
  logo: null as string | null,
  hotline: "",
  hotline_hours: "24/7 erreichbar",
  email: "",
  website: "",
  privacy_url: "",
  imprint_url: "",
};
export type Brand = typeof BRAND_DEFAULT;

const HEX = /^#[0-9a-f]{6}$/i;
const httpsUrl = (v: unknown, max = 300) => {
  const s = typeof v === "string" ? v.trim().slice(0, max) : "";
  if (!s) return "";
  try { const u = new URL(s); return u.protocol === "https:" ? u.toString() : ""; } catch { return ""; }
};
const txt = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/[<>]/g, "").trim().slice(0, max) : "");

// Eingaben aus dem Dashboard → gespeicherte Marke (unbekannte Felder fallen weg)
export function cleanBrand(input: any, prev: any = {}): Brand {
  const x = input || {};
  const keep = (k: keyof Brand) => (k in x ? undefined : (prev || {})[k]);
  const phone = (v: unknown) => txt(v, 40).replace(/[^\d+ ()/-]/g, "");
  return {
    name: txt(x.name ?? keep("name"), 60) || BRAND_DEFAULT.name,
    color: HEX.test(x.color ?? keep("color") ?? "") ? String(x.color ?? keep("color")).toLowerCase() : BRAND_DEFAULT.color,
    accent: HEX.test(x.accent ?? keep("accent") ?? "") ? String(x.accent ?? keep("accent")) : BRAND_DEFAULT.accent,
    logo: "logo" in x ? (httpsUrl(x.logo, 500) || null) : (prev?.logo || null),
    hotline: phone(x.hotline ?? keep("hotline") ?? ""),
    hotline_hours: txt(x.hotline_hours ?? keep("hotline_hours"), 60) || BRAND_DEFAULT.hotline_hours,
    email: /^[^\s@<>]{1,100}@[^\s@<>]{1,100}\.[a-z]{2,}$/i.test(String(x.email ?? keep("email") ?? "")) ? String(x.email ?? keep("email")).trim() : "",
    website: httpsUrl(x.website ?? keep("website")),
    privacy_url: httpsUrl(x.privacy_url ?? keep("privacy_url")),
    imprint_url: httpsUrl(x.imprint_url ?? keep("imprint_url")),
  };
}

// Gespeicherte Marke → Anzeige (immer vollständig, mit Standardwerten)
export function publicBrand(stored: any, fallbackName?: string | null): Brand {
  const b = cleanBrand(stored || {}, {});
  if (!stored?.name && fallbackName) b.name = txt(fallbackName, 60) || b.name;
  return b;
}
