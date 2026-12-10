// One little human on the map (a session or a subagent).
import Phaser from 'phaser';
import { ensurePerson, lookFor, type Look } from '../art/people';
import type { AgentView, State } from '../types';
import type { Screen } from './screens';

export const DEPTH_UI = 3000;
const SPEED = 46; // px / s

type Mode = 'walking' | 'seated' | 'standing' | 'gone';
type Pose = 'seated' | 'standing';

export class Agent {
  sprite: Phaser.GameObjects.Sprite;
  look: Look;
  tex: string;
  view: AgentView;
  user: string;
  isSub: boolean;
  mode: Mode = 'standing';
  screen: Screen | null = null;
  departing = false;

  private path: { x: number; y: number }[] = [];
  private onArrive: (() => void) | null = null;
  private arrivePose: Pose = 'standing';
  private bubble: Phaser.GameObjects.Sprite;
  private alertImg: Phaser.GameObjects.Image;
  private ring: Phaser.GameObjects.Graphics;
  private nextZ = 0;
  private shownState: State | null = null;
  private shownMode: Mode | null = null;

  constructor(private scene: Phaser.Scene, view: AgentView, user: string, isSub: boolean, x: number, y: number) {
    this.view = view;
    this.user = user;
    this.isSub = isSub;
    this.look = lookFor(view.key, view.agent, isSub);
    this.tex = ensurePerson(scene, this.look);
    this.sprite = scene.add.sprite(x, y, this.tex, 'f0').setOrigin(0.5, 1).setDepth(y);
    this.sprite.setInteractive({ useHandCursor: true });
    this.sprite.setData('agent', this);
    this.bubble = scene.add.sprite(x, y - 26, 'icon_typing').setOrigin(0.5, 1).setDepth(DEPTH_UI).setVisible(false);
    this.alertImg = scene.add.image(x, y - 26, 'alert').setOrigin(0.5, 1).setDepth(DEPTH_UI + 2).setVisible(false);
    this.ring = scene.add.graphics().setDepth(DEPTH_UI + 1);
  }

  get x() { return this.sprite.x; }
  get y() { return this.sprite.y; }

  setView(v: AgentView) {
    this.view = v;
    this.refresh();
  }

  walk(points: { x: number; y: number }[], pose: Pose, onArrive?: () => void) {
    this.path = points.slice();
    this.arrivePose = pose;
    this.onArrive = onArrive ?? null;
    this.mode = this.path.length ? 'walking' : pose;
    if (!this.path.length) onArrive?.();
    this.refresh();
  }

  placeAt(x: number, y: number, pose: Pose) {
    this.sprite.setPosition(x, y).setDepth(y);
    this.path = [];
    this.mode = pose;
    this.refresh();
  }

  private hopping = false;
  /** A little jump (when clicked or waved at). Not while walking. */
  hop() {
    if (this.hopping || this.mode === 'walking' || this.mode === 'gone') return;
    this.hopping = true;
    const y0 = this.sprite.y;
    this.scene.tweens.add({
      targets: this.sprite, y: y0 - 6, duration: 120, yoyo: true, repeat: 1, ease: 'Quad.Out',
      onComplete: () => { if (this.mode !== 'walking') this.sprite.y = y0; this.hopping = false; },
    });
  }

  poof(fadeOnly = false) {
    this.mode = 'gone';
    if (this.screen) { this.screen.set('off'); this.screen = null; }
    this.bubble.destroy(); this.alertImg.destroy(); this.ring.destroy();
    if (!fadeOnly) {
      const p = this.scene.add.image(this.x, this.y - 10, 'poof').setDepth(DEPTH_UI);
      this.scene.tweens.add({ targets: p, scale: 2, alpha: 0, duration: 450, onComplete: () => p.destroy() });
    }
    this.scene.tweens.add({ targets: this.sprite, alpha: 0, scaleY: fadeOnly ? 1 : 0.2, duration: fadeOnly ? 600 : 250, onComplete: () => this.sprite.destroy() });
  }

