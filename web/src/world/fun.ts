// Play layer: a walkable "you" character, speech bubbles, and pokeable scenery.
// Purely cosmetic: nothing here talks to the relay.
import Phaser from 'phaser';
import { ensurePerson, type Look } from '../art/people';
import type { AgentView } from '../types';
import { lineFor as vibeLine, GREETINGS, WAVES, pick as pickOne, fmtTokens } from '../genz';
import type { Agent } from './agent';
import { DEPTH_UI } from './agent';
import { HORIZON, PIER_X, SHORE, W } from './layout';

const SPEED = 90;
const YOU_LOOK: Look = {
  skin: '#f5d0b0', hair: '#2b1d16', style: 'cap', shirt: '#f2c94c',
  pants: '#2f3b59', shoes: '#efefef', hat: '#ffd23f',
};

// ---------- speech bubbles ----------

interface Bubble { obj: Phaser.GameObjects.Text; follow: Phaser.GameObjects.Sprite | null; dy: number }
const bubbles: Bubble[] = [];

export function say(scene: Phaser.Scene, follow: Phaser.GameObjects.Sprite | null, x: number, y: number, text: string, ms = 2200, color = '#2a2433') {
  // One bubble per speaker: replace the old one.
  if (follow) for (const b of bubbles) if (b.follow === follow) b.obj.destroy();
  const obj = scene.add.text(x, y, text, {
    fontFamily: 'monospace', fontSize: '8px', fontStyle: 'bold', color,
    backgroundColor: '#fffdf4', padding: { x: 3, y: 2 }, align: 'center',
    wordWrap: { width: 120 },
  }).setOrigin(0.5, 1).setDepth(DEPTH_UI + 10).setResolution(4).setScale(0.2);
  const b: Bubble = { obj, follow, dy: follow ? y - follow.y : 0 };
  bubbles.push(b);
  scene.tweens.add({ targets: obj, scale: 1, duration: 160, ease: 'Back.Out' });
  scene.time.delayedCall(ms, () => scene.tweens.add({
    targets: obj, alpha: 0, y: obj.y - 6, duration: 250, onComplete: () => obj.destroy(),
  }));
}

function updateBubbles() {
  for (let i = bubbles.length - 1; i >= 0; i--) {
    const b = bubbles[i];
    if (!b.obj.active) { bubbles.splice(i, 1); continue; }
    if (b.follow) {
      if (!b.follow.active) { b.obj.destroy(); bubbles.splice(i, 1); continue; }
      b.obj.setPosition(Math.round(b.follow.x), Math.round(b.follow.y + b.dy));
    }
  }
}

/** What an agent says when poked. Uses only the whitelisted fields already on the board. */
export function lineFor(v: AgentView, isSub: boolean): string {
  return vibeLine(v.state, v.file ?? v.repo ?? 'this', v.tool, isSub);
}

// ---------- you ----------

export class Player {
  sprite: Phaser.GameObjects.Sprite;
  private tex: string;
  private target: { x: number; y: number } | null = null;
  private onArrive: (() => void) | null = null;
  private keys: Record<string, Phaser.Input.Keyboard.Key>;
  private tag: Phaser.GameObjects.Text;
  private arrow: Phaser.GameObjects.Text;
  private hopping = false;
  private greeted = new Map<Agent, number>();
  maxY = 560;

  constructor(private scene: Phaser.Scene, x: number, y: number, private agents: () => Iterable<Agent>) {
    this.tex = ensurePerson(scene, YOU_LOOK);
    this.sprite = scene.add.sprite(x, y, this.tex, 'f0').setOrigin(0.5, 1).setDepth(y + 2);
    this.tag = scene.add.text(x, y - 26, 'you', {
      fontFamily: 'monospace', fontSize: '7px', fontStyle: 'bold', color: '#ffd23f', stroke: '#2a2433', strokeThickness: 2,
    }).setOrigin(0.5, 1).setDepth(DEPTH_UI).setResolution(4);
    this.arrow = scene.add.text(x, y - 34, '▼', {
      fontFamily: 'monospace', fontSize: '9px', color: '#ffd23f', stroke: '#2a2433', strokeThickness: 2,
    }).setOrigin(0.5, 1).setDepth(DEPTH_UI).setResolution(4);
    scene.time.delayedCall(9000, () => scene.tweens.add({ targets: this.arrow, alpha: 0, duration: 600 }));
    const kb = scene.input.keyboard!;
    this.keys = kb.addKeys('W,A,S,D,UP,DOWN,LEFT,RIGHT,SPACE') as Record<string, Phaser.Input.Keyboard.Key>;
    this.keys.SPACE.on('down', () => this.wave());
  }

