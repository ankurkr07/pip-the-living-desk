// 3D character controller for the desk dungeon (heightfield-style: the desk has no overhangs).
// Coyote time, jump buffering, double jump, dash, step-up, moving-platform carry,
// surface friction (slippery / sticky) and last-safe-surface tracking.

import * as THREE from 'three';

export const PHYS = {
  GRAVITY: 30, SPEED: 6.2, JUMP: 12.5, DOUBLE_JUMP: 10.5, COYOTE: 0.12, BUFFER: 0.14,
  DASH_SPEED: 16, DASH_TIME: 0.18, DASH_CD: 0.7, STEP: 0.45, RADIUS: 0.35, ABYSS_Y: -12,
};

export class Controller3D {
  constructor() {
    this.pos = new THREE.Vector3();
    this.vel = new THREE.Vector3();
    this.grounded = false;
    this.groundObj = null;       // LivingObject3D or null (table)
    this.coyote = 0;
    this.buffer = 0;
    this.jumps = 1;
    this.dashT = 0; this.dashCd = 0;
    this.gravityScale = 1;
    this.extGravity = 1;         // world events (low gravity, floaty)
    this.sizeMul = 1;
    this.facing = new THREE.Vector3(0, 0, -1);
    this.lastSafe = new THREE.Vector3(0, 0, 12);
    this.events = [];            // {type:'land', speed, obj} | 'jump' | 'djump' | 'dash' | 'fell'
    this.frozen = false;         // cinematic / cannon rumble
  }

  teleport(x, y, z) {
    this.pos.set(x, y, z); this.vel.set(0, 0, 0);
    this.grounded = false; this.groundObj = null;
  }

  /** Add velocity (units/s). Upward impulses leave the ground. */
  impulse(x, y, z) {
    this.vel.x += x; this.vel.z += z; this.vel.y += y;
    if (y > 0.5 && this.grounded) { this.grounded = false; this.groundObj = null; this.coyote = 0; }
  }

  /**
   * input: { move: {x,z} (world, |m|≤1), jump (pressed this frame), dash (pressed) }
   * world: { surfaceAt(x,z,r) → {y,obj}, blockedAt(x,z,r,y) → obj|null }
   */
  step(dt, input, world) {
    if (this.frozen) return;
    const r = PHYS.RADIUS * this.sizeMul;
    const g = this.groundObj;
    const beh = this.grounded && g ? g.behavior : 'table';
    const sticky = beh === 'sticky', slippery = beh === 'slippery';

    // Timers
    this.coyote = this.grounded ? PHYS.COYOTE : Math.max(0, this.coyote - dt);
    this.buffer = input.jump ? PHYS.BUFFER : Math.max(0, this.buffer - dt);
    this.dashCd = Math.max(0, this.dashCd - dt);

    // Horizontal control
    const mv = input.move;
    const mlen = Math.hypot(mv.x, mv.z);
    if (mlen > 0.05) this.facing.set(mv.x / mlen, 0, mv.z / mlen);
    const speed = PHYS.SPEED * (sticky ? 0.35 : 1) * Math.sqrt(this.sizeMul);
    const accel = this.grounded ? (slippery ? 5 : 45) : 14;
    if (this.dashT > 0) {
      this.dashT -= dt;
    } else {
      const tx = mv.x * speed, tz = mv.z * speed;
      const k = Math.min(1, accel * dt);
      if (slippery && mlen < 0.05) { /* keep sliding */ } else {
        this.vel.x += (tx - this.vel.x) * k;
        this.vel.z += (tz - this.vel.z) * k;
      }
    }
    if (input.dash && this.dashCd <= 0) {
      this.dashT = PHYS.DASH_TIME; this.dashCd = PHYS.DASH_CD;
      this.vel.x = this.facing.x * PHYS.DASH_SPEED; this.vel.z = this.facing.z * PHYS.DASH_SPEED;
      if (!this.grounded) this.vel.y = Math.max(this.vel.y, 1);
      this.events.push('dash');
    }

    // Jumping (buffer + coyote + double jump)
    if (this.buffer > 0) {
      if (this.coyote > 0) {
        this.vel.y = PHYS.JUMP * (sticky ? 0.6 : 1) * Math.sqrt(this.sizeMul);
        this.grounded = false; this.groundObj = null; this.coyote = 0; this.buffer = 0; this.jumps = 1;
        this.events.push('jump');
      } else if (this.jumps > 0) {
        this.vel.y = PHYS.DOUBLE_JUMP; this.jumps--; this.buffer = 0;
        this.events.push('djump');
      }
    }

    // Move X then Z with wall blocking (slides along walls)
    const y = this.pos.y;
    const nx = this.pos.x + this.vel.x * dt;
    if (!world.blockedAt(nx, this.pos.z, r, y)) this.pos.x = nx; else this.vel.x *= -0.1;
    const nz = this.pos.z + this.vel.z * dt;
    if (!world.blockedAt(this.pos.x, nz, r, y)) this.pos.z = nz; else this.vel.z *= -0.1;

    // Vertical
    const s = world.surfaceAt(this.pos.x, this.pos.z, r);
    if (this.grounded) {
      if (s.y > -Infinity && Math.abs(s.y - this.pos.y) <= PHYS.STEP) {
        this.pos.y = s.y;
        this.vel.y = 0;
        if (s.obj !== this.groundObj) { this.groundObj = s.obj; this.events.push({ type: 'land', speed: 0, obj: s.obj, step: true }); }
      } else {
        this.grounded = false; this.groundObj = null;
      }
    }
    if (!this.grounded) {
      this.vel.y -= PHYS.GRAVITY * this.gravityScale * this.extGravity * dt;
      this.vel.y = Math.max(this.vel.y, -40);
      const ny = this.pos.y + this.vel.y * dt;
      if (this.vel.y <= 0 && s.y > -Infinity && ny <= s.y && this.pos.y >= s.y - 0.6) {
        const speed = -this.vel.y;
        this.pos.y = s.y; this.vel.y = 0;
        this.grounded = true; this.groundObj = s.obj; this.jumps = 1;
        this.events.push({ type: 'land', speed, obj: s.obj });
      } else {
        this.pos.y = ny;
      }
    }

    // Friction on slippery is low; everything else settles quickly when idle
    if (this.grounded && !slippery && mlen < 0.05 && this.dashT <= 0) { this.vel.x *= Math.exp(-14 * dt); this.vel.z *= Math.exp(-14 * dt); }

    // Remember the last safe surface (for respawns)
    if (this.grounded && (!this.groundObj || ['solid', 'bouncy', 'slippery', 'sticky', 'floaty', 'conveyor'].includes(this.groundObj.behavior))) {
      this.lastSafe.copy(this.pos);
    }

    if (this.pos.y < PHYS.ABYSS_Y) this.events.push('fell');
  }

  /** Move with a moving platform (boss charge, reality-sync slides). */
  carry(dx, dz) { this.pos.x += dx; this.pos.z += dz; }
}
