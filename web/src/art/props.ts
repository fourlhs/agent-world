// Procedural props, terrain tiles and icons.
import Phaser from 'phaser';
import { canvasTexture, rect, rng, shade, type Ctx } from './pixels';

const WOOD = '#b07a4a', WOOD_D = '#7d5232', WOOD_L = '#cf9a64';
const METAL = '#3b3f4a', METAL_D = '#2a2d34', METAL_L = '#5a6070';

function chair(ctx: Ctx) {
  rect(ctx, 1, 0, 12, 8, METAL);
  rect(ctx, 2, 1, 10, 1, METAL_L);
  rect(ctx, 1, 7, 12, 1, METAL_D);
  rect(ctx, 6, 8, 2, 3, METAL_D);
  rect(ctx, 2, 11, 10, 2, METAL_D);
  rect(ctx, 1, 13, 2, 1, '#111'); rect(ctx, 11, 13, 2, 1, '#111'); rect(ctx, 6, 13, 2, 1, '#111');
}

export function deskTexture(scene: Phaser.Scene, key: string, w: number) {
  return canvasTexture(scene, key, w, 30, (ctx) => {
    // top surface
    rect(ctx, 0, 0, w, 16, WOOD_L);
    rect(ctx, 0, 0, w, 1, shade(WOOD_L, 0.2));
    for (let x = 6; x < w; x += 23) rect(ctx, x, 3 + (x % 5), 9, 1, shade(WOOD_L, -0.08)); // grain
    // front face
    rect(ctx, 0, 16, w, 9, WOOD);
    rect(ctx, 0, 16, w, 1, WOOD_D);
    for (let x = 3; x < w - 10; x += 50) { rect(ctx, x + 18, 19, 12, 1, WOOD_D); rect(ctx, x + 23, 20, 2, 1, '#e0c080'); } // drawers
    // legs
    rect(ctx, 2, 25, 3, 5, WOOD_D); rect(ctx, w - 5, 25, 3, 5, WOOD_D);
  });
}

function monitor(ctx: Ctx) {
  // 20x16 frame; screen area is drawn live at (3,2) size 14x9
  rect(ctx, 1, 0, 18, 13, '#1d1f26');
  rect(ctx, 2, 1, 16, 11, '#2b2e38');
  rect(ctx, 3, 2, 14, 9, '#0d0f14');
  rect(ctx, 8, 13, 4, 2, '#2b2e38');
  rect(ctx, 6, 15, 8, 1, '#1d1f26');
  rect(ctx, 16, 11, 1, 1, '#5cff8f'); // power LED
}

function keyboard(ctx: Ctx) {
  rect(ctx, 0, 0, 12, 4, '#d6d8de');
  for (let x = 1; x < 11; x += 2) { rect(ctx, x, 1, 1, 1, '#9aa0ad'); rect(ctx, x, 2, 1, 1, '#9aa0ad'); }
}

function plant(ctx: Ctx) {
  rect(ctx, 3, 9, 6, 5, '#c0563a'); rect(ctx, 3, 9, 6, 1, '#de7a5a'); rect(ctx, 4, 14, 4, 1, '#8f3d28');
  const g = '#3f9b4a', gd = '#2c7337';
  rect(ctx, 5, 2, 2, 7, gd); rect(ctx, 2, 3, 3, 4, g); rect(ctx, 7, 1, 3, 5, g); rect(ctx, 4, 0, 3, 3, g); rect(ctx, 1, 6, 3, 2, gd); rect(ctx, 8, 6, 3, 2, gd);
}

function mug(ctx: Ctx) {
  rect(ctx, 0, 1, 4, 4, '#f2f2f2'); rect(ctx, 4, 2, 1, 2, '#f2f2f2'); rect(ctx, 0, 1, 4, 1, '#5b3a22');
}

function lamp(ctx: Ctx) {
  rect(ctx, 2, 12, 6, 2, METAL_D); rect(ctx, 4, 4, 1, 8, METAL); rect(ctx, 4, 3, 5, 1, METAL); rect(ctx, 6, 3, 5, 3, '#f0c24a'); rect(ctx, 7, 6, 3, 1, '#fff4c0');
}

