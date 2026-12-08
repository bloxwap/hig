/**
 * Build replay audio from heroPath, matching live cue timing in main.ts. Offline rendering uses
 * cuelume recipes, whose random noise may differ between encodes.
 */

import { renderCue, type SoundName } from '../vendor/cuelume/src/index';

/** Keep payout spacing aligned with the live replay hook. */
const PAYOUT_MIN_INTERVAL_S = 0.22;

export type SoundEvent = { at: number; sound: SoundName };

/** The cue list for one replay, in seconds of media time. */
export function buildSoundTimeline(heroPath: readonly number[], fps: number): SoundEvent[] {
  const events: SoundEvent[] = [];
  if (heroPath.length < 2 || !Number.isFinite(fps) || fps <= 0) return events;
  const finalValue = heroPath[heroPath.length - 1];
  let lastPayoutAt = -Infinity;
  let sealed = false;
  for (let frame = 1; frame < heroPath.length; frame += 1) {
    const at = frame / fps;
    const previous = heroPath[frame - 1];
    const current = heroPath[frame];
    if (current > previous && at - lastPayoutAt >= PAYOUT_MIN_INTERVAL_S) {
      lastPayoutAt = at;
      events.push({ at, sound: 'payout' });
    }
    const landed = (current === finalValue && previous !== current) || frame === heroPath.length - 1;
    if (!sealed && landed) {
      sealed = true;
      events.push({ at, sound: finalValue >= 0 ? 'success' : 'loss' });
    }
  }
  return events;
}

/**
 * Render PCM for the requested duration. Return null for unavailable audio context, empty
 * events, nonpositive duration, or rendering failure.
 */
export async function renderSoundtrack(
  events: readonly SoundEvent[],
  durationSeconds: number,
  sampleRate = 48_000,
): Promise<AudioBuffer | null> {
  if (typeof OfflineAudioContext === 'undefined' || events.length === 0 || durationSeconds <= 0) return null;
  try {
    const length = Math.max(1, Math.ceil(durationSeconds * sampleRate));
    const context = new OfflineAudioContext(2, length, sampleRate);
    for (const event of events) renderCue(context, event.sound, { delay: event.at });
    return await context.startRendering();
  } catch (error) {
    console.warn('[video] soundtrack render failed; encoding silent', error);
    return null;
  }
}
