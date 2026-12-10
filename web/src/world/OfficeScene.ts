// The office: builds the world, then reconciles relay snapshots into little humans.
import Phaser from 'phaser';
import { makeProps, deskTexture, signTexture, hutTexture, awningTexture } from '../art/props';
import { hash, rng } from '../art/pixels';
import type { AgentView, Burn, Snapshot } from '../types';
import { Agent, DEPTH_UI } from './agent';
import { Backdrop, DEPTH_OVERLAY } from './backdrop';
import { Screen } from './screens';
import { Player, say, lineFor, splash, shake, shootingStar, flyGull, sparkleBurst, burnFloater, crownTexture } from './fun';
import { fmtTokens, tierFor } from '../genz';
import {
  ENTRY, GROUND, HORIZON, SHORE, POD_H, POD_W, SEATS_PER_POD, W, VIEW_H, WS_ROWS, WS_SLOTS, WS_SLOT_X, WS_W, WS_X, WS_Y,
  overflowSpot, podOrigin, route, seatSpot, slotSpot, workshopFloorSpot, worldHeight, type Spot,
} from './layout';

const RUG_COLORS = [0x7aa6c2, 0xc9a26b, 0xb07aa1, 0x7fb08a, 0xd08a7a, 0x8a8fd0, 0xc2c27a, 0x6fb7b0, 0xb5937a];

interface Pod {
  user: string;
  index: number;
  screens: Screen[];
  seats: (string | null)[]; // agent key per seat
  objects: Phaser.GameObjects.GameObject[];
}

export interface SceneHooks {
  onHover(agent: Agent | null, ev?: PointerEvent): void;
  onOpenStats(): void;
}

export class OfficeScene extends Phaser.Scene {
  private backdrop!: Backdrop;
  private pods = new Map<string, Pod>();
  private podOrder: string[] = [];
  private agents = new Map<string, Agent>();
  private slots: (string | null)[] = new Array(WS_SLOTS).fill(null);
  private slotScreens: Screen[] = [];
  private rackLeds!: Phaser.GameObjects.Graphics;
  private decor: { obj: Phaser.GameObjects.GameObject; x: number; y: number }[] = [];
  private worldH = VIEW_H;
  private first = true;
  private pending: { snap: Snapshot } | null = null;
  private ready = false;
  private player!: Player;
  private following = false;
  private crown!: Phaser.GameObjects.Image;
  private crownUser: string | null = null;
  private board!: { title: Phaser.GameObjects.Text; body: Phaser.GameObjects.Text; bar: Phaser.GameObjects.Graphics };

  constructor(private hooks: SceneHooks, private hourOverride: number | null) {
    super('office');
  }

  private createdAt = 0;