function palm(ctx: Ctx) {
  const t = '#8a6239', td = '#6b4a2a', l = '#3fa34d', ld = '#2b7a39';
  for (let y = 14; y < 48; y++) { const x = 15 + Math.round(Math.sin(y / 9) * 2); rect(ctx, x, y, 4, 1, y % 4 === 0 ? td : t); }
  const leaf = (dx: number, dy: number, len: number, droop: number) => {
    for (let i = 0; i < len; i++) { const x = 17 + dx * i, y = 12 + dy * i + Math.round((i * i) / droop); rect(ctx, x, y, 3, 2, i > len - 4 ? ld : l); }
  };
  leaf(1, 0, 15, 14); leaf(-1, 0, 15, 14); leaf(1, -0.3, 11, 9); leaf(-1, -0.3, 11, 9); leaf(0.4, -0.6, 8, 6); leaf(-0.4, -0.6, 8, 6);
  rect(ctx, 15, 11, 6, 4, ld);
  rect(ctx, 16, 14, 2, 2, '#5a3d1e'); rect(ctx, 19, 14, 2, 2, '#5a3d1e'); // coconuts
}

function pine(ctx: Ctx) {
  const g = '#2f7d4f', gd = '#225e3a', gl = '#3f9a62';
  rect(ctx, 9, 34, 4, 6, '#6b4a2a');
  for (let i = 0; i < 4; i++) {
    const w = 8 + i * 4, y = 4 + i * 8, x = 11 - w / 2;
    for (let r = 0; r < 10; r++) { const ww = Math.round((w * (r + 2)) / 11); rect(ctx, 11 - ww / 2, y + r, ww, 1, r > 7 ? gd : g); }
    rect(ctx, x + 2, y + 6, 2, 1, gl);
  }
  rect(ctx, 10, 2, 2, 3, g);
}

function bush(ctx: Ctx) {
  rect(ctx, 2, 4, 14, 7, '#3c8f46'); rect(ctx, 0, 6, 18, 5, '#3c8f46'); rect(ctx, 4, 2, 8, 3, '#4aa555');
  rect(ctx, 0, 10, 18, 1, '#2b6e33'); rect(ctx, 5, 5, 2, 2, '#e85d75'); rect(ctx, 11, 7, 2, 2, '#f7d154');
}

function rock(ctx: Ctx) {
  rect(ctx, 2, 3, 12, 6, '#8d929c'); rect(ctx, 4, 1, 8, 3, '#a3a8b1'); rect(ctx, 2, 8, 12, 1, '#6b707a'); rect(ctx, 5, 2, 3, 1, '#c3c7cf');
}

function cloud(ctx: Ctx, seed: number) {
  const r = rng(seed);
  const puffs = 4 + Math.floor(r() * 3);
  for (let i = 0; i < puffs; i++) {
    const x = 6 + i * 9 + Math.floor(r() * 4), w = 12 + Math.floor(r() * 8), h = 6 + Math.floor(r() * 5);
    rect(ctx, x, 14 - h, w, h, '#ffffff');
    rect(ctx, x + 2, 14 - h - 2, w - 4, 2, '#ffffff');
  }
  rect(ctx, 4, 12, puffs * 9 + 12, 4, '#e6eef8');
}

function boat(ctx: Ctx) {
  rect(ctx, 2, 16, 22, 3, '#8a4b2a'); rect(ctx, 4, 19, 18, 2, '#6b3a20'); rect(ctx, 2, 16, 22, 1, '#b5683c');
  rect(ctx, 12, 1, 1, 15, '#4a3020');
  for (let y = 2; y < 15; y++) { rect(ctx, 13, y, Math.round((y - 1) * 0.75), 1, '#fbf7ef'); rect(ctx, 11 - Math.round((y - 2) * 0.5), y, Math.round((y - 2) * 0.5), 1, '#f2e9d8'); }
  rect(ctx, 12, 0, 4, 2, '#d9534f');
}

function gull(ctx: Ctx, f: number) {
  const c = '#f4f4f4', d = '#3a3a3a';
  if (f === 0) { rect(ctx, 0, 0, 2, 1, d); rect(ctx, 2, 1, 2, 1, c); rect(ctx, 4, 1, 2, 1, c); rect(ctx, 6, 0, 2, 1, d); }
  else { rect(ctx, 0, 2, 2, 1, d); rect(ctx, 2, 1, 2, 1, c); rect(ctx, 4, 1, 2, 1, c); rect(ctx, 6, 2, 2, 1, d); }
}

function lighthouse(ctx: Ctx) {
  // rock base
  rect(ctx, 0, 52, 28, 8, '#6b707a'); rect(ctx, 3, 49, 22, 4, '#8d929c'); rect(ctx, 5, 48, 6, 1, '#a3a8b1');
  // tower: tapered stripes
  for (let y = 12; y < 49; y++) {
    const w = Math.round(8 + (y - 12) * 0.2);
    rect(ctx, 14 - w / 2, y, w, 1, Math.floor((y - 12) / 6) % 2 === 0 ? '#f4f1ea' : '#d64545');
  }
  rect(ctx, 8, 9, 12, 3, '#2b2e38'); // gallery
  rect(ctx, 10, 3, 8, 6, '#fff3a8'); // lamp room
  rect(ctx, 10, 3, 1, 6, '#2b2e38'); rect(ctx, 17, 3, 1, 6, '#2b2e38');
  rect(ctx, 9, 1, 10, 2, '#c33a3a'); rect(ctx, 13, 0, 2, 1, '#c33a3a');
  rect(ctx, 12, 30, 3, 5, '#2b2e38'); // window
}

