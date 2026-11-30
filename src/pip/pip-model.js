// Pip — the shared low-poly Three.js creature (used in AR now, and in the 3D dungeon later).
//
// Model space: 1 unit ≈ Pip's body width; feet at y=0, head top at y≈1.6, facing +z.
// The caller scales `root` (AR: pixels per unit) and positions it at the feet.
//
// Hierarchy: root → spin (pivot at belly, for tumbling) → inner (facing yaw, shake)
//            → squash (squash & stretch about the feet) → parts

import * as THREE from 'three';

const COL = {
  body: 0xff9a4d, belly: 0xffe3c4, scarf: 0xe8414b, dark: 0x2a1a20, white: 0xffffff,
  tip: 0xfff07a, heroTip: 0x6ff7ff, sweat: 0x8fd8ff, star: 0xffd84a, cheek: 0xff6f8a,
};

const mat = (color, extra = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness: 0.6, metalness: 0, flatShading: true, ...extra });

function glowTexture(color = '255,240,140') {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, `rgba(${color},1)`); grd.addColorStop(0.4, `rgba(${color},.35)`); grd.addColorStop(1, `rgba(${color},0)`);
  g.fillStyle = grd; g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

function letterTexture(ch) {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d');
  g.font = 'bold 50px Fredoka, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.lineWidth = 8; g.strokeStyle = '#2a1a40'; g.strokeText(ch, 32, 34);
  g.fillStyle = '#cfe6ff'; g.fillText(ch, 32, 34);
  return new THREE.CanvasTexture(c);
}

const damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));

export class PipModel {
  constructor() {
    this.root = new THREE.Group();
    this.spin = new THREE.Group(); this.spin.position.y = 0.8; this.root.add(this.spin);
    this.inner = new THREE.Group(); this.inner.position.y = -0.8; this.spin.add(this.inner);
    this.squashG = new THREE.Group(); this.inner.add(this.squashG);

    this.t = 0;
    this.blinkT = 2 + Math.random() * 3; this.blinkLeft = 0;
    this.sq = 0; this.sqV = 0;           // squash spring
    this.walkPhase = 0;
    this._build();
    this._buildProps();
    // Body materials (for power-up tints)
    this.bodyMats = [];
    this.root.traverse(o => {
      if (o.isMesh && o.material?.color && o.material.color.getHex() === COL.body && !this.bodyMats.includes(o.material)) this.bodyMats.push(o.material);
    });
    this.tint = null;
  }

  /** Cast shadows in the 3D dungeon. */
  enableShadows(on) {
    this.root.traverse(o => { if (o.isMesh) o.castShadow = on; });
    this.chute.traverse(o => { if (o.isMesh) o.castShadow = false; });
    this.propShield.traverse(o => { if (o.isMesh) o.castShadow = false; });
  }

  /** Tint Pip's body (wildcards / freeze). null restores the original colour. */
  setTint(hex) {
    this.tint = hex;
    const c = new THREE.Color(COL.body);
    if (hex) { try { c.lerp(new THREE.Color(hex), 0.65); } catch { /* bad colour */ } }
    for (const m of this.bodyMats) m.color.copy(c);
  }

