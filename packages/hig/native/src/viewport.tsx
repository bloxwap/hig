import React, { forwardRef, useCallback, useImperativeHandle, useMemo, useRef, type ComponentType } from 'react';
import { StyleSheet, View, type NativeSyntheticEvent, type ViewProps } from 'react-native';
import { useColors, useReducedMotion } from './provider.js';
import { validateFeedWsUrl } from './safe-url.js';

const MAX_VIEWPORT_TARGETS = 64;
const MAX_VIEWPORT_LABELED_TARGETS = 30;
const MAX_VIEWPORT_LABEL_CHARS = 64;

export type HigFeedConnectionState = 'disconnected' | 'connecting' | 'connected' | 'reconnecting';
export type HigFeedQuoteSource = 'allMids' | 'bbo' | 'l2Book';
export type HigViewportDashStyle = 'fine' | 'medium' | 'barrier';
export type HigViewportCapsuleMode = 'price' | 'pnl' | 'percent';

export interface HigFeedQuote {
  mid: number;
  microprice: number;
  bid: number | null;
  ask: number | null;
  bidSz: number | null;
  askSz: number | null;
  bookTimeMs: number;
  updatedAtMs: number;
  source: HigFeedQuoteSource;
}

export interface HigFeedDepth {
  /** Bids descending `[px, sz]`, up to 5 levels. */
  bids: readonly (readonly [number, number])[];
  /** Asks ascending `[px, sz]`, up to 5 levels. */
  asks: readonly (readonly [number, number])[];
  timeMs: number;
  receivedAtMs: number;
}

export interface HigFeedGenerations {
  quotes: number;
  mids: number;
  depth: number;
}

export interface HigViewportTarget {
  /** Stable non-zero unsigned 32-bit target ID. */
  targetId: number;
  price: number;
  /** Hex `#RGB`, `#RRGGBB`, `#RRGGBBAA`, or packed RGBA8 uint32. */
  color: string | number;
  dashStyle?: HigViewportDashStyle;
  label?: string;
}

export interface HigViewportPosition {
  active: boolean;
  isShort?: boolean;
  breakEvenPx?: number | null;
  pnlUsd?: number | null;
  returnRatio?: number | null;
  capsuleMode?: HigViewportCapsuleMode;
  /**
   * Optional 120 Hz Rust-evaluated linear perp PnL/ROE coefficients:
   *   `netUsd = mark * pnlSlope + pnlOffset`
   *   `returnRatio = netUsd / (mark * marginPerPrice)`
   * When all three are finite, Rust evaluates live PnL & ROE directly from the
   * lock-free `AtomicPriceSlot` every GPU frame with zero JS prop commits.
   */
  pnlSlope?: number | null;
  pnlOffset?: number | null;
  marginPerPrice?: number | null;
}

export interface HigViewportInsets {
  left?: number;
  right?: number;
  topLabel?: number | null;
  bottomLabel?: number | null;
  pillWidth?: number;
}

export interface HigViewportTheme {
  background: string | number;
  nested: string | number;
  action: string | number;
  positive: string | number;
  negative: string | number;
  muted: string | number;
  foreground: string | number;
}

export interface HigViewportNumberFormat {
  group: string;
  decimal: string;
  currencyPrefix: string;
  currencySuffix: string;
  percentSuffix: string;
}

export interface HigTargetCrossEvent {
  targetId: number;
  direction: 'up' | 'down';
}

export interface HigFirstFrameEvent {
  timestampMs: number;
}

export interface HigViewportRef {
  /** Push a market price tick directly into the Rust viewport. Omit `timestampMs` to use the native monotonic clock. */
  pushPrice(price: number, snap?: boolean, timestampMs?: number | null): Promise<void>;
  /** Clear trail history and optionally seed a fresh coin price. */
  resetCoin(initialPrice?: number | null, timestampMs?: number | null): Promise<void>;
}

export interface HigViewportProps extends Omit<ViewProps, 'children'> {
  paused?: boolean;
  degen?: boolean;
  reducedMotion?: boolean;
  motionBlur?: boolean;
  outcomeMode?: boolean;
  /** Bind this viewport directly to the shared Rust `HigFeed` lock-free atomic price slot (default `true`). */
  bindSharedFeed?: boolean;
  position?: HigViewportPosition | null;
  targets?: readonly HigViewportTarget[];
  insets?: HigViewportInsets | null;
  theme?: Partial<HigViewportTheme>;
  numberFormat?: HigViewportNumberFormat | null;
  onTargetCross?: (event: HigTargetCrossEvent) => void;
  onFirstFramePainted?: (event: HigFirstFrameEvent) => void;
}

