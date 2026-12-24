import React from 'react';
import {signalExit} from '@bloxwap/hig/contracts/messages';
import {StyleSheet, View, type ViewProps} from 'react-native';
import Reanimated, {cubicBezier} from 'react-native-reanimated';
import Svg, {Circle, Path} from 'react-native-svg';
import {ArrowDown} from '@bloxwap/icons/native/arrow-down';
import {ArrowUp} from '@bloxwap/icons/native/arrow-up';
import {X} from '@bloxwap/icons/native/x';
import {nativeMetrics} from '@bloxwap/hig/tokens/native-metrics';
import {withAlpha} from '@bloxwap/hig/tokens/with-alpha';
import {useColors, useFills, useMessageOverrides, useReducedMotion} from './provider.js';

export type SignalBlockState = 0 | 1 | 2 | 3;
export type SignalBlockSignals = readonly [boolean, boolean, boolean];
export interface SignalBlockProps extends Omit<ViewProps, 'children'> {
  /** Two-bit centre state: 0b00 no position, 0b01 long, 0b10 short, 0b11 exit. */
  state: SignalBlockState;
  /** Signals one, two and three, in clockwise arc order from the top. Any subset may be live. */
  signals: SignalBlockSignals;
  /** Host words for the direction and live signals, such as `Long, 2 of 3 signals active`. */
  label: string;
  /** Width and height in dp. Defaults to 48 to fit a price-bar row. */
  size?: number;
}

const symbols = [null, ArrowUp, ArrowDown, X];
const point = (angle: number) => {
  const radians = angle * Math.PI / 180;
  return `${48 + 43 * Math.cos(radians)} ${48 + 43 * Math.sin(radians)}`;
};
const arcs = [0, 1, 2].map(index => {
  const start = -82 + index * 120;
  return `M ${point(start)} A 43 43 0 0 1 ${point(start + 104)}`;
});
const arcMotion = {
  transitionProperty: 'opacity',
  transitionDuration: `${nativeMetrics.motion.fast}ms`,
  // Reanimated's CSS transitions take a curve as cubicBezier(), not as a CSS string (it throws).
  transitionTimingFunction: cubicBezier(.22, 1, .36, 1),
} as object;

/** Three converging signals around a circular long, short or exit mark, or an empty no-position disc. */
export function SignalBlock({state, signals, label, size = 48, style, testID, ...rest}: SignalBlockProps) {
  const messages = useMessageOverrides();
  const singleLongSignal = state === 0b01 && signals.filter(Boolean).length === 1;
  const displayState = singleLongSignal ? 0b11 : state;
  const displayLabel = singleLongSignal ? (messages.signalExit ?? signalExit) : label;
  const colors = useColors(), fills = useFills(), reducedMotion = useReducedMotion();
  const tone = displayState === 0b01 ? colors.positive : displayState === 0b10 ? colors.negative : displayState === 0b11 ? colors.warning : colors.muted;
  const Symbol = symbols[displayState];
  return <View {...rest} testID={testID} accessible accessibilityRole='image' accessibilityLabel={displayLabel} style={[{width: size, height: size}, style]}>
    <Svg width={size} height={size} viewBox='0 0 96 96' accessibilityElementsHidden importantForAccessibility='no-hide-descendants'>
      <Circle cx='48' cy='48' r='48' fill={displayState === 0 ? colors.surface : withAlpha(tone, .15)}/>
      {arcs.map(path => <Path key={path} d={path} fill='none' stroke={fills.raised} strokeWidth='4' strokeLinecap='round'/>)}
    </Svg>
    {arcs.map((path, index) => <Reanimated.View key={path} testID={testID && `${testID}-arc-${index + 1}`} pointerEvents='none' style={[StyleSheet.absoluteFill, {opacity: signals[index] ? 1 : 0}, !reducedMotion && arcMotion]}>
      <Svg width={size} height={size} viewBox='0 0 96 96'>
        <Path d={path} fill='none' stroke={tone} strokeWidth='4' strokeLinecap='round'/>
      </Svg>
    </Reanimated.View>)}
    {Symbol&&<View testID={testID && `${testID}-symbol`} pointerEvents='none' accessibilityElementsHidden importantForAccessibility='no-hide-descendants' style={[StyleSheet.absoluteFill, {alignItems: 'center', justifyContent: 'center'}]}>
      <Symbol size={Math.round(size * .42)} color={tone}/>
    </View>}
  </View>;
}
