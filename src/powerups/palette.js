// The power-up PALETTE: every built-in effect, written ONLY against the shared
// sandbox api (same one wildcards get), so each works in the 2D AR act and the 3D dungeon.
//
// api coordinates: y is UP; 1 unit ≈ Pip's width (Pip is ~1.6 units tall); z = 0 in 2D.
// Flags are read by the game: shield (immune), freeze (enemies frozen, lava/hazard safe),
// giant / tiny (scaled, immune to small enemies), magnet (pulls coins).

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, (a.z || 0) - (b.z || 0));

export const EFFECT_ICONS = {
  sword: '⚔️', jetpack: '🚀', shield: '🛡️', boomerang: '🪃', magnet: '🧲', giant: '🦖', tiny: '🐜',
  freeze: '❄️', fireball: '🔥', teleport: '✨', balloon: '🎈', rocket_boots: '👢', wildcard: '🌈',
};

export const PALETTE = {
  sword: {
    prop: 'sword',
    onStart(api) { api.state.cd = 0; },
    onUpdate(api, dt) {
      api.state.cd -= dt;
      if (api.state.cd > 0) return;
      for (const e of api.enemies) {
        if (dist(e, api.pip) < 2.6) {
          e.damage();
          api.state.cd = 0.3;
          api.sound('slash');
          for (let i = 0; i < 10; i++) {
            const a = (i / 10) * Math.PI;
            api.spawnParticle(api.pip.x + Math.cos(a) * 1.2 * api.facing, api.pip.y + Math.sin(a) * 1.2, api.pip.z, '#e8f4ff', 0.18, Math.cos(a) * 3 * api.facing, Math.sin(a) * 3, 0, 0.35);
          }
          break;
        }
      }
    },
  },

  jetpack: {
    prop: 'jetpack',
    onStart(api) { api.pip.setGravityScale(0.35); },
    onUpdate(api, dt) {
      const g = api.goal;
      const wantUp = api.input.isDown('space') || api.input.isDown('up') || (g && g.y > api.pip.y + 0.5);
      if (wantUp && api.pip.vy < 5) api.pip.impulse(0, 30 * dt, 0);
      if (g && Math.abs(g.x - api.pip.x) > 0.5 && !api.pip.grounded) {
        api.pip.impulse(Math.sign(g.x - api.pip.x) * 6 * dt, 0, g.z !== undefined ? Math.sign(g.z - api.pip.z) * 6 * dt : 0);
      }
      if (wantUp) api.spawnParticle(api.pip.x - api.facing * 0.3, api.pip.y - 0.5, api.pip.z, Math.random() < 0.5 ? '#ffb14a' : '#ff5a2a', 0.22, (Math.random() - 0.5), -4, 0, 0.35);
    },
  },

  shield: {
    prop: 'shield', flags: ['shield'],
    onUpdate(api) {
      for (const e of api.enemies) if (dist(e, api.pip) < 1.6) { e.damage(); api.sound('zap'); }
    },
  },

  boomerang: {
    prop: 'boomerang',
    onStart(api) { api.state.cd = 0.2; api.state.rang = null; },
    onUpdate(api, dt) {
      api.state.cd -= dt;
      const r = api.state.rang;
      if (r && r.alive) {
        r.age = (r.age || 0) + dt;
        if (r.age > 0.55) { // come back
          const dx = api.pip.x - r.x, dy = api.pip.y - r.y, dz = api.pip.z - r.z, d = Math.hypot(dx, dy, dz) || 1;
          r.vx = dx / d * 14; r.vy = dy / d * 14; r.vz = dz / d * 14;
          if (d < 0.8) r.alive = false;
        }
      } else if (api.state.cd <= 0) {
        api.state.cd = 1.4;
        api.state.rang = api.spawnProjectile(api.pip.x, api.pip.y, api.pip.z, api.facing * 14, 2, 0, '#f2f2f2', 0.45);
        if (api.state.rang) api.state.rang.pierce = true;
        api.sound('whoosh');
      }
    },
  },

  magnet: {
    prop: 'magnet', flags: ['magnet'],
    onUpdate(api, dt) {
      const g = api.goal;
      if (g && !api.pip.grounded) {
        api.pip.impulse(Math.sign(g.x - api.pip.x) * 5 * dt, 0, g.z !== undefined ? Math.sign(g.z - api.pip.z) * 5 * dt : 0);
      }
      for (const e of api.enemies) if (dist(e, api.pip) < 3) { e.damage(); api.sound('zap'); }
      if (Math.random() < 0.3) api.spawnParticle(api.pip.x + (Math.random() - 0.5) * 3, api.pip.y + (Math.random() - 0.5) * 3, api.pip.z, '#ff4a5a', 0.12, 0, 0, 0, 0.4);
    },
  },

  giant: {
    flags: ['giant'],
    onStart(api) { api.pip.setScale(1.8); api.shake(0.6); api.sound('roar'); },
    onUpdate(api) {
      for (const e of api.enemies) if (dist(e, api.pip) < 2.2) { e.damage(); api.shake(0.3); }
    },
  },

  tiny: {
    flags: ['tiny'],
    onStart(api) { api.pip.setScale(0.5); api.pip.setGravityScale(0.7); },
    onUpdate() { /* tiny Pip is beneath the notice of enemies (flag) */ },
  },

  freeze: {
    flags: ['freeze'],
    onStart(api) { api.pip.setTint('#9fe4ff'); api.sound('zap'); },
    onUpdate(api) {
      if (Math.random() < 0.4) api.spawnParticle(api.pip.x + (Math.random() - 0.5) * 2, api.pip.y + Math.random() * 2, api.pip.z + (Math.random() - 0.5) * 2, '#dff6ff', 0.12, 0, -0.5, 0, 0.8);
      for (const e of api.enemies) if (dist(e, api.pip) < 2) e.damage();
    },
  },

  fireball: {
    prop: 'fire',
    onStart(api) { api.state.cd = 0; },
    onUpdate(api, dt) {
      api.state.cd -= dt;
      if (api.state.cd > 0) return;
      api.state.cd = 0.6;
      let vx = api.facing * 12, vy = 2, vz = 0;
      let best = null, bd = 12;
      for (const e of api.enemies) { const d = dist(e, api.pip); if (d < bd) { bd = d; best = e; } }
      if (best) { const d = bd || 1; vx = (best.x - api.pip.x) / d * 13; vy = (best.y - api.pip.y) / d * 13; vz = ((best.z || 0) - api.pip.z) / d * 13; }
      api.spawnProjectile(api.pip.x, api.pip.y + 0.3, api.pip.z, vx, vy, vz, '#ff7a1a', 0.4);
      api.sound('fire');
    },
  },

  teleport: {
    onStart(api) { api.state.cd = 0.8; },
    onUpdate(api, dt) {
      api.state.cd -= dt;
      if (api.state.cd > 0 && !api.input.isDown('e')) return;
      const g = api.goal;
      if (!g) return;
      if (dist(g, api.pip) < 2.5) return;
      api.state.cd = 4;
      for (let i = 0; i < 16; i++) api.spawnParticle(api.pip.x, api.pip.y, api.pip.z, '#c9a4ff', 0.2, (Math.random() - 0.5) * 6, (Math.random() - 0.5) * 6, (Math.random() - 0.5) * 6, 0.5);
      api.pip.teleport(g.x, g.y + 1.5, g.z || 0);
      for (let i = 0; i < 16; i++) api.spawnParticle(g.x, g.y + 1.5, g.z || 0, '#ffffff', 0.2, (Math.random() - 0.5) * 6, (Math.random() - 0.5) * 6, (Math.random() - 0.5) * 6, 0.5);
      api.sound('teleport');
    },
  },

  balloon: {
    prop: 'balloon',
    onStart(api) { api.pip.setGravityScale(-0.06); },
    onUpdate(api, dt) {
      if (api.pip.vy > 2.2) api.pip.impulse(0, -6 * dt, 0);
      const g = api.goal;
      if (g) {
        if (api.pip.y > g.y + 2) api.pip.setGravityScale(0.15); else api.pip.setGravityScale(-0.06);
        api.pip.impulse(Math.sign(g.x - api.pip.x) * 3 * dt, 0, g.z !== undefined ? Math.sign(g.z - api.pip.z) * 3 * dt : 0);
      }
    },
  },

  rocket_boots: {
    prop: 'boots',
    onStart(api) { api.pip.setGravityScale(0.65); api.state.cd = 0.2; },
    onUpdate(api, dt) {
      api.state.cd -= dt;
      if (api.pip.grounded && api.state.cd <= 0) {
        api.state.cd = 1.0;
        const g = api.goal;
        const dir = g ? Math.sign(g.x - api.pip.x) || api.facing : api.facing;
        const dz = g && g.z !== undefined ? Math.sign(g.z - api.pip.z) : 0;
        api.pip.impulse(dir * 4, 14, dz * 4);
        api.sound('jump');
      }
      if (!api.pip.grounded) api.spawnParticle(api.pip.x, api.pip.y - 0.8, api.pip.z, '#ff8a3a', 0.16, 0, -2, 0, 0.3);
      for (const e of api.enemies) if (dist(e, api.pip) < 1.4 && api.pip.vy < 0) e.damage();
    },
  },
};

/** Map a free-text idea to the closest palette effect (wildcard fallback). */
export function nearestPalette(idea = '') {
  const s = String(idea).toLowerCase();
  const table = [
    ['jetpack', /fly|jet|thrust|rocket|propel|hover|steam/], ['balloon', /float|balloon|bubble|lift|air|cloud/],
    ['fireball', /fire|shoot|spit|burn|hot|spic|laser|projectile/], ['freeze', /cold|ice|freez|frost|chill/],
    ['shield', /shield|protect|armor|block|wall/], ['magnet', /magnet|pull|attract|suck|gravity/],
    ['teleport', /teleport|warp|blink|portal/], ['boomerang', /throw|boomerang|return|lasso|whip/],
    ['giant', /big|giant|grow|huge/], ['tiny', /small|tiny|shrink/], ['sword', /sword|blade|cut|slash|stab/],
    ['rocket_boots', /jump|bounce|spring|boot|leap/],
  ];
  for (const [k, re] of table) if (re.test(s)) return k;
  return 'balloon';
}
