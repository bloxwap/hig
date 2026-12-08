/**
 * Cuelume — curated interaction sounds synthesized via the Web Audio API.
 * No audio files, no dependencies, one shared `AudioContext`.
 *
 * Declarative:
 *   import { bind } from "cuelume";
 *   bind(); // wires up all data-cuelume-* attributes
 *
 * Imperative:
 *   import { play } from "cuelume";
 *   play("droplet");
 */

export type { SoundName } from "./sounds/recipes";
export { sounds } from "./sounds/recipes";
// VENDOR PATCH: also export `prime`, the `PlayOptions` type, and
// `renderCue` (offline scheduling onto a caller-supplied context).
export { play, prime, renderCue, setEnabled, type PlayOptions } from "./audio/engine";
export { bind } from "./interactions/bind";
