/** Native AssetsBlock: header, search, category capsules, views, then markets in sections by category with their signal discs. */
const React=require('react');
const {create:render,act}=require('react-test-renderer');
const {StyleSheet,ScrollView}=require('react-native');
// Use the native orientation context omitted by the Jest ScrollView stub.
const NativeScrollView=jest.requireActual('react-native/Libraries/Components/ScrollView/ScrollView').default;
ScrollView.Context=NativeScrollView.Context;
const {nativeSrgb:colors}=require('@bloxwap/hig/tokens');
const {HIGProvider}=require('../../packages/hig/native/src/provider');
const {AssetsBlock,filterAssets}=require('../../packages/hig/native/src/assets-block');
const blocks=require('../../packages/hig/native/src/blocks');
const h=React.createElement;
let root;
const categories=[{id:'crypto',label:'Crypto',status:{label:'OPEN'}},{id:'commodities',label:'Commodities',status:{label:'OPEN'}},{id:'stocks',label:'Stocks'}];
const assets=[
 {id:'BTC',name:'Bitcoin',symbol:'BTC',detail:'40×',category:'crypto',signal:'watch',position:true},
 {id:'ETH',name:'Ethereum',symbol:'ETH',detail:'25×',category:'crypto',signal:'up'},
 {id:'XRP',name:'Ripple',symbol:'XRP',category:'crypto',signal:null},
 {id:'NOSIG',name:'Quiet',symbol:'QT',category:'crypto'},
 {id:'GOLD',name:'Gold',symbol:'GOLD',category:'commodities',signal:null,keywords:'XAU'},
];
function mount(props={},provider={}){if(root)act(()=>root.unmount());act(()=>{root=render(h(HIGProvider,{reducedMotion:true,...provider},h(AssetsBlock,{testID:'assets',assets,categories,onSelect:()=>{},...props})));});return root.root;}
const all=(view,id)=>view.findAll(node=>node.props.testID===id);
const host=(view,id)=>all(view,id).find(node=>typeof node.type==='string');
const has=(view,id)=>all(view,id).length>0;
const flat=node=>StyleSheet.flatten(typeof node.props.style==='function'?node.props.style({pressed:false}):node.props.style)??{};
const text=node=>typeof node==='string'?node:node.children.map(text).join('');
afterEach(()=>{if(root)act(()=>root.unmount());root=null;jest.useRealTimers();jest.restoreAllMocks();});

test('filterAssets groups by category and filters by view, category and query',()=>{
 const ids=sections=>sections.map(s=>[s.category.id,s.assets.map(a=>a.id)]);
 expect(ids(filterAssets(assets,categories))).toEqual([['crypto',['BTC','ETH','XRP','NOSIG']],['commodities',['GOLD']]]);
 expect(ids(filterAssets(assets,categories,{view:'positions'}))).toEqual([['crypto',['BTC']]]);
 expect(ids(filterAssets(assets,categories,{view:'trend'}))).toEqual([['crypto',['BTC','ETH']]]);
 expect(ids(filterAssets(assets,categories,{query:'xau'}))).toEqual([['commodities',['GOLD']]]);
});

test('draws sections with the status read in the heading, and rows named by market, symbol line and signal',()=>{
 const select=jest.fn(),close=jest.fn();
 const view=mount({onSelect:select,onClose:close,selectedId:'BTC'});
 expect(has(view,'assets-section-stocks')).toBe(false);
 const header=view.findAll(n=>n.props.accessibilityRole==='header'&&n.props.accessibilityLabel==='Crypto, OPEN');
 expect(header.length).toBeGreaterThan(0);
 expect(text(host(view,'assets-status-commodities'))).toBe('OPEN');
 const btc=all(view,'assets-BTC').find(n=>n.props.accessibilityRole==='button');
 expect(btc.props.accessibilityLabel).toBe('Bitcoin, BTC · 40×, Watch');
 expect(btc.props.accessibilityState).toEqual({selected:true,disabled:false});
 expect(all(view,'assets-ETH')[0].props.accessibilityLabel).toBe('Ethereum, ETH · 25×, Rising');
 act(()=>btc.props.onPress());expect(select).toHaveBeenCalledWith(assets[0]);
 expect(flat(host(view,'assets-BTC-signal')).backgroundColor).toBe(`${colors.warning}26`);
 expect(flat(host(view,'assets-ETH-signal')).backgroundColor).toBe(`${colors.positive}26`);
 expect(flat(host(view,'assets-XRP-signal')).backgroundColor).toBe(colors.surface);
 expect(has(view,'assets-NOSIG-signal')).toBe(false);
 act(()=>all(view,'assets-close').find(n=>n.props.onPress).props.onPress({stopPropagation(){},isDefaultPrevented:()=>false}));
 expect(close).toHaveBeenCalled();
});

