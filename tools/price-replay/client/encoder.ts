/**
 * Paint index-based frames, encode H.264 with WebCodecs and mux MP4 with Mediabunny. Callers
 * supply a deterministic painter; timestamps derive from frame index.
 */

import {
  AudioBufferSource,
  BufferTarget,
  canEncodeAudio,
  EncodedPacket,
  EncodedVideoPacketSource,
  Mp4OutputFormat,
  Output,
} from 'mediabunny';

/** 2D context of the caller's canvas; on-screen for the preview, OffscreenCanvas for the encoder. */
export type FrameContext = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

/** Paint one whole frame. `frame` is an integer in [0, totalFrames). */
export type PaintFrame = (ctx: FrameContext, frame: number) => void;

/** Progress after each frame is submitted to the encoder; encoding may still be queued. */
export type EncodeProgress = (encodedFrames: number, totalFrames: number) => void;

export type EncodeArgs = {
  /** Output pixel dimensions. */
  width: number;
  height: number;
  fps: number;
  totalFrames: number;
  paintFrame: PaintFrame;
  /** Pre-rendered soundtrack PCM (client/soundtrack.ts); muxed as AAC-LC, or omitted when no AAC encoder exists. */
  audio?: AudioBuffer;
  onProgress?: EncodeProgress;
  /**
   * Check abort before each frame and race it against audio submission/finalization;
   * cancellation is not immediate during every wait.
   */
  signal?: AbortSignal;
};

/** Preferred AVC profiles/levels for the shipped portrait resolution, in probe order. */
export const AVC_CODEC_CANDIDATES = [
  'avc1.640034', // High @ L5.2
  'avc1.640033', // High @ L5.1
  'avc1.640032', // High @ L5.0
  'avc1.4d0034', // Main @ L5.2
  'avc1.42003e', // Baseline @ L6.2
] as const;

/** Dimensions and frame rate used by the capability probe. */
const PROBE_WIDTH = 1080;
const PROBE_HEIGHT = 1920;
const PROBE_FPS = 30;

/** Baseline target bitrate, scaled by resolution and frame rate. */
const PROBE_BITRATE = 10_000_000;

/** Pause after the encoder queue exceeds this threshold. */
const MAX_ENCODE_QUEUE = 8;

/** Cache probe promises by dimensions and frame rate. */
const configCache = new Map<string, Promise<VideoEncoderConfig | null>>();

/**
 * Return the first supported config; use length-prefixed AVC chunks for MP4. Probe rejection
 * skips that candidate.
 */
function resolveAvcConfig(width: number, height: number, fps: number): Promise<VideoEncoderConfig | null> {
  const key = `${width}x${height}@${fps}`;
  const cached = configCache.get(key);
  if (cached) return cached;

  const resolved = (async (): Promise<VideoEncoderConfig | null> => {
    if (typeof VideoEncoder === 'undefined' || typeof VideoFrame === 'undefined') return null;
    // Bitrate scales with pixel count and frame rate from the 1080×1920@30 calibration.
    const bitrate = Math.round((PROBE_BITRATE * width * height * fps) / (PROBE_WIDTH * PROBE_HEIGHT * PROBE_FPS));
    for (const codec of AVC_CODEC_CANDIDATES) {
      const config: VideoEncoderConfig = {
        codec,
        width,
        height,
        bitrate,
        framerate: fps,
        avc: { format: 'avc' },
      };
      try {
        const support = await VideoEncoder.isConfigSupported(config);
        if (support.supported === true) return config;
      } catch {
        // Treat probe failure as unsupported and try the next candidate.
      }
    }
    return null;
  })();

  configCache.set(key, resolved);
  return resolved;
}

function nextDequeue(encoder: VideoEncoder): Promise<void> {
  return new Promise((resolve) => {
    encoder.addEventListener('dequeue', () => resolve(), { once: true });
  });
}

/** AAC-LC target bitrate for MP4 upload compatibility. */
const AUDIO_BITRATE = 128_000;

/** Reuse registration after success; allow retries after import/registration failure. */
let aacRegistration: Promise<void> | null = null;

function registerWasmAacEncoder(): Promise<void> {
  if (!aacRegistration) {
    aacRegistration = import('@mediabunny/aac-encoder').then(({ registerAacEncoder }) => {
      registerAacEncoder();
    });
    aacRegistration.catch(() => {
      aacRegistration = null;
    });
  }
  return aacRegistration;
}

/**
 * Try available AAC encoding, then register the WASM fallback. False omits audio;
 * capability-probe errors can propagate.
 */
async function ensureAacEncoder(buffer: AudioBuffer): Promise<boolean> {
  const options = {
    sampleRate: buffer.sampleRate,
    numberOfChannels: buffer.numberOfChannels,
    bitrate: AUDIO_BITRATE,
  };
  if (await canEncodeAudio('aac', options)) return true;
  try {
    await registerWasmAacEncoder();
  } catch (error) {
    console.warn('[video] WASM AAC encoder unavailable; encoding silent', error);
    return false;
  }
  return canEncodeAudio('aac', options);
}

