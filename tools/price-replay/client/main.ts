/**
 * Browser share-page entrypoint. Keep worker src imports out of this DOM-typed bundle.
 * SharedTrade and SHARE_PATH_PATTERN mirror worker definitions; worker-side validation remains
 * authoritative.
 */

import { play, prime } from '../vendor/cuelume/src/index';
import { installEncodeBridge } from './encode-bridge';
import { encodeMp4, isMp4EncoderSupported } from './encoder';
import { fetchReplay, type ReplayData } from './replay-data';
import { buildScene, paintFrame, type Scene, type SceneAssets } from './painter';
import { buildSoundTimeline, renderSoundtrack } from './soundtrack';

const SHARE_PATH_PATTERN = /^\/t\/([A-Za-z0-9_-]{1,512}(?:\.[A-Za-z0-9_-]{1,128})?)$/;

/** Load the shared wordmark font before preview/encoding; fall back to system fonts on failure. */
async function loadBrandFont(): Promise<void> {
  try {
    const face = new FontFace('Space Grotesk', "url('/fonts/SpaceGrotesk-Bold.ttf')", { weight: '700' });
    document.fonts.add(await face.load());
  } catch (error) {
    console.warn('[video] brand font unavailable, using the system stack', error);
  }
}

/**
 * Load the icon through the same-origin proxy to avoid canvas taint. Return null on failure;
 * retain its blob URL for later encoding.
 */
async function loadAssetIcon(coin: string): Promise<HTMLImageElement | null> {
  try {
    const res = await fetch(`/api/icon/${encodeURIComponent(coin)}`);
    if (!res.ok) return null;
    const blob = await res.blob();
    const img = new Image();
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('icon decode failed'));
      img.src = URL.createObjectURL(blob);
    });
    return img;
  } catch (error) {
    console.warn('[video] asset icon unavailable, pill stays text-only', error);
    return null;
  }
}

/** Limit live payout sounds to avoid backing up the audio thread. */
const PAYOUT_MIN_INTERVAL_MS = 220;

/**
 * Play rate-limited payout sounds on upward hero moves and one final win/loss cue. Saved MP4
 * audio is generated separately by soundtrack.ts.
 */
function replaySoundHook(heroPath: readonly number[]): (frame: number) => void {
  const finalValue = heroPath[heroPath.length - 1];
  let lastFrame = -1;
  let lastPayoutAt = 0;
  let sealed = false;
  return (frame) => {
    if (frame <= lastFrame) return;
    const previous = heroPath[Math.max(lastFrame, 0)];
    const current = heroPath[Math.min(frame, heroPath.length - 1)];
    lastFrame = frame;
    const now = performance.now();
    if (current > previous && now - lastPayoutAt >= PAYOUT_MIN_INTERVAL_MS) {
      lastPayoutAt = now;
      try {
        play('payout', { gain: 1 });
      } catch {
        // Keep rendering if sound playback fails.
      }
    }
    const landed = (current === finalValue && previous !== current) || frame >= heroPath.length - 1;
    if (!sealed && landed) {
      sealed = true;
      try {
        play(finalValue >= 0 ? 'success' : 'loss');
      } catch {
      }
    }
  };
}

/** Try to unlock cuelume’s AudioContext on the first pointer, keyboard or touch gesture. */
function primeAudio(): void {
  const unlock = (): void => {
    try {
      prime();
    } catch {
      // Audio setup is best-effort.
    }
    window.removeEventListener('pointerdown', unlock);
    window.removeEventListener('keydown', unlock);
    window.removeEventListener('touchstart', unlock);
  };
  window.addEventListener('pointerdown', unlock, { once: true });
  window.addEventListener('keydown', unlock, { once: true });
  window.addEventListener('touchstart', unlock, { once: true });
}

function readTradeId(pathname: string): string | null {
  const match = pathname.match(SHARE_PATH_PATTERN);
  return match ? match[1] : null;
}

type StopPreview = () => void;

/** Play the scene once, wall-clock paced, holding the last frame. Reduced motion jumps straight to the final frame. */
function startPreview(
  ctx: CanvasRenderingContext2D,
  scene: Scene,
  reducedMotion: MediaQueryList,
  onFrame?: (frame: number) => void,
): StopPreview {
  if (reducedMotion.matches) {
    // Skip the soundtrack callback with reduced motion.
    paintFrame(ctx, scene, scene.plan.totalFrames - 1);
    return () => {};
  }
  let raf = 0;
  let startTs: number | null = null;
  const lastFrame = scene.plan.totalFrames - 1;
  const step = (now: number): void => {
    if (startTs === null) startTs = now;
    const frame = Math.min(Math.floor(((now - startTs) / 1000) * scene.plan.fps), lastFrame);
    paintFrame(ctx, scene, frame);
    onFrame?.(frame);
    if (frame < lastFrame) raf = requestAnimationFrame(step);
  };
  raf = requestAnimationFrame(step);
  return () => cancelAnimationFrame(raf);
}

/** Normalize coin names for filenames. */
function fileSlug(coin: string): string {
  return coin.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'trade';
}

/**
 * Encode a separate 1080×1920 scene for Save MP4 and the bridge; null soundtrack produces
 * silent video.
 */
async function encodeReplayMp4(
  data: ReplayData,
  assets: SceneAssets,
  onProgress: (encodedFrames: number, totalFrames: number) => void,
): Promise<Blob> {
  const encodeScene = buildScene(data, { width: 1080, height: 1920 }, assets);
  const soundtrack = await renderSoundtrack(
    buildSoundTimeline(encodeScene.heroPath, data.plan.fps),
    data.plan.totalFrames / Math.max(1, data.plan.fps),
  );
  return encodeMp4({
    width: 1080,
    height: 1920,
    fps: data.plan.fps,
    totalFrames: data.plan.totalFrames,
    audio: soundtrack ?? undefined,
    paintFrame: (frameCtx, frame) => paintFrame(frameCtx, encodeScene, frame),
    onProgress,
  });
}

