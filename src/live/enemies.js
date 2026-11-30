// Dust Gremlins: fuzzy little menaces that drift in every 20s and home in on Pip.
// Touching one costs a heart; power-ups beat them. Coordinates are screen px.

export class Gremlins {
  constructor() {
    this.list = [];
    this.timer = 16;
    this.enabled = true;
  }

  reset() { this.list = []; this.timer = 16; }

  spawn(W, H, u) {
    const side = Math.random() < 0.5 ? -1 : 1;
    this.list.push({
      x: side < 0 ? -u : W + u, y: H * (0.2 + Math.random() * 0.45),
      vx: 0, vy: 0, r: 0.5 * u, t: Math.random() * 10, alive: true, dying: 0, frozen: false,
    });
  }

  /** opts: { target:{x,y}, u, W, H, freeze, onPoof(x,y) } */
  update(dt, opts) {
    const { target, u } = opts;
    if (this.enabled) {
      this.timer -= dt;
      if (this.timer <= 0) {
        this.timer = 20;
        if (this.list.filter(g => g.alive).length < 4) this.spawn(opts.W, opts.H, u);
        return 'spawned';
      }
    }
    for (const g of this.list) {
      g.t += dt;
      if (!g.alive) { g.dying += dt; continue; }
      g.frozen = !!opts.freeze;
      if (g.frozen) { g.vx *= 0.9; g.vy *= 0.9; continue; }
      const dx = target.x - g.x, dy = target.y - g.y, d = Math.hypot(dx, dy) || 1;
      const sp = 1.6 * u;
      g.vx += (dx / d * sp - g.vx) * Math.min(1, dt * 1.5);
      g.vy += (dy / d * sp - g.vy) * Math.min(1, dt * 1.5);
      g.x += (g.vx + Math.sin(g.t * 2.3) * 0.6 * u) * dt;
      g.y += (g.vy + Math.cos(g.t * 3.1) * 0.5 * u) * dt;
    }
    this.list = this.list.filter(g => g.alive || g.dying < 0.5);
    return null;
  }

  kill(g) { if (g.alive) { g.alive = false; g.dying = 0; } }

  /** Enemy handles for the power-up api (y up, Pip units). */
  apiList(u) {
    return this.list.filter(g => g.alive).map(g => ({
      x: g.x / u, y: -g.y / u, z: 0,
      damage: () => this.kill(g),
      _g: g,
    }));
  }

  draw(ctx, u, t) {
    for (const g of this.list) {
      const k = g.alive ? 1 : Math.max(0, 1 - g.dying * 2);
      if (k <= 0) continue;
      ctx.save();
      ctx.translate(g.x, g.y);
      ctx.scale(k * (g.alive ? 1 : 1 + g.dying * 2), k * (g.alive ? 1 : 1 + g.dying * 2));
      ctx.globalAlpha = k;
      // fuzzy body
      const r = g.r;
      ctx.strokeStyle = g.frozen ? '#bfefff' : '#8d8794';
      ctx.lineWidth = 2;
      for (let i = 0; i < 26; i++) {
        const a = i / 26 * Math.PI * 2 + g.t * 0.6;
        const rr = r * (0.85 + Math.sin(i * 7.3 + g.t * 6) * 0.18);
        ctx.beginPath(); ctx.moveTo(Math.cos(a) * r * 0.4, Math.sin(a) * r * 0.4); ctx.lineTo(Math.cos(a) * rr * 1.15, Math.sin(a) * rr * 1.15); ctx.stroke();
      }
      ctx.fillStyle = g.frozen ? '#9fd8f0' : '#6d6873';
      ctx.beginPath(); ctx.arc(0, 0, r * 0.82, 0, Math.PI * 2); ctx.fill();
      // angry eyes
      for (const s of [-1, 1]) {
        ctx.fillStyle = '#fff';
        ctx.beginPath(); ctx.ellipse(s * r * 0.3, -r * 0.1, r * 0.22, r * 0.26, 0, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#c0182c';
        ctx.beginPath(); ctx.arc(s * r * 0.3 + Math.sin(t * 2) * r * 0.05, -r * 0.05, r * 0.11, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = '#2a2030'; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.moveTo(s * r * 0.08, -r * 0.35); ctx.lineTo(s * r * 0.52, -r * 0.48 + (s > 0 ? 0 : 0)); ctx.stroke();
      }
      ctx.strokeStyle = '#2a2030'; ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.arc(0, r * 0.45, r * 0.22, 1.15 * Math.PI, 1.85 * Math.PI); ctx.stroke();
      if (g.frozen) { ctx.fillStyle = 'rgba(200,240,255,0.35)'; ctx.beginPath(); ctx.arc(0, 0, r * 1.2, 0, Math.PI * 2); ctx.fill(); }
      ctx.restore();
    }
  }
}
