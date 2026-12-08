// Page-side virtual clock for frame-exact capture (`--fps 120`). Installed with addInitScript before
// any app code, it owns the page's sense of time: performance.now, Date, requestAnimationFrame,
// setTimeout and setInterval, and every CSS and Web Animation. The function is serialized into the
// page, so it must stay self-contained.
//
// Two modes:
//   follow  (default) — the virtual clock tracks real time, driven by the real requestAnimationFrame
//            and a 4 ms real timer, so the app loads and runs normally;
//   manual  — after window.__clock.manual(), time moves only when window.__clock.step(ms) is called.
//            A step runs due timers in order, then animation-frame callbacks once, then seeks every
//            animation to the new time. The recorder screenshots between steps, so each frame shows
//            exactly one point in time no matter how long the screenshot takes.
//
// With `audio`, window.AudioContext becomes an OfflineAudioContext on the same clock: its currentTime
// is virtual seconds since the page started and it always reports "running". The app's sounds are
// scheduled into it as they play, and __clock.renderAudio() renders the take afterwards, so every
// cue lands on the frame that triggered it. Ending a voice must not erase it before the render, so
// for these contexts disconnect() is ignored and start()/stop() without a time mean "now".

/** @param {{ audio?: boolean, audioSeconds?: number }} [config] */
export function installClock(config = {}) {
  const realPerfNow = performance.now.bind(performance);
  const RealDate = Date;
  const realDateNow = Date.now;
  const realSetTimeout = window.setTimeout.bind(window);
  const realRaf = window.requestAnimationFrame.bind(window);

  const epochAtZero = realDateNow() - realPerfNow();
  let now = realPerfNow();
  let mode = 'follow';

  /** @type {Map<number, { at: number, every: number | null, fn: Function, args: unknown[] }>} */
  const timers = new Map();
  let nextTimer = 1;
  /** @type {Map<number, FrameRequestCallback>} */
  let frames = new Map();
  let nextFrame = 1;
  /** Animations held by the clock: where each was when first seen, and when. */
  const held = new WeakMap();

  performance.now = () => now;
  Date.now = () => Math.floor(epochAtZero + now);
  class VirtualDate extends RealDate {
    constructor(...args) {
      if (args.length === 0) super(epochAtZero + now);
      else super(.../** @type {[any]} */ (args));
    }
    static now() {
      return Math.floor(epochAtZero + now);
    }
  }
  window.Date = /** @type {any} */ (VirtualDate);

  window.setTimeout = /** @type {any} */ ((fn, delay = 0, ...args) => {
    const id = nextTimer++;
    timers.set(id, { at: now + Math.max(0, Number(delay) || 0), every: null, fn, args });
    return id;
  });
  window.setInterval = /** @type {any} */ ((fn, delay = 0, ...args) => {
    const id = nextTimer++;
    const every = Math.max(1, Number(delay) || 0);
    timers.set(id, { at: now + every, every, fn, args });
    return id;
  });
  window.clearTimeout = window.clearInterval = (id) => {
    timers.delete(/** @type {number} */ (id));
  };
  window.requestAnimationFrame = (fn) => {
    const id = nextFrame++;
    frames.set(id, fn);
    return id;
  };
  window.cancelAnimationFrame = (id) => {
    frames.delete(id);
  };

  /** Run every timer due at or before `until`, earliest first, moving the clock to each. */
  function runTimers(until) {
    for (;;) {
      let dueId = null;
      let due = null;
      for (const [id, timer] of timers) {
        if (timer.at <= until && (due === null || timer.at < due.at)) {
          dueId = id;
          due = timer;
        }
      }
      if (!due) break;
      now = Math.max(now, due.at);
      if (due.every === null) timers.delete(/** @type {number} */ (dueId));
      else due.at += due.every;
      try {
        if (typeof due.fn === 'function') due.fn(...due.args);
        // A string handler is the old eval form; the app does not use it.
      } catch (error) {
        realSetTimeout(() => {
          throw error;
        });
      }
    }
    now = Math.max(now, until);
  }

  function runFrames() {
    const batch = frames;
    frames = new Map();
    for (const fn of batch.values()) {
      try {
        fn(now);
      } catch (error) {
        realSetTimeout(() => {
          throw error;
        });
      }
    }
  }

  /**
   * Hold every animation at the virtual time. Animations running when manual mode starts keep their
   * position; ones that start later begin at zero on the frame they appear.
   * @param {boolean} [adopt]
   */
  function seekAnimations(adopt = false) {
    for (const animation of document.getAnimations()) {
      let entry = held.get(animation);
      if (!entry) {
        const current = animation.currentTime === null ? 0 : Number(animation.currentTime) || 0;
        entry = { base: adopt ? current : 0, at: now };
        held.set(animation, entry);
        if (animation.playState === 'running') animation.pause();
      }
      if (animation.playState === 'finished') continue;
      const rate = animation.playbackRate || 1;
      const target = entry.base + (now - entry.at) * rate;
      const timing = animation.effect?.getComputedTiming();
      const end = timing && Number.isFinite(Number(timing.endTime)) ? Number(timing.endTime) : Infinity;
      if (target >= end) {
        // finish() fires the finish and animationend/transitionend events the app may wait on.
        animation.finish();
      } else {
        if (animation.playState !== 'paused') animation.pause();
        animation.currentTime = Math.max(0, target);
      }
    }
  }

  /** @type {OfflineAudioContext[]} */
  const audioContexts = [];
  const SAMPLE_RATE = 48_000;
  const audioZero = now;
  if (config.audio && typeof OfflineAudioContext !== 'undefined') {
    const audioSeconds = config.audioSeconds ?? 240;
    class VirtualAudioContext extends OfflineAudioContext {
      constructor() {
        super({ numberOfChannels: 2, length: Math.ceil(SAMPLE_RATE * audioSeconds), sampleRate: SAMPLE_RATE });
        audioContexts.push(this);
      }
      get currentTime() {
        return Math.max(0, (now - audioZero) / 1000);
      }
      get state() {
        return /** @type {AudioContextState} */ ('running');
      }
      get baseLatency() {
        return 0;
      }
      get outputLatency() {
        return 0;
      }
      resume() {
        return Promise.resolve();
      }
      suspend() {
        return Promise.resolve();
      }
      close() {
        return Promise.resolve();
      }
    }
    const virtual = (node) => node.context instanceof VirtualAudioContext;
    const realDisconnect = AudioNode.prototype.disconnect;
    AudioNode.prototype.disconnect = /** @type {any} */ (function (...args) {
      if (!virtual(this)) return realDisconnect.apply(this, args);
    });
    const realStart = AudioScheduledSourceNode.prototype.start;
    AudioScheduledSourceNode.prototype.start = /** @type {any} */ (function (when, ...rest) {
      const at = virtual(this) && !(Number(when) > this.context.currentTime) ? this.context.currentTime : when;
      return realStart.call(this, at, ...rest);
    });
    const realStop = AudioScheduledSourceNode.prototype.stop;
    AudioScheduledSourceNode.prototype.stop = /** @type {any} */ (function (when) {
      const at = virtual(this) && !(Number(when) > this.context.currentTime) ? this.context.currentTime : when;
      return realStop.call(this, at);
    });
    window.AudioContext = /** @type {any} */ (VirtualAudioContext);
    /** @type {any} */ (window).webkitAudioContext = VirtualAudioContext;
  }

  /** 16-bit stereo WAV of `buffer` from `fromSec` for `seconds`, as base64. */
  function wav(buffer, fromSec, seconds) {
    const first = Math.max(0, Math.round(fromSec * SAMPLE_RATE));
    const frames = Math.max(0, Math.min(buffer.length - first, Math.round(seconds * SAMPLE_RATE)));
    const channels = [buffer.getChannelData(0), buffer.getChannelData(Math.min(1, buffer.numberOfChannels - 1))];
    const bytes = new DataView(new ArrayBuffer(44 + frames * 4));
    const text = (offset, value) => [...value].forEach((c, i) => bytes.setUint8(offset + i, c.charCodeAt(0)));
    text(0, 'RIFF');
    bytes.setUint32(4, 36 + frames * 4, true);
    text(8, 'WAVEfmt ');
    bytes.setUint32(16, 16, true);
    bytes.setUint16(20, 1, true);
    bytes.setUint16(22, 2, true);
    bytes.setUint32(24, SAMPLE_RATE, true);
    bytes.setUint32(28, SAMPLE_RATE * 4, true);
    bytes.setUint16(32, 4, true);
    bytes.setUint16(34, 16, true);
    text(36, 'data');
    bytes.setUint32(40, frames * 4, true);
    for (let i = 0; i < frames; i += 1) {
      for (let c = 0; c < 2; c += 1) {
        const sample = Math.max(-1, Math.min(1, channels[c][first + i]));
        bytes.setInt16(44 + i * 4 + c * 2, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
      }
    }
    let binary = '';
    const raw = new Uint8Array(bytes.buffer);
    for (let i = 0; i < raw.length; i += 0x8000) binary += String.fromCharCode(...raw.subarray(i, i + 0x8000));
    return btoa(binary);
  }

  // Follow real time until the recorder takes over.
  const follow = () => {
    if (mode !== 'follow') return;
    runTimers(realPerfNow());
    realSetTimeout(follow, 4);
  };
  const followFrames = () => {
    if (mode !== 'follow') return;
    now = Math.max(now, realPerfNow());
    runTimers(now);
    runFrames();
    realRaf(followFrames);
  };
  follow();
  realRaf(followFrames);

  /** @type {any} */ (window).__clock = {
    now: () => now,
    manual() {
      mode = 'manual';
      seekAnimations(true);
      return now;
    },
    /** Advance by `ms` and draw the frame at the new time. */
    step(ms) {
      const target = now + ms;
      runTimers(target);
      runFrames();
      // Callbacks may have queued timers that are already due, such as setTimeout(fn, 0).
      runTimers(target);
      seekAnimations();
      return now;
    },
    /**
     * Render the app's sounds and return `durationMs` of them from virtual time `fromMs` as a base64
     * WAV, or null when the page never made a sound. Call once, after the last frame.
     */
    async renderAudio(fromMs, durationMs) {
      const context = audioContexts[0];
      if (!context) return null;
      const buffer = await context.startRendering();
      return { base64: wav(buffer, (fromMs - audioZero) / 1000, durationMs / 1000), contexts: audioContexts.length };
    },
  };
}
