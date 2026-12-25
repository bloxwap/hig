/**
 * What every HIG toast host agrees on. On web Sonner is the engine and takes these values as props; on native HIG's own
 * host runs the same arithmetic as worklets on the UI thread, so it is tested here as plain functions. The figures are
 * Sonner's, read from sonner 2.0.8, except where a comment says otherwise.
 */
export type ToastSeverity='info'|'success'|'warning'|'error';
export type ToastId=string|number;
export type ToastPosition='top-left'|'top-center'|'top-right'|'bottom-left'|'bottom-center'|'bottom-right';
export type ToastSwipeDirection='top'|'right'|'bottom'|'left';
/** Options `toast()` takes on every platform. Each platform adds `action`, a node of its own renderer. */
export interface ToastBaseOptions {
 /** Picks the symbol and its token role. Where the platform can interrupt, an `error` is announced at once and everything else waits its turn. Default `info`. */
 severity?:ToastSeverity;
 /** A second line under the message, in regular weight. */
 description?:string;
 /** Accessible name of the close control; defaults to the provider's `dismissNotice` wording. */
 dismissName?:string;
 /** Milliseconds before the notice leaves by itself; the Toaster's `duration` when omitted. `Infinity` keeps it until dismissed. */
 duration?:number;
 /** Raising a notice with the id of one that is showing replaces it in place and restarts its time. */
 id?:ToastId;
 /** Called once when the notice is dismissed: its close control, a swipe, or `dismissToast`. */
 onDismiss?:()=>void;
 /** Called when the person presses the close control, before `onDismiss`; not for a swipe, the time running out or `dismissToast`. Use it to keep a closed notice closed. */
 onClose?:()=>void;
 /** Called once when the notice's time runs out. */
 onAutoClose?:()=>void;
 /** Glows in the market direction (`up`, `down`) instead of the severity's colour: a payout, a trade signal. The severity still picks the symbol and how it is announced. */
 accent?:ToastAccent;
 /** `stacked` puts the actions in a full-width row under the message, for a longer notice; a notice with a secondary action is always stacked. Default `inline`. */
 layout?:ToastLayout;
 /** Makes the symbol and message one control that runs this, as a whole-pill tap; the close control stays separate. The caller dismisses the notice in it if it should go. */
 onPress?:()=>void;
 /** Accessible name of the `onPress` control when the message alone does not say what it does. */
 pressName?:string;
 /**
  * Pins the notice to the edge the stack hangs from. It stays there, drawn in full, until it is dismissed or its time runs
  * out, and every other notice stacks beyond it instead of over it: for a status that has to stay in view while other
  * notices come and go (a countdown, a connection that is down). One notice is pinned at a time: the newest holds the
  * place, and an earlier one waits behind it and comes back when it leaves. Default `false`.
  */
 pinned?:boolean;
}
export type ToastAccent='up'|'down';
export type ToastLayout='inline'|'stacked';
/** `toast` as each platform exports it, with that platform's options: the call itself, a shorthand per severity, and `dismiss`, which is `dismissToast`. Each returns the notice's id. */
export interface ToastCall<Options> {
 (message:string,options?:Options):ToastId;
 success:(message:string,options?:Omit<Options,'severity'>)=>ToastId;
 error:(message:string,options?:Omit<Options,'severity'>)=>ToastId;
 warning:(message:string,options?:Omit<Options,'severity'>)=>ToastId;
 info:(message:string,options?:Omit<Options,'severity'>)=>ToastId;
 /** Dismisses one notice by id, or every notice when the id is omitted. */
 dismiss:(id?:ToastId)=>void;
}
/** Milliseconds a notice stays without a `duration`. */
export const TOAST_DURATION=4000;
/** Notices drawn at once; older ones wait behind them. */
export const TOAST_VISIBLE=3;
/** Points between notices in an expanded stack, and how far each one behind the front peeks out of a collapsed stack. */
export const TOAST_GAP=14;
/** Width of the stack on a wide window, in points. A narrow window gives it the full width between the offsets. */
export const TOAST_WIDTH=356;
/** Windows narrower than this are narrow. */
export const TOAST_NARROW=600;
/** Distance from the screen edge on a wide and on a narrow window, added to the safe-area inset. */
export const TOAST_OFFSET=24;
export const TOAST_NARROW_OFFSET=16;
/** How much smaller each notice behind the front is drawn in a collapsed stack. */
export const TOAST_STACK_SCALE=0.05;
/** Entering and restacking: 400ms on the CSS `ease` curve. */
export const TOAST_MOTION={duration:400,curve:[0.25,0.1,0.25,1]} as const;
/** Leaving, and the swipe out: 200ms on the CSS `ease-out` curve. */
export const TOAST_EXIT={duration:200,curve:[0,0,0.58,1]} as const;
/** Reduced motion: nothing slides or scales, and opacity changes over this long. HIG's own figure; Sonner cuts to the end state. */
export const TOAST_REDUCED_FADE=150;
/** How long a finger rests on a notice before a collapsed stack expands under it, so a tap or a quick swipe does not stir the stack. HIG's own figure; on web the pointer hovering does this. */
export const TOAST_HOLD=200;
/** A swipe released this far from rest dismisses. */
export const TOAST_SWIPE_THRESHOLD=45;
/** A swipe released faster than this (points per second) dismisses whatever its distance. HIG's own figure: Sonner divides the distance by the time since the pointer went down, which a hold before the flick defeats. */
export const TOAST_FLICK=500;
/** The longest time a platform timer counts: 2^31 - 1 milliseconds, about 24 days. A longer delay overflows and fires at once. */
export const TOAST_MAX_DURATION=2147483647;
/**
 * A `duration` as both hosts read it. Only a positive number is a time: anything else (omitted, zero, negative, `NaN`)
 * is `undefined`, so the Toaster's `duration` applies, as Sonner treats it. A time no timer can count is `Infinity`, so
 * the notice stays instead of leaving at once.
 */
