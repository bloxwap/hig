"use client";
import type {FeedbackSink,FeedbackIntent} from '@bloxwap/hig/contracts/feedback';
import React,{useCallback,createContext,useContext,useEffect,useMemo,useState,useRef,useId} from 'react';
import {defaultEnvironment,numberLocale,presentNumberFormat,type Environment,type NumberFormatPresentation} from '@bloxwap/hig/contracts/environment';
import {defaultMessages,resolveMessages,type HIGMessages} from '@bloxwap/hig/contracts/messages';
import {nativeSrgb} from '@bloxwap/hig/tokens/native-colors';
import {primaryButtonInk,resolvePrimaryColor} from '@bloxwap/hig/tokens/theme';
export type {HIGMessages} from '@bloxwap/hig/contracts/messages';
export type {NumberFormatPresentation} from '@bloxwap/hig/contracts/environment';
/** The kind of pressable HIG control a press decoration is drawn in: `button` (Button, the block action buttons and a ListGroup heading action), `icon-button` (IconButton and the SearchInput clear button), `row` (a pressable ListRow, AssetBalanceRow, the WalletAddress copy button or a block row), `switch` (Switch, a switch ListRow and the setting switch rows), `segment` (each SegmentedControl segment) and `back` (the block header's Back, Close and address controls). */
export type PressDecorationKind='button'|'icon-button'|'row'|'switch'|'segment'|'back';
export interface PressDecorationInfo {kind:PressDecorationKind;/** The control is disabled or busy and will not act on a press. */disabled:boolean}
export interface HIGContext extends Environment { onAccepted?: (id:string)=>void; feedback?:FeedbackSink; /** Brand accent as opaque sRGB hex (#RGB or #RRGGBB). Nested providers inherit it; omitted at the root, Bloxwap green applies. */ primaryColor?:string; /** Host translations of built-in copy, merged through nested providers. Components fall back to the English export per key; read the full resolved catalog with `useMessages()`. */ messages:Readonly<Partial<HIGMessages>>;
 /** Host content drawn inside every pressable HIG control, such as a native switch input that gives iOS Safari a haptic. It sits in an absolutely positioned layer over the control that changes no layout and catches no pointer events itself; its children do. Nested providers inherit it. Omitted, nothing is drawn. */
 pressDecoration?:(info:PressDecorationInfo)=>React.ReactNode;
 /** Money presentation merged under every currency format HIG draws: the blocks, BarMark, BarPnl, AssetBalanceRow, the swap pieces and the number readouts. Options a format sets itself win. Nested providers inherit it. */
 numberFormat?:NumberFormatPresentation;
 /** Market-direction colours: `up` (rising, long, gain) and `down` (falling, short, loss), as CSS colours. They default to `--hig-buy` and `--hig-sell`; the provider sets `--hig-up` and `--hig-down` on its wrapper. Nested providers inherit them. */
 marketColors?:HIGMarketColors }
