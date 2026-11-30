// ACT 2 + 3: shrink cinematic, 3D dungeon play (behaviours, quests, coins, power-ups,
// voice talk, Dungeon Master, boss, Reality Sync), victory and unshrink.
import * as THREE from 'three';
import { World3D } from './world3d.js';
import { LivingObject3D, floorToWorld } from './objects3d.js';
import { Controller3D } from './physics3d.js';
import { QuestManager } from './quests.js';
import { Boss } from './boss.js';
import { RealitySync } from './sync.js';
import { DungeonMaster } from '../dm.js';
import { runArchitect, synthObject } from './architect.js';
import { personaFor, iou } from '../live/vision.js';
import { hasKey } from '../api.js';
import { memory } from '../memory.js';
import { DEMO_SYNC_CHANGE } from '../demo-data.js';

const easeBack = k => { const c = 1.7; return 1 + (c + 1) * Math.pow(k - 1, 3) + c * Math.pow(k - 1, 2); };

export class DungeonAct {
  constructor(g) { this.g = g; this.world = null; }

  begin(frame, worldPromise) {
    const g = this.g;
    this.frame = frame; this.data = null; this.phase = 'fold'; this.t = 0;
    this.world = new World3D(g.renderer, document.getElementById('labels'));
    this.world.resize(g.W, g.H);
    this.world.buildDesk(frame);
    this.ctrl = new Controller3D();
    this.hearts = 3; this.coins = 0; this.deaths = 0; this.invuln = 0;
    this.minions = []; this.allies = []; this.cooldowns = new Map(); this.events = {};
    this.unlocked = false; this.sayCd = 0; this.idle = 0; this.dizzy = 0; this.cannon = null; this.teleCd = 0;
    g.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    g.renderer.shadowMap.enabled = true; g.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    g.renderer.setClearColor(0x120c16, 1);
    this.world.scene.add(g.pip.root);
    g.pip.root.visible = false; g.pip.enableShadows(true); g.pip.setProp(null); g.pip.setCarry(null);
    g.pip.root.scale.setScalar(1); g.pip.root.rotation.set(0, 0, 0);
    g.audio.play('shrink'); g.audio.play('rise');
    g.ui.showHUD(false); g.ui.skipHint(true);
    g.ui.caption('ZZZAP! The shrink ray folds reality into a tiny desk…', 3);
    worldPromise.then(d => { this.data = d; }).catch(() => {});
    this.runtimeAdapter();
  }

  // ---------- helpers ----------
  project(v) {
    const p = v.clone().project(this.world.camera);
    if (p.z > 1) return null;
    return { x: (p.x + 1) / 2 * this.g.W, y: (1 - p.y) / 2 * this.g.H };
  }
  pipSay(text, cd = 3) {
    if (this.sayCd > 0 && cd > 0) return;
    this.sayCd = cd;
    this.g.ui.speak('pip', text, undefined, () => this.project(this.ctrl.pos.clone().add(new THREE.Vector3(0, 2.3 * this.ctrl.sizeMul, 0))));
    this.g.audio.speak(text);
  }
  objSay(o, text, cls = 'obj') {
    if (!o) return;
    this.g.ui.speak(`obj-${o.id}`, text, undefined, () => this.project(new THREE.Vector3(o.x, o.top + 1.6, o.z)), { cls, who: o.data.name });
    const v = o.data.voice || {};
    this.g.audio.speak(text, { pitch: v.pitch, rate: v.rate, force: true });
  }

  buildObjects() {
    const d = this.data, w = this.world;
    for (const od of d.objects) {
      const o = new LivingObject3D(od, this.frame, { tableWidthCm: d.table_width_cm, isBoss: od.id === d.boss.object_id, isTreasure: od.id === d.treasure_id });
      o.yOffset = -o.h - 0.5; o.eyesOpen = 0;
      w.addObject(o);
    }
    this.quests = new QuestManager(d.quests, w, q => this.onQuest(q));
    this.quests.onGem = () => { this.g.audio.play('coin'); };
    this.boss = new Boss(w.objects.get(d.boss.object_id), d.boss, {
      world: w, ui: this.g.ui, audio: this.g.audio, ctrl: this.ctrl,
      hurt: dir => this.hurt(dir), spawnMinions: (n, x, z) => this.spawnMinions(n, x, z),
      allies: () => this.allies.map(a => a.mesh.position), say: (t, cls) => this.objSay(this.boss.obj, t, cls || 'boss'),
      onDefeated: () => { memory.note(this.boss.obj.data.label, 'defeated'); this.g.diary?.log('boss', { result: 'defeated', name: this.boss.obj.data.name }); this.unlock('The tyrant falls! The treasure\'s lock clicks open. Press E at the treasure.'); },
    });
    // coins
    for (const o of w.objects.values()) if (o.id !== d.treasure_id) w.addCoin(o.x, o.h, o.z);
    for (let i = 0; i < 10; i++) { const p = w.freeSpot((Math.random() - 0.5) * 34, (Math.random() - 0.5) * 34); w.addCoin(p.x, 0, p.z); }
    const spot = w.freeSpot(0, 14);
    this.ctrl.teleport(spot.x, 24, spot.z);
    this.ctrl.lastSafe.copy(spot);
    this.ctrl.frozen = true;
    this.dm = new DungeonMaster(() => this.dmState(), r => this.applyDM(r));
    this.dm.enabled = false;
    this.sync = new RealitySync(this.g, r => this.doSync(r));
  }

  skip() {
    if (this.phase === 'fold' && this.data) { this.t = 99; }
    else if (this.phase === 'rise') this.t = 99;
  }

