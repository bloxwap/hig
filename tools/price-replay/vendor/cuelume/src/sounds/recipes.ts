/**
 * The sound palette — layer/recipe types plus the nineteen built-in recipes.
 * Each sound has its own distinct shape — a chime, an arpeggio, a pitch
 * glide, a warm pad, a breath — rather than being a volume/EQ tweak on
 * the same click. Add a new one here without touching any audio graph code.
 */

type BaseLayer = {
  /** Seconds after the trigger that this layer starts. */
  offset?: number;
  /** Stereo position from -1 (left) to 1 (right). Defaults to center. */
  pan?: number;
  /** Fade-in time, in seconds. */
  attack: number;
  /** Fade-out time, in seconds, starting right after the attack. */
  decay: number;
  /** Peak volume reached at the end of the attack. */
  peak: number;
};

/** A single note — the building block for chimes, arpeggios, and pads. */
export type ToneLayer = BaseLayer & {
  kind: "tone";
  waveform: OscillatorType;
  frequency: number;
  /** Detune in cents, for a gentle chorus/beating effect between layers. */
  detune?: number;
  /** If set, the pitch glides smoothly from `frequency` to this value. */
  glideTo?: number;
  /** How long the glide takes, in seconds. Defaults to attack + decay. */
  glideTime?: number;
};

/** A soft filtered noise bed — used for breathy, textural layers. */
export type NoiseLayer = BaseLayer & {
  kind: "noise";
  filterType: BiquadFilterType;
  filterFrequency: number;
  filterQ?: number;
};

export type SoundLayer = ToneLayer | NoiseLayer;

/** A soft, spacious echo tail applied to the whole sound — the "magic dust". */
export type Shimmer = {
  delay: number;
  feedback: number;
  wet: number;
  lowpass: number;
};

export type SoundRecipe = {
  /** Final output trim; may exceed 1 because individual layer peaks are intentionally small. */
  masterGain: number;
  layers: SoundLayer[];
  shimmer?: Shimmer;
};

