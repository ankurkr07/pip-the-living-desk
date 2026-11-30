// 2D overlay canvas drawn on top of the live video: hand glow outlines, Pip's blob
// shadow, goal star + path hint, and the debug collider view.
// (Phase 2 adds googly eyes and role outlines on real objects here.)

import { colliderTopAt } from './physics2d.js';

const FINGER_CHAINS = [[0, 1, 2, 3, 4], [5, 6, 7, 8], [9, 10, 11, 12], [13, 14, 15, 16], [17, 18, 19, 20]];

export class Overlay2D {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    // Hands are drawn on their own layer so the outline trick (destination-out) can't erase anything else.
    this.handLayer = document.createElement('canvas');
    this.hctx = this.handLayer.getContext('2d');
    this.dpr = 1;
  }

  resize(W, H) {
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    for (const c of [this.canvas, this.handLayer]) {
      c.width = Math.round(W * this.dpr); c.height = Math.round(H * this.dpr);
    }
    this.W = W; this.H = H;
  }

  begin() {
    const { ctx, dpr } = this;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, this.W, this.H);
  }

  /** Soft cyan glow outline around the union of each hand's colliders. */
  drawHands(hands, t) {
    if (!hands.length) return;
    const g = this.hctx, dpr = this.dpr;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, this.W, this.H);
    g.lineCap = 'round'; g.lineJoin = 'round';

    const shapes = (h, pad, mode) => {
      g.globalCompositeOperation = mode;
      if (h.source === 'mouse') {
        const p = h.paddle;
        g.beginPath();
        g.roundRect(p.x - p.hw - p.hh - pad, p.y - p.hh - pad, (p.hw + p.hh) * 2 + pad * 2, p.hh * 2 + pad * 2, p.hh + pad);
        g.fill();
        return;
      }
      const P = h.pts, r = h.scale * 0.11;
      g.lineWidth = r * 2 + pad * 2;
      for (const chain of FINGER_CHAINS) {
        g.beginPath();
        chain.forEach((i, k) => (k ? g.lineTo(P[i].x, P[i].y) : g.moveTo(P[i].x, P[i].y)));
        g.stroke();
      }
      g.beginPath();
      [0, 5, 9, 13, 17].forEach((i, k) => (k ? g.lineTo(P[i].x, P[i].y) : g.moveTo(P[i].x, P[i].y)));
      g.closePath(); g.fill(); if (pad > 0) { g.lineWidth = pad * 2; g.stroke(); }
    };

    const pulse = 0.75 + Math.sin(t * 3) * 0.15;
    for (const h of hands) {
      const col = h.fist ? '255,120,160' : h.pinch ? '255,230,120' : '95,246,255';
      g.fillStyle = g.strokeStyle = `rgba(${col},${pulse})`;
      g.shadowColor = `rgba(${col},1)`; g.shadowBlur = 14;
      shapes(h, 3, 'source-over');
      g.shadowBlur = 0;
      g.fillStyle = g.strokeStyle = '#000';
      shapes(h, 0, 'destination-out');
      g.globalCompositeOperation = 'source-over';
      g.fillStyle = g.strokeStyle = `rgba(${col},0.09)`;
      shapes(h, 0, 'source-over');
    }
    g.globalCompositeOperation = 'source-over';
    this.ctx.drawImage(this.handLayer, 0, 0, this.W, this.H);
  }

  /** Blob shadow on whatever surface is under Pip. */
  drawShadow(body, colliders, u) {
    let best = null;
    for (const c of colliders) {
      const y = colliderTopAt(c, body.x);
      if (y !== null && y >= body.y - 2 && (best === null || y < best)) best = y;
    }
    if (best === null) return;
    const h = (best - body.y) / u;
    const k = 1 / (1 + h * 0.35);
    const ctx = this.ctx;
    ctx.save();
    ctx.fillStyle = `rgba(0,0,0,${0.35 * k})`;
    ctx.beginPath();
    ctx.ellipse(body.x, best + 1, 0.55 * u * k + 2, 0.14 * u * k + 1, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  /** Golden pulsing star goal and a dashed path hint from Pip. */
  drawGoal(goal, from, t, u) {
    if (!goal) return;
    const ctx = this.ctx;
    const gy = goal.y + Math.sin(t * 2.4) * 0.15 * u;
    const pulse = 1 + Math.sin(t * 5) * 0.08;
    const appear = Math.min(1, goal.age * 3);

    // Path hint
    ctx.save();
    ctx.setLineDash([6, 9]);
    ctx.lineDashOffset = -t * 30;
    ctx.strokeStyle = 'rgba(255,215,90,0.55)';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    const mx = (from.x + goal.x) / 2, my = Math.min(from.y, gy) - 1.5 * u;
    ctx.moveTo(from.x, from.y);
    ctx.quadraticCurveTo(mx, my, goal.x, gy);
    ctx.stroke();
    ctx.restore();

    // Glow
    ctx.save();
    ctx.translate(goal.x, gy);
    ctx.scale(appear * pulse, appear * pulse);
    const R = goal.r;
    const grd = ctx.createRadialGradient(0, 0, 0, 0, 0, R * 2.4);
    grd.addColorStop(0, 'rgba(255,230,120,0.55)'); grd.addColorStop(1, 'rgba(255,200,60,0)');
    ctx.fillStyle = grd;
    ctx.beginPath(); ctx.arc(0, 0, R * 2.4, 0, Math.PI * 2); ctx.fill();
    // Pulsing golden ring
    ctx.strokeStyle = `rgba(255,210,74,${0.5 + Math.sin(t * 5) * 0.3})`;
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(0, 0, R * 1.35, 0, Math.PI * 2); ctx.stroke();
    // Star
    ctx.rotate(Math.sin(t * 1.5) * 0.25);
    starPath(ctx, R, R * 0.45);
    ctx.fillStyle = '#ffd84a'; ctx.shadowColor = '#ffb800'; ctx.shadowBlur = 18; ctx.fill();
    ctx.shadowBlur = 0; ctx.lineWidth = 3; ctx.strokeStyle = '#b86a00'; ctx.stroke();
    // little face
    ctx.fillStyle = '#4a2800';
    ctx.beginPath(); ctx.arc(-R * 0.2, -R * 0.05, R * 0.08, 0, Math.PI * 2); ctx.arc(R * 0.2, -R * 0.05, R * 0.08, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(0, R * 0.08, R * 0.14, 0.15 * Math.PI, 0.85 * Math.PI); ctx.lineWidth = 2; ctx.strokeStyle = '#4a2800'; ctx.stroke();
    ctx.restore();
  }

  /**
   * Living objects: role effects, googly eyes (pupils track Pip, random blinks),
   * name tag + mood emoji, golden outline on the goal object.
   */
  drawObjects(objects, pip, t, goalId, u, dt) {
    const ctx = this.ctx;
    for (const o of objects.values()) {
      if (!o.cur || o.alpha <= 0.01) continue;
      const b = o.cur, w = b.x2 - b.x1, h = b.y2 - b.y1;
      ctx.save();
      ctx.globalAlpha = o.alpha;
      this._roleEffect(o, b, w, h, t, u);
      if (o.id === goalId) {
        const p = 0.6 + Math.sin(t * 5) * 0.4;
        ctx.strokeStyle = `rgba(255,210,74,${0.55 + p * 0.45})`;
        ctx.lineWidth = 3 + p * 2;
        ctx.shadowColor = '#ffc83a'; ctx.shadowBlur = 18;
        ctx.beginPath(); ctx.roundRect(b.x1 - 4, b.y1 - 4, w + 8, h + 8, 10); ctx.stroke();
        ctx.shadowBlur = 0;
      }

      // Googly eyes sitting on the top-centre of the box.
      const r = Math.max(8, Math.min(24, Math.min(w, h) * 0.2 + 4)) * (1 + o.wobble * 0.15);
      const cx = (b.x1 + b.x2) / 2, cy = b.y1 + Math.sin(t * 3 + cx) * 1.5;
      const dx = pip.x - cx, dy = pip.y - cy, d = Math.hypot(dx, dy) || 1;
      const tx = dx / d * r * 0.42, ty = dy / d * r * 0.42;
      const P = o.pupil;
      const step = Math.min(dt || 0.016, 0.05);
      P.vx += ((tx - P.x) * 120 - P.vx * 9 - o.vel.x * 0.4) * step;
      P.vy += ((ty - P.y) * 120 - P.vy * 9 - o.vel.y * 0.4) * step;
      P.x += P.vx * step; P.y += P.vy * step;
      const lim = r * 0.48, pl = Math.hypot(P.x, P.y);
      if (pl > lim) { P.x *= lim / pl; P.y *= lim / pl; }
      const open = o.blink > 0 ? 0.12 : 1;
      for (const s of [-1, 1]) {
        const ex = cx + s * r * 1.08, ey = cy;
        ctx.fillStyle = '#fff';
        ctx.strokeStyle = '#1a1220'; ctx.lineWidth = Math.max(1.5, r * 0.12);
        ctx.beginPath(); ctx.ellipse(ex, ey, r, r * open, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        if (open > 0.5) {
          ctx.fillStyle = '#120a10';
          ctx.beginPath(); ctx.arc(ex + P.x, ey + P.y, r * 0.48, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = 'rgba(255,255,255,0.85)';
          ctx.beginPath(); ctx.arc(ex + P.x - r * 0.15, ey + P.y - r * 0.17, r * 0.13, 0, Math.PI * 2); ctx.fill();
        }
      }

      // Name tag + mood
      const label = `${o.mood} ${o.name}`;
      ctx.font = '600 13px Fredoka, sans-serif';
      const tw = ctx.measureText(label).width + 16;
      const ty2 = cy - r - 14;
      ctx.fillStyle = 'rgba(20,12,30,0.75)';
      ctx.beginPath(); ctx.roundRect(cx - tw / 2, ty2 - 11, tw, 21, 10); ctx.fill();
      ctx.fillStyle = o.id === goalId ? '#ffd24a' : '#fff8ee';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(label, cx, ty2 + 0.5);
      ctx.restore();
    }
  }

  _roleEffect(o, b, w, h, t, u) {
    const ctx = this.ctx;
    switch (o.role) {
      case 'lava': {
        const g = ctx.createLinearGradient(0, b.y1 - u, 0, b.y1 + h * 0.3);
        g.addColorStop(0, 'rgba(255,90,30,0)'); g.addColorStop(1, 'rgba(255,90,30,0.35)');
        ctx.fillStyle = g; ctx.fillRect(b.x1, b.y1 - u, w, u + h * 0.3);
        ctx.strokeStyle = 'rgba(255,140,60,0.55)'; ctx.lineWidth = 2;
        for (let i = 0; i < 4; i++) {
          const x0 = b.x1 + (i + 0.5) * w / 4;
          ctx.beginPath();
          for (let k = 0; k <= 8; k++) {
            const yy = b.y1 - (k / 8) * u * 1.1 - ((t * 30 + i * 13) % 12);
            const xx = x0 + Math.sin(t * 6 + k * 0.9 + i) * 4;
            k ? ctx.lineTo(xx, yy) : ctx.moveTo(xx, yy);
          }
          ctx.stroke();
        }
        ctx.strokeStyle = 'rgba(255,70,30,0.8)'; ctx.lineWidth = 3; ctx.shadowColor = '#ff4a1a'; ctx.shadowBlur = 14;
        ctx.beginPath(); ctx.moveTo(b.x1, b.y1); ctx.lineTo(b.x2, b.y1); ctx.stroke(); ctx.shadowBlur = 0;
        break;
      }
      case 'ice': {
        ctx.strokeStyle = 'rgba(170,230,255,0.85)'; ctx.lineWidth = 2.5; ctx.shadowColor = '#9fe4ff'; ctx.shadowBlur = 10;
        ctx.strokeRect(b.x1, b.y1, w, h);
        ctx.shadowBlur = 0; ctx.fillStyle = 'rgba(220,245,255,0.9)';
        for (let x = b.x1 + 6; x < b.x2 - 4; x += 12) {
          const hh = 4 + ((x * 7) % 5);
          ctx.beginPath(); ctx.moveTo(x - 3, b.y1); ctx.lineTo(x, b.y1 + hh); ctx.lineTo(x + 3, b.y1); ctx.fill();
        }
        ctx.fillStyle = 'rgba(180,230,255,0.08)'; ctx.fillRect(b.x1, b.y1, w, h);
        break;
      }
      case 'bouncy': {
        ctx.strokeStyle = 'rgba(120,255,120,0.85)'; ctx.lineWidth = 3; ctx.shadowColor = '#6bff6b'; ctx.shadowBlur = 8;
        ctx.beginPath();
        const N = 40, wob = 3 + o.wobble * 10;
        const perim = (k) => { // walk around the rect
          const p = k / N * 2 * (w + h);
          if (p < w) return [b.x1 + p, b.y1];
          if (p < w + h) return [b.x2, b.y1 + p - w];
          if (p < 2 * w + h) return [b.x2 - (p - w - h), b.y2];
          return [b.x1, b.y2 - (p - 2 * w - h)];
        };
        for (let k = 0; k <= N; k++) {
          const [x, y] = perim(k % N);
          const off = Math.sin(k * 1.3 + t * 8) * wob;
          k ? ctx.lineTo(x + off * 0.5, y + off) : ctx.moveTo(x, y + off);
        }
        ctx.closePath(); ctx.stroke(); ctx.shadowBlur = 0;
        break;
      }
      default: {
        ctx.strokeStyle = 'rgba(255,255,255,0.55)'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(b.x1 + 3, b.y1); ctx.lineTo(b.x2 - 3, b.y1); ctx.stroke();
      }
    }
  }

  /** Swirling SHRINK PORTAL. */
  drawPortal(x, y, t, u, k = 1) {
    const ctx = this.ctx;
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(k, k);
    const R = 1.6 * u;
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, R * 1.6);
    g.addColorStop(0, 'rgba(255,255,255,0.95)'); g.addColorStop(0.35, 'rgba(190,120,255,0.75)'); g.addColorStop(1, 'rgba(120,60,255,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(0, 0, R * 1.6, R * 1.9, 0, 0, Math.PI * 2); ctx.fill();
    for (let i = 0; i < 5; i++) {
      ctx.strokeStyle = i % 2 ? 'rgba(255,210,74,0.8)' : 'rgba(197,139,255,0.9)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.ellipse(0, 0, R * (0.4 + i * 0.22), R * (0.5 + i * 0.27), t * (1 + i * 0.4) * (i % 2 ? -1 : 1), 0.3, Math.PI * 1.6);
      ctx.stroke();
    }
    ctx.fillStyle = '#fff'; ctx.font = '700 13px Fredoka, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('SHRINK PORTAL', 0, -R * 2.1);
    ctx.restore();
  }

  /** Timer ring around Pip while a power-up is active. */
  drawTimerRing(x, y, frac, color, u, t) {
    const ctx = this.ctx;
    ctx.save();
    ctx.strokeStyle = 'rgba(0,0,0,0.35)'; ctx.lineWidth = 5;
    ctx.beginPath(); ctx.arc(x, y, 1.25 * u, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = color || '#ffd24a'; ctx.lineWidth = 4; ctx.shadowColor = color || '#ffd24a'; ctx.shadowBlur = 10;
    ctx.beginPath(); ctx.arc(x, y, 1.25 * u, -Math.PI / 2 + t * 0, -Math.PI / 2 + Math.PI * 2 * frac); ctx.stroke();
    ctx.restore();
  }

  /** Power-up projectiles (screen px). */
  drawProjectiles(list) {
    const ctx = this.ctx;
    for (const p of list) {
      if (!p.alive) continue;
      ctx.save();
      ctx.fillStyle = p.color; ctx.shadowColor = p.color; ctx.shadowBlur = 14;
      ctx.beginPath(); ctx.arc(p.sx, p.sy, p.sr, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }
  }

  /** Debug: landmarks, collider shapes, Pip's body box and probes. */
  drawDebug(hands, colliders, body, u) {
    const ctx = this.ctx;
    ctx.save();
    ctx.lineWidth = 1.5;
    for (const c of colliders) {
      ctx.strokeStyle = c.hand ? 'rgba(255,255,0,0.9)' : 'rgba(120,255,120,0.9)';
      ctx.beginPath();
      if (c.kind === 'poly') {
        c.pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
        ctx.closePath();
      } else {
        ctx.moveTo(c.a.x, c.a.y); ctx.lineTo(c.b.x, c.b.y);
        ctx.moveTo(c.a.x + c.r, c.a.y); ctx.arc(c.a.x, c.a.y, c.r, 0, Math.PI * 2);
      }
      ctx.stroke();
      // velocity arrow
      if (c.kind === 'poly' && c.vel) {
        const cx = c.pts.reduce((s, p) => s + p.x, 0) / c.pts.length, cy = c.pts.reduce((s, p) => s + p.y, 0) / c.pts.length;
        ctx.strokeStyle = '#f0f'; ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + c.vel.x * 0.1, cy + c.vel.y * 0.1); ctx.stroke();
      }
    }
    for (const h of hands) {
      if (!h.pts) continue;
      ctx.fillStyle = '#ff3b6b';
      for (const p of h.pts) { ctx.beginPath(); ctx.arc(p.x, p.y, 3, 0, Math.PI * 2); ctx.fill(); }
      ctx.fillStyle = '#fff'; ctx.font = '12px monospace';
      ctx.fillText(`#${h.id}${h.pinch ? ' PINCH' : ''}${h.fist ? ' FIST' : ''}`, h.pts[0].x + 8, h.pts[0].y + 16);
    }
    // Pip body
    ctx.strokeStyle = body.grounded ? '#0f0' : '#f80';
    ctx.strokeRect(body.x - body.halfW, body.y - body.height, body.halfW * 2, body.height);
    ctx.fillStyle = '#0ff';
    ctx.beginPath(); ctx.arc(body.x, body.y, 3, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }
}

export function starPath(ctx, R, r, points = 5) {
  ctx.beginPath();
  for (let i = 0; i < points * 2; i++) {
    const rad = i % 2 ? r : R;
    const a = -Math.PI / 2 + (i * Math.PI) / points;
    i ? ctx.lineTo(Math.cos(a) * rad, Math.sin(a) * rad) : ctx.moveTo(Math.cos(a) * rad, Math.sin(a) * rad);
  }
  ctx.closePath();
}