/** Host colours for the market-direction roles. An omitted, empty or non-string role keeps `buy`/`sell`. */
export interface HIGMarketColors {up?:string;down?:string}
export interface HIGProviderProps extends Partial<Omit<HIGContext,'messages'>> { /** Translations for HIG's built-in strings; omitted keys fall back to the enclosing provider, then English. */ messages?:Partial<HIGMessages> }
const MessagesContext=/* @__PURE__ */ createContext<Readonly<Partial<HIGMessages>>>({});
const LocaleContext=/* @__PURE__ */ createContext(defaultEnvironment.locale);
export function useLocale(){return useContext(LocaleContext);}
const NumberLocaleContext=/* @__PURE__ */ createContext(defaultEnvironment.locale);
const NumberFormatContext=/* @__PURE__ */ createContext<NumberFormatPresentation|undefined>(undefined);
const defaultReadout:{locale:string;numberFormat?:NumberFormatPresentation;staleLabel?:string}={locale:defaultEnvironment.locale};
const ReadoutContext=/* @__PURE__ */ createContext(defaultReadout);
const PlainReadoutContext=/* @__PURE__ */ createContext(defaultReadout);
export function useReadoutFormat(currency=true){return useContext(currency?ReadoutContext:PlainReadoutContext);}
const ReducedMotionContext=/* @__PURE__ */ createContext(defaultEnvironment.reducedMotion);
export function useReducedMotion(){return useContext(ReducedMotionContext);}
const DirectionContext=/* @__PURE__ */ createContext<Environment['direction']>(defaultEnvironment.direction);
export function useLayoutDirection(){return useContext(DirectionContext);}
const BusyLabelContext=/* @__PURE__ */ createContext<string|undefined>(undefined);
export function useBusyLabel(){return useContext(BusyLabelContext);}
const ButtonContext=/* @__PURE__ */ createContext<Pick<HIGContext,'density'|'onAccepted'|'feedback'>&{drawPress?:DrawPressLayer;busy?:string}>({density:defaultEnvironment.density});
export function useButtonEnvironment(){return useContext(ButtonContext);}
const FeedbackContext=/* @__PURE__ */ createContext<FeedbackSink|undefined>(undefined);
const DecorationContext=/* @__PURE__ */ createContext<DrawPressLayer|undefined>(undefined);
const ThemeContext=/* @__PURE__ */ createContext<{style?:React.CSSProperties;colors?:Readonly<Record<keyof typeof nativeSrgb,string>>}>({});
const Context=/* @__PURE__ */ createContext<HIGContext&{drawPress?:DrawPressLayer;provided?:boolean}>({...defaultEnvironment,messages:{}});
const marketColor=(value:unknown)=>typeof value==='string'&&value!==''?value:undefined;
const motionReaders=/* @__PURE__ */ new Set<(reduced:boolean)=>void>();
let motionQuery:MediaQueryList|undefined;
function notifyMotionReaders(){
 for(const reader of motionReaders)reader(motionQuery!.matches);
}
function subscribeOSMotion(reader:(reduced:boolean)=>void){
 if(!motionQuery){
  motionQuery=window.matchMedia?.('(prefers-reduced-motion: reduce)');
  if(!motionQuery)return;
  motionQuery.addEventListener('change',notifyMotionReaders);
 }
 motionReaders.add(reader);reader(motionQuery.matches);
 return ()=>{
  motionReaders.delete(reader);
  if(!motionReaders.size){motionQuery?.removeEventListener('change',notifyMotionReaders);motionQuery=undefined;}
 };
}
export function HIGProvider({children,density,locale,direction,reducedMotion,onAccepted,feedback,primaryColor,messages,pressDecoration,numberFormat,marketColors}:React.PropsWithChildren<HIGProviderProps>){
 const parent=useContext(Context);density??=parent.density;locale??=parent.locale;direction??=parent.direction;onAccepted??=parent.onAccepted;feedback??=parent.feedback;const inherited=parent.messages;const resolved=useMemo(()=>resolveMessages(inherited,messages,true),[inherited,messages]);
 const market=marketColors??parent.marketColors;const up=marketColor(market?.up),down=marketColor(market?.down);
 const inheritedMarket=useMemo(()=>up===undefined&&down===undefined?undefined:{up,down},[up,down]);
 const accent=primaryColor??parent.primaryColor;const primary=useMemo(()=>accent===undefined?undefined:resolvePrimaryColor(accent),[accent]);const themeValue=useMemo(()=>({style:marketStyle(primary&&{'--hig-action':primary.action,'--hig-focus':primary.focus,'--hig-onAction':primary.onAction,'--hig-button-ink':primaryButtonInk(primary)} as React.CSSProperties,up,down),colors:primary?{...nativeSrgb,...primary}:nativeSrgb}),[primary,up,down]);
 const decorate=pressDecoration??parent.pressDecoration;const drawPress=useMemo(()=>decorate?pressLayer(decorate):undefined,[decorate]);
 const [osReduced,setOSReduced]=useState(false);
 useEffect(()=>parent.provided?undefined:subscribeOSMotion(setOSReduced),[parent.provided]);
 const reduced=reducedMotion??(parent.provided?parent.reducedMotion:osReduced),format=numberFormat??parent.numberFormat;
 // Readouts and Context subscribe to the presentation fields, so recreating an inline options object costs no reader render.
 const hasFormat=format!==undefined;
 const formatLocale=format?.locale,currencyDisplay=format?.currencyDisplay,useGrouping=format?.useGrouping;
 const presentation=useMemo(()=>hasFormat?{locale:formatLocale,currencyDisplay,useGrouping}:undefined,
  [hasFormat,formatLocale,currencyDisplay,useGrouping]);
 // One context value for as long as nothing in it changes. A provider that renders again (a host state change above it) then
 // re-renders no component that reads the context: measured over 500 generated avatars, 25,000 face renders per 50 provider renders became none.
 const value=useMemo(()=>({provided:true,density,locale,direction,reducedMotion:reduced,onAccepted,feedback,primaryColor:accent,messages:resolved,pressDecoration:decorate,numberFormat:presentation,marketColors:inheritedMarket,drawPress}),[density,locale,direction,reduced,onAccepted,feedback,accent,resolved,decorate,presentation,inheritedMarket,drawPress]);
 const busy=resolved.busy;
 const button=useMemo(()=>({density,onAccepted,feedback,drawPress,busy}),[density,onAccepted,feedback,drawPress,busy]);
 const numericLocale=numberLocale(locale,presentation);
 const staleLabel=resolved.stale;
 const plainReadout=useMemo(()=>({locale:numericLocale,staleLabel}),[numericLocale,staleLabel]);
 const readout=useMemo(()=>({locale:numericLocale,numberFormat:presentation,staleLabel}),[numericLocale,presentation,staleLabel]);
 return (
  <Context.Provider value={value}>
   <ThemeContext.Provider value={themeValue}>
   <ButtonContext.Provider value={button}>
   <ReducedMotionContext.Provider value={reduced}>
   <DirectionContext.Provider value={direction}>
   <LocaleContext.Provider value={locale}>
   <MessagesContext.Provider value={resolved}>
    <BusyLabelContext.Provider value={resolved.busy}>
      <FeedbackContext.Provider value={feedback}>
        <DecorationContext.Provider value={drawPress}>
          <NumberLocaleContext.Provider value={numericLocale}>
            <NumberFormatContext.Provider value={presentation}>
              <PlainReadoutContext.Provider value={plainReadout}><ReadoutContext.Provider value={readout}>
                <div style={themeValue.style} data-hig-density={density} data-hig-motion={reduced?'reduced':'full'} dir={direction} lang={locale}>
                  {children}
                </div>
              </ReadoutContext.Provider></PlainReadoutContext.Provider>
            </NumberFormatContext.Provider>
          </NumberLocaleContext.Provider>
        </DecorationContext.Provider>
      </FeedbackContext.Provider>
    </BusyLabelContext.Provider>
   </MessagesContext.Provider>
   </LocaleContext.Provider>
   </DirectionContext.Provider>
   </ReducedMotionContext.Provider>
   </ButtonContext.Provider>
   </ThemeContext.Provider>
  </Context.Provider>
 );
}
export const useHIG=():HIGContext=>useContext(Context);
/** Number options with the nearest provider's `numberFormat` merged under them; only currency formats change. */
export function usePresentNumber():<T extends Intl.NumberFormatOptions|undefined>(options:T)=>T {const numberFormat=useContext(NumberFormatContext);return useMemo(()=><T extends Intl.NumberFormatOptions|undefined>(options:T)=>presentNumberFormat(options,numberFormat),[numberFormat]);}
/** The locale numbers are formatted in: the nearest provider's `numberFormat.locale`, else its `locale`. */
export function useNumberLocale():string{return useContext(NumberLocaleContext);}
const interactive='a[href],button,input,select,textarea,label';
/**
 * The provider's press decoration for one control: the host content in an absolutely positioned layer that is the control's last
 * child, or nothing without a `pressDecoration`. Place it inside a host control to give it the same treatment as HIG's own.
 * A press on an interactive element in the layer makes that element the activation target (the HTML activation rules), so the
 * control around it would skip its own default action: a submit or reset button would not submit, a link would not navigate and
 * a label would not toggle its input. The layer therefore stops that click and sends the control one click of its own, which
 * runs the control's handlers and its default action once. For a control drawn as a `<label>` around its `input`, pass that
 * input and the click goes to it. A host `<label>` that names a control is left alone, because the click it then sends to that
 * control comes through next. A disabled control gets nothing.
 */
