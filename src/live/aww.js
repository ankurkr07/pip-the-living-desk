// THE AWW LAYER: Pip naps in your still palm (heartbeat, snores, lullaby when rocked,
// snuggles when cupped), giggles when booped, and gets lonely when no hands are around.
// Runs inside the LIVE act; never touches physics except to stop Pip walking.

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const TIPS = [8, 12, 16, 20], MCPS = [5, 9, 13, 17];

export class AwwLayer {
  constructor(act) {
    this.act = act;
    this.reset();
  }

  reset() {
    this.state = 'awake';      // awake | yawning | sleeping
    this.stillT = 0;
    this.yawnT = 0;
    this.beatT = 0; this.snoreT = 0;
    this.rock = { lastSign: 0, flips: [], lullabyCd: 0 };
    this.snuggleCd = 0; this.snuggle = 0;
    this.boopCd = 0; this.squint = 0; this.highfive = 0; this.highfiveDir = 1;
    this.noHandT = 0; this.lonely = false; this.greetedLonely = false;
    this.reunion = 0; this.reunionTarget = null;
    this.startled = 0;
    this.sleepHand = null;
  }

  get g() { return this.act.g; }
  get sleeping() { return this.state === 'sleeping'; }
  /** True while Pip should not walk on his own. */
  get blockWalk() { return this.state !== 'awake' || this.lonely || this.highfive > 0; }

  /** Which hand (if any) Pip is standing on. */
  _standingHand(handList) {
    const c = this.act.body.grounded;
    return c?.hand && handList.includes(c.hand) ? c.hand : null;
  }

  /** Fingers partly curled (cupped) but not a fist. Camera hands only. */
  _cupped(h) {
    if (!h.pts || h.fist) return false;
    let n = 0;
    for (let k = 0; k < 4; k++) {
      const r = dist(h.pts[TIPS[k]], h.pts[0]) / Math.max(1, dist(h.pts[MCPS[k]], h.pts[0]));
      if (r > 1.25 && r < 1.65) n++;
    }
    return n >= 3;
  }