  startPlay() {
    const g = this.g;
    this.phase = 'play';
    for (const o of this.world.objects.values()) { o.yOffset = 0; o.eyesOpen = 1; }
    this.ctrl.frozen = false;
    g.pip.root.visible = true;
    g.ui.skipHint(false); g.ui.showHUD(true); g.ui.setHudMode('dungeon');
    g.ui.setHearts(this.hearts, 3); g.ui.setCoins(0); g.ui.setQuests(this.quests.panel());
    g.ui.setLive(hasKey() ? 'watching' : 'idle', hasKey() ? 'dungeon master ready' : 'offline dungeon master');
    document.getElementById('tiltshift').classList.remove('hidden');
    this.renderInv();
    this.sync.start();
    this.dm.enabled = true;
    g.ui.narrate(this.data.intro);
    this.pipSay('I am SO small. Everything is so BIG.', 0);
  }

  // ---------- per frame ----------
  update(dt) {
    const g = this.g, w = this.world, ctrl = this.ctrl;
    this.t += dt; this.sayCd = Math.max(0, this.sayCd - dt);
    if (this.phase === 'fold') {
      const k = Math.min(1, this.t / 3);
      w.setDeskFold(k);
      const h0 = 20 / w.frameAspect;
      const e = k * k * (3 - 2 * k);
      w.camera.position.set(0, h0 + (17 - h0) * e, 34 - 8 * e - Math.sin(k * Math.PI) * 10);
      w.camera.lookAt(0, h0 * (1 - e), 0);
      if (k >= 1) {
        if (!this.data) g.ui.loading('The shrink ray is calibrating your desk…');
        else { g.ui.loading(null); this.buildObjects(); this.phase = 'rise'; this.t = 0; g.ui.titleCard(this.data.title, '', 4); g.ui.caption(this.data.intro, 6); }
      }
    } else if (this.phase === 'rise') {
      const objs = [...w.objects.values()];
      objs.forEach((o, i) => {
        const k = Math.max(0, Math.min(1, (this.t - i * 0.25) / 0.7));
        if (k > 0 && !o._popped) { o._popped = true; g.audio.play('pop'); w.burst(o.x, 0.3, o.z, '#d8c8b0', 12, 4); }
        o.yOffset = (-o.h - 0.5) * (1 - easeBack(k));
      });
      const allUp = objs.length * 0.25 + 0.8;
      if (this.t > allUp) for (const o of objs) o.eyesOpen = Math.min(1, (this.t - allUp) * 3);
      if (this.t > allUp + 0.4 && !g.pip.root.visible) { g.pip.root.visible = true; this.ctrl.frozen = false; g.audio.play('scream'); }
      if (g.pip.root.visible) ctrl.step(dt, { move: { x: 0, z: 0 } }, w);
      w.updateChaseCamera(dt, ctrl.pos.clone().add(new THREE.Vector3(0, 1, 0)));
      if (this.t > allUp + 2.6) this.startPlay();
    } else if (this.phase === 'play') this.updatePlay(dt);
    else if (this.phase === 'victory') {
      const a = this.t * 0.35;
      w.camera.position.set(Math.sin(a) * 30, 18, Math.cos(a) * 30); w.camera.lookAt(0, 0, 0);
      if (Math.random() < 0.1) w.confetti((Math.random() - 0.5) * 20, 6, (Math.random() - 0.5) * 20, 30);
      if (this.t > 2.5 && !this.postcard) { this.postcard = true; this.render(); g.capturePostcard(this.data); }
      if (this.t > 5.5) { this.phase = 'unshrink'; this.t = 0; g.audio.play('shrink'); g.ui.caption('The shrink ray reverses…', 2.5); }
    } else if (this.phase === 'unshrink') {
      const k = Math.min(1, this.t / 2.5);
      for (const o of w.objects.values()) o.heightScale = Math.max(0.02, 1 - k * 1.2);
      w.setDeskFold(1 - k);
      const h0 = 20 / w.frameAspect;
      w.camera.position.set(0, 17 + (h0 - 17) * k, 30 + 4 * k); w.camera.lookAt(0, h0 * k, 0);
      if (k >= 1) { this.phase = 'done'; g.ui.flash(); g.onUnshrunk(); }
    }
    if (this.phase !== 'done') {
      for (const o of w.objects.values()) o.update(dt, g.t, ctrl.pos);
      w.update(dt, g.t, this.enemyList(), e => { g.audio.play('poof'); });
      this.updatePip(dt);
    }
  }