/** Encode and download MP4 with status feedback; restore the button after success or failure. */
async function saveReplay(data: ReplayData, assets: SceneAssets, button: HTMLButtonElement, status: HTMLElement): Promise<void> {
  button.disabled = true;
  status.textContent = 'Preparing encoder…';
  try {
    const blob = await encodeReplayMp4(data, assets, (encodedFrames, totalFrames) => {
      const pct = totalFrames > 0 ? Math.floor((encodedFrames / totalFrames) * 100) : 0;
      status.textContent = `Encoding ${pct}%…`;
    });
    status.textContent = '';
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `bloxwap-${fileSlug(data.trade.coin)}-replay.mp4`;
    anchor.click();
    // Delay object-URL revocation so the download can consume it.
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  } catch (error) {
    console.error('[video] MP4 encode failed', error);
    status.textContent = "This browser couldn't encode the MP4.";
  } finally {
    button.disabled = false;
  }
}

async function start(): Promise<void> {
  const body = document.body;

  // Install the bridge before loading so early encode requests receive an unavailable response.
  let encodeSource: { data: ReplayData; assets: SceneAssets } | null = null;
  installEncodeBridge(() => {
    if (!encodeSource) return null;
    const { data, assets } = encodeSource;
    return async (onProgress) => {
      const blob = await encodeReplayMp4(data, assets, (encoded, total) => {
        onProgress(total > 0 ? Math.floor((encoded / total) * 100) : 0);
      });
      return blob.arrayBuffer();
    };
  });

  // Expose a render-query hook for headless /api/mp4 requests. Return base64 through CDP;
  // encoder.ts handles AAC fallback.
  if (new URLSearchParams(window.location.search).has('render')) {
    (window as { __bloxwapRenderMp4?: () => Promise<string> }).__bloxwapRenderMp4 = async () => {
      for (let waited = 0; !encodeSource && waited < 60_000; waited += 100) {
        // Fail promptly when boot has already reported an error.
        if (document.body.dataset.state === 'error') {
          throw new Error('replay boot failed: ' + (document.body.dataset.errorReason ?? 'unknown'));
        }
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      if (!encodeSource) throw new Error('replay never became encodable');
      const { data, assets } = encodeSource;
      const blob = await encodeReplayMp4(data, assets, () => undefined);
      const bytes = new Uint8Array(await blob.arrayBuffer());
      let binary = '';
      const CHUNK = 0x8000;
      for (let i = 0; i < bytes.length; i += CHUNK) {
        binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
      }
      return btoa(binary);
    };
  }

  const tradeId = readTradeId(window.location.pathname) ?? body.dataset.tradeId ?? null;
  if (!tradeId) {
    console.warn('[video] no trade id on this page; leaving the shell as-is');
    return;
  }

  // Start font loading alongside the replay request.
  primeAudio();
  const fontReady = loadBrandFont();

  let data: ReplayData;
  try {
    data = await fetchReplay(tradeId);
  } catch (error) {
    console.error('[video] replay could not be loaded', error);
    // The error copy lives in the shell markup; the reason rides along for the server-render hook.
    body.dataset.errorReason = error instanceof Error ? error.message : String(error);
    body.dataset.state = 'error';
    return;
  }

  const frameBox = document.getElementById('frame');
  if (!frameBox) {
    console.error('[video] #frame is missing from the shell');
    body.dataset.errorReason = '#frame missing';
    body.dataset.state = 'error';
    return;
  }

  // Size the canvas to the padding box at device-pixel resolution.
  const dpr = window.devicePixelRatio || 1;
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(frameBox.clientWidth * dpr));
  canvas.height = Math.max(1, Math.round(frameBox.clientHeight * dpr));
  frameBox.replaceChildren(canvas);

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    console.error('[video] no 2D context');
    body.dataset.errorReason = 'no 2d context';
    body.dataset.state = 'error';
    return;
  }

  // Overlap icon loading with the remaining font wait.
  const iconReady = loadAssetIcon(data.trade.coin);
  await fontReady;
  const assets: SceneAssets = { pillIcon: await iconReady };
  encodeSource = { data, assets };
  const scene = buildScene(data, { width: canvas.width, height: canvas.height }, assets);
  body.dataset.state = 'ready';

  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  // Reset payout/seal state for each replay.
  let stop = startPreview(ctx, scene, reducedMotion, replaySoundHook(scene.heroPath));
  const replay = (): void => {
    stop();
    stop = startPreview(ctx, scene, reducedMotion, replaySoundHook(scene.heroPath));
  };

  // Use listeners under the self-only script CSP.
  const replayButton = document.getElementById('replay');
  if (replayButton instanceof HTMLButtonElement) {
    replayButton.addEventListener('click', replay);
  }

  const saveButton = document.getElementById('save-mp4');
  const encodeStatus = document.getElementById('encode-status');
  if (saveButton instanceof HTMLButtonElement && encodeStatus) {
    // Reveal Save only after the capability probe succeeds.
    const supported = await isMp4EncoderSupported();
    if (supported) {
      saveButton.hidden = false;
      saveButton.addEventListener('click', () => {
        void saveReplay(data, assets, saveButton, encodeStatus);
      });
    }
  }
}

void start();

export {};