interface RawFeedQuote {
  mid: number;
  microprice: number;
  bid?: number;
  ask?: number;
  bidSz?: number;
  askSz?: number;
  bookTimeMs: number;
  updatedAtMs: number;
  source: number;
}

interface RawFeedDepth {
  bids: [number, number][];
  asks: [number, number][];
  timeMs: number;
  receivedAtMs: number;
}

interface RawHigViewportModule {
  isRustLinked(): boolean;
  startFeed(wsUrl: string | null, isTestnet: boolean | null): boolean;
  stopFeed(): void;
  setFeedActiveCoin(coin: string, preferMicroprice: boolean): void;
  setFeedDepthCoin?(coin: string | null): void;
  setFeedHip3Dexes?(dexes: string[]): void;
  setFeedWatchedCoins(coins: string[]): void;
  setFeedAppActive(active: boolean): void;
  getFeedMid(coin: string): number;
  getFeedMicroprice(coin: string): number;
  getFeedQuote?(coin: string): RawFeedQuote | null;
  getFeedDepth?(coin: string): RawFeedDepth | null;
  getFeedGenerations?(): number[];
  getFeedAllMids?(): Record<string, number>;
  getFeedConnectionState(): number;
}

interface NativeTargetPayload {
  targetId: number;
  price: number;
  colorRgba8: number;
  dashStyle: number;
  label?: string;
}

interface NativePositionPayload {
  active: boolean;
  isShort: boolean;
  breakEvenPx: number | null;
  pnlUsd: number | null;
  returnRatio: number | null;
  capsuleMode: number;
  pnlSlope: number | null;
  pnlOffset: number | null;
  marginPerPrice: number | null;
}

interface NativeThemePayload {
  background: number;
  nested: number;
  action: number;
  positive: number;
  negative: number;
  muted: number;
  foreground: number;
}

interface NativeViewportViewProps extends ViewProps {
  ref?: React.Ref<NativeViewportViewHandle>;
  paused?: boolean;
  degen?: boolean;
  reducedMotion?: boolean;
  motionBlur?: boolean;
  outcomeMode?: boolean;
  bindSharedFeed?: boolean;
  position?: NativePositionPayload | null;
  targets?: NativeTargetPayload[];
  insets?: HigViewportInsets | null;
  theme?: NativeThemePayload;
  numberFormat?: HigViewportNumberFormat | null;
  onTargetCross?: (event: NativeSyntheticEvent<HigTargetCrossEvent>) => void;
  onFirstFramePainted?: (event: NativeSyntheticEvent<HigFirstFrameEvent>) => void;
}

interface NativeViewportViewHandle {
  pushPrice?: (price: number, timestampMs: number | null, snap: boolean) => Promise<void>;
  resetCoin?: (initialPrice: number | null, timestampMs: number | null) => Promise<void>;
}

interface ExpoModulesCoreLike {
  requireOptionalNativeModule?: <T>(name: string) => T | null;
  requireNativeViewManager?: <P>(name: string) => ComponentType<P>;
  requireNativeView?: <P>(name: string) => ComponentType<P>;
}

function loadExpoModulesCore(): ExpoModulesCoreLike | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('expo-modules-core') as ExpoModulesCoreLike;
  } catch {
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      return require('expo') as ExpoModulesCoreLike;
    } catch {
      return null;
    }
  }
}

let cachedModule: RawHigViewportModule | null | undefined;
let cachedNativeView: ComponentType<NativeViewportViewProps> | null | undefined;

function getRawModule(): RawHigViewportModule | null {
  if (cachedModule !== undefined) return cachedModule;
  const core = loadExpoModulesCore();
  if (!core?.requireOptionalNativeModule) {
    cachedModule = null;
    return null;
  }
  try {
    cachedModule = core.requireOptionalNativeModule<RawHigViewportModule>('HigViewport') ?? null;
  } catch {
    cachedModule = null;
  }
  return cachedModule;
}