function sign(ctx: Ctx, w: number) {
  rect(ctx, 3, 9, 2, 8, WOOD_D); rect(ctx, w - 5, 9, 2, 8, WOOD_D);
  rect(ctx, 0, 0, w, 11, WOOD); rect(ctx, 0, 0, w, 1, WOOD_L); rect(ctx, 0, 10, w, 1, WOOD_D);
  rect(ctx, 1, 1, w - 2, 9, '#c58b56');
}

function bench(ctx: Ctx, w: number) {
  rect(ctx, 0, 0, w, 8, '#5e6472'); rect(ctx, 0, 0, w, 1, '#7a8191'); rect(ctx, 0, 8, w, 6, '#454a56'); rect(ctx, 0, 8, w, 1, '#2f333c');
  rect(ctx, 2, 14, 2, 4, '#2f333c'); rect(ctx, w - 4, 14, 2, 4, '#2f333c');
}

function consoleTex(ctx: Ctx) {
  // 16x12; screen drawn live at (2,1) 12x8
  rect(ctx, 0, 0, 16, 11, '#23262e'); rect(ctx, 1, 0, 14, 1, '#3a3f4b'); rect(ctx, 2, 1, 12, 8, '#0a0c10'); rect(ctx, 5, 11, 6, 1, '#23262e');
}

function rack(ctx: Ctx) {
  rect(ctx, 0, 0, 18, 40, '#1d1f26'); rect(ctx, 1, 1, 16, 38, '#2b2e38');
  for (let y = 3; y < 38; y += 6) { rect(ctx, 2, y, 14, 4, '#16181d'); rect(ctx, 3, y + 1, 6, 1, '#3a3f4b'); }
}

function hut(ctx: Ctx, w: number, h: number) {
  // back wall + floor; awning drawn separately
  rect(ctx, 0, 0, w, h, '#d9c7a3');
  for (let x = 0; x < w; x += 8) rect(ctx, x, 0, 1, h, '#c9b48c'); // planks
  rect(ctx, 0, h - 2, w, 2, '#a68e63');
}

function awning(ctx: Ctx, w: number) {
  for (let x = 0; x < w; x++) {
    const c = Math.floor(x / 10) % 2 === 0 ? '#e25b4a' : '#f6efe3';
    rect(ctx, x, 0, 1, 14, c);
    const scallop = 14 + (x % 10 < 5 ? 2 : 1);
    rect(ctx, x, 14, 1, scallop - 14, c);
  }
  rect(ctx, 0, 0, w, 1, '#b8392b');
}

function pier(ctx: Ctx, h: number) {
  for (let y = 0; y < h; y += 3) { rect(ctx, 0, y, 22, 2, '#a7774a'); rect(ctx, 0, y + 2, 22, 1, '#7d5232'); }
  rect(ctx, 0, 0, 2, h, '#6b4426'); rect(ctx, 20, 0, 2, h, '#6b4426');
}

function waves(ctx: Ctx, seed: number, color: string) {
  const r = rng(seed);
  for (let i = 0; i < 14; i++) {
    const x = Math.floor(r() * 128), y = Math.floor(r() * 30), w = 3 + Math.floor(r() * 7);
    rect(ctx, x, y, w, 1, color);
    if (x + w > 128) rect(ctx, 0, y, x + w - 128, 1, color);
  }
}

function grass(ctx: Ctx) {
  const r = rng(7);
  rect(ctx, 0, 0, 64, 64, '#5fae55');
  for (let i = 0; i < 140; i++) rect(ctx, Math.floor(r() * 64), Math.floor(r() * 64), 1, 1, r() < 0.5 ? '#57a34d' : '#69ba5e');
  for (let i = 0; i < 14; i++) { const x = Math.floor(r() * 62), y = Math.floor(r() * 61); rect(ctx, x, y, 1, 2, '#4b9442'); rect(ctx, x + 1, y + 1, 1, 2, '#4b9442'); }
}

