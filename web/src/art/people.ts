// Procedural pixel people: 16x24 frames, one sprite sheet per "look".
import Phaser from 'phaser';
import { canvasTexture, hash, pick, rect, rng, shade, type Ctx } from './pixels';

export const FW = 16;
export const FH = 24;

export const FRAMES = [
  'f0', 'f1', 'f2', 'f3', // walk toward camera
  'b0', 'b1', 'b2', 'b3', // walk away
  's0', 's1', 's2', 's3', // walk right (flipX for left)
  'sit', 'type1', 'type2', 'sleep', // seated, seen from behind
  'stand1', 'stand2', // standing at a console, typing, seen from behind
] as const;
export type Frame = (typeof FRAMES)[number];

export type HairStyle = 'short' | 'long' | 'spiky' | 'cap' | 'curly' | 'hardhat';

export interface Look {
  skin: string;
  hair: string;
  style: HairStyle;
  shirt: string;
  pants: string;
  shoes: string;
  hat: string;
}

const SKINS = ['#f5d0b0', '#eabf96', '#d4a276', '#b57e55', '#8d5a3b', '#6b4226'];
const HAIRS = ['#2b1d16', '#4a2f1d', '#7a4a26', '#c08a3e', '#e3c16f', '#1c1c1c', '#9a3b2c', '#d9d9d9'];
const PANTS = ['#2f3b59', '#3a3f4b', '#4b3a2f', '#2d4a3e', '#24262e'];
const SHOES = ['#1b1b1b', '#3b2a20', '#efefef'];
const HATS = ['#d9534f', '#3a7bd5', '#2e8b57', '#f0ad4e'];

/** Shirt palettes per agent type, so you can tell Claude / Codex / SDK / Devin apart at a glance. */
export const AGENT_SHIRTS: Record<string, string[]> = {
  claude: ['#d97757', '#e0895f', '#c8643f', '#e8a07a'],
  codex: ['#2fa39a', '#3cb38a', '#1f8f84', '#58c4a6'],
  sdk: ['#8a6ad6', '#9b7ee0', '#7556c4'],
  devin: ['#3f6fd8', '#5a86e6', '#2c58b8'],
};

export function lookFor(seed: string, agent: string, subagent: boolean): Look {
  const r = rng(hash(seed));
  const style: HairStyle = subagent ? 'hardhat' : pick(r, ['short', 'long', 'spiky', 'cap', 'curly'] as const);
  return {
    skin: pick(r, SKINS),
    hair: pick(r, HAIRS),
    style,
    shirt: pick(r, AGENT_SHIRTS[agent] ?? AGENT_SHIRTS.claude),
    pants: pick(r, PANTS),
    shoes: pick(r, SHOES),
    hat: pick(r, HATS),
  };
}

export function lookKey(l: Look) {
  return `p_${[l.skin, l.hair, l.style, l.shirt, l.pants, l.shoes, l.hat].join('_').replace(/#/g, '')}`;
}

// ---------- painting ----------

type Px = (x: number, y: number, w: number, h: number, c: string) => void;

function hairFront(p: Px, L: Look) {
  const h = L.hair, hd = shade(L.hair, -0.25);
  switch (L.style) {
    case 'short': p(4, 0, 8, 3, h); p(4, 3, 1, 2, h); p(11, 3, 1, 2, h); p(5, 0, 3, 1, shade(h, 0.15)); break;
    case 'long': p(4, 0, 8, 3, h); p(3, 2, 2, 9, h); p(11, 2, 2, 9, h); p(3, 10, 2, 1, hd); p(11, 10, 2, 1, hd); break;
    case 'spiky': p(4, 1, 8, 2, h); p(4, 0, 1, 1, h); p(6, 0, 1, 1, h); p(8, 0, 1, 1, h); p(10, 0, 2, 1, h); p(4, 3, 1, 1, h); p(11, 3, 1, 1, h); break;
    case 'curly': p(3, 0, 10, 4, h); p(3, 4, 1, 3, h); p(12, 4, 1, 3, h); p(4, 1, 1, 1, hd); p(7, 0, 1, 1, hd); p(10, 2, 1, 1, hd); break;
    case 'cap': p(4, 0, 8, 1, L.hat); p(3, 1, 10, 2, L.hat); p(4, 3, 9, 1, shade(L.hat, -0.3)); p(4, 4, 1, 1, h); p(11, 4, 1, 1, h); break;
    case 'hardhat': p(4, 0, 8, 1, '#f5c84b'); p(3, 1, 10, 2, '#f2b82e'); p(2, 3, 12, 1, '#c98f12'); p(7, 0, 2, 3, '#ffd96b'); break;
  }
}