  updatePlay(dt) {
    const g = this.g, w = this.world, ctrl = this.ctrl, K = g.keysDown;
    const c = w.cam;
    c.yaw -= g.mouse.dx * 0.005; c.pitch = Math.max(0.12, Math.min(1.35, c.pitch + g.mouse.dy * 0.004));
    c.dist = Math.max(5, Math.min(32, c.dist * (1 + g.mouse.wheel * 0.001)));
    g.mouse.dx = g.mouse.dy = g.mouse.wheel = 0;
    const talking = g.ui.talking;
    let fx = 0, fz = 0;
    if (!talking) {
      fz = (K.has('KeyW') || K.has('ArrowUp') ? 1 : 0) - (K.has('KeyS') || K.has('ArrowDown') ? 1 : 0);
      fx = (K.has('KeyD') || K.has('ArrowRight') ? 1 : 0) - (K.has('KeyA') || K.has('ArrowLeft') ? 1 : 0);
      // Q / Z rotate the camera from the keyboard (mouse drag also works)
      if (K.has('KeyQ')) c.yaw += 2.2 * dt;
      if (K.has('KeyZ')) c.yaw -= 2.2 * dt;
    }
    const fwd = { x: -Math.sin(c.yaw), z: -Math.cos(c.yaw) }, right = { x: Math.cos(c.yaw), z: -Math.sin(c.yaw) };
    let mx = fwd.x * fz + right.x * fx, mz = fwd.z * fz + right.z * fx;
    const ml = Math.hypot(mx, mz); if (ml > 1) { mx /= ml; mz /= ml; }
    const pressed = g.pressed;
    ctrl.extGravity = this.events.lowGrav > 0 ? 0.4 : 1;
    const ground = ctrl.groundObj;
    if (ground?.behavior === 'floaty' || [...w.objects.values()].some(o => o.behavior === 'floaty' && o.contains(ctrl.pos.x, ctrl.pos.z, 0.5) && ctrl.pos.y < o.top + 6)) ctrl.extGravity *= 0.35;
    ctrl.step(dt, { move: { x: mx, z: mz }, jump: !talking && pressed.has('Space'), dash: !talking && (pressed.has('ShiftLeft') || pressed.has('ShiftRight')) }, w);
    this.idle = ml > 0.05 || !ctrl.grounded ? 0 : this.idle + dt;
    // platform carry & lift out of overlaps
    if (ctrl.grounded && ground) { const d = ground.delta; ctrl.carry(d.x, d.z); }
    const s = w.surfaceAt(ctrl.pos.x, ctrl.pos.z, 0.35);
    if (s.y > ctrl.pos.y + 0.05 && s.y - ctrl.pos.y < 6) { ctrl.pos.y = s.y; ctrl.grounded = true; ctrl.groundObj = s.obj; ctrl.vel.y = 0; }
    for (const ev of ctrl.events) this.onCtrlEvent(ev);
    ctrl.events.length = 0;
    this.standing(dt);
    this.invuln = Math.max(0, this.invuln - dt); this.dizzy = Math.max(0, this.dizzy - dt); this.teleCd = Math.max(0, this.teleCd - dt);
    // coins
    const magnet = g.runtime.has('magnet');
    for (const coin of w.coins) {
      if (!coin.alive) continue;
      if (coin.falling) { coin.vy -= 20 * dt; coin.y += coin.vy * dt; const sy = Math.max(0, w.surfaceAt(coin.x, coin.z).y) + 0.6; if (coin.y <= sy) { coin.y = sy; coin.falling = false; } }
      const d = Math.hypot(coin.x - ctrl.pos.x, coin.y - (ctrl.pos.y + 0.7), coin.z - ctrl.pos.z);
      if (magnet && d < 7) { coin.x += (ctrl.pos.x - coin.x) * dt * 4; coin.z += (ctrl.pos.z - coin.z) * dt * 4; coin.mesh.position.x = coin.x; coin.mesh.position.z = coin.z; }
      if (d < 1.1) { coin.alive = false; w.scene.remove(coin.mesh); this.coins++; g.stats.coins = this.coins; g.ui.setCoins(this.coins); g.audio.play('coin'); }
    }
    // quests / boss / minions / allies
    if (this.quests.update(ctrl.pos, ctrl.grounded ? ctrl.groundObj : null)) g.ui.setQuests(this.quests.panel());
    g.pip.setCarry(this.quests.carrying ? 'parcel' : null);
    this.boss.update(dt, g.t);
    this.updateMinions(dt);
    this.updateAllies(dt);
    this.updateEvents(dt);
    this.dm.update(dt);
    this.sync.update(dt);
    // power-ups
    for (let i = 0; i < 6; i++) if (pressed.has(`Digit${i + 1}`) && !talking) this.usePowerup(i);
    g.runtime.update(dt, g.t);
    g.ui.setPowerup(g.runtime.name, g.runtime.active ? g.runtime.timeLeft : null);
    this.invT = (this.invT || 0) - dt; if (this.invT <= 0) { this.invT = 0.25; this.renderInv(); }
    // nearest object, E, T
    const near = this.nearest();
    for (const o of w.objects.values()) o.setNear(o === near, o === near ? (this.quests.hintFor(o.id) || (o.isTreasure ? (this.unlocked ? 'E: open!' : 'hold T: persuade') : 'hold T: talk')) : null);
    if (!talking && pressed.has('KeyE')) this.interact(near);
    if (!talking && pressed.has('KeyR')) this.respawn('R');
    if (!talking && pressed.has('KeyY')) this.sync.trigger('key');
    if (!talking && pressed.has('KeyT')) this.talkStart(near);
    if (g.released.has('KeyT')) this.talkEnd();
    if (this.unlocked && ctrl.grounded && ctrl.groundObj?.isTreasure) this.victory();
    w.pipLight.position.copy(ctrl.pos).add(new THREE.Vector3(0, 2.2, 0));
    w.updateChaseCamera(dt, ctrl.pos.clone().add(new THREE.Vector3(0, 1, 0)));
  }

  onCtrlEvent(ev) {
    const g = this.g, ctrl = this.ctrl;
    if (ev === 'jump' || ev === 'djump') { g.audio.play('jump'); g.pip.squash(0.25); return; }
    if (ev === 'dash') { g.audio.play('whoosh'); this.world.burst(ctrl.pos.x, ctrl.pos.y + 0.5, ctrl.pos.z, '#fff', 8, 3); return; }
    if (ev === 'fell') { this.abyss(); return; }
    if (ev.type !== 'land') return;
    if (!ev.step && ev.speed > 6) { g.pip.squash(-Math.min(0.5, ev.speed * 0.025)); g.audio.play('land'); this.world.burst(ctrl.pos.x, ctrl.pos.y + 0.1, ctrl.pos.z, '#d8c8b0', 8, 2); }
    if (this.cannonFlying) { this.cannonFlying = false; this.dizzy = 2; this.pipSay('Everything is… spinny.', 2); }
    const o = ev.obj;
    if (!o) return;
    o.wobble = 1;
    if (!o._spoke) { o._spoke = true; this.objSay(o, memory.greeting(o.data.label) || o.data.quips[0]); }
    if (o === this.boss.obj && !ev.step) { this.boss.onStomp(); return; }
    const pw = o.params.power || 5;
    if (o.behavior === 'bouncy') { ctrl.vel.y = Math.min(20, 10 + pw); ctrl.grounded = false; ctrl.groundObj = null; g.audio.play('boing'); }
    else if (o.behavior === 'hazard') this.hurt({ x: ctrl.pos.x - o.x, z: ctrl.pos.z - o.z });
    else if (o.behavior === 'cannon' && !ev.step && !this.cannon) { this.cannon = { o, t: 0 }; ctrl.frozen = true; ctrl.pos.set(o.x, o.top, o.z); g.audio.play('rumble'); this.pipSay('Uh oh. I am IN the cannon.', 0); }
    else if (o.behavior === 'crumble') o.crumbleT = 0.0001;
  }

