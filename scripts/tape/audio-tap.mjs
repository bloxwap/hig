// installAudioTap runs inside the page before any app code (Playwright addInitScript), so it must
// stay self-contained: it is serialized with Function.prototype.toString.
//
// The app synthesizes its sounds with Web Audio (@bloxwap/sfx), so there is no file to capture.
// Every connection to a context's speakers is duplicated into a MediaStreamAudioDestinationNode,
// and a MediaRecorder records that stream from window.__tapeAudio.start() until stop(). The app's
// own graph is untouched: what reaches the speakers is exactly what is recorded.

export function installAudioTap() {
  const g = /** @type {any} */ (globalThis);
  if (g.__tapeAudio || typeof g.AudioNode === 'undefined' || typeof g.MediaRecorder === 'undefined') return;

  /** @type {Map<BaseAudioContext, MediaStreamAudioDestinationNode>} */
  const taps = new Map();
  /** @type {MediaStreamAudioDestinationNode | null} */
  let primary = null;
  let contexts = 0;
  /** @type {MediaRecorder | null} */
  let recorder = null;
  /** @type {Blob[]} */
  const chunks = [];
  let startedAt = /** @type {number | null} */ (null);
  let offsetMs = 0;
  const mimeType = ['audio/webm;codecs=opus', 'audio/webm'].find((type) => g.MediaRecorder.isTypeSupported(type)) ?? '';

  const begin = () => {
    if (!primary || recorder || startedAt === null) return;
    recorder = new g.MediaRecorder(primary.stream, { mimeType, audioBitsPerSecond: 192_000 });
    recorder.ondataavailable = (event) => {
      if (event.data.size > 0) chunks.push(event.data);
    };
    recorder.start(250);
    // Nothing had played yet when the tape started: the recording begins this much later.
    offsetMs = Math.max(0, performance.now() - startedAt);
  };

  const tapFor = (context) => {
    if (typeof g.OfflineAudioContext !== 'undefined' && context instanceof g.OfflineAudioContext) return null;
    let tap = taps.get(context);
    if (!tap) {
      tap = context.createMediaStreamDestination();
      taps.set(context, tap);
      contexts += 1;
      if (!primary) {
        primary = tap;
        begin();
      }
    }
    return tap;
  };

  const proto = g.AudioNode.prototype;
  const nativeConnect = proto.connect;
  const nativeDisconnect = proto.disconnect;
  proto.connect = function connect(target, ...rest) {
    const result = nativeConnect.call(this, target, ...rest);
    if (target instanceof g.AudioDestinationNode) {
      const tap = tapFor(target.context);
      // The tap has a single input, so only the source's output index carries over.
      if (tap) nativeConnect.call(this, tap, rest[0] ?? 0);
    }
    return result;
  };
  proto.disconnect = function disconnect(...args) {
    const [target] = args;
    if (target instanceof g.AudioDestinationNode) {
      const tap = taps.get(target.context);
      if (tap) {
        try {
          nativeDisconnect.call(this, tap);
        } catch {
          // Was never connected to the tap.
        }
      }
    }
    return nativeDisconnect.apply(this, args);
  };

  g.__tapeAudio = {
    /** Start recording now (or as soon as the app first connects audio). */
    start() {
      if (startedAt !== null) return;
      startedAt = performance.now();
      begin();
    },
    /**
     * Stop and hand back the recording.
     * @returns {Promise<{ base64: string, mimeType: string, offsetMs: number, contexts: number } | null>}
     */
    async stop() {
      if (!recorder) return null;
      const done = new Promise((resolve) => recorder?.addEventListener('stop', resolve, { once: true }));
      if (recorder.state !== 'inactive') recorder.stop();
      await done;
      const bytes = new Uint8Array(await new Blob(chunks, { type: mimeType }).arrayBuffer());
      let binary = '';
      for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      return { base64: btoa(binary), mimeType, offsetMs, contexts };
    },
  };
}
