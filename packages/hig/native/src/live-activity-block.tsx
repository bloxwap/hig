import React from 'react';
import {StyleSheet, View, type ViewProps} from 'react-native';
import Svg, {Circle, G, Path} from 'react-native-svg';
import {
 LIVE_ACTIVITY_MAX_POSITIONS,
 LIVE_ACTIVITY_MINIMAL_CENTER,
 LIVE_ACTIVITY_MINIMAL_RADIUS,
 LIVE_ACTIVITY_MINIMAL_SIZE,
 LIVE_ACTIVITY_MINIMAL_STROKE,
 LIVE_ACTIVITY_RING_CENTER,
 LIVE_ACTIVITY_RING_RADIUS,
 LIVE_ACTIVITY_RING_SIZE,
 LIVE_ACTIVITY_RING_STROKE,
 liveActivityExitText,
 liveActivityMark,
 liveActivityMinimalArcs,
 liveActivityRingArc,
 liveActivitySlice,
 liveActivitySummary,
 liveActivityWarning,
 type LiveActivityMode,
 type LiveActivityPosition,
 type LiveActivitySuggestedExit,
 type LiveActivitySummary,
 type LiveActivityTrend,
} from '@bloxwap/hig/contracts/live-activity';
import {formatLeverage, formatNumber} from '@bloxwap/hig/contracts/format';
import {withAlpha} from '@bloxwap/hig/tokens/with-alpha';
import {brandMark as mark} from '@bloxwap/hig/tokens/brand';
import {useColors, useColorSpace, useMonoFontFamily, useNumberLocale} from './provider.js';
import {Text} from './surface.js';

export {
 LIVE_ACTIVITY_MAX_POSITIONS,
 LIVE_ACTIVITY_WARNING_THRESHOLD,
 liveActivityMark,
 liveActivityMinimalArcs,
 liveActivityProgress,
 liveActivityRingArc,
 liveActivitySlice,
 liveActivitySummary,
 liveActivityWarning,
 type LiveActivityMode,
 type LiveActivityPosition,
 type LiveActivitySide,
 type LiveActivitySuggestedExit,
 type LiveActivitySummary,
 type LiveActivityTrend,
} from '@bloxwap/hig/contracts/live-activity';

/** One open position shown inside `LiveActivityBlock`, with an optional custom icon element for the position rings. */
export interface LiveActivityItem extends LiveActivityPosition {
 /** Optional icon drawn inside the ring centre. Falls back to `mark` or the first character of `symbol`. */
 icon?: React.ReactNode;
}

export interface LiveActivityBlockProps extends Omit<ViewProps, 'children'> {
 /** Defaults to the Lock Screen. The Dynamic Island supports expanded, compact and minimal modes. */
 mode?: LiveActivityMode;
 /** Open positions to render (capped at `maxPositions`, default 5). */
 positions: readonly LiveActivityItem[];
 /** Lock Screen and expanded header title supplied by the host (for example `'Positions'`). */
 title?: string;
 /** Accessible description of the live activity state for assistive technology. */
 label: string;
 /** Custom brand mark for the Lock Screen and expanded header and Compact leading slot. Defaults to the circular Bloxwap brand mark. */
 brand?: React.ReactNode;
 /** Maximum number of positions drawn (default 5). */
 maxPositions?: number;
 /** One muted line below the rings. Hidden on compact and minimal islands. */
 suggestedExit?: LiveActivitySuggestedExit;
 /** Explicit winning/losing counts in the Lock Screen and expanded header; defaults to counting all `positions`. */
 summary?: LiveActivitySummary;
}

function BrandCircle({size, space}: {size: number; space: 'srgb' | 'displayP3'}) {
 const half = mark.size / 2;
 return (
  <Svg width={size} height={size} viewBox={mark.viewBox} accessibilityElementsHidden importantForAccessibility='no-hide-descendants'>
   <Circle cx={half} cy={half} r={half} fill={mark.fill[space]}/>
   <G fill='none' stroke={mark.stroke[space]} strokeWidth={String(mark.strokeWidth)} strokeLinecap={mark.strokeLinecap}>
    {mark.paths.map(d => <Path key={d} d={d}/>)}
   </G>
  </Svg>
 );
}

function Triangle({up, size, color}: {up: boolean; size: number; color: string}) {
 return (
  <Svg width={size} height={size} viewBox='0 0 8 8' accessibilityElementsHidden importantForAccessibility='no-hide-descendants'>
   <Path d={up ? 'M4 1.4 7 6.6H1Z' : 'M4 6.6 7 1.4H1Z'} fill={color}/>
  </Svg>
 );
}

const ringSize = 58;

