// Webcam: getUserMedia, device selection, mirrored display mapping, frame capture,
// and a motion detector (frame differencing). Can also run from a FAKE source canvas
// (demo mode) so every downstream system works without a camera.
//
// COORDINATE CONVENTION (used everywhere in the game):
//   "image" coords  = normalized 0..1, UNMIRRORED, as MediaPipe and Claude see the frame.
//   "screen" coords = CSS pixels on the MIRRORED full-screen display (object-fit: cover).
// Always convert with toScreen()/toImage(); never mirror anywhere else.

import { store } from './config.js';

export class Camera {
  constructor(video, fakeCanvas) {
    this.video = video;
    this.fakeCanvas = fakeCanvas;
    this.stream = null;
    this.source = 'none'; // 'camera' | 'fake' | 'none'
    this.layout = { scale: 1, dispW: 1, dispH: 1, offX: 0, offY: 0 };
    this._cap = document.createElement('canvas');
    this._capCtx = this._cap.getContext('2d');
    // motion detector
    this._mot = document.createElement('canvas'); this._mot.width = 64; this._mot.height = 36;
    this._motCtx = this._mot.getContext('2d', { willReadFrequently: true });
    this._prev = null;
    this.motion = 0;
  }

  /** The element currently showing the "real world". */
  get element() { return this.source === 'fake' ? this.fakeCanvas : this.video; }
  get width() { return this.source === 'fake' ? this.fakeCanvas.width : (this.video.videoWidth || 1280); }
  get height() { return this.source === 'fake' ? this.fakeCanvas.height : (this.video.videoHeight || 720); }

  get ready() {
    if (this.source === 'fake') return true;
    return this.source === 'camera' && !!this.stream && this.video.readyState >= 2 && this.video.videoWidth > 0;
  }

  async listDevices() {
    try {
      const all = await navigator.mediaDevices.enumerateDevices();
      return all.filter(d => d.kind === 'videoinput');
    } catch { return []; }
  }

  async start(deviceId) {
    this.stop();
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('Camera API unavailable (serve over http://localhost or https)');
    }
    const video = { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } };
    if (deviceId) video.deviceId = { exact: deviceId }; else video.facingMode = 'user';
    this.stream = await navigator.mediaDevices.getUserMedia({ video, audio: false });
    this.video.srcObject = this.stream;
    this.video.muted = true;
    this.video.playsInline = true;
    await new Promise(res => {
      if (this.video.readyState >= 1 && this.video.videoWidth) res();
      else this.video.onloadedmetadata = () => res();
    });
    await this.video.play();
    this.source = 'camera';
    store.set('pip_camera', deviceId || '');
  }

  useFake() { this.stop(); this.source = 'fake'; }

  stop() {
    if (this.stream) { this.stream.getTracks().forEach(t => t.stop()); this.stream = null; }
    this.source = 'none';
    this._prev = null;
  }

  /** Recompute the object-fit: cover mapping for a W×H viewport. */
  updateLayout(W, H) {
    const vw = this.width, vh = this.height;
    const s = Math.max(W / vw, H / vh);
    const dispW = vw * s, dispH = vh * s;
    this.layout = { scale: s, dispW, dispH, offX: (W - dispW) / 2, offY: (H - dispH) / 2 };
  }

  /** Unmirrored normalized image coords → mirrored screen pixels. */
  toScreen(nx, ny) {
    const L = this.layout;
    return { x: L.offX + (1 - nx) * L.dispW, y: L.offY + ny * L.dispH };
  }

  /** Mirrored screen pixels → unmirrored normalized image coords. */
  toImage(x, y) {
    const L = this.layout;
    return { nx: 1 - (x - L.offX) / L.dispW, ny: (y - L.offY) / L.dispH };
  }

  /** 0-1000 image box [x1,y1,x2,y2] → screen rect {x1,y1,x2,y2} (mirrored, so x swaps). */
  boxToScreen(b) {
    const a = this.toScreen(b[0] / 1000, b[1] / 1000), c = this.toScreen(b[2] / 1000, b[3] / 1000);
    return { x1: Math.min(a.x, c.x), y1: Math.min(a.y, c.y), x2: Math.max(a.x, c.x), y2: Math.max(a.y, c.y) };
  }

  /** Copy the current (unmirrored) frame into a new canvas, long side ≤ maxSize. */
  captureCanvas(maxSize = 1280) {
    if (!this.ready) return null;
    const vw = this.width, vh = this.height;
    const k = Math.min(1, maxSize / Math.max(vw, vh));
    const c = document.createElement('canvas');
    c.width = Math.round(vw * k); c.height = Math.round(vh * k);
    c.getContext('2d').drawImage(this.element, 0, 0, c.width, c.height);
    return c;
  }

  /**
   * Capture the current (unmirrored) frame as JPEG base64 (no data: prefix).
   * Returns { base64, width, height } or null.
   */
  captureFrame(maxSize = 512, quality = 0.7) {
    if (!this.ready) return null;
    const vw = this.width, vh = this.height;
    const k = Math.min(1, maxSize / Math.max(vw, vh));
    const w = Math.round(vw * k), h = Math.round(vh * k);
    this._cap.width = w; this._cap.height = h;
    this._capCtx.drawImage(this.element, 0, 0, w, h);
    const url = this._cap.toDataURL('image/jpeg', quality);
    return { base64: url.slice(url.indexOf(',') + 1), width: w, height: h };
  }

  /** Motion detector: fraction (0..1) of pixels that changed since the last sample. */
  sampleMotion() {
    if (!this.ready) return 0;
    const g = this._motCtx;
    g.drawImage(this.element, 0, 0, 64, 36);
    const d = g.getImageData(0, 0, 64, 36).data;
    const gray = new Uint8Array(64 * 36);
    for (let i = 0, j = 0; i < d.length; i += 4, j++) gray[j] = (d[i] * 3 + d[i + 1] * 4 + d[i + 2]) >> 3;
    let changed = 0;
    if (this._prev) for (let i = 0; i < gray.length; i++) if (Math.abs(gray[i] - this._prev[i]) > 22) changed++;
    this._prev = gray;
    this.motion = changed / gray.length;
    return this.motion;
  }
}
