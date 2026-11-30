// Pip's brain: Lemmings-style auto-walk toward the goal, edge panic, gap hops,
// emotions, idle sleep, and speech (bubble + speechSynthesis).

import { CONFIG } from '../config.js';
import { surfaceAt } from '../live/physics2d.js';

const LINES = {
  edge: ['UM. BRIDGE PLEASE?', 'Bridge? Anyone? A hand, maybe?', 'That is a LOT of nothing down there.', 'I am not a bird. Bridge please!'],
  tooHigh: ['Too high! Give me a lift?', 'Up there?! Lift me, giant!', 'My legs are very short. Elevator?'],
  grab: ['WHEE— wait, put me down!', 'Hey! I bruise like a peach!', 'Gentle! GENTLE!', 'Ooh, the view from up here!'],
  throwFast: ['AAAAAAAAH!', 'WAAAAAAH!', 'NOT LIKE THIIIIS!'],
  throwSoft: ['Wheee!', 'Boing!', 'I can flyyy… briefly!'],
  dizzy: ['Everything is… spinny.', 'Which way is up? Asking for me.', 'I saw my ancestors.'],
  hand: ['A HAND! Hi, hand!', 'Warm! This hand is warm!', 'Ooh, palm lines. Very scenic.', 'Nice knuckles. Ten out of ten.'],
  hide: ['*hiding* nobody saw me', 'Eep! Fist of doom!', 'I am a pebble. Just a pebble.'],
  wake: ["Huh?! I'm up! I'm up!", "I wasn't sleeping. I was… resting my eyes."],
  goal: ['STAR GET!', 'Shiny! Mine!', 'I did it! WE did it!', 'Another one for the collection!'],
  respawn: ['Parachute deployed! …again.', 'I have returned from The Void!', 'The Void was cold. And rude.'],
  void: ['Noooooo—', 'Byeeeee—'],
  launch: ['WOO-HOO!', 'Launch sequence: unplanned!'],
};

const pick = arr => arr[Math.floor(Math.random() * arr.length)];

export class PipBrain {
  constructor(body, ui, audio) {
    this.body = body;
    this.ui = ui;
    this.audio = audio;
    this.goal = null;            // {x, y, name}
    this.idle = 0;
    this.panicT = 0;
    this.dizzyT = 0;
    this.excitedT = 0;
    this.heroic = false;         // set by power-ups (Phase 2)
    this.lastManual = -99;
    this._cool = {};             // per-category speech cooldowns
    this._t = 0;
    this.emotion = 'happy';
    this.facing = 0;
    this.wasSleepy = false;
  }

  setGoal(goal) { this.goal = goal; }

  /** Say a line from a category (respects cooldown) or a raw string. */
  say(textOrKey, { cooldown = 5, voice = true, seconds } = {}) {
    const isKey = LINES[textOrKey];
    const key = isKey ? textOrKey : textOrKey;
    if ((this._cool[key] || -99) > this._t) return false;
    this._cool[key] = this._t + cooldown;
    const text = isKey ? pick(LINES[textOrKey]) : textOrKey;
    this.ui.bubble(text, seconds || Math.min(4.5, 1.6 + text.length * 0.06));
    if (voice) this.audio.speak(text);
    return true;
  }

  /** Something happened to Pip — resets idle and may wake him. */
  poke() {
    if (this.wasSleepy) { this.wasSleepy = false; this.say('wake', { cooldown: 3 }); }
    this.idle = 0;
  }

  // ---- event hooks (called from main) ----
  onGrab() { this.poke(); this.say('grab', { cooldown: 2.5 }); }
  onThrow(fast) { this.poke(); this.say(fast ? 'throwFast' : 'throwSoft', { cooldown: 1 }); }
  onLand(hardTumble) { if (hardTumble) { this.dizzyT = 2.2; this.say('dizzy', { cooldown: 4 }); } }
  onGoal() { this.excitedT = 2.2; this.poke(); this.say('goal', { cooldown: 0.5 }); }
  onFirstHand() { this.say('A HAND! Hi, hand!', { cooldown: 1 }); }
  onHide() { this.poke(); this.say('hide', { cooldown: 6 }); }