/** Live positions for the Lock Screen and the expanded, compact and minimal Dynamic Island. */
export function LiveActivityBlock({
 mode = 'lock-screen',
 positions,
 title,
 label,
 brand,
 maxPositions = LIVE_ACTIVITY_MAX_POSITIONS,
 suggestedExit,
 summary,
 style,
 testID,
 ...rest
}: LiveActivityBlockProps) {
 const colors = useColors();
 const locale = useNumberLocale();
 const mono = useMonoFontFamily();
 const space = useColorSpace() === 'display-p3' ? 'displayP3' : 'srgb';
 const visible = liveActivitySlice(positions, maxPositions);
 const toneFor = (trend: LiveActivityTrend) => trend === 'up' ? colors.up : colors.down;

 if (mode === 'compact') {
  return (
   <View {...rest} testID={testID} accessible accessibilityRole='image' accessibilityLabel={label} style={[styles.compact, {backgroundColor: colors.background}, style]}>
    {brand ?? <BrandCircle size={22} space={space}/>}
    <View style={styles.dots} accessibilityElementsHidden importantForAccessibility='no-hide-descendants'>
     {visible.map(position => {
      const tone = toneFor(position.trend);
      return liveActivityWarning(position) ? (
       <View key={position.id} testID={testID && `${testID}-dot-${position.id}`} style={[styles.dotHalo, {borderColor: colors.warning}]}>
        <View style={[styles.dot, {backgroundColor: tone}]}/>
       </View>
      ) : (
       <View key={position.id} testID={testID && `${testID}-dot-${position.id}`} style={[styles.dot, {backgroundColor: tone}]}/>
      );
     })}
    </View>
   </View>
  );
 }

 if (mode === 'minimal') {
  const arcs = liveActivityMinimalArcs(visible.length);
  return (
   <View {...rest} testID={testID} accessible accessibilityRole='image' accessibilityLabel={label} style={[styles.minimal, {backgroundColor: colors.background}, style]}>
    <Svg width={LIVE_ACTIVITY_MINIMAL_SIZE} height={LIVE_ACTIVITY_MINIMAL_SIZE} viewBox={`0 0 ${LIVE_ACTIVITY_MINIMAL_SIZE} ${LIVE_ACTIVITY_MINIMAL_SIZE}`} accessibilityElementsHidden importantForAccessibility='no-hide-descendants'>
     {arcs.length === 0
      ? <Circle cx={LIVE_ACTIVITY_MINIMAL_CENTER} cy={LIVE_ACTIVITY_MINIMAL_CENTER} r={LIVE_ACTIVITY_MINIMAL_RADIUS} fill='none' stroke={withAlpha(colors.text, .2)} strokeWidth={LIVE_ACTIVITY_MINIMAL_STROKE}/>
      : arcs.map((d, index) => (
        <Path key={visible[index].id} d={d} fill='none' stroke={toneFor(visible[index].trend)} strokeWidth={LIVE_ACTIVITY_MINIMAL_STROKE} strokeLinecap='round'/>
      ))}
    </Svg>
   </View>
  );
 }

 const exit = suggestedExit && liveActivityExitText(suggestedExit);
 const counts = summary ?? liveActivitySummary(positions);
 return (
  <View {...rest} testID={testID} accessible accessibilityRole='summary' accessibilityLabel={exit ? [label, exit].join('. ') : label} style={[styles.lockScreen, mode === 'expanded' && styles.expanded, {backgroundColor: colors.background}, style]}>
   <View style={styles.head}>
    <View style={styles.lead}>
     {brand ?? <BrandCircle size={24} space={space}/>}
     {title ? <Text numberOfLines={1} style={[styles.title, {color: colors.text}]}>{title}</Text> : null}
    </View>
    <View style={styles.counts}>
     <View style={styles.count}>
      <Text style={[styles.countText, {color: colors.up}]}>{formatNumber(counts.up, locale)}</Text>
      <Triangle up size={8} color={colors.up}/>
     </View>
     <View style={styles.count}>
      <Text style={[styles.countText, {color: colors.down}]}>{formatNumber(counts.down, locale)}</Text>
      <Triangle up={false} size={8} color={colors.down}/>
     </View>
    </View>
   </View>
   <View style={styles.grid}>
    {visible.map(position => {
     const tone = toneFor(position.trend);
     const arc = liveActivityRingArc(position.progress, position.trend);
     const warning = liveActivityWarning(position);
     const arrow = position.trend === 'up' ? 'M33.6 8.5h4.8M36.6 6.7l1.8 1.8-1.8 1.8' : 'M38.4 8.5h-4.8M35.4 6.7l-1.8 1.8 1.8 1.8';
     return (
      <View key={position.id} testID={testID && `${testID}-item-${position.id}`} style={styles.item}>
       <View style={styles.ringBox}>
        <Svg width='100%' height='100%' viewBox={`0 0 ${LIVE_ACTIVITY_RING_SIZE} ${LIVE_ACTIVITY_RING_SIZE}`} accessibilityElementsHidden importantForAccessibility='no-hide-descendants'>
         <Circle cx={LIVE_ACTIVITY_RING_CENTER} cy={LIVE_ACTIVITY_RING_CENTER} r={LIVE_ACTIVITY_RING_RADIUS} fill='none' stroke={withAlpha(tone, .22)} strokeWidth={LIVE_ACTIVITY_RING_STROKE}/>
         {arc.full ? (
          <>
           <Circle cx={LIVE_ACTIVITY_RING_CENTER} cy={LIVE_ACTIVITY_RING_CENTER} r={LIVE_ACTIVITY_RING_RADIUS} fill='none' stroke={tone} strokeWidth={LIVE_ACTIVITY_RING_STROKE}/>
           <Path d={arc.tipPath} fill='none' stroke={withAlpha(colors.background, .35)} strokeWidth={LIVE_ACTIVITY_RING_STROKE} strokeLinecap='round' translateX={1} translateY={1}/>
           <Path d={arc.tipPath} fill='none' stroke={tone} strokeWidth={LIVE_ACTIVITY_RING_STROKE} strokeLinecap='round'/>
          </>
         ) : arc.path ? (
          <Path d={arc.path} fill='none' stroke={tone} strokeWidth={LIVE_ACTIVITY_RING_STROKE} strokeLinecap='round'/>
         ) : null}
         <Path d={arrow} fill='none' stroke={colors.background} strokeWidth={1.5} strokeLinecap='round' strokeLinejoin='round'/>
         <Circle cx={LIVE_ACTIVITY_RING_CENTER} cy={LIVE_ACTIVITY_RING_CENTER} r={18} fill={colors.surface}/>
         {warning ? (
          <G>
           <Circle cx={59} cy={13} r={9.5} fill={colors.background}/>
           <Circle cx={59} cy={13} r={8} fill={colors.warning}/>
           <Path d='M59 8.8v4.5' stroke={colors.background} strokeWidth={2.1} strokeLinecap='round'/>
           <Circle cx={59} cy={16.3} r={1.2} fill={colors.background}/>
          </G>
         ) : null}
        </Svg>
        <View style={styles.center} pointerEvents='none' accessibilityElementsHidden importantForAccessibility='no-hide-descendants'>
         {position.icon ?? <Text style={[styles.centerText, {color: colors.text}]}>{liveActivityMark(position)}</Text>}
        </View>
       </View>
       <Text numberOfLines={1} style={[styles.symbol, {color: colors.text}]}>{position.symbol}</Text>
       <View style={styles.leverage}>
        <Triangle up={position.side === 'long'} size={7} color={colors.muted}/>
        <Text style={[styles.leverageText, {color: colors.muted}, mono ? {fontFamily: mono} : undefined]}>{formatLeverage(position.leverage, locale)}</Text>
       </View>
      </View>
     );
    })}
   </View>
   {exit ? <Text style={[styles.exit, {color: colors.muted}]}>{exit}</Text> : null}
  </View>
 );
}

