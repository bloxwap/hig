import type {FeedbackAdapter,FeedbackEvent,FeedbackPreferences} from '@bloxwap/hig/contracts/feedback';
import {presetFor,type presets} from './presets.js';
export interface NativePlayer {play:()=>void;pause:()=>void;seekTo:(seconds:number)=>Promise<void>;remove:()=>void;volume:number}
export interface NativeAudioBackend {create:(asset:unknown)=>NativePlayer;configure?:()=>Promise<void>}
export type CueAssets=Readonly<Partial<Record<NonNullable<(typeof presets)[keyof typeof presets]['sound']>,unknown>>>;
/** Host provides packaged Metro asset ids and lifecycle hooks; no browser audio at module load.
 * After preload() settles, play() dispatches synchronously: no bridge round trip (configure, seek) precedes player.play(). */
export function createNativeSoundAdapter(backend:NativeAudioBackend,assets:CueAssets):FeedbackAdapter & {preload:(cue?:keyof CueAssets)=>Promise<void>} {
 const players=new Map<string,NativePlayer>();const volumes=new WeakMap<NativePlayer,number>();let dead=false,ready=false,epoch=0,preparationGeneration=0;let configured:Promise<void>|undefined;let active:NativePlayer|undefined;
 const preload=async(cue?:keyof CueAssets)=>{
  if(dead||ready||(cue!==undefined&&players.has(cue)))return;
  const generation=preparationGeneration;
  configured??=backend.configure?.()??Promise.resolve();
  try{await configured;}catch(error){configured=undefined;throw error;}
  // A host can explicitly warm one cue while muted, including during preference hydration.
  if(dead||(cue===undefined&&generation!==preparationGeneration))return;
  for(const [name,asset] of Object.entries(assets)){
   if((cue===undefined||cue===name)&&asset!=null&&!players.has(name))players.set(name,backend.create(asset));
  }
  if(cue===undefined)ready=true;
 };
 const stopActive=()=>{const previous=active;active=undefined;if(previous)try{previous.pause();}catch{/* A failed pause cannot block the next cue. */}};
 // One active cue: stop the previous player, restart this one and play without awaiting the seek; native players apply calls in order.
 const dispatch=(player:NativePlayer,volume:number)=>{if(active!==player)stopActive();active=player;if(volumes.get(player)!==volume){player.volume=volume;volumes.set(player,volume);}try{void player.seekTo(0).catch(()=>{});}catch{/* Playing from the current position beats dropping the cue. */}player.play();};
 const cancel=()=>{epoch++;preparationGeneration++;active=undefined;for(const player of players.values())try{player.pause();}catch{/* Continue cleaning other players. */}};
 return {capability:{available:true,mechanism:'native-audio',observed:false,reason:'Backend supplied; playback latency/silent mode/interruption observations pending'},preload,
 play(event:FeedbackEvent,prefs:FeedbackPreferences){if(dead||!prefs.sound||prefs.volume<=0)return;const cue=presetFor(event.intent)?.sound;if(!cue||assets[cue]==null)return;const generation=++epoch;const cached=players.get(cue);if(cached)return dispatch(cached,prefs.volume);stopActive();
  return preload(cue).then(()=>{const player=players.get(cue);if(!dead&&generation===epoch&&player)dispatch(player,prefs.volume);if(!dead&&!ready)void preload().catch(()=>{});});},cancel,
 dispose(){if(dead)return;dead=true;cancel();for(const player of players.values())try{player.remove();}catch{/* Release all remaining players. */}players.clear();}
 };
}
/** Metro hosts can defer native module evaluation until an enabled channel needs it. */
function moduleLoader<T extends object>(source:T|(()=>T)):()=>T{
 let loaded:T;
 return typeof source==='function'?()=>loaded??=(source as ()=>T)():()=>source;
}
type ExpoAudio=Pick<typeof import('expo-audio'),'createAudioPlayer'|'setAudioModeAsync'>;
export function expoAudioBackend(source:ExpoAudio|(()=>ExpoAudio)):NativeAudioBackend{
 const load=moduleLoader(source);
 return {create:asset=>load().createAudioPlayer(asset as Parameters<ExpoAudio['createAudioPlayer']>[0]),configure:()=>load().setAudioModeAsync({playsInSilentMode:false,shouldPlayInBackground:false,interruptionMode:'doNotMix'})};
}
export interface NativeHapticBackend {selection:()=>Promise<void>;impact:(style:'light'|'medium'|'heavy')=>Promise<void>;notification:(type:'success'|'warning'|'error')=>Promise<void>}
export function createNativeHapticAdapter(backend:NativeHapticBackend,available=true):FeedbackAdapter {let dead=false;return {capability:{available,mechanism:available?'native-haptics':'none',observed:false,reason:'Native backend supplied; OS settings/hardware may suppress output'},play(event,prefs){if(dead||!available||!prefs.haptics)return;if(event.impact)return backend.impact(event.impact);const cue=presetFor(event.intent)?.haptic;return cue==='selection'?backend.selection():cue?backend.notification(cue):undefined;},dispose(){dead=true;}};}
type ExpoHaptics=typeof import('expo-haptics');
export function expoHapticBackend(source:ExpoHaptics|(()=>ExpoHaptics)):NativeHapticBackend{
 const load=moduleLoader(source);
 return {
  selection:()=>load().selectionAsync(),
  impact:style=>{
   const expo=load();
   return expo.impactAsync(style==='light'?expo.ImpactFeedbackStyle.Light:style==='medium'?expo.ImpactFeedbackStyle.Medium:expo.ImpactFeedbackStyle.Heavy);
  },
  notification:type=>{
   const expo=load();
   return expo.notificationAsync(type==='success'?expo.NotificationFeedbackType.Success:type==='warning'?expo.NotificationFeedbackType.Warning:expo.NotificationFeedbackType.Error);
  },
 };
}