  /**
   * ctx = { colliders, keys:{left,right,jumpPressed}, grabbed, hiding, u, t }
   * Sets body.walkDir and may trigger jumps.
   */
  update(dt, ctx) {
    const { colliders, keys, grabbed, hiding, u, t } = ctx;
    const b = this.body;
    this._t = t;
    this.panicT = Math.max(0, this.panicT - dt);
    this.dizzyT = Math.max(0, this.dizzyT - dt);
    this.excitedT = Math.max(0, this.excitedT - dt);

    if (keys.left || keys.right || keys.jumpPressed) this.lastManual = t;
    const manual = t - this.lastManual < 2.5;
    let dir = 0;

    if (grabbed || hiding) {
      dir = 0;
    } else if (manual) {
      dir = (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
      if (keys.jumpPressed && b.grounded) b.jump(dir * 2.6 * u, -CONFIG.JUMP_U * u);
    } else if (b.grounded && this.goal && this.dizzyT <= 0) {
      dir = this._autopilot(colliders, u);
    }
    b.walkDir = dir;

    // Facing follows intent or motion.
    const want = dir || (Math.abs(b.vx) > 0.6 * u ? Math.sign(b.vx) : 0);
    this.facing += (want - this.facing) * Math.min(1, dt * 8);

    // Idle → sleepy
    const busy = dir !== 0 || !b.grounded || grabbed;
    if (busy && this.wasSleepy) this.poke(); // "I'm up! I'm up!"
    this.idle = busy ? 0 : this.idle + dt;
    const sleepy = this.idle > CONFIG.IDLE_SLEEP_S;
    if (sleepy && !this.wasSleepy) this.wasSleepy = true;

    // Emotion priority
    let e = 'happy';
    if (this.heroic) e = 'heroic';
    if (this.excitedT > 0) e = 'excited';
    if (sleepy) e = 'sleepy';
    if (this.dizzyT > 0) e = 'dizzy';
    if (this.panicT > 0 || grabbed || hiding) e = 'scared';
    this.emotion = e;
  }

  /** Decide a walk direction toward the goal; hop gaps/steps; panic at edges. */
  _autopilot(colliders, u) {
    const b = this.body, g = this.goal;
    const dx = g.x - b.x;
    const dy = g.y - (b.y - 0.8 * u); // negative: goal is above Pip's middle
    const reach = 2.4 * u;            // how high a jump gets him

    if (Math.abs(dx) < 0.45 * u) {
      if (dy < -1.0 * u && dy > -reach - 0.8 * u) b.jump(0, -CONFIG.JUMP_U * u);
      else if (dy <= -reach - 0.8 * u && this.idle < 4) { this.panicT = Math.max(this.panicT, 0.4); this.say('tooHigh', { cooldown: 7 }); }
      return 0;
    }

    const dir = Math.sign(dx);
    const probe = b.x + dir * (b.halfW + 0.35 * u);
    const ahead = surfaceAt(colliders, probe, b.y - 0.75 * u, b.y + 0.6 * u);

    if (ahead) {
      // Close to the goal and it's within jump reach above? Go for it.
      if (Math.abs(dx) < 2.2 * u && dy < -1.0 * u && dy > -reach - 0.8 * u) {
        b.jump(dir * Math.min(5 * u, Math.abs(dx) * 2.2), -CONFIG.JUMP_U * u);
      }
      return dir;
    }

    // A small wall/step up ahead → hop onto it.
    const wall = surfaceAt(colliders, probe, b.y - 2.1 * u, b.y - 0.75 * u);
    if (wall) { b.jump(dir * 2.4 * u, -CONFIG.JUMP_U * 0.95 * u); return dir; }

    // A gap: look for somewhere to land within hopping distance.
    for (let d = 0.9 * u; d <= 3.4 * u; d += 0.35 * u) {
      const s = surfaceAt(colliders, b.x + dir * d, b.y - 1.4 * u, b.y + 1.8 * u);
      if (s) {
        // Flight time for -11u/s under 40u/s² is ~0.55s; air drag eats ~15%.
        b.jump(dir * (d / 0.45), -11 * u);
        return dir;
      }
    }

    // Nothing. Stop at the edge and panic (for a while — then he gives up and dozes off).
    if (this.idle < 4) {
      this.panicT = Math.max(this.panicT, 1.2);
      this.say('edge', { cooldown: 7 });
    }
    return 0;
  }
}

export { LINES };
