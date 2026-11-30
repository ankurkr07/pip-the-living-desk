// 2D platformer physics for the AR layer (screen pixels, y grows DOWN).
//
// Terrain is a list of colliders:
//   { kind:'poly',    pts:[{x,y}],          vel:{x,y} }   // walkable along top edges
//   { kind:'capsule', a:{x,y}, b:{x,y}, r,  vel:{x,y} }   // finger bones
// Pip is a point at his FEET (x, y) with a half-width for edge support.
// Moving colliders carry Pip (platform velocity) and can launch him.

import { CONFIG } from '../config.js';

/** Topmost y of a polygon's boundary at column x (null if x is outside it). */
export function polyTopAt(pts, x) {
  let top = null;
  for (let i = 0, n = pts.length; i < n; i++) {
    const a = pts[i], b = pts[(i + 1) % n];
    const minx = a.x < b.x ? a.x : b.x, maxx = a.x < b.x ? b.x : a.x;
    if (x < minx || x > maxx || maxx - minx < 1e-6) continue;
    const y = a.y + (b.y - a.y) * ((x - a.x) / (b.x - a.x));
    if (top === null || y < top) top = y;
  }
  return top;
}

/** Topmost y of a capsule (union of circles along a→b) at column x. */
export function capsuleTopAt(a, b, r, x) {
  let top = null;
  const N = 8;
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    const cx = a.x + (b.x - a.x) * t, cy = a.y + (b.y - a.y) * t;
    const dx = x - cx;
    if (dx > r || dx < -r) continue;
    const y = cy - Math.sqrt(r * r - dx * dx);
    if (top === null || y < top) top = y;
  }
  return top;
}

export function colliderTopAt(c, x) {
  return c.kind === 'poly' ? polyTopAt(c.pts, x) : capsuleTopAt(c.a, c.b, c.r, x);
}

/** Highest surface at column x whose top lies in [minY, maxY]. → {y, c} | null */
export function surfaceAt(colliders, x, minY, maxY) {
  let best = null;
  for (const c of colliders) {
    const y = colliderTopAt(c, x);
    if (y === null || y < minY || y > maxY) continue;
    if (!best || y < best.y) best = { y, c };
  }
  return best;
}

/** Like surfaceAt, but samples Pip's whole footprint so he can stand near edges. */
export function supportAt(colliders, x, halfW, minY, maxY) {
  let best = null;
  for (const k of [0, -0.7, 0.7]) {
    const s = surfaceAt(colliders, x + k * halfW, minY, maxY);
    if (s && (!best || s.y < best.y)) best = s;
  }
  return best;
}

/** Surface slope dy/dx at x on collider c (screen space: + means descending to the right). */
export function slopeAt(c, x, du) {
  const y1 = colliderTopAt(c, x - du), y2 = colliderTopAt(c, x + du);
  if (y1 === null || y2 === null) return 0;
  return (y2 - y1) / (2 * du);
}

export class Body2D {
  constructor(u) {
    this.x = 0; this.y = 0; this.vx = 0; this.vy = 0;
    this.grounded = null;            // collider we're standing on
    this.groundVel = { x: 0, y: 0 }; // smoothed velocity of that collider
    this.walkDir = 0;                // -1, 0, 1 (set by brain / keys)
    this.slideV = 0;                 // slope sliding speed
    this.iceV = 0;                   // walking speed relative to the ground (momentum on ice)
    this.gravityScale = 1;
    this.parachute = false;
    this.events = [];                // 'jump' | {type:'land', speed, c} | 'leave' | 'launch'
    this.setUnit(u);
  }

  setUnit(u) {
    this.u = u;
    this.sizeMul = this.sizeMul || 1;
    this.halfW = 0.42 * u * this.sizeMul;
    this.height = 1.6 * u * this.sizeMul;
  }

  /** Power-up scaling (giant / tiny). */
  setSize(m) { this.sizeMul = m; this.setUnit(this.u); }

  /** Add velocity (px/s). Upward impulses lift Pip off the ground. */
  impulse(vx, vy) {
    if (this.grounded && vy < -0.5 * this.u) {
      this.vx = this.groundVel.x + this.iceV + this.slideV;
      this.vy = Math.min(0, this.groundVel.y);
      this.grounded = null;
    }
    if (this.grounded) { this.iceV += vx; return; }
    this.vx += vx; this.vy += vy;
  }

  get center() { return { x: this.x, y: this.y - 0.8 * this.u }; }

  jump(vx, vy) {
    if (!this.grounded) return false;
    this.grounded = null;
    this.vx = vx + this.groundVel.x * 0.6;
    this.vy = vy + Math.min(0, this.groundVel.y) * 0.6;
    this.slideV = 0;
    this.events.push('jump');
    return true;
  }

