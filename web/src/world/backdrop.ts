// Sky, day/night, mountains, sea, beach, grass and ambient life.
import Phaser from 'phaser';
import { canvasTexture, hexNum, lerpColor, rect, rng } from '../art/pixels';
import { pierTexture } from '../art/props';
import { GROUND, HORIZON, PIER_X, SHORE, W, CORRIDOR_X } from './layout';

export const DEPTH_OVERLAY = 2000;

type Key = { h: number; top: string; bot: string; tint: string; a: number; night: number };
const KEYS: Key[] = [
  { h: 0, top: '#070b1f', bot: '#1a2150', tint: '#0a1030', a: 0.5, night: 1 },
  { h: 5, top: '#070b1f', bot: '#1a2150', tint: '#0a1030', a: 0.5, night: 1 },
  { h: 6.5, top: '#3b4a8a', bot: '#f2a07b', tint: '#ff9a6a', a: 0.14, night: 0.35 },
  { h: 8, top: '#3d8fe0', bot: '#b4e2ff', tint: '#ffffff', a: 0, night: 0 },
  { h: 17, top: '#3d8fe0', bot: '#b4e2ff', tint: '#ffffff', a: 0, night: 0 },
  { h: 18.5, top: '#4a6fc0', bot: '#ffc48a', tint: '#ff9040', a: 0.13, night: 0.15 },
  { h: 19.7, top: '#2a2f6e', bot: '#e07a8a', tint: '#40306a', a: 0.3, night: 0.55 },
  { h: 21, top: '#070b1f', bot: '#1a2150', tint: '#0a1030', a: 0.5, night: 1 },
  { h: 24, top: '#070b1f', bot: '#1a2150', tint: '#0a1030', a: 0.5, night: 1 },
];

function sample(hour: number) {
  let i = 0;
  while (i < KEYS.length - 2 && KEYS[i + 1].h <= hour) i++;
  const a = KEYS[i], b = KEYS[i + 1];
  const t = (hour - a.h) / (b.h - a.h || 1);
  return {
    top: lerpColor(a.top, b.top, t), bot: lerpColor(a.bot, b.bot, t),
    tint: lerpColor(a.tint, b.tint, t), a: a.a + (b.a - a.a) * t, night: a.night + (b.night - a.night) * t,
  };
}

function mountains(ctx: CanvasRenderingContext2D) {
  const H = 120; // canvas height; bottom row sits at HORIZON
  const layers = [
    { seed: 1, base: 70, amp: 55, color: '#a9bcd6', snow: '#f4f8ff', snowLine: 40, freq: 1 },
    { seed: 2, base: 82, amp: 50, color: '#7b93b8', snow: '#eef3fb', snowLine: 52, freq: 1.4 },
    { seed: 3, base: 100, amp: 18, color: '#4f7a72', snow: '', snowLine: 0, freq: 2.6 },
  ];
  for (const L of layers) {
    const r = rng(L.seed);
    const ph = [r() * 10, r() * 10, r() * 10];
    for (let x = 0; x < W; x++) {
      const n = Math.sin(x / (90 / L.freq) + ph[0]) * 0.5 + Math.sin(x / (37 / L.freq) + ph[1]) * 0.3 + Math.sin(x / (13 / L.freq) + ph[2]) * 0.12;
      const top = Math.round(L.base - (n * 0.5 + 0.5) * L.amp);
      rect(ctx, x, top, 1, H - top, L.color);
      // light side shading
      if (Math.sin(x / (37 / L.freq) + ph[1] + 0.6) > 0.3) rect(ctx, x, top, 1, Math.min(6, H - top), 'rgba(255,255,255,0.12)');
      if (L.snow && top < L.snowLine) {
        const depth = Math.round((L.snowLine - top) * 0.6 + ((x * 7) % 3));
        rect(ctx, x, top, 1, depth, L.snow);
      }
      if (!L.snow && x % 9 === 0 && r() < 0.6) { // little pines on the hills
        rect(ctx, x, top - 4, 1, 4, '#2c5a46'); rect(ctx, x - 1, top - 2, 3, 2, '#2c5a46');
      }
    }
  }
}