test('views and search narrow the list and show the right empty text; controlled state and translations apply',()=>{
 const onView=jest.fn();
 let view=mount({onViewChange:onView});
 const segmented=all(view,'assets-view')[0];
 act(()=>segmented.props.onValueChange('positions'));
 expect(onView).toHaveBeenCalledWith('positions');
 expect(has(view,'assets-ETH')).toBe(false);
 view=mount({view:'trend',category:'commodities'});
 expect(text(host(view,'assets-empty'))).toBe('No trending markets');
 view=mount({query:'zzz'});
 expect(text(host(view,'assets-empty'))).toBe('No results');
 view=root.root;act(()=>root.update(h(HIGProvider,{reducedMotion:true,messages:{signalUp:'En hausse',assets:'Actifs'}},h(blocks.AssetsBlock,{testID:'assets',assets,categories,onSelect:()=>{},view:'trend'}))));
 expect(all(root.root,'assets-ETH')[0].props.accessibilityLabel).toBe('Ethereum, ETH · 25×, En hausse');
 expect(root.root.findAll(n=>typeof n.type==='string'&&n.props.accessibilityRole==='header').some(n=>text(n)==='Actifs')).toBe(true);
});

test('draws host trailing content before the disc, read through trailingLabel, and clears the query when clearable',()=>{
 const onQuery=jest.fn();const {Text:RNText}=require('react-native');
 let view=mount({assets:[{...assets[0],trailing:h(RNText,{testID:'pnl'},'+$12.50'),trailingLabel:'open position'},assets[1]],query:'b',onQueryChange:onQuery});
 const btc=all(view,'assets-BTC').find(n=>n.props.accessibilityRole==='button');
 expect(btc.props.accessibilityLabel).toBe('Bitcoin, BTC · 40×, open position, Watch');
 const trailing=host(view,'assets-BTC-trailing');
 expect(trailing.props.accessible).toBe(false);expect(trailing.props.importantForAccessibility).toBe('no-hide-descendants');
 expect(text(host(view,'pnl'))).toBe('+$12.50');expect(flat(trailing).flexShrink).toBe(0);
 // The trailing content sits before the signal disc.
 const row=host(view,'assets-BTC'),order=row.children.map(child=>child.props?.testID).filter(Boolean);
 expect(order).toEqual(['assets-BTC-trailing','assets-BTC-signal']);
 expect(has(view,'assets-ETH-trailing')).toBe(false);
 // Without clearable the field has no clear button; with it, the button empties the query.
 expect(has(view,'assets-search-clear')).toBe(false);
 view=mount({clearable:true,query:'b',onQueryChange:onQuery});
 const clear=all(view,'assets-search-clear').find(n=>n.props.onPress);
 expect(clear.props.accessibilityLabel).toBe('Clear search');
 act(()=>clear.props.onPress());expect(onQuery).toHaveBeenCalledWith('');
 view=mount({clearable:true,query:''});expect(has(view,'assets-search-clear')).toBe(false);
});

test('counts down to a legacy market reopening, reads it in words, then falls back to status',()=>{
 jest.useFakeTimers();jest.setSystemTime(new Date('2026-11-16T12:00:00Z'));
 const opensAt=Date.now()+((2*60+14)*60+33)*1000;
 const view=mount({categories:[categories[0],{id:'commodities',label:'Commodities',status:{label:'OPEN'},opensAt}]});
 expect(text(host(view,'assets-countdown-commodities'))).toBe('Opens in 2:14:33');
 expect(view.findAll(n=>n.props.accessibilityRole==='header'&&n.props.accessibilityLabel==='Commodities, Opens in 2 hours 14 minutes').length).toBeGreaterThan(0);
 act(()=>{jest.advanceTimersByTime(1000);});
 expect(text(host(root.root,'assets-countdown-commodities'))).toBe('Opens in 2:14:32');
 act(()=>{jest.setSystemTime(opensAt+1);jest.advanceTimersByTime(1000);});
 expect(text(host(root.root,'assets-status-commodities'))).toBe('OPEN');
 jest.useRealTimers();
});

