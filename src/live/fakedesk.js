// Procedural fake desk for DEMO mode. It stands in for the webcam: a 1280×720 canvas
// drawn from DEMO_OBJECTS at their image boxes, so the whole pipeline (overlays,
// frame capture, shrink-ray textures, motion detection) works without a camera.

import { DEMO_FRAME, DEMO_OBJECTS } from '../demo-data.js';

export class FakeDesk {
  constructor(canvas) {
    this.canvas = canvas;
    canvas.width = DEMO_FRAME.w;
    canvas.height = DEMO_FRAME.h;
    this.ctx = canvas.getContext('2d');
    this.objects = DEMO_OBJECTS.map(o => ({ id: o.id, box: [...o.box], draw: o.draw }));
    this._bg = null;
    this._acc = 0;
  }

  reset() { this.objects = DEMO_OBJECTS.map(o => ({ id: o.id, box: [...o.box], draw: o.draw })); }

  /** Apply a scripted reality change (demo Reality Sync). */
  applyChange(change) {
    for (const id of change.remove || []) this.objects = this.objects.filter(o => o.id !== id);
    for (const [id, m] of Object.entries(change.move || {})) {
      const o = this.objects.find(x => x.id === id);
      if (o && m.box) o.box = [...m.box];
    }
    for (const a of change.add || []) {
      if (!this.objects.some(o => o.id === a.id)) this.objects.push({ id: a.id, box: [...a.image_box], draw: a.draw || 'box' });
    }
  }

  /** Redraw at ~20fps (steam animates). */
  update(dt, t) {
    this._acc += dt;
    if (this._acc < 0.05) return;
    this._acc = 0;
    this.draw(t);
  }

  _background() {
    const { w, h } = DEMO_FRAME;
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d');
    // Wall
    const wall = g.createLinearGradient(0, 0, 0, h * 0.45);
    wall.addColorStop(0, '#3b3346'); wall.addColorStop(1, '#5a4c5e');
    g.fillStyle = wall; g.fillRect(0, 0, w, h * 0.45);
    // Window glow
    const win = g.createRadialGradient(w * 0.78, h * 0.12, 10, w * 0.78, h * 0.12, w * 0.35);
    win.addColorStop(0, 'rgba(255,220,160,0.55)'); win.addColorStop(1, 'rgba(255,220,160,0)');
    g.fillStyle = win; g.fillRect(0, 0, w, h * 0.45);
    // Shelf with books
    g.fillStyle = '#2c2230'; g.fillRect(w * 0.06, h * 0.2, w * 0.3, h * 0.02);
    const books = ['#c0504d', '#4f81bd', '#9bbb59', '#f79646', '#8064a2'];
    for (let i = 0; i < 9; i++) {
      g.fillStyle = books[i % books.length];
      const bh = h * (0.08 + (i * 37 % 5) * 0.008);
      g.fillRect(w * 0.07 + i * w * 0.03, h * 0.2 - bh, w * 0.025, bh);
    }
    // Desk (perspective wood)
    const top = h * 0.45;
    const wood = g.createLinearGradient(0, top, 0, h);
    wood.addColorStop(0, '#8a5a35'); wood.addColorStop(1, '#b07a48');
    g.fillStyle = wood; g.fillRect(0, top, w, h - top);
    g.strokeStyle = 'rgba(60,30,10,0.25)'; g.lineWidth = 2;
    for (let i = 0; i < 14; i++) {
      const y = top + Math.pow(i / 14, 1.6) * (h - top);
      g.beginPath(); g.moveTo(0, y); g.bezierCurveTo(w * 0.3, y + 6, w * 0.7, y - 6, w, y + 3); g.stroke();
    }
    g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(0, top, w, 6);
    // Lamp pool of light
    const lamp = g.createRadialGradient(w * 0.55, h * 0.75, 20, w * 0.55, h * 0.75, w * 0.5);
    lamp.addColorStop(0, 'rgba(255,230,170,0.35)'); lamp.addColorStop(1, 'rgba(255,230,170,0)');
    g.fillStyle = lamp; g.fillRect(0, top, w, h - top);
    return c;
  }

