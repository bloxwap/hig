import {afterEach,describe,expect,it,vi} from 'vitest';
import {FeedbackController,defaultPreferences} from '../packages/hig/feedback/src/contract';
import {createBrowserHapticAdapter} from '../packages/hig/feedback/src/browser-haptic';
import {createNativeHapticAdapter,createNativeSoundAdapter,expoAudioBackend,expoHapticBackend} from '../packages/hig/feedback/src/native';
import {jsonStorage,loadPreferences,migratePreferences} from '../packages/hig/feedback/src/preferences';
import {createWebSoundAdapter} from '../packages/hig/feedback/src/web-sound';
import type {FeedbackEvent,FeedbackPreferences} from '../packages/hig/contracts/src/feedback';

const prefs:FeedbackPreferences={version:1,sound:true,haptics:true,volume:0.5,motion:true};
const evt=(intent:FeedbackEvent['intent']='activate',id='1',source='s'):FeedbackEvent=>({id,source,intent,origin:'pointer'});

afterEach(()=>{
 vi.doUnmock('@bloxwap/sfx');
 vi.restoreAllMocks();
 vi.unstubAllGlobals();
});

describe('feedback contract coverage',()=>{
 it('reports capabilities with and without adapters, handles cancel intent, NaN volume, background transitions and eviction',()=>{
  const bare=new FeedbackController({maxRemembered:Number.NaN});
  expect(bare.getCapabilities()).toEqual({
   sound:{available:false,mechanism:'none',observed:false},
   haptics:{available:false,mechanism:'none',observed:false},
  });
  bare.updatePreferences({volume:Number.NaN});
  expect(bare.getPreferences().volume).toBe(defaultPreferences.volume);
  bare.setBackground(false);
  bare.dispose();
  bare.dispose();

  const soundCancel=vi.fn(()=>{throw new Error('cancel');});
  const hapticsCancel=vi.fn(async()=>{throw new Error('async cancel');});
  const soundPlay=vi.fn();
  const hapticsPlay=vi.fn();
  const prepareSound=vi.fn();
  let clock=0;
  const controller=new FeedbackController({
   sound:{capability:{available:true,mechanism:'web-audio',observed:false},play:soundPlay,cancel:soundCancel,dispose:vi.fn()},
   haptics:{capability:{available:true,mechanism:'browser-vibration',observed:false},play:hapticsPlay,cancel:hapticsCancel,dispose:vi.fn()},
   prepareSound,
   preferences:{sound:true,haptics:true,volume:0.4},
   maxRemembered:1,
   now:()=>clock+=1000,
  });
  expect(controller.getCapabilities().sound.available).toBe(true);
  expect(controller.getCapabilities().haptics.available).toBe(true);
  controller.emit(evt('cancel','c1'));
  expect(soundCancel).toHaveBeenCalledTimes(1);
  expect(hapticsCancel).toHaveBeenCalledTimes(1);

  controller.emit(evt('activate','e1','src1'));
  controller.emit(evt('toggle','e2','src2'));
  expect(soundPlay).toHaveBeenCalledTimes(2);
  expect(hapticsPlay).toHaveBeenCalledTimes(2);

  controller.setBackground(true);
  controller.setBackground(false);
  expect(prepareSound).toHaveBeenCalledTimes(2);
  controller.dispose();
 });
});

describe('browser-haptic coverage',()=>{
 it('reports unavailable when navigator lacks vibrate, ignores null cues, catches sync imperative throws and ignores repeat dispose',()=>{
  vi.stubGlobal('navigator',{});
  const none=createBrowserHapticAdapter();
  expect(none.capability).toMatchObject({available:false,mechanism:'none',observed:false});
  none.play(evt('press'),prefs);
  none.dispose?.();
  none.dispose?.();

  const syncThrow=createBrowserHapticAdapter({
   canTriggerHaptic:()=>({available:true,mechanism:'browser-vibration',observed:true}),
   triggerHaptic:()=>{throw new Error('sync');},
  });
  expect(syncThrow.capability.observed).toBe(false);
  expect(()=>syncThrow.play(evt('press'),prefs)).not.toThrow();
  expect(()=>syncThrow.play(evt('success'),prefs)).not.toThrow();
  syncThrow.dispose?.();
  syncThrow.dispose?.();
 });
});