function getNativeViewportView(): ComponentType<NativeViewportViewProps> | null {
  if (cachedNativeView !== undefined) return cachedNativeView;
  if (!getRawModule()) {
    cachedNativeView = null;
    return null;
  }
  const core = loadExpoModulesCore();
  const factory = core?.requireNativeView ?? core?.requireNativeViewManager;
  if (!factory) {
    cachedNativeView = null;
    return null;
  }
  try {
    cachedNativeView = factory<NativeViewportViewProps>('HigViewport');
  } catch {
    cachedNativeView = null;
  }
  return cachedNativeView;
}

/** Parse `#RGB`, `#RGBA`, `#RRGGBB`, `#RRGGBBAA`, or a numeric RGBA8 value into an unsigned 32-bit `0xRRGGBBAA` integer. */
export function colorToRgba8(color: string | number, fallback = 0x00ff3fff): number {
  if (typeof color === 'number') {
    return Number.isFinite(color) ? color >>> 0 : fallback;
  }
  const trimmed = color.trim();
  if (!trimmed.startsWith('#')) return fallback;
  const hex = trimmed.slice(1);
  if (hex.length === 3 || hex.length === 4) {
    const r = Number.parseInt(hex[0]! + hex[0]!, 16);
    const g = Number.parseInt(hex[1]! + hex[1]!, 16);
    const b = Number.parseInt(hex[2]! + hex[2]!, 16);
    const a = hex.length === 4 ? Number.parseInt(hex[3]! + hex[3]!, 16) : 0xff;
    if ([r, g, b, a].some(Number.isNaN)) return fallback;
    return (((r << 24) | (g << 16) | (b << 8) | a) >>> 0);
  }
  if (hex.length === 6 || hex.length === 8) {
    const r = Number.parseInt(hex.slice(0, 2), 16);
    const g = Number.parseInt(hex.slice(2, 4), 16);
    const b = Number.parseInt(hex.slice(4, 6), 16);
    const a = hex.length === 8 ? Number.parseInt(hex.slice(6, 8), 16) : 0xff;
    if ([r, g, b, a].some(Number.isNaN)) return fallback;
    return (((r << 24) | (g << 16) | (b << 8) | a) >>> 0);
  }
  return fallback;
}

function dashStyleToCode(style: HigViewportDashStyle | undefined): number {
  if (style === 'fine') return 0;
  if (style === 'barrier') return 2;
  return 1;
}

function capsuleModeToCode(mode: HigViewportCapsuleMode | undefined): number {
  if (mode === 'pnl') return 1;
  if (mode === 'percent') return 2;
  return 0;
}

function connectionStateFromCode(code: number): HigFeedConnectionState {
  if (code === 1) return 'connecting';
  if (code === 2) return 'connected';
  if (code === 3) return 'reconnecting';
  return 'disconnected';
}

/** True when the Expo `HigViewport` native module is compiled into this binary. */
export function isHigViewportAvailable(): boolean {
  return getRawModule() !== null;
}

/** True when the native binary links `libhig_gpu.a` (Rust `wgpu` + `bloxwap-hyperliquid`). */
export function isHigViewportRustLinked(): boolean {
  const mod = getRawModule();
  if (!mod) return false;
  try {
    return mod.isRustLinked() === true;
  } catch {
    return false;
  }
}

function quoteSourceFromCode(code: number): HigFeedQuoteSource {
  if (code === 1) return 'bbo';
  if (code === 2) return 'l2Book';
  return 'allMids';
}

function finiteOrNull(value: number | undefined): number | null {
  return value != null && Number.isFinite(value) ? value : null;
}

/**
 * Shared mobile Hyperliquid market-data engine (`bloxwap-hyperliquid`).
 *
 * Streams main + HIP-3 `allMids`, active-coin `bbo`, and fast 5-level `l2Book` depth directly into
 * Rust, feeding `HigViewport` via a lock-free atomic slot at 120 Hz and serving coalesced numeric
 * quotes + depth to JS with zero wire `JSON.parse`.
 */