export class Backdrop {
  night = 0;
  private sky!: Phaser.GameObjects.Image;
  private stars!: Phaser.GameObjects.Graphics;
  private sun!: Phaser.GameObjects.Arc;
  private sunGlow!: Phaser.GameObjects.Image;
  private moon!: Phaser.GameObjects.Arc;
  private clouds: Phaser.GameObjects.Image[] = [];
  private waves: Phaser.GameObjects.TileSprite[] = [];
  private sparkle!: Phaser.GameObjects.Graphics;
  private foam!: Phaser.GameObjects.Graphics;
  private grass!: Phaser.GameObjects.TileSprite;
  private path!: Phaser.GameObjects.TileSprite;
  private overlay!: Phaser.GameObjects.Rectangle;
  boat!: Phaser.GameObjects.Image;
  private boatBoost = 0;
  private gulls: Phaser.GameObjects.Sprite[] = [];
  private beam!: Phaser.GameObjects.Graphics;
  private fireflies!: Phaser.GameObjects.Graphics;
  private lastSkyMinute = -1;
  private starPts: { x: number; y: number; p: number }[] = [];

  constructor(private scene: Phaser.Scene, private hourOverride: number | null) {}

  /** Clicked the boat: toot and speed off for a bit. */
  tootBoat() { this.boatBoost = 0.06; }

  hour() {
    if (this.hourOverride !== null) return this.hourOverride;
    const d = new Date();
    return d.getHours() + d.getMinutes() / 60;
  }

  build(worldH: number) {
    const s = this.scene;
    this.sky = s.add.image(0, 0, '__WHITE').setOrigin(0).setDepth(-100);
    this.paintSky();
    this.stars = s.add.graphics().setDepth(-99);
    const r = rng(42);
    for (let i = 0; i < 90; i++) this.starPts.push({ x: Math.floor(r() * W), y: Math.floor(r() * (HORIZON - 30)), p: r() * 6 });
    this.sunGlow = s.add.image(0, 0, 'glow').setDepth(-98).setBlendMode(Phaser.BlendModes.ADD).setScale(1.6);
    this.sun = s.add.circle(0, 0, 9, 0xfff1b8).setDepth(-97);
    this.moon = s.add.circle(0, 0, 7, 0xe8ecff).setDepth(-97);
    for (let i = 0; i < 5; i++) {
      this.clouds.push(s.add.image(Math.random() * W, 14 + i * 13 + Math.random() * 10, `cloud${i % 3}`).setDepth(-96).setAlpha(0.95).setScale(1 + (i % 2) * 0.5));
    }

    canvasTexture(s, 'mountains', W, 120, mountains);
    s.add.image(0, HORIZON - 120 + 6, 'mountains').setOrigin(0).setDepth(-90);

    // sea
    canvasTexture(s, 'sea', W, SHORE - HORIZON, (ctx) => {
      const g = ctx.createLinearGradient(0, 0, 0, SHORE - HORIZON);
      g.addColorStop(0, '#7cc0e6'); g.addColorStop(0.15, '#3a86c4'); g.addColorStop(0.7, '#2f7dbb'); g.addColorStop(1, '#43b9c9');
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, SHORE - HORIZON);
      rect(ctx, 0, 0, W, 1, '#cfe9f7');
    });
    s.add.image(0, HORIZON, 'sea').setOrigin(0).setDepth(-80);
    this.waves.push(s.add.tileSprite(0, HORIZON + 6, W, SHORE - HORIZON - 6, 'waves0').setOrigin(0).setDepth(-79).setAlpha(0.7));
    this.waves.push(s.add.tileSprite(0, HORIZON + 12, W, SHORE - HORIZON - 12, 'waves1').setOrigin(0).setDepth(-79).setAlpha(0.6));
    this.sparkle = s.add.graphics().setDepth(-78);

    this.boat = s.add.image(-40, HORIZON + 22, 'boat').setOrigin(0.5, 1).setDepth(-77);
    s.add.image(880, SHORE - 4, 'lighthouse').setOrigin(0.5, 1).setDepth(-76);
    this.beam = s.add.graphics().setDepth(DEPTH_OVERLAY + 5).setBlendMode(Phaser.BlendModes.ADD);
    for (let i = 0; i < 3; i++) {
      this.gulls.push(s.add.sprite(Math.random() * W, 30 + Math.random() * 60, 'gull0').play('gull_flap').setDepth(-95));
    }