describe('native adapters coverage',()=>{
 it('wires expoAudioBackend and expoHapticBackend with direct and lazy module loaders',async()=>{
  const createAudioPlayer=vi.fn(()=>({play:vi.fn(),pause:vi.fn(),seekTo:vi.fn(async()=>{}),remove:vi.fn(),volume:1}));
  const setAudioModeAsync=vi.fn(async()=>{});
  const audioMod={createAudioPlayer,setAudioModeAsync} as unknown as Parameters<typeof expoAudioBackend>[0];
  const directAudio=expoAudioBackend(audioMod);
  directAudio.create(1);
  await directAudio.configure?.();
  expect(createAudioPlayer).toHaveBeenCalledWith(1);
  expect(setAudioModeAsync).toHaveBeenCalledTimes(1);

  const audioLoader=vi.fn(()=>audioMod) as unknown as Parameters<typeof expoAudioBackend>[0];
  const lazyAudio=expoAudioBackend(audioLoader);
  lazyAudio.create(2);
  await lazyAudio.configure?.();
  expect(audioLoader).toHaveBeenCalledTimes(1);

  const selectionAsync=vi.fn(async()=>{});
  const impactAsync=vi.fn(async()=>{});
  const notificationAsync=vi.fn(async()=>{});
  const hapticMod={
   selectionAsync,
   impactAsync,
   notificationAsync,
   ImpactFeedbackStyle:{Light:'L',Medium:'M',Heavy:'H'},
   NotificationFeedbackType:{Success:'S',Warning:'W',Error:'E'},
  } as unknown as typeof import('expo-haptics');

  const directHaptic=expoHapticBackend(hapticMod);
  await directHaptic.selection();
  await directHaptic.impact('light');
  await directHaptic.impact('medium');
  await directHaptic.impact('heavy');
  await directHaptic.notification('success');
  await directHaptic.notification('warning');
  await directHaptic.notification('error');
  expect(selectionAsync).toHaveBeenCalledTimes(1);
  expect(impactAsync).toHaveBeenNthCalledWith(1,'L');
  expect(impactAsync).toHaveBeenNthCalledWith(2,'M');
  expect(impactAsync).toHaveBeenNthCalledWith(3,'H');
  expect(notificationAsync).toHaveBeenNthCalledWith(1,'S');
  expect(notificationAsync).toHaveBeenNthCalledWith(2,'W');
  expect(notificationAsync).toHaveBeenNthCalledWith(3,'E');

  const hapticLoader=vi.fn(()=>hapticMod);
  const lazyHaptic=expoHapticBackend(hapticLoader);
  await lazyHaptic.selection();
  await lazyHaptic.selection();
  expect(hapticLoader).toHaveBeenCalledTimes(1);
 });

 it('covers native haptic disposal/null-cue and native sound background preload failure',async()=>{
  const backend={selection:vi.fn(async()=>{}),impact:vi.fn(async()=>{}),notification:vi.fn(async()=>{})};
  const h=createNativeHapticAdapter(backend);
  expect(h.play(evt('press'),prefs)).toBeUndefined();
  expect(h.play(evt('activate'),{...prefs,haptics:false})).toBeUndefined();
  h.dispose?.();
  expect(h.play(evt('activate'),prefs)).toBeUndefined();

  const sound=createNativeSoundAdapter({
   create:asset=>{
    if(asset===2)throw new Error('second asset failed');
    return {play:vi.fn(),pause:vi.fn(),seekTo:vi.fn(async()=>{}),remove:vi.fn(),volume:1};
   },
  },{tick:1,toggle:2});
  await sound.play(evt('activate'),prefs);
  // Allow background preload().catch() to settle.
  await new Promise(resolve=>setTimeout(resolve,0));
  expect(sound.play(evt('press'),prefs)).toBeUndefined();
  expect(sound.play(evt('activate'),{...prefs,volume:0})).toBeUndefined();
  sound.dispose?.();
 });
});

describe('preferences coverage',()=>{
 it('handles non-object migration, empty/valid/failing jsonStorage and loadPreferences edge cases',async()=>{
  expect(migratePreferences(null)).toEqual(defaultPreferences);
  expect(migratePreferences('nope')).toEqual(defaultPreferences);
  expect(migratePreferences({reducedMotion:false}).motion).toBe(true);

  const mem=new Map<string,string>();
  const store=jsonStorage({getItem:k=>mem.get(k)??null,setItem:(k,v)=>{mem.set(k,v);}});
  expect(await store.read()).toBeUndefined();
  await store.write(prefs);
  expect(await store.read()).toEqual(prefs);

  const apply=vi.fn();
  await loadPreferences(undefined,()=>0,apply);
  await loadPreferences({read:async()=>{throw new Error('boom');},write:()=>{}},()=>0,apply);
  expect(apply).not.toHaveBeenCalled();
  await loadPreferences(store,()=>0,apply);
  expect(apply).toHaveBeenCalledWith(prefs);
 });
});