test('rows are one line each, headingId names the title, and stickyHeader pins the header in the block\'s own scroll view',()=>{
 const {ScrollView}=require('react-native');
 let view=mount({assets:[{id:'LONG',name:'A market with a name far too long for one line',symbol:'LONGSYMBOL',detail:'40×',category:'crypto'}],headingId:'assets-title'});
 // The section heading lines up with the row content: 8 in, as the row's own padding, on both edges.
 expect(flat(host(view,'assets-section-crypto-header'))).toMatchObject({paddingHorizontal:8});expect(flat(host(view,'assets-LONG'))).toMatchObject({padding:8});
 const lines=host(view,'assets-LONG').findAll(node=>typeof node.type==='string'&&node.props.numberOfLines!==undefined);
 expect(lines.map(node=>[node.props.numberOfLines,text(node)])).toEqual([[1,'A market with a name far too long for one line'],[1,'LONGSYMBOL · 40×']]);
 expect(view.findAll(node=>node.props.nativeID==='assets-title'&&node.props.accessibilityRole==='header').length).toBeGreaterThan(0);
 // Without stickyHeader the host owns the scrolling.
 // (The category capsules' own horizontal scroller aside.)
 const vertical=tree=>tree.findAllByType(ScrollView).filter(node=>!node.props.horizontal);
 expect(vertical(view)).toHaveLength(0);expect(has(view,'assets-sticky-header')).toBe(false);
 view=mount({stickyHeader:true,stickyHeaderBackground:'#123456'});
 expect(vertical(view)).toHaveLength(1);const scroll=vertical(view)[0];expect(scroll.props.stickyHeaderIndices).toEqual([0]);
 expect(flat(host(view,'assets-sticky-header'))).toMatchObject({paddingTop:16,paddingHorizontal:8,backgroundColor:'transparent'});
 expect(host(view,'assets-sticky-header').findAll(node=>node.props.testID==='assets-header').length).toBeGreaterThan(0);
 act(()=>scroll.props.onScroll({nativeEvent:{contentOffset:{y:40}}}));expect(flat(host(view,'assets-sticky-header')).backgroundColor).toBe('#123456');
 // The search, market types and views are pinned with the header; only the list scrolls under them.
 expect(host(view,'assets-sticky-header').findAll(node=>node.props.testID==='assets-search').length).toBeGreaterThan(0);expect(host(view,'assets-sticky-header').findAll(node=>node.props.testID==='assets-view').length).toBeGreaterThan(0);
 expect(host(view,'assets-sticky-header').findAll(node=>node.props.testID==='assets-list')).toHaveLength(0);expect(has(view,'assets-list')).toBe(true);
 // A host scroll view, such as a sheet library's, takes ScrollView's place.
 const Sheet=props=>h(ScrollView,{...props,testID:'sheet-scroll'});view=mount({stickyHeader:true,scrollComponent:Sheet});expect(has(view,'sheet-scroll')).toBe(true);
 // The scroller fills a bounded parent and shrinks below its content, so it scrolls in a sheet body even when the host's scroll view carries no flex of its own.
 const Bare=props=>{Bare.style=props.style;return h(ScrollView,{...props,testID:'bare-scroll'});};view=mount({stickyHeader:true,scrollComponent:Bare});
 expect(StyleSheet.flatten(Bare.style)).toEqual({flexGrow:1,flexShrink:1,minHeight:0});
 // Without a test ID the pinned header is `assets-sticky-header`.
 act(()=>root.unmount());act(()=>{root=render(h(HIGProvider,{reducedMotion:true},h(AssetsBlock,{assets,categories,onSelect:()=>{},stickyHeader:true})));});expect(has(root.root,'assets-sticky-header')).toBe(true);
});

