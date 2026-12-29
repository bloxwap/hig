//! Single authoritative native mobile market-data engine backed by `bloxwap-hyperliquid`.
//!
//! Owns one `WebSocketTransport` (`rustls-tls-webpki-roots` — zero OpenSSL, zero OkHttp),
//! subscribes to main + HIP-3 `allMids`, active-coin `bbo`, and fast 5-level `l2Book` depth,
//! feeds the active chart coin's microprice/mid directly into a lock-free `AtomicPriceSlot` for
//! `hig-gpu`'s 120 Hz render loop, and serves coalesced numeric snapshots + depth to JS
//! `trading-core` over JSI with zero Hermes wire `JSON.parse`.

use hyperliquid::api::subscription::{
    AllMidsEvent, AllMidsParams, BboEvent, BboParams, L2BookEvent, L2BookParams, L2Level,
};
use hyperliquid::{
    SubscribeOptions, Subscription, SubscriptionClient, SubscriptionTransport,
    WebSocketConnectionState, WebSocketTransport, WebSocketTransportOptions,
};
use parking_lot::{Mutex, RwLock};
use std::collections::{HashMap, HashSet};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Arc;
use std::time::{SystemTime, UNIX_EPOCH};
use tokio::runtime::{Builder, Runtime};
use tokio::sync::mpsc;

pub const QUOTE_SOURCE_ALL_MIDS: u8 = 0;
pub const QUOTE_SOURCE_BBO: u8 = 1;
pub const QUOTE_SOURCE_L2_BOOK: u8 = 2;

/// Maximum price levels retained per book side (matches `FAST_LANE_LEVELS = 5` in `trading-core`).
pub const MAX_DEPTH_LEVELS: usize = 5;

/// Cap concurrent fast `bbo`/`l2Book` subscriptions (active chart coin + open positions).
pub const MAX_FAST_SUBSCRIPTIONS: usize = 12;

/// HIP-3 (`dex:COIN`) and HIP-4 outcome (`#...`) markets use fast `l2Book` as their primary fast lane.
#[inline]
pub fn is_l2_fast_coin(coin: &str) -> bool {
    coin.contains(':') || coin.starts_with('#')
}

/// Lock-free atomic latest-price slot shared between `hig-feed` (Tokio WS thread) and
/// `hig-gpu` (`CADisplayLink` / `Choreographer` 120 Hz render thread).
#[derive(Debug, Default)]
pub struct AtomicPriceSlot {
    price_bits: AtomicU64,
    ts_ms_bits: AtomicU64,
    generation: AtomicU64,
}

impl AtomicPriceSlot {
    pub fn new() -> Self {
        Self {
            price_bits: AtomicU64::new(f64::NAN.to_bits()),
            ts_ms_bits: AtomicU64::new(0.0_f64.to_bits()),
            generation: AtomicU64::new(0),
        }
    }

    #[inline]
    pub fn store(&self, price: f64, ts_ms: f64) {
        if !price.is_finite() || price <= 0.0 {
            return;
        }
        self.price_bits.store(price.to_bits(), Ordering::Relaxed);
        self.ts_ms_bits.store(ts_ms.to_bits(), Ordering::Relaxed);
        self.generation.fetch_add(1, Ordering::Release);
    }

    #[inline]
    pub fn reset(&self) {
        self.price_bits
            .store(f64::NAN.to_bits(), Ordering::Relaxed);
        self.generation.fetch_add(1, Ordering::Release);
    }

    /// Returns `(price, ts_ms, generation)` if a valid price is stored.
    #[inline]
    pub fn load(&self) -> Option<(f64, f64, u64)> {
        let gen = self.generation.load(Ordering::Acquire);
        let px = f64::from_bits(self.price_bits.load(Ordering::Relaxed));
        let ts = f64::from_bits(self.ts_ms_bits.load(Ordering::Relaxed));
        if px.is_finite() && px > 0.0 {
            Some((px, ts, gen))
        } else {
            None
        }
    }
}

/// Latest quote state per coin maintained in memory under a monotonic watermark.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct CoinQuote {
    pub mid: f64,
    pub microprice: f64,
    pub bid: f64,
    pub ask: f64,
    pub bid_sz: f64,
    pub ask_sz: f64,
    /// Hyperliquid server timestamp in ms (`0.0` when only `allMids` has written this coin).
    pub book_time_ms: f64,
    /// Local Unix epoch ms when this quote was ingested.
    pub updated_at_ms: f64,
    /// `0` = allMids, `1` = bbo, `2` = l2Book.
    pub source: u8,
}

/// Coalesced quote item exported across JSI for watched coins.
#[derive(Debug, Clone, PartialEq)]
pub struct WatchedQuote {
    pub coin: String,
    pub mid: f64,
    pub microprice: f64,
    pub bid: f64,
    pub ask: f64,
    pub bid_sz: f64,
    pub ask_sz: f64,
    pub book_time_ms: f64,
    pub updated_at_ms: f64,
    pub source: u8,
}

