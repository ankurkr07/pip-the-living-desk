// The 3D diorama: desk plane textured with the frozen frame, the Carpet Abyss with dust motes,
// warm desk-lamp key light + cool rim light + soft shadows, ACES tone mapping, subtle bloom,
// CSS2D labels, chase camera, particles, projectiles, coins and gems.

import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { CSS2DRenderer } from 'three/addons/renderers/CSS2DRenderer.js';
import { WORLD } from './objects3d.js';

const HALF = WORLD / 2;

export class World3D {
  constructor(renderer, labelRoot) {
    this.renderer = renderer;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x120c16);
    this.scene.fog = new THREE.Fog(0x120c16, 45, 95);
    this.camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 0.1, 300);
    this.camera.position.set(0, 18, 30);
    this.objects = new Map();
    this.labels = new CSS2DRenderer({ element: labelRoot });
    this.labels.setSize(innerWidth, innerHeight);
    this.labelRoot = labelRoot;

    // Lights
    this.hemi = new THREE.HemisphereLight(0xffeedd, 0x2a1a2a, 0.55);
    this.scene.add(this.hemi);
    this.key = new THREE.DirectionalLight(0xffd29a, 2.6);
    this.key.position.set(-14, 26, 12);
    this.key.castShadow = true;
    this.key.shadow.mapSize.set(2048, 2048);
    Object.assign(this.key.shadow.camera, { left: -26, right: 26, top: 26, bottom: -26, near: 1, far: 80 });
    this.key.shadow.bias = -0.0006;
    this.key.shadow.radius = 4;
    this.scene.add(this.key);
    this.rim = new THREE.DirectionalLight(0x8fbfff, 1.3);
    this.rim.position.set(16, 10, -22);
    this.scene.add(this.rim);
    this.lamp = new THREE.PointLight(0xffc27a, 40, 40, 2);
    this.lamp.position.set(-10, 14, 4);
    this.scene.add(this.lamp);
    this.pipLight = new THREE.PointLight(0xfff07a, 0, 10, 2);
    this.scene.add(this.pipLight);
    this.baseLight = { hemi: 0.55, key: 2.6, rim: 1.3, lamp: 40 };

    this._buildAbyss();
    this._initParticles();

    // Post: bloom + ACES via OutputPass
    this.composer = new EffectComposer(renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.35, 0.5, 0.86);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());

    // Chase camera state
    this.cam = { yaw: 0, pitch: 0.55, dist: 13, target: new THREE.Vector3(), shake: 0 };
    this.projectiles = [];
    this.coins = [];
    this.gems = [];
    this.cubes = [];
  }

  resize(W, H) {
    this.camera.aspect = W / H;
    this.camera.updateProjectionMatrix();
    this.composer.setSize(W, H);
    this.bloom.setSize(W, H);
    this.labels.setSize(W, H);
  }

  // ------------------------------------------------------------------
  _buildAbyss() {
    const carpet = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), new THREE.MeshStandardMaterial({ color: 0x1a1020, roughness: 1 }));
    carpet.rotation.x = -Math.PI / 2; carpet.position.y = -16;
    this.scene.add(carpet);
    const N = 500, pos = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) {
      pos[i * 3] = (Math.random() - 0.5) * 110; pos[i * 3 + 1] = -15 + Math.random() * 30; pos[i * 3 + 2] = (Math.random() - 0.5) * 110;
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.motes = new THREE.Points(g, new THREE.PointsMaterial({ color: 0xd8c8b0, size: 0.18, transparent: true, opacity: 0.5, depthWrite: false }));
    this.scene.add(this.motes);
  }

  /** Desk plane with the frozen frame (mirrored). Starts upright facing the camera for the shrink cinematic. */
  buildDesk(frame) {
    const tex = new THREE.CanvasTexture(frame);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping; tex.repeat.x = -1; tex.offset.x = 1; // mirror
    tex.anisotropy = 8;
    this.frameAspect = frame.width / frame.height;
    const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.8 });
    const desk = new THREE.Mesh(new THREE.PlaneGeometry(WORLD, WORLD / this.frameAspect), mat);
    desk.receiveShadow = true;
    this.desk = desk;
    this.deskTex = tex;
    this.scene.add(desk);
    // Thick wooden edge so it reads as a tabletop
    const edge = new THREE.Mesh(new THREE.BoxGeometry(WORLD + 0.6, 1.2, WORLD + 0.6), new THREE.MeshStandardMaterial({ color: 0x5a3a22, roughness: 0.7 }));
    edge.position.y = -0.62; edge.receiveShadow = true; edge.visible = false;
    this.deskEdge = edge;
    this.scene.add(edge);
    this.setDeskFold(0);
  }

  /** k=0: frozen frame upright facing camera; k=1: flat desk. */
  setDeskFold(k) {
    const d = this.desk;
    const e = k * k * (3 - 2 * k);
    d.rotation.x = -Math.PI / 2 * e;
    const sy = 1 + (this.frameAspect - 1) * e; // stretch to a square table as it lands
    d.scale.set(1, sy, 1);
    const h = WORLD / this.frameAspect / 2;
    d.position.set(0, h * (1 - e) + 0.001, 0);
    this.deskEdge.visible = k >= 1;
  }

  addObject(obj) { this.objects.set(obj.id, obj); this.scene.add(obj.group); }

  removeObject(id) {
    const o = this.objects.get(id);
    if (!o) return;
    this.scene.remove(o.group);
    o.dispose();
    this.objects.delete(id);
  }

  // ------------------------------------------------------------------
  // collision queries (heightfield)
  // ------------------------------------------------------------------
  surfaceAt(x, z, r = 0.35) {
    let best = { y: -Infinity, obj: null };
    if (Math.abs(x) <= HALF + r * 0.3 && Math.abs(z) <= HALF + r * 0.3) best = { y: 0, obj: null };
    for (const o of this.objects.values()) {
      if (!o.active) continue;
      if (o.contains(x, z, r * 0.5)) {
        const t = o.top;
        if (t > best.y) best = { y: t, obj: o };
      }
    }
    return best;
  }

  blockedAt(x, z, r, y) {
    for (const o of this.objects.values()) {
      if (!o.active) continue;
      if (o.top > y + 0.7 && o.yOffset < y + 1.4 && o.contains(x, z, r)) return o;
    }
    return null;
  }

  /** A free spot on the table near (x,z). */
  freeSpot(x = 0, z = 14) {
    for (let i = 0; i < 80; i++) {
      const a = i * 2.4, rr = i * 0.25;
      const px = Math.max(-HALF + 1, Math.min(HALF - 1, x + Math.cos(a) * rr)), pz = Math.max(-HALF + 1, Math.min(HALF - 1, z + Math.sin(a) * rr));
      // Check footprints directly (objects may still be underground during the rise animation).
      if (![...this.objects.values()].some(o => o.contains(px, pz, 1.2))) return new THREE.Vector3(px, 0, pz);
    }
    return new THREE.Vector3(x, 0, z);
  }

  // ------------------------------------------------------------------
  // particles (one Points cloud, CPU-updated)
  // ------------------------------------------------------------------
  _initParticles() {
    const N = 1200;
    this.pMax = N;
    this.pData = [];
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3), 3));
    geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(N * 3), 3));
    this.pGeo = geo;
    this.points = new THREE.Points(geo, new THREE.PointsMaterial({ size: 0.28, vertexColors: true, transparent: true, depthWrite: false, sizeAttenuation: true }));
    this.points.frustumCulled = false;
    this.scene.add(this.points);
    this._col = new THREE.Color();
  }

  spawnParticle(x, y, z, color, size, vx, vy, vz, life, gravity = 0) {
    if (this.pData.length >= this.pMax) this.pData.shift();
    try { this._col.set(color); } catch { this._col.set(0xffffff); }
    this.pData.push({ x, y, z, vx, vy, vz, life, max: life, r: this._col.r, g: this._col.g, b: this._col.b, gravity });
  }

  burst(x, y, z, color, n = 20, speed = 5, life = 0.8, gravity = 0) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, b = Math.random() * Math.PI - Math.PI / 2;
      this.spawnParticle(x, y, z, color, 0.2, Math.cos(a) * Math.cos(b) * speed, Math.sin(b) * speed + speed * 0.3, Math.sin(a) * Math.cos(b) * speed, life * (0.6 + Math.random() * 0.6), gravity);
    }
  }

  confetti(x, y, z, n = 120) {
    const cols = ['#ffd24a', '#ff5a6a', '#5ff6ff', '#8dff7a', '#c58bff', '#ffffff'];
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, s = 3 + Math.random() * 8;
      this.spawnParticle(x, y, z, cols[i % cols.length], 0.25, Math.cos(a) * s, 6 + Math.random() * 10, Math.sin(a) * s, 2 + Math.random() * 1.5, 12);
    }
  }

  _updateParticles(dt) {
    const pos = this.pGeo.attributes.position.array, col = this.pGeo.attributes.color.array;
    let n = 0;
    for (let i = this.pData.length - 1; i >= 0; i--) {
      const p = this.pData[i];
      p.life -= dt;
      if (p.life <= 0) { this.pData.splice(i, 1); continue; }
      p.vy -= p.gravity * dt;
      if (p.gravity) { p.vx *= Math.exp(-1.5 * dt); p.vz *= Math.exp(-1.5 * dt); }
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
    }
    for (const p of this.pData) {
      const k = Math.min(1, p.life / p.max * 2);
      pos[n * 3] = p.x; pos[n * 3 + 1] = p.y; pos[n * 3 + 2] = p.z;
      col[n * 3] = p.r * k; col[n * 3 + 1] = p.g * k; col[n * 3 + 2] = p.b * k;
      n++;
    }
    this.pGeo.setDrawRange(0, n);
    this.pGeo.attributes.position.needsUpdate = true;
    this.pGeo.attributes.color.needsUpdate = true;
  }

  // ------------------------------------------------------------------
  // projectiles (power-ups; boss volleys use their own)
  // ------------------------------------------------------------------
  spawnProjectile(x, y, z, vx, vy, vz, color, radius) {
    if (this.projectiles.length > 40) return null;
    const m = new THREE.Mesh(new THREE.SphereGeometry(Math.max(0.1, radius), 10, 8), new THREE.MeshBasicMaterial({ color }));
    m.position.set(x, y, z);
    this.scene.add(m);
    const p = { x, y, z, vx, vy, vz, color, r: radius, alive: true, life: 2.5, mesh: m, pierce: false };
    this.projectiles.push(p);
    return p;
  }

  _updateProjectiles(dt, enemies, onHit) {
    for (const p of this.projectiles) {
      if (!p.alive) continue;
      p.life -= dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      p.mesh.position.set(p.x, p.y, p.z);
      if (Math.random() < 0.5) this.spawnParticle(p.x, p.y, p.z, p.color, 0.15, 0, 0, 0, 0.3);
      if (p.life <= 0) p.alive = false;
      for (const e of enemies) {
        if (Math.hypot(e.x - p.x, e.y - p.y, e.z - p.z) < p.r + (e.r || 0.6)) {
          e.damage(); onHit?.(e, p);
          if (!p.pierce) { p.alive = false; break; }
        }
      }
      if (!p.alive) { this.scene.remove(p.mesh); p.mesh.geometry.dispose(); p.mesh.material.dispose(); }
    }
    this.projectiles = this.projectiles.filter(p => p.alive);
  }

  // ------------------------------------------------------------------
  // coins, gems, crumble cubes
  // ------------------------------------------------------------------
  addCoin(x, y, z) {
    if (!this._coinGeo) {
      this._coinGeo = new THREE.CylinderGeometry(0.32, 0.32, 0.08, 16);
      this._coinMat = new THREE.MeshStandardMaterial({ color: 0xffc83a, metalness: 0.8, roughness: 0.25, emissive: 0x553300 });
    }
    const m = new THREE.Mesh(this._coinGeo, this._coinMat);
    m.rotation.x = Math.PI / 2; m.castShadow = true;
    m.position.set(x, y + 0.6, z);
    this.scene.add(m);
    const c = { mesh: m, x, y: y + 0.6, z, alive: true, vy: 0, falling: false };
    this.coins.push(c);
    return c;
  }

  addGem(x, y, z, color = 0x7af7ff) {
    const m = new THREE.Mesh(new THREE.OctahedronGeometry(0.35), new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.8, roughness: 0.2 }));
    m.position.set(x, y + 0.7, z);
    this.scene.add(m);
    const g = { mesh: m, x, y: y + 0.7, z, alive: true };
    this.gems.push(g);
    return g;
  }

  spawnCubes(obj) {
    const n = 14;
    const mat = new THREE.MeshStandardMaterial({ color: obj.color, roughness: 0.8 });
    for (let i = 0; i < n; i++) {
      const s = 0.25 + Math.random() * 0.35;
      const m = new THREE.Mesh(new THREE.BoxGeometry(s, s, s), mat);
      m.position.set(obj.x + (Math.random() - 0.5) * obj.w, obj.top * Math.random() + 0.2, obj.z + (Math.random() - 0.5) * obj.d);
      m.castShadow = true;
      this.scene.add(m);
      this.cubes.push({ m, vx: (Math.random() - 0.5) * 4, vy: 2 + Math.random() * 4, vz: (Math.random() - 0.5) * 4, life: 3, spin: (Math.random() - 0.5) * 10 });
    }
  }

  _updateCubes(dt) {
    for (const c of this.cubes) {
      c.life -= dt; c.vy -= 25 * dt;
      c.m.position.x += c.vx * dt; c.m.position.y += c.vy * dt; c.m.position.z += c.vz * dt;
      if (c.m.position.y < 0.1 && Math.abs(c.m.position.x) < HALF && Math.abs(c.m.position.z) < HALF) { c.m.position.y = 0.1; c.vy *= -0.3; c.vx *= 0.7; c.vz *= 0.7; }
      c.m.rotation.x += c.spin * dt; c.m.rotation.z += c.spin * dt;
      if (c.life <= 0) { this.scene.remove(c.m); c.m.geometry.dispose(); }
    }
    this.cubes = this.cubes.filter(c => c.life > 0);
  }

  // ------------------------------------------------------------------
  // camera
  // ------------------------------------------------------------------
  updateChaseCamera(dt, target) {
    const c = this.cam;
    c.target.lerp(target, 1 - Math.exp(-8 * dt));
    const cp = Math.cos(c.pitch);
    const want = new THREE.Vector3(
      c.target.x + Math.sin(c.yaw) * cp * c.dist,
      c.target.y + Math.sin(c.pitch) * c.dist,
      c.target.z + Math.cos(c.yaw) * cp * c.dist,
    );
    this.camera.position.lerp(want, 1 - Math.exp(-10 * dt));
    if (c.shake > 0) {
      c.shake = Math.max(0, c.shake - dt * 1.5);
      const s = c.shake * 0.6;
      this.camera.position.x += (Math.random() - 0.5) * s;
      this.camera.position.y += (Math.random() - 0.5) * s;
    }
    this.camera.lookAt(c.target);
  }

  shake(a) { this.cam.shake = Math.min(2, this.cam.shake + a); }

  setLightsOut(on) {
    const b = this.baseLight, k = on ? 0.08 : 1;
    this.hemi.intensity = b.hemi * k; this.key.intensity = b.key * k; this.rim.intensity = b.rim * (on ? 0.3 : 1); this.lamp.intensity = b.lamp * k;
    this.pipLight.intensity = on ? 25 : 0;
  }

  update(dt, t, enemies, onHit) {
    this._updateParticles(dt);
    this._updateProjectiles(dt, enemies, onHit);
    this._updateCubes(dt);
    const p = this.motes.geometry.attributes.position;
    for (let i = 0; i < p.count; i += 3) p.setY(i, p.getY(i) + Math.sin(t + i) * dt * 0.3);
    p.needsUpdate = true;
    for (const c of this.coins) if (c.alive) { c.mesh.rotation.z = t * 3; c.mesh.position.y = c.y + Math.sin(t * 3 + c.x) * 0.1; }
    for (const g of this.gems) if (g.alive) { g.mesh.rotation.y = t * 2; g.mesh.position.y = g.y + Math.sin(t * 2.5 + g.x) * 0.15; }
  }

  render() {
    this.composer.render();
    this.labels.render(this.scene, this.camera);
  }

  dispose() {
    for (const id of [...this.objects.keys()]) this.removeObject(id);
    this.labelRoot.innerHTML = '';
    this.scene.traverse(o => {
      if (o.geometry) o.geometry.dispose();
      if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => { m.map?.dispose?.(); m.dispose(); });
    });
    this.composer.dispose?.();
  }
}
