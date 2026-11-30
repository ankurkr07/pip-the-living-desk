// ACT 1: LIVE (AR). Pip lives on the mirrored camera feed (or the demo fake desk).
// Hands are terrain, real objects come alive (director), power-ups are summoned,
// gremlins attack, and a SHRINK PORTAL eventually opens. Also hosts the final
// "unshrunk" victory scene (ending mode) where Pip holds the treasure trophy.

import * as THREE from 'three';
import { CONFIG } from '../config.js';
import { Body2D } from './physics2d.js';
import { HomeCloud } from './terrain.js';
import { GoalManager } from './goals.js';
import { Director } from './director.js';
import { Gremlins } from './enemies.js';
import { PipBrain } from '../pip/pip-brain.js';
import { memory } from '../memory.js';
import { hasKey } from '../api.js';
import { compileWildcard, inventWildcard } from '../powerups/wildcard.js';
import { nearestPalette } from '../powerups/palette.js';
import { DEMO_POWERUPS, STAR_POWERUPS, DEMO_WILDCARD } from '../demo-data.js';
import { AwwLayer } from './aww.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export class LiveAct {
  /** g = shared game context from main.js */
  constructor(g) {
    this.g = g;
    this.body = new Body2D(g.u);
    this.brain = new PipBrain(this.body, g.ui, g.audio);
    this.cloud = new HomeCloud();
    this.stars = new GoalManager();
    this.gremlins = new Gremlins();
    this.director = null;
    this.projectiles = [];
    this.summonQueue = [];
    this.summoning = false;
    this.trophy = null;
    this.aww = new AwwLayer(this);
  }

  get u() { return this.g.u; }

  // ------------------------------------------------------------------
  // lifecycle
  // ------------------------------------------------------------------
  /** opts: { ending: bool } */
  enter(opts = {}) {
    const g = this.g;
    this.ending = !!opts.ending;
    this.score = this.ending ? (g.stats.score || 0) : 0;
    this.hearts = CONFIG.HEARTS;
    this.over = false;
    this.grab = null; this.thrown = null; this.hiding = false;
    this.prevPinch = new Map(); this.touchedHands = new Set(); this.sawHand = false;
    this.invuln = 0;
    this.portal = null;
    this.goal = null;
    this.starCount = 0;
    this.projectiles = [];
    this.summonQueue = []; this.summoning = false;
    this.layout();
    this.body.teleport(this.cloud.x, this.cloud.y - 0.05 * this.u);
    this.body.parachute = false;
    this.body.gravityScale = 1; this.body.setSize(1);
    this.stars.current = null; this.stars.pending = 1.2;
    this.gremlins.reset();
    this.aww.reset();
    this.gremlins.enabled = !this.ending;

    // Director: Claude when a key is present, scripted in demo, otherwise off (stars only).
    const mode = this.ending ? 'off' : g.demo ? 'demo' : g.cameraMode ? (hasKey() ? 'claude' : 'local') : 'off';
    this.director = new Director({ camera: g.camera, mode, spotter: g.spotter });
    this._wireDirector();
    this.director.start();

    g.ui.setHudMode('live');
    g.ui.setScore(this.score);
    g.ui.setHearts(this.hearts, CONFIG.HEARTS);
    g.ui.setPowerup(null);
    g.ui.setGoal('…');
    g.ui.setLive(mode === 'claude' || mode === 'local' ? 'watching' : 'idle', mode === 'claude' ? 'director ready' : mode === 'demo' ? 'demo director' : mode === 'local' ? 'on-device vision (no key)' : 'director asleep');
    g.ui.pipAnchor = () => ({ x: this.body.x, y: this.body.y - (this.hiding ? 1.4 : 2.05) * this.u * this.body.sizeMul - (this.body.parachute ? 2.4 * this.u : 0) });
    g.runtime.setAdapter(this._adapter());
    g.runtime.onEnd = pu => { this.brain.heroic = false; g.ui.setPowerup(null); this.brain.say(`${pu.name} wore off!`, { cooldown: 1 }); };
    g.runtime.onGlitch = (pu, key) => g.ui.toast(`"${pu.name}" glitched — falling back to ${key}`, 3);

    g.scene.add(g.pip.root);
    g.pip.enableShadows(false);
    g.pip.setCarry(this.ending ? null : null);

    if (this.ending) {
      this._makeTrophy();
    } else {
      g.ui.clearCollection();
      for (const pu of g.collection) g.ui.addCollection(pu);
      g.ui.narrate(g.demo
        ? 'Welcome to the Demo Desk. Eight objects. One samosa. Zero chill.'
        : 'Somewhere inside your webcam, a tiny creature named Pip wakes up.');
      setTimeout(() => {
        if (g.mode !== 'LIVE' || this.ending) return;
        g.ui.narrate(g.demo ? 'Arrow keys steer Pip. The glowing paddle follows your mouse. Reach the golden goals.'
          : g.cameraMode ? 'Hold a hand out flat. Pip will need a bridge.' : 'The glowing paddle is your hand now. Click Pip to grab him.');
      }, 4000);
    }
  }

  exit() {
    const g = this.g;
    g.runtime.end(true);
    if (this.trophy) { g.scene.remove(this.trophy); this.trophy = null; }
    g.ui.clearBubbles();
    g.ui.setPowerup(null);
  }

  layout() {
    this.body.setUnit(this.u);
    this.cloud.layout(this.g.W, this.g.H, this.u);
  }

  _wireDirector() {
    const d = this.director, g = this.g;
    d.onPipSays = text => { if (!this.ending) this.brain.say(text, { cooldown: 3 }); };
    d.onNarrate = text => g.ui.narrate(text);
    d.onGoal = obj => { if (obj && !this.portal) g.ui.setGoal(obj.name); };
    d.onPowerup = (pu, src) => this.summon(pu, src);
    d.onNewObject = o => {
      g.diary?.log('met', { label: o.label, name: o.name });
      if (o.greeting) setTimeout(() => this._objectSay(o, o.greeting), 900 + Math.random() * 1500);
    };
  }

  // ------------------------------------------------------------------
  // power-ups
  // ------------------------------------------------------------------
  /** Queue a power-up summon from a living object (or Pip himself if src is null). */
  summon(pu, src) {
    // Never grant the same power-up twice in one session.
    if (this.g.collection.some(p => p.name === pu.name && p.source_label === pu.source_label) || this.summonQueue.some(j => j.pu.name === pu.name)) return;
    this.summonQueue.push({ pu: { ...pu }, src });
    if (!this.summoning) this._nextSummon();
  }

  async _nextSummon() {
    const job = this.summonQueue.shift();
    if (!job) { this.summoning = false; return; }
    this.summoning = true;
    const g = this.g, { pu, src } = job;
    const from = src?.cur ? { x: (src.cur.x1 + src.cur.x2) / 2, y: src.cur.y1 } : { x: this.body.x, y: this.body.y - 2.5 * this.u };
    let wild = false;
    if (pu.effect === 'wildcard') {
      try {
        if (pu.name === DEMO_WILDCARD.name || !hasKey()) pu.compiled = compileWildcard(DEMO_WILDCARD);
        else {
          g.ui.toast(`✨ Claude is inventing a brand-new mechanic for ${pu.source_label}…`, 4);
          g.ui.setLive('active', 'inventing mechanic');
          pu.compiled = await inventWildcard(pu.wildcard_idea || pu.name);
          g.ui.setLive('watching');
        }
        pu.name = pu.compiled.name || pu.name;
        wild = true;
      } catch (e) {
        console.warn('[wildcard] invention failed:', e.message);
        const key = nearestPalette(pu.wildcard_idea || pu.name);
        g.ui.toast(`The mechanic fizzled — it became ${key} instead.`, 3);
        pu.effect = key;
        g.ui.setLive(this.director?.mode === 'claude' ? 'watching' : 'idle');
      }
    }
    if (this.g.mode !== 'LIVE') { this.summoning = false; return; }
    if (src) this._objectSay(src, wild ? 'I just invented PHYSICS.' : 'Take my power, tiny one!');
    g.audio.play('magic');
    await g.ui.flyCard(pu, from, () => ({ x: this.body.x, y: this.body.y - 1.2 * this.u }), { wild });
    if (this.g.mode !== 'LIVE') { this.summoning = false; return; }
    g.audio.play('fanfare'); g.audio.play('powerup');
    this.g.fx.sparkle(this.body.x, this.body.y - this.u, 24, this.u, pu.color);
    this.brain.say(pu.shout || `${pu.name}!`, { cooldown: 0 });
    this.brain.heroic = true;
    g.runtime.activate(pu);
    g.collection.push(pu);
    g.stats.invented.push(`${pu.name} (${pu.effect === 'wildcard' ? 'invented mechanic' : pu.effect}) ← ${pu.source_label}`);
    g.ui.addCollection(pu);
    g.diary?.log(wild ? 'wildcard' : 'powerup', { name: pu.name, source: pu.source_label, effect: pu.effect });
    g.ui.narrate(wild ? `A NEW MECHANIC enters the universe: "${pu.name}". Physics files a complaint.` : `${pu.source_label} grants Pip "${pu.name}"!`);
    if (g.collection.length >= 3 && !this.portal) setTimeout(() => this.openPortal(), 2500);
    this._nextSummon();
  }

  _adapter() {
    const self = this, g = this.g, b = this.body;
    const U = () => self.u;
    const keyMap = { left: 'ArrowLeft', right: 'ArrowRight', up: 'ArrowUp', down: 'ArrowDown', space: 'Space', e: 'KeyE' };
    return {
      dims: '2d',
      pip: {
        get x() { return b.x / U(); },
        get y() { return -(b.y - 0.8 * U() * b.sizeMul) / U(); },
        get z() { return 0; },
        get vx() { return b.vx / U(); },
        get vy() { return -b.vy / U(); },
        get vz() { return 0; },
        get scale() { return b.sizeMul; },
        get grounded() { return !!b.grounded; },
        impulse(x, y) { b.impulse((+x || 0) * U(), -(+y || 0) * U()); },
        setGravityScale(s) { b.gravityScale = clamp(+s || 0, -1, 3); },
        setScale(s) { b.setSize(clamp(+s || 1, 0.3, 2.5)); },
        setTint(hex) { g.pip.setTint(hex); },
        teleport(x, y) { b.teleport((+x || 0) * U(), -(+y || 0) * U() + 0.8 * U()); b.parachute = false; },
      },
      get enemies() { return self.gremlins.apiList(U()); },
      get objects() {
        return self.director ? [...self.director.objects.values()].filter(o => o.cur).map(o => ({
          id: o.id, name: o.name, x: (o.cur.x1 + o.cur.x2) / 2 / U(), y: -o.cur.y1 / U(), z: 0,
          w: (o.cur.x2 - o.cur.x1) / U(), h: (o.cur.y2 - o.cur.y1) / U(), d: 1,
        })) : [];
      },
      get goal() { return self.goal ? { x: self.goal.x / U(), y: -self.goal.y / U(), z: 0 } : null; },
      get facing() { return self.brain.facing < -0.1 ? -1 : 1; },
      input: { isDown: k => g.keysDown.has(keyMap[k] || k) },
      spawnParticle(x, y, z, color, size, vx, vy, vz, life) { g.fx.spawn(x * U(), -y * U(), color, size * U(), vx * U(), -vy * U(), life); },
      spawnProjectile(x, y, z, vx, vy, vz, color, radius) {
        if (self.projectiles.length > 40) return null;
        const p = { x, y, z: 0, vx, vy, vz: 0, color, r: radius, alive: true, life: 2.5, pierce: false };
        self.projectiles.push(p);
        return p;
      },
      say(text) { self.brain.say(text, { cooldown: 1.5 }); },
      shake(a) { g.shake(a); },
      sound(n) { g.audio.play(n); },
      setProp(name, color) { g.pip.setProp(name, color); },
      reset() { b.gravityScale = 1; b.setSize(1); g.pip.setTint(null); g.pip.setProp(null); },
    };
  }

  _updateProjectiles(dt) {
    const u = this.u;
    for (const p of this.projectiles) {
      if (!p.alive) continue;
      p.life -= dt;
      if (p.life <= 0) { p.alive = false; continue; }
      p.x += p.vx * dt; p.y += p.vy * dt;
      p.sx = p.x * u; p.sy = -p.y * u; p.sr = Math.max(3, p.r * u);
      for (const gr of this.gremlins.list) {
        if (!gr.alive) continue;
        if (Math.hypot(gr.x - p.sx, gr.y - p.sy) < gr.r + p.sr) {
          this.gremlins.kill(gr);
          this.g.fx.sparkle(gr.x, gr.y, 10, u, p.color);
          this.g.audio.play('poof');
          this.score += 25; this.g.ui.setScore(this.score);
          if (!p.pierce) { p.alive = false; break; }
        }
      }
    }
    this.projectiles = this.projectiles.filter(p => p.alive);
  }

  // ------------------------------------------------------------------
  // portal
  // ------------------------------------------------------------------
  openPortal() {
    if (this.portal || this.ending) return;
    const obj = this.director?.goalObject;
    this.portal = { obj, x: this.goal?.x ?? this.g.W * 0.7, y: this.goal?.y ?? this.g.H * 0.4, age: 0 };
    this.stars.current = null;
    this.g.audio.play('portal');
    this.g.ui.setGoal('THE SHRINK PORTAL');
    this.g.ui.titleCard('THE SHRINK PORTAL OPENS', 'Get Pip into the swirl…', 3);
    this.g.ui.narrate('Reality wobbles. A shrink portal tears open. Pip gulps audibly.');
    this.brain.say('Is that… a portal? Into the DESK?', { cooldown: 0 });
  }

  // ------------------------------------------------------------------
  // per-frame
  // ------------------------------------------------------------------
  update(dt, now) {
    const g = this.g, u = this.u, t = g.t, b = this.body;

    // 1. Terrain: hands + home cloud + living objects
    const handList = g.hands.update(now, u);
    this.cloud.update(dt, t);
    this.director.update(dt, t, { pipScreen: b.center, powerupCount: g.collection.length });
    const objCols = this.director.colliders();
    const colliders = this.cloud.colliders.concat(objCols, ...handList.map(h => h.colliders));

    if (handList.length && !this.sawHand) {
      this.sawHand = true;
      this.brain.onFirstHand();
      if (!this.ending) g.ui.narrate('A HAND appears. Pip has never trusted anything more.');
    }

    // 2. Grab / throw / hide
    this._updateGrab(handList, dt);
    const wasHiding = this.hiding;
    const c = b.center;
    this.hiding = !this.grab && handList.some(h => h.fist && Math.hypot(h.palmCenter.x - c.x, h.palmCenter.y - c.y) < CONFIG.FIST_RADIUS_U * u);
    if (this.hiding && !wasHiding) { g.audio.play('hide'); this.brain.onHide(); }

    // 3. Goal selection (portal > director object > star)
    this._updateGoal(dt);

    // 3b. The aww layer (naps, boops, loneliness)
    this.aww.update(dt, handList);

    // 4. Brain + physics
    this.brain.update(dt, { colliders, keys: g.keys, grabbed: !!this.grab, hiding: this.hiding, u, t });
    if (this.aww.blockWalk && !(g.keys.left || g.keys.right)) b.walkDir = 0;
    g.keys.jumpPressed = false;
    if (!this.grab) {
      b.step(dt, colliders);
      if (b.x < b.halfW) { b.x = b.halfW; if (b.vx < 0) b.vx *= -0.4; }
      if (b.x > g.W - b.halfW) { b.x = g.W - b.halfW; if (b.vx > 0) b.vx *= -0.4; }
      if (b.y < -6 * u && b.vy < 0) b.vy *= 0.9; // don't escape into orbit
    }
    this._handleBodyEvents();
    this.invuln = Math.max(0, this.invuln - dt);

    // 5. Power-ups, projectiles, gremlins
    g.runtime.update(dt, t);
    if (g.runtime.active) g.ui.setPowerup(g.runtime.name, g.runtime.timeLeft);
    this._updateProjectiles(dt);
    if (!this.ending) this._updateGremlins(dt);

    // 6. The Void
    if (!this.grab && !this.over && b.y - b.height > g.H + 10) {
      if (this.ending) { this._respawn(); }
      else { this.brain.say('void', { cooldown: 2, voice: false }); this._loseHeart(); }
    }

    // 7. Goal reached?
    if (!this.over && !this.ending) this._checkGoal();

    // 8. Pip model
    this._updatePipModel(dt, handList);
    if (this.ending) this._updateTrophy(handList, dt);

    // 9. Overlay
    const ov = g.overlay;
    g.fx.update(dt, u);
    ov.begin();
    ov.drawHands(handList, t);
    this.cloud.draw(ov.ctx, t);
    ov.drawObjects(this.director.objects, c, t, this.portal ? null : this.director.goalId, u, dt);
    ov.drawShadow(b, colliders, u);
    if (this.portal) {
      this.portal.age += dt;
      ov.drawPortal(this.portal.x, this.portal.y, t, u, Math.min(1, this.portal.age * 1.5));
    } else if (this.goal && !this.ending) {
      ov.drawGoal({ ...this.goal, r: 0.75 * u, age: this.goal.age ?? 1 }, { x: b.x, y: b.y - 0.8 * u }, t, u);
    }
    this.gremlins.draw(ov.ctx, u, t);
    ov.drawProjectiles(this.projectiles);
    g.fx.draw(ov.ctx);
    if (g.runtime.active) ov.drawTimerRing(c.x, c.y, g.runtime.fraction, g.runtime.active.pu.color, u, t);
    if (g.debug) {
      ov.drawDebug(handList, colliders, b, u);
      g.ui.debug(
        `fps ${g.fps.toFixed(0)}  detect ${g.hands.detectMs.toFixed(1)}ms  src ${g.camera.source}${g.demo ? ' DEMO' : ''}\n` +
        `hands ${handList.length}  ${handList.map(h => `#${h.id}${h.pinch ? ' pinch' : ''}${h.fist ? ' fist' : ''}`).join(' ')}\n` +
        `pip x${b.x.toFixed(0)} y${b.y.toFixed(0)} v(${(b.vx / u).toFixed(1)},${(b.vy / u).toFixed(1)})u ${b.grounded ? 'GROUND' : 'AIR'} ${this.brain.emotion}\n` +
        `objects ${this.director.objects.size} goal ${this.director.goalId || (this.stars.current ? 'star' : '-')} powerups ${g.collection.length} gremlins ${this.gremlins.list.length}\n` +
        `director ${this.director.mode} fails ${this.director.failures}`);
    }
  }

  _updateGoal(dt) {
    const u = this.u;
    if (this.ending) { this.goal = null; this.brain.setGoal(null); return; }
    if (this.portal) {
      const o = this.portal.obj;
      if (o?.cur && !o.fading) { this.portal.x = (o.cur.x1 + o.cur.x2) / 2; this.portal.y = o.cur.y1 - 1.4 * u; }
      this.goal = { x: this.portal.x, y: this.portal.y, name: 'SHRINK PORTAL', kind: 'portal', age: 1 };
    } else {
      const obj = this.director.active ? this.director.goalObject : null;
      if (obj?.cur) {
        this.stars.current = null;
        this.goal = { x: (obj.cur.x1 + obj.cur.x2) / 2, y: obj.cur.y1 - 1.3 * u, name: obj.name, kind: 'object', obj, age: 1 };
      } else {
        this.stars.update(dt);
        if (!this.stars.current && this.stars.pending <= 0) {
          const s = this.stars.spawn(this.g.W, this.g.H, u, this.body.center, { x: this.cloud.x, y: this.cloud.y, w: this.cloud.w });
          this.g.ui.setGoal(s.name);
          this.g.audio.play('sparkle');
        }
        const s = this.stars.current;
        this.goal = s ? { x: s.x, y: s.y, name: s.name, kind: 'star', age: s.age } : null;
      }
    }
    this.brain.setGoal(this.goal);
  }

  _checkGoal() {
    const u = this.u, b = this.body, c = b.center, gl = this.goal;
    if (!gl) return;
    if (gl.kind === 'portal') {
      if (Math.hypot(c.x - gl.x, c.y - gl.y) < 1.6 * u && !this.grab) {
        this.over = true;
        this.g.onShrink?.();
      }
      return;
    }
    const touching = Math.hypot(c.x - gl.x, c.y - gl.y) < 0.75 * u + 0.75 * u;
    const standing = gl.kind === 'object' && b.grounded?.object === gl.obj;
    if (!(touching || standing)) return;
    const g = this.g;
    this.score += CONFIG.GOAL_POINTS;
    g.ui.setScore(this.score);
    g.fx.confetti(gl.x, gl.y, 70, u);
    g.fx.sparkle(gl.x, gl.y, 16, u);
    g.audio.play('fanfare');
    this.brain.onGoal();
    g.diary?.log('goal', { name: gl.name });
    if (gl.kind === 'object') {
      const o = gl.obj;
      g.ui.narrate(`Pip conquers ${o.name}. +${CONFIG.GOAL_POINTS}.`);
      // Demo: the reached object grants its scripted power-up.
      if (this.director.mode === 'demo' && DEMO_POWERUPS[o.id] && !this.director.givenPowerups.has(o.label)) {
        this.director.markPowerupGiven(o.label);
        setTimeout(() => this.summon(DEMO_POWERUPS[o.id], o), 700);
      }
      this.director.markGoalReached();
    } else {
      this.stars.collect();
      this.starCount++;
      g.ui.setGoal('…');
      g.ui.narrate(this.starCount === 1 ? `Pip claims "${gl.name}". He will tell his grandchildren.` : `"${gl.name}" acquired. +${CONFIG.GOAL_POINTS}.`);
      // No director: every second star grants a scripted power-up so the game always progresses.
      if ((!this.director.active || this.director.objects.size === 0) && this.starCount % 2 === 0) {
        const pu = STAR_POWERUPS[(this.starCount / 2 - 1) % STAR_POWERUPS.length];
        setTimeout(() => this.summon(pu, null), 600);
      }
    }
  }

  _updateGremlins(dt) {
    const g = this.g, u = this.u, c = this.body.center;
    const r = this.gremlins.update(dt, { target: c, u, W: g.W, H: g.H, freeze: g.runtime.has('freeze') });
    if (r === 'spawned') g.ui.narrate(['A Dust Gremlin drifts in. It smells of under-the-sofa.', 'Dust Gremlins! The natural enemy of tidy desks.'][Math.floor(Math.random() * 2)]);
    for (const gr of this.gremlins.list) {
      if (!gr.alive || gr.frozen) continue;
      if (Math.hypot(gr.x - c.x, gr.y - c.y) > gr.r + 0.5 * u * this.body.sizeMul) continue;
      if (g.runtime.active) {
        this.gremlins.kill(gr); g.audio.play('poof'); g.fx.sparkle(gr.x, gr.y, 12, u, '#cccccc');
        this.score += 25; g.ui.setScore(this.score);
        this.brain.say('Power-up says NO to dust!', { cooldown: 4 });
      } else if (this.hiding || this.invuln > 0 || this.grab) {
        // immune
      } else {
        this.gremlins.kill(gr);
        g.fx.sparkle(gr.x, gr.y, 12, u, '#999');
        this.brain.say('ACHOO! A gremlin got me!', { cooldown: 2 });
        this._loseHeart(true);
      }
    }
  }

  _objectSay(o, text) {
    if (!o?.cur) return;
    this.g.ui.speak(`obj-${o.id}`, text, undefined, () => (o.cur && !o.fading ? { x: (o.cur.x1 + o.cur.x2) / 2, y: o.cur.y1 - 34 } : null), { cls: 'obj', who: o.name });
    this.g.audio.speak(text, { pitch: 0.75, rate: 1.0 });
  }

  // ------------------------------------------------------------------
  // grab / throw / events (Phase 1 logic)
  // ------------------------------------------------------------------
  _updateGrab(handList, dt) {
    const u = this.u, b = this.body, c = b.center, g = this.g;
    for (const h of handList) {
      const was = this.prevPinch.get(h.id) || false;
      if (h.pinch && !was && !this.grab && !this.over) {
        if (Math.hypot(h.pinchPoint.x - c.x, h.pinchPoint.y - c.y) < CONFIG.GRAB_RADIUS_U * u * Math.max(1, b.sizeMul)) {
          this.grab = { hand: h, theta: 0, omega: 0, pvx: h.pinchVel.x };
          b.grounded = null; b.parachute = false; this.thrown = null;
          this.brain.onGrab();
          g.audio.play('squeak');
        }
      }
    }
    this.prevPinch = new Map(handList.map(h => [h.id, h.pinch]));
    if (!this.grab) return;
    const gr = this.grab;
    const h = handList.includes(gr.hand) ? gr.hand : null;
    if (!h || !h.pinch) {
      const v = h ? h.pinchVel : { x: 0, y: 0 };
      const vx = clamp(v.x, -60 * u, 60 * u), vy = clamp(v.y, -60 * u, 60 * u);
      b.teleport(b.x, b.y, vx, vy);
      const fast = Math.hypot(vx, vy) / u > CONFIG.FAST_THROW_U;
      this.thrown = { fast, dir: Math.sign(vx) || 1 };
      g.audio.play(fast ? 'scream' : 'whoosh');
      this.brain.onThrow(fast);
      g.diary?.log('thrown', { fast });
      this.grab = null;
      return;
    }
    const L = 1.6 * u * b.sizeMul;
    const ax = clamp((h.pinchVel.x - gr.pvx) / Math.max(dt, 0.008), -250 * u, 250 * u);
    gr.pvx += (h.pinchVel.x - gr.pvx) * 0.5;
    const grav = CONFIG.GRAVITY_U * u;
    gr.omega += (-(grav / L) * Math.sin(gr.theta) - (ax / L) * Math.cos(gr.theta) * 0.5 - 2.2 * gr.omega) * dt;
    gr.theta = clamp(gr.theta + gr.omega * dt, -1.3, 1.3);
    b.x = h.pinchPoint.x + Math.sin(gr.theta) * L;
    b.y = h.pinchPoint.y + Math.cos(gr.theta) * L;
    b.vx = h.pinchVel.x; b.vy = h.pinchVel.y;
  }

  _handleBodyEvents() {
    const u = this.u, b = this.body, g = this.g;
    for (const ev of b.events) {
      if (ev === 'jump') { g.audio.play('jump'); g.pip.squash(0.25); }
      else if (ev === 'launch') { g.audio.play('whoosh'); this.brain.poke(); this.brain.say('launch', { cooldown: 3 }); }
      else if (ev.type === 'land') {
        const sp = ev.speed / u;
        if (b.parachute) { b.parachute = false; g.audio.play('softland'); }
        if (sp > 5) {
          g.pip.squash(-Math.min(0.5, sp * 0.02));
          g.fx.dust(b.x, b.y, Math.min(14, Math.round(sp * 0.6)), u);
          g.audio.play(sp > 14 ? 'land' : 'softland');
        }
        const o = ev.c.object;
        if (o) this._landOnObject(o, ev.c, sp);
        if (this.thrown) {
          if (o) memory.note(o.label, 'thrownAt', 'Pip was thrown at it');
          this.brain.onLand(this.thrown.fast);
          this.thrown = null;
        }
        this.brain.poke();
        const hand = ev.c.hand;
        if (hand && !this.touchedHands.has(hand.id)) {
          this.touchedHands.add(hand.id);
          this.brain.say('hand', { cooldown: 8 });
        }
      }
    }
    b.events.length = 0;
  }

  _landOnObject(o, col, sp) {
    const g = this.g, b = this.body, u = this.u;
    o.wobble = 1;
    if (!o.touched) {
      o.touched = true;
      if (o.quip) this._objectSay(o, o.quip);
    }
    if (o.role === 'bouncy') {
      b.grounded = null;
      b.vy = -clamp(sp * 0.9 * u, 15 * u, 22 * u);
      g.audio.play('boing');
    } else if (o.role === 'lava') {
      const safe = g.runtime.has('shield') || g.runtime.has('freeze') || this.invuln > 0;
      if (!safe) {
        b.grounded = null;
        b.vy = -15 * u;
        b.vx = (b.x < (o.cur.x1 + o.cur.x2) / 2 ? -1 : 1) * 5 * u;
        g.audio.play('fire');
        g.fx.sparkle(b.x, b.y, 14, u, '#ff7a1a');
        this.brain.say('HOT HOT HOT HOT!', { cooldown: 2 });
        this._loseHeart(true);
      }
    }
  }

  _loseHeart(stayInPlace = false) {
    if (this.over || this.invuln > 0) return;
    const g = this.g;
    this.hearts--;
    g.audio.play('hurt');
    g.ui.flashDamage();
    g.ui.setHearts(this.hearts, CONFIG.HEARTS, this.hearts);
    if (this.hearts <= 0) { this._gameOver(); return; }
    this.invuln = 1.8;
    if (!stayInPlace) {
      g.ui.narrate(['Pip has briefly visited The Void. He did not like it.', 'The Void spits Pip back out. Too crunchy.', 'One heart lighter, one lesson wiser. Probably.'][Math.floor(Math.random() * 3)]);
      this._respawn();
    }
  }

  _respawn() {
    const b = this.body;
    this.grab = null; this.thrown = null;
    b.teleport(this.cloud.x + (Math.random() - 0.5) * this.cloud.w * 0.5, -0.4 * this.u);
    b.parachute = true;
    this.invuln = 2.5;
    this.g.audio.play('parachute');
    setTimeout(() => this.brain.say('respawn', { cooldown: 2 }), 400);
  }

  _gameOver() {
    const g = this.g;
    this.over = true;
    g.audio.play('gameover');
    g.ui.gameOver(true, this.score);
    g.ui.narrate('And so Pip lay down for a little while. Then he got back up. He always does.');
    setTimeout(() => {
      g.ui.gameOver(false);
      if (g.mode !== 'LIVE') return;
      this.score = 0; this.hearts = CONFIG.HEARTS; this.over = false;
      g.ui.setScore(0); g.ui.setHearts(this.hearts, CONFIG.HEARTS);
      this._respawn();
    }, 3500);
  }

  _updatePipModel(dt, handList) {
    const g = this.g, u = this.u, b = this.body, pip = g.pip;
    const c = b.center;
    let tgt = this.goal;
    if (this.grab) tgt = this.grab.hand.palmCenter;
    else if (!tgt && handList.length) tgt = handList[0].palmCenter;
    let look = { x: 0, y: 0 };
    if (tgt) { const dx = tgt.x - c.x, dy = tgt.y - c.y, d = Math.hypot(dx, dy) || 1; look = { x: dx / d, y: -dy / d }; }
    pip.root.scale.setScalar(u * b.sizeMul);
    pip.root.position.set(b.x, -b.y, 0);
    pip.root.rotation.set(0, 0, this.grab ? this.grab.theta : 0);
    pip.root.visible = !(this.invuln > 0 && !b.parachute && Math.floor(g.t * 12) % 2 === 0);
    pip.update(dt, {
      ...this.aww.modelFlags(),
      emotion: this.aww.emotion() || this.brain.emotion,
      speed: b.grounded ? Math.abs(b.walkDir) : 0,
      facing: this.grab || this.aww.lonely || this.aww.sleeping ? 0 : this.brain.facing,
      grounded: !!b.grounded,
      vy: -b.vy / u,
      hiding: this.hiding,
      parachute: b.parachute,
      tumbling: !!(this.thrown && this.thrown.fast && !b.grounded),
      tumbleDir: this.thrown ? -this.thrown.dir : 1,
      screaming: !!(this.thrown && this.thrown.fast) || (this.grab && Math.abs(this.grab.omega) > 4),
      look,
    });
  }

  // ------------------------------------------------------------------
  // ending: the treasure as a 3D trophy that sits on the player's palm
  // ------------------------------------------------------------------
  _makeTrophy() {
    const mat = new THREE.MeshStandardMaterial({ color: 0xffc83a, metalness: 0.8, roughness: 0.25, emissive: 0x553300, side: THREE.DoubleSide });
    const grp = new THREE.Group();
    const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.22, 0.75, 18, 1, true), mat); cup.position.y = 0.95; grp.add(cup);
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.35, 8), mat); stem.position.y = 0.42; grp.add(stem);
    const base = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.22, 0.6), mat); base.position.y = 0.11; grp.add(base);
    for (const s of [-1, 1]) { const h = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.05, 6, 12), mat); h.position.set(s * 0.6, 1.0, 0); h.rotation.y = Math.PI / 2; grp.add(h); }
    const sam = new THREE.Mesh(new THREE.ConeGeometry(0.35, 0.5, 3), new THREE.MeshStandardMaterial({ color: 0xe0a040, flatShading: true }));
    sam.position.y = 1.45; sam.rotation.x = 0.3; grp.add(sam);
    this.trophy = grp;
    this.trophyPos = { x: this.g.W / 2, y: this.g.H * 0.5 };
    this.g.scene.add(grp);
  }

  _updateTrophy(handList, dt) {
    const u = this.u, g = this.g;
    if (!this.trophy) return;
    const h = handList[0];
    let target;
    if (h) {
      // Sit on the palm's top edge.
      const xs = h.colliders[0].pts;
      const cx = h.palmCenter.x;
      let top = Infinity;
      for (const p of xs) top = Math.min(top, p.y);
      target = { x: cx, y: top };
      g.pip.setCarry(null);
      this.trophy.visible = true;
    } else {
      target = { x: this.body.x, y: this.body.y - 2.1 * u };
      g.pip.setCarry('trophy');
      this.trophy.visible = false;
    }
    const k = 1 - Math.exp(-10 * dt);
    this.trophyPos.x += (target.x - this.trophyPos.x) * k;
    this.trophyPos.y += (target.y - this.trophyPos.y) * k;
    this.trophy.scale.setScalar(u * 1.1);
    this.trophy.position.set(this.trophyPos.x, -this.trophyPos.y, 50);
    this.trophy.rotation.y = g.t * 1.2;
  }
}