  create() {
    this.createdAt = this.time.now;
    makeProps(this);
    this.backdrop = new Backdrop(this, this.hourOverride);
    this.backdrop.build(this.worldH);
    this.buildWorkshop();
    this.scatterDecor();
    this.buildScoreboard();
    crownTexture(this);
    this.crown = this.add.image(0, 0, 'crown').setOrigin(0.5, 1).setDepth(DEPTH_UI - 1).setVisible(false).setScale(1.5);

    const cam = this.cameras.main;
    cam.setBounds(0, 0, W, this.worldH);
    cam.setRoundPixels(true);
    this.player = new Player(this, ENTRY.x - 24, ENTRY.y + 14, () => this.agents.values());
    this.player.maxY = this.worldH;
    const unfollow = () => { if (this.following) { cam.stopFollow(); this.following = false; } };
    this.input.on('wheel', (_p: unknown, _o: unknown, dx: number, dy: number) => { unfollow(); cam.scrollY += dy * 0.4; cam.scrollX += dx * 0.4; });
    this.input.on('pointermove', (p: Phaser.Input.Pointer) => {
      if (!p.isDown || p.getDistance() < 6) return;
      unfollow();
      cam.scrollY -= (p.y - p.prevPosition.y) / cam.zoom;
      cam.scrollX -= (p.x - p.prevPosition.x) / cam.zoom;
    });
    this.input.on('pointerup', (p: Phaser.Input.Pointer, over: Phaser.GameObjects.GameObject[]) => {
      if (p.getDistance() < 6) this.click(p, over);
    });
    this.input.keyboard!.on('keydown-Z', () => {
      const z = cam.zoom > 1.5 ? 1 : 2;
      cam.zoomTo(z, 350, 'Sine.easeInOut');
      if (z > 1) { cam.startFollow(this.player.sprite, true, 0.12, 0.12); this.following = true; }
    });
    this.input.on('gameobjectover', (_p: Phaser.Input.Pointer, obj: Phaser.GameObjects.GameObject) => {
      const a = obj.getData?.('agent') as Agent | undefined;
      if (a) this.hooks.onHover(a, _p.event as PointerEvent);
    });
    this.input.on('gameobjectmove', (_p: Phaser.Input.Pointer, obj: Phaser.GameObjects.GameObject) => {
      const a = obj.getData?.('agent') as Agent | undefined;
      if (a) this.hooks.onHover(a, _p.event as PointerEvent);
    });
    this.input.on('gameobjectout', () => this.hooks.onHover(null));

    this.ready = true;
    if (this.pending) { const p = this.pending; this.pending = null; this.applySnapshot(p.snap); }
  }

  // ---------- play ----------

  private click(p: Phaser.Input.Pointer, over: Phaser.GameObjects.GameObject[]) {
    const { x, y } = p.positionToCamera(this.cameras.main) as Phaser.Math.Vector2;
    const hit = over[0];
    const agent = hit?.getData?.('agent') as Agent | undefined;
    if (agent && agent.mode !== 'gone') {
      agent.hop();
      say(this, agent.sprite, agent.x, agent.y - 30, lineFor(agent.view, agent.isSub), 2600, agent.view.state === 'waiting' ? '#c62828' : '#2a2433');
      // walk over for a chat
      if (Math.hypot(this.player.x - agent.x, this.player.y - agent.y) > 30) this.player.walkTo(agent.x + 12, agent.y + 12);
      return;
    }
    if (hit?.getData?.('scoreboard')) { this.hooks.onOpenStats(); return; }
    const decor = hit?.getData?.('decor') as string | undefined;
    if (decor) { shake(this, hit as Phaser.GameObjects.Image, decor); return; }

    const boat = this.backdrop.boat.getBounds();
    Phaser.Geom.Rectangle.Inflate(boat, 4, 4);
    if (boat.contains(x, y)) {
      this.backdrop.tootBoat();
      say(this, null, this.backdrop.boat.x, this.backdrop.boat.y - 24, 'TOOT TOOT!', 1400);
      this.tweens.add({ targets: this.backdrop.boat, scale: 1.15, duration: 90, yoyo: true, repeat: 1 });
      return;
    }
    if (x > 866 && x < 894 && y > SHORE - 66 && y < SHORE - 2) { // lighthouse
      sparkleBurst(this, 880, SHORE - 58);
      say(this, null, 880, SHORE - 66, pickLighthouse(), 1600);
      return;
    }
    const px = 470, py = 470;
    if (((x - px) / 52) ** 2 + ((y - py) / 22) ** 2 < 1) { splash(this, x, y, Math.random() < 0.3, -44); return; } // pond
    if (y < HORIZON) { // sky
      if (this.backdrop.night > 0.4) shootingStar(this, x, y); else flyGull(this, x, y);
      return;
    }
    const onPier = x > 695 && x < 713;
    if (y < SHORE && !onPier) { splash(this, x, y, Math.random() < 0.35); return; } // sea
    this.player.walkTo(x, y);
  }

  // ---------- tokens ----------

