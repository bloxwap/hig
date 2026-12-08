/**
 * The audio engine — synthesizes each sound live via the Web Audio API
 * on one shared, lazily created `AudioContext`. No audio files, no
 * dependencies. Every sound carries a gentle envelope (and often a soft
 * shimmer tail) instead of a hard transient, so nothing feels harsh.
 */

import {
  RECIPES,
  isSoundName,
  type NoiseLayer,
  type Shimmer,
  type SoundName,
  type SoundRecipe,
  type ToneLayer,
} from "../sounds/recipes";

const SOURCE_STOP_PADDING = 0.05;
const CLEANUP_MARGIN = 0.05;
const INAUDIBLE_GAIN = 0.001;

// VENDOR PATCH: one shared noise buffer, generated once (or when the
// context's sample rate changes) instead of allocating + Math.random()-
// filling a fresh buffer per noise layer per play — the heaviest recipes
// (deposit: 10 noise layers) were generating ~100k samples on the main
// thread on every tap. Each layer plays a random offset into the shared
// buffer so simultaneous layers stay decorrelated (deposit's stereo
// image depends on independent left/right noise). 2s comfortably exceeds
// the longest layer in the palette (~0.46s incl. padding).
const NOISE_BUFFER_SECONDS = 2;
let sharedNoiseBuffer: AudioBuffer | null = null;

function getNoiseBuffer(context: BaseAudioContext): AudioBuffer {
  if (!sharedNoiseBuffer || sharedNoiseBuffer.sampleRate !== context.sampleRate) {
    const length = Math.ceil(NOISE_BUFFER_SECONDS * context.sampleRate);
    sharedNoiseBuffer = context.createBuffer(1, length, context.sampleRate);
    const data = sharedNoiseBuffer.getChannelData(0);
    for (let i = 0; i < length; i++) data[i] = 2 * Math.random() - 1;
  }
  return sharedNoiseBuffer;
}

// VENDOR PATCH (see packages/vendor/VENDOR.md): per-call playback options. `gain`
// folds an app-level volume multiplier into the recipe's masterGain
// (the Sound & Haptics volume setting); `pan` places the whole sound in
// the stereo field (the host stage plays each competitor to their side);
// `force` skips the user-activation gate for capture/broadcast browsers
// (OBS CEF) where no gesture ever occurs but autoplay is permitted.
export type PlayOptions = {
  /** Linear multiplier folded into the recipe's masterGain. Default 1. */
  gain?: number;
  /** Whole-sound stereo position from -1 (left) to 1 (right). */
  pan?: number;
  /** Skip the user-activation check (capture browsers with no gestures). */
  force?: boolean;
  /**
   * Seconds to delay the sound on the AUDIO clock. Lets a caller queue a
   * follow-up sound (e.g. a key-release after its press) from one event,
   * immune to main-thread jank between the two moments.
   */
  delay?: number;
};

/** Connects one layer with optional constant-power stereo placement. */
function connectLayer(
  context: BaseAudioContext,
  source: AudioNode,
  destination: AudioNode,
  pan: number | undefined,
  startTime: number,
): void {
  if (pan === undefined || typeof context.createStereoPanner !== "function") {
    source.connect(destination);
    return;
  }

  const panner = context.createStereoPanner();
  const position = Number.isFinite(pan) ? Math.max(-1, Math.min(1, pan)) : 0;
  panner.pan.setValueAtTime(position, startTime);
  source.connect(panner).connect(destination);
}

function renderTone(
  context: BaseAudioContext,
  destination: AudioNode,
  layer: ToneLayer,
  startTime: number,
): void {
  const oscillator = context.createOscillator();
  oscillator.type = layer.waveform;
  oscillator.frequency.setValueAtTime(layer.frequency, startTime);
  if (layer.detune) oscillator.detune.value = layer.detune;

  if (layer.glideTo !== undefined) {
    const glideTime = layer.glideTime ?? layer.attack + layer.decay;
    oscillator.frequency.exponentialRampToValueAtTime(layer.glideTo, startTime + glideTime);
  }

  const gain = context.createGain();
  gain.gain.setValueAtTime(0.0001, startTime);
  gain.gain.exponentialRampToValueAtTime(layer.peak, startTime + layer.attack);
  gain.gain.exponentialRampToValueAtTime(0.0001, startTime + layer.attack + layer.decay);

  oscillator.connect(gain);
  connectLayer(context, gain, destination, layer.pan, startTime);
  oscillator.start(startTime);
  oscillator.stop(startTime + layer.attack + layer.decay + SOURCE_STOP_PADDING);
}