  /** Place Pip somewhere, airborne. */
  teleport(x, y, vx = 0, vy = 0) {
    this.x = x; this.y = y; this.vx = vx; this.vy = vy;
    this.grounded = null; this.slideV = 0;
  }

  step(dt, colliders) {
    const u = this.u;
    const g = CONFIG.GRAVITY_U * u * this.gravityScale;
    const walk = this.walkDir * CONFIG.WALK_U * u;

    if (this.grounded && this.gravityScale < 0) { this.grounded = null; this.vy = -1 * u; } // balloon lift-off
    if (this.grounded) {
      // Re-find the ground near our feet (it may have moved with the hand).
      const s = supportAt(colliders, this.x, this.halfW, this.y - 0.75 * u, this.y + 0.55 * u);
      if (s) {
        const cv = s.c.vel || { x: 0, y: 0 };
        // A hand flicking upward then stopping hard tosses Pip into the air.
        if (this.groundVel.y < -14 * u && cv.y > this.groundVel.y + 12 * u) {
          this.grounded = null;
          this.vx = this.groundVel.x * 0.7 + walk;
          this.vy = this.groundVel.y * 0.85;
          this.events.push('launch');
        } else {
          this.grounded = s.c;
          this.y = s.y;
          this.groundVel.x += (cv.x - this.groundVel.x) * 0.5;
          this.groundVel.y += (cv.y - this.groundVel.y) * 0.5;
          // Palm tilt → slide downhill.
          const slope = slopeAt(s.c, this.x, 0.5 * u);
          if (Math.abs(slope) > 0.3) this.slideV += slope * 30 * u * dt;
          else this.slideV *= Math.max(0, 1 - 8 * dt);
          this.slideV = Math.max(-8 * u, Math.min(8 * u, this.slideV));
          // Ice: walking speed changes slowly (momentum). Elsewhere: instant.
          const fr = s.c.friction ?? 1;
          if (fr < 1) this.iceV += (walk - this.iceV) * Math.min(1, fr * 20 * dt);
          else this.iceV = walk;
          this.iceV = Math.max(-10 * u, Math.min(10 * u, this.iceV));
          // Ride the platform + walk + slide.
          this.x += (cv.x + this.iceV + this.slideV) * dt;
          this.vx = cv.x + this.iceV + this.slideV;
          this.vy = cv.y;
          return;
        }
      } else {
        // Walked off / ground vanished: inherit platform motion.
        this.grounded = null;
        this.vx = this.groundVel.x * 0.8 + this.iceV + this.slideV;
        this.vy = Math.min(0, this.groundVel.y) * 0.8;
        this.events.push('leave');
      }
    }

    // ---- airborne ----
    this.vx = Math.max(-60 * u, Math.min(60 * u, this.vx));
    this.vy = Math.max(-45 * u, this.vy);
    this.vy += g * dt;
    if (this.parachute) this.vy = Math.min(this.vy, CONFIG.PARACHUTE_FALL_U * u);
    this.vy = Math.min(this.vy, 34 * u);
    this.vx *= Math.pow(0.55, dt);                       // air drag
    if (this.walkDir) this.vx += this.walkDir * 7 * u * dt; // gentle air control
    const prevY = this.y;
    this.x += this.vx * dt;
    this.y += this.vy * dt;

    // Landing: find a surface our feet swept past this step. Rising platforms
    // (a hand moving up under Pip) get a bigger catch window.
    let best = null;
    for (const k of [0, -0.7, 0.7]) {
      const sx = this.x + k * this.halfW;
      for (const c of colliders) {
        const top = colliderTopAt(c, sx);
        if (top === null) continue;
        const cvy = c.vel ? c.vel.y : 0;
        const tol = 0.35 * u + Math.max(0, -cvy) * 0.06;
        if (top < Math.min(prevY, this.y) - tol || top > Math.max(prevY, this.y) + 1) continue;
        if (this.vy < 0 && cvy > this.vy) continue; // we're rising faster than it
        if (!best || top < best.y) best = { y: top, c };
      }
    }
    if (best) {
      const speed = this.vy - (best.c.vel ? best.c.vel.y : 0);
      this.y = best.y;
      this.grounded = best.c;
      this.groundVel = { x: best.c.vel?.x || 0, y: best.c.vel?.y || 0 };
      this.vy = 0; this.slideV = 0;
      this.iceV = (best.c.friction ?? 1) < 1 ? this.vx - this.groundVel.x : 0;
      this.vx = this.groundVel.x;
      this.events.push({ type: 'land', speed, c: best.c });
    }
  }
}
