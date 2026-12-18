// The phone's command vocabulary: wire values, and validation of untrusted command bodies and battery reports.
import { obj } from './lib/guards.ts';
import { clampPct, MEDIA_CMD, type MediaCmd } from './mac/parse.ts';
import { DECISION, type Answer, type Decision } from './approvals/types.ts';
import type { DeckConfig } from './config.ts';

export const COMMAND = { APP: 'app', ACTION: 'action', VOLUME: 'volume', BRIGHTNESS: 'brightness', PROMPT: 'prompt', MEDIA: 'media', VP: 'vp' } as const;
export const BATTERY_STATE = { UNPLUGGED: 'unplugged', CHARGING: 'charging', FULL: 'full' } as const;
export type BatteryState = (typeof BATTERY_STATE)[keyof typeof BATTERY_STATE];

export type Cmd =
  | { type: typeof COMMAND.APP; id: string }
  | { type: typeof COMMAND.ACTION; id: string }
  | { type: typeof COMMAND.VOLUME; value: number }
  | { type: typeof COMMAND.BRIGHTNESS; value: number }
  | { type: typeof COMMAND.PROMPT; id: string; answer: Answer }
  | { type: typeof COMMAND.MEDIA; cmd: MediaCmd }
  | { type: typeof COMMAND.VP; value: string };

export interface Battery { level: number; state: BatteryState }

/** A small object of string → string (question → answer), or null if it is anything else. */
function stringMap(v: unknown): Record<string, string> | null {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const entries = Object.entries(v);
  if (entries.length > 8 || entries.some(([k, x]) => typeof x !== 'string' || k.length > 400 || x.length > 600)) return null;
  return Object.fromEntries(entries) as Record<string, string>;
}

/** An iOS Shortcuts report (`?level=78&state=charging`), level 0–100. A Vietnamese-locale phone may write "64,5". */
export function parseBattery(q: URLSearchParams): Battery | null {
  const raw = Number((q.get('level') ?? '').replace(',', '.')), state = q.get('state') ?? '';
  if (q.get('level') === '' || !Number.isFinite(raw) || !(Object.values(BATTERY_STATE) as string[]).includes(state)) return null;
  const level = Math.round(raw);
  return level >= 0 && level <= 100 ? { level, state: state as BatteryState } : null;
}

/** Validates an untrusted command body against the deck config. */
// the viewport string is logged, so strip it to a safe charset and length
export const cleanVp = (v: string) => v.replace(/[^\w@.,:\- x]/g, '').slice(0, 200);

export function parseCmd(raw: unknown, cfg: DeckConfig): Cmd | null {
  const c = obj(raw);
  if (c.type === COMMAND.APP && cfg.apps.some(a => a.id === c.id)) return { type: COMMAND.APP, id: c.id as string };
  if (c.type === COMMAND.ACTION && cfg.actions.some(a => a.id === c.id)) return { type: COMMAND.ACTION, id: c.id as string };
  if ((c.type === COMMAND.VOLUME || c.type === COMMAND.BRIGHTNESS) && Number.isFinite(c.value))
    return { type: c.type, value: clampPct(c.value) };
  if (c.type === COMMAND.PROMPT && typeof c.id === 'string' && Object.values(DECISION).includes(c.decision as Decision)) {
    const answers = c.answers === undefined ? undefined : stringMap(c.answers);
    if (answers === null) return null;
    return { type: COMMAND.PROMPT, id: c.id, answer: { decision: c.decision as Decision, ...(c.always === true ? { always: true } : {}), ...(answers ? { answers } : {}) } };
  }
  if (c.type === COMMAND.MEDIA && Object.values(MEDIA_CMD).includes(c.cmd as MediaCmd)) return { type: COMMAND.MEDIA, cmd: c.cmd as MediaCmd };
  if (c.type === COMMAND.VP && typeof c.value === 'string') return { type: COMMAND.VP, value: cleanVp(c.value) };
  return null;
}