function renderNoise(
  context: BaseAudioContext,
  destination: AudioNode,
  layer: NoiseLayer,
  startTime: number,
): void {
  const duration = Math.min(layer.attack + layer.decay + SOURCE_STOP_PADDING, NOISE_BUFFER_SECONDS);
  // VENDOR PATCH: play a random slice of the shared noise buffer (see
  // getNoiseBuffer) instead of generating fresh noise per layer per play.
  const source = context.createBufferSource();
  source.buffer = getNoiseBuffer(context);
  const offset = Math.random() * (NOISE_BUFFER_SECONDS - duration);

  const filter = context.createBiquadFilter();
  filter.type = layer.filterType;
  filter.frequency.value = layer.filterFrequency;
  if (layer.filterQ !== undefined) filter.Q.value = layer.filterQ;

  const gain = context.createGain();
  gain.gain.setValueAtTime(0.0001, startTime);
  gain.gain.exponentialRampToValueAtTime(layer.peak, startTime + layer.attack);
  gain.gain.exponentialRampToValueAtTime(0.0001, startTime + layer.attack + layer.decay);

  source.connect(filter).connect(gain);
  connectLayer(context, gain, destination, layer.pan, startTime);
  source.start(startTime, offset, duration);
}

/** Wires a soft echo/shimmer send off `source`, feeding back into `destination`. */
function attachShimmer(
  context: BaseAudioContext,
  source: AudioNode,
  destination: AudioNode,
  shimmer: Shimmer,
): AudioNode[] {
  const delay = context.createDelay(1);
  delay.delayTime.value = shimmer.delay;

  const feedbackFilter = context.createBiquadFilter();
  feedbackFilter.type = "lowpass";
  feedbackFilter.frequency.value = shimmer.lowpass;

  const feedbackGain = context.createGain();
  feedbackGain.gain.value = shimmer.feedback;

  const wetGain = context.createGain();
  wetGain.gain.value = shimmer.wet;

  source.connect(delay);
  delay.connect(feedbackFilter);
  feedbackFilter.connect(feedbackGain);
  feedbackGain.connect(delay);
  feedbackFilter.connect(wetGain);
  wetGain.connect(destination);

  return [delay, feedbackFilter, feedbackGain, wetGain];
}

function sourceEnd(recipe: SoundRecipe): number {
  return Math.max(
    ...recipe.layers.map(
      (layer) => (layer.offset ?? 0) + layer.attack + layer.decay + SOURCE_STOP_PADDING,
    ),
  );
}

function shimmerTail(shimmer?: Shimmer): number {
  if (!shimmer || shimmer.feedback <= 0) return 0;
  if (shimmer.feedback >= 1) return shimmer.delay;

  return shimmer.delay * (1 + Math.ceil(Math.log(INAUDIBLE_GAIN) / Math.log(shimmer.feedback)));
}

