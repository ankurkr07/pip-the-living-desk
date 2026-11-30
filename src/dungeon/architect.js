// THE ARCHITECT: turns a frozen photo of the real table into a top-down 3D dungeon layout,
// carrying identities over from the live act. Also used by Reality Sync and REMIX.
// Every result is normalized/validated; failures fall back to a world synthesized from the
// known AR objects, and finally to the demo world.

import { callClaude, hasKey } from '../api.js';
import { memory } from '../memory.js';
import { DEMO_WORLD, REMIX_PERSONAS } from '../demo-data.js';

const SYSTEM = 'Reconstruct a TOP-DOWN 3D layout of this table from a photo taken at any angle. Reuse the given ids and personalities for objects that match. For each object: image_box [x1,y1,x2,y2] 0-1000 (for texture), floor {x,z,w,d,rotation_deg} on a 1000x1000 top-down table correcting for perspective, height_cm realistic, shape box|cylinder|flat|sphere, behavior solid|bouncy|slippery|sticky|cannon|conveyor|hazard|crumble|teleporter|floaty with params {power 1-10, direction left|right|up|forward, pair_id}, voice {pitch 0.5-2, rate 0.7-1.4}, loves_id, hates_id, 3 quips. table_width_cm. treasure_id (most precious-looking; guarded, opens only if persuaded by voice or after the boss falls). boss {object_id (largest), title, attacks: 2 of stomp_shockwave|projectile_volley|charge|summon_minions}. 3 quests of type reach|collect|deliver|talk with targets and funny descriptions. title, intro, death_lines (4), win_line. Return ONLY JSON.';

const SCHEMA_HINT = 'JSON shape: {"title","intro","table_width_cm","treasure_id","boss":{"object_id","title","attacks":[2]},"quests":[{"id","type","targets":[ids],"description"}],"death_lines":[4],"win_line","objects":[{"id","label","name","personality","mood","image_box","floor":{"x","z","w","d","rotation_deg"},"height_cm","shape","behavior","params":{"power","direction","pair_id"},"voice":{"pitch","rate"},"loves_id","hates_id","quips":[3],"secret"}]}. floor x is left→right as in the photo, z is 0 at the far edge of the table and 1000 at the near edge. Use 4 to 9 objects and give most of them a non-solid behavior. Make object footprints not overlap.';

const SHAPES = ['box', 'cylinder', 'flat', 'sphere'];
const BEHAVIORS = ['solid', 'bouncy', 'slippery', 'sticky', 'cannon', 'conveyor', 'hazard', 'crumble', 'teleporter', 'floaty'];
const DIRS = ['left', 'right', 'up', 'forward'];
const ATTACKS = ['stomp_shockwave', 'projectile_volley', 'charge', 'summon_minions'];
const QTYPES = ['reach', 'collect', 'deliver', 'talk'];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const num = (v, d) => (isFinite(+v) ? +v : d);
const str = (v, d, n = 120) => (v == null || v === '' ? d : String(v).slice(0, n));

/**
 * Call Claude. frame: { base64 }. known: AR object snapshot. Returns normalized world.
 * instruction (optional) is appended (Reality Sync / Remix). currentWorld is sent as context.
 */
export async function runArchitect({ frame, known = [], instruction = '', currentWorld = null, timeoutMs = 45000 }) {
  if (!hasKey()) throw Object.assign(new Error('no key'), { code: 'nokey' });
  const ctx = {
    known_objects_from_live_view: known.map(k => ({ id: k.id, label: k.label, name: k.name, role: k.role, personality_hint: k.quip })),
    object_memory_from_past_sessions: memory.summary(known.map(k => k.label)),
  };
  if (currentWorld) {
    ctx.current_world = {
      title: currentWorld.title, table_width_cm: currentWorld.table_width_cm, treasure_id: currentWorld.treasure_id, boss: currentWorld.boss,
      objects: currentWorld.objects.map(o => ({ id: o.id, label: o.label, name: o.name, personality: o.personality, floor: o.floor, height_cm: o.height_cm, shape: o.shape, behavior: o.behavior, quips: o.quips })),
    };
  }
  const raw = await callClaude({
    system: SYSTEM,
    text: `${SCHEMA_HINT}\n${instruction ? `INSTRUCTION: ${instruction}\n` : ''}Context:\n${JSON.stringify(ctx)}`,
    images: frame ? [frame.base64] : [],
    maxTokens: 12000, effort: 'medium', timeoutMs, retries: 1, channel: 'architect',
  });
  return normalizeWorld(raw);
}

