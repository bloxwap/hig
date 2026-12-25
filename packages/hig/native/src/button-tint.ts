import {processColor} from 'react-native';

/** Multiply the colour's own alpha, including for translucent host market colours. */
export function translucent(fill:string,alpha:number):string|undefined{
 const clamped=Number.isFinite(alpha)?Math.min(1,Math.max(0,alpha)):0;
 if(/^#[0-9a-f]{6}$/i.test(fill)){
  const alphaByte=Math.round(clamped*255).toString(16).padStart(2,'0');
  return fill+alphaByte;
 }
 const argb=processColor(fill);
 if(typeof argb!=='number')return undefined;
 const red=(argb>>>16)&255,green=(argb>>>8)&255,blue=argb&255;
 const opacity=Number(((argb>>>24)/255*clamped).toFixed(3));
 return `rgba(${red},${green},${blue},${opacity})`;
}

export const buttonTint=(accent:string)=>translucent(accent,0.15)??'transparent';