export function toastDuration(duration:number|undefined):number|undefined{
 return duration&&duration>0?duration>TOAST_MAX_DURATION?Infinity:duration:undefined;
}
/** Notices the store keeps; past it the oldest timed ones are dropped. HIG's own figure, bounding a burst. */
export const TOAST_QUEUE_LIMIT=16;
/** The spring a released swipe returns on: critically damped, so it settles without a bounce. */
export const TOAST_SPRING={damping:36,stiffness:320,mass:1,overshootClamping:true} as const;

/** The edge a position hangs from: `lift` is 1 when the stack grows down from the top and -1 when it grows up from the bottom. */
export function toastEdge(position:ToastPosition):{y:'top'|'bottom';x:'left'|'center'|'right';lift:1|-1}{
 const [y,x]=position.split('-') as ['top'|'bottom','left'|'center'|'right'];
 return {y,x,lift:y==='top'?1:-1};
}
/** Directions a swipe dismisses in when the host names none: towards the edges the stack sits against. */
export function toastSwipeDirections(position:ToastPosition):ToastSwipeDirection[]{
 const {y,x}=toastEdge(position);
 return x==='center'?[y]:[y,x];
}

/** One notice in the store. `key` never changes and is never reused; `revision` counts in-place replacements. A `pinned` notice is not in the stack: it holds, or waits for, the pin. */
export interface ToastEntry<T> {key:number;id:ToastId;revision:number;duration?:number;pinned?:boolean;leaving:boolean;value:T}
function cap<T>(l:readonly ToastEntry<T>[],m:number,a?:ToastEntry<T>):readonly ToastEntry<T>[]{
 const limit=Number.isNaN(m)?TOAST_QUEUE_LIMIT:Math.max(0,Math.floor(m));
 const n=l.length,z=a?-1:n-1;let v=a?1:0,t=0;
 for(let i=0;i<n;i++)if(!l[i]!.leaving){v++;if(i!==z&&l[i]!.duration!==Infinity)t++;}
 const r=v-limit;if(r<=0)return a?[...l,a]:l;
 let d=r<t?(t=r,0):r-t,k=0;const o=new Array<ToastEntry<T>>(n+(a?1:0)-(r<v?r:v));
 for(let i=0;i<n;i++)if(l[i]!.leaving||!(i!==z&&l[i]!.duration!==Infinity?t&&(t--,1):d&&(d--,1)))o[k++]=l[i]!;
 if(a&&!d)o[k]=a;
 return o;
}
/** Keeps at most `limit` live notices: the oldest timed ones go first, then the oldest of any kind, and the newest is the last to go. Notices already leaving are not counted. */
export function toastCap<T>(list:readonly ToastEntry<T>[],limit:number=TOAST_QUEUE_LIMIT):readonly ToastEntry<T>[]{return cap(list,limit);}
/** Adds a notice as the newest, or replaces the live notice with the same id where it stands: its turn at the pin, or its place in the stack, is kept. A notice that is already leaving is not revived: the new one is added. */
export function toastUpsert<T>(list:readonly ToastEntry<T>[],next:{key:number;id:ToastId;duration?:number;pinned?:boolean;value:T},limit:number=TOAST_QUEUE_LIMIT):readonly ToastEntry<T>[]{
 for(let i=0;i<list.length;i++)if(!list[i]!.leaving&&list[i]!.id===next.id){
  const c=list.slice(),e={...list[i]!,duration:next.duration,value:next.value,revision:list[i]!.revision+1};
  if(next.pinned)e.pinned=true;else delete e.pinned;
  c[i]=e;return c;
 }
 const e:ToastEntry<T>={key:next.key,id:next.id,duration:next.duration,value:next.value,revision:0,leaving:false};
 if(next.pinned)e.pinned=true;
 return cap(list,limit,e);
}
/** Marks the live notice with this id, or every live notice when the id is omitted, as leaving. Returns the same list when nothing changed. */
export function toastLeave<T>(list:readonly ToastEntry<T>[],id?:ToastId):readonly ToastEntry<T>[]{
 let o:ToastEntry<T>[]|null=null;
 for(let i=0;i<list.length;i++)if(!list[i]!.leaving&&(id===undefined||list[i]!.id===id))(o??=list.slice())[i]={...list[i]!,leaving:true};
 return o??list;
}
/** Drops one notice for good, once it has left. Returns the same list when the key is gone already. */
export function toastRemove<T>(list:readonly ToastEntry<T>[],key:number):readonly ToastEntry<T>[]{
 return list.some(e=>e.key===key)?list.filter(e=>e.key!==key):list;
}
/** The stack: live notices that are not pinned, newest (the front) first. */
export function toastOrder<T>(list:readonly ToastEntry<T>[]):ToastEntry<T>[]{
 const o:ToastEntry<T>[]=[];for(let i=list.length;i--;)if(!list[i]!.leaving&&!list[i]!.pinned)o.push(list[i]!);return o;
}
/** The pinned notices that are live, newest first. The first holds the pin and is the only one drawn; the others wait behind it, as notices past the visible ones wait in the stack. */
export function toastPins<T>(list:readonly ToastEntry<T>[]):ToastEntry<T>[]{
 const o:ToastEntry<T>[]=[];for(let i=list.length;i--;)if(!list[i]!.leaving&&list[i]!.pinned)o.push(list[i]!);return o;
}
/** How far from its edge the stack starts while a notice is pinned there: the pinned notice's `height` and one `gap`. With nothing pinned, or before the pinned notice is laid out (`height` 0), the stack starts at the edge. */
export function toastLead(height:number,gap:number):number{
 'worklet';
 return height>0?height+gap:0;
}

