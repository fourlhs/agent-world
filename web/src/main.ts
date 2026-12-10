import Phaser from 'phaser';
import { OfficeScene } from './world/OfficeScene';
import { UI } from './ui';
import { connectRelay } from './net';
import { Demo } from './demo';
import { W, VIEW_H } from './world/layout';
import type { Burn, Period, Snapshot, StatsSummary } from './types';

const params = new URLSearchParams(location.search);
const hourParam = params.get('time');
const hour = hourParam !== null && !Number.isNaN(+hourParam) ? Math.max(0, Math.min(23.99, +hourParam)) : null;
const demo = params.has('demo') ? new Demo(Math.max(1, Math.min(4, Number(params.get('demo')) || 3))) : null;

let scene: OfficeScene;
const ui = new UI((key) => scene.focus(key));

scene = new OfficeScene({
  onHover: (a, ev) => ui.hover(a ? { view: a.view, user: a.user, isSub: a.isSub } : null, ev),
  onOpenStats: () => ui.openStats(),
}, hour);

new Phaser.Game({
  type: Phaser.AUTO,
  parent: 'game',
  width: W,
  height: VIEW_H,
  pixelArt: true,
  roundPixels: true,
  backgroundColor: '#0d1020',
  scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH },
  // ?loop=timeout drives the game loop with setTimeout (for headless screenshots).
  fps: params.get('loop') === 'timeout' ? { forceSetTimeOut: true, target: 30 } : undefined,
  scene,
  banner: false,
});

let real: Snapshot = { now: Date.now(), users: [] };
let fake: Snapshot['users'] = [];
const mergePeriod = (a: Period, b: Period): Period => {
  const users = [...a.users, ...b.users].sort((x, y) => y.burnt - x.burnt);
  return { key: a.key, burnt: a.burnt + b.burnt, users };
};
const mergedStats = (): StatsSummary | undefined => {
  const r = real.stats;
  if (!demo || !r) return r;
  const f = demo.stats();
  return {
    budgets: r.budgets,
    day: mergePeriod(r.day, f.day), week: mergePeriod(r.week, f.week), month: mergePeriod(r.month, f.month),
    history: r.history.map((h, i) => ({ key: h.key, burnt: h.burnt + (f.history[i] ?? 0) + (i === r.history.length - 1 ? f.day.burnt : 0) })),
  };
};
const burn = (b: Burn) => scene.burn(b);

const push = () => {
  const snap: Snapshot = { now: real.now, users: [...real.users, ...fake], stats: mergedStats() };
  scene.setSnapshot(snap);
  ui.setSnapshot(snap);
};

connectRelay((s, b) => { real = s; push(); if (b) burn(b); }, (live) => ui.setLive(live));

if (demo) {
  // Start a moment later so real people get the first desks.
  setTimeout(() => {
    fake = demo.tick();
    push();
    setInterval(() => { fake = demo.tick(); push(); for (const b of demo.burns.splice(0)) burn(b); }, 2500);
  }, 800);
}
