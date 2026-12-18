// Narrowing helpers for untrusted JSON (hook input, config, upstream API replies).
export type Obj = Record<string, unknown>;
export const obj = (v: unknown): Obj => (v && typeof v === 'object' && !Array.isArray(v) ? v as Obj : {});
export const str = (v: unknown): string | null => (typeof v === 'string' ? v : null);
export const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
export const cut = (s: string, n: number): string => (s.length > n ? s.slice(0, n - 1) + '…' : s);
// str() for call sites that want '' rather than null
export const strOf = (v: unknown): string => str(v) ?? '';