/// Fast 5-level book snapshot maintained from `l2Book({ fast: true })`.
#[derive(Debug, Clone, PartialEq)]
pub struct DepthSnapshot {
    pub coin: String,
    /// Bids descending `(px, sz)`, up to 5 levels.
    pub bids: Vec<(f64, f64)>,
    /// Asks ascending `(px, sz)`, up to 5 levels.
    pub asks: Vec<(f64, f64)>,
    /// Hyperliquid server frame timestamp in ms.
    pub time_ms: f64,
    /// Local Unix epoch ms when received.
    pub received_at_ms: f64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[repr(u8)]
pub enum FeedConnectionState {
    Disconnected = 0,
    Connecting = 1,
    Connected = 2,
    Reconnecting = 3,
}

impl From<WebSocketConnectionState> for FeedConnectionState {
    fn from(s: WebSocketConnectionState) -> Self {
        match s {
            WebSocketConnectionState::Connecting => Self::Connecting,
            WebSocketConnectionState::Connected => Self::Connected,
            WebSocketConnectionState::Reconnecting => Self::Reconnecting,
            WebSocketConnectionState::Disconnected => Self::Disconnected,
        }
    }
}

/// Pure volume-weighted microprice + top-of-book parser matching `@workspace/trading-core`.
/// Returns `(mid, microprice, bid_px, ask_px, bid_sz, ask_sz)` (with `NaN` for missing sides).
pub fn compute_top_prices(
    bid_lvl: Option<&L2Level>,
    ask_lvl: Option<&L2Level>,
) -> Option<(f64, f64, f64, f64, f64, f64)> {
    let bid_px = bid_lvl
        .and_then(|l| l.px.parse::<f64>().ok())
        .filter(|v| v.is_finite() && *v > 0.0);
    let ask_px = ask_lvl
        .and_then(|l| l.px.parse::<f64>().ok())
        .filter(|v| v.is_finite() && *v > 0.0);
    let bid_sz = bid_lvl
        .and_then(|l| l.sz.parse::<f64>().ok())
        .filter(|v| v.is_finite() && *v > 0.0);
    let ask_sz = ask_lvl
        .and_then(|l| l.sz.parse::<f64>().ok())
        .filter(|v| v.is_finite() && *v > 0.0);

    match (bid_px, ask_px) {
        (Some(bid), Some(ask)) => {
            let mid = bid * 0.5 + ask * 0.5;
            if !mid.is_finite() {
                return None;
            }
            let bsz = bid_sz.unwrap_or(0.0);
            let asz = ask_sz.unwrap_or(0.0);
            let max_sz = bsz.max(asz);
            let micro = if max_sz > 0.0 && ask >= bid {
                let wb = bsz / max_sz;
                let wa = asz / max_sz;
                let w_sum = wb + wa;
                let candidate = bid + (ask - bid) * (wb / w_sum);
                if candidate.is_finite() {
                    candidate
                } else {
                    mid
                }
            } else {
                mid
            };
            Some((
                mid,
                micro,
                bid,
                ask,
                bid_sz.unwrap_or(f64::NAN),
                ask_sz.unwrap_or(f64::NAN),
            ))
        }
        (Some(bid), None) => Some((bid, bid, bid, f64::NAN, bid_sz.unwrap_or(f64::NAN), f64::NAN)),
        (None, Some(ask)) => Some((ask, ask, f64::NAN, ask, f64::NAN, ask_sz.unwrap_or(f64::NAN))),
        (None, None) => None,
    }
}

/// Pure volume-weighted microprice helper for `BboEvent`.
pub fn compute_bbo_prices(event: &BboEvent) -> Option<(f64, f64, f64, f64, f64, f64)> {
    compute_top_prices(event.bbo[0].as_ref(), event.bbo[1].as_ref())
}

fn parse_depth_side(levels: &[L2Level]) -> Vec<(f64, f64)> {
    let mut out = Vec::with_capacity(levels.len().min(MAX_DEPTH_LEVELS));
    for lvl in levels.iter().take(MAX_DEPTH_LEVELS) {
        let Ok(px) = lvl.px.parse::<f64>() else {
            continue;
        };
        let Ok(sz) = lvl.sz.parse::<f64>() else {
            continue;
        };
        if px.is_finite() && sz.is_finite() && px > 0.0 && sz > 0.0 {
            out.push((px, sz));
        }
    }
    out
}

#[inline]
fn now_epoch_ms() -> f64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0.0, |d| d.as_secs_f64() * 1000.0)
}

#[derive(Debug)]
struct ActiveTarget {
    coin: String,
    prefer_microprice: bool,
}

#[derive(Debug)]
enum FeedCommand {
    SetActiveCoin(String),
    SetDepthCoin(Option<String>),
    SetWatchedCoins(Vec<String>),
    SetHip3Dexes(Vec<String>),
    SetAppActive(bool),
    Reconnect,
    Shutdown,
}

/// Shared feed state accessible synchronously from both the 120 Hz render loop and JSI.
pub struct HigFeedShared {
    quotes: RwLock<HashMap<String, CoinQuote>>,
    depths: RwLock<HashMap<String, DepthSnapshot>>,
    active: RwLock<Option<ActiveTarget>>,
    depth_coin: RwLock<Option<String>>,
    watched: RwLock<Vec<String>>,
    hip3_dexes: RwLock<Vec<String>>,
    active_slot: Arc<AtomicPriceSlot>,
    quotes_generation: AtomicU64,
    mids_generation: AtomicU64,
    depth_generation: AtomicU64,
    conn_state: AtomicU64,
    app_active: AtomicBool,
}

impl HigFeedShared {
    pub fn new() -> Self {
        Self {
            quotes: RwLock::new(HashMap::with_capacity(512)),
            depths: RwLock::new(HashMap::with_capacity(8)),
            active: RwLock::new(None),
            depth_coin: RwLock::new(None),
            watched: RwLock::new(Vec::with_capacity(32)),
            hip3_dexes: RwLock::new(Vec::new()),
            active_slot: Arc::new(AtomicPriceSlot::new()),
            quotes_generation: AtomicU64::new(0),
            mids_generation: AtomicU64::new(0),
            depth_generation: AtomicU64::new(0),
            conn_state: AtomicU64::new(FeedConnectionState::Disconnected as u64),
            app_active: AtomicBool::new(true),
        }
    }

    pub fn active_price_slot(&self) -> Arc<AtomicPriceSlot> {
        Arc::clone(&self.active_slot)
    }

    pub fn connection_state(&self) -> FeedConnectionState {
        match self.conn_state.load(Ordering::Acquire) {
            1 => FeedConnectionState::Connecting,
            2 => FeedConnectionState::Connected,
            3 => FeedConnectionState::Reconnecting,
            _ => FeedConnectionState::Disconnected,
        }
    }

    pub fn quotes_generation(&self) -> u64 {
        self.quotes_generation.load(Ordering::Acquire)
    }

    pub fn mids_generation(&self) -> u64 {
        self.mids_generation.load(Ordering::Acquire)
    }

    pub fn depth_generation(&self) -> u64 {
        self.depth_generation.load(Ordering::Acquire)
    }

    pub fn get_quote(&self, coin: &str) -> Option<CoinQuote> {
        self.quotes.read().get(coin).copied()
    }

    pub fn get_depth(&self, coin: &str) -> Option<DepthSnapshot> {
        self.depths.read().get(coin).cloned()
    }