test('reads the host clock, freezes while paused, and runs no timer while no countdown section is shown',()=>{
 jest.useFakeTimers();const spy=jest.spyOn(global,'setInterval');
 let clock=1_000_000;const now=()=>clock;const opensAt=clock+65_000;
 let statusReads=0;
 const expired={...categories[0],opensAt:clock-1000,get status(){statusReads++;return {label:'OPEN'};}};
 const cats=[expired,{id:'commodities',label:'Commodities',status:{label:'OPEN'},opensAt}];
 let rowReads=0;
 const markets=Array.from({length:100},(_,i)=>({...assets[0],category:'commodities',id:String(i),get name(){rowReads++;return 'Gold';}}));
 markets.push({...assets[0],category:'crypto',id:'expired',name:'Expired'});
 const tree=props=>h(HIGProvider,{reducedMotion:true},h(AssetsBlock,{testID:'assets',assets:markets,categories:cats,onSelect:()=>{},now,...props}));
 act(()=>{root=render(tree({category:'crypto'}));});
 expect(spy).not.toHaveBeenCalled();
 act(()=>root.update(tree({category:''})));
 const badge=()=>{const countdown=host(root.root,'assets-countdown-commodities');return text(countdown??host(root.root,'assets-status-commodities'));};
 expect(badge()).toBe('Opens in 0:01:05');expect(spy).toHaveBeenCalledTimes(1);
 expect(statusReads).toBeGreaterThan(0);
 statusReads=0;rowReads=0;
 act(()=>{clock+=1000;jest.advanceTimersByTime(1000);});expect(rowReads).toBe(0);
 expect(statusReads).toBe(0);expect(badge()).toBe('Opens in 0:01:04');
 act(()=>root.update(tree({paused:true})));
 act(()=>{clock+=5000;jest.advanceTimersByTime(5000);});expect(badge()).toBe('Opens in 0:01:04');expect(spy).toHaveBeenCalledTimes(1);
 act(()=>root.update(tree({})));expect(badge()).toBe('Opens in 0:00:59');
 // Paused past the opening, a host re-render (new assets) keeps the frozen text; unpausing shows the status.
 act(()=>root.update(tree({paused:true})));clock+=120_000;
 act(()=>root.update(tree({paused:true,assets:[...assets]})));expect(badge()).toBe('Opens in 0:00:59');
 act(()=>root.update(tree({})));expect(badge()).toBe('OPEN');
 spy.mockRestore();jest.useRealTimers();
});

test('rolls the countdown digits each tick, and while paused neither ticks nor rolls, even when the opening moves',()=>{
 const {PixelRatio}=require('react-native');jest.spyOn(PixelRatio,'getFontScale').mockReturnValue(1);
 const motion=global.__numberReanimated;motion.animations.length=0;motion.timing.mockClear();
 jest.useFakeTimers();const spy=jest.spyOn(global,'setInterval');
 let clock=1_000_000;const now=()=>clock;
 const cats=at=>[categories[0],{id:'commodities',label:'Commodities',status:{label:'OPEN'},opensAt:at}];
 const opensAt=clock+65_000;
 const tree=props=>h(HIGProvider,{reducedMotion:false},h(AssetsBlock,{testID:'assets',assets,onSelect:()=>{},now,...props}));
 act(()=>{root=render(tree({categories:cats(opensAt)}));});
 // Measure the readout's glyph probes so its reels draw.
 const probes=host(root.root,'assets-status-commodities').findAll(node=>typeof node.props.onLayout==='function'&&typeof node.type==='string');
 act(()=>{for(const probe of probes)probe.props.onLayout({nativeEvent:{layout:{x:0,y:0,width:8,height:16}}});});
 const reading=()=>text(host(root.root,'assets-countdown-commodities'));
 expect(reading()).toBe('Opens in 0:01:05');expect(motion.animations).toHaveLength(0);
 act(()=>{clock+=1000;jest.advanceTimersByTime(1000);});
 expect(reading()).toBe('Opens in 0:01:04');expect(motion.animations.length).toBeGreaterThan(0);
 const rolled=motion.animations.length;
 act(()=>root.update(tree({categories:cats(opensAt),paused:true})));
 act(()=>{clock+=5000;jest.advanceTimersByTime(5000);});
 expect(reading()).toBe('Opens in 0:01:04');expect(motion.animations).toHaveLength(rolled);
 // The host moves the opening while paused: the text follows against the frozen clock, and its digits snap rather than roll.
 act(()=>root.update(tree({categories:cats(opensAt+10_000),paused:true})));
 expect(reading()).toBe('Opens in 0:01:14');expect(motion.animations).toHaveLength(rolled);expect(spy).toHaveBeenCalledTimes(1);
 // Unpaused, the clock is read again and the timer resumes.
 act(()=>root.update(tree({categories:cats(opensAt+10_000)})));
 expect(reading()).toBe('Opens in 0:01:09');expect(spy).toHaveBeenCalledTimes(2);
 spy.mockRestore();jest.useRealTimers();
});

