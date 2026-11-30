// Hand tracking → game terrain.
//
// Each tracked hand becomes:
//   - a palm polygon collider (landmarks 0,5,9,13,17) with walkable top edges
//   - finger capsule colliders along each bone
//   - per-landmark velocities (moving platforms, throws)
//   - gesture flags: pinch (thumb tip 4 ↔ index tip 8) and fist
// All points are in mirrored SCREEN pixels (see camera.js).
//
// MouseHand produces the exact same structure from the mouse, so the whole game
// is playable without a camera (and testable on any machine).

import { CONFIG } from './config.js';

const PALM = [0, 5, 9, 13, 17];
const BONES = [
  [0, 1], [1, 2], [2, 3], [3, 4],           // thumb
  [5, 6], [6, 7], [7, 8],                   // index
  [9, 10], [10, 11], [11, 12],              // middle
  [13, 14], [14, 15], [15, 16],             // ring
  [17, 18], [18, 19], [19, 20],             // pinky
];
const TIPS = [8, 12, 16, 20];
const MCPS = [5, 9, 13, 17];
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

/** Velocity (px/s) of a point from a short position history. */
function histVelocity(hist, now, windowMs = 90) {
  if (hist.length < 2) return { x: 0, y: 0 };
  const last = hist[hist.length - 1];
  let first = hist[0];
  for (let i = hist.length - 2; i >= 0; i--) { first = hist[i]; if (now - hist[i].t > windowMs) break; }
  const dt = (last.t - first.t) / 1000;
  if (dt < 0.012) return { x: 0, y: 0 };
  const cap = 5000; // px/s — tracking glitches must not become rocket launches
  return {
    x: Math.max(-cap, Math.min(cap, (last.x - first.x) / dt)),
    y: Math.max(-cap, Math.min(cap, (last.y - first.y) / dt)),
  };
}

function pushHist(hist, now, p) {
  hist.push({ t: now, x: p.x, y: p.y });
  while (hist.length > 12) hist.shift();
}

export class HandTracker {
  constructor(camera) {
    this.camera = camera;
    this.landmarker = null;
    this.status = 'idle';          // idle | loading | ready | failed
    this.hands = [];
    this.mouse = null;             // MouseHand when in mouse mode
    this._lastVideoTime = -1;
    this._nextId = 1;
    this.detectMs = 0;
    this._loading = null;
  }

  /** Load MediaPipe lazily. Safe to call many times. Never throws. */
  init() {
    if (this._loading) return this._loading;
    this.status = 'loading';
    this._loading = (async () => {
      try {
        const vision = await import(`${CONFIG.MEDIAPIPE_ROOT}/vision_bundle.mjs`);
        const fileset = await vision.FilesetResolver.forVisionTasks(`${CONFIG.MEDIAPIPE_ROOT}/wasm`);
        const opts = delegate => ({
          baseOptions: { modelAssetPath: CONFIG.HAND_MODEL, delegate },
          runningMode: 'VIDEO', numHands: 2,
          minHandDetectionConfidence: 0.5, minHandPresenceConfidence: 0.5, minTrackingConfidence: 0.5,
        });
        try { this.landmarker = await vision.HandLandmarker.createFromOptions(fileset, opts('GPU')); }
        catch { this.landmarker = await vision.HandLandmarker.createFromOptions(fileset, opts('CPU')); }
        this.status = 'ready';
      } catch (e) {
        console.warn('[hands] HandLandmarker unavailable, mouse mode only:', e?.message || e);
        this.status = 'failed';
      }
    })();
    return this._loading;
  }

  useMouse(enable) {
    if (enable && !this.mouse) this.mouse = new MouseHand();
    if (!enable && this.mouse) { this.mouse.dispose(); this.mouse = null; }
    this.hands = [];
  }

  /** Call once per render frame. Detection only runs when the video has a new frame. */
  update(now, u) {
    if (this.mouse) { this.hands = this.mouse.update(now, u); return this.hands; }
    const video = this.camera.video;
    if (this.landmarker && this.camera.source === 'camera' && this.camera.ready && video.currentTime !== this._lastVideoTime) {
      this._lastVideoTime = video.currentTime;
      const t0 = performance.now();
      let res = null;
      try { res = this.landmarker.detectForVideo(video, now); } catch { res = null; }
      this.detectMs = performance.now() - t0;
      if (res) this._ingest(res.landmarks || [], now, u);
    }
    // Drop hands not seen for a moment (brief dropouts are bridged).
    this.hands = this.hands.filter(h => now - h.seen < 200);
    return this.hands;
  }

  _ingest(list, now, u) {
    const used = new Set();
    const next = [];
    for (const lms of list) {
      const raw = lms.map(l => this.camera.toScreen(l.x, l.y));
      // Match to the previous hand with the nearest wrist so ids/velocities persist.
      let best = null, bd = Infinity;
      for (const h of this.hands) {
        if (used.has(h)) continue;
        const d = dist(h.pts[0], raw[0]);
        if (d < bd) { bd = d; best = h; }
      }
      const h = best && bd < 280 ? best : null;
      if (h) used.add(h);
      next.push(this._updateHand(h, raw, now, u));
    }
    for (const h of this.hands) if (!used.has(h)) next.push(h);
    this.hands = next;
  }

