// THE DIRECTOR: Claude watches the live camera every 3.5s (one request in flight) and
// turns real objects into living, role-playing platforms, picks goals, invents power-ups,
// and gives Pip lines. In DEMO mode a scripted director drives the fake desk instead.
//
// Living objects keep image-space boxes (0-1000, unmirrored) as targets; their screen
// boxes lerp smoothly toward them every frame.

import { callClaude, hasKey } from '../api.js';
import { memory } from '../memory.js';
import { DEMO_OBJECTS, DEMO_GOAL_ORDER, DEMO_PIP_SAYS, DEMO_NARRATION } from '../demo-data.js';
import { personaFor, powerupFor, iou } from './vision.js';

const SYSTEM = 'You are the live game director of PIP, an AR game where a tiny creature lives on a webcam feed. Ignore faces and bodies except hands. Identify up to 6 real objects; keep the same id for objects seen before. For each: box [x1,y1,x2,y2] in 0-1000 unmirrored image coords, label, name (funny in-world title), role platform|bouncy|lava|ice chosen logically and funnily, mood, quip (under 12 words, specific to what you see). Choose goal_id if the goal was reached or is missing. If an object is HELD UP close to the camera and is not already a power-up, invent one: {source_label, name (epic and funny), effect from: sword|jetpack|shield|boomerang|magnet|giant|tiny|freeze|fireball|teleport|balloon|rocket_boots|wildcard, color, duration_s 8-20, shout under 8 words}. Use wildcard ONLY when the object suggests a mechanic none of the others capture, and then add wildcard_idea: one sentence describing the new mechanic. Write pip_says: one line under 14 words reacting to something SPECIFIC visible right now, as a brave but anxious tiny creature. Optional narrator line. Return ONLY JSON {objects, goal_id, powerup, pip_says, narrator}.';

const ROLES = ['platform', 'bouncy', 'lava', 'ice'];
const EFFECTS = ['sword', 'jetpack', 'shield', 'boomerang', 'magnet', 'giant', 'tiny', 'freeze', 'fireball', 'teleport', 'balloon', 'rocket_boots', 'wildcard'];
const MOOD_EMOJI = { happy: '😊', grumpy: '😠', angry: '😡', sad: '😢', sleepy: '😴', excited: '🤩', smug: '😏', scared: '😱', bored: '😑', proud: '😤', shy: '😳', silly: '🤪', calm: '😌', curious: '🧐', suspicious: '🤨', cool: '😎', hungry: '😋', love: '🥰', nervous: '😬' };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

function moodEmoji(m) {
  if (!m) return '🙂';
  const s = String(m).trim();
  if (/\p{Extended_Pictographic}/u.test(s)) return s.slice(0, 4);
  const k = s.toLowerCase().split(/[\s,]+/).find(w => MOOD_EMOJI[w]);
  return k ? MOOD_EMOJI[k] : '🙂';
}

function sanitizeBox(b) {
  if (!Array.isArray(b) || b.length < 4) return null;
  let [x1, y1, x2, y2] = b.map(v => clamp(+v || 0, 0, 1000));
  if (x2 < x1) [x1, x2] = [x2, x1];
  if (y2 < y1) [y1, y2] = [y2, y1];
  if (x2 - x1 < 15 || y2 - y1 < 10) return null;
  return [x1, y1, x2, y2];
}

export class Director {
  /** mode: 'claude' | 'local' (on-device detector, no key) | 'demo' | 'off' */
  constructor({ camera, mode, spotter }) {
    this.camera = camera;
    this.spotter = spotter;
    this.localSayT = 10;
    this.localN = 0;
    this.mode = mode;
    this.objects = new Map();
    this.goalId = null;
    this.goalReached = false;
    this.timer = 1.5;
    this.failures = 0;
    this.givenPowerups = new Set(); // source labels
    this.lastPipSay = 0;
    this.demoGoalIdx = 0;
    this.demoSayT = 7;
    this.demoNarrT = 14;
    this.inFlight = false;
    // callbacks set by the live act
    this.onPowerup = null; this.onPipSays = null; this.onNarrate = null; this.onGoal = null; this.onNewObject = null;
  }

  /** Call after wiring callbacks so new-object hooks (memory, diary, greetings) fire. */
  start() { if (this.mode === 'demo' && !this.objects.size) this._loadDemo(); }

