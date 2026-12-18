// Deck config file and the pairing token: loading, and the constant-time token check.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DECK_CONFIG_FILE, TOKEN_FILE } from './constants.ts';
import type { ActionConfig, AppConfig } from './mac/bridge.ts';

export interface DeckConfig {
  port: number;
  apps: Array<AppConfig & { glow: string; tile?: string[]; icon?: string }>;
  actions: Array<ActionConfig & { glow: string; icon?: string }>;
  agenda?: Array<{ title: string; time: string; accent?: boolean }>;
  weather?: { lat: number; lon: number };
}

export function loadDeckConfig(file = path.resolve(DECK_CONFIG_FILE)): DeckConfig {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

export function loadToken(file = path.resolve(TOKEN_FILE)): string {
  if (fs.existsSync(file)) return fs.readFileSync(file, 'utf8').trim();
  const token = crypto.randomBytes(16).toString('hex');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, token, { mode: 0o600 });
  return token;
}

export function tokenMatches(expected: string, given: string | null | undefined): boolean {
  if (!given) return false;
  const a = Buffer.from(expected), b = Buffer.from(given);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