  /** Wooden scoreboard on the beach: today's burn + who's main character. Click it for the stats. */
  private buildScoreboard() {
    const x = 470, y = 238, w = 96, h = 34;
    const g = this.add.graphics().setDepth(y);
    g.fillStyle(0x5a3a20).fillRect(x - w / 2 + 8, y - 12, 4, 12).fillRect(x + w / 2 - 12, y - 12, 4, 12); // posts
    g.fillStyle(0x3a2412).fillRect(x - w / 2 - 1, y - 12 - h - 1, w + 2, h + 2);
    g.fillStyle(0x8a5a32).fillRect(x - w / 2, y - 12 - h, w, h);
    g.fillStyle(0x1c1626).fillRect(x - w / 2 + 3, y - 12 - h + 3, w - 6, h - 6);
    const zone = this.add.zone(x, y - 12 - h / 2, w, h + 12).setInteractive({ useHandCursor: true }).setData('scoreboard', true);
    void zone;
    const style = { fontFamily: 'monospace', fontSize: '7px', fontStyle: 'bold', color: '#ffb347', align: 'center' as const };
    const title = this.add.text(x, y - 12 - h + 5, '🔥 TODAY 0', style).setOrigin(0.5, 0).setDepth(y + 1).setResolution(4);
    const body = this.add.text(x, y - 12 - h + 15, 'no one cooking yet', { ...style, color: '#e6d7ff', fontStyle: 'normal' }).setOrigin(0.5, 0).setDepth(y + 1).setResolution(4);
    const bar = this.add.graphics().setDepth(y + 1);
    this.board = { title, body, bar };
  }

  private updateTokenFlair(snap: Snapshot) {
    const st = snap.stats;
    if (!st) return;
    const frac = st.budgets.day > 0 ? st.day.burnt / st.budgets.day : 0;
    const tier = tierFor(frac);
    this.board.title.setText(`🔥 TODAY ${fmtTokens(st.day.burnt)}`).setColor(tier.color);
    const top = st.day.users.find((u) => u.burnt > 0);
    this.board.body.setText(top ? [`👑 ${top.name.slice(0, 12)}`, tier.label] : ['no one cooking yet', 'touch grass 🌱']);
    const x = 470 - 44, y = 238 - 12 - 34 + 28, w = 88;
    this.board.bar.clear().fillStyle(0x120e1c).fillRect(x, y, w, 3).fillStyle(Phaser.Display.Color.HexStringToColor(tier.color).color).fillRect(x, y, Math.round(w * Math.min(1, frac)), 3);

    this.crownUser = top?.name ?? null;
    const pod = this.crownUser ? this.pods.get(this.crownUser) : undefined;
    this.crown.setVisible(!!pod);
    if (pod) { const o = podOrigin(pod.index); this.crown.setPosition(o.x + POD_W / 2, o.y + 1); this.crown.setData('baseY', o.y + 1); }
  }

  /** Someone just burnt tokens: float a "+12k 🔥" over them. */
  burn(b: Burn) {
    const a = this.agents.get(b.key) ?? [...this.agents.values()].find((x) => x.user === b.user && !x.isSub && x.mode !== 'gone');
    if (a && a.mode !== 'gone') burnFloater(this, a.sprite, b.tokens);
  }

  // ---------- world building ----------

