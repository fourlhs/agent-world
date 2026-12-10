// World geometry: where pods, seats, the workshop and walkways are.

export const W = 960;
export const VIEW_H = 560;
export const HORIZON = 150; // sea starts
export const SHORE = 215; // sand starts
export const GROUND = 240; // grass starts

export const POD_W = 210;
export const POD_H = 100;
export const POD_COLS = 3;
export const POD_X0 = 22;
export const POD_GAP = 14;
export const POD_Y0 = 262;
export const SEATS_PER_POD = 4;

export const CORRIDOR_X = 704; // north-south walkway between pods and workshop
export const PIER_X = 693;
export const ENTRY = { x: CORRIDOR_X, y: 222, aisle: 250 }; // where people step off the pier

export const WS_X = 722;
export const WS_W = 228;
export const WS_Y = 262;
export const WS_ROWS = [300, 372, 444]; // bench top y per row
export const WS_SLOT_X = [755, 810, 865];

export interface Spot { x: number; y: number; aisle: number }

export function podOrigin(index: number) {
  const col = index % POD_COLS, row = Math.floor(index / POD_COLS);
  return { x: POD_X0 + col * (POD_W + POD_GAP), y: POD_Y0 + row * POD_H };
}

export function seatSpot(podIndex: number, seat: number): Spot {
  const o = podOrigin(podIndex);
  return { x: o.x + 30 + seat * 50, y: o.y + 66, aisle: o.y + 84 };
}

/** Where overflow sessions (more than SEATS_PER_POD) stand. */
export function overflowSpot(podIndex: number, n: number): Spot {
  const o = podOrigin(podIndex);
  return { x: o.x + 20 + (n % 8) * 24, y: o.y + 90, aisle: o.y + 90 };
}

export function slotSpot(i: number): Spot {
  const row = Math.floor(i / WS_SLOT_X.length) % WS_ROWS.length, col = i % WS_SLOT_X.length;
  const bench = WS_ROWS[row];
  return { x: WS_SLOT_X[col], y: bench + 30, aisle: bench + 40 };
}
export const WS_SLOTS = WS_ROWS.length * WS_SLOT_X.length;

/** Overflow subagents mill around the workshop floor. */
export function workshopFloorSpot(n: number): Spot {
  const x = WS_X + 16 + ((n * 37) % (WS_W - 40)), y = 500 + ((n * 13) % 30);
  return { x, y, aisle: y };
}

export function worldHeight(pods: number) {
  const rows = Math.max(1, Math.ceil(pods / POD_COLS));
  return Math.max(VIEW_H, POD_Y0 + rows * POD_H + 30);
}

/** Manhattan route along aisles and the corridor. */
export function route(from: Spot, to: Spot): { x: number; y: number }[] {
  const pts = [
    { x: from.x, y: from.aisle },
    { x: CORRIDOR_X, y: from.aisle },
    { x: CORRIDOR_X, y: to.aisle },
    { x: to.x, y: to.aisle },
    { x: to.x, y: to.y },
  ];
  // If both ends share an aisle, skip the corridor detour.
  const path = from.aisle === to.aisle ? [pts[0], pts[3], pts[4]] : pts;
  const out: { x: number; y: number }[] = [];
  for (const p of path) {
    const last = out[out.length - 1] ?? from;
    if (Math.abs(last.x - p.x) > 0.5 || Math.abs(last.y - p.y) > 0.5) out.push(p);
  }
  return out;
}