test('draws emptyAction under the empty text only while the list is empty and not loading',()=>{
 const press=jest.fn();const action={label:'Browse all markets',onPress:press};
 let view=mount({view:'positions',category:'commodities',emptyAction:action});
 const button=all(view,'assets-empty-action').find(n=>n.props.accessibilityRole==='button');
 expect(button.props.accessibilityState.disabled).toBe(false);expect(text(host(view,'assets-empty-action'))).toBe('Browse all markets');
 // Centred under the centred empty text, as on web (`.hig-assets-list > .hig-button { align-self:center }`), not on the leading edge.
 expect(flat(button).alignSelf).toBe('center');expect(flat(host(view,'assets-empty')).textAlign).toBe('center');
 act(()=>button.props.onPress({stopPropagation(){},isDefaultPrevented:()=>false}));expect(press).toHaveBeenCalledTimes(1);
 view=mount({view:'positions',category:'commodities',emptyAction:{...action,testID:'browse-all'}});expect(has(view,'browse-all')).toBe(true);
 view=mount({assets:[],loading:true,emptyAction:action});expect(has(view,'assets-empty-action')).toBe(false);
 view=mount({emptyAction:action});expect(has(view,'assets-empty-action')).toBe(false);
});

test('the empty disc steps up to the raised fill on the selected or pressed row',()=>{
 let view=mount({selectedId:'XRP'});
 const raised=flat(host(view,'assets-XRP-signal')).backgroundColor;
 expect(raised).not.toBe(colors.surface);expect(raised).not.toBe(flat(host(view,'assets-XRP')).backgroundColor);
 view=mount();expect(flat(host(view,'assets-XRP-signal')).backgroundColor).toBe(colors.surface);
});

test('autoFocusSearch focuses the search field on mount',()=>{
 const {TextInput}=require('react-native');
 let view=mount();expect(view.findByType(TextInput).props.autoFocus).toBeFalsy();
 view=mount({autoFocusSearch:true});expect(view.findByType(TextInput).props.autoFocus).toBe(true);
});

test('enterChoosesFirst makes the Search key choose the first enabled match of a query, and only then',()=>{
 const {TextInput}=require('react-native');const select=jest.fn();
 let view=mount({onSelect:select});expect(view.findByType(TextInput).props.onSubmitEditing).toBeUndefined();
 view=mount({onSelect:select,enterChoosesFirst:true});
 act(()=>view.findByType(TextInput).props.onSubmitEditing());expect(select).not.toHaveBeenCalled();
 view=mount({onSelect:select,enterChoosesFirst:true,query:'r',assets:assets.map(asset=>asset.id==='ETH'?{...asset,disabled:true}:asset)});
 act(()=>view.findByType(TextInput).props.onSubmitEditing());expect(select).toHaveBeenCalledTimes(1);expect(select.mock.calls[0][0].id).toBe('XRP');
 const markets=assets.map(asset=>({...asset,name:'Matched',disabled:asset.category==='crypto'}));
 view=mount({onSelect:select,enterChoosesFirst:true,query:'matched',assets:markets});
 act(()=>view.findByType(TextInput).props.onSubmitEditing());expect(select.mock.calls[1][0].id).toBe('GOLD');
});