  private buildWorkshop() {
    const floorTop = WS_Y + 30;
    this.add.rectangle(WS_X, WS_Y, WS_W, 520 - WS_Y + 20, 0xc8a878).setOrigin(0).setDepth(-50); // wooden floor
    const g = this.add.graphics().setDepth(-49);
    for (let y = WS_Y; y < 540; y += 6) g.fillStyle(0xb59466).fillRect(WS_X, y, WS_W, 1);
    hutTexture(this, 'hut', WS_W, 38);
    this.add.image(WS_X, WS_Y, 'hut').setOrigin(0).setDepth(-48);
    awningTexture(this, 'awning', WS_W + 8);
    this.add.image(WS_X - 4, WS_Y - 12, 'awning').setOrigin(0).setDepth(floorTop);
    signTexture(this, 'ws_sign', 70);
    this.add.image(WS_X + WS_W / 2, WS_Y + 22, 'ws_sign').setOrigin(0.5, 1).setDepth(floorTop + 1);
    this.label(WS_X + WS_W / 2, WS_Y + 11, 'WORKSHOP', floorTop + 2, '#3a2412');

    canvasBench(this);
    for (const by of WS_ROWS) {
      this.add.image(WS_X + 6, by, 'bench164').setOrigin(0).setDepth(by + 14);
      for (const sx of WS_SLOT_X) {
        this.add.image(sx, by + 8, 'console').setOrigin(0.5, 1).setDepth(by + 15);
        this.slotScreens.push(new Screen(this, sx - 6, by - 3, 12, 8, DEPTH_OVERLAY + 10));
      }
    }
    this.add.image(WS_X + WS_W - 22, WS_ROWS[0] + 40, 'rack').setOrigin(0.5, 1).setDepth(WS_ROWS[0] + 40);
    this.rackLeds = this.add.graphics().setDepth(DEPTH_OVERLAY + 11);
  }

  private scatterDecor() {
    const r = rng(9);
    const add = (key: string, x: number, y: number) => {
      const obj = this.add.image(Math.round(x), Math.round(y), key).setOrigin(0.5, 1).setDepth(y);
      obj.setInteractive({ pixelPerfect: true, useHandCursor: true }).setData('decor', key);
      this.decor.push({ obj, x, y });
      return obj;
    };
    // a pond with lily pads, ringed by reeds
    const pond = this.add.graphics().setDepth(-45);
    const px = 470, py = 470;
    pond.fillStyle(0x3d8f5a).fillEllipse(px, py, 112, 50);
    pond.fillStyle(0x2f7dbb).fillEllipse(px, py, 100, 40);
    pond.fillStyle(0x43b9c9).fillEllipse(px - 8, py - 4, 70, 22);
    pond.fillStyle(0x4caf50).fillEllipse(px + 20, py + 6, 9, 5).fillEllipse(px - 30, py + 2, 8, 4).fillEllipse(px + 4, py - 9, 7, 4);
    pond.fillStyle(0xf7a1c4).fillRect(px + 20, py + 5, 2, 2);
    this.decor.push({ obj: pond, x: px, y: py });
    for (const [dx, dy] of [[-54, 8], [-48, -10], [52, 4], [46, 14], [-20, 22], [28, -20]]) add('flowers' + ((dx + 60) % 4), px + dx, py + dy);
    // pine groves
    for (const [x, y] of [[70, 470], [96, 482], [52, 492], [300, 540], [326, 552], [610, 520], [640, 536], [590, 548], [250, 440]] as const) add('pine', x, y);
    for (let i = 0; i < 52; i++) {
      const x = 8 + r() * 680, y = GROUND + 14 + r() * 310;
      if (Math.abs(x - px) < 64 && Math.abs(y - py) < 34) continue;
      const kind = r();
      add(kind < 0.55 ? `flowers${Math.floor(r() * 4)}` : kind < 0.8 ? 'bush' : 'rock', x, y);
    }
  }

  private label(x: number, y: number, text: string, depth: number, color = '#2a1a0c') {
    return this.add.text(x, y, text, { fontFamily: 'monospace', fontSize: '8px', fontStyle: 'bold', color })
      .setOrigin(0.5).setDepth(depth).setResolution(4);
  }

