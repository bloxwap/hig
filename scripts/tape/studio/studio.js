// Tape studio page. The script object is the tape JSON itself; the form and the chart both edit it,
// and the server compiles it with the same code the recorder uses, so the preview is the tape.

const $ = (id) => /** @type {any} */ (document.getElementById(id));
const STORE = 'tape-studio:v2';
const HL_INFO = 'https://api.hyperliquid.xyz/info';
const COLORS = { up: '#00ff3f', down: '#ff479c', text: '#fafafa', muted: '#8f8f8f', grid: '#242424' };
export const VALID_SCRIPT_NAME = /^[a-z0-9][a-z0-9-]{0,63}$/;

/** POSIX single-quote a shell argument so metacharacters cannot be interpreted. */
export function shellQuote(value) {
  return `'${String(value).replace(/'/g, "'\\''")}'`;
}

/** Build the POSIX-quoted CLI command for a validated script name and options. */
export function buildCliCommand(scriptName, opts) {
  if (!VALID_SCRIPT_NAME.test(String(scriptName ?? ''))) {
    throw new Error('Invalid script name');
  }
  const flags = [`--script ${shellQuote(`${scriptName}.json`)}`];
  if (opts.url !== 'https://bloxwap.app') flags.push(`--url ${shellQuote(opts.url)}`);
  if (opts.device !== 'iphone-17-pro') flags.push(`--device ${shellQuote(opts.device)}`);
  if (opts.fps !== 120) flags.push(`--fps ${shellQuote(Number(opts.fps))}`);
  if (opts.live) flags.push('--live');
  flags.push(`--tail ${shellQuote(Number(opts.tailMs))}`);
  if (!opts.audio) flags.push('--no-audio');
  return `bun run tape -- ${flags.join(' ')}`;
}

function isUsableStoredScript(candidate) {
  return Boolean(
    candidate
      && typeof candidate === 'object'
      && Array.isArray(candidate.path)
      && candidate.path.length > 0
      && typeof candidate.path[0] === 'object'
      && candidate.path[0] !== null
      && Number.isFinite(Number(candidate.path[0].p))
      && Number(candidate.path[0].p) > 0,
  );
}

/** @type {any} */
let script = null;
/** @type {any} */
let options = null;
/** @type {any} */
let compiled = null;
let examples = [];
let compileTimer = 0;
let compileSeq = 0;

const sec = (ms) => Math.round(ms / 100) / 10;
const ms = (s) => Math.round(Number(s) * 1000);
const sig = (p) => Number(Number(p).toPrecision(6));
const pct = (a, b) => ((b / a - 1) * 100);
const signed = (n, digits = 2) => `${n >= 0 ? '+' : ''}${n.toFixed(digits)}%`;

function save() {
  try {
    localStorage.setItem(STORE, JSON.stringify({ script, options }));
  } catch {
    // Private mode: the studio still works for this visit.
  }
}

function openEvent() {
  return script.events.find((e) => e.do === 'open');
}
function closeEvent() {
  return script.events.find((e) => e.do === 'close');
}

/** The script as a tape file: only the fields the parser accepts, nulls left out. */
function scriptJson() {
  const out = { name: script.name, provenance: 'synthetic', coin: script.coin, durationMs: script.durationMs };
  if (script.stepMs) out.stepMs = script.stepMs;
  out.path = script.path.map((k, i) => (i === 0 || !k.ease ? { t: k.t, p: k.p } : { t: k.t, p: k.p, ease: k.ease }));
  out.noise = script.noise;
  if (script.ticks) out.ticks = script.ticks;
  if (script.tick) out.tick = script.tick;
  out.events = [...script.events].sort((a, b) => a.t - b.t);
  const demo = {};
  if (script.demo?.balanceUsd) demo.balanceUsd = script.demo.balanceUsd;
  if (script.demo?.notionalUsd) demo.notionalUsd = script.demo.notionalUsd;
  if (Object.keys(demo).length) out.demo = demo;
  return out;
}

