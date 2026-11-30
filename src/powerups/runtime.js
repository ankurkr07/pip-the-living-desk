// Power-up runtime: runs ONE active effect (palette or wildcard) against a mode adapter.
// The same effect code runs in the 2D AR act and the 3D dungeon; only the adapter differs.
//
// adapter = {
//   dims: '2d'|'3d',
//   pip: { x,y,z,vx,vy,vz,scale,grounded (getters), impulse, setGravityScale, setScale, setTint, teleport },
//   enemies, objects, goal, facing (getters),  input: { isDown(key) },
//   spawnParticle(...), spawnProjectile(...) → handle, say, shake, sound,
//   setProp(name, color), reset()
// }

import { PALETTE, nearestPalette } from './palette.js';

const WILDCARD_BUDGET_MS = 4;

function buildApi(adapter, state) {
  return Object.freeze({
    pip: adapter.pip,
    get enemies() { return adapter.enemies; },
    get objects() { return adapter.objects; },
    get goal() { return adapter.goal; },
    get facing() { return adapter.facing; },
    input: adapter.input,
    spawnParticle: (x, y, z, color, size, vx, vy, vz, life) => adapter.spawnParticle(+x || 0, +y || 0, +z || 0, String(color || '#fff'), +size || 0.2, +vx || 0, +vy || 0, +vz || 0, Math.min(5, +life || 0.6)),
    spawnProjectile: (x, y, z, vx, vy, vz, color, radius) => adapter.spawnProjectile(+x || 0, +y || 0, +z || 0, +vx || 0, +vy || 0, +vz || 0, String(color || '#fff'), Math.min(3, +radius || 0.3)),
    say: text => adapter.say(String(text).slice(0, 80)),
    shake: a => adapter.shake(Math.min(2, +a || 0)),
    sound: name => adapter.sound(String(name)),
    state,
  });
}

export class PowerupRuntime {
  constructor() {
    this.adapter = null;
    this.active = null;     // { pu, impl, api, timeLeft, duration, wildcard, slowFrames }
    this.onEnd = null;      // callback(pu)
    this.onGlitch = null;   // callback(pu, fallbackKey, reason)
  }

  setAdapter(adapter) {
    if (this.active) this.end();
    this.adapter = adapter;
  }

  get name() { return this.active?.pu.name || null; }
  get timeLeft() { return this.active?.timeLeft ?? 0; }
  get fraction() { return this.active ? this.active.timeLeft / this.active.duration : 0; }

  has(flag) { return !!(this.active && this.active.impl.flags && this.active.impl.flags.includes(flag)); }

  /** pu: { name, effect, color, duration_s, compiled? (for wildcards), wildcard_idea? } */
  activate(pu) {
    if (!this.adapter) return;
    if (this.active) this.end(true);
    let impl, wildcard = false;
    if (pu.effect === 'wildcard' && pu.compiled) {
      wildcard = true;
      impl = { onStart: pu.compiled.start, onUpdate: pu.compiled.update, flags: [] };
    } else {
      const key = PALETTE[pu.effect] ? pu.effect : nearestPalette(pu.wildcard_idea || pu.name);
      impl = PALETTE[key];
    }
    const duration = Math.max(6, Math.min(25, +pu.duration_s || 12));
    const api = buildApi(this.adapter, {});
    this.active = { pu, impl, api, timeLeft: duration, duration, wildcard, slowFrames: 0, frames: 0 };
    if (impl.prop) this.adapter.setProp(impl.prop, pu.color);
    this._safeCall(impl.onStart, [api, 0, 0], true);
  }

  update(dt, t) {
    const a = this.active;
    if (!a) return;
    a.timeLeft -= dt;
    if (a.timeLeft <= 0) { this.end(); return; }
    if (a.impl.onUpdate) this._safeCall(a.impl.onUpdate, [a.api, dt, t], false);
  }

  _safeCall(fn, args, isStart) {
    const a = this.active;
    if (!fn || !a) return;
    const t0 = performance.now();
    try {
      fn(...args);
    } catch (e) {
      if (a.wildcard) { this._fallback(`threw: ${e.message}`); return; }
      console.warn('[powerup]', e);
      return;
    }
    if (a.wildcard && !isStart) {
      a.frames++;
      const ms = performance.now() - t0;
      // First frames may include JIT warm-up; after that, any frame over budget disables it.
      if (ms > WILDCARD_BUDGET_MS && a.frames > 3) this._fallback(`took ${ms.toFixed(1)}ms`);
    }
  }

  /** Wildcard misbehaved: swap to the nearest palette effect for the remaining time. */
  _fallback(reason) {
    const a = this.active;
    const key = nearestPalette(a.pu.wildcard_idea || a.pu.compiled?.description || a.pu.name);
    console.warn(`[wildcard] "${a.pu.name}" disabled (${reason}); falling back to ${key}`);
    this.adapter.reset();
    const impl = PALETTE[key];
    a.impl = impl; a.wildcard = false;
    a.api = buildApi(this.adapter, {});
    if (impl.prop) this.adapter.setProp(impl.prop, a.pu.color);
    this._safeCall(impl.onStart, [a.api, 0, 0], true);
    this.onGlitch?.(a.pu, key, reason);
  }

  end(silent = false) {
    const a = this.active;
    if (!a) return;
    try { a.impl.onEnd?.(a.api); } catch { /* ignore */ }
    this.active = null;
    this.adapter?.reset();
    if (!silent) this.onEnd?.(a.pu);
  }
}