  private makePod(user: string): Pod {
    const index = this.podOrder.length;
    this.podOrder.push(user);
    const o = podOrigin(index);
    const objects: Phaser.GameObjects.GameObject[] = [];
    // clear decor under the pod
    this.decor = this.decor.filter((d) => {
      const inside = d.x > o.x - 12 && d.x < o.x + POD_W + 12 && d.y > o.y - 4 && d.y < o.y + POD_H + 14;
      if (inside) d.obj.destroy();
      return !inside;
    });
    const rugColor = RUG_COLORS[hash(user) % RUG_COLORS.length];
    objects.push(this.add.rectangle(o.x, o.y + 10, POD_W, 82, rugColor, 0.55).setOrigin(0).setDepth(-40));
    objects.push(this.add.rectangle(o.x + 3, o.y + 13, POD_W - 6, 76).setOrigin(0).setDepth(-39).setStrokeStyle(1, 0xffffff, 0.35));

    if (!this.textures.exists('desk')) deskTexture(this, 'desk', POD_W - 10);
    const deskY = o.y + 22;
    objects.push(this.add.image(o.x + 5, deskY, 'desk').setOrigin(0).setDepth(deskY));

    // name sign above the desk
    const name = user.length > 14 ? user.slice(0, 13) + '…' : user;
    const signW = Math.max(40, name.length * 6 + 14);
    signTexture(this, `sign_${index}`, signW);
    objects.push(this.add.image(o.x + POD_W / 2, o.y + 14, `sign_${index}`).setOrigin(0.5, 1).setDepth(deskY - 2));
    objects.push(this.label(o.x + POD_W / 2, o.y + 8, name, deskY - 1));

    const screens: Screen[] = [];
    for (let i = 0; i < SEATS_PER_POD; i++) {
      const s = seatSpot(index, i);
      objects.push(this.add.image(s.x, deskY + 8, 'monitor').setOrigin(0.5, 1).setDepth(deskY + 1));
      objects.push(this.add.image(s.x, deskY + 12, 'keyboard').setOrigin(0.5, 1).setDepth(deskY + 1));
      screens.push(new Screen(this, s.x - 7, deskY - 6, 14, 9, DEPTH_OVERLAY + 10));
      objects.push(this.add.image(s.x, s.y + 5, 'chair').setOrigin(0.5, 1).setDepth(s.y + 1));
    }
    const r = rng(hash(user));
    objects.push(this.add.image(o.x + 12, deskY + 8, 'plant').setOrigin(0.5, 1).setDepth(deskY + 1));
    objects.push(this.add.image(o.x + POD_W - 14, deskY + 10, 'lamp').setOrigin(0.5, 1).setDepth(deskY + 1));
    objects.push(this.add.image(o.x + 55 + Math.floor(r() * 3) * 50, deskY + 10, 'mug').setOrigin(0.5, 1).setDepth(deskY + 1));

    const pod: Pod = { user, index, screens, seats: new Array(SEATS_PER_POD).fill(null), objects };
    this.pods.set(user, pod);

    const h = worldHeight(this.podOrder.length);
    if (h !== this.worldH) {
      this.worldH = h;
      this.backdrop.setWorldHeight(h);
      this.cameras.main.setBounds(0, 0, W, h);
      this.player.maxY = h;
    }
    return pod;
  }

  // ---------- reconcile ----------

  setSnapshot(snap: Snapshot) {
    if (!this.ready) { this.pending = { snap }; return; }
    this.applySnapshot(snap);
  }

  private applySnapshot(snap: Snapshot) {
    // Everyone already working when the page opens starts at their desk;
    // only later arrivals walk in from the pier.
    const initial = this.first || this.time.now - this.createdAt < 2500;
    this.first = false;
    const present = new Map<string, { view: AgentView; user: string; parent: string | null }>();
    for (const u of snap.users) {
      for (const s of u.sessions) {
        present.set(s.key, { view: s, user: u.name, parent: null });
        for (const c of s.subagents) present.set(c.key, { view: c, user: u.name, parent: s.key });
      }
    }

    // Departures first (frees seats/slots). Subagents before their parents.
    const leaving = [...this.agents.values()].filter((a) => !present.has(a.view.key) && !a.departing);
    leaving.sort((a, b) => Number(b.isSub) - Number(a.isSub));
    for (const a of leaving) a.departing = true; // so subagents don't walk back to a parent that is also leaving
    for (const a of leaving) this.depart(a);

    for (const u of snap.users) {
      const pod = this.pods.get(u.name) ?? this.makePod(u.name);
      for (const s of u.sessions) {
        this.upsertMain(pod, s, u.name, initial);
        for (const c of s.subagents) this.upsertSub(c, u.name, s.key, initial);
      }
    }
    this.updateTokenFlair(snap);
  }