// ---------- form ----------

function renderKeys() {
  const start = Number(script.path[0].p);
  $('keys').replaceChildren(
    ...script.path.map((k, i) => {
      const row = document.createElement('tr');

      const timeCell = document.createElement('td');
      const tIn = document.createElement('input');
      tIn.type = 'number';
      tIn.step = '0.1';
      tIn.min = '0';
      tIn.setAttribute('aria-label', `Keyframe ${i + 1} time`);
      tIn.value = String(sec(k.t));
      if (i === 0) tIn.disabled = true;
      tIn.addEventListener('change', () => {
        k.t = Math.min(script.durationMs, Math.max(script.stepMs ?? 50, ms(tIn.value)));
        script.path.sort((a, b) => a.t - b.t);
        changed(true);
      });
      timeCell.append(tIn);

      const priceCell = document.createElement('td');
      const pIn = document.createElement('input');
      pIn.type = 'number';
      pIn.step = 'any';
      pIn.min = '0';
      pIn.setAttribute('aria-label', `Keyframe ${i + 1} price`);
      pIn.value = Number.isFinite(Number(k.p)) ? String(Number(k.p)) : '';
      pIn.addEventListener('change', () => {
        if (Number(pIn.value) > 0) k.p = Number(pIn.value);
        changed(true);
      });
      priceCell.append(pIn);

      const changeCell = document.createElement('td');
      changeCell.textContent = i === 0 ? 'start' : signed(pct(start, Number(k.p)));

      const easeCell = document.createElement('td');
      if (i !== 0) {
        const select = document.createElement('select');
        select.setAttribute('aria-label', `Keyframe ${i + 1} easing`);
        const currentEase = k.ease ?? 'ease';
        for (const e of ['ease', 'linear', 'spring']) {
          const opt = document.createElement('option');
          opt.value = e;
          opt.textContent = e;
          opt.selected = currentEase === e;
          select.append(opt);
        }
        select.addEventListener('change', (e) => {
          k.ease = /** @type {HTMLSelectElement} */ (e.target).value;
          changed(false);
        });
        easeCell.append(select);
      }

      const removeCell = document.createElement('td');
      if (i !== 0) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'danger';
        btn.setAttribute('aria-label', `Remove keyframe ${i + 1}`);
        btn.textContent = '✕';
        btn.addEventListener('click', () => {
          script.path.splice(i, 1);
          changed(true);
        });
        removeCell.append(btn);
      }

      row.append(timeCell, priceCell, changeCell, easeCell, removeCell);
      return row;
    }),
  );
}

function renderForm() {
  $('name').value = script.name ?? '';
  $('coin').value = script.coin ?? '';
  $('duration').value = sec(script.durationMs);
  $('start').value = script.path[0].p;
  const open = openEvent();
  const close = closeEvent();
  $('open-at').value = open ? sec(open.t) : '';
  $('side').value = open?.side ?? 'long';
  $('close-on').checked = Boolean(close);
  $('close-at').value = close ? sec(close.t) : '';
  $('close-at').disabled = !close;
  $('noise').value = script.noise?.bps ?? 0;
  $('seed').value = script.noise?.seed ?? 1;
  $('tick-mean').value = script.ticks?.meanMs ?? 750;
  $('balance').value = script.demo?.balanceUsd ?? '';
  $('notional').value = script.demo?.notionalUsd ?? '';
  $('app-url').value = options.url;
  $('device').value = options.device;
  $('fps').value = options.fps;
  $('tail').value = sec(options.tailMs);
  $('audio').checked = options.audio;
  $('live').checked = Boolean(options.live);
  renderKeys();
}

/** Scale every time in the script to a new length, keeping the shape and the taps in place. */
function setDuration(next) {
  const ratio = next / script.durationMs;
  script.path.forEach((k, i) => {
    k.t = i === 0 ? 0 : Math.round(k.t * ratio);
  });
  script.events.forEach((e) => {
    e.t = Math.round(e.t * ratio);
  });
  script.durationMs = next;
}

