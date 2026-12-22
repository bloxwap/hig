#include <android/native_window_jni.h>
#include <jni.h>
#include <cmath>
#include <cstdint>
#include <string>
#include <vector>

#if defined(HIG_VIEWPORT_RUST_LINKED) && HIG_VIEWPORT_RUST_LINKED
#include "hig_viewport.h"
#endif

extern "C" {

JNIEXPORT jboolean JNICALL
Java_com_bloxwap_hig_viewport_HigViewportBridge_nativeIsLinked(JNIEnv*, jclass) {
#if defined(HIG_VIEWPORT_RUST_LINKED) && HIG_VIEWPORT_RUST_LINKED
  return JNI_TRUE;
#else
  return JNI_FALSE;
#endif
}

JNIEXPORT jlong JNICALL
Java_com_bloxwap_hig_viewport_HigViewportBridge_nativeFeedCreate(
    JNIEnv* env, jclass, jstring wsUrl, jint isTestnet) {
#if defined(HIG_VIEWPORT_RUST_LINKED) && HIG_VIEWPORT_RUST_LINKED
  const char* urlChars = wsUrl ? env->GetStringUTFChars(wsUrl, nullptr) : nullptr;
  HigFeed* feed = hig_feed_create(urlChars, static_cast<int8_t>(isTestnet));
  if (urlChars) env->ReleaseStringUTFChars(wsUrl, urlChars);
  return reinterpret_cast<jlong>(feed);
#else
  (void)env; (void)wsUrl; (void)isTestnet;
  return 0;
#endif
}

JNIEXPORT void JNICALL
Java_com_bloxwap_hig_viewport_HigViewportBridge_nativeFeedSetActiveCoin(
    JNIEnv* env, jclass, jlong feedPtr, jstring coin, jboolean preferMicroprice) {
#if defined(HIG_VIEWPORT_RUST_LINKED) && HIG_VIEWPORT_RUST_LINKED
  if (!feedPtr || !coin) return;
  const char* coinChars = env->GetStringUTFChars(coin, nullptr);
  if (!coinChars) return;
  hig_feed_set_active_coin(reinterpret_cast<HigFeed*>(feedPtr), coinChars, preferMicroprice ? 1 : 0);
  env->ReleaseStringUTFChars(coin, coinChars);
#else
  (void)env; (void)feedPtr; (void)coin; (void)preferMicroprice;
#endif
}

JNIEXPORT void JNICALL
Java_com_bloxwap_hig_viewport_HigViewportBridge_nativeFeedSetDepthCoin(
    JNIEnv* env, jclass, jlong feedPtr, jstring coin) {
#if defined(HIG_VIEWPORT_RUST_LINKED) && HIG_VIEWPORT_RUST_LINKED
  if (!feedPtr) return;
  const char* coinChars = coin ? env->GetStringUTFChars(coin, nullptr) : nullptr;
  hig_feed_set_depth_coin(reinterpret_cast<HigFeed*>(feedPtr), coinChars);
  if (coinChars) env->ReleaseStringUTFChars(coin, coinChars);
#else
  (void)env; (void)feedPtr; (void)coin;
#endif
}

JNIEXPORT void JNICALL
Java_com_bloxwap_hig_viewport_HigViewportBridge_nativeFeedSetHip3Dexes(
    JNIEnv* env, jclass, jlong feedPtr, jobjectArray dexes) {
#if defined(HIG_VIEWPORT_RUST_LINKED) && HIG_VIEWPORT_RUST_LINKED
  if (!feedPtr) return;
  if (!dexes) {
    hig_feed_set_hip3_dexes(reinterpret_cast<HigFeed*>(feedPtr), nullptr, 0);
    return;
  }
  const jsize count = env->GetArrayLength(dexes);
  std::vector<std::string> storage;
  std::vector<const char*> ptrs;
  storage.reserve(static_cast<size_t>(count));
  ptrs.reserve(static_cast<size_t>(count));
  for (jsize i = 0; i < count; ++i) {
    auto elem = static_cast<jstring>(env->GetObjectArrayElement(dexes, i));
    if (!elem) continue;
    const char* chars = env->GetStringUTFChars(elem, nullptr);
    if (chars) {
      storage.emplace_back(chars);
      env->ReleaseStringUTFChars(elem, chars);
    }
    env->DeleteLocalRef(elem);
  }
  for (const auto& s : storage) ptrs.push_back(s.c_str());
  hig_feed_set_hip3_dexes(
      reinterpret_cast<HigFeed*>(feedPtr),
      ptrs.empty() ? nullptr : ptrs.data(),
      static_cast<uint32_t>(ptrs.size()));
#else
  (void)env; (void)feedPtr; (void)dexes;
#endif
}

JNIEXPORT void JNICALL
Java_com_bloxwap_hig_viewport_HigViewportBridge_nativeFeedSetWatchedCoins(
    JNIEnv* env, jclass, jlong feedPtr, jobjectArray coins) {
#if defined(HIG_VIEWPORT_RUST_LINKED) && HIG_VIEWPORT_RUST_LINKED
  if (!feedPtr) return;
  if (!coins) {
    hig_feed_set_watched_coins(reinterpret_cast<HigFeed*>(feedPtr), nullptr, 0);
    return;
  }
  const jsize count = env->GetArrayLength(coins);
  std::vector<std::string> storage;
  std::vector<const char*> ptrs;
  storage.reserve(static_cast<size_t>(count));
  ptrs.reserve(static_cast<size_t>(count));
  for (jsize i = 0; i < count; ++i) {
    auto elem = static_cast<jstring>(env->GetObjectArrayElement(coins, i));
    if (!elem) continue;
    const char* chars = env->GetStringUTFChars(elem, nullptr);
    if (chars) {
      storage.emplace_back(chars);
      env->ReleaseStringUTFChars(elem, chars);
    }
    env->DeleteLocalRef(elem);
  }
  for (const auto& s : storage) ptrs.push_back(s.c_str());
  hig_feed_set_watched_coins(
      reinterpret_cast<HigFeed*>(feedPtr),
      ptrs.empty() ? nullptr : ptrs.data(),
      static_cast<uint32_t>(ptrs.size()));
#else
  (void)env; (void)feedPtr; (void)coins;
#endif
}

JNIEXPORT void JNICALL
Java_com_bloxwap_hig_viewport_HigViewportBridge_nativeFeedSetAppActive(
    JNIEnv*, jclass, jlong feedPtr, jboolean active) {
#if defined(HIG_VIEWPORT_RUST_LINKED) && HIG_VIEWPORT_RUST_LINKED
  if (!feedPtr) return;
  hig_feed_set_app_active(reinterpret_cast<HigFeed*>(feedPtr), active ? 1 : 0);
#else
  (void)feedPtr; (void)active;
#endif
}

JNIEXPORT void JNICALL
Java_com_bloxwap_hig_viewport_HigViewportBridge_nativeFeedOnNetworkChange(
    JNIEnv*, jclass, jlong feedPtr) {
#if defined(HIG_VIEWPORT_RUST_LINKED) && HIG_VIEWPORT_RUST_LINKED
  if (!feedPtr) return;
  hig_feed_on_network_change(reinterpret_cast<HigFeed*>(feedPtr));
#else
  (void)feedPtr;
#endif
}

JNIEXPORT jdouble JNICALL
Java_com_bloxwap_hig_viewport_HigViewportBridge_nativeFeedGetMid(
    JNIEnv* env, jclass, jlong feedPtr, jstring coin) {
#if defined(HIG_VIEWPORT_RUST_LINKED) && HIG_VIEWPORT_RUST_LINKED
  if (!feedPtr || !coin) return NAN;
  const char* coinChars = env->GetStringUTFChars(coin, nullptr);
  if (!coinChars) return NAN;
  double val = hig_feed_get_mid(reinterpret_cast<const HigFeed*>(feedPtr), coinChars);
  env->ReleaseStringUTFChars(coin, coinChars);
  return val;
#else
  (void)env; (void)feedPtr; (void)coin;
  return NAN;
#endif
}

JNIEXPORT jdouble JNICALL
Java_com_bloxwap_hig_viewport_HigViewportBridge_nativeFeedGetMicroprice(
    JNIEnv* env, jclass, jlong feedPtr, jstring coin) {
#if defined(HIG_VIEWPORT_RUST_LINKED) && HIG_VIEWPORT_RUST_LINKED
  if (!feedPtr || !coin) return NAN;
  const char* coinChars = env->GetStringUTFChars(coin, nullptr);
  if (!coinChars) return NAN;
  double val = hig_feed_get_microprice(reinterpret_cast<const HigFeed*>(feedPtr), coinChars);
  env->ReleaseStringUTFChars(coin, coinChars);
  return val;
#else
  (void)env; (void)feedPtr; (void)coin;
  return NAN;
#endif
}

JNIEXPORT jint JNICALL
Java_com_bloxwap_hig_viewport_HigViewportBridge_nativeFeedGetQuote(
    JNIEnv* env, jclass, jlong feedPtr, jstring coin, jdoubleArray outDoubles) {
#if defined(HIG_VIEWPORT_RUST_LINKED) && HIG_VIEWPORT_RUST_LINKED
  if (!feedPtr || !coin || !outDoubles || env->GetArrayLength(outDoubles) < 9) return 0;
  const char* coinChars = env->GetStringUTFChars(coin, nullptr);
  if (!coinChars) return 0;
  HigFeedQuote q{};
  int32_t ok = hig_feed_get_quote(reinterpret_cast<const HigFeed*>(feedPtr), coinChars, &q);
  env->ReleaseStringUTFChars(coin, coinChars);
  if (!ok || !q.valid) return 0;
  jdouble buf[9] = {
      q.mid,
      q.microprice,
      q.bid,
      q.ask,
      q.bid_sz,
      q.ask_sz,
      q.book_time_ms,
      q.updated_at_ms,
      static_cast<jdouble>(q.source),
  };
  env->SetDoubleArrayRegion(outDoubles, 0, 9, buf);
  return 1;
#else
  (void)env; (void)feedPtr; (void)coin; (void)outDoubles;
  return 0;
#endif
}

JNIEXPORT jint JNICALL
Java_com_bloxwap_hig_viewport_HigViewportBridge_nativeFeedGetDepth(
    JNIEnv* env, jclass, jlong feedPtr, jstring coin, jdoubleArray outDoubles) {
#if defined(HIG_VIEWPORT_RUST_LINKED) && HIG_VIEWPORT_RUST_LINKED
  if (!feedPtr || !coin || !outDoubles || env->GetArrayLength(outDoubles) < 24) return 0;
  const char* coinChars = env->GetStringUTFChars(coin, nullptr);
  if (!coinChars) return 0;
  HigFeedDepth d{};
  int32_t ok = hig_feed_get_depth(reinterpret_cast<const HigFeed*>(feedPtr), coinChars, &d);
  env->ReleaseStringUTFChars(coin, coinChars);
  if (!ok || !d.valid) return 0;
  jdouble buf[24];
  buf[0] = static_cast<jdouble>(d.bid_count);
  buf[1] = static_cast<jdouble>(d.ask_count);
  buf[2] = d.time_ms;
  buf[3] = d.received_at_ms;
  for (int i = 0; i < 5; ++i) {
    buf[4 + i] = d.bid_px[i];
    buf[9 + i] = d.bid_sz[i];
    buf[14 + i] = d.ask_px[i];
    buf[19 + i] = d.ask_sz[i];
  }
  env->SetDoubleArrayRegion(outDoubles, 0, 24, buf);
  return 1;
#else
  (void)env; (void)feedPtr; (void)coin; (void)outDoubles;
  return 0;
#endif
}

JNIEXPORT void JNICALL
Java_com_bloxwap_hig_viewport_HigViewportBridge_nativeFeedGetGenerations(
    JNIEnv* env, jclass, jlong feedPtr, jdoubleArray outGens) {
#if defined(HIG_VIEWPORT_RUST_LINKED) && HIG_VIEWPORT_RUST_LINKED
  if (!outGens || env->GetArrayLength(outGens) < 3) return;
  const auto* feed = reinterpret_cast<const HigFeed*>(feedPtr);
  jdouble buf[3] = {
      feedPtr ? static_cast<jdouble>(hig_feed_quotes_generation(feed)) : 0.0,
      feedPtr ? static_cast<jdouble>(hig_feed_mids_generation(feed)) : 0.0,
      feedPtr ? static_cast<jdouble>(hig_feed_depth_generation(feed)) : 0.0,
  };
  env->SetDoubleArrayRegion(outGens, 0, 3, buf);
#else
  (void)env; (void)feedPtr; (void)outGens;
#endif
}

#if defined(HIG_VIEWPORT_RUST_LINKED) && HIG_VIEWPORT_RUST_LINKED
struct JniMidsVisitorCtx {
  JNIEnv* env;
  jobject mapObj;
  jmethodID putMethod;
  jclass doubleClass;
  jmethodID doubleValueOf;
};

static void jni_visit_mid_cb(const char* coin_utf8, uint32_t coin_len, double mid, void* user_data) {
  auto* ctx = static_cast<JniMidsVisitorCtx*>(user_data);
  if (!ctx || !coin_utf8 || coin_len == 0) return;
  std::string key(coin_utf8, coin_len);
  jstring jKey = ctx->env->NewStringUTF(key.c_str());
  jobject jVal = ctx->env->CallStaticObjectMethod(ctx->doubleClass, ctx->doubleValueOf, mid);
  if (jKey && jVal) {
    jobject prev = ctx->env->CallObjectMethod(ctx->mapObj, ctx->putMethod, jKey, jVal);
    if (prev) ctx->env->DeleteLocalRef(prev);
  }
  if (jVal) ctx->env->DeleteLocalRef(jVal);
  if (jKey) ctx->env->DeleteLocalRef(jKey);
}
#endif

JNIEXPORT jobject JNICALL
Java_com_bloxwap_hig_viewport_HigViewportBridge_nativeFeedGetAllMids(
    JNIEnv* env, jclass, jlong feedPtr) {
  jclass mapClass = env->FindClass("java/util/HashMap");
  if (!mapClass) return nullptr;
  jmethodID initMethod = env->GetMethodID(mapClass, "<init>", "(I)V");
  jobject mapObj = env->NewObject(mapClass, initMethod, 256);
#if defined(HIG_VIEWPORT_RUST_LINKED) && HIG_VIEWPORT_RUST_LINKED
  if (feedPtr && mapObj) {
    jmethodID putMethod = env->GetMethodID(
        mapClass, "put", "(Ljava/lang/Object;Ljava/lang/Object;)Ljava/lang/Object;");
    jclass doubleClass = env->FindClass("java/lang/Double");
    jmethodID doubleValueOf = env->GetStaticMethodID(doubleClass, "valueOf", "(D)Ljava/lang/Double;");
    if (putMethod && doubleClass && doubleValueOf) {
      JniMidsVisitorCtx ctx{env, mapObj, putMethod, doubleClass, doubleValueOf};
      hig_feed_visit_all_mids(
          reinterpret_cast<const HigFeed*>(feedPtr), jni_visit_mid_cb, &ctx);
    }
    if (doubleClass) env->DeleteLocalRef(doubleClass);
  }
#else
  (void)feedPtr;
#endif
  env->DeleteLocalRef(mapClass);
  return mapObj;
}

JNIEXPORT jint JNICALL
Java_com_bloxwap_hig_viewport_HigViewportBridge_nativeFeedConnectionState(
    JNIEnv*, jclass, jlong feedPtr) {
#if defined(HIG_VIEWPORT_RUST_LINKED) && HIG_VIEWPORT_RUST_LINKED
  if (!feedPtr) return 0;
  return static_cast<jint>(hig_feed_connection_state(reinterpret_cast<const HigFeed*>(feedPtr)));
#else
  (void)feedPtr;
  return 0;
#endif
}

JNIEXPORT void JNICALL
Java_com_bloxwap_hig_viewport_HigViewportBridge_nativeFeedDestroy(JNIEnv*, jclass, jlong feedPtr) {
#if defined(HIG_VIEWPORT_RUST_LINKED) && HIG_VIEWPORT_RUST_LINKED
  if (feedPtr) hig_feed_destroy(reinterpret_cast<HigFeed*>(feedPtr));
#else
  (void)feedPtr;
#endif
}

JNIEXPORT jlong JNICALL
Java_com_bloxwap_hig_viewport_HigViewportBridge_nativeVpCreateAndroid(
    JNIEnv* env, jclass, jobject surface, jint widthPx, jint heightPx, jfloat dpr) {
#if defined(HIG_VIEWPORT_RUST_LINKED) && HIG_VIEWPORT_RUST_LINKED
  if (!surface) return 0;
  ANativeWindow* window = ANativeWindow_fromSurface(env, surface);
  if (!window) return 0;
  HigViewport* vp = hig_vp_create_android(
      window, static_cast<uint32_t>(widthPx), static_cast<uint32_t>(heightPx), dpr);
  ANativeWindow_release(window);
  return reinterpret_cast<jlong>(vp);
#else
  (void)env; (void)surface; (void)widthPx; (void)heightPx; (void)dpr;
  return 0;
#endif
}

JNIEXPORT void JNICALL
Java_com_bloxwap_hig_viewport_HigViewportBridge_nativeVpAttachWindow(
    JNIEnv* env, jclass, jlong vpPtr, jobject surface, jint widthPx, jint heightPx, jfloat dpr) {
#if defined(HIG_VIEWPORT_RUST_LINKED) && HIG_VIEWPORT_RUST_LINKED
  if (!vpPtr || !surface) return;
  ANativeWindow* window = ANativeWindow_fromSurface(env, surface);
  if (!window) return;
  hig_vp_attach_android_window(
      reinterpret_cast<HigViewport*>(vpPtr),
      window,
      static_cast<uint32_t>(widthPx),
      static_cast<uint32_t>(heightPx),
      dpr);
  ANativeWindow_release(window);
#else
  (void)env; (void)vpPtr; (void)surface; (void)widthPx; (void)heightPx; (void)dpr;
#endif
}

JNIEXPORT void JNICALL
Java_com_bloxwap_hig_viewport_HigViewportBridge_nativeVpDetachSurface(JNIEnv*, jclass, jlong vpPtr) {
#if defined(HIG_VIEWPORT_RUST_LINKED) && HIG_VIEWPORT_RUST_LINKED
  if (vpPtr) hig_vp_detach_surface(reinterpret_cast<HigViewport*>(vpPtr));
#else
  (void)vpPtr;
#endif
}

JNIEXPORT void JNICALL
Java_com_bloxwap_hig_viewport_HigViewportBridge_nativeVpBindFeed(
    JNIEnv*, jclass, jlong vpPtr, jlong feedPtr) {
#if defined(HIG_VIEWPORT_RUST_LINKED) && HIG_VIEWPORT_RUST_LINKED
  if (!vpPtr) return;
  hig_vp_bind_feed(reinterpret_cast<HigViewport*>(vpPtr), reinterpret_cast<HigFeed*>(feedPtr));
#else
  (void)vpPtr; (void)feedPtr;
#endif
}

JNIEXPORT void JNICALL
Java_com_bloxwap_hig_viewport_HigViewportBridge_nativeVpResize(
    JNIEnv*, jclass, jlong vpPtr, jint widthPx, jint heightPx, jfloat dpr) {
#if defined(HIG_VIEWPORT_RUST_LINKED) && HIG_VIEWPORT_RUST_LINKED
  if (!vpPtr) return;
  hig_vp_resize(
      reinterpret_cast<HigViewport*>(vpPtr),
      static_cast<uint32_t>(widthPx),
      static_cast<uint32_t>(heightPx),
      dpr);
#else
  (void)vpPtr; (void)widthPx; (void)heightPx; (void)dpr;
#endif
}

JNIEXPORT void JNICALL
Java_com_bloxwap_hig_viewport_HigViewportBridge_nativeVpDestroy(JNIEnv*, jclass, jlong vpPtr) {
#if defined(HIG_VIEWPORT_RUST_LINKED) && HIG_VIEWPORT_RUST_LINKED
  if (vpPtr) hig_vp_destroy(reinterpret_cast<HigViewport*>(vpPtr));
#else
  (void)vpPtr;
#endif
}

JNIEXPORT void JNICALL
Java_com_bloxwap_hig_viewport_HigViewportBridge_nativeVpPushPrice(
    JNIEnv*, jclass, jlong vpPtr, jdouble price, jdouble timestampMs, jboolean snap) {
#if defined(HIG_VIEWPORT_RUST_LINKED) && HIG_VIEWPORT_RUST_LINKED
  if (vpPtr) hig_vp_push_price(reinterpret_cast<HigViewport*>(vpPtr), price, timestampMs, snap ? 1 : 0);
#else
  (void)vpPtr; (void)price; (void)timestampMs; (void)snap;
#endif
}

JNIEXPORT void JNICALL
Java_com_bloxwap_hig_viewport_HigViewportBridge_nativeVpResetCoin(
    JNIEnv*, jclass, jlong vpPtr, jdouble initialPriceOrNaN, jdouble timestampMs) {
#if defined(HIG_VIEWPORT_RUST_LINKED) && HIG_VIEWPORT_RUST_LINKED
  if (vpPtr) hig_vp_reset_coin(reinterpret_cast<HigViewport*>(vpPtr), initialPriceOrNaN, timestampMs);
#else
  (void)vpPtr; (void)initialPriceOrNaN; (void)timestampMs;
#endif
}

JNIEXPORT void JNICALL
Java_com_bloxwap_hig_viewport_HigViewportBridge_nativeVpSetPosition(
    JNIEnv*, jclass, jlong vpPtr, jboolean active, jboolean isShort,
    jdouble breakEvenPx, jdouble pnlUsd, jdouble returnRatio, jint capsuleMode,
    jdouble pnlSlope, jdouble pnlOffset, jdouble marginPerPrice) {
#if defined(HIG_VIEWPORT_RUST_LINKED) && HIG_VIEWPORT_RUST_LINKED
  if (!vpPtr) return;
  HigPositionSpec spec{
      static_cast<uint8_t>(active ? 1 : 0),
      static_cast<uint8_t>(isShort ? 1 : 0),
      breakEvenPx,
      pnlUsd,
      returnRatio,
      static_cast<uint8_t>(capsuleMode & 0xFF),
      pnlSlope,
      pnlOffset,
      marginPerPrice};
  hig_vp_set_position(reinterpret_cast<HigViewport*>(vpPtr), &spec);
#else
  (void)vpPtr; (void)active; (void)isShort; (void)breakEvenPx; (void)pnlUsd; (void)returnRatio;
  (void)capsuleMode; (void)pnlSlope; (void)pnlOffset; (void)marginPerPrice;
#endif
}

JNIEXPORT void JNICALL
Java_com_bloxwap_hig_viewport_HigViewportBridge_nativeVpSetTargets(
    JNIEnv* env, jclass, jlong vpPtr, jdoubleArray prices, jintArray targetIds,
    jintArray colorsRgba8, jbyteArray dashStyles, jbyteArray hasLabels,
    jshortArray labelSlots, jint count) {
#if defined(HIG_VIEWPORT_RUST_LINKED) && HIG_VIEWPORT_RUST_LINKED
  if (!vpPtr) return;
  if (count <= 0 || !prices || !targetIds || !colorsRgba8 || !dashStyles || !hasLabels || !labelSlots) {
    hig_vp_set_targets(reinterpret_cast<HigViewport*>(vpPtr), nullptr, 0);
    return;
  }
  constexpr jint kMaxTargets = 256;
  const jint safeCount = count > kMaxTargets ? kMaxTargets : count;
  if (env->GetArrayLength(prices) < safeCount ||
      env->GetArrayLength(targetIds) < safeCount ||
      env->GetArrayLength(colorsRgba8) < safeCount ||
      env->GetArrayLength(dashStyles) < safeCount ||
      env->GetArrayLength(hasLabels) < safeCount ||
      env->GetArrayLength(labelSlots) < safeCount) {
    return;
  }
  jdouble* pPrices = env->GetDoubleArrayElements(prices, nullptr);
  jint* pIds = env->GetIntArrayElements(targetIds, nullptr);
  jint* pColors = env->GetIntArrayElements(colorsRgba8, nullptr);
  jbyte* pDashes = env->GetByteArrayElements(dashStyles, nullptr);
  jbyte* pHasLabels = env->GetByteArrayElements(hasLabels, nullptr);
  jshort* pSlots = env->GetShortArrayElements(labelSlots, nullptr);

  if (pPrices && pIds && pColors && pDashes && pHasLabels && pSlots) {
    std::vector<HigTargetSpec> specs(static_cast<size_t>(safeCount));
    for (int i = 0; i < safeCount; ++i) {
      specs[static_cast<size_t>(i)] = HigTargetSpec{
          pPrices[i],
          static_cast<uint32_t>(pIds[i]),
          static_cast<uint32_t>(pColors[i]),
          static_cast<uint8_t>(pDashes[i]),
          static_cast<uint8_t>(pHasLabels[i]),
          static_cast<uint16_t>(pSlots[i])};
    }
    hig_vp_set_targets(reinterpret_cast<HigViewport*>(vpPtr), specs.data(), static_cast<uint32_t>(specs.size()));
  }

  if (pPrices) env->ReleaseDoubleArrayElements(prices, pPrices, JNI_ABORT);
  if (pIds) env->ReleaseIntArrayElements(targetIds, pIds, JNI_ABORT);
  if (pColors) env->ReleaseIntArrayElements(colorsRgba8, pColors, JNI_ABORT);
  if (pDashes) env->ReleaseByteArrayElements(dashStyles, pDashes, JNI_ABORT);
  if (pHasLabels) env->ReleaseByteArrayElements(hasLabels, pHasLabels, JNI_ABORT);
  if (pSlots) env->ReleaseShortArrayElements(labelSlots, pSlots, JNI_ABORT);
#else
  (void)env; (void)vpPtr; (void)prices; (void)targetIds; (void)colorsRgba8;
  (void)dashStyles; (void)hasLabels; (void)labelSlots; (void)count;
#endif
}

JNIEXPORT void JNICALL
Java_com_bloxwap_hig_viewport_HigViewportBridge_nativeVpSetInsets(
    JNIEnv*, jclass, jlong vpPtr, jfloat left, jfloat right,
    jfloat topLabel, jfloat bottomLabel, jfloat pillWidth) {
#if defined(HIG_VIEWPORT_RUST_LINKED) && HIG_VIEWPORT_RUST_LINKED
  if (!vpPtr) return;
  hig_vp_set_insets(reinterpret_cast<HigViewport*>(vpPtr), left, right, topLabel, bottomLabel, pillWidth);
#else
  (void)vpPtr; (void)left; (void)right; (void)topLabel; (void)bottomLabel; (void)pillWidth;
#endif
}

JNIEXPORT void JNICALL
Java_com_bloxwap_hig_viewport_HigViewportBridge_nativeVpSetTheme(
    JNIEnv*, jclass, jlong vpPtr, jint background, jint nested, jint action,
    jint positive, jint negative, jint muted, jint foreground) {
#if defined(HIG_VIEWPORT_RUST_LINKED) && HIG_VIEWPORT_RUST_LINKED
  if (!vpPtr) return;
  HigThemePalette palette{
      static_cast<uint32_t>(background),
      static_cast<uint32_t>(nested),
      static_cast<uint32_t>(action),
      static_cast<uint32_t>(positive),
      static_cast<uint32_t>(negative),
      static_cast<uint32_t>(muted),
      static_cast<uint32_t>(foreground)};
  hig_vp_set_theme(reinterpret_cast<HigViewport*>(vpPtr), &palette);
#else
  (void)vpPtr; (void)background; (void)nested; (void)action;
  (void)positive; (void)negative; (void)muted; (void)foreground;
#endif
}

JNIEXPORT void JNICALL
Java_com_bloxwap_hig_viewport_HigViewportBridge_nativeVpSetFlags(
    JNIEnv*, jclass, jlong vpPtr, jboolean degen, jboolean reducedMotion,
    jboolean motionBlur, jboolean outcomeMode, jboolean displayP3) {
#if defined(HIG_VIEWPORT_RUST_LINKED) && HIG_VIEWPORT_RUST_LINKED
  if (!vpPtr) return;
  hig_vp_set_flags(
      reinterpret_cast<HigViewport*>(vpPtr),
      degen ? 1 : 0,
      reducedMotion ? 1 : 0,
      motionBlur ? 1 : 0,
      outcomeMode ? 1 : 0,
      displayP3 ? 1 : 0);
#else
  (void)vpPtr; (void)degen; (void)reducedMotion; (void)motionBlur; (void)outcomeMode; (void)displayP3;
#endif
}

JNIEXPORT void JNICALL
Java_com_bloxwap_hig_viewport_HigViewportBridge_nativeVpSetNumberFormat(
    JNIEnv* env, jclass, jlong vpPtr, jstring groupSep, jstring decimalSep,
    jstring currencyPrefix, jstring currencySuffix, jstring percentSuffix) {
#if defined(HIG_VIEWPORT_RUST_LINKED) && HIG_VIEWPORT_RUST_LINKED
  if (!vpPtr) return;
  const char* g = groupSep ? env->GetStringUTFChars(groupSep, nullptr) : nullptr;
  const char* d = decimalSep ? env->GetStringUTFChars(decimalSep, nullptr) : nullptr;
  const char* cp = currencyPrefix ? env->GetStringUTFChars(currencyPrefix, nullptr) : nullptr;
  const char* cs = currencySuffix ? env->GetStringUTFChars(currencySuffix, nullptr) : nullptr;
  const char* ps = percentSuffix ? env->GetStringUTFChars(percentSuffix, nullptr) : nullptr;
  hig_vp_set_number_format(reinterpret_cast<HigViewport*>(vpPtr), g, d, cp, cs, ps);
  if (g) env->ReleaseStringUTFChars(groupSep, g);
  if (d) env->ReleaseStringUTFChars(decimalSep, d);
  if (cp) env->ReleaseStringUTFChars(currencyPrefix, cp);
  if (cs) env->ReleaseStringUTFChars(currencySuffix, cs);
  if (ps) env->ReleaseStringUTFChars(percentSuffix, ps);
#else
  (void)env; (void)vpPtr; (void)groupSep; (void)decimalSep;
  (void)currencyPrefix; (void)currencySuffix; (void)percentSuffix;
#endif
}

JNIEXPORT void JNICALL
Java_com_bloxwap_hig_viewport_HigViewportBridge_nativeVpUploadLabelAtlas(
    JNIEnv* env, jclass, jlong vpPtr, jbyteArray rgbaBytes, jint width, jint height,
    jfloatArray slotData, jint slotCount) {
#if defined(HIG_VIEWPORT_RUST_LINKED) && HIG_VIEWPORT_RUST_LINKED
  constexpr jint kMaxTextureDim = 8192;
  constexpr jint kMaxLabelSlots = 256;
  if (!vpPtr || !rgbaBytes || width <= 0 || height <= 0 ||
      width > kMaxTextureDim || height > kMaxTextureDim) {
    return;
  }
  const uint64_t expectedBytes =
      static_cast<uint64_t>(width) * static_cast<uint64_t>(height) * 4ULL;
  const jsize rgbaLen = env->GetArrayLength(rgbaBytes);
  if (rgbaLen < 0 || static_cast<uint64_t>(rgbaLen) < expectedBytes) {
    return;
  }
  jbyte* pixels = env->GetByteArrayElements(rgbaBytes, nullptr);
  if (!pixels) return;
  std::vector<HigLabelSlotRect> slots;
  if (slotData && slotCount > 0) {
    const jint safeSlotCount = slotCount > kMaxLabelSlots ? kMaxLabelSlots : slotCount;
    const uint64_t expectedFloats = static_cast<uint64_t>(safeSlotCount) * 6ULL;
    const jsize slotDataLen = env->GetArrayLength(slotData);
    if (slotDataLen >= 0 && static_cast<uint64_t>(slotDataLen) >= expectedFloats) {
      jfloat* floats = env->GetFloatArrayElements(slotData, nullptr);
      if (floats) {
        slots.resize(static_cast<size_t>(safeSlotCount));
        for (int i = 0; i < safeSlotCount; ++i) {
          int base = i * 6;
          slots[static_cast<size_t>(i)] = HigLabelSlotRect{
              floats[base], floats[base + 1], floats[base + 2], floats[base + 3],
              floats[base + 4], floats[base + 5]};
        }
        env->ReleaseFloatArrayElements(slotData, floats, JNI_ABORT);
      }
    }
  }
  hig_vp_upload_label_atlas(
      reinterpret_cast<HigViewport*>(vpPtr),
      reinterpret_cast<const uint8_t*>(pixels),
      static_cast<uint32_t>(width),
      static_cast<uint32_t>(height),
      slots.empty() ? nullptr : slots.data(),
      static_cast<uint32_t>(slots.size()));
  env->ReleaseByteArrayElements(rgbaBytes, pixels, JNI_ABORT);
#else
  (void)env; (void)vpPtr; (void)rgbaBytes; (void)width; (void)height; (void)slotData; (void)slotCount;
#endif
}

JNIEXPORT jint JNICALL
Java_com_bloxwap_hig_viewport_HigViewportBridge_nativeVpRenderFrame(
    JNIEnv* env, jclass, jlong vpPtr, jdouble frameTimeMs, jintArray outEventPairs) {
#if defined(HIG_VIEWPORT_RUST_LINKED) && HIG_VIEWPORT_RUST_LINKED
  if (!vpPtr) return 0;
  HigCrossEvent events[4];
  uint32_t count = hig_vp_render_frame(reinterpret_cast<HigViewport*>(vpPtr), frameTimeMs, events, 4);
  if (count > 0 && outEventPairs) {
    jint pairs[8];
    for (uint32_t i = 0; i < count; ++i) {
      pairs[i * 2] = static_cast<jint>(events[i].target_id);
      pairs[i * 2 + 1] = static_cast<jint>(events[i].direction);
    }
    env->SetIntArrayRegion(outEventPairs, 0, static_cast<jsize>(count * 2), pairs);
  }
  return static_cast<jint>(count);
#else
  (void)env; (void)vpPtr; (void)frameTimeMs; (void)outEventPairs;
  return 0;
#endif
}

}  // extern "C"