  private upsertMain(pod: Pod, view: AgentView, user: string, initial: boolean) {
    const existing = this.agents.get(view.key);
    if (existing && !existing.departing) { existing.setView(view); return; }
    let seat = pod.seats.indexOf(null);
    let spot: Spot;
    if (seat >= 0) { pod.seats[seat] = view.key; spot = seatSpot(pod.index, seat); }
    else { seat = -1; spot = overflowSpot(pod.index, this.countOverflow(user)); }
    const pose = seat >= 0 ? 'seated' : 'standing';
    const screen = seat >= 0 ? pod.screens[seat] : null;
    const a = initial
      ? new Agent(this, view, user, false, spot.x, spot.y)
      : new Agent(this, view, user, false, ENTRY.x, ENTRY.y);
    a.sprite.setData('seat', seat);
    this.agents.set(view.key, a);
    if (initial) { a.screen = screen; a.placeAt(spot.x, spot.y, pose); }
    else {
      this.spawnPuff(ENTRY.x, ENTRY.y, 0.6);
      a.walk(route(ENTRY, spot), pose, () => { a.screen = screen; });
    }
  }

  private upsertSub(view: AgentView, user: string, parentKey: string, initial: boolean) {
    const existing = this.agents.get(view.key);
    if (existing && !existing.departing) { existing.setView(view); return; }
    const slot = this.slots.indexOf(null);
    const spot = slot >= 0 ? slotSpot(slot) : workshopFloorSpot(this.agents.size);
    if (slot >= 0) this.slots[slot] = view.key;
    const parent = this.agents.get(parentKey);
    const from: Spot = parent
      ? { x: parent.x + 14, y: parent.y + 8, aisle: parent.y + 18 }
      : { ...ENTRY };
    const a = new Agent(this, view, user, true, initial ? spot.x : from.x, initial ? spot.y : from.y);
    a.sprite.setData('slot', slot);
    this.agents.set(view.key, a);
    const screen = slot >= 0 ? this.slotScreens[slot] : null;
    if (initial) { a.screen = screen; a.placeAt(spot.x, spot.y, 'standing'); return; }
    this.spawnPuff(from.x, from.y - 8, 1);
    a.sprite.setScale(0.2);
    this.tweens.add({ targets: a.sprite, scale: 1, duration: 300, ease: 'Back.Out' });
    a.walk(route(from, spot), 'standing', () => { a.screen = screen; });
  }

  private countOverflow(user: string) {
    let n = 0;
    for (const a of this.agents.values()) if (a.user === user && !a.isSub && a.sprite.getData('seat') === -1) n++;
    return n;
  }

