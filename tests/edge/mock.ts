// In-Memory-Ersatz für den Supabase-Client (nur für lokale Tests)
export const tables: Record<string, any[]> = {};
let idc = 0;
const uuid = () => "00000000-0000-4000-8000-" + String(++idc).padStart(12, "0");
class Q {
  t: string; op = "select"; filters: ((r: any) => boolean)[] = []; payload: any = null;
  ordered: [string, boolean] | null = null; lim = 0; headCount = false; embed = false; cols: string[] | null = null;
  constructor(t: string) { this.t = t; tables[t] ??= []; }
  select(c?: string, o?: any) {
    if (c && c.includes("messages(*)")) this.embed = true;
    // Spaltenliste wie PostgREST beachten (nur einfache Listen ohne * / Einbettung)
    if (c && !c.includes("*") && !c.includes("(")) this.cols = c.split(",").map((x) => x.trim());
    if (this.op === "select" && o?.head) this.headCount = true;
    return this;
  }
  insert(p: any) { this.op = "insert"; this.payload = p; return this; }
  update(p: any) { this.op = "update"; this.payload = p; return this; }
  delete() { this.op = "delete"; return this; }
  eq(c: string, v: any) { this.filters.push((r) => r[c] === v); return this; }
  neq(c: string, v: any) { this.filters.push((r) => r[c] !== v); return this; }
  gte(c: string, v: any) { this.filters.push((r) => r[c] >= v); return this; }
  in(c: string, v: any[]) { this.filters.push((r) => v.includes(r[c])); return this; }
  ilike(c: string, v: string) { this.filters.push((r) => String(r[c] || "").toLowerCase() === v.toLowerCase()); return this; }
  is(c: string, v: any) { this.filters.push((r) => (r[c] ?? null) === v); return this; }
  contains(c: string, v: any) {
    this.filters.push((r) => Array.isArray(v)
      ? v.every((x: any) => (r[c] || []).includes(x))
      : Object.entries(v).every(([k, val]) => (r[c] || {})[k] === val));
    return this;
  }
  or(expr: string) {
    const parts = expr.split(",").map((p) => p.split(".eq."));
    this.filters.push((r) => parts.some(([k, v]) => r[k] === v));
    return this;
  }
  order(c: string, o?: any) { this.ordered = [c, o?.ascending !== false]; return this; }
  limit(n: number) { this.lim = n; return this; }
  upsert(p: any) { this.op = "upsert"; this.payload = p; return this; }
  run() {
    const all = tables[this.t];
    const m = all.filter((r) => this.filters.every((f) => f(r)));
    if (this.op === "insert") {
      const rows = (Array.isArray(this.payload) ? this.payload : [this.payload]).map((p: any) => ({ id: uuid(), created_at: new Date().toISOString(), ...p }));
      if (this.t === "point_events") {
        for (const row of rows) if (all.some((x) => x.user_id === row.user_id && x.event_type === row.event_type && x.ref_id === row.ref_id))
          return { data: null, error: { message: "duplicate key value violates unique constraint" } };
      }
      all.push(...rows);
      return { data: this.cols ? rows.map((r: any) => Object.fromEntries(this.cols!.filter((k) => k in r).map((k) => [k, r[k]]))) : rows, error: null };
    }
    if (this.op === "upsert") {
      const p = this.payload; const ex = all.find((x) => x.user_id && x.user_id === p.user_id);
      if (ex) Object.assign(ex, p); else all.push({ id: uuid(), ...p });
      return { data: [p], error: null };
    }
    if (this.op === "update") {
      m.forEach((r) => Object.assign(r, this.payload));
      return { data: this.cols ? m.map((r) => Object.fromEntries(this.cols!.filter((k) => k in r).map((k) => [k, r[k]]))) : m, error: null };
    }
    if (this.op === "delete") { tables[this.t] = all.filter((r) => !m.includes(r)); return { data: m, error: null }; }
    let out = [...m];
    if (this.ordered) { const [c, a] = this.ordered; out.sort((x, y) => (x[c] > y[c] ? 1 : -1) * (a ? 1 : -1)); }
    if (this.lim) out = out.slice(0, this.lim);
    if (this.embed) out = out.map((t) => ({ ...t, messages: (tables.messages || []).filter((x) => x.thread_id === t.id) }));
    if (this.headCount) return { data: null, count: m.length, error: null };
    if (this.cols) out = out.map((r) => Object.fromEntries(this.cols!.filter((k) => k in r).map((k) => [k, r[k]])));
    return { data: out, error: null };
  }
  maybeSingle() { const r = this.run(); return Promise.resolve({ data: r.data?.[0] || null, error: r.error || null }); }
  single() { const r = this.run(); return Promise.resolve({ data: r.data?.[0] || null, error: r.error || null }); }
  then(res: any, rej: any) { return Promise.resolve(this.run()).then(res, rej); }
}
export function createClient() { return { from: (t: string) => new Q(t), storage: { from: () => ({}) } }; }