    pub fn get_mid(&self, coin: &str) -> f64 {
        self.quotes.read().get(coin).map_or(f64::NAN, |q| q.mid)
    }

    pub fn get_microprice(&self, coin: &str) -> f64 {
        self.quotes
            .read()
            .get(coin)
            .map_or(f64::NAN, |q| q.microprice)
    }

    pub fn set_watched_coins(&self, coins: Vec<String>) {
        *self.watched.write() = coins;
        self.quotes_generation.fetch_add(1, Ordering::Release);
    }

    /// Snapshot only watched coins for coalesced JSI delivery to JS `trading-core`.
    pub fn snapshot_watched(&self) -> (u64, Vec<WatchedQuote>) {
        let gen = self.quotes_generation.load(Ordering::Acquire);
        let watched = self.watched.read();
        let quotes = self.quotes.read();
        let mut out = Vec::with_capacity(watched.len());
        for coin in watched.iter() {
            if let Some(q) = quotes.get(coin) {
                out.push(WatchedQuote {
                    coin: coin.clone(),
                    mid: q.mid,
                    microprice: q.microprice,
                    bid: q.bid,
                    ask: q.ask,
                    bid_sz: q.bid_sz,
                    ask_sz: q.ask_sz,
                    book_time_ms: q.book_time_ms,
                    updated_at_ms: q.updated_at_ms,
                    source: q.source,
                });
            }
        }
        (gen, out)
    }

    /// Snapshot all known mids (main + HIP-3 dexes) when JS explicitly subscribes to `allMids`.
    pub fn snapshot_all_mids(&self) -> (u64, Vec<(String, f64)>) {
        let gen = self.mids_generation.load(Ordering::Acquire);
        let quotes = self.quotes.read();
        let mut out = Vec::with_capacity(quotes.len());
        for (coin, q) in quotes.iter() {
            if q.mid.is_finite() && q.mid > 0.0 {
                out.push((coin.clone(), q.mid));
            }
        }
        (gen, out)
    }

    /// Ingest an `allMids` update (main or HIP-3 dex) from `bloxwap-hyperliquid`.
    pub fn ingest_all_mids(&self, event: &AllMidsEvent, ts_ms: f64) {
        let active_coin = self
            .active
            .read()
            .as_ref()
            .map(|a| (a.coin.clone(), a.prefer_microprice));
        let mut quotes = self.quotes.write();
        let mut active_price_to_publish: Option<f64> = None;

        for (coin, px_str) in &event.mids {
            let Ok(mid) = px_str.parse::<f64>() else {
                continue;
            };
            if !mid.is_finite() || mid <= 0.0 {
                continue;
            }
            let entry = quotes.entry(coin.clone()).or_insert(CoinQuote {
                mid,
                microprice: mid,
                bid: f64::NAN,
                ask: f64::NAN,
                bid_sz: f64::NAN,
                ask_sz: f64::NAN,
                book_time_ms: 0.0,
                updated_at_ms: ts_ms,
                source: QUOTE_SOURCE_ALL_MIDS,
            });
            // Keep fresher fast-lane mids if a live book tick arrived within the last 2 seconds.
            let fresh_book = entry.source != QUOTE_SOURCE_ALL_MIDS
                && (ts_ms - entry.updated_at_ms).abs() < 2_000.0;
            if !fresh_book {
                entry.mid = mid;
                if !entry.bid.is_finite() || !entry.ask.is_finite() {
                    entry.microprice = mid;
                }
                entry.updated_at_ms = ts_ms;
                if entry.source == QUOTE_SOURCE_ALL_MIDS {
                    entry.book_time_ms = 0.0;
                }
            }

            if let Some((ref active_name, prefer_micro)) = active_coin {
                if active_name == coin && !fresh_book && (!prefer_micro || !entry.bid.is_finite()) {
                    active_price_to_publish = Some(mid);
                }
            }
        }
        drop(quotes);

        if let Some(px) = active_price_to_publish {
            self.active_slot.store(px, ts_ms);
        }
        self.mids_generation.fetch_add(1, Ordering::Release);
        self.quotes_generation.fetch_add(1, Ordering::Release);
    }

    /// Ingest a fast `bbo` tick for the active coin and immediately publish to the atomic slot.
    pub fn ingest_bbo(&self, event: &BboEvent, now_ms: f64) {
        let Some((mid, micro, bid, ask, bid_sz, ask_sz)) = compute_bbo_prices(event) else {
            return;
        };
        let book_time_ms = if event.time > 0 {
            event.time as f64
        } else {
            now_ms
        };

        {
            let mut quotes = self.quotes.write();
            quotes.insert(
                event.coin.clone(),
                CoinQuote {
                    mid,
                    microprice: micro,
                    bid,
                    ask,
                    bid_sz,
                    ask_sz,
                    book_time_ms,
                    updated_at_ms: now_ms,
                    source: QUOTE_SOURCE_BBO,
                },
            );
        }

        if let Some(ref active) = *self.active.read() {
            if active.coin == event.coin {
                let chosen = if active.prefer_microprice { micro } else { mid };
                self.active_slot.store(chosen, now_ms);
            }
        }
        self.mids_generation.fetch_add(1, Ordering::Release);
        self.quotes_generation.fetch_add(1, Ordering::Release);
    }