  update(dt, handList) {
    const act = this.act, g = this.g, u = act.u, b = act.body, brain = act.brain;
    this.boopCd = Math.max(0, this.boopCd - dt);
    this.squint = Math.max(0, this.squint - dt);
    this.highfive = Math.max(0, this.highfive - dt);
    this.snuggleCd = Math.max(0, this.snuggleCd - dt);
    this.snuggle = Math.max(0, this.snuggle - dt);
    this.startled = Math.max(0, this.startled - dt);
    this.rock.lullabyCd = Math.max(0, this.rock.lullabyCd - dt);
    if (act.over) return;

    // ---------- LONELY PIP ----------
    if (handList.length === 0 && !act.grab) {
      this.noHandT += dt;
      if (this.noHandT > 8 && !this.lonely && this.state === 'awake' && b.grounded) {
        this.lonely = true;
        g.audio.play('sad');
        setTimeout(() => { if (this.lonely) brain.say('...hello?', { cooldown: 0, seconds: 4 }); }, 1600);
      }
    } else {
      this.noHandT = 0;
      if (this.lonely) {
        this.lonely = false;
        const h = handList[0];
        this.reunion = 3;
        this.reunionTarget = h;
        if (b.grounded) b.jump(Math.sign(h.palmCenter.x - b.x) * 3 * u, -11 * u);
        g.fx.hearts(b.x, b.y - 1.6 * u, 10, u);
        g.audio.play('giggle');
        brain.say("YOU'RE BACK!", { cooldown: 0 });
        g.diary?.log('reunion');
      }
    }
    if (this.reunion > 0) {
      this.reunion -= dt;
      const h = this.reunionTarget;
      if (h && handList.includes(h)) brain.setGoal({ x: h.palmCenter.x, y: h.palmCenter.y - 1.2 * u, name: 'hand' });
      if (Math.random() < dt * 4) g.fx.hearts(b.x, b.y - 1.8 * u, 1, u);
    }

    // ---------- BOOP ----------
    if (this.boopCd <= 0 && !act.grab && this.state === 'awake') {
      const face = { x: b.x, y: b.y - 1.15 * u * b.sizeMul };
      for (const h of handList) {
        const tip = h.pts ? h.pts[8] : (!h.pinch ? h.pinchPoint : null);
        if (!tip || h.fist) continue;
        if (dist(tip, face) < 0.5 * u * b.sizeMul) {
          this.boopCd = 1.5;
          this.squint = 1.2;
          this.highfive = 0.6;
          this.highfiveDir = tip.x >= b.x ? 1 : -1;
          g.audio.play('giggle');
          g.fx.sparkle(tip.x, tip.y, 14, u, '#fff6b0');
          brain.say(['Hee hee! Boop!', 'Tickles!', 'Boop right back!', 'Hehe, my nose!'][Math.floor(Math.random() * 4)], { cooldown: 0 });
          brain.poke();
          g.diary?.log('boop');
          break;
        }
      }
    }

    // ---------- SLEEP IN PALM ----------
    const h = this._standingHand(handList);
    const v = h ? Math.hypot(h.palmVel.x, h.palmVel.y) / u : 0;
    if (this.state === 'awake') {
      const calm = h && !h.fist && !h.pinch && v < 0.9 && !act.grab && !act.hiding && b.walkDir === 0 && !g.runtime.active;
      this.stillT = calm ? this.stillT + dt : 0;
      if (this.stillT > 4) {
        this.state = 'yawning'; this.yawnT = 1.6; this.sleepHand = h;
        g.audio.play('yawn');
        brain.say('*yaaawn*', { cooldown: 0, voice: false, seconds: 1.6 });
      }
    } else {
      const lost = !h || h !== this.sleepHand || act.grab;
      if (lost || v > 7) {
        // Startled awake
        const was = this.state;
        this.state = 'awake'; this.stillT = 0;
        if (was === 'sleeping') {
          this.startled = 0.8;
          brain.dizzyT = 2.8;
          if (b.grounded) b.jump(0, -10 * u);
          g.audio.play('squeak');
          brain.say("WHA?! I'm up!", { cooldown: 0 });
        }
      } else if (this.state === 'yawning') {
        this.yawnT -= dt;
        if (this.yawnT <= 0) { this.state = 'sleeping'; g.diary?.log('nap', { hand: true }); g.ui.narrate('Pip falls asleep in your palm. Please do not move. Ever.'); }
      } else {
        // heartbeat + snore
        this.beatT -= dt;
        if (this.beatT <= 0) { this.beatT = 1.2; g.audio.play('heartbeat'); }
        this.snoreT -= dt;
        if (this.snoreT <= 0) { this.snoreT = 3.6; g.audio.play('snore'); }
        // gentle rocking: slow side-to-side direction flips
        const vx = h.palmVel.x / u;
        const sign = Math.abs(vx) > 0.5 && Math.abs(vx) < 5 ? Math.sign(vx) : 0;
        const now = g.t;
        if (sign && sign !== this.rock.lastSign) { if (this.rock.lastSign) this.rock.flips.push(now); this.rock.lastSign = sign; }
        this.rock.flips = this.rock.flips.filter(t => now - t < 3);
        if (this.rock.flips.length >= 2 && this.rock.lullabyCd <= 0) {
          this.rock.lullabyCd = 3.2;
          g.audio.play('lullaby');
          g.fx.hearts(b.x, b.y - 1.2 * u, 4, u);
          g.diary?.log('rocked');
        }
        // cupped fingers → snuggle
        if (this._cupped(h) && this.snuggleCd <= 0) {
          this.snuggleCd = 2.5; this.snuggle = 1.2;
          g.fx.hearts(b.x, b.y - 1.2 * u, 6, u);
          g.diary?.log('snuggle');
        }
      }
    }
  }

  /** Extra flags for the Pip model. */
  modelFlags() {
    return {
      curled: this.state === 'sleeping',
      yawn: this.state === 'yawning',
      squint: this.squint > 0,
      highfive: this.highfive > 0 ? this.highfiveDir : 0,
      sitting: this.lonely,
      snuggle: this.snuggle,
      startled: this.startled > 0,
    };
  }

  /** Emotion override (or null). */
  emotion() {
    if (this.state !== 'awake') return 'sleepy';
    if (this.startled > 0) return 'scared';
    if (this.squint > 0 || this.reunion > 0) return 'excited';
    if (this.lonely) return 'happy';
    return null;
  }
}