test('scrolls the selected category capsule fully into view on mount and on change, through a host filterScrollComponent',()=>{
 const {ScrollView}=require('react-native');const scrollTo=jest.fn();
 const Host=React.forwardRef((props,ref)=>{React.useImperativeHandle(ref,()=>({scrollTo}));return h(ScrollView,{...props,testID:'host-filter'});});
 const view=mount({filterScrollComponent:Host,defaultCategory:'stocks'});
 const scroller=host(view,'host-filter');
 const chips=view.findAll(n=>n.props.accessibilityRole==='radio'&&typeof n.props.onLayout==='function'&&typeof n.props.onPress==='function');
 const layout=(node,x,width)=>act(()=>node.props.onLayout({nativeEvent:{layout:{x,y:0,width,height:40}}}));
 // The row bleeds 8 past the block's padding on each side and insets its content by 8, so the capsules run to the container's edge.
 expect(flat(scroller)).toMatchObject({marginHorizontal:-8});expect(StyleSheet.flatten(scroller.props.contentContainerStyle)).toMatchObject({paddingHorizontal:8});
 // All, Crypto, Commodities, Stocks at 100 wide with 8 between after the 8 inset, in a 260-wide row: Stocks (332 to 432) ends the view, 8 clear of its edge.
 chips.forEach((chip,index)=>layout(chip,8+index*108,100));
 act(()=>scroller.props.onLayout({nativeEvent:{layout:{x:0,y:0,width:260,height:40}}}));
 expect(scrollTo).toHaveBeenLastCalledWith({x:180,animated:false});
 // Choosing a capsule left of the view scrolls back to it, keeping the 8 inset clear.
 act(()=>chips[1].props.onPress());expect(scrollTo).toHaveBeenLastCalledWith({x:108,animated:false});
 // A capsule already whole on screen does not scroll.
 scrollTo.mockClear();act(()=>chips[2].props.onPress());expect(scrollTo).not.toHaveBeenCalled();
});

test('search observes edits and preserves repeated category sections',()=>{
 const asset={...assets[0],name:'Original',symbol:'OLD',keywords:'legacy'};
 const repeated=[categories[0],{...categories[0],label:'Repeated'}];
 const matches=filterAssets([asset],repeated,{query:'legacy'});
 expect(matches.map(section=>section.category)).toEqual(repeated);
 expect(matches[0].assets).not.toBe(matches[1].assets);
 asset.name='Renamed';
 asset.symbol='NEW';
 asset.keywords='révised';
 expect(filterAssets([asset],repeated,{query:'legacy'})).toHaveLength(0);
 for(const query of ['renamed','new','revised'])expect(filterAssets([asset],repeated,{query})).toHaveLength(2);
});

test.each(['standalone','sticky','host'])('a large %s picker windows rows and keeps a filtered market selectable',mode=>{
 const markets=Array.from({length:1000},(_,i)=>({...assets[0],id:String(i),name:'Market '+i}));
 const choose=jest.fn();
 const {FlatList}=require('react-native');
 const HostList=props=>h(FlatList,props);
 const tree=query=>h(HIGProvider,{reducedMotion:true},h(AssetsBlock,{testID:'markets',assets:markets,categories,onSelect:choose,stickyHeader:mode==='sticky',listComponent:mode==='host'?HostList:undefined,query}));
 act(()=>{root=render(tree(''));});
 if(mode==='host')expect(root.root.findByType(HostList).props.stickyHeaderIndices).toBeUndefined();
 const mounted=root.root.findAll(node=>typeof node.type==='string'&&/^markets-\d+$/.test(node.props.testID??''));
 expect(mounted.length).toBeGreaterThan(0);
 expect(mounted.length).toBeLessThan(30);
 expect(has(root.root,'markets-999')).toBe(false);
 act(()=>root.update(tree('Market 999')));
 const button=root.root.findByProps({testID:'markets-999',accessibilityRole:'button'});
 act(()=>button.props.onPress());
 expect(choose).toHaveBeenCalledWith(markets[999]);
});