function renderRecipe(context: BaseAudioContext, recipe: SoundRecipe, options?: PlayOptions): void {
  const delay =
    typeof options?.delay === "number" && Number.isFinite(options.delay)
      ? Math.max(0, options.delay)
      : 0;
  const now = context.currentTime + delay;

  // VENDOR PATCH: an optional whole-sound panner between the recipe's
  // output (dry master + shimmer wet) and the destination, plus an
  // app-supplied gain multiplier folded into masterGain.
  let sink: AudioNode = context.destination;
  let sinkPanner: StereoPannerNode | null = null;
  if (options?.pan !== undefined && typeof context.createStereoPanner === "function") {
    sinkPanner = context.createStereoPanner();
    const position = Number.isFinite(options.pan) ? Math.max(-1, Math.min(1, options.pan)) : 0;
    sinkPanner.pan.setValueAtTime(position, now);
    sinkPanner.connect(context.destination);
    sink = sinkPanner;
  }
  const gainMultiplier =
    typeof options?.gain === "number" && Number.isFinite(options.gain)
      ? Math.max(0, options.gain)
      : 1;

  const master = context.createGain();
  master.gain.value = recipe.masterGain * gainMultiplier;
  master.connect(sink);

  const shimmerNodes = recipe.shimmer
    ? attachShimmer(context, master, sink, recipe.shimmer)
    : [];

  for (const layer of recipe.layers) {
    const startTime = now + (layer.offset ?? 0);
    if (layer.kind === "tone") renderTone(context, master, layer, startTime);
    else renderNoise(context, master, layer, startTime);
  }

  const cleanupAfterMs =
    (delay + sourceEnd(recipe) + shimmerTail(recipe.shimmer) + CLEANUP_MARGIN) * 1000;
  setTimeout(() => {
    master.disconnect();
    for (const node of shimmerNodes) node.disconnect();
    sinkPanner?.disconnect();
  }, cleanupAfterMs);
}

// VENDOR PATCH (see packages/vendor/VENDOR.md): schedule one recipe onto a
// CALLER-supplied context — notably an OfflineAudioContext — with
// `options.delay` as the start time on that context's clock. Skips the
// enabled/user-activation/resume gates on purpose: an offline render has
// no autoplay policy and no user. This is what lets apps/video bake
// the replay's live soundtrack into the MP4 it encodes, from the exact
// recipes the page plays.
export function renderCue(
  context: BaseAudioContext,
  sound: SoundName,
  options?: PlayOptions,
): void {
  if (!isSoundName(sound)) return;
  renderRecipe(context, RECIPES[sound], options);
}

let sharedContext: AudioContext | null = null;
let enabled = true;

/** Enables or disables future playback. Preference storage stays with the app. */
export function setEnabled(value: boolean): void {
  if (typeof value === "boolean") enabled = value;
}

function getAudioContext(): AudioContext | null {
  if (sharedContext) return sharedContext;
  if (typeof window === "undefined") return null;
  const Ctor =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  try {
    sharedContext = new Ctor();
  } catch {
    return null;
  }
  return sharedContext;
}

// VENDOR PATCH: creates and/or resumes the shared context without playing
// anything. Called by the apps inside real user gestures (first
// pointerdown/keydown) and on visibility/BFCache restore, so a context
// that iOS suspended — or flipped to the non-standard "interrupted"
// state during a phone call — is back online before the next play().
export function prime(): void {
  const context = getAudioContext();
  if (!context) return;
  // Build the shared noise buffer now, off the tap-to-sound path.
  getNoiseBuffer(context);
  if (context.state === "running") return;
  try {
    void context.resume().catch(() => {});
  } catch {
    // Some browsers throw synchronously when audio is blocked.
  }
}

/**
 * Plays a sound immediately. Safe to call from anywhere — lazily creates
 * the shared `AudioContext` on first use, resumes it if the browser
 * started it suspended (e.g. before any user gesture), and is a no-op
 * when Web Audio is unavailable (SSR, old browsers).
 */
export function play(sound: SoundName = "chime", options?: PlayOptions): void {
  if (!enabled || !isSoundName(sound)) return;
  if (
    !options?.force &&
    typeof navigator !== "undefined" &&
    navigator.userActivation?.hasBeenActive === false
  )
    return;

  const context = getAudioContext();
  if (!context) return;

  const recipe = RECIPES[sound];
  // VENDOR PATCH: schedule immediately even while suspended, resuming
  // concurrently instead of waiting on the resume() promise. A suspended
  // context's clock is frozen, so nodes scheduled at its currentTime play
  // the instant resume completes — cutting a promise round-trip of
  // latency off the first tap (and off every tap on browsers that
  // opportunistically suspend idle contexts). If resume never succeeds,
  // renderRecipe's wall-clock cleanup disconnects the nodes after the
  // sound's own duration, so nothing stale ever bursts out later.
  if (context.state !== "running") {
    try {
      void context.resume().catch(() => {});
    } catch {
      // Some browsers throw synchronously when audio is blocked.
    }
  }
  renderRecipe(context, recipe, options);
}