function sand(ctx: Ctx) {
  const r = rng(11);
  rect(ctx, 0, 0, 64, 32, '#ead49c');
  for (let i = 0; i < 70; i++) rect(ctx, Math.floor(r() * 64), Math.floor(r() * 32), 1, 1, r() < 0.5 ? '#dcc288' : '#f4e2b4');
}

function flowers(ctx: Ctx, seed: number) {
  const r = rng(seed);
  const cols = ['#f7d154', '#e85d75', '#ffffff', '#9b7ee0'];
  for (let i = 0; i < 5; i++) { const x = Math.floor(r() * 12), y = Math.floor(r() * 6); rect(ctx, x, y + 1, 1, 2, '#3c8f46'); rect(ctx, x, y, 1, 1, cols[Math.floor(r() * cols.length)]); }
}

// ---------- icons (for speech bubbles) ----------

function bubble(ctx: Ctx, fill: string, edge: string) {
  // 18x17 rounded bubble with a tail
  rect(ctx, 2, 0, 14, 1, edge); rect(ctx, 1, 1, 16, 1, edge); rect(ctx, 0, 2, 18, 10, edge); rect(ctx, 1, 12, 16, 1, edge); rect(ctx, 2, 13, 14, 1, edge);
  rect(ctx, 2, 1, 14, 1, fill); rect(ctx, 1, 2, 16, 10, fill); rect(ctx, 2, 12, 14, 1, fill);
  rect(ctx, 7, 14, 4, 1, edge); rect(ctx, 8, 15, 2, 1, edge); rect(ctx, 8, 14, 2, 1, fill);
}

function alert(ctx: Ctx) {
  // big red bubble with "!" (24x22)
  const e = '#5c0f0f', f = '#ff3b3b';
  rect(ctx, 3, 0, 18, 1, e); rect(ctx, 1, 1, 22, 2, e); rect(ctx, 0, 3, 24, 12, e); rect(ctx, 1, 15, 22, 2, e); rect(ctx, 3, 17, 18, 1, e);
  rect(ctx, 3, 1, 18, 1, f); rect(ctx, 1, 3, 22, 12, f); rect(ctx, 2, 2, 20, 1, f); rect(ctx, 2, 15, 20, 1, f); rect(ctx, 3, 16, 18, 1, f);
  rect(ctx, 3, 3, 6, 1, '#ff8a8a');
  rect(ctx, 10, 18, 4, 1, e); rect(ctx, 11, 19, 2, 2, e); rect(ctx, 11, 18, 2, 1, f);
  rect(ctx, 10, 4, 4, 7, '#ffffff'); rect(ctx, 11, 11, 2, 1, '#ffffff'); rect(ctx, 10, 13, 4, 2, '#ffffff');
}

function icon(ctx: Ctx, kind: string) {
  bubble(ctx, '#ffffff', '#2a2433');
  const o = (x: number, y: number, w: number, h: number, c: string) => rect(ctx, 3 + x, 2 + y, w, h, c);
  switch (kind) {
    case 'typing': // pencil
      for (let i = 0; i < 7; i++) o(2 + i, 8 - i, 2, 2, i < 5 ? '#f2b82e' : '#e8a0a0');
      o(1, 9, 2, 1, '#3a3a3a'); break;
    case 'reading': // open book
      o(1, 2, 5, 7, '#ffffff'); o(6, 2, 5, 7, '#ffffff'); o(0, 2, 12, 8, '#3a7bd5'); o(1, 2, 4, 7, '#f6f6f6'); o(7, 2, 4, 7, '#f6f6f6');
      o(2, 4, 3, 1, '#9aa0ad'); o(2, 6, 3, 1, '#9aa0ad'); o(7, 4, 3, 1, '#9aa0ad'); o(7, 6, 3, 1, '#9aa0ad'); break;
    case 'terminal':
      o(0, 1, 12, 9, '#16181d'); o(2, 3, 1, 1, '#5cff8f'); o(3, 4, 1, 1, '#5cff8f'); o(2, 5, 1, 1, '#5cff8f'); o(5, 6, 4, 1, '#5cff8f'); break;
    case 'working': // gear
      o(4, 1, 4, 10, '#6b7080'); o(1, 4, 10, 4, '#6b7080'); o(2, 2, 8, 8, '#6b7080'); o(4, 4, 4, 4, '#ffffff'); o(5, 5, 2, 2, '#6b7080'); break;
  }
}