/** Probe H.264 support at the shipped resolution and frame rate. */
export function isMp4EncoderSupported(): Promise<boolean> {
  return resolveAvcConfig(PROBE_WIDTH, PROBE_HEIGHT, PROBE_FPS).then((config) => config !== null);
}

/**
 * Encode frames into an MP4 Blob. Reject on setup, painting, encoding or muxing failures; close
 * submitted frames and clean up the encoder/output on loop failure.
 */
export async function encodeMp4(args: EncodeArgs): Promise<Blob> {
  const { width, height, fps, totalFrames } = args;

  const config = await resolveAvcConfig(width, height, fps);
  if (!config) {
    throw new Error(`encodeMp4: no H.264 encoder config accepted at ${width}x${height}@${fps}`);
  }

  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('encodeMp4: OffscreenCanvas gave no 2d context');

  // Check audio support before declaring a track.
  const withAudio = args.audio ? await ensureAacEncoder(args.audio) : false;

  const target = new BufferTarget();
  const output = new Output({
    format: new Mp4OutputFormat({ fastStart: 'in-memory' }),
    target,
  });
  const videoSource = new EncodedVideoPacketSource('avc');
  output.addVideoTrack(videoSource, { frameRate: fps });
  const audioSource = withAudio ? new AudioBufferSource({ codec: 'aac', bitrate: AUDIO_BITRATE }) : null;
  if (audioSource) output.addAudioTrack(audioSource);
  try {
    await output.start();
  } catch (error) {
    if (output.state === 'started') await output.cancel().catch(() => undefined);
    throw error;
  }

  // Race encoder failure against queue and flush waits so failure cannot leave them pending.
  // Mark the rejection handled if another operation fails first.
  let failEncode!: (reason: unknown) => void;
  const encoderFailure = new Promise<never>((_, reject) => {
    failEncode = reject;
  });
  encoderFailure.catch(() => {});

  // Race abort against audio submission and finalization.
  const aborted = new Promise<never>((_, reject) => {
    const signal = args.signal;
    if (!signal) return;
    if (signal.aborted) {
      reject(signal.reason);
      return;
    }
    signal.addEventListener('abort', () => reject(signal.reason), { once: true });
  });
  aborted.catch(() => {});

  // Serialize packet additions in decode order. Preserve muxChain rejection so a later
  // Promise.race cannot treat a failed add as success.
  let muxChain: Promise<void> = Promise.resolve();
  let encoder: VideoEncoder | null = null;
  try {
    encoder = new VideoEncoder({
      output: (chunk, meta) => {
        muxChain = muxChain.then(() => videoSource.add(EncodedPacket.fromEncodedChunk(chunk), meta));
        muxChain.catch(failEncode);
      },
      error: failEncode,
    });
    encoder.configure(config);
  } catch (cause) {
    // A supported probe can still fail at configure time.
    if (encoder && encoder.state !== 'closed') encoder.close();
    await output.cancel().catch(() => undefined);
    throw new Error(`encodeMp4: VideoEncoder rejected the probed config (${config.codec})`, { cause });
  }

  try {
    for (let frame = 0; frame < totalFrames; frame++) {
      args.signal?.throwIfAborted();

      args.paintFrame(ctx, frame);

      // Frame-index timestamps and durations, in microseconds.
      const videoFrame = new VideoFrame(canvas, {
        timestamp: Math.round((frame * 1_000_000) / fps),
        duration: Math.round(1_000_000 / fps),
      });
      try {
        // Keyframe every 2s.
        encoder.encode(videoFrame, { keyFrame: frame % (fps * 2) === 0 });
      } finally {
        // An open VideoFrame pins its backing store.
        videoFrame.close();
      }

      args.onProgress?.(frame + 1, totalFrames);

      // Race queue backpressure against encoder failure.
      if (encoder.encodeQueueSize > MAX_ENCODE_QUEUE) {
        await Promise.race([nextDequeue(encoder), encoderFailure]);
      }
    }

    await Promise.race([encoder.flush(), encoderFailure]);
    await Promise.race([muxChain, encoderFailure]);
    encoder.close();
    videoSource.close();

    // Submit pre-rendered audio after video; finalization interleaves buffered packets.
    if (audioSource && args.audio) {
      await Promise.race([audioSource.add(args.audio), encoderFailure, aborted]);
      audioSource.close();
    }

    await Promise.race([output.finalize(), encoderFailure, aborted]);
  } catch (e) {
    if (encoder.state !== 'closed') encoder.close();
    if (output.state === 'started') await output.cancel().catch(() => undefined);
    throw e;
  }

  const bytes = target.buffer;
  if (!bytes) throw new Error('encodeMp4: output finalized without a buffer');
  return new Blob([bytes], { type: 'video/mp4' });
}