/** Validate + repair any architect-ish object into a playable world. Throws if hopeless. */
export function normalizeWorld(raw) {
  if (!raw || !Array.isArray(raw.objects) || raw.objects.length < 2) throw new Error('architect returned too few objects');
  const used = new Set();
  const objects = raw.objects.slice(0, 10).map((o, i) => {
    let id = str(o.id, `o${i}`, 32).replace(/[^\w-]/g, '_');
    while (used.has(id)) id += '_';
    used.add(id);
    const box = Array.isArray(o.image_box) && o.image_box.length >= 4 ? o.image_box.map(v => clamp(num(v, 500), 0, 1000)) : [400, 400, 600, 600];
    if (box[2] < box[0]) [box[0], box[2]] = [box[2], box[0]];
    if (box[3] < box[1]) [box[1], box[3]] = [box[3], box[1]];
    if (box[2] - box[0] < 10) box[2] = Math.min(1000, box[0] + 60);
    if (box[3] - box[1] < 10) box[3] = Math.min(1000, box[1] + 60);
    const f = o.floor || {};
    const p = o.params || {};
    const v = o.voice || {};
    const quips = (Array.isArray(o.quips) ? o.quips : []).map(q => str(q, '', 100)).filter(Boolean);
    while (quips.length < 3) quips.push(['Hello, tiny one.', 'Mind your step.', 'I have seen things on this desk.'][quips.length]);
    return {
      id, label: str(o.label, id, 40), name: str(o.name, o.label || id, 48),
      personality: str(o.personality, 'mysterious desk dweller', 160), mood: str(o.mood, '🙂', 12),
      image_box: box,
      floor: {
        x: clamp(num(f.x, 200 + Math.random() * 600), 70, 930), z: clamp(num(f.z, 200 + Math.random() * 600), 70, 930),
        w: clamp(num(f.w, 120), 40, 420), d: clamp(num(f.d, 120), 40, 420), rotation_deg: clamp(num(f.rotation_deg, 0), -180, 180),
      },
      height_cm: clamp(num(o.height_cm, 3), 0.1, 40),
      shape: SHAPES.includes(o.shape) ? o.shape : 'box',
      behavior: BEHAVIORS.includes(o.behavior) ? o.behavior : 'solid',
      params: { power: clamp(num(p.power, 5), 1, 10), direction: DIRS.includes(p.direction) ? p.direction : 'forward', pair_id: p.pair_id ? String(p.pair_id) : null, sides: p.sides ? clamp(num(p.sides, 0), 3, 8) : undefined },
      voice: { pitch: clamp(num(v.pitch, 1), 0.5, 2), rate: clamp(num(v.rate, 1), 0.7, 1.4) },
      loves_id: o.loves_id ? String(o.loves_id) : null, hates_id: o.hates_id ? String(o.hates_id) : null,
      quips, secret: str(o.secret, `I once saw the ${['lamp', 'mug', 'mouse', 'keyboard'][i % 4]} cry.`, 140),
      draw: o.draw,
    };
  });
  const ids = objects.map(o => o.id);
  const byId = id => objects.find(o => o.id === id);
  const size = o => o.floor.w * o.floor.d * Math.max(0.5, o.height_cm);

  // Teleporter pairs must point at something real.
  for (const o of objects) {
    if (o.behavior === 'teleporter' && (!o.params.pair_id || !byId(o.params.pair_id) || o.params.pair_id === o.id)) {
      const others = objects.filter(x => x.id !== o.id);
      o.params.pair_id = (others.find(x => x.behavior === 'teleporter') || others[Math.floor(Math.random() * others.length)]).id;
    }
  }

  // Treasure + boss
  let treasure = byId(String(raw.treasure_id)) ? String(raw.treasure_id) : [...objects].sort((a, b) => size(a) - size(b))[0].id;
  let bossId = raw.boss && byId(String(raw.boss.object_id)) ? String(raw.boss.object_id) : [...objects].sort((a, b) => size(b) - size(a))[0].id;
  if (bossId === treasure) bossId = [...objects].sort((a, b) => size(b) - size(a)).find(o => o.id !== treasure).id;
  let attacks = (raw.boss?.attacks || []).filter(a => ATTACKS.includes(a));
  attacks = [...new Set(attacks)].slice(0, 2);
  while (attacks.length < 2) { const a = ATTACKS[Math.floor(Math.random() * ATTACKS.length)]; if (!attacks.includes(a)) attacks.push(a); }
  // The boss and the treasure stay solid so the fight and the ending are reachable.
  byId(bossId).behavior = 'solid';
  byId(treasure).behavior = 'solid';

  // Quests
  let quests = (Array.isArray(raw.quests) ? raw.quests : []).slice(0, 3).map((q, i) => {
    const type = QTYPES.includes(q.type) ? q.type : 'reach';
    let targets = (Array.isArray(q.targets) ? q.targets : [q.target_id, q.other_id, q.target]).filter(t => t != null).map(String).filter(t => ids.includes(t));
    const nonBoss = ids.filter(x => x !== bossId);
    if (!targets.length) targets = [nonBoss[i % nonBoss.length]];
    if (type === 'deliver' && targets.length < 2) targets.push(ids.find(x => x !== targets[0]));
    return { id: `q${i + 1}`, type, targets: type === 'deliver' ? targets.slice(0, 2) : targets.slice(0, 1), description: str(q.description, `Visit ${byId(targets[0]).name}.`, 160) };
  });
  const fillers = [
    () => ({ type: 'reach', targets: [ids.find(x => x !== bossId)] }),
    () => ({ type: 'talk', targets: [ids.filter(x => x !== bossId).slice(-1)[0]] }),
    () => ({ type: 'collect', targets: [ids[Math.floor(ids.length / 2)]] }),
  ];
  while (quests.length < 3) {
    const f = fillers[quests.length]();
    const o = byId(f.targets[0]);
    quests.push({ id: `q${quests.length + 1}`, ...f, description: f.type === 'talk' ? `Have a heart-to-heart with ${o.name}.` : f.type === 'collect' ? `Collect the 3 shiny crumbs around ${o.name}.` : `Stand on top of ${o.name}. Feel tall.` });
  }

  const world = {
    title: str(raw.title, 'THE DESK OF DESTINY', 60),
    intro: str(raw.intro, 'Pip lands on the great Desk. Somewhere, a treasure waits.', 320),
    table_width_cm: clamp(num(raw.table_width_cm, 100), 30, 200),
    treasure_id: treasure,
    boss: { object_id: bossId, title: str(raw.boss?.title, `${byId(bossId).name}, Tyrant of the Desk`, 70), attacks },
    quests,
    death_lines: (Array.isArray(raw.death_lines) ? raw.death_lines : []).map(s => str(s, '', 120)).filter(Boolean).concat(DEMO_WORLD.death_lines).slice(0, 4),
    win_line: str(raw.win_line, 'The treasure is Pip\'s! The Desk will remember this day.', 160),
    objects,
  };
  separate(world.objects);
  return world;
}