/** Move every keyframe by the same ratio, keeping the shape. */
function rescale(start) {
  const ratio = start / script.path[0].p;
  script.path.forEach((k) => {
    k.p = sig(k.p * ratio);
  });
}

function readForm() {
  script.name = $('name').value.trim();
  script.coin = $('coin').value.trim();
  const duration = ms($('duration').value);
  if (duration > 0 && duration !== script.durationMs) setDuration(Math.min(120_000, duration));
  const start = Number($('start').value);
  if (start > 0 && start !== script.path[0].p) rescale(start);
  const events = [];
  if ($('open-at').value !== '') events.push({ t: ms($('open-at').value), do: 'open', side: $('side').value });
  if ($('close-on').checked) {
    const fallback = Math.round(script.durationMs * 0.875);
    events.push({ t: $('close-at').value === '' ? fallback : ms($('close-at').value), do: 'close' });
  }
  script.events = events;
  script.noise = { bps: Number($('noise').value) || 0, seed: Math.trunc(Number($('seed').value)) || 1 };
  script.ticks = { ...(script.ticks ?? {}), meanMs: Number($('tick-mean').value) || 0 };
  if (script.ticks.minMs !== undefined && script.ticks.meanMs > 0 && script.ticks.minMs > script.ticks.meanMs) script.ticks.minMs = script.ticks.meanMs;
  script.demo = { balanceUsd: Number($('balance').value) || null, notionalUsd: Number($('notional').value) || null };
  options = {
    url: $('app-url').value.trim() || 'https://bloxwap.app',
    device: $('device').value,
    fps: Number($('fps').value) || 120,
    tailMs: ms($('tail').value || 0),
    leadInMs: options.leadInMs,
    audio: $('audio').checked,
    live: $('live').checked,
  };
}

function changed(rerenderForm) {
  if (rerenderForm) renderForm();
  save();
  draw();
  clearTimeout(compileTimer);
  compileTimer = window.setTimeout(compile, 120);
}

// ---------- presets ----------

function shape(kind) {
  const p = script.path[0].p;
  const d = script.durationMs;
  const m = (Number($('move').value) || 0.65) / 100;
  const at = (f) => Math.round(d * f);
  const up = (f) => sig(p * (1 + f * m));
  const down = (f) => sig(p * (1 - f * m));
  if (kind === 'rally' || kind === 'dump') {
    const v = kind === 'rally' ? up : down;
    script.path = [{ t: 0, p }, { t: at(0.25), p: v(0.14), ease: 'ease' }, { t: at(0.4), p: v(0.06), ease: 'ease' }, { t: at(0.75), p: v(1), ease: 'spring' }];
    script.events = [{ t: at(0.075), do: 'open', side: kind === 'rally' ? 'long' : 'short' }, { t: at(0.875), do: 'close' }];
  } else {
    script.path = [{ t: 0, p }, { t: at(0.3), p: up(0.45), ease: 'ease' }, { t: at(0.42), p: up(0.55), ease: 'ease' }, { t: at(0.8), p: down(0.45), ease: 'spring' }];
    script.events = [{ t: at(0.4), do: 'open', side: 'short' }, { t: at(0.9), do: 'close' }];
  }
  changed(true);
}

// ---------- compile and chart ----------