  _updateHand(h, raw, now, u) {
    if (!h) {
      h = {
        id: this._nextId++, source: 'camera', seen: now,
        pts: raw.map(p => ({ ...p })), vel: raw.map(() => ({ x: 0, y: 0 })),
        pinch: false, fist: false, pinchHist: [], palmHist: [],
      };
    }
    const dt = Math.max(0.008, (now - h.seen) / 1000);
    const a = 0.65; // smoothing: higher = more responsive, lower = steadier
    for (let i = 0; i < 21; i++) {
      const p = h.pts[i], r = raw[i];
      const nx = p.x + (r.x - p.x) * a, ny = p.y + (r.y - p.y) * a;
      const v = h.vel[i];
      const cap = 5000;
      v.x += (Math.max(-cap, Math.min(cap, (nx - p.x) / dt)) - v.x) * 0.5;
      v.y += (Math.max(-cap, Math.min(cap, (ny - p.y) / dt)) - v.y) * 0.5;
      p.x = nx; p.y = ny;
    }
    h.seen = now;
    deriveHand(h, now, u);
    return h;
  }
}

/** Gestures + colliders from h.pts / h.vel. Shared by camera hands. */
function deriveHand(h, now) {
  const P = h.pts, V = h.vel;
  h.scale = Math.max(20, dist(P[0], P[9]));

  // Palm
  const palm = PALM.map(i => ({ x: P[i].x, y: P[i].y }));
  h.palmCenter = {
    x: palm.reduce((s, p) => s + p.x, 0) / palm.length,
    y: palm.reduce((s, p) => s + p.y, 0) / palm.length,
  };
  h.palmVel = {
    x: PALM.reduce((s, i) => s + V[i].x, 0) / PALM.length,
    y: PALM.reduce((s, i) => s + V[i].y, 0) / PALM.length,
  };
  pushHist(h.palmHist, now, h.palmCenter);

  // Fist: most fingertips curled back toward the wrist.
  let curled = 0;
  for (let k = 0; k < 4; k++) if (dist(P[TIPS[k]], P[0]) < dist(P[MCPS[k]], P[0]) * 1.25) curled++;
  h.fist = curled >= 3;

  // Pinch with hysteresis (a fist is never a pinch).
  const r = dist(P[4], P[8]) / h.scale;
  if (!h.pinch && r < CONFIG.PINCH_ON) h.pinch = true;
  else if (h.pinch && r > CONFIG.PINCH_OFF) h.pinch = false;
  if (h.fist) h.pinch = false;
  h.pinchPoint = mid(P[4], P[8]);
  pushHist(h.pinchHist, now, h.pinchPoint);
  h.pinchVel = histVelocity(h.pinchHist, now);

  // Colliders
  const rad = h.scale * 0.11;
  const cols = [{ kind: 'poly', pts: palm, vel: h.palmVel, hand: h }];
  for (const [i, j] of BONES) {
    cols.push({
      kind: 'capsule', a: { x: P[i].x, y: P[i].y }, b: { x: P[j].x, y: P[j].y }, r: rad,
      vel: { x: (V[i].x + V[j].x) / 2, y: (V[i].y + V[j].y) / 2 }, hand: h,
    });
  }
  h.colliders = cols;
}

/**
 * The mouse as a hand: a glowing paddle platform under the cursor.
 * Left button = pinch, hold F = fist.
 */
export class MouseHand {
  constructor() {
    this.x = innerWidth * 0.5; this.y = innerHeight * 0.72;
    this.down = false; this.fistKey = false; this.active = false;
    this.h = {
      id: 'mouse', source: 'mouse', seen: 0, pinch: false, fist: false,
      pinchHist: [], palmHist: [], pts: null, scale: 100,
    };
    this._on = {
      move: e => { this.x = e.clientX; this.y = e.clientY; this.active = true; },
      down: e => { if (e.button === 0) this.down = true; },
      up: e => { if (e.button === 0) this.down = false; },
      kd: e => { if (e.code === 'KeyF') this.fistKey = true; },
      ku: e => { if (e.code === 'KeyF') this.fistKey = false; },
    };
    addEventListener('pointermove', this._on.move);
    addEventListener('pointerdown', this._on.down);
    addEventListener('pointerup', this._on.up);
    addEventListener('keydown', this._on.kd);
    addEventListener('keyup', this._on.ku);
  }

  dispose() {
    removeEventListener('pointermove', this._on.move);
    removeEventListener('pointerdown', this._on.down);
    removeEventListener('pointerup', this._on.up);
    removeEventListener('keydown', this._on.kd);
    removeEventListener('keyup', this._on.ku);
  }

  update(now, u) {
    const h = this.h;
    if (!this.active) return [];
    h.seen = now;
    const p = { x: this.x, y: this.y };
    pushHist(h.palmHist, now, p);
    pushHist(h.pinchHist, now, p);
    const v = histVelocity(h.palmHist, now, 70);
    h.palmCenter = p; h.palmVel = v;
    h.pinchPoint = p; h.pinchVel = histVelocity(h.pinchHist, now);
    h.fist = this.fistKey;
    h.pinch = this.down && !h.fist;
    h.scale = 2.4 * u;
    // Stadium-shaped paddle: flat top 0.45u above the cursor, rounded ends.
    const hw = 2.6 * u, hh = 0.45 * u, pts = [];
    for (let i = 0; i <= 6; i++) { const a = Math.PI / 2 + (i / 6) * Math.PI; pts.push({ x: p.x - hw + Math.cos(a) * hh, y: p.y - Math.sin(a) * hh }); }
    for (let i = 0; i <= 6; i++) { const a = -Math.PI / 2 + (i / 6) * Math.PI; pts.push({ x: p.x + hw + Math.cos(a) * hh, y: p.y - Math.sin(a) * hh }); }
    // Visual-only points so the overlay can draw it; tilt with horizontal speed.
    h.paddle = { x: p.x, y: p.y, hw, hh };
    h.colliders = [{ kind: 'poly', pts, vel: v, hand: h }];
    return [h];
  }
}