/** Where a notice rests: a translation along the stack, its scale about its centre, its opacity and the opacity of what it holds. */
export interface ToastSlot {y:number;scaleX:number;scaleY:number;opacity:number;content:number}
/**
 * The resting place of the notice `index` places behind the front (0 is the front). `heights` are the laid-out heights of
 * the stack, front first. Expanded, notices sit one after another `gap` apart. Collapsed, each notice behind the front is
 * drawn at the front's height, a little smaller and `gap` further out, with its content hidden: only its far edge shows.
 * Every notice is anchored at the stack's edge and scales about its own centre, so the translation carries the difference
 * in height. A notice past `visible`, or not in the stack (`index` below 0), is transparent. `lead` is how far from its
 * edge the stack starts (`toastLead`, while a notice is pinned there): every place is that much further out.
 */
export function toastSlot(index:number,heights:readonly number[],expanded:boolean,gap:number,visible:number,lift:1|-1,lead:number=0):ToastSlot{
 'worklet';
 const opacity=index>=0&&index<visible?1:0,e=lead>0?lift*lead:0;
 if(index<=0)return {y:e,scaleX:1,scaleY:1,opacity,content:1};
 if(expanded){let b=0;for(let p=0;p<index&&p<heights.length;p++)b+=heights[p]!;return {y:e+lift*(b+index*gap),scaleX:1,scaleY:1,opacity,content:1};}
 const f=heights[0]??0,w=heights[index]??0,s=Math.max(0,1-index*TOAST_STACK_SCALE);
 return {y:e+lift*(index*gap+(f-w)/2),scaleX:s,scaleY:w>0&&f>0?s*f/w:s,opacity,content:0};
}
/** Where a notice starts its entrance: its own height before its slot, on the side the stack hangs from. */
export function toastEnterFrom(slotY:number,height:number,lift:1|-1):number{
 'worklet';
 return slotY-lift*height;
}
/** Where a notice goes as it leaves: back out by its own height when it is the front or the stack is expanded, and nowhere (it fades where it is) from behind a collapsed stack. */
export function toastExitTo(slotY:number,height:number,lift:1|-1,slides:boolean):number{
 'worklet';
 return slides?slotY-lift*height:slotY;
}