function thinkBubble(ctx: Ctx, f: number) {
  // cloud with animated dots, 20x16
  const e = '#2a2433', w = '#ffffff';
  rect(ctx, 2, 1, 16, 9, e); rect(ctx, 1, 2, 18, 7, e); rect(ctx, 4, 0, 12, 11, e);
  rect(ctx, 3, 2, 14, 7, w); rect(ctx, 2, 3, 16, 5, w); rect(ctx, 5, 1, 10, 9, w);
  rect(ctx, 5, 12, 3, 2, e); rect(ctx, 6, 12, 1, 1, w); rect(ctx, 3, 15, 2, 1, e);
  for (let i = 0; i < 3; i++) rect(ctx, 5 + i * 4, i <= f ? 4 : 5, 2, 2, i <= f ? '#8f7cf0' : '#c9c2f0');
}

function poof(ctx: Ctx) {
  const r = rng(3);
  for (let i = 0; i < 18; i++) { const a = r() * Math.PI * 2, d = r() * 6; rect(ctx, 8 + Math.round(Math.cos(a) * d), 8 + Math.round(Math.sin(a) * d), 2, 2, i % 3 ? '#ffffff' : '#e6e0ff'); }
}

function glow(ctx: Ctx) {
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,0.9)');
  g.addColorStop(0.4, 'rgba(255,255,255,0.35)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
}

export function makeProps(scene: Phaser.Scene) {
  canvasTexture(scene, 'chair', 14, 14, chair);
  canvasTexture(scene, 'monitor', 20, 16, monitor);
  canvasTexture(scene, 'keyboard', 12, 4, keyboard);
  canvasTexture(scene, 'plant', 12, 15, plant);
  canvasTexture(scene, 'mug', 5, 5, mug);
  canvasTexture(scene, 'lamp', 12, 14, lamp);
  canvasTexture(scene, 'palm', 36, 48, palm);
  canvasTexture(scene, 'pine', 22, 40, pine);
  canvasTexture(scene, 'bush', 18, 11, bush);
  canvasTexture(scene, 'rock', 16, 9, rock);
  for (let i = 0; i < 3; i++) canvasTexture(scene, `cloud${i}`, 64, 16, (c) => cloud(c, 100 + i));
  canvasTexture(scene, 'boat', 26, 21, boat);
  canvasTexture(scene, 'gull0', 8, 3, (c) => gull(c, 0));
  canvasTexture(scene, 'gull1', 8, 3, (c) => gull(c, 1));
  canvasTexture(scene, 'lighthouse', 28, 60, lighthouse);
  canvasTexture(scene, 'bench', 66, 18, (c) => bench(c, 66));
  canvasTexture(scene, 'console', 16, 12, consoleTex);
  canvasTexture(scene, 'rack', 18, 40, rack);
  canvasTexture(scene, 'waves0', 128, 32, (c) => waves(c, 1, 'rgba(255,255,255,0.55)'));
  canvasTexture(scene, 'waves1', 128, 32, (c) => waves(c, 2, 'rgba(180,225,255,0.45)'));
  canvasTexture(scene, 'grass', 64, 64, grass);
  canvasTexture(scene, 'sand', 64, 32, sand);
  for (let i = 0; i < 4; i++) canvasTexture(scene, `flowers${i}`, 13, 8, (c) => flowers(c, 50 + i));
  canvasTexture(scene, 'alert', 24, 21, alert);
  for (const k of ['typing', 'reading', 'terminal', 'working']) canvasTexture(scene, `icon_${k}`, 18, 16, (c) => icon(c, k));
  for (let f = 0; f < 3; f++) canvasTexture(scene, `think${f}`, 20, 16, (c) => thinkBubble(c, f));
  canvasTexture(scene, 'poof', 18, 18, poof);
  canvasTexture(scene, 'glow', 64, 64, glow);
  canvasTexture(scene, 'px', 1, 1, (c) => rect(c, 0, 0, 1, 1, '#ffffff'));
  scene.anims.create({ key: 'gull_flap', frames: [{ key: 'gull0' }, { key: 'gull1' }], frameRate: 4, repeat: -1 });
  scene.anims.create({ key: 'think', frames: [{ key: 'think0' }, { key: 'think1' }, { key: 'think2' }], frameRate: 3, repeat: -1 });
}

export function signTexture(scene: Phaser.Scene, key: string, w: number) {
  return canvasTexture(scene, key, w, 17, (c) => sign(c, w));
}
export function hutTexture(scene: Phaser.Scene, key: string, w: number, h: number) {
  return canvasTexture(scene, key, w, h, (c) => hut(c, w, h));
}
export function awningTexture(scene: Phaser.Scene, key: string, w: number) {
  return canvasTexture(scene, key, w, 17, (c) => awning(c, w));
}
export function pierTexture(scene: Phaser.Scene, key: string, h: number) {
  return canvasTexture(scene, key, 22, h, (c) => pier(c, h));
}