  private depart(a: Agent) {
    a.departing = true;
    if (a.screen) { a.screen.set('off'); a.screen = null; }
    const key = a.view.key;
    const done = () => { if (this.agents.get(key) === a) this.agents.delete(key); };

    if (a.isSub) {
      const slot = a.sprite.getData('slot') as number;
      if (slot >= 0 && this.slots[slot] === key) this.slots[slot] = null;
      // Walk back to the parent's desk, then vanish.
      const parentKey = [...this.agents.values()].find((p) => !p.isSub && !p.departing && p.user === a.user && key.startsWith(p.view.key + '/'));
      if (parentKey) {
        const back: Spot = { x: parentKey.x + 14, y: parentKey.y + 8, aisle: parentKey.y + 18 };
        const here: Spot = { x: a.x, y: a.y, aisle: a.y + 10 };
        a.setView({ ...a.view, state: 'thinking' });
        a.walk(route(here, back), 'standing', () => { a.poof(); done(); });
      } else { a.poof(); done(); }
      return;
    }
    // Session ended: free the seat, stand up and walk off down the pier.
    const pod = this.pods.get(a.user);
    const seat = a.sprite.getData('seat') as number;
    if (pod && seat >= 0 && pod.seats[seat] === key) pod.seats[seat] = null;
    const here: Spot = { x: a.x, y: a.y, aisle: a.y + 18 };
    a.setView({ ...a.view, state: 'thinking' });
    a.walk([...route(here, ENTRY), { x: ENTRY.x, y: ENTRY.y - 30 }], 'standing', () => { a.poof(true); done(); });
  }

  private spawnPuff(x: number, y: number, scale: number) {
    const p = this.add.image(x, y, 'poof').setDepth(DEPTH_UI).setScale(scale * 0.5);
    this.tweens.add({ targets: p, scale: scale * 1.8, alpha: 0, duration: 500, onComplete: () => p.destroy() });
  }

  /** Pan to an agent (used by the waiting banner). */
  focus(key: string) {
    const a = this.agents.get(key);
    if (a) this.cameras.main.pan(a.x, a.y, 500, 'Sine.easeInOut');
  }

  update(time: number, delta: number) {
    this.backdrop.update(time, delta);
    for (const a of this.agents.values()) a.update(time, delta);
    if (this.player.update(time, delta) && !this.following && (this.cameras.main.zoom > 1 || this.worldH > VIEW_H)) {
      this.cameras.main.startFollow(this.player.sprite, true, 0.12, 0.12);
      this.following = true;
    }
    if (this.crown.visible) this.crown.y = (this.crown.getData('baseY') as number) + Math.round(Math.sin(time / 300) * 1.5);
    const night = this.backdrop.night;
    for (const p of this.pods.values()) for (const s of p.screens) s.update(time, night);
    for (const s of this.slotScreens) s.update(time, night);
    // blinking server rack
    if (Math.floor(time / 200) !== Math.floor((time - delta) / 200)) {
      const g = this.rackLeds; g.clear();
      const rx = WS_X + WS_W - 22 - 9, ry = WS_ROWS[0];
      const busy = this.slots.some(Boolean);
      for (let i = 0; i < 6; i++) for (let j = 0; j < 3; j++) {
        if (Math.random() < (busy ? 0.6 : 0.2)) g.fillStyle(j === 0 ? 0x5cff8f : j === 1 ? 0xffc04a : 0x6cc4ff).fillRect(rx + 11 + j * 2, ry + 4 + i * 6, 1, 1);
      }
    }
  }
}

function pickLighthouse() {
  const xs = ['✨ slay ✨', 'ahoy bestie', 'main character lighting', 'serving lumens', "i'm literally him (a lighthouse)"];
  return xs[Math.floor(Math.random() * xs.length)];
}

function canvasBench(scene: Phaser.Scene) {
  if (scene.textures.exists('bench164')) return;
  const tex = scene.textures.createCanvas('bench164', 164, 18)!;
  const ctx = tex.getContext();
  const r = (x: number, y: number, w: number, h: number, c: string) => { ctx.fillStyle = c; ctx.fillRect(x, y, w, h); };
  r(0, 0, 164, 8, '#5e6472'); r(0, 0, 164, 1, '#7a8191'); r(0, 8, 164, 6, '#454a56'); r(0, 8, 164, 1, '#2f333c');
  r(2, 14, 2, 4, '#2f333c'); r(160, 14, 2, 4, '#2f333c'); r(80, 14, 2, 4, '#2f333c');
  tex.refresh();
}
