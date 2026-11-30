// Living 3D objects of the desk dungeon: shapes built from the architect's layout,
// textured with crops of the frozen photo (top + front), tinted sides, googly eyes
// that track Pip and blink, breathing idle, wobble on landing, behaviour visuals,
// and CSS2D name tags with mood + behaviour icons.

import * as THREE from 'three';
import { CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';

export const WORLD = 40; // table is 40×40 world units; Pip is 1.6 tall
export const BEHAVIOR_ICONS = {
  solid: '🧱', bouncy: '🟢', slippery: '🧊', sticky: '🍯', cannon: '💥', conveyor: '➡️',
  hazard: '☠️', crumble: '🍪', teleporter: '🌀', floaty: '🪶',
};

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/** Map architect floor (0-1000, unmirrored) to mirrored world coordinates. */
export function floorToWorld(f, tableWidthCm, heightCm) {
  return {
    x: -(f.x / 1000 - 0.5) * WORLD,
    z: (f.z / 1000 - 0.5) * WORLD,
    w: clamp(f.w / 1000 * WORLD, 1.2, 14),
    d: clamp(f.d / 1000 * WORLD, 1.2, 14),
    rot: -(f.rotation_deg || 0) * Math.PI / 180,
    h: clamp(heightCm * WORLD / tableWidthCm, 0.25, 4.2),
  };
}

/** Crop an image_box out of the (unmirrored) frame and mirror it. Returns {tex, color}. */
export function cropTexture(frame, box) {
  const W = frame.width, H = frame.height;
  const x1 = clamp(box[0] / 1000 * W, 0, W - 2), y1 = clamp(box[1] / 1000 * H, 0, H - 2);
  const x2 = clamp(box[2] / 1000 * W, x1 + 2, W), y2 = clamp(box[3] / 1000 * H, y1 + 2, H);
  const c = document.createElement('canvas');
  c.width = 256; c.height = 256;
  const g = c.getContext('2d');
  g.translate(256, 0); g.scale(-1, 1); // mirror to match what the player saw
  g.drawImage(frame, x1, y1, x2 - x1, y2 - y1, 0, 0, 256, 256);
  // average colour for the tinted sides
  const s = document.createElement('canvas'); s.width = s.height = 4;
  const sg = s.getContext('2d'); sg.drawImage(c, 0, 0, 4, 4);
  const d = sg.getImageData(0, 0, 4, 4).data;
  let r = 0, gg = 0, b = 0;
  for (let i = 0; i < d.length; i += 4) { r += d[i]; gg += d[i + 1]; b += d[i + 2]; }
  const n = d.length / 4;
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return { tex, color: new THREE.Color(`rgb(${Math.round(r / n)},${Math.round(gg / n)},${Math.round(b / n)})`) };
}

function canvasTex(draw, size = 128, repeat = false) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  draw(c.getContext('2d'), size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; }
  return t;
}

const TEX = {};
function sharedTextures() {
  if (TEX.arrows) return TEX;
  TEX.arrows = canvasTex((g, s) => {
    g.fillStyle = 'rgba(30,30,40,0.55)'; g.fillRect(0, 0, s, s);
    g.fillStyle = '#ffd24a';
    for (const y of [s * 0.25, s * 0.75]) {
      g.beginPath(); g.moveTo(s * 0.2, y - s * 0.15); g.lineTo(s * 0.6, y); g.lineTo(s * 0.2, y + s * 0.15); g.lineTo(s * 0.3, y); g.closePath(); g.fill();
    }
  }, 128, true);
  TEX.shine = canvasTex((g, s) => {
    const gr = g.createLinearGradient(0, 0, s, 0);
    gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.45, 'rgba(255,255,255,0)');
    gr.addColorStop(0.5, 'rgba(220,245,255,0.85)'); gr.addColorStop(0.55, 'rgba(255,255,255,0)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = 'rgba(170,225,255,0.25)'; g.fillRect(0, 0, s, s);
    g.fillStyle = gr; g.fillRect(0, 0, s, s);
  }, 128, true);
  TEX.swirl = canvasTex((g, s) => {
    g.translate(s / 2, s / 2);
    for (let i = 0; i < 160; i++) {
      const a = i * 0.25, r = i / 160 * s * 0.48;
      g.fillStyle = `hsla(${270 + i % 40},90%,${50 + (i % 3) * 10}%,0.8)`;
      g.beginPath(); g.arc(Math.cos(a) * r, Math.sin(a) * r, 3 + i / 40, 0, Math.PI * 2); g.fill();
    }
  });
  TEX.cracks = canvasTex((g, s) => {
    g.strokeStyle = 'rgba(40,20,10,0.8)'; g.lineWidth = 3;
    for (let i = 0; i < 6; i++) {
      g.beginPath(); let x = s / 2, y = s / 2; g.moveTo(x, y);
      for (let k = 0; k < 5; k++) { x += (Math.random() - 0.5) * s * 0.35; y += (Math.random() - 0.5) * s * 0.35; g.lineTo(x, y); }
      g.stroke();
    }
  });
  TEX.goo = canvasTex((g, s) => {
    g.fillStyle = 'rgba(120,220,80,0.55)';
    for (let i = 0; i < 14; i++) { g.beginPath(); g.arc(Math.random() * s, Math.random() * s, 8 + Math.random() * 16, 0, Math.PI * 2); g.fill(); }
  });
  return TEX;
}