    /// Ingest a fast 5-level `l2Book` frame (HIP-3/outcome fast lane OR main-perp depth lane).
    pub fn ingest_l2_book(&self, event: &L2BookEvent, now_ms: f64) {
        let book_time_ms = if event.time > 0 {
            event.time as f64
        } else {
            now_ms
        };
        let bids = parse_depth_side(&event.levels[0]);
        let asks = parse_depth_side(&event.levels[1]);

        {
            let mut depths = self.depths.write();
            depths.insert(
                event.coin.clone(),
                DepthSnapshot {
                    coin: event.coin.clone(),
                    bids,
                    asks,
                    time_ms: book_time_ms,
                    received_at_ms: now_ms,
                },
            );
        }
        self.depth_generation.fetch_add(1, Ordering::Release);

        let Some((mid, micro, bid, ask, bid_sz, ask_sz)) =
            compute_top_prices(event.levels[0].first(), event.levels[1].first())
        else {
            return;
        };

        let mut publish_to_slot = false;
        {
            let mut quotes = self.quotes.write();
            let preserve_newer_bbo = quotes.get(&event.coin).is_some_and(|existing| {
                existing.source == QUOTE_SOURCE_BBO
                    && existing.book_time_ms > book_time_ms
                    && (now_ms - existing.updated_at_ms) < 2_000.0
            });
            if !preserve_newer_bbo {
                quotes.insert(
                    event.coin.clone(),
                    CoinQuote {
                        mid,
                        microprice: micro,
                        bid,
                        ask,
                        bid_sz,
                        ask_sz,
                        book_time_ms,
                        updated_at_ms: now_ms,
                        source: QUOTE_SOURCE_L2_BOOK,
                    },
                );
                publish_to_slot = true;
            }
        }

        if publish_to_slot {
            if let Some(ref active) = *self.active.read() {
                if active.coin == event.coin {
                    let chosen = if active.prefer_microprice { micro } else { mid };
                    self.active_slot.store(chosen, now_ms);
                }
            }
        }
        self.mids_generation.fetch_add(1, Ordering::Release);
        self.quotes_generation.fetch_add(1, Ordering::Release);
    }

    fn seed_active_slot_from_cache(&self, coin: &str, prefer_microprice: bool) {
        if let Some(q) = self.quotes.read().get(coin).copied() {
            let px = if prefer_microprice && q.microprice.is_finite() && q.microprice > 0.0 {
                q.microprice
            } else {
                q.mid
            };
            self.active_slot.store(px, now_epoch_ms());
        } else {
            self.active_slot.reset();
        }
    }
}

impl Default for HigFeedShared {
    fn default() -> Self {
        Self::new()
    }
}

/// Configuration for [`HigFeedEngine`].
#[derive(Debug, Clone)]
pub struct HigFeedConfig {
    /// Custom WS URL (from `configure-trading-core.ts` `liveWsUrl`), or `None` for Hyperliquid mainnet.
    pub ws_url: Option<String>,
    /// Optional explicit testnet toggle.
    pub is_testnet: Option<bool>,
}

impl Default for HigFeedConfig {
    fn default() -> Self {
        Self {
            ws_url: None,
            is_testnet: None,
        }
    }
}

/// Validates a custom WebSocket URL with an explicit loopback cleartext policy.
///
/// Requires `wss://` with a valid host and no embedded credentials or control characters.
/// Cleartext `ws://` is permitted only when `allow_dev_loopback` is true and the host is loopback
/// (`127.0.0.1`, `::1`, or `localhost`).
pub fn validate_ws_url_with_policy(raw: &str, allow_dev_loopback: bool) -> std::io::Result<String> {
    if raw.is_empty() || raw.bytes().any(|b| b <= 0x20 || b == 0x7f) {
        return Err(std::io::Error::new(
            std::io::ErrorKind::InvalidInput,
            "invalid WebSocket URL: empty or contains whitespace/control characters",
        ));
    }
    let parsed = url::Url::parse(raw).map_err(|e| {
        std::io::Error::new(
            std::io::ErrorKind::InvalidInput,
            format!("invalid WebSocket URL: {e}"),
        )
    })?;
    if !parsed.username().is_empty() || parsed.password().is_some() {
        return Err(std::io::Error::new(
            std::io::ErrorKind::InvalidInput,
            "WebSocket URL must not contain userinfo credentials",
        ));
    }
    let Some(host) = parsed.host() else {
        return Err(std::io::Error::new(
            std::io::ErrorKind::InvalidInput,
            "WebSocket URL must include a host",
        ));
    };
    match parsed.scheme() {
        "wss" => Ok(raw.to_owned()),
        "ws" if allow_dev_loopback => {
            let is_loopback = match host {
                url::Host::Ipv4(ip) => ip.is_loopback(),
                url::Host::Ipv6(ip) => ip.is_loopback(),
                url::Host::Domain(d) => d.eq_ignore_ascii_case("localhost"),
            };
            if is_loopback {
                Ok(raw.to_owned())
            } else {
                Err(std::io::Error::new(
                    std::io::ErrorKind::InvalidInput,
                    "cleartext ws:// is only allowed for loopback hosts in debug builds",
                ))
            }
        }
        _ => Err(std::io::Error::new(
            std::io::ErrorKind::InvalidInput,
            "WebSocket URL must use the wss:// scheme",
        )),
    }
}

/// Validates a custom WebSocket URL using the build's default policy (`wss://`, or loopback `ws://`
/// under `cfg(debug_assertions)`).
pub fn validate_ws_url(raw: &str) -> std::io::Result<String> {
    validate_ws_url_with_policy(raw, cfg!(debug_assertions))
}

/// Top-level native Hyperliquid feed controller owned by `HigViewportModule`.
pub struct HigFeedEngine {
    shared: Arc<HigFeedShared>,
    cmd_tx: mpsc::UnboundedSender<FeedCommand>,
    runtime: Mutex<Option<Runtime>>,
}

impl HigFeedEngine {
    pub fn start(mut config: HigFeedConfig) -> std::io::Result<Self> {
        if let Some(ref raw_url) = config.ws_url {
            config.ws_url = Some(validate_ws_url(raw_url)?);
        }

        let runtime = Builder::new_multi_thread()
            .worker_threads(2)
            .thread_name("hig-feed")
            .enable_all()
            .build()?;

        let shared = Arc::new(HigFeedShared::new());
        let (cmd_tx, cmd_rx) = mpsc::unbounded_channel();

        let shared_task = Arc::clone(&shared);
        runtime.spawn(async move {
            run_feed_loop(config, shared_task, cmd_rx).await;
        });

        Ok(Self {
            shared,
            cmd_tx,
            runtime: Mutex::new(Some(runtime)),
        })
    }

    pub fn shared(&self) -> Arc<HigFeedShared> {
        Arc::clone(&self.shared)
    }

    pub fn active_price_slot(&self) -> Arc<AtomicPriceSlot> {
        self.shared.active_price_slot()
    }

