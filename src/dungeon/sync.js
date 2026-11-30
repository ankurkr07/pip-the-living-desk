// REALITY SYNC: a picture-in-picture LIVE REALITY feed stays linked to the real table.
// Motion detector: significant motion followed by 1.5s of stillness (or key Y) triggers a
// re-scan; the dungeon then slides / adds / removes objects to match reality.

const MOTION_ON = 0.035;   // fraction of changed pixels that counts as "movement"
const STILL_S = 1.5;

export class RealitySync {
  /** g: game context. onTrigger(reason) → Promise (dungeon does the actual work). */
  constructor(g, onTrigger) {
    this.g = g;
    this.onTrigger = onTrigger;
    this.video = document.getElementById('reality-video');
    this.canvas = document.getElementById('reality-canvas');
    this.ctx = this.canvas.getContext('2d');
    this.box = document.getElementById('reality');
    this.bar = this.box.querySelector('.reality-motion div');
    this.sampleT = 0;
    this.moving = false;
    this.motionTime = 0;
    this.lastMotion = 0;
    this.busy = false;
    this.cooldown = 4;
    this.t = 0;
  }

  start() {
    const cam = this.g.camera;
    if (cam.source === 'camera' && cam.stream) {
      this.video.srcObject = cam.stream;
      this.video.play().catch(() => {});
      this.video.style.display = '';
      this.canvas.style.display = 'none';
    } else {
      this.video.style.display = 'none';
      this.canvas.style.display = '';
      this.canvas.width = 320; this.canvas.height = 180;
    }
  }

  stop() {
    this.video.srcObject = null;
    this.box.classList.remove('syncing');
  }

  update(dt) {
    this.t += dt;
    this.cooldown = Math.max(0, this.cooldown - dt);
    const cam = this.g.camera;
    if (cam.source === 'fake') {
      this.g.fakeDesk.update(dt, this.t);
      this.ctx.drawImage(cam.fakeCanvas, 0, 0, 320, 180);
    }
    this.sampleT -= dt;
    if (this.sampleT > 0) return;
    this.sampleT = 1 / 6;
    const m = cam.sampleMotion();
    this.bar.style.width = `${Math.min(100, m / MOTION_ON * 60)}%`;
    if (m > MOTION_ON) {
      if (!this.moving) this.motionTime = 0;
      this.moving = true;
      this.lastMotion = this.t;
      this.motionTime += 1 / 6;
    } else if (this.moving && this.t - this.lastMotion > STILL_S) {
      this.moving = false;
      if (this.motionTime >= 0.3 && !this.busy && this.cooldown <= 0) this.trigger('motion');
    }
  }

  async trigger(reason) {
    if (this.busy) return;
    this.busy = true;
    this.box.classList.add('syncing');
    try { await this.onTrigger(reason); } catch (e) { console.warn('[sync]', e.message); }
    this.box.classList.remove('syncing');
    this.busy = false;
    this.cooldown = 6;
    this.moving = false;
  }
}