function hairBack(p: Px, L: Look) {
  const h = L.hair, hd = shade(L.hair, -0.25);
  switch (L.style) {
    case 'long': p(3, 0, 10, 11, h); p(4, 0, 8, 1, shade(h, 0.1)); p(3, 10, 10, 1, hd); break;
    case 'curly': p(3, 0, 10, 8, h); p(5, 2, 1, 1, hd); p(9, 4, 1, 1, hd); p(6, 6, 1, 1, hd); break;
    case 'cap': p(3, 1, 10, 3, L.hat); p(4, 0, 8, 1, L.hat); p(4, 4, 8, 3, h); p(6, 3, 4, 1, shade(L.hat, -0.3)); break;
    case 'hardhat': p(3, 1, 10, 3, '#f2b82e'); p(4, 0, 8, 1, '#f5c84b'); p(2, 3, 12, 1, '#c98f12'); p(4, 4, 8, 3, h); break;
    default: p(4, 0, 8, 7, h); p(5, 0, 3, 1, shade(h, 0.15)); p(4, 6, 8, 1, hd);
  }
}

function hairSide(p: Px, L: Look) {
  const h = L.hair;
  switch (L.style) {
    case 'long': p(5, 0, 7, 3, h); p(4, 2, 4, 9, h); break;
    case 'curly': p(4, 0, 8, 4, h); p(4, 4, 3, 3, h); break;
    case 'cap': p(5, 0, 7, 1, L.hat); p(5, 1, 7, 2, L.hat); p(10, 3, 4, 1, shade(L.hat, -0.3)); p(5, 3, 3, 3, h); break;
    case 'hardhat': p(5, 0, 7, 1, '#f5c84b'); p(4, 1, 9, 2, '#f2b82e'); p(3, 3, 11, 1, '#c98f12'); p(5, 4, 2, 2, h); break;
    case 'spiky': p(5, 1, 7, 2, h); p(5, 0, 1, 1, h); p(7, 0, 1, 1, h); p(9, 0, 1, 1, h); p(5, 3, 3, 3, h); break;
    default: p(5, 0, 7, 3, h); p(5, 3, 3, 4, h);
  }
}

function legsFront(p: Px, L: Look, lift: 'L' | 'R' | null) {
  const pd = shade(L.pants, -0.2);
  p(5, 16, 6, 3, L.pants);
  // left leg
  if (lift === 'L') { p(5, 19, 2, 2, L.pants); p(4, 21, 3, 2, L.shoes); }
  else { p(5, 19, 2, 3, L.pants); p(4, 22, 3, 2, L.shoes); }
  // right leg
  if (lift === 'R') { p(9, 19, 2, 2, pd); p(9, 21, 3, 2, L.shoes); }
  else { p(9, 19, 2, 3, pd); p(9, 22, 3, 2, L.shoes); }
}

function torso(p: Px, L: Look) {
  const sd = shade(L.shirt, -0.22);
  p(4, 9, 8, 7, L.shirt);
  p(4, 15, 8, 1, sd);
}

function paintFront(p: Px, L: Look, f: number) {
  const lift = f === 1 ? 'L' : f === 3 ? 'R' : null;
  const sd = shade(L.shirt, -0.22);
  legsFront(p, L, lift);
  torso(p, L);
  p(7, 9, 2, 1, shade(L.shirt, 0.25)); // collar
  // arms swing opposite to legs
  const la = lift === 'R' ? -1 : 0, ra = lift === 'L' ? -1 : 0;
  p(3, 10, 1, 5 + la, sd); p(3, 15 + la, 1, 1, L.skin);
  p(12, 10, 1, 5 + ra, sd); p(12, 15 + ra, 1, 1, L.skin);
  // head
  p(4, 1, 8, 8, L.skin);
  p(4, 8, 8, 1, shade(L.skin, -0.12));
  p(6, 5, 1, 2, '#22202a'); p(9, 5, 1, 2, '#22202a');
  p(5, 7, 1, 1, shade(L.skin, -0.06)); p(10, 7, 1, 1, shade(L.skin, -0.06));
  hairFront(p, L);
}

function paintBack(p: Px, L: Look, f: number) {
  const lift = f === 1 ? 'L' : f === 3 ? 'R' : null;
  const sd = shade(L.shirt, -0.22);
  legsFront(p, L, lift);
  torso(p, L);
  p(3, 10, 1, 5, sd); p(3, 15, 1, 1, L.skin);
  p(12, 10, 1, 5, sd); p(12, 15, 1, 1, L.skin);
  p(4, 1, 8, 8, L.skin);
  p(6, 8, 4, 1, shade(L.skin, -0.15));
  hairBack(p, L);
}

