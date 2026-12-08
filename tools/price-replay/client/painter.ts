/**
 * Frame-indexed portrait renderer with no wall clock or random sampling. BuildScene precomputes
 * geometry and animation paths; canvas drawing uses sRGB colors and width-scaled reference
 * dimensions.
 */

import { revealSchedule, type RevealSchedule, type ReplayPlan } from '../vendor/trading-core/hyperliquid/replay-plan';
import { motionBlurCopy, motionBlurTravel } from '../../../packages/hig/contracts/src/motion-blur';
import { writeSmoothPath, tickSpacingFor, labelDecimalsFor, type SmoothPathPoints } from '../vendor/trading-core/chart-math';
import type { FrameContext } from './encoder';
import type { ReplayData, SharedTrade } from './replay-data';
import { replayPriceSeries, replayReturnPath } from './replay-return';

const PROFIT = '#00FF3F';
const LOSS = '#FF479C';
const GROUND = '#0a0a0a';
const TEXT = '#fafafa';
const MUTED = '#8f8f8f';
const HAIRLINE = '#242424';

/** Footer handle is visible text, not a clickable link in the video. */
const BRAND_HANDLE = '@bloxwap';
const BRAND_CAPTION = 'bloxwap.app';
/** A referral code as Hyperliquid issues it; anything else in trade.ref keeps the brand footer. */
const REFERRAL_CODE = /^[A-Z0-9]{1,20}$/;

/**
 * The footer's chip and caption. With the sharer's referral code: the code and its tracked link
 * (bloxwap.com/r/<code>, where the invite page lives). Without one: the brand handle and site.
 */
export function footerLabels(trade: Pick<SharedTrade, 'ref'>): { chip: string; caption: string } {
  const code = typeof trade.ref === 'string' && REFERRAL_CODE.test(trade.ref) ? trade.ref : null;
  return code ? { chip: `CODE ${code}`, caption: `bloxwap.com/r/${code}` } : { chip: BRAND_HANDLE, caption: BRAND_CAPTION };
}

/** Reference width for layout scaling. */
const REF_WIDTH = 1080;

const FONT_STACK = "ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";

/** Space Grotesk (loaded by main.ts before painting), falling back to the system stack. */
const BRAND_FONT = `'Space Grotesk', ${FONT_STACK}`;

export type SceneSize = { width: number; height: number };

/** Pre-scaled pixel metrics for one scene size. */
export type SceneLayout = {
  /** width / REF_WIDTH. */
  scale: number;
  pad: number;
  headerY: number;
  /** Coin-disc diameter. */
  assetIconSize: number;
  /** Asset-label font size. */
  assetFont: number;
  heroFont: number;
  heroBaseline: number;
  labelFont: number;
  noteFont: number;
  lineWidth: number;
  dashWidth: number;
  chart: { x: number; y: number; width: number; height: number };
};

/**
 * Precomputed render inputs; treat scenes as immutable and build separately for preview and
 * export sizes.
 */
export type Scene = {
  size: SceneSize;
  trade: SharedTrade;
  plan: ReplayPlan;
  layout: SceneLayout;
  /** Series as absolute canvas [x, y] coordinates; empty without candles. */
  points: SmoothPathPoints;
  /** Per-point percentage, pinned to rounded trade.pct at exitIndex and thereafter. */
  pctPath: number[];
  /** Per-frame hero values. */
  heroPath: number[];
  entryIndex: number;
  exitIndex: number;
  schedule: RevealSchedule;
  /** Map price to canvas y using the padded range. */
  yFor: (price: number) => number;
  /** Marker precision derived from shared tick-spacing math. */
  priceDecimals: number;
  /** Brand geometry in a native 368×322 box. */
  brandMark: Path2D;
  /** Colored coin, side and optional positive-leverage runs. */
  pillSegments: { text: string; color: string }[];
  /** PnL caption with duration when close follows open. */
  heroCaption: string;
  /** Decoded icon; null leaves a text-only header. */
  pillIcon: CanvasImageSource | null;
  /** Footer chip and caption: the sharer's referral code and link, or the brand's. */
  footer: { chip: string; caption: string };
};

/** Caller-decoded assets shared between scene builds. */
export type SceneAssets = {
  pillIcon?: CanvasImageSource | null;
};