export const HigFeed = {
  isAvailable(): boolean {
    return isHigViewportRustLinked();
  },
  start(options?: { wsUrl?: string | null; isTestnet?: boolean | null }): boolean {
    const rawUrl = options?.wsUrl ?? null;
    let wsUrl: string | null = null;
    if (rawUrl !== null && rawUrl !== '') {
      const allowDevLoopback = (globalThis as { __DEV__?: boolean }).__DEV__ === true;
      wsUrl = validateFeedWsUrl(rawUrl, allowDevLoopback);
      if (wsUrl === null) return false;
    }
    const mod = getRawModule();
    if (!mod) return false;
    return mod.startFeed(wsUrl, options?.isTestnet ?? null);
  },
  stop(): void {
    getRawModule()?.stopFeed();
  },
  setActiveCoin(coin: string, preferMicroprice = true): void {
    getRawModule()?.setFeedActiveCoin(coin, preferMicroprice);
  },
  setDepthCoin(coin: string | null): void {
    getRawModule()?.setFeedDepthCoin?.(coin);
  },
  setHip3Dexes(dexes: readonly string[]): void {
    getRawModule()?.setFeedHip3Dexes?.([...dexes]);
  },
  setWatchedCoins(coins: readonly string[]): void {
    getRawModule()?.setFeedWatchedCoins([...coins]);
  },
  setAppActive(active: boolean): void {
    getRawModule()?.setFeedAppActive(active);
  },
  getMid(coin: string): number | null {
    const value = getRawModule()?.getFeedMid(coin);
    return value != null && Number.isFinite(value) ? value : null;
  },
  getMicroprice(coin: string): number | null {
    const value = getRawModule()?.getFeedMicroprice(coin);
    return value != null && Number.isFinite(value) ? value : null;
  },
  getQuote(coin: string): HigFeedQuote | null {
    const raw = getRawModule()?.getFeedQuote?.(coin);
    if (!raw || !Number.isFinite(raw.mid)) return null;
    return {
      mid: raw.mid,
      microprice: Number.isFinite(raw.microprice) ? raw.microprice : raw.mid,
      bid: finiteOrNull(raw.bid),
      ask: finiteOrNull(raw.ask),
      bidSz: finiteOrNull(raw.bidSz),
      askSz: finiteOrNull(raw.askSz),
      bookTimeMs: Number.isFinite(raw.bookTimeMs) ? raw.bookTimeMs : 0,
      updatedAtMs: Number.isFinite(raw.updatedAtMs) ? raw.updatedAtMs : 0,
      source: quoteSourceFromCode(raw.source),
    };
  },
  getDepth(coin: string): HigFeedDepth | null {
    const raw = getRawModule()?.getFeedDepth?.(coin);
    if (!raw) return null;
    return {
      bids: raw.bids ?? [],
      asks: raw.asks ?? [],
      timeMs: Number.isFinite(raw.timeMs) ? raw.timeMs : 0,
      receivedAtMs: Number.isFinite(raw.receivedAtMs) ? raw.receivedAtMs : 0,
    };
  },
  getGenerations(): HigFeedGenerations {
    const gens = getRawModule()?.getFeedGenerations?.();
    if (!gens || gens.length < 3) return { quotes: 0, mids: 0, depth: 0 };
    return {
      quotes: gens[0] ?? 0,
      mids: gens[1] ?? 0,
      depth: gens[2] ?? 0,
    };
  },
  getAllMids(): Record<string, number> {
    return getRawModule()?.getFeedAllMids?.() ?? {};
  },
  getConnectionState(): HigFeedConnectionState {
    const mod = getRawModule();
    if (!mod) return 'disconnected';
    return connectionStateFromCode(mod.getFeedConnectionState());
  },
};

/**
 * Native 120 Hz Rust + `wgpu` trading viewport (`CAMetalLayer` Display P3 on iOS, `SurfaceView`
 * Vulkan/GLES on Android). Renders a static dark container when the native module is absent.
 */