export class LivingObject3D {
  /**
   * data: normalized architect object. frame: frozen frame canvas.
   * opts: { tableWidthCm, isBoss, isTreasure }
   */
  constructor(data, frame, opts) {
    this.data = data;
    this.id = data.id;
    this.isBoss = !!opts.isBoss;
    this.isTreasure = !!opts.isTreasure;
    const m = floorToWorld(data.floor, opts.tableWidthCm, data.height_cm);
    this.x = m.x; this.z = m.z; this.w = m.w; this.d = m.d; this.h = m.h; this.rot = m.rot;
    this.shape = data.shape;
    this.behavior = data.behavior;
    this.params = data.params || {};
    this.yOffset = 0;        // boss rising, sinking, spawn animation
    this.heightScale = 1;    // boss squat, object_grows
    this.active = true;      // false while crumbled / removed
    this.wobble = 0;
    this.surprise = 0;
    this.blinkT = 1 + Math.random() * 3; this.blink = 0;
    this.eyesOpen = 1;
    this.redEyes = false;
    this.mood = data.mood || '🙂';
    this.crumbleT = 0; this.broken = 0;
    this.lastX = this.x; this.lastZ = this.z; this.lastTop = this.h;
    this.slide = null;       // reality-sync move animation
    this.group = new THREE.Group();
    this.group.position.set(this.x, 0, this.z);
    this.group.rotation.y = this.rot;
    this.cos = Math.cos(this.rot); this.sin = Math.sin(this.rot);
    this._build(frame);
  }

  get top() { return this.active ? this.yOffset + this.h * this.heightScale : -Infinity; }
  get radius() { return Math.max(this.w, this.d) / 2; }

  /** Is world point (x,z) over this object's footprint (expanded by margin)? */
  contains(x, z, margin = 0) {
    const dx = x - this.x, dz = z - this.z;
    // rotate into local frame (inverse of group rotation about y)
    const lx = dx * this.cos - dz * this.sin;
    const lz = dx * this.sin + dz * this.cos;
    if (this.shape === 'cylinder' || this.shape === 'sphere') {
      const rx = this.w / 2 + margin, rz = this.d / 2 + margin;
      return (lx * lx) / (rx * rx) + (lz * lz) / (rz * rz) <= 1;
    }
    return Math.abs(lx) <= this.w / 2 + margin && Math.abs(lz) <= this.d / 2 + margin;
  }

