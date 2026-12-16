#include "HigViewportShim.h"
#include <math.h>
#include <stddef.h>

#if defined(HIG_VIEWPORT_RUST_LINKED) && HIG_VIEWPORT_RUST_LINKED
#include "hig_viewport.h"

int32_t hig_shim_is_linked(void) { return 1; }

HigFeed* hig_shim_feed_create(const char* ws_url_or_null, int8_t is_testnet) {
  return hig_feed_create(ws_url_or_null, is_testnet);
}
void hig_shim_feed_set_active_coin(HigFeed* feed, const char* coin, uint8_t prefer_microprice) {
  hig_feed_set_active_coin(feed, coin, prefer_microprice);
}
void hig_shim_feed_set_depth_coin(HigFeed* feed, const char* coin_or_null) {
  hig_feed_set_depth_coin(feed, coin_or_null);
}
void hig_shim_feed_set_hip3_dexes(HigFeed* feed, const char* const* dexes, uint32_t count) {
  hig_feed_set_hip3_dexes(feed, dexes, count);
}
void hig_shim_feed_set_watched_coins(HigFeed* feed, const char* const* coins, uint32_t count) {
  hig_feed_set_watched_coins(feed, coins, count);
}
void hig_shim_feed_set_app_active(HigFeed* feed, uint8_t active) {
  hig_feed_set_app_active(feed, active);
}
void hig_shim_feed_on_network_change(HigFeed* feed) {
  hig_feed_on_network_change(feed);
}
double hig_shim_feed_get_mid(const HigFeed* feed, const char* coin) {
  return hig_feed_get_mid(feed, coin);
}
double hig_shim_feed_get_microprice(const HigFeed* feed, const char* coin) {
  return hig_feed_get_microprice(feed, coin);
}
int32_t hig_shim_feed_get_quote(const HigFeed* feed, const char* coin, HigShimFeedQuote* out_quote) {
  return hig_feed_get_quote(feed, coin, (HigFeedQuote*)out_quote);
}
int32_t hig_shim_feed_get_depth(const HigFeed* feed, const char* coin, HigShimFeedDepth* out_depth) {
  return hig_feed_get_depth(feed, coin, (HigFeedDepth*)out_depth);
}
uint64_t hig_shim_feed_quotes_generation(const HigFeed* feed) {
  return hig_feed_quotes_generation(feed);
}
uint64_t hig_shim_feed_mids_generation(const HigFeed* feed) {
  return hig_feed_mids_generation(feed);
}
uint64_t hig_shim_feed_depth_generation(const HigFeed* feed) {
  return hig_feed_depth_generation(feed);
}
uint64_t hig_shim_feed_visit_all_mids(const HigFeed* feed, HigShimMidVisitor visitor, void* user_data) {
  return hig_feed_visit_all_mids(feed, (HigMidVisitor)visitor, user_data);
}
uint8_t hig_shim_feed_connection_state(const HigFeed* feed) {
  return hig_feed_connection_state(feed);
}
void hig_shim_feed_destroy(HigFeed* feed) {
  hig_feed_destroy(feed);
}

