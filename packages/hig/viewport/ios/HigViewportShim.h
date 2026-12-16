#ifndef HIG_VIEWPORT_SHIM_H
#define HIG_VIEWPORT_SHIM_H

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
  uint8_t  dash_style;
  uint8_t  has_label;
  uint16_t label_atlas_slot;
} HigShimTargetSpec;

typedef struct {
  uint8_t  active;
  uint8_t  is_short;
  double   break_even_px;
  double   pnl_usd;
  double   return_ratio;
  uint8_t  capsule_mode;
  double   pnl_slope;
  double   pnl_offset;
  double   margin_per_price;
} HigShimPositionSpec;

typedef struct {
  uint32_t target_id;
  int8_t   direction;
} HigShimCrossEvent;

typedef struct {
  uint32_t background;
  uint32_t nested;
  uint32_t action;
  uint32_t positive;
  uint32_t negative;
  uint32_t muted;
  uint32_t foreground;
} HigShimThemePalette;

typedef struct {
  float uv_u0;
  float uv_v0;
  float uv_u1;
  float uv_v1;
  float width_pt;
  float height_pt;
} HigShimLabelSlotRect;

typedef struct {
  double  mid;
  double  microprice;
  double  bid;
  double  ask;
  double  bid_sz;
  double  ask_sz;
  double  book_time_ms;
  double  updated_at_ms;
  uint8_t source;
  uint8_t valid;
} HigShimFeedQuote;

typedef struct {
  double   bid_px[5];
  double   bid_sz[5];
  double   ask_px[5];
  double   ask_sz[5];
  uint32_t bid_count;
  uint32_t ask_count;
  double   time_ms;
  double   received_at_ms;
  uint8_t  valid;
} HigShimFeedDepth;

typedef void (*HigShimMidVisitor)(const char* coin_utf8, uint32_t coin_len, double mid, void* user_data);

int32_t      hig_shim_is_linked(void);

HigFeed*     hig_shim_feed_create(const char* ws_url_or_null, int8_t is_testnet);
void         hig_shim_feed_set_active_coin(HigFeed* feed, const char* coin, uint8_t prefer_microprice);
void         hig_shim_feed_set_depth_coin(HigFeed* feed, const char* coin_or_null);
void         hig_shim_feed_set_hip3_dexes(HigFeed* feed, const char* const* dexes, uint32_t count);
void         hig_shim_feed_set_watched_coins(HigFeed* feed, const char* const* coins, uint32_t count);
void         hig_shim_feed_set_app_active(HigFeed* feed, uint8_t active);
void         hig_shim_feed_on_network_change(HigFeed* feed);
double       hig_shim_feed_get_mid(const HigFeed* feed, const char* coin);
double       hig_shim_feed_get_microprice(const HigFeed* feed, const char* coin);
int32_t      hig_shim_feed_get_quote(const HigFeed* feed, const char* coin, HigShimFeedQuote* out_quote);
int32_t      hig_shim_feed_get_depth(const HigFeed* feed, const char* coin, HigShimFeedDepth* out_depth);
uint64_t     hig_shim_feed_quotes_generation(const HigFeed* feed);
uint64_t     hig_shim_feed_mids_generation(const HigFeed* feed);
uint64_t     hig_shim_feed_depth_generation(const HigFeed* feed);
uint64_t     hig_shim_feed_visit_all_mids(const HigFeed* feed, HigShimMidVisitor visitor, void* user_data);
uint8_t      hig_shim_feed_connection_state(const HigFeed* feed);
void         hig_shim_feed_destroy(HigFeed* feed);

HigViewport* hig_shim_vp_create_metal(void* ca_metal_layer, uint32_t width_px, uint32_t height_px, float dpr, uint8_t display_p3);
HigViewport* hig_shim_vp_create_headless(uint32_t width_px, uint32_t height_px, float dpr, uint8_t display_p3);
void         hig_shim_vp_bind_feed(HigViewport* vp, HigFeed* feed);
void         hig_shim_vp_resize(HigViewport* vp, uint32_t width_px, uint32_t height_px, float dpr);
void         hig_shim_vp_destroy(HigViewport* vp);
void         hig_shim_vp_push_price(HigViewport* vp, double price, double timestamp_ms, uint8_t snap);
void         hig_shim_vp_reset_coin(HigViewport* vp, double initial_price_or_nan, double timestamp_ms);
void         hig_shim_vp_set_position(HigViewport* vp, const HigShimPositionSpec* pos);
void         hig_shim_vp_set_targets(HigViewport* vp, const HigShimTargetSpec* targets, uint32_t count);
void         hig_shim_vp_set_insets(HigViewport* vp, float left, float right, float top_label, float bottom_label, float pill_width);
void         hig_shim_vp_set_theme(HigViewport* vp, const HigShimThemePalette* palette);
void         hig_shim_vp_set_flags(HigViewport* vp, uint8_t degen, uint8_t reduced_motion, uint8_t motion_blur, uint8_t outcome_mode, uint8_t display_p3);
void         hig_shim_vp_set_number_format(HigViewport* vp, const char* group_sep, const char* decimal_sep, const char* currency_prefix, const char* currency_suffix, const char* percent_suffix);
void         hig_shim_vp_upload_label_atlas(HigViewport* vp, const uint8_t* rgba, uint32_t width, uint32_t height, const HigShimLabelSlotRect* slots, uint32_t slot_count);
uint32_t     hig_shim_vp_render_frame(HigViewport* vp, double frame_time_ms, HigShimCrossEvent* out_events, uint32_t max_events);
int32_t      hig_shim_vp_render_snapshot_rgba(HigViewport* vp, double fixed_time_ms, uint8_t* out_rgba, uint32_t out_len);

#ifdef __cplusplus
}
#endif

#endif /* HIG_VIEWPORT_SHIM_H */
