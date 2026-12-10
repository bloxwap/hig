import React from 'react';
import {View} from 'react-native';
import Svg,{Defs,LinearGradient,Rect,Stop} from 'react-native-svg';

export const GestureSheetHeaderContext=React.createContext<'default'|'custom'|false>(false);
/** The colour the enclosing sheet paints its surface, so a pinned header fades content into the sheet rather than into a host-supplied page colour. */
export const GestureSheetSurfaceContext=React.createContext<string|undefined>(undefined);
export function useBlockHorizontalInset(){
 return React.useContext(GestureSheetHeaderContext)?0:8;
}
export const sheetHandlePadding={paddingTop:28,paddingBottom:0};
export function sheetGripStyle(accent:string){
 return {width:100,height:6,borderRadius:3,backgroundColor:accent,
  boxShadow:[{offsetX:0,offsetY:0,blurRadius:12,color:accent}]};
}

/** The fade behind a pinned sheet header: the surface colour, clearing at the lower edge so content scrolls out under it. */
export const SheetHeaderScrim=React.memo(function SheetHeaderScrim({backdrop,bleed=0,overhang=12}:{backdrop:string;bleed?:number;overhang?:number}){
 const id=React.useId().replace(/[^a-zA-Z0-9_-]/g,'');
 const bodyId=`sheetScrimBody-${id}`,edgeId=`sheetScrimEdge-${id}`;
 return <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{position:'absolute',top:0,left:-bleed,right:-bleed,bottom:-overhang}}>
  <Svg style={{flex:1}} width="100%" viewBox="0 0 1 1" preserveAspectRatio="none">
   <Defs>
    <LinearGradient id={bodyId} x1="0" y1="0" x2="0" y2="1">
     <Stop offset={0} stopColor={backdrop} stopOpacity={1}/>
     <Stop offset={1} stopColor={backdrop} stopOpacity={0.9}/>
    </LinearGradient>
   </Defs>
   <Rect width={1} height={1} fill={`url(#${bodyId})`}/>
  </Svg>
  <Svg width="100%" height={16} viewBox="0 0 1 1" preserveAspectRatio="none">
   <Defs>
    <LinearGradient id={edgeId} x1="0" y1="0" x2="0" y2="1">
     <Stop offset={0} stopColor={backdrop} stopOpacity={0.9}/>
     <Stop offset={1} stopColor={backdrop} stopOpacity={0}/>
    </LinearGradient>
   </Defs>
   <Rect width={1} height={1} fill={`url(#${edgeId})`}/>
  </Svg>
 </View>;
});