    // beach
    s.add.tileSprite(0, SHORE, W, GROUND - SHORE, 'sand').setOrigin(0).setDepth(-70);
    s.add.rectangle(0, SHORE, W, 4, 0xcbb47c).setOrigin(0).setDepth(-69); // wet sand
    this.foam = s.add.graphics().setDepth(-68);

    // pier from the sea to the corridor
    const pierTop = HORIZON + 24;
    pierTexture(s, 'pier', GROUND + 4 - pierTop);
    s.add.image(PIER_X, pierTop, 'pier').setOrigin(0).setDepth(-66);
    s.add.rectangle(PIER_X - 1, pierTop - 1, 24, 2, 0x5a3a20).setOrigin(0).setDepth(-65);
    for (const py of [pierTop + 10, pierTop + 30]) { // posts in the water
      s.add.rectangle(PIER_X - 2, py, 3, 6, 0x4a2e18).setOrigin(0).setDepth(-65);
      s.add.rectangle(PIER_X + 21, py, 3, 6, 0x4a2e18).setOrigin(0).setDepth(-65);
    }

    // grass + path
    this.grass = s.add.tileSprite(0, GROUND, W, worldH - GROUND, 'grass').setOrigin(0).setDepth(-60);
    s.add.rectangle(0, GROUND, W, 2, 0x4b9442).setOrigin(0).setDepth(-59);
    this.path = s.add.tileSprite(CORRIDOR_X - 10, GROUND, 20, worldH - GROUND, 'sand').setOrigin(0).setDepth(-58).setTint(0xe6d2a4);

    // palms along the beach
    for (const [x, y] of [[40, 244], [190, 242], [395, 245], [560, 243], [650, 246], [790, 244]] as const) {
      s.add.image(x, y, 'palm').setOrigin(0.5, 1).setDepth(y);
    }