  get x() { return this.sprite.x; }
  get y() { return this.sprite.y; }

  walkTo(x: number, y: number, onArrive?: () => void) {
    this.target = this.clamp(x, y);
    this.onArrive = onArrive ?? null;
  }

  /** Grass, sand, and the pier are walkable; the sea is not. */
  private clamp(x: number, y: number) {
    x = Phaser.Math.Clamp(x, 6, W - 6);
    const onPier = x > PIER_X + 2 && x < PIER_X + 20;
    y = Phaser.Math.Clamp(y, onPier ? HORIZON + 34 : SHORE + 8, this.maxY - 2);
    return { x, y };
  }

  /** Space: hop and wave; anyone close by waves back. */
  wave() {
    this.hop();
    say(this.scene, this.sprite, this.x, this.y - 30, pickOne(WAVES));
    let i = 0;
    for (const a of this.agents()) {
      if (Math.hypot(a.x - this.x, a.y - this.y) > 90) continue;
      const delay = 200 + i++ * 140;
      this.scene.time.delayedCall(delay, () => { if (a.mode !== 'gone') { a.hop(); say(this.scene, a.sprite, a.x, a.y - 30, pickOne(GREETINGS)); } });
    }
  }

  hop() {
    if (this.hopping) return;
    this.hopping = true;
    const y0 = this.sprite.y;
    this.scene.tweens.add({
      targets: this.sprite, y: y0 - 7, duration: 130, yoyo: true, ease: 'Quad.Out',
      onComplete: () => { this.sprite.y = y0; this.hopping = false; },
    });
  }

  /** Returns true while the player is moving (the camera follows). */
  update(time: number, delta: number): boolean {
    const k = this.keys, s = this.sprite;
    let dx = (k.D.isDown || k.RIGHT.isDown ? 1 : 0) - (k.A.isDown || k.LEFT.isDown ? 1 : 0);
    let dy = (k.S.isDown || k.DOWN.isDown ? 1 : 0) - (k.W.isDown || k.UP.isDown ? 1 : 0);
    if (dx || dy) { this.target = null; this.onArrive = null; }
    else if (this.target) {
      const tx = this.target.x - s.x, ty = this.target.y - s.y, d = Math.hypot(tx, ty);
      if (d < 2) {
        this.target = null;
        const cb = this.onArrive; this.onArrive = null; cb?.();
      } else { dx = tx / d; dy = ty / d; }
    }
    const moving = !!(dx || dy);
    if (moving && !this.hopping) {
      const len = Math.hypot(dx, dy), step = (SPEED * delta) / 1000;
      const p = this.clamp(s.x + (dx / len) * step, s.y + (dy / len) * step);
      if (this.target && p.x === s.x && p.y === s.y) this.target = null; // blocked by the edge
      s.setPosition(p.x, p.y);
      if (Math.abs(dx) > Math.abs(dy)) { s.setFlipX(dx < 0); s.play(`${this.tex}_side`, true); }
      else { s.setFlipX(false); s.play(dy > 0 ? `${this.tex}_down` : `${this.tex}_up`, true); }
    } else if (s.anims.isPlaying) { s.stop(); s.setFrame('f0'); s.setFlipX(false); }
    s.setDepth(s.y + 2);
    this.tag.setPosition(Math.round(s.x), Math.round(s.y - 25));
    this.arrow.setPosition(Math.round(s.x), Math.round(s.y - 33 + Math.sin(time / 200) * 2));

    // Agents say hi when you walk up to them.
    if (moving) {
      for (const a of this.agents()) {
        if (a.mode === 'gone' || Math.hypot(a.x - s.x, a.y - s.y) > 26) continue;
        if ((this.greeted.get(a) ?? 0) > time) continue;
        this.greeted.set(a, time + 12000);
        say(this.scene, a.sprite, a.x, a.y - 30, Math.random() < 0.5 ? pickOne(GREETINGS) : lineFor(a.view, a.isSub));
      }
    }
    updateBubbles();
    return moving;
  }
}