  standing(dt) {
    const g = this.g, ctrl = this.ctrl, o = ctrl.grounded ? ctrl.groundObj : null, w = this.world;
    if (this.cannon) {
      const c = this.cannon; c.t += dt; c.o.wobble = 1;
      if (c.t > 1) {
        const dirs = { left: [1, 0], right: [-1, 0], forward: [0, -1], up: [0, 0] };
        const [dx, dz] = dirs[c.o.params.direction] || [0, -1];
        const vy = 14 + (c.o.params.power || 5) * 0.6; let hs = 6 + (c.o.params.power || 5) * 1.1;
        const T = 2 * vy / 30; const lx = c.o.x + dx * hs * T, lz = c.o.z + dz * hs * T;
        if (Math.abs(lx) > 18 || Math.abs(lz) > 18) hs *= 0.45;
        ctrl.frozen = false; ctrl.grounded = false; ctrl.groundObj = null;
        ctrl.pos.y = c.o.top + 0.6; ctrl.vel.set(dx * hs, vy, dz * hs);
        w.burst(c.o.x, c.o.top + 0.5, c.o.z, '#bbbbbb', 30, 6, 1); g.audio.play('cannon'); w.shake(0.6);
        this.cannon = null; this.cannonFlying = true; this.pipSay('WAAAAAAH!', 0);
      }
      return;
    }
    if (!o) return;
    const pw = o.params.power || 5;
    if (o.behavior === 'conveyor') {
      const dirs = { left: [1, 0], right: [-1, 0], forward: [0, -1], up: [0, -1] };
      const [lx, lz] = dirs[o.params.direction] || [1, 0];
      const wx = lx * o.cos + lz * o.sin, wz = -lx * o.sin + lz * o.cos;
      ctrl.pos.x += wx * pw * 0.8 * dt; ctrl.pos.z += wz * pw * 0.8 * dt;
    } else if (o.behavior === 'hazard') this.hurt({ x: ctrl.pos.x - o.x, z: ctrl.pos.z - o.z });
    else if (o.behavior === 'teleporter' && this.teleCd <= 0) {
      const p = w.objects.get(o.params.pair_id);
      if (p && p.active) {
        this.teleCd = 2; w.burst(ctrl.pos.x, ctrl.pos.y + 0.5, ctrl.pos.z, '#c58bff', 24, 5);
        ctrl.teleport(p.x, p.top + 0.3, p.z); w.burst(p.x, p.top + 0.5, p.z, '#c58bff', 24, 5); g.audio.play('teleport');
      }
    } else if (o.behavior === 'crumble') {
      o.crumbleT = (o.crumbleT || 0) + dt;
      if (o.crumbleT > 0.6) { o.crumbleT = 0; o.crumble(ob => w.spawnCubes(ob)); g.audio.play('crumble'); }
    }
  }

  nearest() {
    let best = null, bd = 3;
    for (const o of this.world.objects.values()) {
      if (!o.active) continue;
      const d = Math.max(0, Math.hypot(o.x - this.ctrl.pos.x, o.z - this.ctrl.pos.z) - o.radius);
      if (d < bd) { bd = d; best = o; }
    }
    return best;
  }

  interact(o) {
    if (!o) { this.pipSay('Nothing here. Get closer to something!', 2); return; }
    const r = this.quests.interact(o.id);
    if (r) {
      this.g.ui.setQuests(this.quests.panel());
      this.objSay(o, r.kind === 'pickup' ? 'Take this. Handle with care!' : 'For ME? Oh my receipts…');
      this.g.audio.play('magic'); return;
    }
    if (o.isTreasure) { if (this.unlocked) this.victory(); else this.objSay(o, 'Locked! Persuade me (hold T) or defeat the boss.'); return; }
    this.objSay(o, o.data.quips[Math.floor(Math.random() * 3)]);
  }

  async talkStart(o) {
    if (!o || this.talkObj) { if (!o) this.pipSay('Talk to whom? Get closer!', 2); return; }
    this.talkObj = o;
    if (this.g.voice.available) {
      this.listening = this.g.voice.start(text => this.g.ui.speak('transcript', text || '…', 10, () => this.project(this.ctrl.pos.clone().add(new THREE.Vector3(0, 2.4, 0))), { cls: 'transcript' }));
      this.g.ui.speak('transcript', '🎙️ listening…', 10, () => this.project(this.ctrl.pos.clone().add(new THREE.Vector3(0, 2.4, 0))), { cls: 'transcript' });
      if (this.listening) return;
    }
    const text = await this.g.ui.askText(o.data.name, 'Say something…');
    this.talkFinish(o, text);
  }

  async talkEnd() {
    if (!this.listening || !this.talkObj) return;
    this.listening = false;
    const o = this.talkObj;
    let text = await this.g.voice.stop();
    this.g.ui.hideBubble('transcript');
    if (!text) text = await this.g.ui.askText(o.data.name, 'Didn\'t catch that — type it:');
    this.talkFinish(o, text);
  }