describe('web-sound coverage',()=>{
 it('handles custom load rejection, dispose before rejection, unlock false, cancel during unlock, and no-recipe/zero-volume',async()=>{
  let fail=true;
  const play=vi.fn();
  const adapter=createWebSoundAdapter(async()=>{
   if(fail){fail=false;throw new Error('load failed');}
   return {unlock:async()=>false,play,preload:vi.fn(),dispose:vi.fn()};
  });
  await expect(adapter.play(evt('activate'),prefs)).rejects.toThrow('load failed');
  // Retries after cleared local promise; unlock returns false so play is skipped.
  await adapter.play(evt('activate'),prefs);
  expect(play).not.toHaveBeenCalled();
  await adapter.play(evt('press'),prefs);
  await adapter.play(evt('activate'),{...prefs,volume:0});
  adapter.dispose?.();
  adapter.dispose?.();

  // Reject after dispose (local !== pending branch).
  let rejectLocal!: (err:Error)=>void;
  const a2=createWebSoundAdapter(()=>new Promise((_,rej)=>{rejectLocal=rej;}));
  const p2=a2.play(evt('activate'),prefs);
  a2.dispose?.();
  rejectLocal(new Error('late local reject'));
  await expect(p2).rejects.toThrow('late local reject');

  // Dispose while unlock() is pending (!dead && epoch === generation false branch).
  let resolveUnlock!: (ok:boolean)=>void;
  let unlockStarted!: ()=>void;
  const unlockReady=new Promise<void>(r=>{unlockStarted=r;});
  const play3=vi.fn();
  const a3=createWebSoundAdapter(async()=>({unlock:()=>new Promise<boolean>(r=>{resolveUnlock=r;unlockStarted();}),play:play3,preload:vi.fn(),dispose:vi.fn()}));
  const p3=a3.play(evt('activate'),prefs);
  await unlockReady;
  a3.dispose?.();
  resolveUnlock(true);
  await p3;
  expect(play3).not.toHaveBeenCalled();
 });

 it('handles default shared engine rejection, dispose-before-reject, and re-acquire before shared dispose settles',async()=>{
  // 1. Default shared engine load rejects while shared === pending, then retries.
  vi.resetModules();
  let mode:'fail'|'lateFail'|'ok'='fail';
  let rejectLate!: (e:Error)=>void;
  let lateStarted!: ()=>void;
  const lateReady=new Promise<void>(r=>{lateStarted=r;});
  let resolveFirst!: (v:unknown)=>void;
  let firstStarted!: ()=>void;
  const firstReady=new Promise<void>(r=>{firstStarted=r;});
  vi.doMock('@bloxwap/sfx',()=>{
   if(mode==='fail')return Promise.reject(new Error('shared fail'));
   if(mode==='lateFail')return new Promise((_,rej)=>{rejectLate=rej;lateStarted();});
   return {unlock:async()=>true,play:vi.fn(),preload:vi.fn(),dispose:vi.fn()};
  });
  const mod1=await import('../packages/hig/feedback/src/web-sound');
  const s1=mod1.createWebSoundAdapter();
  await expect(s1.play(evt('activate'),prefs)).rejects.toThrow();
  s1.dispose?.();

  // 2. Dispose before default shared load rejects (shared !== pending + last.catch()).
  mode='lateFail';
  const s2=mod1.createWebSoundAdapter();
  const pLate=s2.play(evt('activate'),prefs);
  await lateReady;
  s2.dispose?.();
  rejectLate(new Error('late shared fail'));
  await expect(pLate).rejects.toThrow();
  await new Promise(r=>setTimeout(r,0));

  // 3. Re-acquire shared engine while previous last.then() is still pending (users !== 0 skips engine.dispose()).
  vi.resetModules();
  const disposeShared=vi.fn();
  vi.doMock('@bloxwap/sfx',()=>new Promise<Record<string,unknown>>(r=>{resolveFirst=r as (v:unknown)=>void;firstStarted();}));
  const mod2=await import('../packages/hig/feedback/src/web-sound');
  const first=mod2.createWebSoundAdapter();
  const pendingFirst=first.play(evt('activate'),prefs);
  await firstReady;
  first.dispose?.();
  const second=mod2.createWebSoundAdapter();
  const pendingSecond=second.play(evt('activate'),prefs);
  resolveFirst({unlock:async()=>true,play:vi.fn(),preload:vi.fn(),dispose:disposeShared});
  await pendingFirst;
  await pendingSecond;
  await new Promise(r=>setTimeout(r,0));
  expect(disposeShared).not.toHaveBeenCalled();
  second.dispose?.();
  await new Promise(r=>setTimeout(r,0));
  expect(disposeShared).toHaveBeenCalledTimes(1);
 });
});
