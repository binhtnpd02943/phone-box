// Clock and date formatting, in the Mac's time zone where a wall time is shown.
import { macTz } from './state.js';

export function getClockParts() {
  // wall time in the Mac's zone (macTz), whatever zone the phone is set to
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: macTz.value, hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' })
    .formatToParts(new Date()).map(x => [x.type, x.value]));
  const h = Number(p.hour), m = Number(p.minute), s = Number(p.second);
  return {
    hh: String(h).padStart(2, '0'),
    mm: String(m).padStart(2, '0'),
    ss: String(s).padStart(2, '0'),
    hNum: h,
    mNum: m,
    sNum: s
  };
}

export const mmss = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

export function fmtCountdown(iso) {
  const ms = Date.parse(iso) - Date.now();
  if (!(ms > 0)) return 'Resetting soon';
  const m = Math.floor(ms / 60000), d = Math.floor(m / 1440), hh = Math.floor(m % 1440 / 60);
  return d ? `Resets in ${d}d ${hh}h` : `Resets in ${hh}h ${m % 60}m`;
}
export function fmtResetAt(iso, withDay) {
  if (!iso) return '';
  const t = new Date(iso);
  const time = t.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: macTz.value });
  return withDay ? `${t.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: macTz.value })} · ${time}` : `Resets at ${time}`;
}

// times follow the Mac's zone (macTz from /api/config), not the phone's clock setting
export const paceTime = t => new Date(t).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: macTz.value });
// "Sat 19/12 18:00": a weekly reset needs its date, not just a weekday
export const paceDay = t => new Date(t).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'numeric', timeZone: macTz.value }).replace(',', '');
export const paceDate = t => paceDay(t) + ' ' + paceTime(t);
/** "in 1d 8h", "in 3h 58m", "in 12m" */
export function paceIn(ms) {
  const m = Math.max(0, Math.round(ms / 6e4)), d = Math.floor(m / 1440), h = Math.floor(m % 1440 / 60);
  return d ? `in ${d}d ${h}h` : h ? `in ${h}h${m % 60 ? ` ${m % 60}m` : ''}` : `in ${m % 60}m`;
}
export function paceCountdown(ms) {
  const s = Math.max(0, Math.floor(ms / 1e3));
  return `${Math.floor(s / 3600)}:${String(Math.floor(s / 60) % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}