export const RECIPES = {
  /** A soft two-note ascending bell, like an iOS/macOS confirmation tink. */
  chime: {
    masterGain: 1.75,
    layers: [
      { kind: "tone", waveform: "sine", frequency: 1046.5, attack: 0.006, decay: 0.22, peak: 0.09 },
      { kind: "tone", waveform: "sine", frequency: 1568, offset: 0.09, attack: 0.006, decay: 0.26, peak: 0.08 },
    ],
    shimmer: { delay: 0.12, feedback: 0.25, wet: 0.18, lowpass: 4000 },
  },
  /** A quick ascending twinkle of four notes — bright and playful. */
  sparkle: {
    masterGain: 2.9,
    layers: [
      { kind: "tone", waveform: "sine", frequency: 1760, offset: 0, attack: 0.003, decay: 0.09, peak: 0.045 },
      { kind: "tone", waveform: "sine", frequency: 2217, offset: 0.045, attack: 0.003, decay: 0.09, peak: 0.04 },
      { kind: "tone", waveform: "sine", frequency: 2637, offset: 0.09, attack: 0.003, decay: 0.1, peak: 0.038 },
      { kind: "tone", waveform: "sine", frequency: 3520, offset: 0.135, attack: 0.003, decay: 0.12, peak: 0.032 },
    ],
    shimmer: { delay: 0.07, feedback: 0.35, wet: 0.22, lowpass: 6000 },
  },
  /** A single note gliding smoothly downward, like a drop of water. */
  droplet: {
    masterGain: 1.85,
    layers: [
      { kind: "tone", waveform: "sine", frequency: 1200, glideTo: 550, glideTime: 0.14, attack: 0.004, decay: 0.2, peak: 0.075 },
    ],
    shimmer: { delay: 0.09, feedback: 0.2, wet: 0.15, lowpass: 3000 },
  },
  /** A warm, slow-swelling pad from two gently detuned sines. */
  bloom: {
    masterGain: 1.3,
    layers: [
      { kind: "tone", waveform: "sine", frequency: 528, attack: 0.06, decay: 0.32, peak: 0.06 },
      { kind: "tone", waveform: "sine", frequency: 528, detune: 12, attack: 0.06, decay: 0.34, peak: 0.05 },
    ],
    shimmer: { delay: 0.15, feedback: 0.2, wet: 0.12, lowpass: 2500 },
  },
  /** The quietest option — a breathy, textureless swell for dense lists. */
  whisper: {
    masterGain: 3.75,
    layers: [
      { kind: "noise", filterType: "lowpass", filterFrequency: 1200, filterQ: 0.7, attack: 0.04, decay: 0.16, peak: 0.05 },
    ],
  },
  /** A focused, bandpass-filtered tick with a bright sine ping on top — crisp and instant. */
  tick: {
    masterGain: 2.5,
    layers: [
      { kind: "noise", filterType: "bandpass", filterFrequency: 5400, filterQ: 1.8, attack: 0.001, decay: 0.018, peak: 0.14 },
      { kind: "tone", waveform: "sine", frequency: 2600, attack: 0.001, decay: 0.012, peak: 0.018 },
    ],
  },
  /** A dull, muted knock — the "down" half of a press/release pair, like a key bottoming out. */
  press: {
    masterGain: 3.2,
    layers: [
      { kind: "noise", filterType: "bandpass", filterFrequency: 1700, filterQ: 1.4, attack: 0.001, decay: 0.02, peak: 0.13 },
    ],
  },
  /** A brighter, springier tick — the "up" half of a press/release pair, like a key returning. */
  release: {
    masterGain: 2.75,
    layers: [
      { kind: "noise", filterType: "bandpass", filterFrequency: 4600, filterQ: 1.8, attack: 0.001, decay: 0.016, peak: 0.12 },
      { kind: "tone", waveform: "sine", frequency: 3200, offset: 0.006, attack: 0.001, decay: 0.05, peak: 0.02 },
    ],
  },
  /** A two-part click-clack, like a mechanical switch flipping between states. */
  toggle: {
    masterGain: 3.3,
    layers: [
      { kind: "noise", filterType: "bandpass", filterFrequency: 2200, filterQ: 1.6, attack: 0.001, decay: 0.016, peak: 0.12 },
      { kind: "noise", filterType: "bandpass", filterFrequency: 3800, filterQ: 1.6, offset: 0.024, attack: 0.001, decay: 0.02, peak: 0.1 },
    ],
  },
  /** A short, warm three-note ascending confirmation — "done", not a fanfare. */
  success: {
    masterGain: 2.4,
    layers: [
      { kind: "tone", waveform: "sine", frequency: 880, attack: 0.004, decay: 0.09, peak: 0.06 },
      { kind: "tone", waveform: "sine", frequency: 1108.73, offset: 0.06, attack: 0.004, decay: 0.1, peak: 0.06 },
      { kind: "tone", waveform: "sine", frequency: 1318.51, offset: 0.12, attack: 0.004, decay: 0.18, peak: 0.07 },
    ],
    shimmer: { delay: 0.1, feedback: 0.22, wet: 0.16, lowpass: 4500 },
  },
  /** A muted knock followed by two descending tones — a calm, recoverable refusal. */
  error: {
    masterGain: 4.1,
    layers: [
      { kind: "noise", filterType: "bandpass", filterFrequency: 850, filterQ: 1.1, attack: 0.001, decay: 0.035, peak: 0.13 },
      { kind: "tone", waveform: "triangle", frequency: 440, offset: 0.025, attack: 0.004, decay: 0.09, peak: 0.045 },
      { kind: "tone", waveform: "triangle", frequency: 349.23, offset: 0.1, attack: 0.004, decay: 0.14, peak: 0.04 },
    ],
  },
  /** A papery filtered flick with a tiny glass tick — for pages, galleries, and carousels. */
  page: {
    masterGain: 2.4,
    layers: [
      { kind: "noise", filterType: "lowpass", filterFrequency: 1800, filterQ: 0.7, attack: 0.006, decay: 0.08, peak: 0.11 },
      { kind: "noise", filterType: "bandpass", filterFrequency: 4200, filterQ: 1.2, offset: 0.04, attack: 0.004, decay: 0.065, peak: 0.08 },
      { kind: "tone", waveform: "sine", frequency: 2400, offset: 0.075, attack: 0.002, decay: 0.045, peak: 0.02 },
    ],
  },
  /** A brief unresolved lift — signals that user-initiated work has started. */
  loading: {
    masterGain: 2.1,
    layers: [
      { kind: "noise", filterType: "lowpass", filterFrequency: 1400, filterQ: 0.6, attack: 0.035, decay: 0.14, peak: 0.035 },
      { kind: "tone", waveform: "sine", frequency: 420, glideTo: 630, glideTime: 0.18, attack: 0.025, decay: 0.18, peak: 0.05 },
    ],
    shimmer: { delay: 0.11, feedback: 0.18, wet: 0.12, lowpass: 2800 },
  },
  /** A precise focus tick opening into a soft harmonic bloom — content is ready. */
  ready: {
    masterGain: 2.6,
    layers: [
      { kind: "noise", filterType: "bandpass", filterFrequency: 3200, filterQ: 1.7, attack: 0.001, decay: 0.018, peak: 0.1 },
      { kind: "tone", waveform: "sine", frequency: 659.25, offset: 0.025, attack: 0.012, decay: 0.2, peak: 0.05 },
      { kind: "tone", waveform: "sine", frequency: 987.77, offset: 0.025, attack: 0.012, decay: 0.22, peak: 0.035 },
    ],
    shimmer: { delay: 0.13, feedback: 0.2, wet: 0.13, lowpass: 3600 },
  },
  /**
   * A deep two-stage reward: a fast rising coin body followed by a stronger
   * octave strike. Centered sine tails carry the pitch while short, panned
   * metallic bursts and a wide low modal bloom recreate the stereo depth
   * of the fx/payout.mp3 reference without shipping an audio file.
   */
  payout: {
    masterGain: 0.68,
    layers: [
      // The near-pure, centered D6/D7 bodies measured from the reference.
      { kind: "tone", waveform: "sine", frequency: 1168.75, attack: 0.008, decay: 1.15, peak: 0.1 },
      { kind: "tone", waveform: "sine", frequency: 2337.5, offset: 0.125, attack: 0.004, decay: 0.575, peak: 0.49 },

      // Wide rising metal on the first hit; the 0.85ms offset supplies Haas depth.
      { kind: "tone", waveform: "sawtooth", frequency: 580, glideTo: 1168.75, glideTime: 0.018, pan: -0.82, attack: 0.001, decay: 0.055, peak: 0.14 },
      { kind: "tone", waveform: "sawtooth", frequency: 580, glideTo: 1168.75, glideTime: 0.018, offset: 0.00085, pan: 0.82, attack: 0.001, decay: 0.055, peak: 0.12 },
      { kind: "tone", waveform: "sawtooth", frequency: 1160, glideTo: 2337.5, glideTime: 0.009, offset: 0.125, pan: -0.24, attack: 0.0005, decay: 0.0275, peak: 0.4 },

      // Short bell partials and air at the measured resonant frequencies.
      { kind: "tone", waveform: "sine", frequency: 6240, pan: 0.3, attack: 0.001, decay: 0.065, peak: 0.025 },
      { kind: "tone", waveform: "sine", frequency: 15082, pan: -0.42, attack: 0.001, decay: 0.065, peak: 0.004 },
      { kind: "tone", waveform: "sine", frequency: 12480, offset: 0.125, pan: -0.26, attack: 0.0005, decay: 0.0325, peak: 0.055 },
      { kind: "tone", waveform: "sine", frequency: 17836, offset: 0.125, pan: 0.38, attack: 0.0005, decay: 0.032, peak: 0.01 },
      { kind: "noise", filterType: "bandpass", filterFrequency: 3205, filterQ: 0.9, pan: 0.78, attack: 0.001, decay: 0.05, peak: 0.22 },
      { kind: "noise", filterType: "highpass", filterFrequency: 5200, pan: -0.76, attack: 0.001, decay: 0.035, peak: 0.12 },
      { kind: "noise", filterType: "bandpass", filterFrequency: 6410, filterQ: 1.1, offset: 0.125, pan: -0.55, attack: 0.0005, decay: 0.032, peak: 0.18 },
      { kind: "noise", filterType: "highpass", filterFrequency: 10400, offset: 0.125, pan: 0.68, attack: 0.0005, decay: 0.018, peak: 0.2 },

      // Three uneven, spatially separated room modes form the physical low tail.
      { kind: "tone", waveform: "sine", frequency: 25, pan: 0.62, attack: 0.07, decay: 0.55, peak: 0.027 },
      { kind: "tone", waveform: "sine", frequency: 50, offset: 0.125, pan: -0.68, attack: 0.035, decay: 0.275, peak: 0.09 },
      { kind: "tone", waveform: "sine", frequency: 69, offset: 0.125, pan: 0.52, attack: 0.02, decay: 0.28, peak: 0.025 },
    ],
  },
  /**
   * A wide, inharmonic metal credit reconstructed from fx/deposit.mp3.
   * Independent left/right noise resonators create its nearly decorrelated
   * stereo field; quiet glides and mid modes add depth without making it tonal.
   */
  deposit: {
    masterGain: 0.63,
    layers: [
      // Staggered air/metal attacks form the two measured envelope crests.
      { kind: "noise", filterType: "highpass", filterFrequency: 5200, pan: -0.78, attack: 0.014, decay: 0.11, peak: 0.28 },
      { kind: "noise", filterType: "highpass", filterFrequency: 6000, offset: 0.012, pan: 0.8, attack: 0.014, decay: 0.12, peak: 0.34 },

      // The dominant 9.1 kHz stereo mode.
      { kind: "noise", filterType: "bandpass", filterFrequency: 9100, filterQ: 4.2, pan: -0.38, attack: 0.014, decay: 0.3, peak: 0.18 },
      { kind: "noise", filterType: "bandpass", filterFrequency: 9115, filterQ: 4.8, offset: 0.0012, pan: 0.68, attack: 0.016, decay: 0.34, peak: 0.24 },

      // Lower metal body and the long, bright upper tail.
      { kind: "noise", filterType: "bandpass", filterFrequency: 6460, filterQ: 3.5, pan: -0.64, attack: 0.016, decay: 0.22, peak: 0.12 },
      { kind: "noise", filterType: "bandpass", filterFrequency: 6507, filterQ: 3.8, offset: 0.0018, pan: 0.52, attack: 0.018, decay: 0.23, peak: 0.14 },
      { kind: "noise", filterType: "bandpass", filterFrequency: 12700, filterQ: 3.5, pan: 0.25, attack: 0.012, decay: 0.11, peak: 0.14 },
      { kind: "noise", filterType: "bandpass", filterFrequency: 14420, filterQ: 4, pan: -0.72, attack: 0.014, decay: 0.34, peak: 0.14 },
      { kind: "noise", filterType: "bandpass", filterFrequency: 14870, filterQ: 3.5, offset: 0.012, pan: 0.74, attack: 0.014, decay: 0.39, peak: 0.16 },

      // Subtle downward motion prevents the resonant noise from feeling static.
      { kind: "tone", waveform: "sine", frequency: 12850, glideTo: 9112, glideTime: 0.018, pan: 0.2, attack: 0.012, decay: 0.09, peak: 0.025 },
      { kind: "tone", waveform: "sine", frequency: 15050, glideTo: 14420, glideTime: 0.025, offset: 0.01, pan: -0.18, attack: 0.014, decay: 0.16, peak: 0.015 },

      // Quiet physical modes are felt underneath, never heard as a chord.
      { kind: "noise", filterType: "bandpass", filterFrequency: 2600, filterQ: 1.8, pan: -0.1, attack: 0.015, decay: 0.14, peak: 0.04 },
      { kind: "tone", waveform: "sine", frequency: 257, pan: -0.45, attack: 0.016, decay: 0.13, peak: 0.005 },
      { kind: "tone", waveform: "sine", frequency: 437, pan: 0.38, attack: 0.018, decay: 0.11, peak: 0.004 },
    ],
  },
  /**
   * A compact nonlinear synth snap reconstructed from fx/pluck.mp3. A quiet
   * pre-touch gives way to a centered one-octave pitch drop and odd-rich upper
   * modes rather than the sustained harmonic comb of a physical string.
   */
  pluck: {
    masterGain: 0.62,
    layers: [
      // A nearly subliminal pre-touch before the authored 11ms strike.
      { kind: "noise", filterType: "bandpass", filterFrequency: 1500, filterQ: 1.1, pan: -0.12, attack: 0.0095, decay: 0.002, peak: 0.012 },

      // Phase-fitted C5→C4 drop plus its strongest third and fifth partials.
      { kind: "tone", waveform: "square", frequency: 523.25, glideTo: 261.63, glideTime: 0.0082, offset: 0.011, pan: -0.04, attack: 0.0012, decay: 0.017, peak: 0.46 },
      { kind: "tone", waveform: "sine", frequency: 1569.75, glideTo: 784.88, glideTime: 0.0082, offset: 0.011, pan: -0.1, attack: 0.0007, decay: 0.006, peak: 0.28 },
      { kind: "tone", waveform: "sine", frequency: 2616.25, glideTo: 1308.15, glideTime: 0.0082, offset: 0.011, pan: -0.08, attack: 0.0006, decay: 0.005, peak: 0.16 },

      // Short impact resonators preserve the crisp 5.35kHz edge and air.
      { kind: "noise", filterType: "bandpass", filterFrequency: 5350, filterQ: 3.2, offset: 0.011, pan: -0.18, attack: 0.0005, decay: 0.006, peak: 0.2 },
      { kind: "noise", filterType: "bandpass", filterFrequency: 9000, filterQ: 1.1, offset: 0.0105, pan: -0.32, attack: 0.0004, decay: 0.004, peak: 0.1 },
      { kind: "noise", filterType: "highpass", filterFrequency: 12000, offset: 0.0105, pan: -0.46, attack: 0.0003, decay: 0.003, peak: 0.035 },
      { kind: "noise", filterType: "bandpass", filterFrequency: 1750, filterQ: 1, offset: 0.012, pan: 0.08, attack: 0.0005, decay: 0.012, peak: 0.08 },
    ],
  },
  /**
   * A compact physical alert reconstructed from fx/notification.mp3. A soft
   * pre-touch opens into one broadband strike; independently panned bell modes
   * preserve the reference's asymmetric stereo image and half-second decay.
   */
  notification: {
    masterGain: 0.62,
    layers: [
      // Preserve the authored 11ms stereo precursor while excluding the MP3's
      // separate 11ms codec lead from runtime playback.
      { kind: "noise", filterType: "bandpass", filterFrequency: 2300, filterQ: 1.1, pan: -0.75, attack: 0.0105, decay: 0.006, peak: 0.07 },
      { kind: "noise", filterType: "bandpass", filterFrequency: 5500, filterQ: 1.4, pan: 0.75, attack: 0.0108, decay: 0.006, peak: 0.055 },

      // A centered deterministic crack recreates the highly correlated strike.
      { kind: "tone", waveform: "sawtooth", frequency: 440, glideTo: 880, glideTime: 0.0012, offset: 0.011, attack: 0.00035, decay: 0.006, peak: 0.62 },
      { kind: "tone", waveform: "sine", frequency: 880, offset: 0.011, attack: 0.00045, decay: 0.055, peak: 0.24 },
      { kind: "noise", filterType: "bandpass", filterFrequency: 1900, filterQ: 1, offset: 0.011, attack: 0.00035, decay: 0.011, peak: 0.11 },
      { kind: "noise", filterType: "highpass", filterFrequency: 7000, offset: 0.011, attack: 0.0003, decay: 0.007, peak: 0.055 },

      // Detuned left/right fundamentals create the measured beating and long tail.
      { kind: "tone", waveform: "sine", frequency: 873, offset: 0.011, pan: -0.58, attack: 0.0007, decay: 0.78, peak: 0.085 },
      { kind: "tone", waveform: "sine", frequency: 885, offset: 0.0116, pan: 0.58, attack: 0.0007, decay: 0.8, peak: 0.085 },
      { kind: "tone", waveform: "sine", frequency: 1184, offset: 0.0115, pan: 0.32, attack: 0.0007, decay: 0.42, peak: 0.014 },

      // Split upper modes preserve the asymmetric metallic stereo image.
      { kind: "tone", waveform: "sine", frequency: 3485, offset: 0.011, pan: -0.6, attack: 0.0005, decay: 0.19, peak: 0.075 },
      { kind: "tone", waveform: "sine", frequency: 3575, offset: 0.01135, pan: 0.62, attack: 0.0005, decay: 0.2, peak: 0.08 },
      { kind: "tone", waveform: "sine", frequency: 6764, offset: 0.011, pan: 0.72, attack: 0.0004, decay: 0.23, peak: 0.022 },
      { kind: "tone", waveform: "sine", frequency: 8853, offset: 0.011, pan: -0.65, attack: 0.00035, decay: 0.11, peak: 0.008 },
      { kind: "tone", waveform: "sine", frequency: 11287, offset: 0.0114, pan: 0.7, attack: 0.00035, decay: 0.17, peak: 0.009 },
    ],
  },
  /**
   * A heavy two-stage fall reconstructed from fx/loss.mp3. Centered low glides
   * carry the weight while short, panned air bursts preserve the reference's
   * stereo attacks without widening its nearly mono bass tail.
   */
  loss: {
    masterGain: 0.54,
    layers: [
      // The first fall resolves into a low 52Hz body and a short 200Hz buzz.
      { kind: "tone", waveform: "sine", frequency: 260, glideTo: 52, glideTime: 0.06, attack: 0.0105, decay: 0.18, peak: 0.48 },
      { kind: "tone", waveform: "sawtooth", frequency: 800, glideTo: 200, glideTime: 0.03, attack: 0.0105, decay: 0.085, peak: 0.17 },
      { kind: "tone", waveform: "sine", frequency: 200, attack: 0.0105, decay: 0.115, peak: 0.06 },
      { kind: "noise", filterType: "bandpass", filterFrequency: 3200, filterQ: 1, pan: -0.58, attack: 0.01, decay: 0.026, peak: 0.055 },
      { kind: "noise", filterType: "highpass", filterFrequency: 7600, pan: 0.58, attack: 0.011, decay: 0.022, peak: 0.04 },

      // The stronger second fall arrives exactly 125ms later and adds a 147Hz body.
      { kind: "tone", waveform: "sine", frequency: 400, glideTo: 52, glideTime: 0.07, offset: 0.125, attack: 0.0105, decay: 0.34, peak: 0.68 },
      { kind: "tone", waveform: "sawtooth", frequency: 600, glideTo: 147, glideTime: 0.035, offset: 0.125, attack: 0.0105, decay: 0.13, peak: 0.22 },
      { kind: "tone", waveform: "sine", frequency: 147, offset: 0.125, attack: 0.0105, decay: 0.17, peak: 0.08 },
      { kind: "noise", filterType: "bandpass", filterFrequency: 2700, filterQ: 1, offset: 0.125, pan: -0.68, attack: 0.0105, decay: 0.05, peak: 0.09 },
      { kind: "noise", filterType: "bandpass", filterFrequency: 6700, filterQ: 1.2, offset: 0.1265, pan: 0.7, attack: 0.0105, decay: 0.045, peak: 0.07 },
      { kind: "noise", filterType: "highpass", filterFrequency: 10500, offset: 0.125, pan: -0.42, attack: 0.01, decay: 0.028, peak: 0.035 },
    ],
  },
} as const satisfies Record<string, SoundRecipe>;

export type SoundName = keyof typeof RECIPES;

export function isSoundName(value: unknown): value is SoundName {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(RECIPES, value);
}

/** All available sound names, derived from the recipe palette. */
export const sounds = Object.keys(RECIPES) as readonly SoundName[];