  async talkFinish(o, text) {
    const g = this.g;
    if (!text) { this.talkObj = null; return; }
    this.pipSay(text, 0);
    g.ui.setLive('active', `${o.data.name} is thinking`);
    const r = await g.voice.converse(o.data, text, { isTreasure: o.isTreasure, isBoss: o.isBoss, bossDefeated: this.boss.state === 'defeated' });
    g.ui.setLive(hasKey() ? 'watching' : 'idle', hasKey() ? 'dungeon master ready' : 'offline dungeon master');
    this.talkObj = null;
    if (this.phase !== 'play') return;
    o.mood = r.mood || o.mood; o.refreshLabel();
    setTimeout(() => this.objSay(o, r.reply, o.isBoss && this.boss.awake ? 'boss' : 'obj'), 600);
    if (this.quests.talkedTo(o.id)) g.ui.setQuests(this.quests.panel());
    const ctrl = this.ctrl;
    switch (r.action) {
      case 'give_coin': for (let i = 0; i < 3; i++) { const c = this.world.addCoin(o.x + (Math.random() - 0.5) * 2, o.top + 3, o.z + (Math.random() - 0.5) * 2); c.falling = true; c.vy = 3; } break;
      case 'become_ally': this.addAlly(o); break;
      case 'attack': o.wobble = 1; this.hurt({ x: ctrl.pos.x - o.x, z: ctrl.pos.z - o.z }, true); break;
      case 'open_treasure': if (o.isTreasure) { this.unlock('Persuaded! The treasure swings open.'); setTimeout(() => this.victory(), 1500); } break;
      case 'reveal_secret': g.ui.narrate(`SECRET from ${o.data.name}: ${r.secret || o.data.secret}`); g.ui.toast(`🤫 ${r.secret || o.data.secret}`, 6); break;
    }
  }

  addAlly(o) {
    if (this.allies.some(a => a.o === o)) return;
    const m = new THREE.Mesh(new THREE.SphereGeometry(0.45, 14, 10), new THREE.MeshBasicMaterial({ color: o.color, transparent: true, opacity: 0.6 }));
    m.position.copy(o.group.position).setY(o.top + 1);
    this.world.scene.add(m);
    this.allies.push({ o, mesh: m, a: this.allies.length * 2 });
    this.g.stats.allies.push(o.data.name);
    this.g.diary?.log('ally', { name: o.data.name });
    memory.note(o.data.label, 'befriended');
    this.g.audio.play('magic');
    this.g.ui.narrate(`${o.data.name}'s spirit joins Pip. It will block projectiles.`);
  }

  updateAllies(dt) {
    for (const a of this.allies) {
      a.a += dt * 1.5;
      const tgt = this.ctrl.pos.clone().add(new THREE.Vector3(Math.cos(a.a) * 1.8, 1.6, Math.sin(a.a) * 1.8));
      a.mesh.position.lerp(tgt, 1 - Math.exp(-6 * dt));
      for (const m of this.minions) if (m.alive && m.mesh.position.distanceTo(a.mesh.position) < 1) this.killMinion(m);
    }
  }