export function PressDecoration({kind,disabled=false,input}:{kind:PressDecorationKind;disabled?:boolean;input?:React.RefObject<HTMLInputElement|null>}){
 const draw=useContext(DecorationContext);return draw?draw(kind,disabled,input):null;
}
// The layer and its click forwarding reach controls through context from HIGProvider, so a lone Button import does not bundle them.
type DrawPressLayer=(kind:PressDecorationKind,disabled:boolean,input?:React.RefObject<HTMLInputElement|null>)=>React.JSX.Element|null;
function pressLayer(decorate:NonNullable<HIGContext['pressDecoration']>):DrawPressLayer{
 return (kind,disabled,input)=>{const content=decorate({kind,disabled});if(content==null||content===false)return null;
  return <span className='hig-press-decoration' data-kind={kind} onClick={event=>forwardPress(event,input)}>{content}</span>;};
}
function forwardPress(event:React.MouseEvent<HTMLSpanElement>,input?:React.RefObject<HTMLInputElement|null>){
 const layer=event.currentTarget;
 for(let node=event.target as Element|null;node&&node!==layer;node=node.parentElement){
  if(!node.matches(interactive))continue;
  if(node instanceof HTMLLabelElement&&node.control)return;
  const control=input?input.current:layer.parentElement;if(!control)return;
  event.stopPropagation();
  if(control.matches(':disabled'))return;
  const {detail,screenX,screenY,clientX,clientY,ctrlKey,shiftKey,altKey,metaKey,button}=event;
  control.dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true,composed:true,view:event.nativeEvent.view,detail,screenX,screenY,clientX,clientY,ctrlKey,shiftKey,altKey,metaKey,button}));
  return;
 }
}
/** Adds `--hig-up` / `--hig-down` for a market colour override; without one the style is returned unchanged. */
function marketStyle(style:React.CSSProperties|undefined,up?:string,down?:string):React.CSSProperties|undefined {
 if(up===undefined&&down===undefined)return style;
 return {...style,...(up!==undefined?{'--hig-up':up}:{}),...(down!==undefined?{'--hig-down':down}:{})} as React.CSSProperties;
}
/** Scoped primary and market colour variables for host-owned portals outside the provider's DOM. */
export function useThemeStyle():React.CSSProperties|undefined {return useContext(ThemeContext).style;}
/** Resolved sRGB roles for canvas and host-drawn content. CSS retains the default wide-gamut palette. */
export function useColors():Readonly<Record<keyof typeof nativeSrgb,string>> {return useContext(ThemeContext).colors??nativeSrgb;}
export function useMessageOverrides(){return useContext(MessagesContext);}
/** Reads one translated string with an explicit English fallback so internal components avoid bundling `defaultMessages`. */
export function resolveMessage<T>(override:T|undefined,fallback:T):T{return override??fallback;}
const fullMessages=/* @__PURE__ */ new WeakMap<Readonly<Partial<HIGMessages>>,HIGMessages>();
/** Complete built-in copy for the nearest HIGProvider: host translations over the English defaults. */
export function useMessages():HIGMessages{const o=useMessageOverrides();let m=fullMessages.get(o);if(!m){m=Object.keys(o).length?{...defaultMessages,...o}:defaultMessages;fullMessages.set(o,m);}return m;}
/** Controlled values never silently switch to internal state. `intent: null` commits without provider feedback. */
export function useControllable<T>(value:T|undefined,initial:T,onChange?: (value:T)=>void,intent:FeedbackIntent|null='selection'):[T,(next:T)=>void]{
 const [internal,setInternal]=useState(initial);const controlled=useRef(value!==undefined).current,last=useRef(initial),warned=useRef(false);
 if(controlled&&value!==undefined)last.current=value;
 const current=controlled?last.current:internal;
 last.current=current;
 useEffect(()=>{if((value!==undefined)!==controlled&&!warned.current){warned.current=true;if(process.env.NODE_ENV!=='production')console.warn('HIG controlled state cannot change ownership after mount. Remount to reset it.');}},[controlled,value]);
 const feedback=useContext(FeedbackContext);const id=useId();const sequence=useRef(0);const pending=useRef<{value:T}|null>(null);
 useEffect(()=>{const request=pending.current;if(!request)return;pending.current=null;if(intent&&Object.is(current,request.value)){try{feedback?.emit({id:`${id}/${++sequence.current}`,source:id,intent,origin:'programmatic'});}catch{/* Effects remain optional. */}}});
 const change=useCallback((next:T)=>{
  if(Object.is(last.current,next))return;
  pending.current={value:next};
  if(!controlled)setInternal(next);
  onChange?.(next);
 },[controlled,onChange]);
 return [current,change];
}
