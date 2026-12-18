// Pure parsers for what macOS tools print, plus the media player table and the percent clamp.
/** `lsappinfo list` + `lsappinfo front` -> running bundle ids and the frontmost one. */
export function parseLsappinfo(list: string, front: string) {
  const running: string[] = [];
  let frontId: string | null = null;
  const frontAsn = front.match(/ASN:[0-9a-fx-]+/i)?.[0];
  for (const block of list.split(/\n\s*\d+\) /)) {
    const id = block.match(/bundleID="([^"]+)"/)?.[1];
    if (!id) continue;
    running.push(id);
    if (frontAsn && block.includes(frontAsn + ':')) frontId = id;
  }
  return { running, frontId };
}

/** `get volume settings` -> "output volume:72, input volume:100, alert volume:100, output muted:false" */
export function parseVolumeSettings(s: string) {
  const num = (k: string) => Number(s.match(new RegExp(k + ':(\\d+)'))?.[1] ?? NaN);
  return { output: num('output volume'), input: num('input volume'), muted: /output muted:true/.test(s) };
}

export const parsePids = (s: string) =>
  [...new Set(s.split(/\s+/).filter(x => /^\d+$/.test(x)).map(Number))];

export interface Media {
  player: string; playing: boolean; title: string; artist: string; album: string; pos: number; dur: number; art: string | null;
}

/** "Spotify<TAB>playing<TAB>title<TAB>artist<TAB>album<TAB>pos<TAB>dur<TAB>artUrl" -> Media, null when idle. */
export function parseMedia(line: string): Media | null {
  const [player, st, title, artist, album, pos, dur, art] = line.trim().split('\t');
  if (!title || (st !== 'playing' && st !== 'paused')) return null;
  return { player, playing: st === 'playing', title, artist: artist ?? '', album: album ?? '', pos: Number(pos) || 0, dur: Number(dur) || 0, art: art || null };
}

export const MEDIA_CMD = { TOGGLE: 'toggle', NEXT: 'next', PREV: 'prev' } as const;
export type MediaCmd = (typeof MEDIA_CMD)[keyof typeof MEDIA_CMD];

export const PLAYERS: Record<string, { name: string; durDivisor: number; art: string }> = {
  'com.spotify.client': { name: 'Spotify', durDivisor: 1000, art: 'artwork url of t' },
  'com.apple.Music': { name: 'Music', durDivisor: 1, art: '""' },
};

export const clampPct = (v: unknown, min = 0, max = 100) =>
  Math.round(Math.min(max, Math.max(min, Number(v))));