  /** Pick animation + bubble for current mode/state. */
  private refresh() {
    if (this.mode === 'gone') return;
    const st = this.view.state;
    if (this.screen) this.screen.set(this.mode === 'walking' ? 'off' : st);
    if (st === this.shownState && this.mode === this.shownMode) return;
    this.shownState = st;
    this.shownMode = this.mode;
    const s = this.sprite, k = this.tex;

    if (this.mode === 'seated') {
      s.setFlipX(false);
      if (st === 'typing' || st === 'terminal') s.play(`${k}_type`, true);
      else if (st === 'reading' || st === 'working') s.play(`${k}_typeslow`, true);
      else { s.stop(); s.setFrame(st === 'idle' ? 'sleep' : 'sit'); }
    } else if (this.mode === 'standing') {
      s.setFlipX(false);
      if (st === 'typing' || st === 'terminal' || st === 'reading' || st === 'working') s.play(`${k}_stand`, true);
      else { s.stop(); s.setFrame('b0'); }
    }

    // bubble
    this.bubble.stop();
    if (st === 'thinking') { this.bubble.setVisible(true).play('think'); }
    else if (st === 'typing' || st === 'reading' || st === 'terminal' || st === 'working') { this.bubble.setVisible(true).setTexture(`icon_${st}`); }
    else this.bubble.setVisible(false);
    this.alertImg.setVisible(st === 'waiting');
    if (st !== 'waiting') this.ring.clear();
  }

  update(time: number, delta: number) {
    if (this.mode === 'gone') return;
    const s = this.sprite;

    if (this.mode === 'walking' && this.path.length) {
      const target = this.path[0];
      const dx = target.x - s.x, dy = target.y - s.y;
      const dist = Math.hypot(dx, dy);
      const step = (SPEED * delta) / 1000;
      if (Math.abs(dx) > Math.abs(dy)) { s.setFlipX(dx < 0); s.play(`${this.tex}_side`, true); }
      else { s.setFlipX(false); s.play(dy > 0 ? `${this.tex}_down` : `${this.tex}_up`, true); }
      if (dist <= step) {
        s.setPosition(target.x, target.y);
        this.path.shift();
        if (!this.path.length) {
          this.mode = this.arrivePose;
          s.stop();
          const cb = this.onArrive; this.onArrive = null;
          cb?.();
          this.refresh();
        }
      } else {
        s.setPosition(s.x + (dx / dist) * step, s.y + (dy / dist) * step);
      }
      s.setDepth(s.y + (this.mode === 'seated' ? 0 : 2));
    }

    // Bubbles follow the head.
    const headY = s.y - (this.mode === 'seated' ? 25 : 26);
    const bob = Math.sin(time / 300) * 1;
    this.bubble.setPosition(Math.round(s.x + 6), Math.round(headY + bob));

    const st = this.view.state;
    if (st === 'waiting') {
      // VERY visible: bouncing red "!" + expanding rings.
      const b = Math.abs(Math.sin(time / 180)) * 5;
      this.alertImg.setPosition(Math.round(s.x), Math.round(headY - 2 - b)).setScale(1 + 0.08 * Math.sin(time / 90));
      const ph = (time % 1000) / 1000;
      this.ring.clear();
      for (const p of [ph, (ph + 0.5) % 1]) {
        this.ring.lineStyle(2, 0xff3b3b, 1 - p);
        this.ring.strokeEllipse(s.x, s.y - 2, 18 + p * 40, 7 + p * 16);
      }
    }
    if (st === 'idle' && time > this.nextZ) {
      this.nextZ = time + 1100;
      const z = this.scene.add.text(s.x + 4, headY + 4, 'z', { fontFamily: 'monospace', fontSize: '9px', fontStyle: 'bold', color: '#e8f0ff', stroke: '#2a2433', strokeThickness: 2 })
        .setDepth(DEPTH_UI).setResolution(3);
      this.scene.tweens.add({ targets: z, x: z.x + 10, y: z.y - 18, alpha: 0, scale: 1.6, duration: 2000, onComplete: () => z.destroy() });
    }
  }
}
