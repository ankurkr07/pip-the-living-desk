// The Home Cloud: a small magical floating ledge where Pip starts and parachutes back to.
// It gives Pip somewhere to stand when no hand is in view; every goal needs your hands.

export class HomeCloud {
  constructor() {
    this.x = 0; this.baseY = 0; this.y = 0; this.w = 0; this.vy = 0;
    this.colliders = [];
  }

  layout(W, H, u) {
    this.u = u;
    this.w = 4.6 * u;
    this.x = Math.max(this.w * 0.7, W * 0.16);
    this.baseY = H * 0.58;
    this.update(0, 0);
  }

  update(dt, t) {
    const u = this.u, amp = 0.25 * u, w = 0.9;
    const ny = this.baseY + Math.sin(t * w) * amp;
    this.vy = Math.cos(t * w) * amp * w;
    this.y = ny;
    const hw = this.w / 2, top = this.y;
    // Flat walkable top so Pip doesn't slide off rounded edges.
    this.colliders = [{
      kind: 'poly', home: true,
      pts: [{ x: this.x - hw, y: top }, { x: this.x + hw, y: top }, { x: this.x + hw - 0.4 * u, y: top + 0.7 * u }, { x: this.x - hw + 0.4 * u, y: top + 0.7 * u }],
      vel: { x: 0, y: this.vy },
    }];
  }

  draw(ctx, t) {
    const u = this.u, hw = this.w / 2, top = this.y;
    ctx.save();
    // Soft underside shading
    ctx.fillStyle = 'rgba(150,180,230,0.5)';
    ctx.beginPath(); ctx.ellipse(this.x, top + 0.8 * u, hw * 0.85, 0.28 * u, 0, 0, Math.PI * 2); ctx.fill();
    // Puffs: their tops sit right at the walkable line so Pip stands ON the cloud.
    ctx.shadowColor = 'rgba(190,225,255,0.9)'; ctx.shadowBlur = 16;
    ctx.fillStyle = '#fbfdff';
    const n = 6;
    for (let i = 0; i < n; i++) {
      const fx = -hw + (i + 0.5) * (this.w / n);
      const r = (0.42 + 0.12 * Math.sin(i * 2.3)) * u;
      ctx.beginPath();
      ctx.arc(this.x + fx, top + r * 0.95 + Math.sin(t * 2 + i) * 0.02 * u, r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.beginPath();
    ctx.roundRect(this.x - hw, top + 0.12 * u, this.w, 0.55 * u, 0.28 * u);
    ctx.fill();
    ctx.shadowBlur = 0;
    // Sparkle so it reads as magical
    ctx.fillStyle = `rgba(255,255,255,${0.5 + Math.sin(t * 3) * 0.4})`;
    ctx.beginPath(); ctx.arc(this.x + hw * 0.55, top + 0.25 * u, 0.06 * u, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }
}