    pub fn set_active_coin(&self, coin: impl Into<String>, prefer_microprice: bool) {
        let coin = coin.into();
        *self.shared.active.write() = Some(ActiveTarget {
            coin: coin.clone(),
            prefer_microprice,
        });
        self.shared
            .seed_active_slot_from_cache(&coin, prefer_microprice);
        let _ = self.cmd_tx.send(FeedCommand::SetActiveCoin(coin));
    }

    pub fn set_depth_coin(&self, coin: Option<String>) {
        let cleaned = coin.filter(|c| !c.is_empty());
        *self.shared.depth_coin.write() = cleaned.clone();
        let _ = self.cmd_tx.send(FeedCommand::SetDepthCoin(cleaned));
    }

    pub fn set_hip3_dexes(&self, dexes: Vec<String>) {
        let mut deduped = Vec::with_capacity(dexes.len());
        for d in dexes {
            if !d.is_empty() && !deduped.contains(&d) {
                deduped.push(d);
            }
        }
        *self.shared.hip3_dexes.write() = deduped.clone();
        let _ = self.cmd_tx.send(FeedCommand::SetHip3Dexes(deduped));
    }

    pub fn set_watched_coins(&self, coins: Vec<String>) {
        let mut deduped = Vec::with_capacity(coins.len());
        for c in coins {
            if !c.is_empty() && !deduped.contains(&c) {
                deduped.push(c);
            }
        }
        self.shared.set_watched_coins(deduped.clone());
        let _ = self.cmd_tx.send(FeedCommand::SetWatchedCoins(deduped));
    }

    pub fn set_app_active(&self, active: bool) {
        self.shared.app_active.store(active, Ordering::Release);
        let _ = self.cmd_tx.send(FeedCommand::SetAppActive(active));
    }

    pub fn on_network_change(&self) {
        let _ = self.cmd_tx.send(FeedCommand::Reconnect);
    }

    pub fn get_mid(&self, coin: &str) -> f64 {
        self.shared.get_mid(coin)
    }

    pub fn get_microprice(&self, coin: &str) -> f64 {
        self.shared.get_microprice(coin)
    }

    pub fn get_quote(&self, coin: &str) -> Option<CoinQuote> {
        self.shared.get_quote(coin)
    }

    pub fn get_depth(&self, coin: &str) -> Option<DepthSnapshot> {
        self.shared.get_depth(coin)
    }

    pub fn quotes_generation(&self) -> u64 {
        self.shared.quotes_generation()
    }

    pub fn mids_generation(&self) -> u64 {
        self.shared.mids_generation()
    }

    pub fn depth_generation(&self) -> u64 {
        self.shared.depth_generation()
    }

    pub fn connection_state(&self) -> FeedConnectionState {
        self.shared.connection_state()
    }

    pub fn snapshot_watched(&self) -> (u64, Vec<WatchedQuote>) {
        self.shared.snapshot_watched()
    }

    pub fn snapshot_all_mids(&self) -> (u64, Vec<(String, f64)>) {
        self.shared.snapshot_all_mids()
    }

    pub fn shutdown(&self) {
        let _ = self.cmd_tx.send(FeedCommand::Shutdown);
        if let Some(rt) = self.runtime.lock().take() {
            // Avoid blocking the caller thread (e.g. UI/JS thread) for 500ms waiting on WS teardown.
            rt.shutdown_background();
        }
    }
}

impl Drop for HigFeedEngine {
    fn drop(&mut self) {
        self.shutdown();
    }
}

struct FeedConnection {
    ws: Arc<WebSocketTransport>,
    subs: Arc<SubscriptionClient>,
    mids_subs: HashMap<String, Arc<Subscription>>,
    bbo_subs: HashMap<String, Arc<Subscription>>,
    l2_subs: HashMap<String, Arc<Subscription>>,
    state_task: tokio::task::JoinHandle<()>,
}

impl FeedConnection {
    async fn sync_mids(&mut self, shared: &Arc<HigFeedShared>, dexes: &[String]) {
        let mut desired: HashSet<String> = HashSet::with_capacity(dexes.len() + 1);
        desired.insert(String::new());
        for dex in dexes {
            if !dex.is_empty() {
                desired.insert(dex.clone());
            }
        }

        let to_remove: Vec<String> = self
            .mids_subs
            .keys()
            .filter(|k| !desired.contains(*k))
            .cloned()
            .collect();
        if !to_remove.is_empty() {
            let mut unsubs = tokio::task::JoinSet::new();
            for key in to_remove {
                if let Some(sub) = self.mids_subs.remove(&key) {
                    unsubs.spawn(async move {
                        let _ = sub.unsubscribe().await;
                    });
                }
            }
            while unsubs.join_next().await.is_some() {}
        }

        let mut pending = tokio::task::JoinSet::new();
        for key in desired {
            if self.mids_subs.contains_key(&key) {
                continue;
            }
            let params = if key.is_empty() {
                AllMidsParams::default()
            } else {
                AllMidsParams::with_dex(key.clone())
            };
            let mids_shared = Arc::clone(shared);
            let subs = Arc::clone(&self.subs);
            pending.spawn(async move {
                let res = subs
                    .all_mids(
                        params,
                        move |ev| {
                            mids_shared.ingest_all_mids(&ev, now_epoch_ms());
                        },
                        SubscribeOptions::default(),
                    )
                    .await;
                (key, res)
            });
        }
        while let Some(joined) = pending.join_next().await {
            if let Ok((key, Ok(sub))) = joined {
                self.mids_subs.insert(key, sub);
            }
        }
    }

