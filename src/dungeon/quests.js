// Quests: reach | collect | deliver | talk. Drives the quest panel and notifies the
// dungeon when quests complete (2 complete → the boss awakens).

export class QuestManager {
  /** quests: normalized world.quests; world: World3D; onComplete(q) */
  constructor(quests, world, onComplete) {
    this.world = world;
    this.onComplete = onComplete;
    this.list = quests.map(q => ({ ...q, done: false, stage: 0, got: 0, gems: [] }));
    for (const q of this.list) if (q.type === 'collect') this._spawnGems(q);
  }

  _spawnGems(q) {
    const o = this.world.objects.get(q.targets[0]);
    if (!o) { q.done = true; return; }
    for (let i = 0; i < 3; i++) {
      const a = i / 3 * Math.PI * 2 + 0.4;
      const rr = o.radius + 1.6;
      let x = o.x + Math.cos(a) * rr, z = o.z + Math.sin(a) * rr;
      x = Math.max(-19, Math.min(19, x)); z = Math.max(-19, Math.min(19, z));
      const s = this.world.surfaceAt(x, z);
      q.gems.push(this.world.addGem(x, Math.max(0, s.y), z, [0x7af7ff, 0xff8af0, 0xb0ff7a][i]));
    }
  }

  get completed() { return this.list.filter(q => q.done).length; }
  get allDone() { return this.list.every(q => q.done); }

  objName(id) { return this.world.objects.get(id)?.data.name || id; }

  panel() {
    return this.list.map(q => {
      let progress = '';
      if (!q.done) {
        if (q.type === 'collect') progress = `${q.got}/3`;
        if (q.type === 'deliver') progress = q.stage === 0 ? `pick up at ${this.objName(q.targets[0])} (E)` : `deliver to ${this.objName(q.targets[1])} (E)`;
        if (q.type === 'talk') progress = `hold T near ${this.objName(q.targets[0])}`;
        if (q.type === 'reach') progress = `stand on ${this.objName(q.targets[0])}`;
      }
      return { type: q.type, description: q.description, done: q.done, progress };
    });
  }

  /** Hint text shown on an object's label when Pip is near it. */
  hintFor(objId) {
    for (const q of this.list) {
      if (q.done) continue;
      if (q.type === 'deliver' && q.stage === 0 && q.targets[0] === objId) return 'E: pick up';
      if (q.type === 'deliver' && q.stage === 1 && q.targets[1] === objId) return 'E: deliver';
      if (q.type === 'talk' && q.targets[0] === objId) return 'hold T: talk';
    }
    return null;
  }

  _complete(q) {
    q.done = true;
    this.onComplete?.(q);
  }

  /** Per frame. pip: Vector3, groundObj: LivingObject3D|null. Returns true if the panel changed. */
  update(pip, groundObj) {
    let changed = false;
    for (const q of this.list) {
      if (q.done) continue;
      if (q.type === 'reach' && groundObj && groundObj.id === q.targets[0]) { this._complete(q); changed = true; }
      if (q.type === 'collect') {
        for (const g of q.gems) {
          if (!g.alive) continue;
          if (Math.hypot(g.x - pip.x, g.y - (pip.y + 0.7), g.z - pip.z) < 1.1) {
            g.alive = false; this.world.scene.remove(g.mesh);
            this.world.burst(g.x, g.y, g.z, '#7af7ff', 16, 4);
            q.got++; changed = true;
            this.onGem?.(q);
          }
        }
        if (q.got >= 3) { this._complete(q); changed = true; }
      }
    }
    return changed;
  }

  /** E pressed near objId. Returns a message or null. */
  interact(objId) {
    for (const q of this.list) {
      if (q.done || q.type !== 'deliver') continue;
      if (q.stage === 0 && q.targets[0] === objId) { q.stage = 1; return { kind: 'pickup', q }; }
      if (q.stage === 1 && q.targets[1] === objId) { this._complete(q); return { kind: 'delivered', q }; }
    }
    return null;
  }

  get carrying() { return this.list.some(q => !q.done && q.type === 'deliver' && q.stage === 1); }

  talkedTo(objId) {
    for (const q of this.list) {
      if (!q.done && q.type === 'talk' && q.targets[0] === objId) { this._complete(q); return q; }
    }
    return null;
  }
}
