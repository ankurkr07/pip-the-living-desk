// Lightweight 2D particles on the overlay canvas: dust puffs, confetti, sparkles.

const CONFETTI = ['#ffd24a', '#ff5a6a', '#5ff6ff', '#8dff7a', '#c58bff', '#ffffff'];

export class Particles {
  constructor() { this.list = []; }

  dust(x, y, n, u) {
    for (let i = 0; i < n; i++) {
      const dir = i % 2 ? 1 : -1;
      this.list.push({
        kind: 'dust', x: x + dir * Math.random() * 0.3 * u, y: y - 2,
        vx: dir * (1 + Math.random() * 2.5) * u, vy: -(0.3 + Math.random() * 1.2) * u,
        life: 0, max: 0.45 + Math.random() * 0.3, size: (0.12 + Math.random() * 0.12) * u,
      });
    }
  }

  confetti(x, y, n, u) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, s = (3 + Math.random() * 9) * u;
      this.list.push({
        kind: 'confetti', x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 6 * u,
        life: 0, max: 1.4 + Math.random() * 1.0, size: (0.12 + Math.random() * 0.1) * u,
        color: CONFETTI[i % CONFETTI.length], rot: Math.random() * 6, vr: (Math.random() - 0.5) * 18,
      });
    }
  }

  sparkle(x, y, n, u, color = '#fff6b0') {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, s = (1 + Math.random() * 3) * u;
      this.list.push({ kind: 'spark', x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: 0, max: 0.5 + Math.random() * 0.4, size: 0.1 * u, color });
    }
  }

  /** Small floating hearts. */
  hearts(x, y, n, u) {
    for (let i = 0; i < n; i++) {
      this.list.push({ kind: 'heart', x: x + (Math.random() - 0.5) * u, y, vx: (Math.random() - 0.5) * 0.8 * u, vy: -(1 + Math.random()) * u, life: 0, max: 1.4 + Math.random() * 0.6, size: (0.25 + Math.random() * 0.15) * u, color: ['#ff6b8a', '#ff9ab0', '#ff4a7a'][i % 3] });
    }
  }

  /** Generic particle (used by the power-up api). Screen px and px/s. */
  spawn(x, y, color, size, vx, vy, life) {
    if (this.list.length > 550) return;
    this.list.push({ kind: 'api', x, y, vx, vy, life: 0, max: life, size, color });
  }

  update(dt, u) {
    const L = this.list;
    for (let i = L.length - 1; i >= 0; i--) {
      const p = L[i];
      p.life += dt;
      if (p.life >= p.max) { L.splice(i, 1); continue; }
      if (p.kind === 'confetti') { p.vy += 14 * u * dt; p.vx *= Math.pow(0.3, dt); p.vy *= Math.pow(0.5, dt); p.rot += p.vr * dt; }
      else if (p.kind === 'dust') { p.vx *= Math.pow(0.02, dt); p.vy *= Math.pow(0.1, dt); }
      else if (p.kind === 'spark') { p.vx *= Math.pow(0.1, dt); p.vy *= Math.pow(0.1, dt); }
      p.x += p.vx * dt; p.y += p.vy * dt;
    }
    if (L.length > 600) L.splice(0, L.length - 600);
  }

  draw(ctx) {
    for (const p of this.list) {
      const k = p.life / p.max;
      if (p.kind === 'heart') {
        ctx.save();
        ctx.globalAlpha = Math.min(1, (1 - k) * 2);
        ctx.fillStyle = p.color;
        ctx.font = `${Math.round(p.size * 2)}px sans-serif`;
        ctx.textAlign = 'center';
        ctx.fillText('♥', p.x + Math.sin(p.life * 5) * 4, p.y);
        ctx.restore();
      } else if (p.kind === 'dust') {
        ctx.fillStyle = `rgba(235,225,210,${0.55 * (1 - k)})`;
        ctx.beginPath(); ctx.arc(p.x, p.y, p.size * (1 + k * 1.6), 0, Math.PI * 2); ctx.fill();
      } else if (p.kind === 'confetti') {
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot);
        ctx.globalAlpha = Math.min(1, (1 - k) * 2);
        ctx.fillStyle = p.color;
        ctx.fillRect(-p.size, -p.size * 0.5, p.size * 2, p.size * Math.abs(Math.cos(p.rot * 1.3)) + 1);
        ctx.restore();
      } else {
        ctx.globalAlpha = 1 - k;
        ctx.fillStyle = p.color;
        ctx.beginPath(); ctx.arc(p.x, p.y, p.size * (1 - k * 0.5), 0, Math.PI * 2); ctx.fill();
        ctx.globalAlpha = 1;
      }
    }
  }
}