async function compile() {
  const seq = ++compileSeq;
  const res = await fetch('/api/compile', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ script: scriptJson() }) });
  const body = await res.json();
  if (seq !== compileSeq) return;
  const summary = $('summary');
  if (!body.ok) {
    compiled = null;
    summary.textContent = body.error;
    summary.classList.add('error');
    $('record').disabled = true;
    $('copy').disabled = true;
    return;
  }
  compiled = body;
  summary.classList.remove('error');
  $('record').disabled = false;
  $('copy').disabled = !VALID_SCRIPT_NAME.test(String(script.name ?? ''));
  const parts = [`${script.coin} ${body.first} → ${body.last} (${signed(pct(body.first, body.last))})`, `range ${body.low}–${body.high}`, `tick ${body.tick}`];
  const open = openEvent();
  const close = closeEvent();
  if (open && close) {
    const at = (t) => body.points.reduce((best, pt) => (Math.abs(pt[0] * body.stepMs - t) < Math.abs(best[0] * body.stepMs - t) ? pt : best))[1];
    const held = pct(at(open.t), at(close.t)) * (open.side === 'short' ? -1 : 1);
    parts.push(`price move while held ${signed(held)} (times the app's leverage on the position)`);
  }
  summary.textContent = parts.join(' · ');
  draw();
}

const chart = typeof document !== 'undefined' ? $('chart') : null;
const PAD = { l: 76, r: 16, t: 18, b: 26 };
let geometry = null;

function draw() {
  const dpr = window.devicePixelRatio || 1;
  const w = chart.clientWidth;
  const h = chart.clientHeight;
  chart.width = Math.round(w * dpr);
  chart.height = Math.round(h * dpr);
  const ctx = chart.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);

  const prices = script.path.map((k) => k.p);
  if (compiled) prices.push(compiled.low, compiled.high);
  let lo = Math.min(...prices);
  let hi = Math.max(...prices);
  const pad = (hi - lo || hi * 0.001) * 0.12;
  lo -= pad;
  hi += pad;
  const d = script.durationMs;
  const x = (t) => PAD.l + (t / d) * (w - PAD.l - PAD.r);
  const y = (p) => PAD.t + (1 - (p - lo) / (hi - lo)) * (h - PAD.t - PAD.b);
  geometry = { x, y, lo, hi, w, h, t: (px) => ((px - PAD.l) / (w - PAD.l - PAD.r)) * d, p: (py) => lo + (1 - (py - PAD.t) / (h - PAD.t - PAD.b)) * (hi - lo) };

  ctx.font = '11px ui-monospace, Menlo, monospace';
  ctx.fillStyle = COLORS.muted;
  ctx.strokeStyle = COLORS.grid;
  ctx.lineWidth = 1;
  for (let i = 0; i <= 4; i += 1) {
    const p = lo + ((hi - lo) * i) / 4;
    const py = y(p);
    ctx.beginPath();
    ctx.moveTo(PAD.l, py);
    ctx.lineTo(w - PAD.r, py);
    ctx.stroke();
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillText(sig(p).toString(), PAD.l - 8, py);
  }
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  for (let s = 0; s <= d / 1000; s += Math.max(1, Math.round(d / 10_000))) ctx.fillText(`${s}s`, x(s * 1000), h - PAD.b + 8);

  const open = openEvent();
  const close = closeEvent();
  if (open) {
    const color = open.side === 'short' ? COLORS.down : COLORS.up;
    ctx.fillStyle = `${color}14`;
    ctx.fillRect(x(open.t), PAD.t, (close ? x(close.t) : x(d)) - x(open.t), h - PAD.t - PAD.b);
    marker(ctx, x(open.t), color, open.side === 'short' ? 'DOWN' : 'UP');
  }
  if (close) marker(ctx, x(close.t), COLORS.text, 'CLOSE');

  if (compiled) {
    ctx.beginPath();
    compiled.points.forEach(([i, p], n) => (n ? ctx.lineTo(x(i * compiled.stepMs), y(p)) : ctx.moveTo(x(i * compiled.stepMs), y(p))));
    ctx.strokeStyle = COLORS.text;
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }
  for (const k of script.path) {
    ctx.beginPath();
    ctx.arc(x(k.t), y(k.p), 6, 0, Math.PI * 2);
    ctx.fillStyle = '#0a0a0a';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = COLORS.up;
    ctx.stroke();
  }
}

