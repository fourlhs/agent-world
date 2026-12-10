// Live PC screens: each monitor/console shows what its agent is doing.
import Phaser from 'phaser';
import type { State } from '../types';

export type ScreenState = State | 'off';

const CODE = [0xff79c6, 0x8be9fd, 0xf1fa8c, 0x50fa7b, 0xbd93f9, 0xffb86c];

export class Screen {
  g: Phaser.GameObjects.Graphics;
  glow: Phaser.GameObjects.Image;
  state: ScreenState = 'off';
  private seed = Math.random() * 1000;
  private last = -1;

  constructor(scene: Phaser.Scene, public x: number, public y: number, public w: number, public h: number, depth: number) {
    this.g = scene.add.graphics().setDepth(depth);
    this.glow = scene.add.image(x + w / 2, y + h / 2, 'glow').setDepth(depth - 1).setBlendMode(Phaser.BlendModes.ADD).setAlpha(0).setScale(0.6);
    this.draw(0);
  }

  set(state: ScreenState) {
    if (state !== this.state) { this.state = state; this.last = -1; }
  }

  /** night: 0..1, how dark it is (screens glow more at night). */
  update(time: number, night: number) {
    const tick = Math.floor(time / 140);
    if (tick !== this.last) { this.last = tick; this.draw(tick); }
    const on = this.state !== 'off' && this.state !== 'idle';
    const tint = this.state === 'waiting' ? (tick % 4 < 2 ? 0xff3030 : 0x661010) : this.state === 'terminal' ? 0x50ff90 : this.state === 'reading' ? 0xffffff : 0x8ab4ff;
    this.glow.setTint(tint).setAlpha(on ? 0.15 + night * 0.55 : 0);
  }

  private draw(t: number) {
    const { g, x, y, w, h } = this;
    g.clear();
    const s = this.seed;
    switch (this.state) {
      case 'off':
        g.fillStyle(0x0d0f14).fillRect(x, y, w, h);
        g.fillStyle(0x1a1d26).fillRect(x, y, w, 1);
        break;
      case 'idle': { // screensaver: a drifting star
        g.fillStyle(0x0b0e1a).fillRect(x, y, w, h);
        const px = Math.floor((Math.sin((t + s) / 9) * 0.5 + 0.5) * (w - 1)), py = Math.floor((Math.cos((t + s) / 13) * 0.5 + 0.5) * (h - 1));
        g.fillStyle(0x6c7bd9).fillRect(x + px, y + py, 1, 1);
        break;
      }
      case 'thinking': {
        g.fillStyle(0x1c2350).fillRect(x, y, w, h);
        for (let i = 0; i < 3; i++) g.fillStyle(i === t % 3 ? 0xffffff : 0x5864b8).fillRect(x + w / 2 - 4 + i * 3, y + h / 2 - 1, 2, 2);
        break;
      }
      case 'typing': {
        g.fillStyle(0x1e1e2e).fillRect(x, y, w, h);
        const rows = Math.floor(h / 2);
        const scroll = Math.floor(t / 10);
        for (let r = 0; r < rows; r++) {
          const line = r + scroll;
          const indent = (Math.floor(Math.abs(Math.sin(line * 7.1 + s)) * 3)) * 2;
          let len = 2 + Math.floor(Math.abs(Math.sin(line * 3.7 + s)) * (w - 4 - indent));
          if (r === rows - 1) len = Math.min(len, (t % 10) + 1); // the line being typed
          g.fillStyle(CODE[(line + Math.floor(s)) % CODE.length]).fillRect(x + 1 + indent, y + 1 + r * 2, Math.min(len, w - 2 - indent), 1);
        }
        if (t % 2) g.fillStyle(0xffffff).fillRect(x + w - 2, y + h - 2, 1, 1);
        break;
      }
      case 'reading': {
        g.fillStyle(0xeeeae0).fillRect(x, y, w, h);
        const off = t % 2;
        for (let r = 0; r < h; r += 2) {
          const len = 4 + Math.floor(Math.abs(Math.sin((r + t) * 1.3 + s)) * (w - 6));
          g.fillStyle(0x8a8f99).fillRect(x + 1, y + r + off, len, 1);
        }
        g.fillStyle(0x3a7bd5).fillRect(x + w - 2, y + ((t * 2) % h), 1, 2); // scrollbar
        break;
      }
      case 'terminal': {
        g.fillStyle(0x050807).fillRect(x, y, w, h);
        const rows = Math.floor(h / 2);
        for (let r = 0; r < rows; r++) {
          const line = r + t;
          const len = 2 + Math.floor(Math.abs(Math.sin(line * 5.3 + s)) * (w - 4));
          g.fillStyle(r === rows - 1 ? 0xb6ffcf : 0x3ddc84).fillRect(x + 1, y + 1 + r * 2, len, 1);
        }
        if (t % 2) g.fillStyle(0xb6ffcf).fillRect(x + 1, y + h - 2, 2, 1);
        break;
      }
      case 'working': {
        g.fillStyle(0x2a1f4a).fillRect(x, y, w, h);
        const a = (t % 8) / 8 * Math.PI * 2, cx = x + w / 2, cy = y + h / 2;
        g.fillStyle(0xc9b6ff).fillRect(Math.round(cx + Math.cos(a) * 3), Math.round(cy + Math.sin(a) * 2.5), 2, 2);
        g.fillStyle(0x8f7cf0).fillRect(cx - 1, cy - 1, 2, 2);
        break;
      }
      case 'waiting': {
        const on = t % 4 < 2;
        g.fillStyle(on ? 0xff2d2d : 0x5a0d0d).fillRect(x, y, w, h);
        g.fillStyle(0xffffff).fillRect(x + w / 2 - 1, y + 1, 2, h - 4).fillRect(x + w / 2 - 1, y + h - 2, 2, 1);
        break;
      }
    }
  }

  destroy() { this.g.destroy(); this.glow.destroy(); }
}
