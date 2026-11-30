// Global tunables and tiny persistence helpers for PIP: THE LIVING DESK.

export const CONFIG = {
  // Claude (used from Phase 2 on)
  MODEL: 'claude-fable-5-2',
  API_URL: 'https://api.anthropic.com/v1/messages',

  // MediaPipe
  MEDIAPIPE_ROOT: 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14',
  HAND_MODEL: 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task',

  // Game rules
  HEARTS: 3,
  GOAL_POINTS: 100,
  IDLE_SLEEP_S: 10,
  PIP_VOICE: { pitch: 1.7, rate: 1.15 },

  // Hands: thresholds are relative to hand size (wrist → middle knuckle)
  PINCH_ON: 0.33,
  PINCH_OFF: 0.5,
  GRAB_RADIUS_U: 1.7,   // pinch must start within this many Pip-units of Pip's middle
  FIST_RADIUS_U: 3.6,   // fist near Pip makes him hide
  FAST_THROW_U: 26,     // throw speed (units/s) above which Pip screams

  // Physics, in Pip units (u). u scales with the screen height.
  GRAVITY_U: 40,
  WALK_U: 2.4,
  JUMP_U: 13,
  PARACHUTE_FALL_U: 2.2,
};

/** Pixels per Pip-unit. Pip is ~1.6u tall. Everything physical scales with this. */
export function unitFor(H) {
  return Math.max(26, Math.min(64, H * 0.06));
}

/** localStorage wrapper that never throws (private mode, blocked storage…). */
export const store = {
  get(key, fallback = null) {
    try { const v = localStorage.getItem(key); return v === null ? fallback : v; } catch { return fallback; }
  },
  set(key, value) {
    try { localStorage.setItem(key, value); } catch { /* ignore */ }
  },
};

export function getApiKey() { return store.get('pip_api_key', ''); }
export function setApiKey(k) { store.set('pip_api_key', (k || '').trim()); }
