/**
 * Dedicated OffscreenCanvas Web Worker hosting `hig-gpu` (`wgpu` WebGPU primary, WebGL2 fallback)
 * with zero SharedArrayBuffer requirement (preserving `COOP: same-origin-allow-popups`).
 *
 * Phase 0 scaffold: accepts an OffscreenCanvas transfer, low-frequency state messages, and live
 * price ticks (or manages a browser WebSocket directly inside the worker).
 */

export type ViewportWorkerInMessage =
  | { type: 'init'; canvas: OffscreenCanvas; widthPx: number; heightPx: number; dpr: number; wasmUrl: string }
  | { type: 'resize'; widthPx: number; heightPx: number; dpr: number }
  | { type: 'pushPrice'; price: number; timestampMs: number; snap: boolean }
  | { type: 'resetCoin'; initialPrice: number; timestampMs: number }
  | { type: 'setPaused'; paused: boolean }
  | {
      type: 'setPosition';
      active: boolean;
      isShort: boolean;
      breakEvenPx: number;
      pnlUsd: number;
      returnRatio: number;
      capsuleMode: number;
    }
  | { type: 'dispose' };

export type ViewportWorkerOutMessage =
  | { type: 'ready' }
  | { type: 'error'; message: string }
  | { type: 'targetCross'; targetId: number; direction: 'up' | 'down' };

export interface WasmViewportHandle {
  resize(widthPx: number, heightPx: number, dpr: number): void;
  pushPrice(price: number, timestampMs: number, snap: boolean): void;
  resetCoin(initialPrice: number, timestampMs: number): void;
  setPosition(
    active: boolean,
    isShort: boolean,
    breakEvenPx: number,
    pnlUsd: number,
    returnRatio: number,
    capsuleMode: number,
  ): void;
  renderFrame(frameTimeMs: number): Int32Array;
  free(): void;
}
