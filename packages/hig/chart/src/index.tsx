"use client";
// @bloxwap/hig/chart: the HIG adapter for @bloxwap/chart (#96). No other entry imports @bloxwap/chart, and
// @bloxwap/hig declares it as a required peer, never optional.
import React,{Suspense,lazy,useMemo} from 'react';
import type {ChartProps} from '@bloxwap/chart/react';
import type {DeepPartial,ChartConfig} from '@bloxwap/chart/config';
import {nativeSrgb} from '@bloxwap/hig/tokens/native-colors';
import * as en from '@bloxwap/hig/contracts/messages';
import {useHIG,useColors} from '@bloxwap/hig/react/provider';
const Chart=/* @__PURE__ */ lazy(()=>import('@bloxwap/chart/react').then(m=>({default:m.Chart})));
export const chartTheme:DeepPartial<ChartConfig>={theme:{background:nativeSrgb.surface,textColor:nativeSrgb.text,borderColor:nativeSrgb.border,fontFamily:'Bloxwap Sans, system-ui, sans-serif',monoFamily:'Bloxwap Mono, monospace'},grid:{color:nativeSrgb.border},crosshair:{color:nativeSrgb.muted,labelBackground:nativeSrgb.action,labelColor:nativeSrgb.onAction},series:{upColor:nativeSrgb.buy,downColor:nativeSrgb.sell}};
/** Web canvas only. Native uses labeled price rows; no embedded engine or WebView claim. */
export function PriceChart({summary,...props}:ChartProps & {summary:string}){const {messages}=useHIG();const colors=useColors();const theme=useMemo(()=>({...chartTheme,crosshair:{...chartTheme.crosshair,labelBackground:colors.action,labelColor:colors.onAction}}),[colors]);return <figure><figcaption>{summary}</figcaption><Suspense fallback={<p role='status'>{messages.loadingChart??en.loadingChart}</p>}><Chart {...props} preset={theme}/></Suspense></figure>;}
export {AltimeterChart,type AltimeterChartProps,type AltimeterPosition} from './altimeter-chart.js';
export type {AltimeterTarget} from './altimeter-targets.js';
export {bitcoinPrice,type AltimeterFeed} from './bitcoin-price.js';
export {OutcomeChart,type OutcomeChartProps} from './outcome-chart.js';
export {outcomeColors,type Outcome,type OutcomeFeed,type TargetLabelInsets} from './outcome-model.js';
export {championsLeagueWinner} from './champions-league.js';