function paintSide(p: Px, L: Look, f: number) {
  const pd = shade(L.pants, -0.25), sd = shade(L.shirt, -0.22);
  p(6, 16, 5, 3, L.pants);
  if (f === 1 || f === 3) {
    const [front, back] = f === 1 ? [L.pants, pd] : [pd, L.pants];
    p(5, 19, 2, 2, back); p(4, 21, 3, 2, L.shoes);
    p(9, 19, 2, 3, front); p(9, 22, 4, 2, L.shoes);
  } else {
    p(7, 19, 3, 3, L.pants); p(7, 22, 5, 2, L.shoes);
  }
  p(6, 9, 5, 7, L.shirt);
  p(6, 15, 5, 1, sd);
  // arm
  if (f === 1) { p(8, 10, 2, 3, sd); p(10, 12, 1, 2, sd); p(10, 14, 1, 1, L.skin); }
  else if (f === 3) { p(7, 10, 2, 3, sd); p(6, 12, 1, 2, sd); p(6, 14, 1, 1, L.skin); }
  else { p(8, 10, 2, 5, sd); p(8, 15, 2, 1, L.skin); }
  // head
  p(5, 1, 7, 8, L.skin);
  p(12, 5, 1, 1, L.skin); // nose
  p(10, 4, 1, 2, '#22202a');
  hairSide(p, L);
}

/** Seated, from behind. The chair (separate sprite) hides the lower body. */
function paintSit(p: Px, L: Look, kind: 'sit' | 'type1' | 'type2' | 'sleep') {
  const sd = shade(L.shirt, -0.22);
  const headDy = kind === 'sleep' ? 3 : 0;
  p(4, 9, 8, 9, L.shirt);
  p(4, 17, 8, 1, sd);
  if (kind === 'sit') { p(3, 10, 1, 6, sd); p(12, 10, 1, 6, sd); }
  else if (kind === 'sleep') { p(2, 9, 2, 3, sd); p(12, 9, 2, 3, sd); }
  else {
    // elbows out, typing; alternate which elbow is up
    const a = kind === 'type1' ? 0 : 1;
    p(2, 10 + a, 2, 3, sd); p(12, 11 - a, 2, 3, sd);
  }
  p(4, 1 + headDy, 8, 8, L.skin);
  p(6, 8 + headDy, 4, 1, shade(L.skin, -0.15));
  const q: Px = (x, y, w, h, c) => p(x, y + headDy, w, h, c);
  hairBack(q, L);
}

/** Standing at a console, from behind, typing. */
function paintStand(p: Px, L: Look, a: number) {
  const sd = shade(L.shirt, -0.22);
  legsFront(p, L, null);
  torso(p, L);
  p(2, 10 + a, 2, 3, sd); p(12, 11 - a, 2, 3, sd);
  p(4, 1, 8, 8, L.skin);
  p(6, 8, 4, 1, shade(L.skin, -0.15));
  hairBack(p, L);
}

function outline(ctx: Ctx, ox: number) {
  // 1px dark outline around opaque pixels for readability on grass.
  const img = ctx.getImageData(ox, 0, FW, FH);
  const d = img.data;
  const solid = (x: number, y: number) => x >= 0 && y >= 0 && x < FW && y < FH && d[(y * FW + x) * 4 + 3] > 0;
  const marks: number[] = [];
  for (let y = 0; y < FH; y++) for (let x = 0; x < FW; x++) {
    if (solid(x, y)) continue;
    if (solid(x - 1, y) || solid(x + 1, y) || solid(x, y - 1) || solid(x, y + 1)) marks.push(x, y);
  }
  ctx.fillStyle = 'rgba(20,16,28,0.85)';
  for (let i = 0; i < marks.length; i += 2) ctx.fillRect(ox + marks[i], marks[i + 1], 1, 1);
}

/** Ensure a sprite sheet + animations exist for this look. Returns the texture key. */
export function ensurePerson(scene: Phaser.Scene, L: Look): string {
  const key = lookKey(L);
  if (scene.textures.exists(key)) return key;
  const tex = canvasTexture(scene, key, FW * FRAMES.length, FH, (ctx) => {
    FRAMES.forEach((name, i) => {
      const ox = i * FW;
      const p: Px = (x, y, w, h, c) => rect(ctx, ox + x, y, w, h, c);
      if (name[0] === 'f' && name.length === 2) paintFront(p, L, +name[1]);
      else if (name[0] === 'b') paintBack(p, L, +name[1]);
      else if (name[0] === 's' && name.length === 2) paintSide(p, L, +name[1]);
      else if (name === 'stand1') paintStand(p, L, 0);
      else if (name === 'stand2') paintStand(p, L, 1);
      else paintSit(p, L, name as 'sit' | 'type1' | 'type2' | 'sleep');
      outline(ctx, ox);
    });
  });
  FRAMES.forEach((name, i) => tex.add(name, 0, i * FW, 0, FW, FH));

  const anim = (k: string, frames: Frame[], rate: number) =>
    scene.anims.create({ key: `${key}_${k}`, frames: frames.map((f) => ({ key, frame: f })), frameRate: rate, repeat: -1 });
  anim('down', ['f0', 'f1', 'f2', 'f3'], 8);
  anim('up', ['b0', 'b1', 'b2', 'b3'], 8);
  anim('side', ['s0', 's1', 's2', 's3'], 8);
  anim('type', ['type1', 'type2'], 7);
  anim('typeslow', ['type1', 'sit', 'type2', 'sit'], 3);
  anim('stand', ['stand1', 'stand2'], 6);
  return key;
}
