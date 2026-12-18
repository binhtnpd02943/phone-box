// The link to the Mac daemon: pairing token, command POSTs and the SSE event stream.
export const params = new URLSearchParams(location.search);
// The token rides in the URL so "Add to Home Screen" keeps it; localStorage covers a page opened without it.
export const TOKEN = (() => {
  let t = params.get('t');
  try {
    if (t) localStorage.setItem('pb-token', t);
    else t = localStorage.getItem('pb-token');
  } catch (e) { /* storage blocked */ }
  if (t && !params.get('t')) {
    params.set('t', t);
    history.replaceState(null, '', '?' + params.toString());
  }
  return t;
})();

export async function api(cmd) {
  try {
    const r = await fetch('/api/cmd', {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-PB-Token': TOKEN || '' }, body: JSON.stringify(cmd),
    });
    return await r.json();
  } catch {
    return { ok: false, message: 'Mac is offline' };
  }
}

/** Opens the event stream; each SSE event named in `handlers` gets its parsed data. `vp` is logged by the daemon on connect. */
export function connect(handlers, vp) {
  const es = new EventSource('/api/events?t=' + encodeURIComponent(TOKEN) + '&vp=' + encodeURIComponent(vp));
  for (const [event, handle] of Object.entries(handlers)) es.addEventListener(event, e => handle(JSON.parse(e.data)));
  return es;
}
