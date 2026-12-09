import React from 'react';
import {StyleSheet,View,type ViewStyle} from 'react-native';

const blurStyle=[StyleSheet.absoluteFill,{backdropFilter:'blur(4px)',WebkitBackdropFilter:'blur(4px)'} as ViewStyle];

export const BackdropBlur=React.memo(function BackdropBlur(){
 const reduced=typeof matchMedia==='function' && matchMedia('(prefers-reduced-transparency: reduce)').matches;
 if(reduced)return null;
 return <View pointerEvents="none" aria-hidden style={blurStyle}/>;
});