    async fn sync_fast_and_depth(
        &mut self,
        shared: &Arc<HigFeedShared>,
        active_coin: Option<&str>,
        depth_coin: Option<&str>,
        watched_coins: &[String],
    ) {
        let mut desired_bbo: HashSet<String> = HashSet::new();
        let mut desired_l2: HashSet<String> = HashSet::new();

        // Always prioritize the active chart coin and explicit depth coin first.
        if let Some(coin) = active_coin.filter(|c| !c.is_empty()) {
            if is_l2_fast_coin(coin) {
                desired_l2.insert(coin.to_owned());
            } else {
                desired_bbo.insert(coin.to_owned());
            }
        }
        if let Some(coin) = depth_coin.filter(|c| !c.is_empty()) {
            desired_l2.insert(coin.to_owned());
        }
        // Also subscribe fast lanes for watched/held open-position coins so equity & position
        // cards roll at real-time bbo speed even when viewing a different chart coin.
        for coin in watched_coins {
            if coin.is_empty() {
                continue;
            }
            if is_l2_fast_coin(coin) {
                if desired_l2.len() < MAX_FAST_SUBSCRIPTIONS {
                    desired_l2.insert(coin.clone());
                }
            } else if desired_bbo.len() < MAX_FAST_SUBSCRIPTIONS {
                desired_bbo.insert(coin.clone());
            }
        }

        let bbo_remove: Vec<String> = self
            .bbo_subs
            .keys()
            .filter(|k| !desired_bbo.contains(*k))
            .cloned()
            .collect();
        let l2_remove: Vec<String> = self
            .l2_subs
            .keys()
            .filter(|k| !desired_l2.contains(*k))
            .cloned()
            .collect();
        if !bbo_remove.is_empty() || !l2_remove.is_empty() {
            let mut unsubs = tokio::task::JoinSet::new();
            for coin in bbo_remove {
                if let Some(sub) = self.bbo_subs.remove(&coin) {
                    unsubs.spawn(async move {
                        let _ = sub.unsubscribe().await;
                    });
                }
            }
            for coin in l2_remove {
                if let Some(sub) = self.l2_subs.remove(&coin) {
                    unsubs.spawn(async move {
                        let _ = sub.unsubscribe().await;
                    });
                }
            }
            while unsubs.join_next().await.is_some() {}
        }

        let mut pending_bbo = tokio::task::JoinSet::new();
        for coin in desired_bbo {
            if self.bbo_subs.contains_key(&coin) {
                continue;
            }
            let bbo_shared = Arc::clone(shared);
            let subs = Arc::clone(&self.subs);
            pending_bbo.spawn(async move {
                let res = subs
                    .bbo(
                        BboParams::new(coin.clone()),
                        move |ev| {
                            bbo_shared.ingest_bbo(&ev, now_epoch_ms());
                        },
                        SubscribeOptions::default(),
                    )
                    .await;
                (coin, res)
            });
        }

        let mut pending_l2 = tokio::task::JoinSet::new();
        for coin in desired_l2 {
            if self.l2_subs.contains_key(&coin) {
                continue;
            }
            let l2_shared = Arc::clone(shared);
            let subs = Arc::clone(&self.subs);
            pending_l2.spawn(async move {
                let params = L2BookParams {
                    coin: coin.clone(),
                    n_sig_figs: None,
                    mantissa: None,
                    fast: Some(true),
                };
                let res = subs
                    .l2_book(
                        params,
                        move |ev| {
                            l2_shared.ingest_l2_book(&ev, now_epoch_ms());
                        },
                        SubscribeOptions::default(),
                    )
                    .await;
                (coin, res)
            });
        }

        while let Some(joined) = pending_bbo.join_next().await {
            if let Ok((coin, Ok(sub))) = joined {
                self.bbo_subs.insert(coin, sub);
            }
        }
        while let Some(joined) = pending_l2.join_next().await {
            if let Ok((coin, Ok(sub))) = joined {
                self.l2_subs.insert(coin, sub);
            }
        }
    }

    async fn close(self, shared: &Arc<HigFeedShared>) {
        let mut unsubs = tokio::task::JoinSet::new();
        for (_, sub) in self.bbo_subs {
            unsubs.spawn(async move {
                let _ = sub.unsubscribe().await;
            });
        }
        for (_, sub) in self.l2_subs {
            unsubs.spawn(async move {
                let _ = sub.unsubscribe().await;
            });
        }
        for (_, sub) in self.mids_subs {
            unsubs.spawn(async move {
                let _ = sub.unsubscribe().await;
            });
        }
        while unsubs.join_next().await.is_some() {}
        self.ws.close().await;
        self.state_task.abort();
        shared
            .conn_state
            .store(FeedConnectionState::Disconnected as u64, Ordering::Release);
    }
}

async fn connect_and_subscribe(
    config: &HigFeedConfig,
    shared: &Arc<HigFeedShared>,
    active_coin: Option<&str>,
    depth_coin: Option<&str>,
    watched_coins: &[String],
    hip3_dexes: &[String],
) -> Option<FeedConnection> {
    let mut opts = WebSocketTransportOptions::default();
    opts.url = match config.ws_url.as_deref() {
        Some(raw) => Some(validate_ws_url(raw).ok()?),
        None => None,
    };
    opts.is_testnet = config.is_testnet;

    let ws = Arc::new(WebSocketTransport::new(opts).ok()?);
    shared
        .conn_state
        .store(FeedConnectionState::Connecting as u64, Ordering::Release);

    let mut state_rx = ws.subscribe_connection_state();
    let state_shared = Arc::clone(shared);
    let state_task = tokio::spawn(async move {
        while let Ok(st) = state_rx.recv().await {
            state_shared
                .conn_state
                .store(FeedConnectionState::from(st) as u64, Ordering::Release);
        }
    });

    if ws.ready(None).await.is_err() {
        state_task.abort();
        ws.close().await;
        shared
            .conn_state
            .store(FeedConnectionState::Disconnected as u64, Ordering::Release);
        return None;
    }

    let subs = Arc::new(SubscriptionClient::new(
        Arc::clone(&ws) as Arc<dyn SubscriptionTransport>
    ));
    let mut conn = FeedConnection {
        ws,
        subs,
        mids_subs: HashMap::new(),
        bbo_subs: HashMap::new(),
        l2_subs: HashMap::new(),
        state_task,
    };
    // Prioritize active fast/depth lanes before cross-asset mids.
    conn.sync_fast_and_depth(shared, active_coin, depth_coin, watched_coins)
        .await;
    conn.sync_mids(shared, hip3_dexes).await;

    Some(conn)
}