/** Padding on each side of the observed price span. */
const Y_PAD_FRACTION = 0.12;

/** Nearest timestamp index; ties choose the first, and empty input returns zero. */
function nearestIndex(points: readonly { t: number }[], targetMs: number): number {
  if (points.length === 0) return 0;
  let best = 0;
  let bestDistance = Infinity;
  for (let i = 0; i < points.length; i += 1) {
    const distance = Math.abs(points[i].t - targetMs);
    if (distance < bestDistance) {
      best = i;
      bestDistance = distance;
    }
  }
  return best;
}

/** Match the shared-page brand geometry. */
function buildBrandMarkPath(): Path2D {
  const path = new Path2D();
  path.moveTo(0, 218.5);
  path.lineTo(80.5, 322);
  path.lineTo(218.5, 322);
  path.lineTo(138, 218.5);
  path.lineTo(218.5, 103.5);
  path.lineTo(80.5, 103.5);
  path.closePath();
  path.moveTo(368, 103.5);
  path.lineTo(287.5, 0);
  path.lineTo(149.5, 0);
  path.lineTo(230, 103.5);
  path.lineTo(149.5, 218.5);
  path.lineTo(287.5, 218.5);
  path.closePath();
  return path;
}

/** Omit leverage when non-finite or non-positive. */
function buildPillSegments(trade: SharedTrade): { text: string; color: string }[] {
  const segments = [
    { text: trade.coin.toUpperCase(), color: TEXT },
    { text: ' · ', color: MUTED },
    { text: trade.side === 'long' ? 'LONG' : 'SHORT', color: trade.side === 'long' ? PROFIT : LOSS },
  ];
  if (Number.isFinite(trade.leverage) && trade.leverage > 0) {
    segments.push(
      { text: ' · ', color: MUTED },
      { text: `${Number.isInteger(trade.leverage) ? trade.leverage : trade.leverage.toFixed(1)}X`, color: TEXT },
    );
  }
  return segments;
}

/** At most two duration units, rounded to minutes with a one-minute minimum. */
function formatDuration(ms: number): string {
  const minutes = Math.max(1, Math.round(ms / 60_000));
  if (minutes < 60) return `${minutes}M`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) {
    const rest = minutes % 60;
    return rest > 0 ? `${hours}H ${rest}M` : `${hours}H`;
  }
  const days = Math.floor(hours / 24);
  const restHours = hours % 24;
  return restHours > 0 ? `${days}D ${restHours}H` : `${days}D`;
}

/**
 * Estimate the widest hero string without measureText; constrain reference font size to 60–190
 * before scaling.
 */
function fitHeroFont(pctPath: readonly number[], chartWidth: number, scale: number): number {
  const reference = 190;
  let widest = 0;
  for (const pct of pctPath) {
    const text = formatPct(pct);
    let glyphs = 0;
    for (const ch of text) glyphs += ch >= '0' && ch <= '9' ? 0.62 : ch === '%' ? 0.95 : 0.34;
    widest = Math.max(widest, glyphs * reference);
  }
  const fitted = widest > chartWidth ? Math.floor((reference * chartWidth) / widest) : reference;
  return Math.max(60, fitted) * scale;
}

/**
 * Build geometry and animation from actual series length, using at least one candle for the
 * schedule.
 */