function marker(ctx, px, color, label) {
  ctx.strokeStyle = color;
  ctx.setLineDash([4, 4]);
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(px, PAD.t);
  ctx.lineTo(px, geometry.h - PAD.b);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = color;
  ctx.font = '600 11px ui-sans-serif, system-ui';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillText(label, px + 4, PAD.t + 2);
}

let drag = null;
if (chart) {
chart.addEventListener('pointerdown', (event) => {
  if (!geometry) return;
  const rect = chart.getBoundingClientRect();
  const px = event.clientX - rect.left;
  const py = event.clientY - rect.top;
  const key = script.path.findIndex((k) => Math.hypot(geometry.x(k.t) - px, geometry.y(k.p) - py) < 10);
  if (key >= 0) drag = { kind: 'key', index: key };
  else {
    const hit = script.events.find((e) => Math.abs(geometry.x(e.t) - px) < 8);
    if (hit) drag = { kind: 'event', event: hit };
  }
  if (drag) chart.setPointerCapture(event.pointerId);
});
chart.addEventListener('pointermove', (event) => {
  if (!drag) return;
  const rect = chart.getBoundingClientRect();
  const t = Math.round(geometry.t(event.clientX - rect.left) / 50) * 50;
  const step = script.stepMs ?? 50;
  if (drag.kind === 'key') {
    const k = script.path[drag.index];
    k.p = sig(Math.max(geometry.p(event.clientY - rect.top), Number.EPSILON));
    if (drag.index > 0) {
      const before = script.path[drag.index - 1].t + step;
      const after = drag.index + 1 < script.path.length ? script.path[drag.index + 1].t - step : script.durationMs;
      k.t = Math.min(after, Math.max(before, t));
    }
  } else {
    const other = script.events.find((e) => e !== drag.event);
    let next = Math.min(script.durationMs, Math.max(0, t));
    if (other) next = drag.event.do === 'open' ? Math.min(next, other.t - step) : Math.max(next, other.t + step);
    drag.event.t = next;
  }
  changed(false);
});
chart.addEventListener('pointerup', () => {
  if (drag) renderForm();
  drag = null;
});
window.addEventListener('resize', draw);
}

// ---------- recording ----------

async function record() {
  readForm();
  save();
  $('record').disabled = true;
  $('result').hidden = true;
  const status = $('status');
  status.classList.remove('error');
  status.textContent = 'Starting the recorder…';
  const logBox = $('log');
  logBox.hidden = false;
  logBox.textContent = '';
  try {
    const res = await fetch('/api/record', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ script: scriptJson(), options }) });
    const body = await res.json();
    if (!body.ok) throw new Error(body.error);
    const started = Date.now();
    for (;;) {
      await new Promise((r) => setTimeout(r, 1000));
      const job = await (await fetch(`/api/record/${body.id}`)).json();
      logBox.textContent = job.log.join('\n');
      logBox.scrollTop = logBox.scrollHeight;
      if (job.state === 'running') {
        status.textContent = `Recording… ${Math.round((Date.now() - started) / 1000)} s`;
        continue;
      }
      if (job.state === 'failed') throw new Error(job.error);
      status.textContent = 'Done.';
      $('video').src = `/api/record/${body.id}/video`;
      $('download').href = `/api/record/${body.id}/video`;
      $('download').download = job.file;
      $('saved-to').textContent = `Saved to ${job.path}`;
      $('result').hidden = false;
      break;
    }
  } catch (error) {
    status.textContent = `Recording failed: ${error instanceof Error ? error.message : error}`;
    status.classList.add('error');
  } finally {
    $('record').disabled = false;
  }
}

async function useLivePrice() {
  const coin = $('coin').value.trim();
  const status = $('status');
  status.classList.remove('error');
  try {
    const dex = coin.includes(':') ? coin.split(':')[0] : '';
    const res = await fetch(HL_INFO, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(dex ? { type: 'allMids', dex } : { type: 'allMids' }) });
    const mids = await res.json();
    const mid = Number(mids?.[coin]);
    if (!(mid > 0)) throw new Error(`Hyperliquid has no price for ${coin}`);
    rescale(sig(mid));
    status.textContent = `${coin} is at ${mid} on Hyperliquid; the path moved with it.`;
    changed(true);
  } catch (error) {
    status.textContent = error instanceof Error ? error.message : String(error);
    status.classList.add('error');
  }
}

