"use client";
import React,{useId,useMemo} from 'react';
import {formatNumber} from '@bloxwap/hig/contracts/format';
import {useNumberLocale} from './provider.js';
import {NumberFlow} from './animated-number.js';
import {figureProps,type Figure} from './figure.js';
/** Colour roles a segment can take. They follow the token palette (and a host's market colours) like any other role. */
export type BarMarkTone='positive'|'info'|'warning'|'negative'|'muted'|'faint';
/** The order segments take tones in when they name neither a `tone` nor a `color`. */
export const barMarkTones:readonly BarMarkTone[]=['positive','info','warning','negative','muted','faint'];
/** A legend amount that can change while the bar is shown: formatted with `options` between `prefix` and `suffix`, and updated place by place. `null` reads as unknown. */
export type BarMarkFigure=Figure;
/** One part of the bar. `value` is in the host's own unit; only its share of the whole is drawn. `detail` is shown after the label: host-formatted text, such as `12.4 GB`, or a live figure. `color` is a host hex for a category outside the tone roles. */
export interface BarMarkElement {id?:string;label:string;value:number;tone?:BarMarkTone;color?:string;detail?:string|BarMarkFigure}
export interface BarMarkProps extends Omit<React.HTMLAttributes<HTMLElement>,'title'> {
 title:string;
 /** A line on the trailing edge of the title row, such as `59.2 GB of 64 GB used`. */
 description?:React.ReactNode;
 elements:readonly BarMarkElement[];
 /** The whole the elements are parts of. When it is larger than their sum the remainder stays empty track. Defaults to the sum. */
 total?:number;
 /** Set false to hide the legend; the labels and shares stay available to assistive technology. */
 legend?:boolean;
 /** `small` draws a 12-unit bar for a secondary breakdown under a main one. */
 size?:'default'|'small';
 /** Set false to draw no card: no surface fill, padding or radius. The title row, bar and legend keep their spacing. Default `true`. */
 surface?:boolean;
}
const amount=(value:number)=>Number.isFinite(value)&&value>0?value:0;
/** Shares of the whole for each element, and the empty remainder, as fractions of 1. Negative and non-finite values count as nothing. */
export function barMarkShares(elements:readonly BarMarkElement[],total?:number):{shares:number[];rest:number}{
 const values=elements.map(element=>amount(element.value)),given=amount(total??0);
 let maxValue=given;
 for(const value of values)if(value>maxValue)maxValue=value;
 if(!(maxValue>0))return {shares:values.map(()=>0),rest:1};
 let sum=0;for(const value of values)sum+=value;
 if(Number.isFinite(sum)){
  const whole=Math.max(given,sum);
  return {shares:values.map(value=>value/whole),rest:Math.max(0,(whole-sum)/whole)};
 }
 const scaled=values.map(value=>value/maxValue),scaledGiven=given/maxValue;
 const scaledSum=scaled.reduce((a,b)=>a+b,0),scaledWhole=Math.max(scaledGiven,scaledSum);
 return {shares:scaled.map(value=>value/scaledWhole),rest:Math.max(0,(scaledWhole-scaledSum)/scaledWhole)};
}
const percentOptions:Intl.NumberFormatOptions={style:'percent',maximumFractionDigits:1};
const BarContents=React.memo(function BarContents({elements,total,legend}:Pick<BarMarkProps,'elements'|'total'|'legend'>){
 const locale=useNumberLocale();const {shares,rest:remainder}=useMemo(()=>barMarkShares(elements,total),[elements,total]);
 const percentages=useMemo(()=>shares.map(share=>formatNumber(share,locale,percentOptions)),[shares,locale]);
 const paints=useMemo(()=>elements.map(({color,tone},index)=>color
  ?{style:{'--hig-bar-mark-color':color} as React.CSSProperties}
  :{'data-tone':tone??barMarkTones[index%barMarkTones.length]}),[elements]);
 return <>
  <div className='hig-bar-mark-bar' aria-hidden='true'>{elements.map((element,index)=>shares[index]>0&&<span key={element.id??index} className='hig-bar-mark-segment' {...paints[index]} style={{...paints[index].style,flexGrow:shares[index]}}/>)}{remainder>0&&<span className='hig-bar-mark-rest' style={{flexGrow:remainder}}/>}</div>
  <ul className={legend?'hig-bar-mark-legend':'hig-sr-only'}>{elements.map((element,index)=><li key={element.id??index}><span className='hig-bar-mark-dot' aria-hidden='true' {...paints[index]}/><span>{element.label}</span>{element.detail&&<span className='hig-bar-mark-detail'>{typeof element.detail==='string'?element.detail:<NumberFlow {...figureProps(element.detail)}/>}</span>}<span className='hig-sr-only'>{percentages[index]}</span></li>)}</ul>
 </>;
});
/** A one-dimensional stacked bar: a titled card whose single bar is divided among its elements, with a legend naming each part. */
export function BarMark({title,description,elements,total,legend=true,size='default',surface=true,className,...rest}:BarMarkProps){
 const id=useId();
 return <section {...rest} className={`${surface?'hig-surface ':''}hig-bar-mark${className?` ${className}`:''}`} data-surface={surface?undefined:'false'} data-size={size==='small'?size:undefined} aria-labelledby={id}>
  <div className='hig-bar-mark-header'><strong id={id} className='hig-bar-mark-title'>{title}</strong>{description!=null&&<span className='hig-bar-mark-description'>{description}</span>}</div>
  <BarContents elements={elements} total={total} legend={legend}/>
 </section>;
}
