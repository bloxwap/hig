import React from 'react';
import {View} from 'react-native';
import {Text} from './surface.js';
import {useColors,useFills} from './provider.js';
/** A badge's meaning, as on web: explicit, never inferred from text or a number's sign. */
export type BadgeTone='neutral'|'positive'|'negative'|'warning'|'info';
export interface BadgeProps {children?:React.ReactNode;/** `positive`, `negative`, `warning` or `info` draws the label in that token role over a 15% wash of it, like web `.hig-badge[data-tone]`; `neutral` (default) keeps the well fill. */tone?:BadgeTone;/** A 6dp status dot in the label colour on the leading edge, hidden from assistive technology. */dot?:boolean;testID?:string}
/** Neutral chip in the dark well fill (one step lighter inside a Surface, Dialog or sheet). */
export function Badge({children,tone='neutral',dot,testID}:BadgeProps){const fills=useFills();const colors=useColors();const accent=tone==='positive'||tone==='negative'||tone==='warning'||tone==='info'?colors[tone]:undefined;
 /* 15% of the role over whatever is behind, as web color-mix with transparent. */
 const fill=accent?`${accent}26`:fills.well;const chip={alignSelf:'flex-start' as const,maxWidth:'100%' as const,backgroundColor:fill,overflow:'hidden' as const,borderRadius:9999,paddingVertical:4,paddingHorizontal:10};const label=accent?{color:accent}:null;
 return dot?<View testID={testID} style={[chip,{flexDirection:'row',alignItems:'center',gap:6}]}><View accessibilityElementsHidden importantForAccessibility='no-hide-descendants' style={{width:6,height:6,borderRadius:3,backgroundColor:accent??colors.text}}/><Text style={[label,{flexShrink:1}]}>{children}</Text></View>:<Text testID={testID} style={label?[chip,label]:chip}>{children}</Text>;}