function download(name, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

function load(next) {
  script = structuredClone(next);
  script.noise ??= { bps: 0, seed: 1 };
  script.events ??= [];
  script.demo ??= {};
  changed(true);
}

// ---------- boot ----------

async function boot() {
  const res = await fetch('/api/examples');
  const body = await res.json();
  examples = body.examples;
  $('device').replaceChildren(...body.devices.map((name) => new Option(name, name)));
  $('example').append(...examples.map((e) => new Option(e.file.replace(/\.json$/, ''), e.file)));
  let stored = null;
  try {
    stored = JSON.parse(localStorage.getItem(STORE) ?? 'null');
  } catch {
    stored = null;
  }
  options = { ...body.defaults, ...(stored?.options ?? {}) };
  load(isUsableStoredScript(stored?.script) ? stored.script : examples[0].script);

  $('form').addEventListener('change', (event) => {
    if (event.target.closest('#keys') || event.target.id === 'example' || event.target.id === 'import') return;
    readForm();
    changed(true);
  });
  $('example').addEventListener('change', () => {
    const picked = examples.find((e) => e.file === $('example').value);
    if (picked) load(picked.script);
    $('example').value = '';
  });
  $('import').addEventListener('change', async () => {
    const file = $('import').files?.[0];
    if (!file) return;
    let parsed;
    try {
      parsed = JSON.parse(await file.text());
    } catch {
      $('status').textContent = `${file.name} is not JSON.`;
      $('status').classList.add('error');
      $('import').value = '';
      return;
    }
    try {
      const compileRes = await fetch('/api/compile', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ script: parsed }),
      });
      const compileBody = await compileRes.json();
      if (!compileRes.ok || !compileBody.ok) {
        $('status').textContent = `Import refused: ${compileBody.error ?? 'invalid script'}`;
        $('status').classList.add('error');
      } else {
        $('status').classList.remove('error');
        $('status').textContent = `Imported ${file.name}.`;
        load(compileBody.script);
      }
    } catch (error) {
      $('status').textContent = `Import failed: ${error instanceof Error ? error.message : String(error)}`;
      $('status').classList.add('error');
    }
    $('import').value = '';
  });
  $('add-key').addEventListener('click', () => {
    const last = script.path.at(-1);
    const t = Math.min(script.durationMs, last.t + Math.round(script.durationMs / 8));
    if (t > last.t) script.path.push({ t, p: last.p, ease: 'ease' });
    changed(true);
  });
  document.querySelectorAll('[data-shape]').forEach((button) => button.addEventListener('click', () => shape(button.dataset.shape)));
  $('live').addEventListener('click', useLivePrice);
  $('record').addEventListener('click', record);
  $('save').addEventListener('click', () => download(`${script.name}.json`, `${JSON.stringify(scriptJson(), null, 2)}\n`, 'application/json'));
  $('copy').addEventListener('click', async () => {
    readForm();
    if (!compiled || !VALID_SCRIPT_NAME.test(String(script.name ?? ''))) {
      $('copy').disabled = true;
      $('status').textContent = 'Fix script validation errors before copying the CLI command.';
      $('status').classList.add('error');
      return;
    }
    const command = buildCliCommand(script.name, options);
    try {
      await navigator.clipboard.writeText(command);
      $('status').classList.remove('error');
      $('status').textContent = `Copied: ${command} (download the script next to it first)`;
    } catch {
      $('status').textContent = command;
    }
  });
}

if (typeof document !== 'undefined') {
  boot().catch((error) => {
    $('status').textContent = `The studio could not start: ${error instanceof Error ? error.message : error}`;
    $('status').classList.add('error');
  });
}
