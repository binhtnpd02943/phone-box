// iPhone battery under the rail clock. The native shell calls window.pbBattery({level, state}); Safari never does.
// Plain script loaded before the main one; it reads `state`, `esc`, `flashHud` and `renderConsole` from the page at call time.
// iOS 16 reports the level in 5% steps, so nothing here assumes 1% resolution.

function batteryTone(b) {
  if (b.state === 'charging' || b.state === 'full') return 'charging';
  if (b.level < 10 && b.state === 'unplugged') return 'low';
  return b.level < 20 ? 'warn' : 'ok';
}

/** The HUD line for this report, if any, and the new set of armed low marks. Never mutates `armed`. */
function batteryAlerts(prev, next, armed) {
  const out = { ...armed };
  let msg = null;
  if (next.state !== 'unplugged') {
    for (const mark of [20, 10]) if (next.level > mark) out[mark] = true;
    return { msg, armed: out };
  }
  if (prev && prev.state !== 'unplugged') msg = `iPhone đã rút sạc · ${next.level}%`;
  let crossed = null;
  for (const mark of [10, 20]) if (next.level <= mark && out[mark]) { crossed ??= mark; out[mark] = false; }
  if (crossed) msg = `Pin ${crossed}% · cắm sạc iPhone`;
  return { msg, armed: out };
}

/** Minutes to full (charging) or empty (unplugged), straight-line from the first to the last sample. */
function batteryEstimate(samples, st) {
  if (st === 'full' || samples.length < 2) return null;
  const a = samples[0], z = samples[samples.length - 1];
  const perMin = (z.level - a.level) / ((z.t - a.t) / 6e4);
  if (!(st === 'charging' ? perMin > 0 : perMin < 0)) return null;
  return Math.round((st === 'charging' ? 100 - z.level : z.level) / Math.abs(perMin));
}

function batteryEstimateText(min, st) {
  if (st === 'full') return 'Đã sạc đầy';
  if (min === null) return 'đang tính…';
  const lead = st === 'charging' ? 'Đầy sau' : 'Còn';
  return min < 60 ? `${lead} ~${Math.max(5, Math.round(min / 5) * 5)} phút` : `${lead} khoảng ${Math.round(min / 60)} giờ`;
}