// ---------- scenery reactions ----------

export function splash(scene: Phaser.Scene, x: number, y: number, fish: boolean, depth = -60) {
  const g = scene.add.graphics().setDepth(depth);
  const t = { p: 0 };
  scene.tweens.add({
    targets: t, p: 1, duration: 900,
    onUpdate: () => {
      g.clear();
      for (const o of [0, 0.3]) {
        const q = Math.min(1, Math.max(0, t.p - o) / (1 - o));
        if (q > 0) g.lineStyle(1, 0xffffff, 1 - q).strokeEllipse(x, y, 6 + q * 30, 2 + q * 10);
      }
    },
    onComplete: () => g.destroy(),
  });
  for (let i = 0; i < 6; i++) {
    const d = scene.add.rectangle(x, y, 1, 1, 0xe6f7ff).setDepth(depth + 1);
    const ang = -Math.PI / 2 + (Math.random() - 0.5) * 1.6;
    scene.tweens.add({
      targets: d, x: x + Math.cos(ang) * 10, duration: 450,
      onUpdate: (tw) => { const p = tw.progress; d.y = y + Math.sin(ang) * 14 * Math.sin(p * Math.PI); },
      onComplete: () => d.destroy(),
    });
  }
  if (fish) {
    const f = scene.add.graphics().setDepth(depth + 2);
    f.fillStyle(0xff9a3c).fillRect(-3, -1, 5, 3).fillStyle(0xffc27a).fillRect(2, 0, 2, 1).fillStyle(0xff9a3c).fillRect(-5, -2, 2, 5);
    f.setPosition(x - 12, y);
    scene.tweens.add({
      targets: f, x: x + 12, duration: 700,
      onUpdate: (tw) => { const p = tw.progress; f.y = y - Math.sin(p * Math.PI) * 22; f.rotation = (p - 0.5) * 2.2; },
      onComplete: () => { f.destroy(); splash(scene, x + 12, y, false, depth); },
    });
  }
}

export function shake(scene: Phaser.Scene, obj: Phaser.GameObjects.Image, kind: string) {
  if (scene.tweens.isTweening(obj)) return;
  if (kind === 'rock') {
    scene.tweens.add({ targets: obj, y: obj.y - 5, duration: 110, yoyo: true, ease: 'Quad.Out' });
    say(scene, null, obj.x, obj.y - 12, pickOne(['bonk', 'it\'s a rock.', '*rock noises*']), 1100);
    return;
  }
  scene.tweens.add({ targets: obj, angle: { from: -7, to: 7 }, duration: 70, yoyo: true, repeat: 3, onComplete: () => obj.setAngle(0) });
  const colors = kind.startsWith('flowers') ? [0xff8fb1, 0xffe066, 0xffffff, 0xb08cff] : [0x4caf50, 0x7fc75a, 0x3d8f5a];
  const n = kind === 'pine' ? 7 : 5;
  for (let i = 0; i < n; i++) {
    const leaf = scene.add.rectangle(obj.x + (Math.random() - 0.5) * obj.width, obj.y - obj.height * (0.4 + Math.random() * 0.5), 2, 2, pickOne(colors)).setDepth(obj.depth + 1);
    scene.tweens.add({
      targets: leaf, y: obj.y + 2 + Math.random() * 6, x: leaf.x + (Math.random() - 0.5) * 24, angle: 360,
      alpha: { from: 1, to: 0 }, duration: 900 + Math.random() * 700, ease: 'Sine.In', onComplete: () => leaf.destroy(),
    });
  }
  if (kind === 'pine' && Math.random() < 0.5) {
    // a startled bird
    const b = scene.add.sprite(obj.x, obj.y - obj.height + 4, 'gull0').play('gull_flap').setDepth(DEPTH_UI - 5).setScale(0.8);
    const dir = Math.random() < 0.5 ? -1 : 1;
    scene.tweens.add({ targets: b, x: b.x + dir * 260, y: b.y - 180, duration: 2600, ease: 'Sine.In', onComplete: () => b.destroy() });
  }
}