async fn run_feed_loop(
    config: HigFeedConfig,
    shared: Arc<HigFeedShared>,
    mut cmd_rx: mpsc::UnboundedReceiver<FeedCommand>,
) {
    let mut current_coin: Option<String> = shared.active.read().as_ref().map(|a| a.coin.clone());
    let mut current_depth: Option<String> = shared.depth_coin.read().clone();
    let mut current_watched: Vec<String> = shared.watched.read().clone();
    let mut current_dexes: Vec<String> = shared.hip3_dexes.read().clone();
    let mut conn = connect_and_subscribe(
        &config,
        &shared,
        current_coin.as_deref(),
        current_depth.as_deref(),
        &current_watched,
        &current_dexes,
    )
    .await;

    while let Some(cmd) = cmd_rx.recv().await {
        match cmd {
            FeedCommand::SetActiveCoin(coin) => {
                if current_coin.as_deref() == Some(coin.as_str()) {
                    continue;
                }
                current_coin = Some(coin);
                if let Some(ref mut c) = conn {
                    c.sync_fast_and_depth(
                        &shared,
                        current_coin.as_deref(),
                        current_depth.as_deref(),
                        &current_watched,
                    )
                    .await;
                } else if shared.app_active.load(Ordering::Acquire) {
                    conn = connect_and_subscribe(
                        &config,
                        &shared,
                        current_coin.as_deref(),
                        current_depth.as_deref(),
                        &current_watched,
                        &current_dexes,
                    )
                    .await;
                }
            }
            FeedCommand::SetDepthCoin(coin) => {
                if current_depth == coin {
                    continue;
                }
                current_depth = coin;
                if let Some(ref mut c) = conn {
                    c.sync_fast_and_depth(
                        &shared,
                        current_coin.as_deref(),
                        current_depth.as_deref(),
                        &current_watched,
                    )
                    .await;
                } else if shared.app_active.load(Ordering::Acquire) {
                    conn = connect_and_subscribe(
                        &config,
                        &shared,
                        current_coin.as_deref(),
                        current_depth.as_deref(),
                        &current_watched,
                        &current_dexes,
                    )
                    .await;
                }
            }
            FeedCommand::SetWatchedCoins(coins) => {
                if current_watched == coins {
                    continue;
                }
                current_watched = coins;
                if let Some(ref mut c) = conn {
                    c.sync_fast_and_depth(
                        &shared,
                        current_coin.as_deref(),
                        current_depth.as_deref(),
                        &current_watched,
                    )
                    .await;
                }
            }
            FeedCommand::SetHip3Dexes(dexes) => {
                if current_dexes == dexes {
                    continue;
                }
                current_dexes = dexes;
                if let Some(ref mut c) = conn {
                    c.sync_mids(&shared, &current_dexes).await;
                }
            }
            FeedCommand::SetAppActive(active) => {
                if !active {
                    if let Some(c) = conn.take() {
                        c.close(&shared).await;
                    }
                } else if conn.is_none() {
                    conn = connect_and_subscribe(
                        &config,
                        &shared,
                        current_coin.as_deref(),
                        current_depth.as_deref(),
                        &current_watched,
                        &current_dexes,
                    )
                    .await;
                }
            }
            FeedCommand::Reconnect => {
                if let Some(c) = conn.take() {
                    c.close(&shared).await;
                }
                if shared.app_active.load(Ordering::Acquire) {
                    conn = connect_and_subscribe(
                        &config,
                        &shared,
                        current_coin.as_deref(),
                        current_depth.as_deref(),
                        &current_watched,
                        &current_dexes,
                    )
                    .await;
                }
            }
            FeedCommand::Shutdown => {
                if let Some(c) = conn.take() {
                    c.close(&shared).await;
                }
                break;
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn lvl(px: &str, sz: &str) -> L2Level {
        L2Level {
            px: px.to_owned(),
            sz: sz.to_owned(),
            n: 1,
        }
    }

    #[test]
    fn microprice_weights_opposite_side_liquidity() {
        let ev = BboEvent {
            coin: "BTC".to_owned(),
            time: 123456,
            bbo: [Some(lvl("100.0", "3.0")), Some(lvl("101.0", "1.0"))],
        };
        let (mid, micro, bid, ask, bid_sz, ask_sz) = compute_bbo_prices(&ev).unwrap();
        assert!((mid - 100.5).abs() < 1e-12);
        // (100 * 1 + 101 * 3) / 4 = 100.75
        assert!((micro - 100.75).abs() < 1e-12);
        assert_eq!(bid, 100.0);
        assert_eq!(ask, 101.0);
        assert_eq!(bid_sz, 3.0);
        assert_eq!(ask_sz, 1.0);

        // Extreme finite prices and sizes never overflow midpoint or microprice to Inf/NaN.
        let (mid1, micro1, ..) =
            compute_top_prices(Some(&lvl("1e308", "1e308")), Some(&lvl("1e308", "1e308"))).unwrap();
        assert!(mid1.is_finite() && (mid1 - 1e308).abs() / 1e308 < 1e-12);
        assert!(micro1.is_finite() && (micro1 - 1e308).abs() / 1e308 < 1e-12);

        let (mid2, micro2, ..) =
            compute_top_prices(Some(&lvl("1e200", "1e200")), Some(&lvl("1e200", "1e200"))).unwrap();
        assert!(mid2.is_finite() && (mid2 - 1e200).abs() / 1e200 < 1e-12);
        assert!(micro2.is_finite() && (micro2 - 1e200).abs() / 1e200 < 1e-12);
    }

    #[test]
    fn ingest_updates_atomic_slot_and_watched_snapshot() {
        let shared = HigFeedShared::new();
        *shared.active.write() = Some(ActiveTarget {
            coin: "HYPE".to_owned(),
            prefer_microprice: true,
        });
        shared.set_watched_coins(vec!["HYPE".to_owned(), "BTC".to_owned()]);

        let mut mids = HashMap::new();
        mids.insert("BTC".to_owned(), "95000.5".to_owned());
        mids.insert("HYPE".to_owned(), "24.5".to_owned());
        shared.ingest_all_mids(&AllMidsEvent { mids, dex: None }, 1000.0);

        assert!((shared.get_mid("BTC") - 95000.5).abs() < 1e-12);
        let (px, _, gen1) = shared.active_price_slot().load().unwrap();
        assert!((px - 24.5).abs() < 1e-12);

        shared.ingest_bbo(
            &BboEvent {
                coin: "HYPE".to_owned(),
                time: 2000,
                bbo: [Some(lvl("24.6", "10.0")), Some(lvl("24.8", "10.0"))],
            },
            2000.0,
        );

        let (px2, _, gen2) = shared.active_price_slot().load().unwrap();
        assert!((px2 - 24.7).abs() < 1e-12);
        assert!(gen2 > gen1);

        let (_, watched) = shared.snapshot_watched();
        assert_eq!(watched.len(), 2);
        let hype = watched.iter().find(|q| q.coin == "HYPE").unwrap();
        assert_eq!(hype.source, QUOTE_SOURCE_BBO);
        assert_eq!(hype.bid_sz, 10.0);
        assert_eq!(hype.ask_sz, 10.0);
    }

    #[test]
    fn ingest_l2_book_stores_five_levels_and_feeds_hip3_atomic_slot() {
        let shared = HigFeedShared::new();
        *shared.active.write() = Some(ActiveTarget {
            coin: "xyz:XYZ100".to_owned(),
            prefer_microprice: true,
        });
        assert!(is_l2_fast_coin("xyz:XYZ100"));
        assert!(!is_l2_fast_coin("BTC"));

        let event = L2BookEvent {
            coin: "xyz:XYZ100".to_owned(),
            time: 5000,
            levels: [
                vec![
                    lvl("100.0", "4.0"),
                    lvl("99.9", "2.0"),
                    lvl("99.8", "3.0"),
                    lvl("99.7", "4.0"),
                    lvl("99.6", "5.0"),
                    lvl("99.5", "6.0"),
                ],
                vec![
                    lvl("101.0", "1.0"),
                    lvl("101.1", "2.0"),
                ],
            ],
            spread: None,
            fast: Some(true),
        };
        shared.ingest_l2_book(&event, 5010.0);

        let depth = shared.get_depth("xyz:XYZ100").expect("depth stored");
        assert_eq!(depth.bids.len(), MAX_DEPTH_LEVELS);
        assert_eq!(depth.asks.len(), 2);
        assert_eq!(depth.bids[0], (100.0, 4.0));
        assert_eq!(depth.asks[0], (101.0, 1.0));
        assert_eq!(depth.time_ms, 5000.0);

        // Microprice = (100 * 1 + 101 * 4) / 5 = 100.8
        let (slot_px, _, _) = shared.active_price_slot().load().unwrap();
        assert!((slot_px - 100.8).abs() < 1e-12);

        let q = shared.get_quote("xyz:XYZ100").unwrap();
        assert_eq!(q.source, QUOTE_SOURCE_L2_BOOK);
        assert_eq!(q.bid_sz, 4.0);
        assert_eq!(q.ask_sz, 1.0);
    }

    #[test]
    fn newer_bbo_quote_is_not_clobbered_by_older_l2_book() {
        let shared = HigFeedShared::new();
        shared.ingest_bbo(
            &BboEvent {
                coin: "BTC".to_owned(),
                time: 10_000,
                bbo: [Some(lvl("50000.0", "2.0")), Some(lvl("50002.0", "2.0"))],
            },
            10_010.0,
        );
        // Older l2Book frame still updates depth snapshot, but must not roll back newer bbo quote.
        shared.ingest_l2_book(
            &L2BookEvent {
                coin: "BTC".to_owned(),
                time: 9_950,
                levels: [vec![lvl("49990.0", "1.0")], vec![lvl("49992.0", "1.0")]],
                spread: None,
                fast: Some(true),
            },
            10_020.0,
        );

        let q = shared.get_quote("BTC").unwrap();
        assert_eq!(q.source, QUOTE_SOURCE_BBO);
        assert_eq!(q.bid, 50000.0);
        let depth = shared.get_depth("BTC").unwrap();
        assert_eq!(depth.bids[0].0, 49990.0);
    }

    #[test]
    fn validate_ws_url_enforces_wss_and_blocks_cleartext_and_userinfo() {
        assert_eq!(
            validate_ws_url_with_policy("wss://api.hyperliquid.xyz/ws", false).unwrap(),
            "wss://api.hyperliquid.xyz/ws"
        );
        // Cleartext ws:// is always rejected when allow_dev_loopback is false.
        assert!(validate_ws_url_with_policy("ws://127.0.0.1:8080/ws", false).is_err());
        assert!(validate_ws_url_with_policy("ws://localhost:8080/ws", false).is_err());
        assert!(validate_ws_url_with_policy("ws://api.hyperliquid.xyz/ws", false).is_err());
        // In dev mode, explicit loopback ws:// is allowed, while remote ws:// stays rejected.
        assert!(validate_ws_url_with_policy("ws://127.0.0.1:8080/ws", true).is_ok());
        assert!(validate_ws_url_with_policy("ws://localhost:8080/ws", true).is_ok());
        assert!(validate_ws_url_with_policy("ws://[::1]:8080/ws", true).is_ok());
        assert!(validate_ws_url_with_policy("ws://192.168.1.5:8080/ws", true).is_err());
        assert!(validate_ws_url_with_policy("ws://evil.example/ws", true).is_err());
        // Non-ws schemes, embedded userinfo, and whitespace/control characters are always rejected.
        assert!(validate_ws_url_with_policy("https://api.hyperliquid.xyz/ws", true).is_err());
        assert!(validate_ws_url_with_policy("file:///etc/passwd", true).is_err());
        assert!(validate_ws_url_with_policy("wss://user:pass@api.hyperliquid.xyz/ws", true).is_err());
        assert!(validate_ws_url_with_policy("wss://api.hyperliquid.xyz/ws\r\n", true).is_err());
        assert!(validate_ws_url_with_policy("", true).is_err());
    }

    #[test]
    fn feed_engine_start_rejects_invalid_ws_url_before_spawning() {
        let res = HigFeedEngine::start(HigFeedConfig {
            ws_url: Some("ws://evil.example/ws".to_owned()),
            is_testnet: None,
        });
        assert!(res.is_err());
        let res_userinfo = HigFeedEngine::start(HigFeedConfig {
            ws_url: Some("wss://user:secret@api.hyperliquid.xyz/ws".to_owned()),
            is_testnet: None,
        });
        assert!(res_userinfo.is_err());
    }
}