export function buildScene(data: ReplayData, size: SceneSize, assets?: SceneAssets): Scene {
  const { trade, plan } = data;
  const series = replayPriceSeries(trade, data.series);
  const scale = size.width / REF_WIDTH;
  const s = (reference: number): number => reference * scale;

  const layout: SceneLayout = {
    scale,
    pad: s(72),
    headerY: s(84),
    assetIconSize: s(88),
    assetFont: s(46),
    // Set after computing the percentage path.
    heroFont: 0,
    heroBaseline: s(450),
    labelFont: s(28),
    noteFont: s(28),
    lineWidth: s(7),
    dashWidth: s(8),
    // Only text uses the horizontal page margin.
    chart: { x: 0, y: s(660), width: size.width, height: s(900) },
  };

  // Include entry and exit prices in the visible range.
  let min = Infinity;
  let max = -Infinity;
  for (const { p } of series) {
    if (p < min) min = p;
    if (p > max) max = p;
  }
  for (const price of [trade.entryPx, trade.exitPx]) {
    if (Number.isFinite(price)) {
      if (price < min) min = price;
      if (price > max) max = price;
    }
  }
  if (!Number.isFinite(min) || !Number.isFinite(max)) {
    min = 0;
    max = 1;
  }
  // Give flat series a nonzero range before mapping prices.
  const span = max - min > 0 ? max - min : Math.max(Math.abs(max) * 0.02, 1e-9);
  const yPad = span * Y_PAD_FRACTION;
  const yMin = min - yPad;
  const yMax = max + yPad;
  const { chart } = layout;
  const yFor = (price: number): number => chart.y + chart.height - ((price - yMin) / (yMax - yMin)) * chart.height;

  const lastIndex = series.length - 1;
  const points: SmoothPathPoints = series.map(({ p }, i) => [chart.x + (lastIndex > 0 ? (i / lastIndex) * chart.width : 0), yFor(p)]);

  const entryIndex = nearestIndex(series, trade.openedAt);
  const exitIndex = nearestIndex(series, trade.closedAt);
  const schedule = revealSchedule(plan, { candleCount: Math.max(1, series.length), entryIndex, exitIndex });
  const pctPath = replayReturnPath(trade, series);
  const heroPath = buildHeroPath(plan, schedule, pctPath);

  const midPrice = Number.isFinite(trade.entryPx) && trade.entryPx > 0 ? trade.entryPx : (yMin + yMax) / 2;
  const priceDecimals = labelDecimalsFor(tickSpacingFor(midPrice), midPrice);

  // Fit against the text column.
  layout.heroFont = fitHeroFont(pctPath, size.width - layout.pad * 2, scale);

  return {
    size,
    trade,
    plan,
    layout,
    points,
    pctPath,
    heroPath,
    entryIndex,
    exitIndex,
    schedule,
    yFor,
    priceDecimals,
    brandMark: buildBrandMarkPath(),
    pillSegments: buildPillSegments(trade),
    heroCaption: `${trade.basis === 'm' ? 'NET RETURN ON MARGIN' : 'NET RETURN ON NOTIONAL'}${trade.closedAt > trade.openedAt ? ` · ${formatDuration(trade.closedAt - trade.openedAt)}` : ''}`,
    pillIcon: assets?.pillIcon ?? null,
    footer: footerLabels(trade),
  };
}

/** Signed percentage with two decimals and grouping, including a plus sign at zero. */
function formatPct(pct: number): string {
  const sign = pct < 0 ? '-' : '+';
  return `${sign}${Math.abs(pct).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%`;
}

function formatPrice(price: number, decimals: number): string {
  return `$${price.toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}`;
}

/** Linearly interpolate a fractional point index; empty paths return zero. */
function pctOnPath(path: readonly number[], index: number): number {
  if (path.length === 0) return 0;
  const clamped = Math.min(Math.max(index, 0), path.length - 1);
  const lo = Math.floor(clamped);
  const hi = Math.min(lo + 1, path.length - 1);
  return path[lo] + (path[hi] - path[lo]) * (clamped - lo);
}

/** Critically damped spring frequency in radians per second. */
const HERO_SPRING_OMEGA = 7;

/** Seconds for blending the spring onto the exact path at reveal completion. */
const HERO_LANDING_SECONDS = 0.4;

/**
 * Precompute one spring sample per frame using semi-implicit Euler. Feed the schedule ahead by
 * roughly 2/ω to reduce lag, then smoothstep-blend onto the exact path near reveal completion.
 */
function buildHeroPath(plan: ReplayPlan, schedule: RevealSchedule, pctPath: readonly number[]): number[] {
  const frames = Math.max(1, Math.round(plan.totalFrames) || 1);
  const out = new Array<number>(frames);
  const fps = Number.isFinite(plan.fps) && plan.fps > 0 ? plan.fps : 30;
  const dt = 1 / fps;
  const lastIndex = pctPath.length - 1;

  // Find reveal completion, bounded by the final output frame.
  let revealEnd = 0;
  if (lastIndex > 0) {
    while (revealEnd < frames - 1 && schedule.at(revealEnd) < lastIndex - 1e-9) revealEnd += 1;
  }

  const leadFrames = Math.round((2 / HERO_SPRING_OMEGA) * fps);
  const landingFrames = Math.max(1, Math.round(HERO_LANDING_SECONDS * fps));
  let x = 0;
  let v = 0;
  for (let frame = 0; frame < frames; frame += 1) {
    const target = pctOnPath(pctPath, schedule.at(frame + leadFrames));
    const accel = HERO_SPRING_OMEGA * HERO_SPRING_OMEGA * (target - x) - 2 * HERO_SPRING_OMEGA * v;
    v += accel * dt;
    x += v * dt;
    const exact = pctOnPath(pctPath, schedule.at(frame));
    const t = (frame - (revealEnd - landingFrames)) / landingFrames;
    const weight = t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t);
    out[frame] = x + (exact - x) * weight;
  }
  return out;
}