  get active() { return this.mode === 'demo' || this.mode === 'local' || (this.mode === 'claude' && hasKey()); }

  _loadDemo() {
    for (const o of DEMO_OBJECTS) this._upsert({ ...o }, 0);
    this.goalId = DEMO_GOAL_ORDER[0];
  }

  // ------------------------------------------------------------------
  _upsert(src, t) {
    const box = sanitizeBox(src.box);
    if (!box) return null;
    let o = this.objects.get(src.id);
    const isNew = !o;
    if (!o) {
      o = {
        id: src.id, label: src.label, name: src.name, role: 'platform', mood: '🙂', quip: '',
        img: box, cur: null, prev: null, vel: { x: 0, y: 0 }, seen: t, missing: 0, alpha: 0,
        blinkT: 1 + Math.random() * 3, blink: 0, wobble: 0, touched: false,
        pupil: { x: 0, y: 0, vx: 0, vy: 0 }, born: t, fading: false,
      };
      this.objects.set(o.id, o);
    }
    o.img = box;
    o.label = String(src.label || o.label || 'thing').slice(0, 40);
    o.name = String(src.name || o.name || o.label).slice(0, 48);
    o.role = ROLES.includes(src.role) ? src.role : (o.role || 'platform');
    o.mood = moodEmoji(src.mood);
    if (src.quip) o.quip = String(src.quip).slice(0, 90);
    if (src.personality) o.personality = src.personality;
    o.seen = t; o.missing = 0; o.fading = false;
    if (isNew) {
      o.greeting = memory.greeting(o.label); // must be read before meet() marks this session
      memory.meet(o.label, o.name);
      this.onNewObject?.(o);
    }
    return o;
  }

  /** Screen-space colliders for all living objects (walkable top edge, full rect). */
  colliders() {
    const out = [];
    for (const o of this.objects.values()) {
      if (!o.cur || o.fading || o.alpha < 0.3) continue;
      const b = o.cur;
      out.push({
        kind: 'poly', object: o, role: o.role,
        pts: [{ x: b.x1, y: b.y1 }, { x: b.x2, y: b.y1 }, { x: b.x2, y: b.y2 }, { x: b.x1, y: b.y2 }],
        vel: o.vel,
        friction: o.role === 'ice' ? 0.06 : 1,
      });
    }
    return out;
  }

  get goalObject() { return this.goalId ? this.objects.get(this.goalId) || null : null; }

  /** Pick a sensible goal locally (instant response; Claude may override next call). */
  pickLocalGoal(excludeId) {
    if (this.mode === 'demo') {
      this.demoGoalIdx = (this.demoGoalIdx + 1) % DEMO_GOAL_ORDER.length;
      this.goalId = DEMO_GOAL_ORDER[this.demoGoalIdx];
      if (!this.objects.has(this.goalId)) this.goalId = [...this.objects.keys()][0] || null;
    } else {
      const cands = [...this.objects.values()].filter(o => o.id !== excludeId && o.role !== 'lava' && !o.fading);
      this.goalId = cands.length ? cands[Math.floor(Math.random() * cands.length)].id : null;
    }
    this.onGoal?.(this.goalObject);
  }

  markGoalReached() {
    const prev = this.goalId;
    this.goalReached = true;
    this.pickLocalGoal(prev);
  }

  // ------------------------------------------------------------------
  update(dt, t, ctx) {
    // Smoothly move screen boxes toward image targets.
    const k = 1 - Math.exp(-5 * dt);
    for (const o of this.objects.values()) {
      const target = this.camera.boxToScreen(o.img);
      if (!o.cur) { o.cur = { ...target }; o.prev = { ...target }; }
      o.prev.x1 = o.cur.x1; o.prev.y1 = o.cur.y1;
      for (const key of ['x1', 'y1', 'x2', 'y2']) o.cur[key] += (target[key] - o.cur[key]) * k;
      const vx = (o.cur.x1 - o.prev.x1) / Math.max(dt, 1e-3), vy = (o.cur.y1 - o.prev.y1) / Math.max(dt, 1e-3);
      o.vel.x += (vx - o.vel.x) * 0.3; o.vel.y += (vy - o.vel.y) * 0.3;
      o.alpha = o.fading ? Math.max(0, o.alpha - dt * 2) : Math.min(1, o.alpha + dt * 2);
      // blink
      o.blinkT -= dt;
      if (o.blinkT <= 0) { o.blink = 0.14; o.blinkT = 2 + Math.random() * 4; }
      o.blink = Math.max(0, o.blink - dt);
      o.wobble *= Math.exp(-4 * dt);
    }
    for (const [id, o] of this.objects) if (o.fading && o.alpha <= 0.01) this.objects.delete(id);

    if (this.mode === 'demo') { this._demoTick(dt, t, ctx); return; }
    if (this.mode === 'local') { this._localTick(dt, t); return; }
    if (this.mode !== 'claude' || !hasKey()) return;
    this.timer -= dt;
    if (this.timer <= 0 && !this.inFlight && this.camera.ready) {
      this.timer = this.failures ? Math.min(12, 3.5 * (1 + this.failures)) : 3.5;
      this._request(t, ctx);
    }
  }