  _buildProps() {
    const P = {};
    const S = this.squashG;
    // Sword (held in the right hand)
    P.sword = new THREE.Group();
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.75, 0.03), mat(0xdde8f5, { metalness: 0.6, roughness: 0.2, emissive: 0x334455 }));
    blade.position.y = 0.45; P.sword.add(blade);
    const guard = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.05, 0.06), mat(0xc9a227)); guard.position.y = 0.07; P.sword.add(guard);
    const hilt = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.14, 6), mat(0x5a3010)); P.sword.add(hilt);
    P.sword.position.set(0, -0.26, 0.08); P.sword.rotation.x = 0.4;
    this.arms[1].add(P.sword);
    // Jetpack
    P.jetpack = new THREE.Group();
    for (const s of [-1, 1]) {
      const tank = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.42, 10), mat(0x9aa4b0, { metalness: 0.5 }));
      tank.position.set(s * 0.14, 0.58, -0.4); P.jetpack.add(tank);
      const flame = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.3, 8), new THREE.MeshBasicMaterial({ color: 0xffa040, transparent: true, opacity: 0.85 }));
      flame.rotation.x = Math.PI; flame.position.set(s * 0.14, 0.22, -0.4); flame.userData.flame = true; P.jetpack.add(flame);
    }
    S.add(P.jetpack);
    // Shield bubble
    P.shield = new THREE.Mesh(new THREE.SphereGeometry(1.05, 20, 14), new THREE.MeshBasicMaterial({ color: 0x8bd17c, transparent: true, opacity: 0.22, depthWrite: false, blending: THREE.AdditiveBlending }));
    P.shield.position.y = 0.85;
    this.propShield = P.shield;
    this.root.add(P.shield);
    // Boomerang (in hand)
    P.boomerang = new THREE.Group();
    for (const r of [0.6, -0.6]) {
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.07, 0.04), mat(0xf2f2f2)); arm.rotation.z = r; arm.position.x = Math.sign(r) * 0.12; P.boomerang.add(arm);
    }
    P.boomerang.position.set(0, -0.3, 0.1); this.arms[0].add(P.boomerang);
    // Magnet hat
    P.magnet = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.07, 6, 12, Math.PI), mat(0xe8414b));
    P.magnet.position.y = 0.56; P.magnet.rotation.z = Math.PI; this.head.add(P.magnet);
    // Fire hands
    P.fire = new THREE.Group();
    for (const a of this.arms) {
      const f = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture('255,140,40'), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
      f.scale.setScalar(0.45); f.position.set(a.position.x * 1.15, 0.36, 0.1); P.fire.add(f);
    }
    S.add(P.fire);
    // Balloon
    P.balloon = new THREE.Group();
    const ball = new THREE.Mesh(new THREE.SphereGeometry(0.45, 14, 10), mat(0xff5a8a, { flatShading: false, roughness: 0.3 }));
    ball.scale.y = 1.15; ball.position.y = 2.75; P.balloon.add(ball);
    P.balloon.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 1.55, 0), new THREE.Vector3(0.05, 2.25, 0)]), new THREE.LineBasicMaterial({ color: 0xffffff })));
    P.balloonBall = ball;
    this.root.add(P.balloon);
    // Rocket boots
    P.boots = new THREE.Group();
    for (const leg of this.legs) {
      const boot = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.14, 0.3), mat(0xff5a3a)); boot.position.set(0, -0.25, 0.04);
      leg.add(boot); boot.visible = false; P.boots.add(new THREE.Object3D()); (P.bootMeshes ||= []).push(boot);
    }
    // Trophy (held above the head) and parcel (quest delivery)
    P.trophy = new THREE.Group();
    const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.12, 0.38, 14, 1, true), mat(0xffc83a, { metalness: 0.8, roughness: 0.25, side: THREE.DoubleSide, emissive: 0x553300 }));
    cup.position.y = 0.3; P.trophy.add(cup);
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.16, 8), cup.material); stem.position.y = 0.04; P.trophy.add(stem);
    const base = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.08, 0.28), cup.material); base.position.y = -0.06; P.trophy.add(base);
    for (const s of [-1, 1]) { const h = new THREE.Mesh(new THREE.TorusGeometry(0.1, 0.025, 6, 10), cup.material); h.position.set(s * 0.3, 0.32, 0); h.rotation.y = Math.PI / 2; P.trophy.add(h); }
    const shine = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture('255,220,120'), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    shine.scale.setScalar(1.2); shine.position.y = 0.3; P.trophy.add(shine);
    P.trophy.position.y = 1.95; S.add(P.trophy);
    P.parcel = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.32, 0.35), mat(0xffe95a));
    P.parcel.position.y = 1.85; S.add(P.parcel);
    this.props = P;
    this.setProp(null);
  }

  /** Show one power-up prop (or none). `extra` props (trophy, parcel) are toggled separately. */
  setProp(name, color) {
    const P = this.props;
    for (const k of ['sword', 'jetpack', 'shield', 'boomerang', 'magnet', 'fire', 'balloon']) P[k].visible = k === name;
    for (const b of P.bootMeshes) b.visible = name === 'boots';
    if (color) {
      try {
        if (name === 'shield') P.shield.material.color.set(color);
        if (name === 'balloon') P.balloonBall.material.color.set(color);
      } catch { /* bad colour */ }
    }
    this.propName = name;
  }

  setCarry(name) {
    this.props.trophy.visible = name === 'trophy';
    this.props.parcel.visible = name === 'parcel';
    this.carry = name;
  }

  _build() {
    const S = this.squashG;

    // Body + belly
    const body = new THREE.Mesh(new THREE.IcosahedronGeometry(0.42, 1), mat(COL.body));
    body.position.y = 0.5; body.scale.set(1, 0.95, 0.9); S.add(body);
    const belly = new THREE.Mesh(new THREE.IcosahedronGeometry(0.3, 1), mat(COL.belly));
    belly.position.set(0, 0.46, 0.18); belly.scale.set(1, 1, 0.6); S.add(belly);

    // Legs (pivot at hip)
    this.legs = [-1, 1].map(side => {
      const hip = new THREE.Group(); hip.position.set(side * 0.17, 0.26, 0);
      const leg = new THREE.Mesh(new THREE.CapsuleGeometry(0.09, 0.12, 3, 8), mat(COL.body));
      leg.position.y = -0.14; hip.add(leg);
      const foot = new THREE.Mesh(new THREE.SphereGeometry(0.1, 8, 6), mat(COL.dark, { roughness: 0.8 }));
      foot.scale.set(1, 0.55, 1.3); foot.position.set(0, -0.24, 0.04); hip.add(foot);
      S.add(hip); return hip;
    });

    // Arms (pivot at shoulder)
    this.arms = [-1, 1].map(side => {
      const sh = new THREE.Group(); sh.position.set(side * 0.38, 0.6, 0.02);
      const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.07, 0.14, 3, 8), mat(COL.body));
      arm.position.y = -0.12; sh.add(arm);
      sh.userData.side = side;
      S.add(sh); return sh;
    });

    // Scarf: ring + fluttering tail chain
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.075, 6, 16), mat(COL.scarf));
    ring.rotation.x = Math.PI / 2; ring.position.y = 0.8; ring.scale.set(1, 0.9, 1); S.add(ring);
    this.scarfTail = [];
    let parent = new THREE.Group(); parent.position.set(0.22, 0.78, -0.12); S.add(parent);
    for (let i = 0; i < 4; i++) {
      const seg = new THREE.Group();
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.17, 0.04), mat(COL.scarf));
      m.position.y = -0.08; seg.add(m);
      if (i > 0) seg.position.y = -0.16;
      parent.add(seg); this.scarfTail.push(seg); parent = seg;
    }

    // Head
    this.head = new THREE.Group(); this.head.position.y = 1.08; S.add(this.head);
    const skull = new THREE.Mesh(new THREE.IcosahedronGeometry(0.52, 1), mat(COL.body));
    skull.scale.set(1.05, 0.95, 0.95); this.head.add(skull);

    // Eyes: white + pupil + highlight. Big and expressive.
    this.eyes = [-1, 1].map(side => {
      const g = new THREE.Group(); g.position.set(side * 0.2, 0.05, 0.4);
      const white = new THREE.Mesh(new THREE.SphereGeometry(0.17, 14, 10), mat(COL.white, { flatShading: false, roughness: 0.3 }));
      white.scale.set(1, 1.12, 0.6); g.add(white);
      const pupil = new THREE.Group(); pupil.position.z = 0.07; g.add(pupil);
      const p = new THREE.Mesh(new THREE.SphereGeometry(0.1, 12, 8), mat(0x140a10, { flatShading: false, roughness: 0.2 }));
      p.scale.set(1, 1.1, 0.6); pupil.add(p);
      const hl = new THREE.Mesh(new THREE.SphereGeometry(0.035, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffffff }));
      hl.position.set(0.035, 0.045, 0.06); pupil.add(hl);
      const hl2 = new THREE.Mesh(new THREE.SphereGeometry(0.016, 6, 4), new THREE.MeshBasicMaterial({ color: 0xffffff }));
      hl2.position.set(-0.03, -0.035, 0.06); pupil.add(hl2);
      this.head.add(g);
      return { g, pupil, p };
    });

    // Cheeks
    for (const side of [-1, 1]) {
      const ch = new THREE.Mesh(new THREE.CircleGeometry(0.07, 10), new THREE.MeshBasicMaterial({ color: COL.cheek, transparent: true, opacity: 0.55 }));
      ch.position.set(side * 0.33, -0.13, 0.42); ch.rotation.y = side * 0.5; this.head.add(ch);
    }

    // Mouths: smile arc and "O"
    this.smile = new THREE.Mesh(new THREE.TorusGeometry(0.075, 0.022, 6, 12, Math.PI), mat(COL.dark));
    this.smile.rotation.z = Math.PI; this.smile.position.set(0, -0.15, 0.48); this.head.add(this.smile);
    this.mouthO = new THREE.Mesh(new THREE.SphereGeometry(0.07, 10, 8), mat(0x5a1020, { flatShading: false }));
    this.mouthO.scale.set(0.9, 1.1, 0.4); this.mouthO.position.set(0, -0.18, 0.46); this.head.add(this.mouthO);

    // Antenna with glowing tip
    this.antenna = new THREE.Group(); this.antenna.position.set(0.05, 0.45, 0); this.head.add(this.antenna);
    const stalk = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.032, 0.36, 6), mat(COL.dark));
    stalk.position.y = 0.18; this.antenna.add(stalk);
    this.tipMat = mat(COL.tip, { emissive: COL.tip, emissiveIntensity: 1.4, flatShading: false });
    const tip = new THREE.Mesh(new THREE.SphereGeometry(0.075, 12, 8), this.tipMat);
    tip.position.y = 0.4; this.antenna.add(tip);
    this.tipGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.tipGlow.scale.setScalar(0.55); this.tipGlow.position.y = 0.4; this.antenna.add(this.tipGlow);

    // Sweat drop (scared)
    this.sweat = new THREE.Group();
    const drop = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 6), mat(COL.sweat, { flatShading: false, roughness: 0.1 }));
    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.058, 0.09, 8), mat(COL.sweat, { flatShading: false, roughness: 0.1 }));
    cone.position.y = 0.07; this.sweat.add(drop, cone);
    this.sweat.position.set(0.46, 0.25, 0.25); this.head.add(this.sweat);

    // Dizzy stars
    this.stars = new THREE.Group(); this.stars.position.y = 0.62; this.head.add(this.stars);
    for (let i = 0; i < 3; i++) {
      const st = new THREE.Mesh(new THREE.OctahedronGeometry(0.08), mat(COL.star, { emissive: COL.star, emissiveIntensity: 0.6 }));
      this.stars.add(st);
    }

    // Zzz sprites (sleepy)
    const zt = letterTexture('Z');
    this.zzz = [0, 1, 2].map(i => {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: zt, transparent: true, depthWrite: false }));
      s.userData.offset = i / 3; this.head.add(s); return s;
    });

    // Parachute
    this.chute = new THREE.Group(); this.chute.position.y = 2.6; this.root.add(this.chute);
    const canopyGeo = new THREE.SphereGeometry(1.05, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2.6);
    const canopy = new THREE.Mesh(canopyGeo, new THREE.MeshStandardMaterial({ color: 0xff5a6a, flatShading: true, side: THREE.DoubleSide, roughness: 0.7 }));
    canopy.scale.set(1, 0.65, 1); canopy.position.y = -0.2; this.chute.add(canopy);
    const stripe = new THREE.Mesh(canopyGeo, new THREE.MeshStandardMaterial({ color: 0xfff1d6, flatShading: true, side: THREE.DoubleSide, wireframe: true }));
    stripe.scale.set(1.01, 0.66, 1.01); stripe.position.y = -0.2; this.chute.add(stripe);
    const linePts = [];
    for (const [x, z] of [[-0.8, 0.3], [0.8, 0.3], [-0.6, -0.4], [0.6, -0.4]]) {
      linePts.push(new THREE.Vector3(x, 0.0, z), new THREE.Vector3(x * 0.3, -1.85, z * 0.2));
    }
    this.chute.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(linePts), new THREE.LineBasicMaterial({ color: 0xffffff })));
    this.chute.visible = false;
  }

  /** Sleep-curl, yawn, squint, high-five, lonely sitting, snuggle. */
  _awwPose(dt, s, t) {
    const S = this.squashG;
    if (s.curled) {
      const br = 1 + Math.sin(t * 1.6) * 0.07;                 // slow breathing
      const sn = 1 + (s.snuggle || 0) * 0.15;                  // snuggle squish
      S.scale.set(0.95 * br * sn, 0.62 * br / sn, 0.95 * br * sn);
      this.head.position.y = 0.92; this.head.rotation.z = 0.35;
      for (const e of this.eyes) e.g.scale.y = 0.06;
      this.smile.visible = true; this.mouthO.visible = false; this.smile.scale.setScalar(0.55);
      for (const a of this.arms) { a.rotation.z = -a.userData.side * 0.8; a.rotation.x = -0.9; }
      for (const l of this.legs) l.rotation.x = -1.1;
      this.inner.rotation.z = 0.15;
    } else if (s.yawn) {
      S.scale.set(0.92, 1.14, 0.92);
      this.mouthO.visible = true; this.smile.visible = false; this.mouthO.scale.set(1.3, 1.8, 0.4);
      for (const e of this.eyes) e.g.scale.y = 0.15;
      for (const a of this.arms) a.rotation.z = a.userData.side * 2.9;
    } else if (s.sitting) {
      S.position.y = -0.18;
      for (const l of this.legs) l.rotation.x = -1.45;           // legs forward
      for (const a of this.arms) { a.rotation.x = -1.25; a.rotation.z = -a.userData.side * 0.45; } // hug knees
      this.head.rotation.z = Math.sin(t * 0.6) * 0.06;
      this.smile.scale.setScalar(0.5);
      this.inner.rotation.y = 0;                                 // looks toward the camera
    }
    if (s.squint) {
      for (const e of this.eyes) e.g.scale.y = Math.min(e.g.scale.y, 0.35);
      this.smile.visible = true; this.mouthO.visible = false; this.smile.scale.setScalar(1.45);
    }
    if (s.highfive) {
      const arm = this.arms[s.highfive > 0 ? 1 : 0];
      arm.rotation.z = arm.userData.side * 2.5; arm.rotation.x = -0.4;
    }
    if (s.startled) for (const e of this.eyes) { e.g.scale.set(1.4, 1.5, 1.4); }
  }

  /** Kick the squash spring: negative = squash (landing), positive = stretch (jump). */
  squash(amount) { this.sqV += amount * 18; }

  /**
   * Animate one frame.
   * s = { emotion, speed (0..1 walk amount), facing (-1..1), grounded, vy (units/s, +up),
   *       hiding, parachute, tumbling, tumbleDir, screaming, look:{x,y} (-1..1), excitedBounce }
   */
  update(dt, s) {
    this.t += dt;
    const t = this.t, e = s.emotion || 'happy';

    // ---- facing / tumble ----
    this.inner.rotation.y = damp(this.inner.rotation.y, (s.facing || 0) * 0.6, 10, dt);
    if (s.tumbling) {
      this.spin.rotation.z += dt * 13 * (s.tumbleDir || 1);
    } else {
      let a = this.spin.rotation.z;
      a = ((a + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
      this.spin.rotation.z = damp(a, 0, 12, dt);
    }

    // ---- squash & stretch spring (+ breathing) ----
    this.sqV += (-170 * this.sq - 11 * this.sqV) * dt;
    this.sq += this.sqV * dt;
    let base = 1 + Math.sin(t * (e === 'sleepy' ? 2 : 3.2)) * 0.025;
    if (s.hiding) base = 0.68;
    if (!s.grounded && !s.parachute) base *= 1 + Math.max(-0.12, Math.min(0.12, (s.vy || 0) * 0.008));
    const sy = Math.max(0.5, base + this.sq);
    const sxz = 1 / Math.sqrt(sy);
    this.squashG.scale.set(damp(this.squashG.scale.x, sxz, 25, dt), sy, damp(this.squashG.scale.z, sxz, 25, dt));

    // ---- emotional body language ----
    let shake = 0, hop = 0;
    if (e === 'scared') shake = Math.sin(t * 70) * 0.03;
    if (e === 'excited' && s.grounded) hop = Math.abs(Math.sin(t * 9)) * 0.12;
    this.inner.position.x = shake;
    this.squashG.position.y = hop;
    this.inner.rotation.z = e === 'dizzy' ? Math.sin(t * 5) * 0.15 : damp(this.inner.rotation.z, 0, 8, dt);
    this.head.rotation.z = e === 'sleepy' ? 0.25 + Math.sin(t * 1.5) * 0.05 : damp(this.head.rotation.z, 0, 6, dt);
    this.head.position.y = s.hiding ? 0.95 : 1.08;

    // ---- eyes ----
    this.blinkT -= dt;
    if (this.blinkT <= 0) { this.blinkLeft = 0.12; this.blinkT = 2 + Math.random() * 3.5; }
    if (this.blinkLeft > 0) this.blinkLeft -= dt;
    let open = { happy: 1, scared: 1.2, sleepy: 0.22, dizzy: 1, excited: 1.12, heroic: 0.72 }[e] ?? 1;
    if (s.hiding) open = 0.08;
    if (this.blinkLeft > 0) open = 0.08;
    const pupilScale = e === 'scared' ? 0.65 : e === 'excited' ? 1.2 : 1;
    let lx = (s.look?.x || 0) * 0.055, ly = (s.look?.y || 0) * 0.05;
    if (e === 'dizzy') { lx = Math.cos(t * 9) * 0.05; ly = Math.sin(t * 9) * 0.05; }
    for (const [i, eye] of this.eyes.entries()) {
      eye.g.scale.y = damp(eye.g.scale.y, open, 30, dt);
      eye.g.scale.x = damp(eye.g.scale.x, e === 'scared' ? 1.12 : 1, 10, dt);
      eye.p.scale.setScalar(damp(eye.p.scale.x, pupilScale, 10, dt));
      const lxx = e === 'dizzy' && i === 1 ? -lx : lx;
      eye.pupil.position.x = damp(eye.pupil.position.x, lxx, 12, dt);
      eye.pupil.position.y = damp(eye.pupil.position.y, ly, 12, dt);
    }

    // ---- mouth ----
    const oMouth = s.screaming || e === 'scared' || e === 'dizzy';
    this.smile.visible = !oMouth && !s.hiding;
    this.mouthO.visible = oMouth;
    const big = s.screaming ? 1.9 : e === 'scared' ? 0.8 : 0.6;
    this.mouthO.scale.set(0.9 * big, 1.1 * big * (s.screaming ? 1 + Math.sin(t * 40) * 0.1 : 1), 0.4);
    this.smile.scale.setScalar(e === 'excited' || e === 'heroic' ? 1.35 : e === 'sleepy' ? 0.6 : 1);

    // ---- arms ----
    for (const arm of this.arms) {
      const side = arm.userData.side;
      let rz = side * 0.35, rx = 0;
      if (s.hiding) { rz = -side * 0.9; rx = -1.9; }                                  // hands over eyes
      else if (this.carry) rz = side * 2.75;                                            // holding something up
      else if (s.screaming || e === 'scared') rz = side * (2.5 + Math.sin(t * 30 + side) * 0.3);
      else if (e === 'excited') rz = side * (2.3 + Math.sin(t * 14 + side * 2) * 0.5);
      else if (e === 'heroic') rz = side === 1 ? 2.8 : 0.5;                            // fist in the air
      else if (!s.grounded) rz = side * 1.4;
      else if (s.speed > 0.1) rx = Math.sin(this.walkPhase + (side > 0 ? Math.PI : 0)) * 0.6;
      arm.rotation.z = damp(arm.rotation.z, rz, 14, dt);
      arm.rotation.x = damp(arm.rotation.x, rx, 14, dt);
    }

    // ---- legs ----
    this.walkPhase += dt * (6 + 10 * (s.speed || 0));
    for (const [i, leg] of this.legs.entries()) {
      let rx = 0;
      if (s.grounded && s.speed > 0.08) rx = Math.sin(this.walkPhase + i * Math.PI) * 0.75 * Math.min(1, s.speed * 1.5);
      else if (!s.grounded) rx = s.screaming ? Math.sin(t * 24 + i * Math.PI) * 0.6 : 0.35 * (i ? 1 : -1);
      leg.rotation.x = damp(leg.rotation.x, rx, 18, dt);
    }

    // ---- scarf flutter (stronger with speed / falling / heroism) ----
    const wind = Math.min(1.6, 0.25 + (s.speed || 0) + Math.abs(s.vy || 0) * 0.04 + (e === 'heroic' ? 0.6 : 0));
    for (const [i, seg] of this.scarfTail.entries()) {
      seg.rotation.x = 0.25 * wind + Math.sin(t * 11 - i * 0.9) * 0.22 * wind;
      seg.rotation.z = Math.sin(t * 7 - i * 1.2) * 0.18 * wind;
    }

    // ---- antenna ----
    this.antenna.rotation.z = Math.sin(t * 4) * 0.12 - (s.facing || 0) * 0.2 + (s.screaming ? Math.sin(t * 35) * 0.3 : 0);
    const heroic = e === 'heroic';
    this.tipMat.color.setHex(heroic ? COL.heroTip : COL.tip);
    this.tipMat.emissive.setHex(heroic ? COL.heroTip : COL.tip);
    const pulse = e === 'excited' ? 1 + Math.sin(t * 16) * 0.5 : heroic ? 1.4 + Math.sin(t * 8) * 0.3 : 1 + Math.sin(t * 3) * 0.15;
    this.tipMat.emissiveIntensity = 1.2 * pulse;
    this.tipGlow.scale.setScalar(0.5 * pulse);

    // ---- emotion props ----
    this.sweat.visible = e === 'scared';
    if (this.sweat.visible) this.sweat.position.y = 0.25 - ((t * 0.6) % 1) * 0.25;
    this.stars.visible = e === 'dizzy';
    if (this.stars.visible) {
      this.stars.children.forEach((st, i) => {
        const a = t * 5 + i * (Math.PI * 2 / 3);
        st.position.set(Math.cos(a) * 0.45, Math.sin(a * 2) * 0.05, Math.sin(a) * 0.45);
        st.rotation.y = t * 6;
      });
    }
    for (const z of this.zzz) {
      z.visible = e === 'sleepy';
      if (!z.visible) continue;
      const p = (t * 0.35 + z.userData.offset) % 1;
      z.position.set(0.4 + p * 0.5, 0.4 + p * 1.0, 0.2);
      z.scale.setScalar(0.18 + p * 0.25);
      z.material.opacity = Math.sin(p * Math.PI);
    }

    // ---- aww poses (override what came before) ----
    this._awwPose(dt, s, t);

    // ---- props ----
    const P = this.props;
    if (P.jetpack.visible) P.jetpack.children.forEach(c => { if (c.userData.flame) c.scale.set(1, 0.7 + Math.random() * 0.6, 1); });
    if (P.balloon.visible) P.balloon.rotation.z = Math.sin(t * 1.7) * 0.12;
    if (P.shield.visible) P.shield.scale.setScalar(1 + Math.sin(t * 4) * 0.03);
    if (P.trophy.visible) P.trophy.rotation.y = t * 1.5;
    if (P.fire.visible) P.fire.children.forEach(f => f.scale.setScalar(0.35 + Math.random() * 0.2));

    // ---- parachute ----
    this.chute.visible = !!s.parachute;
    if (s.parachute) this.chute.rotation.z = Math.sin(t * 2.2) * 0.12;
  }
}