const styles = StyleSheet.create({
 lockScreen: {width: '100%', maxWidth: 420, paddingHorizontal: 18, paddingTop: 16, paddingBottom: 14, borderRadius: 28},
 expanded: {maxWidth: 360, paddingHorizontal: 14, paddingTop: 12, paddingBottom: 12},
 exit: {marginTop: 12, fontSize: 14, lineHeight: 21},
 head: {flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginBottom: 14},
 lead: {flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 1},
 title: {fontSize: 17, lineHeight: 20, fontWeight: '700'},
 counts: {flexDirection: 'row', alignItems: 'center', gap: 12},
 count: {flexDirection: 'row', alignItems: 'center', gap: 4},
 countText: {fontSize: 16, lineHeight: 20, fontWeight: '700', fontVariant: ['tabular-nums']},
 grid: {flexDirection: 'row', justifyContent: 'space-between', gap: 6},
 item: {flex: 1, alignItems: 'center', minWidth: 0},
 ringBox: {width: '100%', maxWidth: ringSize, aspectRatio: 1, alignItems: 'center', justifyContent: 'center'},
 center: {...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center'},
 centerText: {fontSize: 15, lineHeight: 18, fontWeight: '700'},
 symbol: {marginTop: 6, fontSize: 13, lineHeight: 16, fontWeight: '700'},
 leverage: {marginTop: 2, flexDirection: 'row', alignItems: 'center', gap: 3},
 leverageText: {fontSize: 11, lineHeight: 14, fontVariant: ['tabular-nums']},
 compact: {flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 24, minWidth: 224, height: 36, paddingLeft: 8, paddingRight: 12, borderRadius: 9999, alignSelf: 'flex-start'},
 dots: {flexDirection: 'row', alignItems: 'center', gap: 6},
 dot: {width: 8, height: 8, borderRadius: 4},
 dotHalo: {width: 15, height: 15, borderRadius: 7.5, borderWidth: 1.75, alignItems: 'center', justifyContent: 'center'},
 minimal: {width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', alignSelf: 'flex-start'},
});