  _build(frame) {
    const { tex, color } = frame ? cropTexture(frame, this.data.image_box) : { tex: null, color: new THREE.Color(0x998877) };
    this.tex = tex;
    this.color = color;
    const side = new THREE.MeshStandardMaterial({ color: color.clone().multiplyScalar(0.8), roughness: 0.75, flatShading: false });
    const photo = new THREE.MeshStandardMaterial({ map: tex, color: 0xffffff, roughness: 0.6 });
    const w = this.w, d = this.d, h = this.h;
    let mesh;
    if (this.shape === 'cylinder') {
      const seg = this.params.sides >= 3 && this.params.sides <= 8 ? this.params.sides : 28;
      const geo = new THREE.CylinderGeometry(0.5, 0.5, 1, seg);
      mesh = new THREE.Mesh(geo, [photo, photo, side]);
      mesh.scale.set(w, h, d);
    } else if (this.shape === 'sphere') {
      mesh = new THREE.Mesh(new THREE.SphereGeometry(0.5, 24, 16), photo);
      mesh.scale.set(w, h, d);
    } else {
      // box & flat: [+x, -x, +y(top), -y, +z(front), -z]
      mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), [side, side, photo, side, photo, side]);
      mesh.scale.set(w, h, d);
    }
    mesh.position.y = h / 2;
    mesh.castShadow = true; mesh.receiveShadow = true;
    this.body = mesh;
    this.group.add(mesh);
    this.baseScale = mesh.scale.clone();

    this._buildBehavior();
    this._buildEyes();
    this._buildLabel();
    if (this.isTreasure) this._buildTreasureGlow();
  }

  _buildBehavior() {
    const T = sharedTextures();
    const w = this.w, d = this.d;
    const round = this.shape === 'cylinder' || this.shape === 'sphere';
    const geo = round ? new THREE.CircleGeometry(0.5, 32) : new THREE.PlaneGeometry(1, 1);
    let mat = null;
    switch (this.behavior) {
      case 'bouncy': mat = new THREE.MeshBasicMaterial({ color: 0x6bff6b, transparent: true, opacity: 0.35, depthWrite: false }); break;
      case 'slippery': mat = new THREE.MeshBasicMaterial({ map: T.shine.clone(), transparent: true, opacity: 0.9, depthWrite: false }); mat.map.needsUpdate = true; break;
      case 'sticky': mat = new THREE.MeshBasicMaterial({ map: T.goo, transparent: true, depthWrite: false }); break;
      case 'conveyor': mat = new THREE.MeshBasicMaterial({ map: T.arrows.clone(), transparent: true, depthWrite: false }); mat.map.needsUpdate = true; mat.map.repeat.set(Math.max(1, Math.round(w / 1.5)), 1); break;
      case 'hazard': mat = new THREE.MeshBasicMaterial({ color: 0xff2a2a, transparent: true, opacity: 0.4, depthWrite: false }); break;
      case 'crumble': mat = new THREE.MeshBasicMaterial({ map: T.cracks, transparent: true, depthWrite: false }); break;
      case 'teleporter': mat = new THREE.MeshBasicMaterial({ map: T.swirl, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }); break;
      case 'floaty': mat = new THREE.MeshBasicMaterial({ color: 0xbfe8ff, transparent: true, opacity: 0.25, depthWrite: false }); break;
    }
    if (mat) {
      const p = new THREE.Mesh(geo, mat);
      p.rotation.x = -Math.PI / 2;
      p.scale.set(round ? w : w * 0.98, round ? d : d * 0.98, 1);
      p.position.y = this.h + 0.03;
      this.topFx = p;
      this.group.add(p);
    }
    if (this.behavior === 'cannon') {
      const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.75, 0.7, 16, 1, true), new THREE.MeshStandardMaterial({ color: 0x2a2a30, metalness: 0.6, roughness: 0.4, side: THREE.DoubleSide }));
      ring.position.y = this.h + 0.35; ring.castShadow = true;
      const glow = new THREE.Mesh(new THREE.CircleGeometry(0.58, 16), new THREE.MeshBasicMaterial({ color: 0xff7a1a, transparent: true, opacity: 0.6 }));
      glow.rotation.x = -Math.PI / 2; glow.position.y = this.h + 0.05;
      this.group.add(ring, glow);
      this.cannonParts = { ring, glow };
    }
    if (this.behavior === 'floaty') {
      const pts = new Float32Array(30 * 3);
      for (let i = 0; i < 30; i++) { pts[i * 3] = (Math.random() - 0.5) * this.w; pts[i * 3 + 1] = this.h + Math.random() * 3; pts[i * 3 + 2] = (Math.random() - 0.5) * this.d; }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pts, 3));
      this.sparkles = new THREE.Points(g, new THREE.PointsMaterial({ color: 0xdff6ff, size: 0.15, transparent: true, opacity: 0.85, depthWrite: false }));
      this.group.add(this.sparkles);
    }
  }

  _buildEyes() {
    const r = clamp(Math.min(this.w, this.d) * 0.14, 0.26, 0.7);
    this.eyeR = r;
    this.eyes = [];
    const white = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.25 });
    this.pupilMat = new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.2, emissive: 0x000000 });
    for (const s of [-1, 1]) {
      const eg = new THREE.Group();
      const ew = new THREE.Mesh(new THREE.SphereGeometry(r, 16, 12), white);
      ew.castShadow = true;
      eg.add(ew);
      const pupil = new THREE.Mesh(new THREE.SphereGeometry(r * 0.52, 12, 10), this.pupilMat);
      pupil.position.z = r * 0.62;
      eg.add(pupil);
      eg.position.set(s * r * 1.12, this.h + r * 0.55, Math.min(this.d / 2 - r * 0.4, this.d * 0.3));
      this.group.add(eg);
      this.eyes.push({ g: eg, white: ew, pupil, jx: 0, jy: 0, vx: 0, vy: 0 });
    }
  }

  _buildLabel() {
    const div = document.createElement('div');
    div.className = `obj-label${this.isBoss ? ' boss' : ''}${this.isTreasure ? ' treasure' : ''}`;
    this.labelEl = div;
    this.label = new CSS2DObject(div);
    this.label.position.set(0, this.h + this.eyeR * 2 + 0.9, 0);
    this.group.add(this.label);
    this.refreshLabel();
  }

  refreshLabel(hint) {
    const icon = BEHAVIOR_ICONS[this.behavior] || '';
    const extra = this.isTreasure ? (this.unlocked ? ' 🔓' : ' 🔒') : this.isBoss ? ' 👑' : '';
    this.labelEl.innerHTML = `${this.mood} ${escapeHtml(this.data.name)}<span class="ic">${icon}${extra}</span>${hint ? `<span class="hint">${escapeHtml(hint)}</span>` : ''}`;
  }

  setNear(on, hint) {
    this.labelEl.classList.toggle('near', on);
    if (on !== this._near || hint !== this._hint) { this._near = on; this._hint = hint; this.refreshLabel(on ? hint : ''); }
  }

  _buildTreasureGlow() {
    const light = new THREE.PointLight(0xffc83a, 3, 8, 2);
    light.position.y = this.h + 1;
    this.group.add(light);
    this.treasureLight = light;
    const ring = new THREE.Mesh(new THREE.TorusGeometry(Math.max(this.w, this.d) * 0.62, 0.08, 8, 40), new THREE.MeshBasicMaterial({ color: 0xffd24a }));
    ring.rotation.x = Math.PI / 2; ring.position.y = 0.1;
    this.group.add(ring);
    this.treasureRing = ring;
  }

  /** Called every frame. pip: THREE.Vector3 (world). */
  update(dt, t, pip) {
    this.lastX = this.x; this.lastZ = this.z; this.lastTop = this.top;
    // Reality-sync slide
    if (this.slide) {
      const s = this.slide;
      s.t += dt;
      const k = Math.min(1, s.t / s.dur), e = k * k * (3 - 2 * k);
      this.x = s.fx + (s.tx - s.fx) * e; this.z = s.fz + (s.tz - s.fz) * e;
      this.rot = s.fr + (s.tr - s.fr) * e;
      this.cos = Math.cos(this.rot); this.sin = Math.sin(this.rot);
      this.surprise = 1;
      if (k >= 1) this.slide = null;
    }
    this.group.position.set(this.x, this.yOffset, this.z);
    this.group.rotation.y = this.rot;

    // Breathing + wobble
    this.wobble *= Math.exp(-3 * dt);
    this.surprise *= Math.exp(-1.2 * dt);
    const breathe = 1 + Math.sin(t * 2 + this.x) * 0.015;
    const wob = Math.sin(t * 24) * 0.07 * this.wobble;
    this.body.scale.set(this.baseScale.x * (1 + wob), this.baseScale.y * breathe * this.heightScale, this.baseScale.z * (1 - wob));
    this.body.position.y = this.h * this.heightScale * breathe / 2;
    const topY = this.h * this.heightScale * breathe;
    if (this.topFx) this.topFx.position.y = topY + 0.03;
    if (this.cannonParts) { this.cannonParts.ring.position.y = topY + 0.35; this.cannonParts.glow.position.y = topY + 0.05; }

    // Eyes: track Pip, googly jiggle, blink, surprise, red
    this.blinkT -= dt;
    if (this.blinkT <= 0) { this.blink = 0.13; this.blinkT = 2 + Math.random() * 4; }
    this.blink = Math.max(0, this.blink - dt);
    const local = this.group.worldToLocal(pip.clone());
    for (const e of this.eyes) {
      e.g.position.y = topY + this.eyeR * 0.55;
      const dir = local.clone().sub(e.g.position);
      dir.z = Math.max(dir.z, dir.length() * 0.25);
      dir.normalize();
      const tx = dir.x * this.eyeR * 0.5, ty = dir.y * this.eyeR * 0.5;
      e.vx += ((tx - e.jx) * 140 - e.vx * 10) * dt; e.vy += ((ty - e.jy) * 140 - e.vy * 10) * dt;
      e.jx += e.vx * dt; e.jy += e.vy * dt;
      e.pupil.position.set(e.jx, e.jy, Math.sqrt(Math.max(0, (this.eyeR * 0.62) ** 2 - e.jx * e.jx - e.jy * e.jy)) || this.eyeR * 0.3);
      const open = this.blink > 0 ? 0.12 : this.eyesOpen;
      const big = 1 + this.surprise * 0.45;
      e.g.scale.set(big * Math.max(0.01, this.eyesOpen), Math.max(0.01, open) * big, big * Math.max(0.01, this.eyesOpen));
    }
    if (this.redEyes !== this._red) {
      this._red = this.redEyes;
      this.pupilMat.color.set(this.redEyes ? 0xff1a2a : 0x111111);
      this.pupilMat.emissive.set(this.redEyes ? 0xaa0010 : 0x000000);
    }

    // Behaviour animation
    if (this.topFx) {
      const m = this.topFx.material;
      if (this.behavior === 'slippery') m.map.offset.x = (t * 0.25) % 1;
      if (this.behavior === 'conveyor') { const dir = this.params.direction === 'left' ? 1 : -1; m.map.offset.x = (t * 0.6 * dir * (this.params.power || 4) / 4) % 1; }
      if (this.behavior === 'hazard') m.opacity = 0.25 + (Math.sin(t * 5) * 0.5 + 0.5) * 0.4;
      if (this.behavior === 'teleporter') this.topFx.rotation.z = t * 1.5;
      if (this.behavior === 'bouncy') m.opacity = 0.2 + this.wobble * 0.5 + Math.sin(t * 3) * 0.05;
    }
    if (this.sparkles) {
      const p = this.sparkles.geometry.attributes.position;
      for (let i = 0; i < p.count; i++) {
        let y = p.getY(i) + dt * 0.8;
        if (y > topY + 3.5) y = topY;
        p.setY(i, y);
      }
      p.needsUpdate = true;
    }
    if (this.treasureRing) {
      this.treasureRing.rotation.z = t;
      this.treasureLight.intensity = 2.5 + Math.sin(t * 3) * 0.8;
    }
    // Crumble rebuild
    if (this.broken > 0) {
      this.broken -= dt;
      if (this.broken <= 0) this.rebuild();
    }
  }

  /** Movement this frame (for carrying Pip). */
  get delta() { return { x: this.x - this.lastX, z: this.z - this.lastZ, y: this.top - this.lastTop }; }

  crumble(spawnCubes) {
    if (!this.active) return;
    this.active = false;
    this.broken = 5;
    this.body.visible = false;
    if (this.topFx) this.topFx.visible = false;
    for (const e of this.eyes) e.g.visible = false;
    spawnCubes?.(this);
  }

  rebuild() {
    this.active = true;
    this.body.visible = true;
    if (this.topFx) this.topFx.visible = true;
    for (const e of this.eyes) e.g.visible = true;
    this.wobble = 1;
  }

  dispose() {
    this.group.traverse(o => {
      if (o.geometry) o.geometry.dispose();
      if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => m.dispose());
    });
    if (this.label) { this.label.element.remove(); this.group.remove(this.label); }
  }
}

function escapeHtml(s) { return String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }
