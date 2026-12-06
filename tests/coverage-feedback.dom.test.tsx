import React from 'react';
import {afterEach,describe,expect,it,vi} from 'vitest';
import {cleanup,render,screen,waitFor} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {FeedbackController,defaultPreferences} from '../packages/hig/feedback/src/contract';
import {FeedbackPreferencesControl,FeedbackProvider,useFeedback} from '../packages/hig/feedback/src/react';
import {HapticFeedbackTarget,createBrowserHapticAdapter,createWebSoundAdapter} from '../packages/hig/feedback/src/web';

afterEach(()=>{
 cleanup();
 vi.restoreAllMocks();
 vi.unstubAllGlobals();
});

describe('feedback react & web coverage',()=>{
 it('exposes safe default context outside FeedbackProvider',()=>{
  let captured:ReturnType<typeof useFeedback>|undefined;
  function Bare(){
   captured=useFeedback();
   return <span>{String(captured.preferences.sound)}</span>;
  }
  render(<Bare/>);
  expect(captured).toBeDefined();
  expect(captured!.controller()).toBeNull();
  expect(()=>captured!.update({sound:true})).not.toThrow();
  expect(()=>captured!.sink.emit({id:'x',source:'bare',intent:'activate',origin:'pointer'})).not.toThrow();
 });

 it('renders FeedbackPreferencesControl, exposes controller(), swallows storage write errors, syncs drifted controllers, and ignores late hydration after unmount',async()=>{
  const write=vi.fn(async()=>{throw new Error('disk full');});
  let resolveRead!: (value:unknown)=>void;
  const read=vi.fn(()=>new Promise(r=>{resolveRead=r;}));
  let liveController:FeedbackController|null=null;
  function Inspector(){
   const {controller}=useFeedback();
   return <button onClick={()=>{liveController=controller();}}>Inspect</button>;
  }
  // Create a controller whose initial preferences intentionally drift from provider defaults to hit the resync branch.
  const factory=()=>new FeedbackController({preferences:{...defaultPreferences,sound:true}});
  const {unmount}=render(
   <FeedbackProvider createController={factory} storage={{read,write}}>
    <Inspector/>
    <FeedbackPreferencesControl>
     {({preferences,update})=>(
      <button onClick={()=>update({sound:!preferences.sound})}>
       Sound:{String(preferences.sound)}
      </button>
     )}
    </FeedbackPreferencesControl>
   </FeedbackProvider>,
  );

  await userEvent.click(screen.getByText('Inspect'));
  expect(liveController).toBeInstanceOf(FeedbackController);
  expect(liveController!.getPreferences().sound).toBe(true);

  // Hydrating with values matching provider defaults resyncs the drifted controller without re-rendering state.
  resolveRead({...defaultPreferences});
  await waitFor(()=>expect(liveController!.getPreferences().sound).toBe(false));

  // Triggering update exercises write rejection handling and FeedbackPreferencesControl re-render.
  await userEvent.click(screen.getByText('Sound:false'));
  expect(screen.getByText('Sound:true')).toBeTruthy();
  await waitFor(()=>expect(write).toHaveBeenCalledTimes(1));
  unmount();

  // Unmounting before storage hydration resolves skips publish.
  let resolveLate!: (value:unknown)=>void;
  const view2=render(
   <FeedbackProvider createController={p=>new FeedbackController({preferences:p})} storage={{read:()=>new Promise(r=>{resolveLate=r;}),write:vi.fn()}}>
    <span>wait</span>
   </FeedbackProvider>,
  );
  view2.unmount();
  resolveLate({sound:true});
  await Promise.resolve();
 });

 it('re-exports web adapters and drives HapticFeedbackTarget across desktop and iOS WebKit states',()=>{
  expect(typeof createWebSoundAdapter).toBe('function');
  expect(typeof createBrowserHapticAdapter).toBe('function');

  // Non-iOS desktop: physicalTap is false.
  const desktop=render(<HapticFeedbackTarget><button type="button">Desktop</button></HapticFeedbackTarget>);
  expect(screen.getByRole('button',{name:'Desktop'})).toBeTruthy();
  desktop.unmount();

  // iOS WebKit without navigator.vibrate: physicalTap is true; exercise eligible=false, enabled=false, enabled=true.
  vi.stubGlobal('navigator',{platform:'iPhone',userAgent:'Mozilla/5.0 AppleWebKit/605.1.15'});
  const ios=render(
   <>
    <FeedbackProvider initialPreferences={{haptics:false}} createController={p=>new FeedbackController({preferences:p})}>
     <HapticFeedbackTarget><button type="button">Ineligible</button></HapticFeedbackTarget>
     <HapticFeedbackTarget eligible><button type="button">Disabled</button></HapticFeedbackTarget>
    </FeedbackProvider>
    <FeedbackProvider initialPreferences={{haptics:true}} createController={p=>new FeedbackController({preferences:p})}>
     <HapticFeedbackTarget eligible><button type="button">Enabled</button></HapticFeedbackTarget>
    </FeedbackProvider>
   </>,
  );
  expect(screen.getByRole('button',{name:'Ineligible'})).toBeTruthy();
  expect(screen.getByRole('button',{name:'Disabled'})).toBeTruthy();
  expect(screen.getByRole('button',{name:'Enabled'})).toBeTruthy();
  ios.unmount();
 });
});