HigViewport* hig_shim_vp_create_metal(void* ca_metal_layer, uint32_t width_px, uint32_t height_px, float dpr, uint8_t display_p3) {
  return hig_vp_create_metal(ca_metal_layer, width_px, height_px, dpr, display_p3);
}
HigViewport* hig_shim_vp_create_headless(uint32_t width_px, uint32_t height_px, float dpr, uint8_t display_p3) {
  return hig_vp_create_headless(width_px, height_px, dpr, display_p3);
}
void hig_shim_vp_bind_feed(HigViewport* vp, HigFeed* feed) {
  hig_vp_bind_feed(vp, feed);
}
void hig_shim_vp_resize(HigViewport* vp, uint32_t width_px, uint32_t height_px, float dpr) {
  hig_vp_resize(vp, width_px, height_px, dpr);
}
void hig_shim_vp_destroy(HigViewport* vp) {
  hig_vp_destroy(vp);
}
void hig_shim_vp_push_price(HigViewport* vp, double price, double timestamp_ms, uint8_t snap) {
  hig_vp_push_price(vp, price, timestamp_ms, snap);
}
void hig_shim_vp_reset_coin(HigViewport* vp, double initial_price_or_nan, double timestamp_ms) {
  hig_vp_reset_coin(vp, initial_price_or_nan, timestamp_ms);
}
void hig_shim_vp_set_position(HigViewport* vp, const HigShimPositionSpec* pos) {
  hig_vp_set_position(vp, (const HigPositionSpec*)pos);
}
void hig_shim_vp_set_targets(HigViewport* vp, const HigShimTargetSpec* targets, uint32_t count) {
  hig_vp_set_targets(vp, (const HigTargetSpec*)targets, count);
}
void hig_shim_vp_set_insets(HigViewport* vp, float left, float right, float top_label, float bottom_label, float pill_width) {
  hig_vp_set_insets(vp, left, right, top_label, bottom_label, pill_width);
}
void hig_shim_vp_set_theme(HigViewport* vp, const HigShimThemePalette* palette) {
  hig_vp_set_theme(vp, (const HigThemePalette*)palette);
}
void hig_shim_vp_set_flags(HigViewport* vp, uint8_t degen, uint8_t reduced_motion, uint8_t motion_blur, uint8_t outcome_mode, uint8_t display_p3) {
  hig_vp_set_flags(vp, degen, reduced_motion, motion_blur, outcome_mode, display_p3);
}
void hig_shim_vp_set_number_format(HigViewport* vp, const char* group_sep, const char* decimal_sep, const char* currency_prefix, const char* currency_suffix, const char* percent_suffix) {
  hig_vp_set_number_format(vp, group_sep, decimal_sep, currency_prefix, currency_suffix, percent_suffix);
}
void hig_shim_vp_upload_label_atlas(HigViewport* vp, const uint8_t* rgba, uint32_t width, uint32_t height, const HigShimLabelSlotRect* slots, uint32_t slot_count) {
  hig_vp_upload_label_atlas(vp, rgba, width, height, (const HigLabelSlotRect*)slots, slot_count);
}
uint32_t hig_shim_vp_render_frame(HigViewport* vp, double frame_time_ms, HigShimCrossEvent* out_events, uint32_t max_events) {
  return hig_vp_render_frame(vp, frame_time_ms, (HigCrossEvent*)out_events, max_events);
}
int32_t hig_shim_vp_render_snapshot_rgba(HigViewport* vp, double fixed_time_ms, uint8_t* out_rgba, uint32_t out_len) {
  return hig_vp_render_snapshot_rgba(vp, fixed_time_ms, out_rgba, out_len);
}

#else

int32_t hig_shim_is_linked(void) { return 0; }

HigFeed* hig_shim_feed_create(const char* ws_url_or_null, int8_t is_testnet) { (void)ws_url_or_null; (void)is_testnet; return NULL; }
void hig_shim_feed_set_active_coin(HigFeed* feed, const char* coin, uint8_t prefer_microprice) { (void)feed; (void)coin; (void)prefer_microprice; }
void hig_shim_feed_set_depth_coin(HigFeed* feed, const char* coin_or_null) { (void)feed; (void)coin_or_null; }
void hig_shim_feed_set_hip3_dexes(HigFeed* feed, const char* const* dexes, uint32_t count) { (void)feed; (void)dexes; (void)count; }
void hig_shim_feed_set_watched_coins(HigFeed* feed, const char* const* coins, uint32_t count) { (void)feed; (void)coins; (void)count; }
void hig_shim_feed_set_app_active(HigFeed* feed, uint8_t active) { (void)feed; (void)active; }
void hig_shim_feed_on_network_change(HigFeed* feed) { (void)feed; }
double hig_shim_feed_get_mid(const HigFeed* feed, const char* coin) { (void)feed; (void)coin; return NAN; }
double hig_shim_feed_get_microprice(const HigFeed* feed, const char* coin) { (void)feed; (void)coin; return NAN; }
int32_t hig_shim_feed_get_quote(const HigFeed* feed, const char* coin, HigShimFeedQuote* out_quote) {
  (void)feed; (void)coin;
  if (out_quote) out_quote->valid = 0;
  return 0;
}
int32_t hig_shim_feed_get_depth(const HigFeed* feed, const char* coin, HigShimFeedDepth* out_depth) {
  (void)feed; (void)coin;
  if (out_depth) out_depth->valid = 0;
  return 0;
}
uint64_t hig_shim_feed_quotes_generation(const HigFeed* feed) { (void)feed; return 0; }
uint64_t hig_shim_feed_mids_generation(const HigFeed* feed) { (void)feed; return 0; }
uint64_t hig_shim_feed_depth_generation(const HigFeed* feed) { (void)feed; return 0; }
uint64_t hig_shim_feed_visit_all_mids(const HigFeed* feed, HigShimMidVisitor visitor, void* user_data) {
  (void)feed; (void)visitor; (void)user_data; return 0;
}
uint8_t hig_shim_feed_connection_state(const HigFeed* feed) { (void)feed; return 0; }
void hig_shim_feed_destroy(HigFeed* feed) { (void)feed; }

