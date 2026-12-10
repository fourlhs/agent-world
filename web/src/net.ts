import type { Burn, ServerMsg, Snapshot } from './types';

/** Live connection to the relay. Calls onSnapshot with every new state. */
export function connectRelay(onSnapshot: (s: Snapshot, burn?: Burn) => void, onStatus: (live: boolean) => void) {
  let ws: WebSocket | null = null;
  let retry = 1000;
  const open = () => {
    ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
    ws.onopen = () => { retry = 1000; onStatus(true); };
    ws.onmessage = (m) => {
      try { const msg = JSON.parse(m.data) as ServerMsg; onSnapshot(msg.snapshot, msg.type === 'event' ? msg.burn : undefined); } catch { /* ignore bad frames */ }
    };
    ws.onclose = () => {
      onStatus(false);
      loadState(); // bounces to /login if the session is gone
      setTimeout(open, retry);
      retry = Math.min(retry * 1.5, 10000);
    };
  };
  const loadState = () => fetch('/state').then((r) => {
    if (r.status === 401) { location.href = '/login'; return; } // session expired or never logged in
    return r.json().then((snap: Snapshot) => onSnapshot(snap));
  }).catch(() => {});
  loadState();
  open();
}