test('reuses the category scroller and its labels across search edits',()=>{
 const {ScrollView,TextInput}=require('react-native');
 let reads=0,scrollerRenders=0;
 const groups=Array.from({length:40},(_,i)=>({id:String(i),get label(){reads++;return 'Category '+i;}}));
 const HostScroll=React.forwardRef((props,ref)=>{scrollerRenders++;return h(ScrollView,{...props,ref});});
 const view=mount({categories:groups,assets:[{...assets[0],category:'0'}],filterScrollComponent:HostScroll});
 reads=0;scrollerRenders=0;
 for(const query of ['z','zz','zzz'])act(()=>view.findByType(TextInput).props.onChangeText(query));
 expect([reads,scrollerRenders]).toEqual([0,0]);
});

test('filters a burst of large-catalog edits once and submits the current native text',()=>{
 jest.useFakeTimers();
 try{
  const {TextInput}=require('react-native');
  let reads=0;
  const markets=Array.from({length:1000},(_,i)=>({...assets[0],id:String(i),name:'Market '+i,get category(){reads++;return 'crypto';}}));
  const choose=jest.fn(),changed=jest.fn();
  const view=mount({assets:markets,defaultQuery:'absent',enterChoosesFirst:true,onSelect:choose,onQueryChange:changed});
  const input=()=>view.findByType(TextInput).props;
  reads=0;
  for(const query of ['9','99','999']){act(()=>input().onChangeText(query));act(()=>jest.advanceTimersByTime(40));}
  expect(input().value).toBe('999');expect(changed.mock.calls.flat()).toEqual(['9','99','999']);expect(reads).toBe(0);
  act(()=>jest.advanceTimersByTime(110));expect(reads).toBe(1000);expect(has(view,'assets-999')).toBe(true);
  act(()=>input().onChangeText('888'));act(()=>input().onSubmitEditing());expect(choose.mock.calls[0][0]).toBe(markets[888]);expect(reads).toBe(2000);
  act(()=>jest.advanceTimersByTime(200));expect(reads).toBe(2000);
 }finally{jest.useRealTimers();}
});

test('updates only the two markets whose selection changed',()=>{
 const reads=new Set();
 const markets=Array.from({length:50},(_,i)=>({...assets[0],id:String(i),get name(){reads.add(i);return 'Market '+i;}}));
 const onSelect=jest.fn();
 const tree=selectedId=>h(HIGProvider,{reducedMotion:true},h(AssetsBlock,{testID:'assets',assets:markets,categories,onSelect,selectedId}));
 act(()=>{root=render(tree('0'));});
 reads.clear();
 act(()=>root.update(tree('1')));
 expect([...reads]).toEqual([0,1]);
 expect(host(root.root,'assets-0').props.accessibilityState.selected).toBe(false);
 expect(host(root.root,'assets-1').props.accessibilityState.selected).toBe(true);
});

test('keeps a large inline market picker in the parent vertical scroll view',()=>{
 const {FlatList}=require('react-native');
 const markets=Array.from({length:51},(_,i)=>({...assets[0],id:String(i),name:'Market '+i}));
 act(()=>{root=render(h(HIGProvider,{},h(NativeScrollView,{},h(AssetsBlock,{assets:markets,categories,onSelect:()=>{},testID:'markets'}))));});
 expect(root.root.findAllByType(FlatList)).toHaveLength(0);
 expect(has(root.root,'markets-50')).toBe(true);
});

test('indexes category boundaries without reading every market ID on mount',()=>{
 const {VirtualizedList}=require('react-native');
 const touched=new Set();
 const markets=Array.from({length:1000},(_,i)=>({...assets[0],category:i<500?'crypto':'stocks',get id(){touched.add(i);return String(i);}}));
 const tree=mount({assets:markets});
 expect(touched.size).toBeLessThan(30);
 const {data,getItem,getItemCount}=tree.findByType(VirtualizedList).props;
 expect(getItemCount(data)).toBe(1003);
 expect(getItem(data,0).kind).toBe('controls');
 expect(getItem(data,1).category).toBe(categories[0]);
 expect(getItem(data,501).asset).toBe(markets[499]);
 expect(getItem(data,502).category).toBe(categories[2]);
 expect(getItem(data,503).asset).toBe(markets[500]);
 expect(getItem(data,1002).asset).toBe(markets[999]);
});