  _demoTick(dt, t, ctx) {
    this.demoSayT -= dt;
    this.demoNarrT -= dt;
    if (this.demoSayT <= 0) {
      this.demoSayT = 9 + Math.random() * 5;
      this.onPipSays?.(DEMO_PIP_SAYS[Math.floor(Math.random() * DEMO_PIP_SAYS.length)]);
    }
    if (this.demoNarrT <= 0) {
      this.demoNarrT = 24 + Math.random() * 10;
      this.onNarrate?.(DEMO_NARRATION[Math.floor(Math.random() * DEMO_NARRATION.length)]);
    }
  }

  /** No-key mode: on-device detector + persona table. */
  _localTick(dt, t) {
    this.timer -= dt;
    this.localSayT -= dt;
    if (this.localSayT <= 0 && this.objects.size) {
      this.localSayT = 11 + Math.random() * 6;
      const objs = [...this.objects.values()];
      const o = objs[Math.floor(Math.random() * objs.length)];
      const lines = [`Is that ${o.name}? It is staring at me.`, `${o.name} looks… suspicious.`, `I bet I could climb ${o.name}.`, `Hello, ${o.label}! Please do not eat me.`];
      this.onPipSays?.(lines[Math.floor(Math.random() * lines.length)]);
    }
    if (this.timer > 0 || !this.spotter || this.spotter.status !== 'ready' || this.camera.source !== 'camera' || !this.camera.ready) return;
    this.timer = 1.6;
    const dets = this.spotter.detect(this.camera.video, this.camera.width, this.camera.height).sort((a, b) => b.score - a.score);
    const used = new Set();
    for (const d of dets) {
      let best = null, bs = 0;
      for (const o of this.objects.values()) {
        if (used.has(o.id) || o.fading) continue;
        // Same label is a strong hint it's the same thing (e.g. a mug lifted toward the camera).
        const s = iou(o.img, d.box) + (o.label === d.label ? 0.5 : 0);
        if (s > bs) { bs = s; best = o; }
      }
      let id;
      if (best && bs > 0.4) id = best.id;
      else if (this.objects.size - used.size >= 6) continue;
      else id = `${d.label.replace(/\W+/g, '')}${++this.localN}`;
      used.add(id);
      const p = personaFor(d.label);
      const o = this._upsert({ id, label: d.label, name: p.name, role: p.role, mood: p.mood, quip: p.quip, personality: p.personality, box: d.box }, t);
      // Held up close to the camera → it grants its power-up (once per label).
      const area = (d.box[2] - d.box[0]) * (d.box[3] - d.box[1]);
      if (o && area > 110000 && !this.givenPowerups.has(d.label)) {
        this.givenPowerups.add(d.label);
        this.onPowerup?.(powerupFor(d.label), o);
      }
    }
    for (const o of this.objects.values()) if (!used.has(o.id)) { o.missing++; if (o.missing >= 5) o.fading = true; }
    if (!this.goalObject || this.goalObject.fading) this.pickLocalGoal(this.goalId);
  }

