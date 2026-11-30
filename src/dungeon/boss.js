// THE BOSS: the largest object awakens (red eyes, roar, camera shake, health bar) and
// cycles through its two attacks with telegraphed warnings. After each attack it is
// stunned and squats down, exposing a glowing weak point: land on it 3 times.

import * as THREE from 'three';

const HIT_QUIPS = ['OW! My dignity!', 'You will pay for that, crumb!', 'Impossible! I am LARGE!', 'That… actually hurt.'];

export class Boss {
  /**
   * obj: LivingObject3D. info: world.boss. ctx: { world, ui, audio, ctrl, hurt(dir), spawnMinions(n,x,z),
   *   allies(): [{x,y,z}], say(text, cls), onDefeated() }
   */
  constructor(obj, info, ctx) {
    this.obj = obj; this.info = info; this.ctx = ctx;
    this.state = 'dormant';
    this.hp = 3;
    this.timer = 0;
    this.attackIdx = 0;
    this.decals = [];
    this.shots = [];
    this.wave = null;
    this.charge = null;
    const S = ctx.world.scene;
    // weak point
    this.weak = new THREE.Mesh(new THREE.SphereGeometry(0.45, 16, 12), new THREE.MeshStandardMaterial({ color: 0xffe066, emissive: 0xffc800, emissiveIntensity: 2 }));
    this.weak.visible = false;
    S.add(this.weak);
    // shockwave ring
    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.85, 1, 64), new THREE.MeshBasicMaterial({ color: 0xff4a5a, transparent: true, opacity: 0.8, side: THREE.DoubleSide, depthWrite: false }));
    this.ring.rotation.x = -Math.PI / 2; this.ring.visible = false;
    S.add(this.ring);
  }

  get awake() { return this.state !== 'dormant' && this.state !== 'defeated'; }

  awaken() {
    if (this.state !== 'dormant') return;
    const { ui, audio, world } = this.ctx;
    this.state = 'waking';
    this.timer = 2.6;
    this.obj.redEyes = true;
    this.obj.mood = '😡';
    this.obj.refreshLabel();
    audio.play('roar');
    world.shake(1.6);
    ui.titleCard(this.info.title.toUpperCase(), 'THE BOSS AWAKENS', 3);
    ui.setBoss(this.info.title, 1);
    this.ctx.say(this.obj.data.quips[1] || 'YOU DARE?!', 'boss');
  }

  /** Pip landed on the boss's top. */
  onStomp() {
    const { audio, world, ui, ctrl } = this.ctx;
    if (this.state === 'stunned') {
      this.hp--;
      audio.play('hit'); audio.play('boing');
      world.shake(0.8);
      world.burst(this.obj.x, this.obj.top + 0.5, this.obj.z, '#ffe066', 40, 7);
      ui.flash();
      ctrl.vel.y = 14; ctrl.grounded = false; ctrl.groundObj = null;
      ui.setBoss(this.info.title, this.hp / 3);
      this.ctx.say(this.obj.data.quips[2 - Math.min(2, this.hp)] || HIT_QUIPS[3 - this.hp], 'boss');
      if (this.hp <= 0) this._defeat();
      else { this.state = 'recover'; this.timer = 0.8; this.weak.visible = false; }
    } else if (this.awake) {
      // Not stunned: it shakes Pip off.
      ctrl.vel.y = 10; ctrl.grounded = false; ctrl.groundObj = null;
      const dx = ctrl.pos.x - this.obj.x, dz = ctrl.pos.z - this.obj.z, d = Math.hypot(dx, dz) || 1;
      ctrl.vel.x = dx / d * 9; ctrl.vel.z = dz / d * 9;
      this.ctx.say('Get OFF me!', 'boss');
    }
  }

  _defeat() {
    const { ui, audio, world } = this.ctx;
    this.state = 'defeated';
    this.weak.visible = false;
    this.obj.redEyes = false;
    this.obj.mood = '😵';
    this.obj.refreshLabel();
    this._clearAttack();
    audio.play('open');
    world.shake(1);
    world.confetti(this.obj.x, this.obj.top + 1, this.obj.z, 80);
    ui.setBoss(null);
    ui.titleCard('BOSS DEFEATED', `${this.info.title} has fallen`, 3);
    this.ctx.onDefeated?.();
  }

  _clearAttack() {
    for (const d of this.decals) { this.ctx.world.scene.remove(d); d.geometry.dispose(); d.material.dispose(); }
    this.decals = [];
    for (const s of this.shots) this.ctx.world.scene.remove(s.mesh);
    this.shots = [];
    this.wave = null; this.ring.visible = false; this.charge = null;
  }

  _decalCircle(x, z, r, color = 0xff2a3a) {
    const m = new THREE.Mesh(new THREE.RingGeometry(r * 0.75, r, 40), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.8, side: THREE.DoubleSide, depthWrite: false }));
    m.rotation.x = -Math.PI / 2;
    const s = this.ctx.world.surfaceAt(x, z);
    m.position.set(x, Math.max(0, s.y) + 0.05, z);
    this.ctx.world.scene.add(m);
    this.decals.push(m);
    return m;
  }

  update(dt, t) {
    if (this.state === 'dormant' || this.state === 'defeated') {
      if (this.state === 'defeated') {
        this.obj.heightScale += (0.45 - this.obj.heightScale) * Math.min(1, dt * 2);
        this.obj.yOffset += (0 - this.obj.yOffset) * Math.min(1, dt * 3);
        this.obj.eyesOpen = 0.35;
      }
      return;
    }
    const o = this.obj, { ctrl, world, audio } = this.ctx;
    this.timer -= dt;
    const pip = ctrl.pos;

    switch (this.state) {
      case 'waking':
        o.yOffset += (0.6 - o.yOffset) * Math.min(1, dt * 2);
        o.wobble = 0.6;
        if (this.timer <= 0) { this.state = 'idle'; this.timer = 1.5; }
        break;
      case 'idle':
      case 'recover':
        o.heightScale += (1 - o.heightScale) * Math.min(1, dt * 4);
        o.yOffset += (0.5 + Math.sin(t * 2) * 0.15 - o.yOffset) * Math.min(1, dt * 3);
        if (this.timer <= 0) this._telegraph();
        break;
      case 'telegraph':
        this._telegraphUpdate(dt, t);
        if (this.timer <= 0) this._attack();
        break;
      case 'attack':
        this._attackUpdate(dt, t);
        break;
      case 'stunned':
        o.heightScale += (0.5 - o.heightScale) * Math.min(1, dt * 6);
        o.yOffset += (0 - o.yOffset) * Math.min(1, dt * 6);
        this.weak.visible = true;
        this.weak.position.set(o.x, o.top + 0.35 + Math.sin(t * 6) * 0.08, o.z);
        this.weak.material.emissiveIntensity = 1.5 + Math.sin(t * 10);
        if (Math.random() < 0.3) world.spawnParticle(o.x + (Math.random() - 0.5), o.top + 0.6, o.z + (Math.random() - 0.5), '#ffe066', 0.2, 0, 2, 0, 0.6);
        if (this.timer <= 0) { this.weak.visible = false; this.state = 'idle'; this.timer = 1.2; this.ctx.say('Ha! You missed your chance!', 'boss'); }
        break;
    }

    // Damage from contact with the hovering/charging boss body
    if (this.awake && this.state !== 'stunned') {
      const d = Math.hypot(pip.x - o.x, pip.z - o.z);
      if (d < o.radius * 0.8 + 0.3 && pip.y < o.top - 0.3 && pip.y + 1.4 > o.yOffset) this.ctx.hurt({ x: pip.x - o.x, z: pip.z - o.z });
    }
  }

  _telegraph() {
    const { audio, ctrl } = this.ctx;
    const o = this.obj;
    this.attack = this.info.attacks[this.attackIdx++ % this.info.attacks.length];
    this.state = 'telegraph';
    this.timer = 1.3;
    audio.play('warn');
    const pip = ctrl.pos;
    if (this.attack === 'stomp_shockwave') {
      this._decalCircle(o.x, o.z, o.radius + 1.2);
      this.ctx.say('Feel the QUAKE! (jump!)', 'boss');
    } else if (this.attack === 'projectile_volley') {
      this.targets = [{ x: pip.x, z: pip.z }];
      for (let i = 0; i < 4; i++) {
        const a = Math.random() * Math.PI * 2, r = 2 + Math.random() * 4;
        this.targets.push({ x: Math.max(-19, Math.min(19, pip.x + Math.cos(a) * r)), z: Math.max(-19, Math.min(19, pip.z + Math.sin(a) * r)) });
      }
      for (const tg of this.targets) this._decalCircle(tg.x, tg.z, 1.3);
      this.ctx.say('Incoming hot tea!', 'boss');
    } else if (this.attack === 'charge') {
      const dx = pip.x - o.x, dz = pip.z - o.z, d = Math.hypot(dx, dz) || 1;
      this.chargeDir = { x: dx / d, z: dz / d };
      const len = 14;
      const m = new THREE.Mesh(new THREE.PlaneGeometry(o.radius * 1.6, len), new THREE.MeshBasicMaterial({ color: 0xff2a3a, transparent: true, opacity: 0.45, side: THREE.DoubleSide, depthWrite: false }));
      m.rotation.x = -Math.PI / 2;
      m.rotation.z = -Math.atan2(this.chargeDir.x, -this.chargeDir.z);
      m.position.set(o.x + this.chargeDir.x * len / 2, 0.06, o.z + this.chargeDir.z * len / 2);
      this.ctx.world.scene.add(m);
      this.decals.push(m);
      this.ctx.say('CHAAAARGE!', 'boss');
    } else {
      this.ctx.say('Rise, my dusty minions!', 'boss');
    }
  }

  _telegraphUpdate(dt, t) {
    const o = this.obj;
    for (const d of this.decals) d.material.opacity = 0.4 + Math.sin(t * 18) * 0.35;
    if (this.attack === 'stomp_shockwave') o.yOffset += (3.2 - o.yOffset) * Math.min(1, dt * 4);
    else if (this.attack === 'summon_minions') { o.wobble = 1; if (Math.random() < 0.5) this.ctx.world.spawnParticle(o.x, o.top, o.z, '#c58bff', 0.2, (Math.random() - 0.5) * 4, 3, (Math.random() - 0.5) * 4, 0.6); }
    else if (this.attack === 'charge') { o.wobble = 0.5; o.yOffset += (0.2 - o.yOffset) * Math.min(1, dt * 5); }
  }

  _attack() {
    const { world, audio } = this.ctx;
    const o = this.obj;
    this.state = 'attack';
    if (this.attack === 'stomp_shockwave') {
      this.wave = { r: o.radius, hit: false, slam: 0.15 };
      this.timer = 1.6;
    } else if (this.attack === 'projectile_volley') {
      this.shots = this.targets.map((tg, i) => {
        const m = new THREE.Mesh(new THREE.SphereGeometry(0.35, 10, 8), new THREE.MeshStandardMaterial({ color: 0xc77b3a, emissive: 0x803000 }));
        world.scene.add(m);
        return { mesh: m, from: { x: o.x, y: o.top + 0.5, z: o.z }, to: { x: tg.x, y: Math.max(0, world.surfaceAt(tg.x, tg.z).y), z: tg.z }, t: -i * 0.12, dur: 1.0, alive: true };
      });
      audio.play('fire');
      this.timer = 2;
    } else if (this.attack === 'charge') {
      this.charge = { t: 0 };
      audio.play('rumble');
      this.timer = 1.4;
    } else {
      this.ctx.spawnMinions(4, o.x, o.z);
      audio.play('magic');
      this.timer = 0.6;
    }
    for (const d of this.decals) if (this.attack !== 'projectile_volley') d.visible = false;
  }

  _attackUpdate(dt, t) {
    const o = this.obj, { world, ctrl, audio } = this.ctx;
    const pip = ctrl.pos;
    if (this.attack === 'stomp_shockwave' && this.wave) {
      const w = this.wave;
      if (w.slam > 0) {
        w.slam -= dt;
        o.yOffset += (0 - o.yOffset) * Math.min(1, dt * 25);
        if (w.slam <= 0) { audio.play('stomp'); world.shake(1.3); world.burst(o.x, 0.3, o.z, '#d8c8b0', 40, 8, 0.8, 8); }
      } else {
        w.r += dt * 11;
        this.ring.visible = true;
        this.ring.position.set(o.x, 0.12, o.z);
        this.ring.scale.setScalar(w.r);
        this.ring.material.opacity = Math.max(0, 0.9 - w.r / 18);
        const d = Math.hypot(pip.x - o.x, pip.z - o.z);
        const ground = world.surfaceAt(pip.x, pip.z).y;
        if (!w.hit && Math.abs(d - w.r) < 0.8 && pip.y - Math.max(0, ground) < 0.5) {
          w.hit = true;
          this.ctx.hurt({ x: pip.x - o.x, z: pip.z - o.z });
        }
      }
    }
    if (this.attack === 'projectile_volley') {
      const allies = this.ctx.allies();
      for (const s of this.shots) {
        if (!s.alive) continue;
        s.t += dt;
        if (s.t < 0) { s.mesh.visible = false; continue; }
        s.mesh.visible = true;
        const k = Math.min(1, s.t / s.dur);
        const x = s.from.x + (s.to.x - s.from.x) * k, z = s.from.z + (s.to.z - s.from.z) * k;
        const y = s.from.y + (s.to.y - s.from.y) * k + Math.sin(k * Math.PI) * 6;
        s.mesh.position.set(x, y, z);
        if (Math.random() < 0.6) world.spawnParticle(x, y, z, '#fff1dc', 0.2, 0, 0.5, 0, 0.4);
        // Allies block projectiles
        for (const a of allies) {
          if (Math.hypot(a.x - x, a.y - y, a.z - z) < 1.6) {
            s.alive = false; world.scene.remove(s.mesh);
            world.burst(x, y, z, '#bfe8ff', 18, 5);
            audio.play('zap');
            this.ctx.say('BLOCKED by a friend!', '');
            break;
          }
        }
        if (s.alive && k >= 1) {
          s.alive = false; world.scene.remove(s.mesh);
          world.burst(s.to.x, s.to.y + 0.2, s.to.z, '#c77b3a', 22, 6, 0.7, 10);
          audio.play('poof');
          if (Math.hypot(pip.x - s.to.x, pip.z - s.to.z) < 1.3 && pip.y < s.to.y + 1.6) this.ctx.hurt({ x: pip.x - s.to.x, z: pip.z - s.to.z });
        }
      }
    }
    if (this.attack === 'charge' && this.charge) {
      const sp = 14 * dt;
      const nx = Math.max(-18, Math.min(18, o.x + this.chargeDir.x * sp)), nz = Math.max(-18, Math.min(18, o.z + this.chargeDir.z * sp));
      o.x = nx; o.z = nz;
      o.wobble = 1;
      if (Math.random() < 0.7) world.spawnParticle(o.x, 0.2, o.z, '#d8c8b0', 0.3, (Math.random() - 0.5) * 3, 1, (Math.random() - 0.5) * 3, 0.5);
    }
    if (this.timer <= 0) {
      this._clearAttack();
      this.state = 'stunned';
      this.timer = 4.5;
      this.obj.wobble = 1;
      this.ctx.say(['*pant* *pant*', 'Need… a… breather…', 'Whew. Do not jump on my head.'][Math.floor(Math.random() * 3)], 'boss');
    }
  }

  dispose() {
    this._clearAttack();
    this.ctx.world.scene.remove(this.weak, this.ring);
  }
}