export function shootingStar(scene: Phaser.Scene, x: number, y: number) {
  const g = scene.add.graphics().setDepth(-94);
  const t = { p: 0 };
  scene.tweens.add({
    targets: t, p: 1, duration: 700, ease: 'Quad.In',
    onUpdate: () => {
      g.clear();
      const hx = x + t.p * 140, hy = y + t.p * 50;
      for (let i = 0; i < 12; i++) g.fillStyle(0xffffff, (1 - i / 12) * (1 - t.p * 0.6)).fillRect(Math.round(hx - i * 3), Math.round(hy - i * 1.1), 2, 1);
    },
    onComplete: () => g.destroy(),
  });
}

export function flyGull(scene: Phaser.Scene, x: number, y: number) {
  const b = scene.add.sprite(x, y, 'gull0').play('gull_flap').setDepth(-94);
  const dir = Math.random() < 0.5 ? -1 : 1;
  b.setFlipX(dir < 0);
  scene.tweens.add({ targets: b, x: x + dir * 500, y: y - 40 + Math.random() * 30, duration: 5000, onComplete: () => b.destroy() });
}

export function sparkleBurst(scene: Phaser.Scene, x: number, y: number, color = 0xfff3b0) {
  const glow = scene.add.image(x, y, 'glow').setDepth(DEPTH_UI - 10).setBlendMode(Phaser.BlendModes.ADD).setTint(color).setScale(0.3);
  scene.tweens.add({ targets: glow, scale: 2.4, alpha: { from: 1, to: 0 }, duration: 700, onComplete: () => glow.destroy() });
}


// ---------- token flair ----------

const BURN_QUIPS = ['GPU go brrr', 'sorry Anthropic 😭', 'budget? never heard of her', "we're so back 🔥", 'tokens? spent. regrets? none', "that's a lot of tokens ngl"];

/** Floating "+12k 🔥" over whoever just burnt tokens. */
export function burnFloater(scene: Phaser.Scene, sprite: Phaser.GameObjects.Sprite, tokens: number) {
  const big = tokens >= 200_000;
  const t = scene.add.text(sprite.x + 4, sprite.y - 30, `+${fmtTokens(tokens)} 🔥`, {
    fontFamily: 'monospace', fontSize: big ? '10px' : '8px', fontStyle: 'bold',
    color: big ? '#ff6b3d' : '#ffb347', stroke: '#2a1408', strokeThickness: 2,
  }).setOrigin(0.5, 1).setDepth(DEPTH_UI + 8).setResolution(4);
  scene.tweens.add({ targets: t, y: t.y - 26, alpha: { from: 1, to: 0 }, duration: 1800, ease: 'Sine.Out', onComplete: () => t.destroy() });
  if (big && Math.random() < 0.35) scene.time.delayedCall(400, () => { if (sprite.active) say(scene, sprite, sprite.x, sprite.y - 30, pickOne(BURN_QUIPS), 2000); });
}

/** 11x8 pixel crown. */
export function crownTexture(scene: Phaser.Scene) {
  if (scene.textures.exists('crown')) return;
  const tex = scene.textures.createCanvas('crown', 11, 8)!;
  const c = tex.getContext();
  const r = (x: number, y: number, w: number, h: number, col: string) => { c.fillStyle = col; c.fillRect(x, y, w, h); };
  r(0, 1, 1, 1, '#ffe27a'); r(5, 0, 1, 1, '#ffe27a'); r(10, 1, 1, 1, '#ffe27a');
  r(0, 2, 2, 3, '#ffc93c'); r(4, 1, 3, 4, '#ffc93c'); r(9, 2, 2, 3, '#ffc93c'); r(2, 3, 2, 2, '#ffc93c'); r(7, 3, 2, 2, '#ffc93c');
  r(0, 5, 11, 3, '#e8a317'); r(0, 7, 11, 1, '#a8700c');
  r(2, 5, 1, 1, '#ff4d6d'); r(5, 5, 1, 1, '#4dd2ff'); r(8, 5, 1, 1, '#7dff8a');
  tex.refresh();
}