  async _request(t, ctx) {
    const frame = this.camera.captureFrame(512, 0.7);
    if (!frame) return;
    this.inFlight = true;
    const known = [...this.objects.values()].filter(o => !o.fading).map(o => ({ id: o.id, label: o.label, name: o.name, role: o.role }));
    const pipImg = ctx.pipScreen ? this.camera.toImage(ctx.pipScreen.x, ctx.pipScreen.y) : null;
    const state = {
      known_objects: known,
      current_goal_id: this.goalId,
      goal_reached: this.goalReached,
      pip_position: pipImg ? { x: Math.round(pipImg.nx * 1000), y: Math.round(pipImg.ny * 1000) } : null,
      powerups_already_from: [...this.givenPowerups],
      powerups_collected: ctx.powerupCount || 0,
      object_memory_from_past_sessions: memory.summary(known.map(k => k.label)),
    };
    try {
      const res = await callClaude({
        system: SYSTEM,
        text: `Current game state:\n${JSON.stringify(state)}\nLook at the frame and return ONLY the JSON.`,
        images: [frame.base64], maxTokens: 3000, effort: 'low', timeoutMs: 25000, retries: 0, channel: 'director',
      });
      this.failures = 0;
      this._apply(res, performance.now() / 1000);
    } catch (e) {
      if (e.code !== 'busy') { this.failures++; console.warn('[director]', e.message); }
    } finally {
      this.inFlight = false;
    }
  }

  _apply(res, t) {
    if (!res || typeof res !== 'object') return;
    const seen = new Set();
    const list = Array.isArray(res.objects) ? res.objects.slice(0, 6) : [];
    for (const raw of list) {
      if (!raw) continue;
      let id = raw.id != null ? String(raw.id) : null;
      if (!id || (!this.objects.has(id) && [...this.objects.values()].some(o => o.label === raw.label))) {
        const byLabel = [...this.objects.values()].find(o => o.label === raw.label);
        id = byLabel ? byLabel.id : (id || `obj${Math.random().toString(36).slice(2, 6)}`);
      }
      const o = this._upsert({ ...raw, id }, t);
      if (o) seen.add(o.id);
    }
    for (const o of this.objects.values()) {
      if (!seen.has(o.id)) { o.missing++; if (o.missing >= 3) o.fading = true; }
    }
    if (res.goal_id != null && this.objects.has(String(res.goal_id))) {
      const g = String(res.goal_id);
      if (g !== this.goalId) { this.goalId = g; this.onGoal?.(this.goalObject); }
      this.goalReached = false;
    } else if (!this.goalObject) {
      this.pickLocalGoal(null);
    }
    const pu = res.powerup;
    if (pu && typeof pu === 'object' && pu.source_label && pu.name) {
      const label = String(pu.source_label).toLowerCase();
      if (!this.givenPowerups.has(label)) {
        this.givenPowerups.add(label);
        const clean = {
          source_label: String(pu.source_label).slice(0, 40), name: String(pu.name).slice(0, 48),
          effect: EFFECTS.includes(pu.effect) ? pu.effect : 'balloon',
          color: /^#?[0-9a-f]{3,8}$/i.test(String(pu.color || '')) ? (String(pu.color).startsWith('#') ? pu.color : `#${pu.color}`) : colorName(pu.color),
          duration_s: clamp(+pu.duration_s || 12, 8, 20),
          shout: String(pu.shout || 'POWER!').slice(0, 60),
          wildcard_idea: pu.wildcard_idea ? String(pu.wildcard_idea).slice(0, 200) : '',
        };
        const src = [...this.objects.values()].find(o => o.label.toLowerCase() === label || label.includes(o.label.toLowerCase()));
        this.onPowerup?.(clean, src || null);
      }
    }
    if (res.pip_says) this.onPipSays?.(String(res.pip_says).slice(0, 100));
    if (res.narrator) this.onNarrate?.(String(res.narrator).slice(0, 160));
  }

  /** Remember which object was the source of a power-up (demo + scripted). */
  markPowerupGiven(label) { this.givenPowerups.add(String(label).toLowerCase()); }

  /** Snapshot of the known objects for the architect (identities carry over). */
  snapshot() {
    return [...this.objects.values()].filter(o => !o.fading).map(o => ({
      id: o.id, label: o.label, name: o.name, role: o.role, mood: o.mood, quip: o.quip, box: o.img, personality: o.personality,
    }));
  }
}

const NAMED = { red: '#ff5a5a', orange: '#ff9a3c', yellow: '#ffd24a', green: '#6be36b', blue: '#5aa8ff', purple: '#b07aff', pink: '#ff7ac8', white: '#f4f4f4', black: '#555555', gold: '#ffc83a', silver: '#c7d4e8', cyan: '#5ff6ff', brown: '#b07a48' };
function colorName(c) {
  const s = String(c || '').toLowerCase();
  for (const [k, v] of Object.entries(NAMED)) if (s.includes(k)) return v;
  return '#ffd24a';
}