    this.fireflies = s.add.graphics().setDepth(DEPTH_OVERLAY + 6).setBlendMode(Phaser.BlendModes.ADD);
    this.overlay = s.add.rectangle(0, 0, W, worldH, 0x0a1030, 0).setOrigin(0).setDepth(DEPTH_OVERLAY);
  }

  setWorldHeight(h: number) {
    this.grass.height = h - GROUND;
    this.path.height = h - GROUND;
    this.overlay.height = h;
  }

  private paintSky() {
    const c = sample(this.hour());
    canvasTexture(this.scene, 'sky', W, HORIZON, (ctx) => {
      const g = ctx.createLinearGradient(0, 0, 0, HORIZON);
      g.addColorStop(0, c.top); g.addColorStop(1, c.bot);
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, HORIZON);
    });
    this.sky.setTexture('sky');
    this.overlay?.setFillStyle(hexNum(c.tint), c.a);
    this.night = c.night;
  }

  update(time: number, delta: number) {
    const minute = Math.floor(this.hour() * 60);
    if (minute !== this.lastSkyMinute) { this.lastSkyMinute = minute; this.paintSky(); }
    const hour = this.hour();
    const night = this.night;

    // sun & moon arcs
    const sunT = (hour - 6) / 14; // 6:00..20:00
    this.sun.setVisible(sunT > -0.05 && sunT < 1.05);
    this.sun.setPosition(80 + sunT * (W - 160), 120 - Math.sin(Math.max(0, Math.min(1, sunT)) * Math.PI) * 100);
    this.sun.setFillStyle(sunT < 0.15 || sunT > 0.85 ? 0xffb066 : 0xfff1b8);
    this.sunGlow.setPosition(this.sun.x, this.sun.y).setVisible(this.sun.visible).setAlpha(0.6).setTint(sunT < 0.15 || sunT > 0.85 ? 0xff9a50 : 0xfff6d0);
    const moonT = ((hour + 24 - 19) % 24) / 11; // 19:00..06:00
    this.moon.setVisible(moonT >= 0 && moonT <= 1 && night > 0.3);
    this.moon.setPosition(W - 80 - moonT * (W - 160), 110 - Math.sin(moonT * Math.PI) * 85);

    // stars
    this.stars.clear();
    if (night > 0.2) {
      for (const st of this.starPts) {
        const tw = 0.5 + 0.5 * Math.sin(time / 700 + st.p);
        this.stars.fillStyle(0xffffff, night * tw).fillRect(st.x, st.y, 1, 1);
      }
    }

    for (const c of this.clouds) {
      c.x += (delta / 1000) * (4 + c.scale * 2);
      if (c.x > W + 60) c.x = -80;
      c.setAlpha(0.95 - night * 0.82);
    }
    this.waves[0].tilePositionX += delta * 0.006;
    this.waves[1].tilePositionX -= delta * 0.004;
    this.waves[0].tilePositionY = Math.sin(time / 1600) * 2;

    // sparkles on the water
    if (Math.floor(time / 160) !== Math.floor((time - delta) / 160)) {
      this.sparkle.clear();
      for (let i = 0; i < 14; i++) {
        this.sparkle.fillStyle(night > 0.5 ? 0xc8d4ff : 0xffffff, 0.8).fillRect(Math.floor(Math.random() * W), HORIZON + 4 + Math.floor(Math.random() * (SHORE - HORIZON - 8)), Math.random() < 0.3 ? 2 : 1, 1);
      }
    }

    // shore foam
    this.foam.clear();
    for (let x = 0; x < W; x += 2) {
      const y = SHORE + 1 + Math.sin(x / 23 + time / 900) * 1.5 + Math.sin(x / 7 - time / 600) * 0.7;
      this.foam.fillStyle(0xffffff, 0.85).fillRect(x, Math.round(y), 2, 1);
    }

    // boat drifts across, bobbing
    this.boatBoost = Math.max(0, this.boatBoost - delta * 0.00004);
    this.boat.x += delta * (0.008 + this.boatBoost);
    if (this.boat.x > W + 40) this.boat.x = -40;
    this.boat.y = HORIZON + 24 + Math.sin(time / 700) * 1;
    this.boat.angle = Math.sin(time / 900) * 3;

    for (const g of this.gulls) {
      g.x += delta * 0.02;
      g.y += Math.sin(time / 800 + g.x / 50) * 0.05;
      if (g.x > W + 10) { g.x = -10; g.y = 25 + Math.random() * 70; }
      g.setAlpha(1 - night * 0.8);
    }

    // lighthouse beam at night
    this.beam.clear();
    if (night > 0.3) {
      // A rotating lamp seen from the side: the beam sweeps left/right and
      // shortens as it turns toward or away from us (flash when facing us).
      const a = time / 1400;
      const lx = 880, ly = SHORE - 4 - 54;
      const c = Math.cos(a), facing = Math.sin(a) > 0;
      const len = 300 * Math.abs(c);
      const half = 3 + Math.abs(c) * 9;
      this.beam.fillStyle(0xfff3b0, 0.2 * night);
      if (len > 8) this.beam.fillTriangle(lx, ly, lx + Math.sign(c) * len, ly - half, lx + Math.sign(c) * len, ly + half);
      const flash = facing ? Math.max(0, 1 - Math.abs(c) * 3) : 0;
      this.beam.fillStyle(0xfff3b0, (0.7 + flash * 0.3) * night).fillRect(lx - 3, ly - 2, 6, 4);
      if (flash > 0) this.beam.fillStyle(0xfff3b0, flash * 0.35 * night).fillCircle(lx, ly, 10 + flash * 8);
    }

    // fireflies at night
    this.fireflies.clear();
    if (night > 0.5) {
      for (let i = 0; i < 16; i++) {
        const x = (i * 131 + Math.sin(time / 1500 + i) * 30 + 960) % 960;
        const y = GROUND + 10 + ((i * 73) % 300) + Math.cos(time / 1100 + i * 2) * 8;
        const on = Math.sin(time / 400 + i * 1.7) > 0.2;
        if (on) this.fireflies.fillStyle(0xd8ff7a, 0.9 * night).fillRect(Math.round(x), Math.round(y), 1, 1);
      }
    }
  }
}