function trendColor(pct: number): string {
  return pct > 0 ? PROFIT : pct < 0 ? LOSS : TEXT;
}

/** Include complete points plus an interpolated tip for fractional indices. */
function revealedPoints(scene: Scene, index: number): SmoothPathPoints {
  const points = scene.points;
  const last = points.length - 1;
  const clamped = Math.min(Math.max(index, 0), last);
  const full = Math.floor(clamped);
  const out = points.slice(0, full + 1);
  const fraction = clamped - full;
  if (fraction > 0 && full < last) {
    const a = points[full];
    const b = points[full + 1];
    out.push([a[0] + (b[0] - a[0]) * fraction, a[1] + (b[1] - a[1]) * fraction]);
  }
  return out;
}

/** Adapt shared smooth-path commands to Canvas2D. */
function paintSmoothLine(ctx: FrameContext, points: SmoothPathPoints): void {
  writeSmoothPath(points, {
    moveTo: (x, y) => ctx.moveTo(x, y),
    lineTo: (x, y) => ctx.lineTo(x, y),
    cubicTo: (cp1x, cp1y, cp2x, cp2y, x, y) => ctx.bezierCurveTo(cp1x, cp1y, cp2x, cp2y, x, y),
  });
}

/** Leave no icon gap when the caller supplies no image. */
function paintHeader(ctx: FrameContext, scene: Scene): void {
  const { layout } = scene;
  const iconSize = layout.assetIconSize;
  const centerY = layout.headerY + iconSize / 2;
  let textX = layout.pad;
  if (scene.pillIcon) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(layout.pad + iconSize / 2, centerY, iconSize / 2, 0, Math.PI * 2);
    ctx.clip();
    ctx.drawImage(scene.pillIcon, layout.pad, centerY - iconSize / 2, iconSize, iconSize);
    ctx.restore();
    textX = layout.pad + iconSize + 22 * layout.scale;
  }
  ctx.font = `800 ${layout.assetFont}px ${FONT_STACK}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  let runX = textX;
  for (const segment of scene.pillSegments) {
    ctx.fillStyle = segment.color;
    ctx.fillText(segment.text, runX, centerY);
    runX += ctx.measureText(segment.text).width;
  }
}

/** Build a capsule with arcTo for contexts without roundRect. */
function pillPath(ctx: FrameContext, x: number, y: number, width: number, height: number): void {
  const r = height / 2;
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + width, y, x + width, y + height, r);
  ctx.arcTo(x + width, y + height, x, y + height, r);
  ctx.arcTo(x, y + height, x, y, r);
  ctx.arcTo(x, y, x + width, y, r);
  ctx.closePath();
}

function paintFooter(ctx: FrameContext, scene: Scene): void {
  const s = scene.layout.scale;
  const centerX = scene.size.width / 2;

  const chipFont = 44 * s;
  const chipCenterY = scene.size.height - 220 * s;
  ctx.font = `700 ${chipFont}px ${BRAND_FONT}`;
  const textWidth = ctx.measureText(scene.footer.chip).width;
  const chipHeight = chipFont + 44 * s;
  const chipWidth = textWidth + 72 * s;
  pillPath(ctx, centerX - chipWidth / 2, chipCenterY - chipHeight / 2, chipWidth, chipHeight);
  ctx.fillStyle = `${PROFIT}1a`;
  ctx.fill();
  ctx.strokeStyle = `${PROFIT}59`;
  ctx.lineWidth = 2.5 * s;
  ctx.stroke();
  ctx.fillStyle = PROFIT;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(scene.footer.chip, centerX, chipCenterY);

  ctx.font = `700 ${32 * s}px ${BRAND_FONT}`;
  ctx.fillStyle = MUTED;
  ctx.fillText(scene.footer.caption, centerX, scene.size.height - 110 * s);
}

/** Subtle watermark color; paint above the chart fill and below text. */
const WATERMARK_COLOR = '#ffffff08';

function paintWatermark(ctx: FrameContext, scene: Scene): void {
  const s = scene.layout.scale;
  const markWidth = 300 * s;
  const markHeight = markWidth * (322 / 368);
  const gap = 22 * s;
  const textSize = 104 * s;
  const centerX = scene.size.width / 2;
  const topY = scene.size.height / 2 - (markHeight + gap + textSize) / 2;

  ctx.save();
  ctx.translate(centerX - markWidth / 2, topY);
  const k = markWidth / 368;
  ctx.scale(k, k);
  ctx.fillStyle = WATERMARK_COLOR;
  ctx.fill(scene.brandMark);
  ctx.restore();

  ctx.font = `700 ${textSize}px ${BRAND_FONT}`;
  ctx.fillStyle = WATERMARK_COLOR;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.fillText('Bloxwap', centerX, topY + markHeight + gap);
}

/**
 * Motion blur, as the app draws it (HIG 0.11.2's `@bloxwap/hig/contracts/motion-blur`, shared by NumberFlow and the
 * altimeter on web, iOS and Android): what moves fast is drawn with faded copies trailing along its path over one shutter,
 * and sharp at rest. HIG's thresholds are in phone points, so canvas travel is measured in points of a phone this many
 * points wide, which keeps a clip's smear the length it is on the screen it imitates.
 */
const BLUR_PHONE_POINTS = 390;
/**
 * Copies per smear. HIG's web NumberFlow draws six (text-shadow), and its WebGL ladder blends up to 24 positions so the smear
 * reads as one streak. A 1080-pixel frame shows the gaps between six, so the video draws more and scales each copy's
 * opacity by `BLUR_REFERENCE_COPIES / count`, keeping the smear's total weight at HIG's six-copy strength.
 */
const BLUR_REFERENCE_COPIES = 6;
const DIGIT_BLUR_COPIES = 16;
const TIP_BLUR_COPIES = 12;

/** Canvas pixels per phone point for this scene. */
function blurPointPx(scene: Scene): number {
  return scene.size.width / BLUR_PHONE_POINTS;
}

/** One frame's duration, in milliseconds. */
function frameMs(scene: Scene): number {
  const fps = scene.plan.fps;
  return 1000 / (Number.isFinite(fps) && fps > 0 ? fps : 30);
}

/** How far content that moved `displacementPx` canvas pixels in one frame travels in one shutter, in phone points. */
function shutterTravel(scene: Scene, displacementPx: number): number {
  return motionBlurTravel(displacementPx / blurPointPx(scene), frameMs(scene));
}

/** Odometer travel and clipping in hero-font ems, with fade room around the digit ink. */
const ROLL_EM = 0.9;
const MASK_EM = 0.38;
const ROLL_CLIP_ABOVE_EM = 0.72 + MASK_EM;
const ROLL_CLIP_BELOW_EM = 0.05 + MASK_EM;

/**
 * Roll a decimal-place column only while all lower digits are at 9. Motion follows the fraction
 * of u; animation easing is supplied by buildHeroPath.
 */
function paintRollingDigit(
  ctx: FrameContext,
  x: number,
  baseline: number,
  font: number,
  cellWidth: number,
  place: number,
  u: number,
  blur: { scene: Scene; previousU: number } | null = null,
): void {
  const value = Math.floor(u / place) % 10;
  const fraction = columnFraction(place, u);

  const roll = font * ROLL_EM;
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, baseline - font * ROLL_CLIP_ABOVE_EM, cellWidth, font * (ROLL_CLIP_ABOVE_EM + ROLL_CLIP_BELOW_EM));
  ctx.clip();
  const draw = (offset: number) => {
    ctx.fillText(String(value), x, baseline - fraction * roll + offset);
    if (fraction > 0) ctx.fillText(String((value + 1) % 10), x, baseline + (1 - fraction) * roll + offset);
  };
  // The column's strip moved up by its change in rolled rows since the last frame; trail faded copies behind it. A column
  // that moved a row or more in one frame jumped to a new digit, which the eye cannot follow: like HIG's ladder, that is
  // drawn sharp, not smeared.
  const moved = blur ? -(columnPosition(place, u) - columnPosition(place, blur.previousU)) * roll : 0;
  if (blur && Math.abs(moved) < roll) {
    const travel = shutterTravel(blur.scene, moved);
    const alpha = ctx.globalAlpha;
    for (let index = DIGIT_BLUR_COPIES; index >= 1; index -= 1) {
      const copy = motionBlurCopy(travel, index, DIGIT_BLUR_COPIES);
      if (copy.opacity <= 0) continue;
      ctx.globalAlpha = (alpha * copy.opacity * BLUR_REFERENCE_COPIES) / DIGIT_BLUR_COPIES;
      draw(copy.offset * blurPointPx(blur.scene));
    }
    ctx.globalAlpha = alpha;
  }
  draw(0);
  ctx.restore();
}

/** How far a column has rolled within its digit: the fraction while every lower digit is at 9, else 0. */
function columnFraction(place: number, u: number): number {
  // The lowest place always rolls with the fraction.
  const carrying = Math.floor(u % place) === place - 1;
  return carrying ? u - Math.floor(u) : 0;
}

/** A column's continuous position in rolled rows (its digit plus the roll in progress), for its motion between frames. */
function columnPosition(place: number, u: number): number {
  return Math.floor(u / place) + columnFraction(place, u);
}

/**
 * Render percentage digits as equal-width rolling columns. Right-align to keep the percent sign
 * fixed as digit count changes.
 */
function paintHero(ctx: FrameContext, scene: Scene, pct: number, previousPct: number = pct): void {
  const font = scene.layout.heroFont;
  const baseline = scene.layout.heroBaseline;
  ctx.font = `800 ${font}px ${FONT_STACK}`;
  ctx.fillStyle = trendColor(pct);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';

  const text = formatPct(pct);
  const u = Math.abs(pct) * 100;
  // A sign change is a new figure, not motion: nothing smears across it.
  const previousU = Math.sign(previousPct) === Math.sign(pct) || previousPct === 0 || pct === 0 ? Math.abs(previousPct) * 100 : u;
  const blur = previousU !== u ? { scene, previousU } : null;
  const digitWidth = ctx.measureText('0').width;

  // Assign decimal places right-to-left before painting left-to-right.
  const places: number[] = [];
  let totalWidth = 0;
  let nextPlace = 1;
  for (let i = text.length - 1; i >= 0; i -= 1) {
    const ch = text[i];
    if (ch >= '0' && ch <= '9') {
      places[i] = nextPlace;
      nextPlace *= 10;
      totalWidth += digitWidth;
    } else {
      totalWidth += ctx.measureText(ch).width;
    }
  }

  const left = scene.size.width - scene.layout.pad - totalWidth;
  let x = left;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (ch >= '0' && ch <= '9') {
      paintRollingDigit(ctx, x, baseline, font, digitWidth, places[i], u, blur);
      x += digitWidth;
    } else {
      ctx.fillText(ch, x, baseline);
      x += ctx.measureText(ch).width;
    }
  }

  // Fade moving digits into the background at the roll band’s edges.
  const maskPx = font * MASK_EM;
  const bandTop = baseline - font * ROLL_CLIP_ABOVE_EM;
  const bandBottom = baseline + font * ROLL_CLIP_BELOW_EM;
  const top = ctx.createLinearGradient(0, bandTop, 0, bandTop + maskPx);
  top.addColorStop(0, `${GROUND}ff`);
  top.addColorStop(1, `${GROUND}00`);
  ctx.fillStyle = top;
  ctx.fillRect(left, bandTop, totalWidth, maskPx);
  const bottom = ctx.createLinearGradient(0, bandBottom - maskPx, 0, bandBottom);
  bottom.addColorStop(0, `${GROUND}00`);
  bottom.addColorStop(1, `${GROUND}ff`);
  ctx.fillStyle = bottom;
  ctx.fillRect(left, bandBottom - maskPx, totalWidth, maskPx);

  // Paint the caption after the masks to keep it undimmed.
  ctx.font = `600 ${44 * scene.layout.scale}px ${FONT_STACK}`;
  ctx.fillStyle = MUTED;
  ctx.textAlign = 'right';
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(scene.heroCaption, scene.size.width - scene.layout.pad, baseline + 84 * scene.layout.scale);
}

function paintChart(ctx: FrameContext, scene: Scene, index: number, pct: number, previousIndex: number = index): void {
  const points = revealedPoints(scene, index);
  const color = trendColor(pct);
  const { chart } = scene.layout;
  const baseline = chart.y + chart.height;

  // Anchor the fill gradient to the chart box so its scale does not change during reveal.
  ctx.beginPath();
  paintSmoothLine(ctx, points);
  ctx.lineTo(points[points.length - 1][0], baseline);
  ctx.lineTo(points[0][0], baseline);
  ctx.closePath();
  const wash = ctx.createLinearGradient(0, chart.y, 0, baseline);
  wash.addColorStop(0, `${color}20`);
  wash.addColorStop(1, `${color}00`);
  ctx.fillStyle = wash;
  ctx.fill();

  ctx.beginPath();
  paintSmoothLine(ctx, points);
  ctx.strokeStyle = color;
  ctx.lineWidth = scene.layout.lineWidth;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.stroke();

  // Inset the final tip dot so its ring remains inside the right edge.
  const tip = points[points.length - 1];
  const dotR = 14 * scene.layout.scale;
  const ringW = 5 * scene.layout.scale;
  const dotX = Math.min(tip[0], chart.x + chart.width - dotR - ringW);
  // The tip dot runs along the line as it is revealed: trail faded copies along the way it came.
  if (previousIndex !== index) {
    const before = revealedPoints(scene, previousIndex);
    const from = before[before.length - 1];
    const fromX = Math.min(from[0], chart.x + chart.width - dotR - ringW);
    const dx = dotX - fromX;
    const dy = tip[1] - from[1];
    const distance = Math.hypot(dx, dy);
    const travel = distance > 0 ? shutterTravel(scene, distance) : 0;
    const alpha = ctx.globalAlpha;
    for (let copyIndex = TIP_BLUR_COPIES; copyIndex >= 1; copyIndex -= 1) {
      const copy = motionBlurCopy(travel, copyIndex, TIP_BLUR_COPIES);
      if (copy.opacity <= 0) continue;
      // Offsets come back along the motion (negative for a positive travel), in phone points.
      const back = (copy.offset * blurPointPx(scene)) / distance;
      ctx.globalAlpha = (alpha * copy.opacity * BLUR_REFERENCE_COPIES) / TIP_BLUR_COPIES;
      ctx.beginPath();
      ctx.arc(dotX + dx * back, tip[1] + dy * back, dotR, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();
    }
    ctx.globalAlpha = alpha;
  }
  ctx.beginPath();
  ctx.arc(dotX, tip[1], dotR + ringW, 0, Math.PI * 2);
  ctx.fillStyle = GROUND;
  ctx.fill();
  ctx.beginPath();
  ctx.arc(dotX, tip[1], dotR, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();
}

/** Draw a dashed level and a label chip aligned to the requested edge. */
function paintLevelMarker(ctx: FrameContext, scene: Scene, price: number, label: string, side: 'left' | 'right'): void {
  if (!Number.isFinite(price)) return;
  const { chart } = scene.layout;
  const y = scene.yFor(price);

  ctx.save();
  ctx.setLineDash([scene.layout.dashWidth, scene.layout.dashWidth]);
  ctx.strokeStyle = `${MUTED}66`;
  ctx.lineWidth = 1.5 * scene.layout.scale;
  ctx.beginPath();
  ctx.moveTo(chart.x, y);
  ctx.lineTo(chart.x + chart.width, y);
  ctx.stroke();
  ctx.restore();

  // Give the label a background so it stays readable over the chart.
  const s = scene.layout.scale;
  ctx.font = `700 ${scene.layout.labelFont}px ${FONT_STACK}`;
  const text = `${label} ${formatPrice(price, scene.priceDecimals)}`;
  const textWidth = ctx.measureText(text).width;
  const chipHeight = scene.layout.labelFont + 24 * s;
  const chipWidth = textWidth + 40 * s;
  const chipX = side === 'left' ? scene.layout.pad : scene.size.width - scene.layout.pad - chipWidth;
  const chipCenterY = y - chipHeight / 2 - 10 * s;
  pillPath(ctx, chipX, chipCenterY - chipHeight / 2, chipWidth, chipHeight);
  ctx.fillStyle = `${GROUND}e6`;
  ctx.fill();
  ctx.strokeStyle = HAIRLINE;
  ctx.lineWidth = 1.5 * s;
  ctx.stroke();
  ctx.fillStyle = TEXT;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, chipX + chipWidth / 2, chipCenterY);
}

/** Place an anchor dot at the marker’s sampled candle, inset from horizontal edges. */
function paintAnchorDot(ctx: FrameContext, scene: Scene, index: number, color: string): void {
  const point = scene.points[Math.min(Math.max(index, 0), scene.points.length - 1)];
  if (!point) return;
  const dotR = 10 * scene.layout.scale;
  const ringW = 4 * scene.layout.scale;
  const x = Math.min(Math.max(point[0], dotR + ringW), scene.size.width - dotR - ringW);
  ctx.beginPath();
  ctx.arc(x, point[1], dotR + ringW, 0, Math.PI * 2);
  ctx.fillStyle = GROUND;
  ctx.fill();
  ctx.beginPath();
  ctx.arc(x, point[1], dotR, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();
}

/** Show a baseline and settling message for an empty series. */
function paintSettlingNote(ctx: FrameContext, scene: Scene): void {
  const { chart } = scene.layout;
  ctx.strokeStyle = HAIRLINE;
  ctx.lineWidth = 1.5 * scene.layout.scale;
  ctx.beginPath();
  ctx.moveTo(chart.x, chart.y + chart.height);
  ctx.lineTo(chart.x + chart.width, chart.y + chart.height);
  ctx.stroke();

  ctx.font = `500 ${scene.layout.noteFont}px ${FONT_STACK}`;
  ctx.fillStyle = MUTED;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('Price history still settling — check back shortly.', chart.x + chart.width / 2, chart.y + chart.height / 2);
}

/**
 * Repaint a frame from the scene schedule. Callers supply an integer frame; hero lookup floors
 * and clamps it.
 */
export function paintFrame(ctx: FrameContext, scene: Scene, frame: number): void {
  ctx.fillStyle = GROUND;
  ctx.fillRect(0, 0, scene.size.width, scene.size.height);

  const points = scene.points;
  const index = points.length > 0 ? scene.schedule.at(frame) : 0;
  const at = (f: number) => scene.heroPath[Math.min(Math.max(Math.floor(f), 0), scene.heroPath.length - 1)];
  const pct = at(frame);
  // The previous frame's state, for motion blur. The first frame has none and is drawn sharp.
  const previousPct = frame >= 1 ? at(frame - 1) : pct;
  const previousIndex = points.length > 0 && frame >= 1 ? scene.schedule.at(frame - 1) : index;

  if (points.length === 0) {
    paintWatermark(ctx, scene);
    paintHeader(ctx, scene);
    paintHero(ctx, scene, pct, previousPct);
    paintFooter(ctx, scene);
    paintSettlingNote(ctx, scene);
    return;
  }

  paintChart(ctx, scene, index, pct, previousIndex);
  paintWatermark(ctx, scene);
  paintHeader(ctx, scene);
  paintHero(ctx, scene, pct, previousPct);
  paintFooter(ctx, scene);
  // Reveal markers at their scheduled frames. Paint dots before chips so label backgrounds
  // cover overlaps.
  if (frame >= scene.schedule.entryFrame) {
    paintAnchorDot(ctx, scene, scene.entryIndex, TEXT);
  }
  if (frame >= scene.schedule.exitFrame) {
    // Suppress an exit anchor close to the final tip.
    const exitPoint = scene.points[Math.min(Math.max(scene.exitIndex, 0), points.length - 1)];
    const lastPoint = points[points.length - 1];
    const clearOfTip = Math.hypot(exitPoint[0] - lastPoint[0], exitPoint[1] - lastPoint[1]) > 56 * scene.layout.scale;
    if (clearOfTip) paintAnchorDot(ctx, scene, scene.exitIndex, trendColor(pct));
  }
  if (frame >= scene.schedule.entryFrame) paintLevelMarker(ctx, scene, scene.trade.entryPx, 'ENTRY', 'left');
  if (frame >= scene.schedule.exitFrame) paintLevelMarker(ctx, scene, scene.trade.exitPx, 'EXIT', 'right');
}