  draw(t = 0) {
    const g = this.ctx, { w, h } = DEMO_FRAME;
    if (!this._bg) this._bg = this._background();
    g.drawImage(this._bg, 0, 0);
    // Draw back-to-front by box bottom
    const objs = [...this.objects].sort((a, b) => a.box[3] - b.box[3]);
    for (const o of objs) {
      const x1 = o.box[0] / 1000 * w, y1 = o.box[1] / 1000 * h, x2 = o.box[2] / 1000 * w, y2 = o.box[3] / 1000 * h;
      const bw = x2 - x1, bh = y2 - y1, cx = (x1 + x2) / 2;
      // contact shadow
      g.fillStyle = 'rgba(40,20,5,0.35)';
      g.beginPath(); g.ellipse(cx, y2 - 2, bw * 0.55, Math.max(5, bh * 0.12), 0, 0, Math.PI * 2); g.fill();
      DRAWERS[o.draw]?.(g, x1, y1, bw, bh, t);
    }
  }
}

const rr = (g, x, y, w, h, r) => { g.beginPath(); g.roundRect(x, y, w, h, r); };

const DRAWERS = {
  phone(g, x, y, w, h) {
    rr(g, x, y, w, h, 10); g.fillStyle = '#1b1d24'; g.fill();
    rr(g, x + 6, y + 5, w - 12, h - 10, 6);
    const s = g.createLinearGradient(x, y, x + w, y + h); s.addColorStop(0, '#3a6ea8'); s.addColorStop(1, '#1d2f55');
    g.fillStyle = s; g.fill();
    g.fillStyle = 'rgba(255,255,255,0.18)'; g.beginPath(); g.moveTo(x + w * 0.2, y + 5); g.lineTo(x + w * 0.35, y + 5); g.lineTo(x + w * 0.15, y + h - 5); g.lineTo(x + w * 0.02, y + h - 5); g.fill();
  },
  samosa(g, x, y, w, h) {
    g.beginPath(); g.moveTo(x + w * 0.5, y); g.lineTo(x + w, y + h); g.lineTo(x, y + h); g.closePath();
    const s = g.createLinearGradient(x, y, x, y + h); s.addColorStop(0, '#f2b649'); s.addColorStop(1, '#b8711d');
    g.fillStyle = s; g.fill(); g.strokeStyle = '#8a4f12'; g.lineWidth = 3; g.stroke();
    g.fillStyle = 'rgba(120,60,10,0.5)';
    for (let i = 0; i < 12; i++) { g.beginPath(); g.arc(x + w * (0.3 + (i * 0.37 % 0.4)), y + h * (0.45 + (i * 0.23 % 0.45)), 2.5, 0, Math.PI * 2); g.fill(); }
  },
  chai(g, x, y, w, h, t) {
    // steam
    g.strokeStyle = 'rgba(255,255,255,0.35)'; g.lineWidth = 4;
    for (let i = 0; i < 3; i++) {
      g.beginPath();
      for (let k = 0; k <= 10; k++) { const yy = y - k * 8; const xx = x + w * (0.3 + i * 0.2) + Math.sin(t * 3 + k * 0.7 + i) * 6; k ? g.lineTo(xx, yy) : g.moveTo(xx, yy); }
      g.stroke();
    }
    g.beginPath(); g.moveTo(x, y + 6); g.lineTo(x + w, y + 6); g.lineTo(x + w * 0.88, y + h); g.lineTo(x + w * 0.12, y + h); g.closePath();
    g.fillStyle = 'rgba(235,240,245,0.85)'; g.fill();
    g.beginPath(); g.moveTo(x + w * 0.03, y + h * 0.18); g.lineTo(x + w * 0.97, y + h * 0.18); g.lineTo(x + w * 0.88, y + h - 4); g.lineTo(x + w * 0.12, y + h - 4); g.closePath();
    g.fillStyle = '#b5763c'; g.fill();
    g.fillStyle = '#e8e4dc'; g.beginPath(); g.ellipse(x + w / 2, y + 6, w / 2, 8, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#9c6230'; g.beginPath(); g.ellipse(x + w / 2, y + h * 0.18, w * 0.47, 6, 0, 0, Math.PI * 2); g.fill();
  },
  cable(g, x, y, w, h) {
    g.strokeStyle = '#f4f4f4'; g.lineWidth = 7; g.lineCap = 'round';
    g.beginPath();
    for (let i = 0; i <= 40; i++) { const xx = x + (i / 40) * w; const yy = y + h * 0.5 + Math.sin(i * 0.9) * h * 0.35; i ? g.lineTo(xx, yy) : g.moveTo(xx, yy); }
    g.stroke();
    g.fillStyle = '#ddd'; rr(g, x + w - 20, y + h * 0.25, 22, h * 0.5, 4); g.fill();
  },
  stapler(g, x, y, w, h) {
    rr(g, x, y + h * 0.55, w, h * 0.45, 8); g.fillStyle = '#2a2a2e'; g.fill();
    g.beginPath(); g.moveTo(x + 4, y + h * 0.55); g.lineTo(x + w * 0.15, y); g.lineTo(x + w, y + h * 0.15); g.lineTo(x + w, y + h * 0.55); g.closePath();
    g.fillStyle = '#c4302b'; g.fill();
    g.fillStyle = 'rgba(255,255,255,0.25)'; g.fillRect(x + w * 0.2, y + h * 0.08, w * 0.7, 4);
  },
  sticky(g, x, y, w, h) {
    g.save(); g.translate(x + w / 2, y + h / 2); g.rotate(-0.06);
    g.fillStyle = '#ffe95a'; g.fillRect(-w / 2, -h / 2, w, h);
    g.fillStyle = 'rgba(0,0,0,0.08)'; g.fillRect(-w / 2, -h / 2, w, h * 0.15);
    g.fillStyle = '#5a4a10'; g.font = `${Math.round(h * 0.28)}px Fredoka, sans-serif`; g.textAlign = 'center';
    g.fillText('buy milk ♥', 0, h * 0.18);
    g.restore();
  },
  coins(g, x, y, w, h) {
    for (const [ox, oy] of [[0.3, 0.55], [0.7, 0.45]]) {
      g.beginPath(); g.ellipse(x + w * ox, y + h * oy, w * 0.3, h * 0.42, 0, 0, Math.PI * 2);
      g.fillStyle = '#d9a72e'; g.fill(); g.strokeStyle = '#8a6510'; g.lineWidth = 2; g.stroke();
      g.fillStyle = 'rgba(255,255,255,0.35)'; g.beginPath(); g.ellipse(x + w * ox - 4, y + h * oy - 3, w * 0.1, h * 0.12, 0, 0, Math.PI * 2); g.fill();
    }
  },
  wallet(g, x, y, w, h) {
    rr(g, x, y, w, h, 12); g.fillStyle = '#6b3f22'; g.fill();
    rr(g, x + 5, y + 5, w - 10, h - 10, 9); g.strokeStyle = '#d9a76a'; g.setLineDash([5, 4]); g.lineWidth = 2; g.stroke(); g.setLineDash([]);
    g.fillStyle = '#f5f0e6'; g.fillRect(x + w * 0.15, y - 8, w * 0.35, 12);
  },
  eraser(g, x, y, w, h) {
    rr(g, x, y, w, h, 6); g.fillStyle = '#f08aa0'; g.fill();
    g.fillStyle = '#4f81bd'; g.fillRect(x + w * 0.55, y, w * 0.45, h);
  },
  box(g, x, y, w, h) { rr(g, x, y, w, h, 6); g.fillStyle = '#888'; g.fill(); },
};