/** The axis a drag is locked to, from its first movement. */
export function toastSwipeAxis(dx:number,dy:number):'x'|'y'{
 'worklet';
 return Math.abs(dx)>Math.abs(dy)?'x':'y';
}
/**
 * How far the notice follows a drag of `delta` points along its locked axis. `backward` allows the negative direction
 * (left or up) and `forward` the positive one (right or down). An allowed direction follows the finger 1:1; the other
 * resists more the further it goes and never passes 20 points. An axis with no allowed direction does not move.
 */
export function toastDrag(delta:number,backward:boolean,forward:boolean):number{
 'worklet';
 if(!backward&&!forward)return 0;
 if(delta<0?backward:forward)return delta;
 return delta/(1.5+Math.abs(delta)/20);
}
/** The drag distance that puts the notice where it already is, `amount` points from rest: `toastDrag` undone. A notice caught while it springs back carries on from there without a jump. */
export function toastGrab(amount:number,backward:boolean,forward:boolean):number{
 'worklet';
 if(!backward&&!forward)return 0;
 if(amount<0?backward:forward)return amount;
 const s=Math.min(Math.abs(amount),19.9);
 return (amount<0?-1:1)*1.5*s/(1-s/20);
}
/** Whether a release dismisses: in an allowed direction, and either far enough or fast enough that way. `velocity` is in points per second along the axis. */
export function toastSwipeDismisses(amount:number,velocity:number,backward:boolean,forward:boolean):boolean{
 'worklet';
 if(amount===0||!(amount<0?backward:forward))return false;
 return Math.abs(amount)>=TOAST_SWIPE_THRESHOLD||velocity*(amount<0?-1:1)>=TOAST_FLICK;
}
/**
 * The swipe out: on from where the finger let go by the notice's own `size` along the axis. It takes 200ms, or less for
 * a fast flick so the notice does not slow down as it leaves the finger: the `ease-out` curve starts 1.72 times faster
 * than its average speed, and the duration is chosen so that start matches the release velocity, no shorter than 100ms.
 */
export function toastSwipeOut(amount:number,velocity:number,size:number):{to:number;duration:number}{
 'worklet';
 const d=amount<0?-1:1,s=velocity*d,m=s>0?1.72*size/s*1000:TOAST_EXIT.duration;
 return {to:amount+d*size,duration:Math.max(100,Math.min(TOAST_EXIT.duration,m))};
}

/** A notice's time: what is left, and when it last started running (`null` while paused). */
export interface ToastClock {remaining:number;startedAt:number|null}
/** Starts or keeps a clock running at `now`. */
export function toastClockRun(clock:ToastClock,now:number):ToastClock{return clock.startedAt===null?{remaining:clock.remaining,startedAt:now}:clock;}
/** Pauses a clock at `now`, keeping what is left. */
export function toastClockPause(clock:ToastClock,now:number):ToastClock{return clock.startedAt===null?clock:{remaining:Math.max(0,clock.remaining-(now-clock.startedAt)),startedAt:null};}