export const HigViewport = forwardRef<HigViewportRef, HigViewportProps>(function HigViewport(
  {
    paused = false,
    degen = true,
    reducedMotion,
    motionBlur = true,
    outcomeMode = false,
    bindSharedFeed = true,
    position,
    targets,
    insets,
    theme,
    numberFormat,
    onTargetCross,
    onFirstFramePainted,
    style,
    ...rest
  },
  ref,
) {
  const colors = useColors();
  const envReducedMotion = useReducedMotion();
  const effectiveReducedMotion = reducedMotion ?? envReducedMotion;
  const nativeRef = useRef<NativeViewportViewHandle | null>(null);

  useImperativeHandle(
    ref,
    () => ({
      async pushPrice(price: number, snap = false, timestampMs: number | null = null) {
        await nativeRef.current?.pushPrice?.(price, timestampMs, snap);
      },
      async resetCoin(initialPrice: number | null = null, timestampMs: number | null = null) {
        await nativeRef.current?.resetCoin?.(initialPrice, timestampMs);
      },
    }),
    [],
  );

  const nativeTheme = useMemo<NativeThemePayload>(
    () => ({
      background: colorToRgba8(theme?.background ?? colors.background, 0x0a0a0aff),
      nested: colorToRgba8(theme?.nested ?? colors.nested, 0x262626ff),
      action: colorToRgba8(theme?.action ?? colors.action, 0x00ff3fff),
      positive: colorToRgba8(theme?.positive ?? colors.up, 0x00ff3fff),
      negative: colorToRgba8(theme?.negative ?? colors.down, 0xff479cff),
      muted: colorToRgba8(theme?.muted ?? colors.muted, 0xa1a1a1ff),
      foreground: colorToRgba8(theme?.foreground ?? colors.text, 0xfafafaff),
    }),
    [colors, theme],
  );

  const nativePosition = useMemo<NativePositionPayload | null>(() => {
    if (!position) return null;
    return {
      active: position.active,
      isShort: position.isShort ?? false,
      breakEvenPx: position.breakEvenPx ?? null,
      pnlUsd: position.pnlUsd ?? null,
      returnRatio: position.returnRatio ?? null,
      capsuleMode: capsuleModeToCode(position.capsuleMode),
      pnlSlope: position.pnlSlope ?? null,
      pnlOffset: position.pnlOffset ?? null,
      marginPerPrice: position.marginPerPrice ?? null,
    };
  }, [position]);

  const nativeTargets = useMemo<NativeTargetPayload[]>(() => {
    if (!targets || targets.length === 0) return [];
    const out: NativeTargetPayload[] = [];
    let labeledCount = 0;
    for (const target of targets) {
      if (out.length >= MAX_VIEWPORT_TARGETS) break;
      if (!Number.isFinite(target.price) || target.price <= 0 || target.targetId <= 0) continue;
      const trimmedLabel = target.label?.trim().slice(0, MAX_VIEWPORT_LABEL_CHARS);
      const includeLabel = Boolean(trimmedLabel) && labeledCount < MAX_VIEWPORT_LABELED_TARGETS;
      if (includeLabel) labeledCount += 1;
      out.push({
        targetId: target.targetId >>> 0,
        price: target.price,
        colorRgba8: colorToRgba8(target.color, nativeTheme.action),
        dashStyle: dashStyleToCode(target.dashStyle),
        ...(includeLabel ? { label: trimmedLabel } : {}),
      });
    }
    return out;
  }, [targets, nativeTheme.action]);

  const handleTargetCross = useCallback(
    (event: NativeSyntheticEvent<HigTargetCrossEvent>) => {
      onTargetCross?.(event.nativeEvent);
    },
    [onTargetCross],
  );

  const handleFirstFrame = useCallback(
    (event: NativeSyntheticEvent<HigFirstFrameEvent>) => {
      onFirstFramePainted?.(event.nativeEvent);
    },
    [onFirstFramePainted],
  );

  const NativeView = getNativeViewportView();
  if (!NativeView) {
    return <View {...rest} style={[styles.fallback, { backgroundColor: colors.background }, style]} />;
  }

  return (
    <NativeView
      {...rest}
      ref={nativeRef}
      style={[styles.viewport, style]}
      paused={paused}
      degen={degen}
      reducedMotion={effectiveReducedMotion}
      motionBlur={motionBlur}
      outcomeMode={outcomeMode}
      bindSharedFeed={bindSharedFeed}
      position={nativePosition}
      targets={nativeTargets}
      insets={insets ?? null}
      theme={nativeTheme}
      numberFormat={numberFormat ?? null}
      onTargetCross={onTargetCross ? handleTargetCross : undefined}
      onFirstFramePainted={onFirstFramePainted ? handleFirstFrame : undefined}
    />
  );
});

const styles = StyleSheet.create({
  viewport: { flex: 1 },
  fallback: { flex: 1 },
});
