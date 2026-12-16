#ifndef HIG_VIEWPORT_H
#define HIG_VIEWPORT_H

#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

typedef struct HigFeed HigFeed;
typedef struct HigViewport HigViewport;

typedef struct {
  double   price;
  uint32_t target_id;
  uint32_t color_rgba8;
  uint8_t  dash_style;       /* 0 = fine (3/4), 1 = medium (4/4), 2 = barrier (8/4) */
  uint8_t  has_label;
  uint16_t label_atlas_slot;
} HigTargetSpec;

typedef struct {
  uint8_t  active;
  uint8_t  is_short;
  double   break_even_px;
  double   pnl_usd;
  double   return_ratio;
  uint8_t  capsule_mode;     /* 0 = price, 1 = pnl ($), 2 = percent (%) */
  double   pnl_slope;        /* NaN to use static pnl_usd / return_ratio */
  double   pnl_offset;       /* NaN to use static pnl_usd / return_ratio */
  double   margin_per_price; /* NaN to use static pnl_usd / return_ratio */
} HigPositionSpec;

typedef struct {
  uint32_t target_id;
  int8_t   direction;        /* +1 up, -1 down */
} HigCrossEvent;

typedef struct {
  uint32_t background;
  uint32_t nested;
  uint32_t action;
  uint32_t positive;
  uint32_t negative;
  uint32_t muted;
  uint32_t foreground;
} HigThemePalette;

typedef struct {
  float uv_u0;
  float uv_v0;
  float uv_u1;
  float uv_v1;
  float width_pt;
  float height_pt;
} HigLabelSlotRect;

typedef struct {
  double  mid;
  double  microprice;
  double  bid;
  double  ask;
  double  bid_sz;
  double  ask_sz;
  double  book_time_ms;
  double  updated_at_ms;
  uint8_t source;            /* 0 = allMids, 1 = bbo, 2 = l2Book */
  uint8_t valid;             /* 1 if present, 0 if missing */
} HigFeedQuote;

typedef struct {
  double   bid_px[5];
  double   bid_sz[5];
  double   ask_px[5];
  double   ask_sz[5];
  uint32_t bid_count;
  uint32_t ask_count;
  double   time_ms;
  double   received_at_ms;
  uint8_t  valid;            /* 1 if present, 0 if missing */
} HigFeedDepth;

typedef void (*HigMidVisitor)(const char* coin_utf8, uint32_t coin_len, double mid, void* user_data);

/* ========================================================================= */
/* Native market-data feed (backed by bloxwap-hyperliquid, non-wasm32)       */
/* ========================================================================= */

HigFeed* hig_feed_create(const char* ws_url_or_null, int8_t is_testnet);
void     hig_feed_set_active_coin(HigFeed* feed, const char* coin, uint8_t prefer_microprice);
void     hig_feed_set_depth_coin(HigFeed* feed, const char* coin_or_null);
void     hig_feed_set_hip3_dexes(HigFeed* feed, const char* const* dexes, uint32_t count);
void     hig_feed_set_watched_coins(HigFeed* feed, const char* const* coins, uint32_t count);
void     hig_feed_set_app_active(HigFeed* feed, uint8_t active);
void     hig_feed_on_network_change(HigFeed* feed);
double   hig_feed_get_mid(const HigFeed* feed, const char* coin);
double   hig_feed_get_microprice(const HigFeed* feed, const char* coin);
int32_t  hig_feed_get_quote(const HigFeed* feed, const char* coin, HigFeedQuote* out_quote);
int32_t  hig_feed_get_depth(const HigFeed* feed, const char* coin, HigFeedDepth* out_depth);
uint64_t hig_feed_quotes_generation(const HigFeed* feed);
uint64_t hig_feed_mids_generation(const HigFeed* feed);
uint64_t hig_feed_depth_generation(const HigFeed* feed);
uint64_t hig_feed_visit_all_mids(const HigFeed* feed, HigMidVisitor visitor, void* user_data);
uint8_t  hig_feed_connection_state(const HigFeed* feed);
void     hig_feed_destroy(HigFeed* feed);

/* ========================================================================= */
/* Native GPU Viewport (wgpu: iOS CAMetalLayer / Android SurfaceView)        */
/* ========================================================================= */

HigViewport* hig_vp_create_metal(void* ca_metal_layer, uint32_t width_px, uint32_t height_px, float dpr, uint8_t display_p3);
HigViewport* hig_vp_create_android(void* a_native_window, uint32_t width_px, uint32_t height_px, float dpr);
HigViewport* hig_vp_create_headless(uint32_t width_px, uint32_t height_px, float dpr, uint8_t display_p3);
void         hig_vp_attach_android_window(HigViewport* vp, void* a_native_window, uint32_t width_px, uint32_t height_px, float dpr);
void         hig_vp_detach_surface(HigViewport* vp);
void         hig_vp_bind_feed(HigViewport* vp, HigFeed* feed);
void         hig_vp_resize(HigViewport* vp, uint32_t width_px, uint32_t height_px, float dpr);
void         hig_vp_destroy(HigViewport* vp);

void         hig_vp_push_price(HigViewport* vp, double price, double timestamp_ms, uint8_t snap);
void         hig_vp_reset_coin(HigViewport* vp, double initial_price_or_nan, double timestamp_ms);
void         hig_vp_set_position(HigViewport* vp, const HigPositionSpec* pos);
void         hig_vp_set_targets(HigViewport* vp, const HigTargetSpec* targets, uint32_t count);
void         hig_vp_set_insets(HigViewport* vp, float left, float right, float top_label, float bottom_label, float pill_width);
void         hig_vp_set_theme(HigViewport* vp, const HigThemePalette* palette);
void         hig_vp_set_flags(HigViewport* vp, uint8_t degen, uint8_t reduced_motion, uint8_t motion_blur, uint8_t outcome_mode, uint8_t display_p3);
void         hig_vp_set_number_format(HigViewport* vp, const char* group_sep, const char* decimal_sep, const char* currency_prefix, const char* currency_suffix, const char* percent_suffix);
void         hig_vp_upload_label_atlas(HigViewport* vp, const uint8_t* rgba, uint32_t width, uint32_t height, const HigLabelSlotRect* slots, uint32_t slot_count);

uint32_t     hig_vp_render_frame(HigViewport* vp, double frame_time_ms, HigCrossEvent* out_events, uint32_t max_events);
int32_t      hig_vp_render_snapshot_rgba(HigViewport* vp, double fixed_time_ms, uint8_t* out_rgba, uint32_t out_len);

#ifdef __cplusplus
}
#endif

#endif /* HIG_VIEWPORT_H */