/** Push footprints apart so the layout is playable. */
function separate(objects) {
  for (let it = 0; it < 30; it++) {
    let moved = false;
    for (let i = 0; i < objects.length; i++) for (let j = i + 1; j < objects.length; j++) {
      const a = objects[i].floor, b = objects[j].floor;
      const ra = Math.min(a.w, a.d) / 2 + 25, rb = Math.min(b.w, b.d) / 2 + 25;
      const dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz) || 1;
      const overlap = ra + rb - d;
      if (overlap > 0) {
        const k = overlap / 2 / d;
        a.x = clamp(a.x - dx * k, 70, 930); a.z = clamp(a.z - dz * k, 70, 930);
        b.x = clamp(b.x + dx * k, 70, 930); b.z = clamp(b.z + dz * k, 70, 930);
        moved = true;
      }
    }
    if (!moved) break;
  }
}

/** Offline: build a world from the AR director's objects (identities carry over). */
export function synthesizeWorld(known) {
  if (!known || known.length < 1) return normalizeWorld(JSON.parse(JSON.stringify(DEMO_WORLD)));
  const roleToBehavior = { platform: 'solid', bouncy: 'bouncy', lava: 'hazard', ice: 'slippery' };
  const extras = ['cannon', 'conveyor', 'teleporter', 'floaty', 'crumble', 'sticky'];
  const objects = known.slice(0, 8).map((k, i) => synthObject(k, i));
  // A lone real object still gets a world: add a couple of humble desk props.
  if (objects.length < 3) {
    const extra = [
      { id: 'crumb', label: 'crumb', name: 'Gerald the Crumb', mood: '🥐', role: 'bouncy', quip: 'I fell off a croissant in 2019.', box: [120, 760, 220, 820] },
      { id: 'eraser', label: 'eraser', name: 'Erasmus the Eraser', mood: '😶', role: 'platform', quip: 'I erase things. Even myself.', box: [780, 720, 900, 800] },
    ];
    for (const e of extra.slice(0, 3 - objects.length)) objects.push(synthObject(e, objects.length));
  }
  return normalizeWorld({
    title: 'THE DESK THAT CAME ALIVE', intro: 'The shrink ray hums. Your very own desk unfolds into a kingdom of giants.',
    table_width_cm: 90, objects, quests: [],
  });
}