HigViewport* hig_shim_vp_create_metal(void* ca_metal_layer, uint32_t width_px, uint32_t height_px, float dpr, uint8_t display_p3) {
  (void)ca_metal_layer; (void)width_px; (void)height_px; (void)dpr; (void)display_p3; return NULL;
}
HigViewport* hig_shim_vp_create_headless(uint32_t width_px, uint32_t height_px, float dpr, uint8_t display_p3) {
  (void)width_px; (void)height_px; (void)dpr; (void)display_p3; return NULL;
}
void hig_shim_vp_bind_feed(HigViewport* vp, HigFeed* feed) { (void)vp; (void)feed; }
void hig_shim_vp_resize(HigViewport* vp, uint32_t width_px, uint32_t height_px, float dpr) { (void)vp; (void)width_px; (void)height_px; (void)dpr; }
void hig_shim_vp_destroy(HigViewport* vp) { (void)vp; }
void hig_shim_vp_push_price(HigViewport* vp, double price, double timestamp_ms, uint8_t snap) { (void)vp; (void)price; (void)timestamp_ms; (void)snap; }
void hig_shim_vp_reset_coin(HigViewport* vp, double initial_price_or_nan, double timestamp_ms) { (void)vp; (void)initial_price_or_nan; (void)timestamp_ms; }
void hig_shim_vp_set_position(HigViewport* vp, const HigShimPositionSpec* pos) { (void)vp; (void)pos; }
void hig_shim_vp_set_targets(HigViewport* vp, const HigShimTargetSpec* targets, uint32_t count) { (void)vp; (void)targets; (void)count; }
void hig_shim_vp_set_insets(HigViewport* vp, float left, float right, float top_label, float bottom_label, float pill_width) {
  (void)vp; (void)left; (void)right; (void)top_label; (void)bottom_label; (void)pill_width;
}
void hig_shim_vp_set_theme(HigViewport* vp, const HigShimThemePalette* palette) { (void)vp; (void)palette; }
void hig_shim_vp_set_flags(HigViewport* vp, uint8_t degen, uint8_t reduced_motion, uint8_t motion_blur, uint8_t outcome_mode, uint8_t display_p3) {
  (void)vp; (void)degen; (void)reduced_motion; (void)motion_blur; (void)outcome_mode; (void)display_p3;
}
void hig_shim_vp_set_number_format(HigViewport* vp, const char* group_sep, const char* decimal_sep, const char* currency_prefix, const char* currency_suffix, const char* percent_suffix) {
  (void)vp; (void)group_sep; (void)decimal_sep; (void)currency_prefix; (void)currency_suffix; (void)percent_suffix;
}
void hig_shim_vp_upload_label_atlas(HigViewport* vp, const uint8_t* rgba, uint32_t width, uint32_t height, const HigShimLabelSlotRect* slots, uint32_t slot_count) {
  (void)vp; (void)rgba; (void)width; (void)height; (void)slots; (void)slot_count;
}
uint32_t hig_shim_vp_render_frame(HigViewport* vp, double frame_time_ms, HigShimCrossEvent* out_events, uint32_t max_events) {
  (void)vp; (void)frame_time_ms; (void)out_events; (void)max_events; return 0;
}
int32_t hig_shim_vp_render_snapshot_rgba(HigViewport* vp, double fixed_time_ms, uint8_t* out_rgba, uint32_t out_len) {
  (void)vp; (void)fixed_time_ms; (void)out_rgba; (void)out_len; return -1;
}

#endif