  spawnMinions(n, x, z) {
    for (let i = 0; i < n; i++) {
      const a = i / n * Math.PI * 2;
      const mesh = new THREE.Mesh(new THREE.IcosahedronGeometry(0.45, 1), new THREE.MeshStandardMaterial({ color: 0x6d6873, flatShading: true }));
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.12, 8, 6), new THREE.MeshBasicMaterial({ color: 0xff2a3a }));
      eye.position.set(0.15, 0.15, 0.38); const e2 = eye.clone(); e2.position.x = -0.15; mesh.add(eye, e2);
      mesh.castShadow = true;
      const px = Math.max(-18, Math.min(18, x + Math.cos(a) * 3)), pz = Math.max(-18, Math.min(18, z + Math.sin(a) * 3));
      mesh.position.set(px, Math.max(0, this.world.surfaceAt(px, pz).y) + 0.45, pz);
      this.world.scene.add(mesh);
      this.minions.push({ mesh, alive: true });
    }
  }

  killMinion(m) { m.alive = false; this.world.burst(m.mesh.position.x, m.mesh.position.y, m.mesh.position.z, '#aaa', 14, 4); this.world.scene.remove(m.mesh); this.g.audio.play('poof'); }

  enemyList() {
    return this.minions.filter(m => m.alive).map(m => ({ x: m.mesh.position.x, y: m.mesh.position.y, z: m.mesh.position.z, r: 0.5, damage: () => this.killMinion(m) }));
  }

  updateMinions(dt) {
    const ctrl = this.ctrl;
    for (const m of this.minions) {
      if (!m.alive) continue;
      const p = m.mesh.position, dx = ctrl.pos.x - p.x, dz = ctrl.pos.z - p.z, d = Math.hypot(dx, dz) || 1;
      const frozen = this.g.runtime.has('freeze');
      if (!frozen) { p.x += dx / d * 2.6 * dt; p.z += dz / d * 2.6 * dt; }
      p.y = Math.max(0, this.world.surfaceAt(p.x, p.z).y) + 0.45 + Math.abs(Math.sin(this.g.t * 8 + p.x)) * 0.2;
      m.mesh.lookAt(ctrl.pos.x, p.y, ctrl.pos.z);
      if (Math.hypot(dx, ctrl.pos.y + 0.6 - p.y, dz) < 0.95) {
        if (ctrl.vel.y < -2 || this.g.runtime.active) { this.killMinion(m); ctrl.vel.y = 9; }
        else if (!frozen) this.hurt({ x: dx, z: dz });
      }
    }
    this.minions = this.minions.filter(m => m.alive);
  }

  hurt(dir, force = false) {
    const g = this.g, ctrl = this.ctrl;
    if (this.invuln > 0 || this.phase !== 'play') return;
    if (!force && (g.runtime.has('shield') || g.runtime.has('giant'))) { this.world.shake(0.3); return; }
    this.hearts--; this.invuln = 1.5;
    const d = Math.hypot(dir.x, dir.z) || 1;
    ctrl.vel.set(dir.x / d * 8, 7, dir.z / d * 8); ctrl.grounded = false; ctrl.groundObj = null;
    g.audio.play('hurt'); g.ui.flashDamage(); this.world.shake(0.5);
    g.ui.setHearts(Math.max(0, this.hearts), 3, this.hearts);
    this.pipSay(['OUCH!', 'Ow ow ow!', 'My antenna!'][Math.floor(Math.random() * 3)], 1);
    if (this.hearts <= 0) {
      this.deaths++; g.stats.deaths = this.deaths; this.hearts = 3;
      g.ui.caption(this.data.death_lines[this.deaths % 4], 4);
      setTimeout(() => { g.ui.setHearts(3, 3); this.respawn(); }, 600);
      this.dm.trigger('death');
    }
  }

  abyss() {
    const g = this.g;
    this.deaths++; g.stats.deaths = this.deaths;
    g.ui.caption('You fell into the Carpet Abyss. ' + this.data.death_lines[this.deaths % 4], 4);
    g.audio.play('sad');
    this.respawn();
    this.dm.trigger('death');
  }

  respawn() {
    const p = this.ctrl.lastSafe;
    this.ctrl.teleport(p.x, p.y + 3, p.z);
    this.invuln = 1.5; this.cannon = null; this.ctrl.frozen = false;
  }

  onQuest(q) {
    const g = this.g;
    g.audio.play('quest'); g.ui.setQuests(this.quests.panel());
    this.coins += 5; g.ui.setCoins(this.coins); g.stats.coins = this.coins;
    this.world.confetti(this.ctrl.pos.x, this.ctrl.pos.y + 2, this.ctrl.pos.z, 60);
    g.ui.titleCard('QUEST COMPLETE', q.description, 3);
    this.dm.trigger('quest');
    if (this.quests.completed >= 2 && this.boss.state === 'dormant') setTimeout(() => this.boss.awaken(), 2500);
  }

  unlock(msg) {
    this.unlocked = true;
    const t = this.world.objects.get(this.data.treasure_id);
    if (t) { t.unlocked = true; t.refreshLabel(); }
    this.g.ui.narrate(msg); this.g.audio.play('magic');
  }

  victory() {
    if (this.phase !== 'play') return;
    const g = this.g;
    this.phase = 'victory'; this.t = 0;
    this.dm.enabled = false; this.sync.stop();
    g.runtime.end(true);
    g.ui.showHUD(false); g.ui.clearBubbles();
    document.getElementById('tiltshift').classList.add('hidden');
    g.audio.play('open'); g.audio.play('fanfare');
    const t = this.world.objects.get(this.data.treasure_id);
    if (t) this.world.confetti(t.x, t.top + 1, t.z, 200);
    g.pip.setCarry('trophy');
    g.ui.titleCard('TREASURE!', this.data.win_line, 5);
    g.diary?.log('treasure', { name: t?.data.name, title: this.data.title, boss: this.boss.state });
    g.audio.speak(this.data.win_line, { force: true });
  }

  // ---------- Dungeon Master ----------
  dmState() {
    const near = this.nearest();
    return {
      time_s: Math.round(this.g.t), deaths: this.deaths, coins: this.coins, near_object_id: near?.id || null,
      pip_on: this.ctrl.groundObj?.id || 'table', objects: [...this.world.objects.values()].map(o => ({ id: o.id, name: o.data.name, behavior: o.behavior })),
      quests: this.quests.list.map(q => ({ type: q.type, done: q.done })), boss: { state: this.boss.state, hp: this.boss.hp }, allies: this.allies.length,
    };
  }

  applyDM({ narration, event }) {
    if (this.phase !== 'play') return;
    const g = this.g, w = this.world, ev = event || {};
    g.ui.narrate(narration); g.ui.caption(narration, 4);
    let tgt = w.objects.get(ev.target_id); const oth = w.objects.get(ev.other_id);
    if (tgt === this.boss.obj || tgt?.isTreasure) tgt = [...w.objects.values()].find(o => !o.isBoss && !o.isTreasure);
    switch (ev.type) {
      case 'object_mutiny':
        if (tgt) { tgt.redEyes = true; tgt._beh = tgt._beh || tgt.behavior; tgt.behavior = 'hazard'; this.objSay(tgt, 'MUTINY! Off my desk, crumb!'); this.events.mutiny = { o: tgt, t: 15 }; } break;
      case 'rival_banter':
        if (tgt && oth) { this.objSay(tgt, `${oth.data.name}? ${tgt.data.quips[1]}`); setTimeout(() => this.objSay(oth, `Oh please. ${oth.data.quips[2]}`), 2600); } break;
      case 'earthquake':
        w.shake(2); g.audio.play('rumble'); for (const o of w.objects.values()) o.wobble = 1;
        if (this.ctrl.grounded) { this.ctrl.vel.y = 7; this.ctrl.grounded = false; } break;
      case 'coin_rain':
        for (let i = 0; i < 15; i++) { const c = w.addCoin(this.ctrl.pos.x + (Math.random() - 0.5) * 12, 12 + Math.random() * 6, this.ctrl.pos.z + (Math.random() - 0.5) * 12); c.falling = true; c.vy = 0; } break;
      case 'lights_out': w.setLightsOut(true); this.events.lights = 15; break;
      case 'low_gravity': this.events.lowGrav = 20; break;
      case 'minion_swarm': this.spawnMinions(5, this.ctrl.pos.x, this.ctrl.pos.z); break;
      case 'object_grows': if (tgt) { this.events.grow = { o: tgt, t: 20 }; this.objSay(tgt, 'I feel… TALLER.'); } break;
    }
  }

  updateEvents(dt) {
    const e = this.events, w = this.world;
    if (e.lights > 0) { e.lights -= dt; if (e.lights <= 0) w.setLightsOut(false); }
    if (e.lowGrav > 0) e.lowGrav -= dt;
    if (e.grow) { e.grow.t -= dt; e.grow.o.heightScale += ((e.grow.t > 0 ? 1.5 : 1) - e.grow.o.heightScale) * Math.min(1, dt * 2); if (e.grow.t < -2) { e.grow.o.heightScale = 1; e.grow = null; } }
    if (e.mutiny) { e.mutiny.t -= dt; if (e.mutiny.t <= 0) { const o = e.mutiny.o; o.behavior = o._beh; o.redEyes = false; this.objSay(o, 'Fine. Mutiny over.'); e.mutiny = null; } }
  }

  // ---------- Reality Sync ----------
  async doSync(reason) {
    const g = this.g;
    let next = null, frame = null;
    if (g.demo) {
      if (this._demoSynced) { g.ui.toast('The demo desk already changed once.', 2); return; }
      this._demoSynced = true;
      g.fakeDesk.applyChange(DEMO_SYNC_CHANGE); g.fakeDesk.draw(g.t);
      frame = g.camera.captureCanvas(1280);
      next = JSON.parse(JSON.stringify(this.data));
      for (const [id, m] of Object.entries(DEMO_SYNC_CHANGE.move)) { const o = next.objects.find(x => x.id === id); if (o) o.floor = { ...m.floor }; }
      next.objects = next.objects.filter(o => !DEMO_SYNC_CHANGE.remove.includes(o.id));
      next.objects.push(...JSON.parse(JSON.stringify(DEMO_SYNC_CHANGE.add)));
    } else if (hasKey() && g.camera.source === 'camera') {
      g.ui.toast('Reality changed! Re-scanning the desk…', 3);
      g.ui.setLive('active', 'architect re-scanning');
      try {
        next = await runArchitect({ frame: g.camera.captureFrame(768, 0.75), currentWorld: this.data, instruction: 'The real table changed. Keep ids and personalities for objects still present even if moved; add new objects with full personalities; omit removed ones.' });
        frame = g.camera.captureCanvas(1280);
      } catch (e) { g.ui.toast('Reality Sync failed — the desk stays as it was.', 3); }
      g.ui.setLive('watching', 'dungeon master ready');
    } else if (g.camera.source === 'camera' && g.spotter?.status === 'ready') {
      // No key: re-scan with the on-device detector and diff against the current world.
      const dets = g.spotter.detect(g.camera.video, g.camera.width, g.camera.height);
      frame = g.camera.captureCanvas(1280);
      next = JSON.parse(JSON.stringify(this.data));
      const keep = new Set([next.boss.object_id, next.treasure_id, 'crumb', 'eraser']);
      const matched = new Set();
      let n = 0;
      for (const d of dets.slice(0, 8)) {
        let best = null, bs = 0;
        for (const o of next.objects) {
          if (matched.has(o.id)) continue;
          const s = iou(o.image_box, d.box) + (o.label === d.label ? 0.6 : 0);
          if (s > bs) { bs = s; best = o; }
        }
        const p = personaFor(d.label);
        const isMatch = best && bs > 0.5;
        const fresh = synthObject({ id: isMatch ? best.id : `${d.label.replace(/\W+/g, '')}s${Date.now() % 10000}${n++}`, label: d.label, name: p.name, mood: p.mood, role: p.role, quip: p.quip, personality: p.personality, box: d.box }, n);
        if (isMatch) { matched.add(best.id); best.image_box = d.box; best.floor = { ...best.floor, x: fresh.floor.x, z: fresh.floor.z }; }
        else if (next.objects.length < 10) { next.objects.push({ ...fresh, shape: fresh.shape, behavior: fresh.behavior, params: fresh.params, voice: fresh.voice, quips: fresh.quips, secret: 'I just got here.', height_cm: fresh.height_cm }); matched.add(fresh.id); }
      }
      next.objects = next.objects.filter(o => matched.has(o.id) || keep.has(o.id));
    } else { g.ui.toast('Reality Sync works with the real camera or the demo desk (press Y).', 4); return; }
    if (!next || this.phase !== 'play') return;
    this.applySync(next, frame);
  }

  applySync(next, frame) {
    const g = this.g, w = this.world, d = this.data;
    const keep = new Set([d.boss.object_id, d.treasure_id]);
    const newIds = new Set(next.objects.map(o => o.id));
    let moved = 0, added = 0, removed = 0;
    for (const nd of next.objects) {
      const o = w.objects.get(nd.id);
      if (o) {
        const m = floorToWorld(nd.floor, d.table_width_cm, nd.height_cm);
        if (Math.hypot(m.x - o.x, m.z - o.z) > 1) { o.slide = { t: 0, dur: 1.5, fx: o.x, fz: o.z, tx: m.x, tz: m.z, fr: o.rot, tr: m.rot }; moved++; this.objSay(o, 'WHOA! Who moved me?!'); }
      } else {
        const no = new LivingObject3D(nd, frame || this.frame, { tableWidthCm: d.table_width_cm });
        no.yOffset = -no.h - 0.5; no.rising = 0; w.addObject(no); d.objects.push(nd); added++;
        setTimeout(() => this.objSay(no, `Hello! I am ${nd.name}. ${nd.quips[0]}`), 1200);
      }
    }
    for (const o of [...w.objects.values()]) {
      if (newIds.has(o.id) || keep.has(o.id)) continue;
      removed++; this.objSay(o, 'Goodbye, cruel desk… 😢'); g.audio.play('sad');
      const sink = () => { o.yOffset -= 0.05; if (o.yOffset > -o.h - 0.5) requestAnimationFrame(sink); else { w.removeObject(o.id); d.objects = d.objects.filter(x => x.id !== o.id); } };
      setTimeout(sink, 1200);
      for (const q of this.quests.list) if (!q.done && q.targets.includes(o.id)) { q.done = true; g.ui.narrate(`${o.data.name} left reality, so its quest completes itself.`); }
    }
    // new objects rise
    const rise = () => { let any = false; for (const o of w.objects.values()) if (o.rising !== undefined) { o.rising += 0.03; o.yOffset = (-o.h - 0.5) * (1 - easeBack(Math.min(1, o.rising))); if (o.rising >= 1) { o.yOffset = 0; delete o.rising; } else any = true; } if (any) requestAnimationFrame(rise); };
    rise();
    g.ui.setQuests(this.quests.panel());
    const msg = `Reality Sync: ${moved} moved, ${added} appeared, ${removed} vanished.`;
    g.ui.narrate(msg); g.audio.play('magic');
    this.dm.trigger('sync');
  }

  // ---------- power-ups in 3D ----------
  usePowerup(i) {
    const pu = this.g.collection[i];
    if (!pu) return;
    const cd = this.cooldowns.get(i) || 0;
    if (cd > this.g.t) { this.g.ui.toast(`${pu.name} is recharging (${Math.ceil(cd - this.g.t)}s)`, 1.5); return; }
    this.g.runtime.activate(pu);
    this.cooldowns.set(i, this.g.t + (pu.duration_s || 12) + 12);
    this.g.audio.play('powerup');
    this.pipSay(pu.shout || pu.name, 0);
  }

  renderInv() {
    const g = this.g;
    g.ui.renderInventory(g.collection.slice(0, 6).map((pu, i) => {
      const cd = this.cooldowns.get(i) || 0, total = (pu.duration_s || 12) + 12;
      return { pu, active: g.runtime.active?.pu === pu, cooldown: cd > g.t ? (cd - g.t) / total : 0 };
    }));
  }

  runtimeAdapter() {
    const self = this, g = this.g;
    const keyMap = { left: 'KeyA', right: 'KeyD', up: 'KeyW', down: 'KeyS', space: 'Space', e: 'KeyE' };
    const fwd = (x, z) => (z === 0 && x !== 0 ? [self.ctrl.facing.x * x, self.ctrl.facing.z * x] : [x, z]);
    g.runtime.setAdapter({
      dims: '3d',
      pip: {
        get x() { return self.ctrl.pos.x; }, get y() { return self.ctrl.pos.y + 0.8 * self.ctrl.sizeMul; }, get z() { return self.ctrl.pos.z; },
        get vx() { return self.ctrl.vel.x; }, get vy() { return self.ctrl.vel.y; }, get vz() { return self.ctrl.vel.z; },
        get scale() { return self.ctrl.sizeMul; }, get grounded() { return self.ctrl.grounded; },
        impulse(x, y, z) { const [a, b] = fwd(+x || 0, +z || 0); self.ctrl.impulse(a, +y || 0, b); },
        setGravityScale(s) { self.ctrl.gravityScale = Math.max(-1, Math.min(3, +s || 0)); },
        setScale(s) { self.ctrl.sizeMul = Math.max(0.3, Math.min(2.5, +s || 1)); },
        setTint(h) { g.pip.setTint(h); },
        teleport(x, y, z) { self.ctrl.teleport(+x || 0, (+y || 0) - 0.8, +z || 0); },
      },
      get enemies() { return self.enemyList(); },
      get objects() { return [...self.world.objects.values()].map(o => ({ id: o.id, name: o.data.name, x: o.x, y: o.top, z: o.z, w: o.w, h: o.h, d: o.d })); },
      get goal() {
        const q = self.quests?.list.find(q => !q.done);
        const o = self.world.objects.get(q ? q.targets[q.type === 'deliver' && q.stage === 1 ? 1 : 0] : self.data?.treasure_id);
        return o ? { x: o.x, y: o.top + 1, z: o.z } : null;
      },
      get facing() { return 1; },
      input: { isDown: k => g.keysDown.has(keyMap[k] || k) },
      spawnParticle(x, y, z, c, s, vx, vy, vz, life) { self.world.spawnParticle(x, y, z, c, s, vx, vy, vz, life); },
      spawnProjectile(x, y, z, vx, vy, vz, c, r) { const [a, b] = fwd(vx, vz); return self.world.spawnProjectile(x, y, z, a, vy, b, c, r); },
      say(t) { self.pipSay(t, 1.5); },
      shake(a) { self.world.shake(a); },
      sound(n) { g.audio.play(n); },
      setProp(n, c) { g.pip.setProp(n, c); },
      reset() { self.ctrl.gravityScale = 1; self.ctrl.sizeMul = 1; g.pip.setTint(null); g.pip.setProp(null); },
    });
  }

  updatePip(dt) {
    const g = this.g, ctrl = this.ctrl, pip = g.pip;
    pip.root.position.copy(ctrl.pos);
    pip.root.scale.setScalar(ctrl.sizeMul);
    const yaw = Math.atan2(ctrl.facing.x, ctrl.facing.z);
    pip.root.rotation.set(0, yaw, 0);
    if (this.phase === 'play') pip.root.visible = !(this.invuln > 0 && Math.floor(g.t * 12) % 2 === 0);
    let e = 'happy';
    if (g.runtime.active) e = 'heroic';
    if (this.idle > 10) e = 'sleepy';
    if (this.dizzy > 0) e = 'dizzy';
    if (this.invuln > 0.8 || this.boss?.state === 'telegraph' || this.cannon) e = 'scared';
    if (this.phase === 'victory') e = 'excited';
    pip.update(dt, {
      emotion: e, speed: Math.min(1, Math.hypot(ctrl.vel.x, ctrl.vel.z) / 6), facing: 0, grounded: ctrl.grounded,
      vy: ctrl.vel.y, tumbling: !!this.cannonFlying, tumbleDir: 1, screaming: !!this.cannonFlying || (this.phase === 'rise' && !ctrl.grounded), look: { x: 0, y: 0 },
    });
  }

  render() { this.world.render(); }

  exit() {
    const g = this.g;
    g.runtime.end(true);
    this.sync?.stop();
    if (this.dm) this.dm.enabled = false;
    this.boss?.dispose();
    g.scene.add(g.pip.root); // move Pip back before disposing the 3D world
    g.pip.enableShadows(false); g.pip.setCarry(null);
    this.world.dispose();
    document.getElementById('tiltshift').classList.add('hidden');
    g.renderer.toneMapping = THREE.NoToneMapping;
    g.renderer.setClearColor(0, 0);
    g.ui.clearBubbles(); g.ui.setBoss(null);
  }
}