/** One real (detected) object → architect-shaped object. */
export function synthObject(k, i) {
  const roleToBehavior = { platform: 'solid', bouncy: 'bouncy', lava: 'hazard', ice: 'slippery' };
  const extras = ['cannon', 'conveyor', 'teleporter', 'floaty', 'crumble', 'sticky'];
  {
    const b = k.box;
    const w = Math.max(60, (b[2] - b[0]) * 0.9), h = b[3] - b[1];
    return {
      id: k.id, label: k.label, name: k.name, personality: k.personality || `${k.name}, who once said: "${k.quip || '...'}"`, mood: k.mood,
      image_box: b,
      floor: { x: (b[0] + b[2]) / 2, z: clamp(150 + ((b[3] - 350) / 650) * 750, 120, 880), w, d: w * 0.8, rotation_deg: (i * 37) % 30 - 15 },
      height_cm: clamp(h / 1000 * 40, 0.5, 14),
      shape: h > (b[2] - b[0]) * 1.3 ? 'cylinder' : h < (b[2] - b[0]) * 0.25 ? 'flat' : 'box',
      behavior: roleToBehavior[k.role] === 'solid' ? extras[i % extras.length] : roleToBehavior[k.role] || 'solid',
      params: { power: 5, direction: ['left', 'right', 'forward'][i % 3] },
      voice: { pitch: 0.6 + (i * 0.23) % 1.2, rate: 0.85 + (i * 0.11) % 0.4 },
      quips: [k.quip || 'Hello.', 'You again!', 'Welcome to my corner of the desk.'],
    };
  }
}

/** Offline REMIX: same table, wildly different personalities and behaviours. */
export function remixWorld(world) {
  const w = JSON.parse(JSON.stringify(world));
  const personas = [...REMIX_PERSONAS].sort(() => Math.random() - 0.5);
  const behaviors = ['bouncy', 'slippery', 'sticky', 'cannon', 'conveyor', 'hazard', 'crumble', 'teleporter', 'floaty'].sort(() => Math.random() - 0.5);
  w.objects.forEach((o, i) => {
    const p = personas[i % personas.length];
    o.personality = p.personality;
    o.name = `${p.prefix} ${o.label.replace(/\b\w/g, c => c.toUpperCase())}`;
    o.mood = p.mood;
    o.quips = [...p.quips];
    o.voice = { pitch: 0.5 + Math.random() * 1.4, rate: 0.75 + Math.random() * 0.6 };
    if (o.id !== w.boss.object_id && o.id !== w.treasure_id) o.behavior = behaviors[i % behaviors.length];
  });
  const atk = ['stomp_shockwave', 'projectile_volley', 'charge', 'summon_minions'].sort(() => Math.random() - 0.5);
  w.boss.attacks = atk.slice(0, 2);
  w.boss.title = `${w.objects.find(o => o.id === w.boss.object_id).name}, Remixed Menace`;
  w.title = `${w.title} (REMIX)`;
  w.intro = 'Same desk. Completely different vibes. Nobody here is who they were five minutes ago.';
  w.quests = [];
  return normalizeWorld(w);
}
