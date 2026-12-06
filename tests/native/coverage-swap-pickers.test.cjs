/** Coverage tests for swap, picker, assets, and account native modules. */
jest.mock('react-native-gesture-handler',()=>{
 const chain=()=>{const gesture={};for(const name of ['activeOffsetY','failOffsetX','onStart','onChange','onEnd','onFinalize','simultaneousWithExternalGesture'])gesture[name]=()=>gesture;return gesture;};
 return {Gesture:{Pan:chain,Native:chain},GestureDetector:({children})=>children};
});

const React=require('react');
const {create:render,act}=require('react-test-renderer');
const RN=require('react-native');
const {Image,ScrollView,StyleSheet,Text,View}=RN;
const {nativeSrgb:colors}=require('@bloxwap/hig/tokens');
const {HIGProvider,useFills}=require('../../packages/hig/native/src/provider');
const {AccountBlock,accountRows,accountSectionRows,accountSectionTotal}=require('../../packages/hig/native/src/account-block');
const {AssetBalanceRow}=require('../../packages/hig/native/src/asset-balance-row');
const {AssetsBlock,filterAssets}=require('../../packages/hig/native/src/assets-block');
const {PickerFlatList}=require('../../packages/hig/native/src/picker-flat-list');
const {FromPickerBlock,ToPickerBlock}=require('../../packages/hig/native/src/pickers');
const {SwapAmountCard,SwapPill}=require('../../packages/hig/native/src/swap-amount-card');
const {SwapBlock}=require('../../packages/hig/native/src/swap-block');
const {SmallChevron,SwapCapsule,SwapHeader,SwapKeypad,SwapNumberText,TokenArt,TokenIcon}=require('../../packages/hig/native/src/swap-parts');
const shared=require('../../packages/hig/native/src/swap-shared');
const {SwapSheet}=require('../../packages/hig/native/src/swap-sheet');
const {SwapSettings}=require('../../packages/hig/native/src/swap-views');
const {GestureSheetHost}=require('../../packages/hig/native/src/gesture-sheet');
const {IconButton}=require('../../packages/hig/native/src/button');
const {NumberFlow}=require('../../packages/hig/native/src/animated-number');
const {SegmentedControl}=require('../../packages/hig/native/src/radio-group');
const {SearchInput}=require('../../packages/hig/native/src/field');

const h=React.createElement;
const event={stopPropagation(){},isDefaultPrevented:()=>false,preventDefault(){}};

const eth={id:'1-eth',symbol:'ETH',name:'Ether',chain:'Ethereum',chainId:1,balance:0.5,price:2000};
const usdc={id:'1-usdc',symbol:'USDC',name:'USD Coin',chain:'Ethereum',chainId:1,balance:100,price:1};
const baseUsdc={id:'8453-usdc',symbol:'USDC',name:'USD Coin',chain:'Base',chainId:8453,price:1};
const baseEth={id:'8453-eth',symbol:'ETH',name:'Ether',chain:'Base',chainId:8453,price:2000};
const tokens=[eth,usdc,baseUsdc,baseEth];

let root;
function mount(element,provider={}){
 if(root)act(()=>root.unmount());
 act(()=>{root=render(h(HIGProvider,{reducedMotion:true,...provider},element));});
 return root.root;
}
function update(element,provider={}){
 act(()=>{root.update(h(HIGProvider,{reducedMotion:true,...provider},element));});
 return root.root;
}
const all=(tree,id)=>tree.findAll(n=>n.props.testID===id&&typeof n.type!=='string');
const node=(tree,id)=>{const hits=all(tree,id);if(!hits.length)throw new Error(`No ${id}`);return hits[0];};
const pressable=(tree,id)=>{const hits=tree.findAll(n=>n.props.testID===id&&typeof n.props.style==='function');if(!hits.length)throw new Error(`No pressable ${id}`);return hits[0];};
const host=(tree,id)=>tree.findAll(n=>n.props.testID===id&&typeof n.type==='string')[0];
const has=(tree,id)=>tree.findAll(n=>n.props.testID===id).length>0;
const flat=(target,state={pressed:false})=>StyleSheet.flatten(typeof target.props.style==='function'?target.props.style(state):target.props.style)??{};
const press=(tree,id)=>act(()=>{node(tree,id).props.onPress(event);});
const texts=tree=>tree.findAll(n=>n.type==='Text').map(n=>[].concat(n.props.children).filter(c=>typeof c==='string').join('')).filter(Boolean);
function readFills(){
 let captured;
 function Probe(){captured=useFills();return null;}
 mount(h(Probe));
 return captured;
}

afterEach(()=>{
 if(root)act(()=>root.unmount());
 root=undefined;
 jest.useRealTimers();
 jest.restoreAllMocks();
});

describe('account-block coverage',()=>{
 const a={id:'a',name:'Alpha',symbol:'AAA',value:10};
 const b={id:'b',name:'Beta',symbol:'BBB',value:10};
 const c={id:'usdc',name:'USD Coin',symbol:'USDC',balance:5,price:1};

 it('falls back to localeCompare when Intl.Collator is absent and resets when restored',()=>{
  const origCollator=Intl.Collator;
  try{
   Intl.Collator=undefined;
   const result=accountRows([b,a,c]);
   expect(result.rest.map(item=>item.id)).toEqual(['a','b']);
  }finally{
   Intl.Collator=origCollator;
   // Re-prime the cached collator with the real constructor.
   accountRows([b,a,c]);
  }
 });

 it('returns null when asset or section totals overflow finite numbers',()=>{
  const hugeA={id:'h1',name:'Huge 1',symbol:'HG1',value:1e308};
  const hugeB={id:'h2',name:'Huge 2',symbol:'HG2',value:1e308};
  expect(accountSectionTotal({id:'ov',title:'Overflow',assets:[hugeA,hugeB]})).toBeNull();

  const tree=mount(h(AccountBlock,{
   sections:[
    {id:'s1',title:'S1',total:1e308,assets:[a]},
    {id:'s2',title:'S2',total:1e308,assets:[b]},
   ],
  }));
  const balanceFlow=tree.findAll(n=>n.props.testID==='account-balance'&&n.type===NumberFlow)[0];
  expect(balanceFlow.props.value).toBeNull();
 });

 it('uses default pinnedSymbol and options in accountSectionRows',()=>{
  const rows=accountSectionRows([a,c,b]);
  expect(rows.pinned).toBe(c);
  expect(rows.rest.map(item=>item.id)).toEqual(['a','b']);
 });

 it('ignores a stale section selection callback after that section is removed',()=>{
  const onAssetSelect=jest.fn();
  const s1={id:'s1',title:'First',assets:[a]};
  const s2={id:'s2',title:'Second',assets:[b]};
  const tree=mount(h(AccountBlock,{sections:[s1],onAssetSelect}));
  const staleSelect=tree.findAllByType(AssetBalanceRow)[0].props.onSelect;
  update(h(AccountBlock,{sections:[s2],onAssetSelect}));
  act(()=>{staleSelect();});
  expect(onAssetSelect).not.toHaveBeenCalled();
 });

 it('rotates the back chevron for RTL direction',()=>{
  const onBack=jest.fn();
  const tree=mount(h(AccountBlock,{assets:[a],onBack}),{direction:'rtl'});
  const backBtn=node(tree,'account-back');
  const rotated=backBtn.findAll(n=>n.type==='View'&&Array.isArray(n.props.style?.transform))[0];
  expect(rotated.props.style.transform).toEqual([{rotate:'-90deg'}]);
 });
});

describe('asset-balance-row coverage',()=>{
 it('handles split trailingInteractive layouts with and without onSelect and testID',()=>{
  // Non-split when trailing is null or false even if trailingInteractive is true.
  let tree=mount(h(AssetBalanceRow,{name:'Solana',symbol:'SOL',value:10,trailingInteractive:true,trailing:null,testID:'r'}));
  expect(has(tree,'r-main')).toBe(false);
  tree=mount(h(AssetBalanceRow,{name:'Solana',symbol:'SOL',value:10,trailingInteractive:true,trailing:false,testID:'r'}));
  expect(has(tree,'r-main')).toBe(false);

  // Split with onSelect + testID, exercising onPressIn/onPressOut held state.
  const onSelect=jest.fn();
  tree=mount(h(AssetBalanceRow,{name:'Solana',symbol:'SOL',value:10,trailingInteractive:true,trailing:h(Text,null,'Copy'),trailingLabel:'Copy address',onSelect,selected:true,testID:'r'}));
  const mainBtn=node(tree,'r-main');
  expect(mainBtn.props.accessibilityLabel).toBe('Solana, SOL, $10.00');
  expect(has(tree,'r-trailing')).toBe(true);
  expect(has(tree,'r-check')).toBe(true);
  expect(flat(host(tree,'r')).backgroundColor).toBe(colors.surface);
  act(()=>{mainBtn.props.onPressIn();});
  expect(flat(host(tree,'r')).backgroundColor).toBe(colors.nested);
  act(()=>{mainBtn.props.onPressOut();});
  expect(flat(host(tree,'r')).backgroundColor).toBe(colors.surface);
  act(()=>{mainBtn.props.onPress();});
  expect(onSelect).toHaveBeenCalledTimes(1);

  // Split with onSelect and no testID.
  tree=mount(h(AssetBalanceRow,{name:'Solana',symbol:'SOL',value:10,trailingInteractive:true,trailing:h(Text,null,'Copy'),onSelect}));
  expect(tree.findAll(n=>n.props.accessibilityRole==='button'&&typeof n.props.onPress==='function')).toHaveLength(1);

  // Split without onSelect, with and without testID.
  tree=mount(h(AssetBalanceRow,{name:'Solana',symbol:'SOL',value:10,trailingInteractive:true,trailing:h(Text,null,'Copy'),testID:'r'}));
  expect(host(tree,'r-main').props.accessible).toBe(true);
  expect(host(tree,'r-main').props.accessibilityLabel).toBe('Solana, SOL, $10.00');
  tree=mount(h(AssetBalanceRow,{name:'Solana',symbol:'SOL',value:10,trailingInteractive:true,trailing:h(Text,null,'Copy')}));
  expect(tree.findAll(n=>n.props.accessibilityRole==='button')).toHaveLength(0);
 });

 it('covers pressed/disabled backgrounds, tag without amounts, muted units headline, and omitted testIDs',()=>{
  // Pressed enabled vs disabled on non-split Pressable.
  let tree=mount(h(AssetBalanceRow,{name:'Solana',symbol:'SOL',value:10,onSelect:jest.fn(),testID:'r'}));
  expect(flat(pressable(tree,'r'),{pressed:true}).backgroundColor).toBe(colors.nested);
  tree=mount(h(AssetBalanceRow,{name:'Solana',symbol:'SOL',value:10,onSelect:jest.fn(),disabled:true,testID:'r'}));
  expect(flat(pressable(tree,'r'),{pressed:true}).backgroundColor).toBe(colors.surface);

  // amounts=false with tag renders tag without any NumberFlow.
  tree=mount(h(AssetBalanceRow,{name:'Solana',symbol:'SOL',amounts:false,tag:'Perp',testID:'r'}));
  expect(tree.findAllByType(NumberFlow)).toHaveLength(0);
  expect(host(tree,'r-tag').props.children).toBe('Perp');

  // headline='units' with disabled=true and no testID.
  tree=mount(h(AssetBalanceRow,{name:'Solana',symbol:'SOL',balance:2.5,headline:'units',disabled:true}));
  const unitFlow=tree.findAllByType(NumberFlow)[0];
  expect(unitFlow.props.tone).toBe('muted');
  expect(unitFlow.props.testID).toBeUndefined();

  // Value, balance, tag, trailing, selected without testID.
  tree=mount(h(AssetBalanceRow,{name:'Solana',symbol:'SOL',value:10,balance:2.5,tag:'Spot',trailing:h(Text,null,'Tag'),selected:true}));
  expect(tree.findAllByType(NumberFlow).every(f=>f.props.testID===undefined)).toBe(true);
 });
});

describe('assets-block coverage',()=>{
 const cats=[{id:'crypto',label:'Crypto'},{id:'stocks',label:'Stocks'}];
 const makeAssets=count=>Array.from({length:count},(_,i)=>({
  id:`a-${i}`,name:`Asset ${i}`,symbol:`A${i}`,category:'crypto',signal:i===0?'down':undefined,
 }));

 it('filterAssets returns empty array for empty or unmatched categories',()=>{
  const items=[{id:'btc',name:'Bitcoin',symbol:'BTC',category:'crypto'}];
  expect(filterAssets(items,[])).toEqual([]);
  expect(filterAssets(items,cats,{category:'missing'})).toEqual([]);
 });

 it('covers useHostState no-op, down signal, string icon, trailing without testID, and hidden category filter',()=>{
  const onViewChange=jest.fn();
  const asset={
   id:'btc',name:'Bitcoin',symbol:'BTC',category:'crypto',
   signal:'down',icon:'https://example.com/btc.png',trailing:h(Text,null,'+$10'),
  };
  const tree=mount(h(AssetsBlock,{
   assets:[asset],categories:cats,categoryFilter:false,onSelect:jest.fn(),onViewChange,
  }));
  // Down signal + image icon + trailing without testID.
  expect(tree.findAllByType(Image)[0].props.source).toEqual({uri:'https://example.com/btc.png'});
  expect(texts(tree)).toContain('+$10');
  // Category filter hidden (categoryOptions=[], categoryControl=null).
  expect(tree.findAll(n=>n.props.accessibilityRole==='radiogroup'&&n.props.accessibilityLabel==='Market categories')).toHaveLength(0);
  // useHostState no-op when selecting already-active view ('all').
  const seg=tree.findByType(SegmentedControl);
  act(()=>{seg.props.onValueChange('all');});
  expect(onViewChange).not.toHaveBeenCalled();
  // editQuery early return when query unchanged.
  const input=tree.findByType(SearchInput);
  act(()=>{input.props.onChangeText('');});
 });

 it('initializes paused OpeningClock when an opening is added later while paused',()=>{
  let now=1000;
  const clock=()=>now;
  const item={id:'aapl',name:'Apple',symbol:'AAPL',category:'stocks'};
  mount(h(AssetsBlock,{assets:[item],categories:[{id:'stocks',label:'Stocks'}],paused:true,now:clock,onSelect:jest.fn(),testID:'ab'}));
  expect(has(root.root,'ab-countdown-stocks')).toBe(false);
  update(h(AssetsBlock,{assets:[item],categories:[{id:'stocks',label:'Stocks',opensAt:now+60000}],paused:true,now:clock,onSelect:jest.fn(),testID:'ab'}));
  expect(has(root.root,'ab-countdown-stocks')).toBe(true);
 });

 it('covers windowed MarketList fallback headerTestID, pending cancellation when !waiting, and stale debounce timer',()=>{
  jest.useFakeTimers();
  const many=makeAssets(55);
  const onSelect=jest.fn();
  const tree=mount(h(AssetsBlock,{
   assets:many,categories:cats,stickyHeader:true,enterChoosesFirst:true,onSelect,
  }));
  // No testID -> uses 'assets-sticky-header'.
  expect(has(tree,'assets-sticky-header')).toBe(true);

  // Type query on >50 list, then switch view before 150ms -> !waiting clears pending.
  const search=()=>tree.findByType(SearchInput);
  act(()=>{search().props.onChangeText('Asset 1');});
  act(()=>{tree.findByType(SegmentedControl).props.onValueChange('positions');});
  act(()=>{tree.findByType(SegmentedControl).props.onValueChange('all');});

  // Type new query, then flush via onSubmitEditing AND advance timer in the same act so timer sees current !== pending.
  act(()=>{search().props.onChangeText('Asset 2');});
  act(()=>{
   search().props.onSubmitEditing();
   jest.advanceTimersByTime(150);
  });
  expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({id:'a-2'}));
 });
});

describe('picker-flat-list coverage',()=>{
 it('creates a fallback scroll context when ScrollView.Context is undefined',()=>{
  const origContext=ScrollView.Context;
  try{
   ScrollView.Context=undefined;
   jest.isolateModules(()=>{
    const isoReact=require('react');
    const isoRenderer=require('react-test-renderer');
    const isoRN=require('react-native');
    isoRN.ScrollView.Context=undefined;
    const {usePickerWindow}=require('../../packages/hig/native/src/picker-flat-list');
    let result;
    function Probe(){result=usePickerWindow(60,false,false);return null;}
    let isoRoot;
    isoRenderer.act(()=>{isoRoot=isoRenderer.create(isoReact.createElement(Probe));});
    expect(result).toBe(false);
    isoRenderer.act(()=>{isoRoot.unmount();});
   });
  }finally{
   ScrollView.Context=origContext;
  }
 });

 it('supports default FlatList, null header, custom scrollComponent, and onLayout viewport updates',()=>{
  const CustomScroll=React.forwardRef((props,ref)=>h(ScrollView,{...props,ref,testID:'custom-scroll'}));
  const tree=mount(h(PickerFlatList,{
   data:[{id:'1'}],
   keyExtractor:item=>item.id,
   renderItem:({item})=>h(Text,null,item.id),
   header:null,
   headerTestID:'hdr',
   inset:16,
   direction:'ltr',
   rowHeight:60,
   scrollComponent:CustomScroll,
   testID:'pfl',
  }));
  expect(has(tree,'custom-scroll')).toBe(true);
  const fl=tree.findByType(RN.FlatList);
  expect(fl.props.ListHeaderComponent).toBeNull();
  act(()=>{fl.props.onLayout({nativeEvent:{layout:{height:480}}});});
  expect(tree.findByType(RN.FlatList).props.initialNumToRender).toBe(Math.ceil(480/60)+4);
 });
});

describe('pickers coverage',()=>{
 const manyTokens=Array.from({length:55},(_,i)=>({
  id:`1-t${i}`,symbol:`T${i}`,name:i===0?'Ether':`Token ${i}`,chain:'Ethereum',chainId:1,
  chainIcon:i===0?'https://example.com/eth-chain.png':undefined,
 }));

 it('covers chainIcon derivation, pressed row style, fontScale fallback, submit editing, and connected wallet without address',()=>{
  const fills=readFills();
  jest.spyOn(RN,'useWindowDimensions').mockReturnValue({width:390,height:844,scale:3,fontScale:0});
  const onSubmitEditing=jest.fn();
  const onSelect=jest.fn();
  const withChainIcon=[{...eth,chainIcon:'https://example.com/eth.png'},baseUsdc];
  const tree=mount(h(FromPickerBlock,{
   tokens:withChainIcon,
   wallet:{connected:true},
   onSelect,
   searchInputProps:{onSubmitEditing},
  }));
  // Connected wallet with no address renders empty text safely.
  expect(has(tree,'picker-wallet')).toBe(true);
  // Pressed token row uses fills.well.
  const row=pressable(tree,'swap-token-1-eth');
  expect(flat(row,{pressed:true}).backgroundColor).toBe(fills.well);
  // editQuery no-op when unchanged.
  const search=tree.findByType(SearchInput);
  act(()=>{search.props.onChangeText('');});
  // onSubmitEditing forwards event when provided.
  act(()=>{search.props.onSubmitEditing(event);});
  expect(onSubmitEditing).toHaveBeenCalledWith(event);

  // onSubmitEditing without searchInputProps.onSubmitEditing.
  const tree2=mount(h(ToPickerBlock,{tokens:withChainIcon,onSelect}));
  act(()=>{tree2.findByType(SearchInput).props.onSubmitEditing(event);});
 });

 it('covers pending search cancellation when catalog shrinks, matching pending row selection, and stale chain fallback',()=>{
  jest.useFakeTimers();
  const onSelect=jest.fn();
  const tree=mount(h(FromPickerBlock,{tokens:[...manyTokens,baseUsdc],onSelect}));
  const search=()=>tree.findByType(SearchInput);

  // Select Base chain, then drop Base from tokens so options.find(...)?.chainId ?? null falls back to null.
  const baseRadio=tree.findAll(n=>n.props.accessibilityRole==='radio'&&n.props.accessibilityLabel==='Base'&&typeof n.props.onPress==='function')[0];
  act(()=>{baseRadio.props.onPress(event);});
  update(h(FromPickerBlock,{tokens:manyTokens,onSelect}));

  // Type query matching Ether on >50 tokens, then select Ether while pending -> selectVisible matches and calls onSelect.
  act(()=>{search().props.onChangeText('Ether');});
  press(tree,'swap-token-1-t0');
  expect(onSelect).toHaveBeenCalledWith(manyTokens[0]);

  // Type query on >50 tokens, then shrink tokens <= 50 before 150ms -> !waiting clears previousQuery.
  act(()=>{search().props.onChangeText('Token 1');});
  update(h(FromPickerBlock,{tokens:[eth,usdc],onSelect}));
  expect(tree.findAll(n=>n.props.testID==='swap-list-from')[0].props.data).toHaveLength(0);
 });
});

describe('swap-amount-card coverage',()=>{
 it('renders SwapPill with text, number, and node children across pressed, disabled, and hitSlop states',()=>{
  const fills=readFills();
  const onPress=jest.fn();
  let tree=mount(h(SwapPill,{onPress,testID:'pill'},'Max'));
  const pill=pressable(tree,'pill');
  expect(pill.props.hitSlop).toEqual({top:6,bottom:6});
  expect(flat(pill,{pressed:false})).toMatchObject({backgroundColor:fills.well,opacity:1});
  expect(flat(pill,{pressed:true})).toMatchObject({backgroundColor:fills.raised,opacity:1});
  expect(texts(tree)).toEqual(['Max']);
  act(()=>{pill.props.onPress();});
  expect(onPress).toHaveBeenCalledTimes(1);

  tree=mount(h(SwapPill,{disabled:true,hitSlop:{top:2,bottom:2},testID:'pill'},42));
  const dis=pressable(tree,'pill');
  expect(dis.props.hitSlop).toEqual({top:2,bottom:2});
  expect(flat(dis,{pressed:true})).toMatchObject({backgroundColor:fills.well,opacity:0.5});
  expect(tree.findAll(n=>n.type==='Text')[0].props.children).toBe(42);

  tree=mount(h(SwapPill,{testID:'pill'},h(View,{testID:'custom-child'})));
  expect(has(tree,'custom-child')).toBe(true);
 });

 it('renders SwapAmountCard across default, optional, and full slot combinations',()=>{
  // Defaults only (no onSelect, chainIcon, context, actions, meta, conversion).
  let tree=mount(h(SwapAmountCard,{name:'Ether',symbol:'ETH',value:1.5,amountLabel:'From amount'}));
  expect(has(tree,'swap-amount-card')).toBe(true);
  expect(has(tree,'swap-amount-card-select')).toBe(false);
  expect(has(tree,'swap-amount-card-context')).toBe(false);
  expect(has(tree,'swap-amount-card-actions')).toBe(false);
  expect(has(tree,'swap-amount-card-meta')).toBe(false);
  expect(has(tree,'swap-amount-card-conversion')).toBe(false);
  expect(node(tree,'swap-amount-card-amount').props.accessibilityValue.text).toBe('1.5');

  // Full props: prefix, suffix, trailingDot, fractionDigits, chainIcon, onSelect, string context, actions + string meta, conversion.
  const onSelect=jest.fn();
  tree=mount(h(SwapAmountCard,{
   testID:'card',name:'Ether',symbol:'ETH',icon:'https://example.com/eth.png',chainIcon:'https://example.com/chain.png',
   context:'Ethereum',actions:h(SwapPill,null,'Max'),meta:'0.5 ETH',
   value:12,amountLabel:'From amount',prefix:'$',suffix:' USD',fractionDigits:2,trailingDot:true,maximumFractionDigits:4,
   conversion:h(SwapPill,null,'0.006 ETH'),onSelect,selectLabel:'Select token',
  }));
  expect(has(tree,'card-select')).toBe(true);
  expect(has(tree,'card-context')).toBe(true);
  expect(has(tree,'card-actions')).toBe(true);
  expect(has(tree,'card-meta')).toBe(true);
  expect(has(tree,'card-conversion')).toBe(true);
  expect(node(tree,'card-amount').props.accessibilityValue.text).toBe('$12.00. USD');
  act(()=>{node(tree,'card-select').props.onPress();});
  expect(onSelect).toHaveBeenCalledTimes(1);

  // Number context, actions only (meta=false), conversion=false.
  tree=mount(h(SwapAmountCard,{
   testID:'card',name:'Ether',symbol:'ETH',value:0,amountLabel:'Amount',
   context:123,actions:h(SwapPill,null,'Max'),meta:false,conversion:false,
  }));
  expect(host(tree,'card-context').props.children).toBe(123);
  expect(has(tree,'card-actions')).toBe(true);
  expect(has(tree,'card-meta')).toBe(false);
  expect(has(tree,'card-conversion')).toBe(false);

  // Element context, meta only (actions=null), element meta.
  tree=mount(h(SwapAmountCard,{
   testID:'card',name:'Ether',symbol:'ETH',value:0,amountLabel:'Amount',
   context:h(View,{testID:'ctx-el'}),actions:null,meta:h(View,{testID:'meta-el'}),
  }));
  expect(has(tree,'ctx-el')).toBe(true);
  expect(has(tree,'card-actions')).toBe(false);
  expect(has(tree,'meta-el')).toBe(true);
 });
});

describe('swap-parts coverage',()=>{
 it('covers TokenArt image/empty, TokenIcon chain badge, SwapCapsule defaults/pressed, SwapKeypad pressed, SwapHeader no back, SmallChevron RTL, and SwapNumberText parts',()=>{
  const fills=readFills();
  // TokenArt with URL and with neither uri nor symbol.
  let tree=mount(h(TokenArt,{uri:'https://example.com/tok.png',size:28}));
  expect(tree.findAllByType(Image)[0].props.source).toEqual({uri:'https://example.com/tok.png'});
  tree=mount(h(TokenArt,{size:28}));
  expect(tree.findAllByType(Text)).toHaveLength(0);

  // TokenIcon with chainIcon.
  tree=mount(h(TokenIcon,{token:{...eth,chainIcon:'https://example.com/chain.png'}}));
  expect(tree.findAllByType(Image)).toHaveLength(1);

  // SwapCapsule with default disabled and pressed style.
  tree=mount(h(SwapCapsule,{onPress:jest.fn(),testID:'cap'},h(Text,null,'Max')));
  expect(pressable(tree,'cap').props.disabled).toBe(false);
  expect(flat(pressable(tree,'cap'),{pressed:true}).backgroundColor).toBe(fills.raised);

  // SwapKeypad key pressed style.
  tree=mount(h(SwapKeypad,{onKey:jest.fn(),label:'Keypad',deleteLabel:'Delete'}));
  expect(flat(pressable(tree,'swap-key-1'),{pressed:true}).backgroundColor).toBe(colors.nested);

  // SwapHeader without onBack.
  tree=mount(h(SwapHeader,{title:'Swap'}));
  expect(has(tree,'swap-back')).toBe(false);
  expect(flat(host(tree,'swap-header')).paddingStart).toBe(4);

  // SmallChevron trailing in RTL.
  tree=mount(h(SmallChevron,{color:'#fff',trailing:true}),{direction:'rtl'});
  const chev=tree.findAll(n=>Array.isArray(n.props.style?.transform))[0];
  expect(chev.props.style.transform).toEqual([{rotate:'90deg'}]);

  // SwapNumberText with empty parts[0] and non-empty parts[1].
  tree=mount(h(SwapNumberText,{template:amt=>`${amt} fee`,text:'$1.00',value:1,testID:'snt'}));
  expect(host(tree,'snt').props.accessibilityLabel).toBe('$1.00 fee');
  expect(texts(tree)).toContain(' fee');
 });
});

describe('swap-shared coverage',()=>{
 it('covers non-finite trimNumber, zero-price unitsToEntry, invalid keypad key, zero-price testAmount, and short address',()=>{
  expect(shared.trimNumber(NaN)).toBe('0');
  expect(shared.trimNumber(Infinity)).toBe('0');
  expect(shared.unitsToEntry(5,'usd',0)).toBe('0');
  expect(shared.applyAmountKey('12','x','usd')).toBe('12');
  expect(shared.testAmount({id:'x',symbol:'X',name:'X',chain:'Eth',chainId:1,balance:50})).toBe(0.5);
  expect(shared.shortAddress('0x1234')).toBe('0x1234');
 });
});

describe('swap-sheet coverage',()=>{
 const findSheet=tree=>tree.findAll(n=>typeof n.props.onHardwareBackPress==='function'&&typeof n.props.onOpenChange==='function')[0];
 const layoutHost=tree=>act(()=>{
  const hostView=tree.findAll(n=>typeof n.type==='string'&&n.props.pointerEvents==='box-none'&&typeof n.props.onLayout==='function')[0];
  hostView.props.onLayout({nativeEvent:{layout:{height:800}}});
 });
 it('handles closed initial render, controlled view, dismiss from main, and hardware back from pushed view',()=>{
  const onOpenChange=jest.fn();
  const onViewChange=jest.fn();

  // Closed on mount -> useEffect calls show('main') while view==='main' (early return).
  mount(h(GestureSheetHost,null,h(SwapSheet,{open:false,onOpenChange,title:'Swap',tokens,onSubmit:jest.fn()})));

  // Controlled view -> show() skips keepView and notifies onViewChange.
  let tree=mount(h(GestureSheetHost,null,h(SwapSheet,{open:true,onOpenChange,view:'main',onViewChange,title:'Swap',tokens,onSubmit:jest.fn()})));
  layoutHost(tree);
  const sheet=findSheet(tree);
  // Dismiss from main forwards onOpenChange(false); opening forwards onOpenChange(true).
  act(()=>{sheet.props.onOpenChange(false);});
  expect(onOpenChange).toHaveBeenCalledWith(false);
  act(()=>{sheet.props.onOpenChange(true);});
  expect(onOpenChange).toHaveBeenCalledWith(true);

  // Trigger controlled show('from') via SwapBlock's onViewChange.
  act(()=>{tree.findByType(SwapBlock).props.onViewChange('from');});
  expect(onViewChange).toHaveBeenCalledWith('from');

  // Uncontrolled pushed view -> onHardwareBackPress pops without closing sheet.
  onOpenChange.mockClear();
  tree=mount(h(GestureSheetHost,null,h(SwapSheet,{open:true,onOpenChange,title:'Swap',tokens,onSubmit:jest.fn()})));
  layoutHost(tree);
  act(()=>{tree.findByType(SwapBlock).props.onViewChange('from');});
  act(()=>{findSheet(tree).props.onHardwareBackPress();});
  expect(onOpenChange).not.toHaveBeenCalled();
  expect(tree.findByType(SwapBlock).props.view).toBe('main');
 });
});

describe('swap-views coverage',()=>{
 it('covers quoteLoading fee text, pressed setting row, omitted slippage row, custom slippage value, and null fee item fallback',()=>{
  const fills=readFills();
  let tree=mount(h(SwapSettings,{
   view:'settings',onViewChange:jest.fn(),onBack:jest.fn(),
   denomination:'usd',slippage:0.005,quoteLoading:true,
  }));
  expect(has(tree,'swap-setting-slippage')).toBe(false);
  const feesBtn=pressable(tree,'swap-setting-fees');
  expect(feesBtn.props.accessibilityLabel).toBe('Fees: …');
  expect(flat(feesBtn,{pressed:true}).backgroundColor).toBe(fills.raised);

  // Custom non-preset slippage in slippage view.
  tree=mount(h(SwapSettings,{
   view:'slippage',onViewChange:jest.fn(),onBack:jest.fn(),
   denomination:'usd',slippage:0.02,onSlippageChange:jest.fn(),
  }));
  expect(tree.findByType(SegmentedControl).props.value).toBe('');

  // Null fee breakdown item in fees view exercises non-total fallback branch.
  tree=mount(h(SwapSettings,{
   view:'fees',onViewChange:jest.fn(),onBack:jest.fn(),
   denomination:'usd',slippage:0.005,fee:null,fees:[{label:'Gas',usd:null}],
  }));
  expect(texts(tree)).toEqual(expect.arrayContaining(['Gas','—']));
 });
});

describe('swap-block coverage',()=>{
 it('clamps initial and updated amounts with limitToBalance and handles missing price or decimals',()=>{
  const onAmountChange=jest.fn();
  // Clamping with explicit decimals on initial render and on updated amount prop.
  let tree=mount(h(SwapBlock,{
   tokens,defaultFrom:{...eth,balance:0.5,decimals:6},defaultTo:usdc,
   limitToBalance:true,amount:'0.1',onAmountChange,onSubmit:jest.fn(),
  }));
  update(h(SwapBlock,{
   tokens,defaultFrom:{...eth,balance:0.5,decimals:6},defaultTo:usdc,
   limitToBalance:true,amount:'10',onAmountChange,onSubmit:jest.fn(),
  }));
  expect(onAmountChange).toHaveBeenLastCalledWith('0.5');

  // Clamping with undefined decimals (falls back to 100).
  tree=mount(h(SwapBlock,{
   tokens,defaultFrom:{...eth,balance:0.5,decimals:undefined},defaultTo:usdc,
   limitToBalance:true,amount:'10',onSubmit:jest.fn(),
  }));
  expect(node(tree,'swap-amount-from').props.accessibilityValue.text).toBe('$1000');

  // Initial amount with no From token (from?.price ?? 0).
  tree=mount(h(SwapBlock,{tokens,amount:'5',onSubmit:jest.fn()}));
  expect(node(tree,'swap-amount-from').props.accessibilityValue.text).toBe('$0');
 });

 it('covers over() edge cases, typed() cap guard, zero-decimal dot entry, and zero-price same-asset quote',()=>{
  // Zero-price same asset hits sameAsset ? usd : 0.
  const zeroToken={id:'1-zero',symbol:'ZRO',name:'Zero',chain:'Ethereum',chainId:1,balance:10,price:0};
  let tree=mount(h(SwapBlock,{tokens:[zeroToken],defaultFrom:zeroToken,defaultTo:zeroToken,onSubmit:jest.fn()}));
  expect(node(tree,'swap-amount-to').props.accessibilityValue.text).toBe('$0');

  // limitToBalance with negative balance and infinite balance.
  tree=mount(h(SwapBlock,{tokens,defaultFrom:{...eth,balance:-1},defaultTo:usdc,limitToBalance:true,onSubmit:jest.fn()}));
  press(tree,'swap-key-1');
  expect(node(tree,'swap-amount-from').props.accessibilityValue.text).toBe('$0');

  tree=mount(h(SwapBlock,{tokens,defaultFrom:{...eth,balance:Infinity},defaultTo:usdc,limitToBalance:true,onSubmit:jest.fn()}));
  press(tree,'swap-key-1');
  expect(node(tree,'swap-amount-from').props.accessibilityValue.text).toBe('$0');

  // limitToBalance in USD mode with explicit decimals and undefined decimals.
  tree=mount(h(SwapBlock,{tokens,defaultFrom:{...eth,balance:0.5,decimals:6},defaultTo:usdc,limitToBalance:true,onSubmit:jest.fn()}));
  press(tree,'swap-key-5');
  expect(node(tree,'swap-amount-from').props.accessibilityValue.text).toBe('$5');

  tree=mount(h(SwapBlock,{tokens,defaultFrom:{...eth,balance:0.5,decimals:undefined},defaultTo:usdc,limitToBalance:true,onSubmit:jest.fn()}));
  press(tree,'swap-key-5');
  expect(node(tree,'swap-amount-from').props.accessibilityValue.text).toBe('$5');

  // typed() over(normalized) guard when balance shrinks below entered amount and user presses back.
  tree=mount(h(SwapBlock,{
   tokens,from:{...eth,balance:100},to:usdc,denomination:'token',limitToBalance:true,onSubmit:jest.fn(),
  }));
  press(tree,'swap-key-5');press(tree,'swap-key-0');
  expect(node(tree,'swap-amount-from').props.accessibilityValue.text).toBe('50');
  update(h(SwapBlock,{
   tokens,from:{...eth,balance:1},to:usdc,denomination:'token',limitToBalance:true,onSubmit:jest.fn(),
  }));
  press(tree,'swap-key-back');
  expect(node(tree,'swap-amount-from').props.accessibilityValue.text).toBe('50');

  // Zero-decimal token mode pressing '.' drops trailing fraction via places>0 ? ... : whole.
  tree=mount(h(SwapBlock,{
   tokens,defaultFrom:{...eth,decimals:0},defaultTo:usdc,denomination:'token',onSubmit:jest.fn(),
  }));
  press(tree,'swap-key-.');
  expect(node(tree,'swap-amount-from').props.accessibilityValue.text).toBe('0');
 });

 it('enforces submitting guards across main, destination, reset, settings, and pushed pickers',()=>{
  const onFromChange=jest.fn(),onToChange=jest.fn(),onReceivingChange=jest.fn();
  const onRecipientChange=jest.fn(),onSlippageChange=jest.fn(),onDenominationChange=jest.fn();
  const onDestinationPress=jest.fn(),onReset=jest.fn();

  // Main view with destination + submitting: destination press & reset blocked, pressed styles covered.
  let tree=mount(h(SwapBlock,{
   tokens,defaultFrom:eth,destination:{title:'Vault',onPress:onDestinationPress},
   submitting:true,onReset,onSubmit:jest.fn(),
  }));
  expect(flat(node(tree,'swap-destination'),{pressed:true}).opacity).toBe(0.85);
  act(()=>{node(tree,'swap-destination').props.onPress();});
  expect(onDestinationPress).not.toHaveBeenCalled();
  const resetIconBtn=tree.findAll(n=>n.type===IconButton&&n.props.testID==='swap-reset')[0];
  act(()=>{resetIconBtn.props.onPress();});
  expect(onReset).not.toHaveBeenCalled();

  // Flip button pressed style on main view.
  tree=mount(h(SwapBlock,{tokens,defaultFrom:eth,defaultTo:usdc,onSubmit:jest.fn()}));
  expect(flat(node(tree,'swap-flip'),{pressed:true}).opacity).toBe(0.85);

  // Settings view: show(sameView) early return + changeDenomination while submitting.
  const onViewChange=jest.fn();
  tree=mount(h(SwapBlock,{
   tokens,view:'settings',onViewChange,submitting:true,onDenominationChange,onSubmit:jest.fn(),
  }));
  act(()=>{tree.findByType(SwapSettings).props.onViewChange('settings');});
  expect(onViewChange).not.toHaveBeenCalled();
  act(()=>{tree.findByType(SegmentedControl).props.onValueChange('token');});
  expect(onDenominationChange).not.toHaveBeenCalled();

  // From picker while submitting.
  tree=mount(h(SwapBlock,{
   tokens,view:'from',submitting:true,wallet:{connected:false},
   onConnect:jest.fn(),onDisconnect:jest.fn(),
   receive:{address:'0x1234567890abcdef'},
   onFromChange,onReceivingChange,onSubmit:jest.fn(),
  }));
  expect(has(tree,'picker-connect')).toBe(false);
  press(tree,'swap-token-1-eth');
  expect(onFromChange).not.toHaveBeenCalled();
  act(()=>{node(tree,'picker-generate').props.onCheckedChange(true);});
  expect(onReceivingChange).not.toHaveBeenCalled();

  // To picker while submitting.
  tree=mount(h(SwapBlock,{
   tokens,view:'to',submitting:true,
   onToChange,onRecipientChange,onScanRecipient:jest.fn(),onSubmit:jest.fn(),
  }));
  expect(has(tree,'picker-scan')).toBe(false);
  press(tree,'swap-token-1-usdc');
  expect(onToChange).not.toHaveBeenCalled();
  const addrInput=tree.findAll(n=>n.props.testID==='picker-address'&&n.props.onChangeText)[0];
  act(()=>{addrInput.props.onChangeText('0xabc');});
  expect(onRecipientChange).not.toHaveBeenCalled();

  // Slippage view while submitting.
  tree=mount(h(SwapBlock,{
   tokens,view:'slippage',submitting:true,onSlippageChange,onSubmit:jest.fn(),
  }));
  act(()=>{tree.findByType(SegmentedControl).props.onValueChange('0.01');});
  expect(onSlippageChange).not.toHaveBeenCalled();
 });

 it('covers receive view variants, copyAddress error/stale/missing-handler guards, and reset while receiving',async ()=>{
  // Non-ethereum address, no qr, no onCopy, token denomination (hits showReceive && receive in formattedEntry).
  let tree=mount(h(SwapBlock,{
   tokens,defaultFrom:eth,denomination:'token',
   receive:{address:'7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU'},
   receiving:true,onReceivingChange:jest.fn(),onSubmit:jest.fn(),
  }));
  const receiveNode=host(tree,'swap-receive');
  expect(receiveNode.props.accessible).toBe(true);
  expect(receiveNode.props.onPress).toBeUndefined();

  // Reset while receiving clears receiving state.
  const onReceivingChange=jest.fn();
  tree=mount(h(SwapBlock,{
   tokens,defaultFrom:eth,receive:{address:'0x1234567890abcdef'},
   receiving:true,onReceivingChange,onSubmit:jest.fn(),
  }));
  press(tree,'swap-reset');
  expect(onReceivingChange).toHaveBeenCalledWith(false);

  // Copy with rejected promise + pressed style.
  const rejectCopy=jest.fn(()=>Promise.reject(new Error('denied')));
  tree=mount(h(SwapBlock,{
   tokens,receive:{address:'0x1234567890abcdef1234567890abcdef12345678',onCopy:rejectCopy},
   receiving:true,onSubmit:jest.fn(),
  }));
  expect(flat(node(tree,'swap-receive'),{pressed:true}).opacity).toBe(0.8);
  await act(async ()=>{
   node(tree,'swap-receive').props.onPress(event);
   await Promise.resolve();
   await Promise.resolve();
  });
  expect(rejectCopy).toHaveBeenCalledTimes(1);

  // Stale copy resolving after address changes does not show notice.
  let resolveCopy;
  const pendingCopy=jest.fn(()=>new Promise(res=>{resolveCopy=res;}));
  tree=mount(h(SwapBlock,{
   tokens,receive:{address:'0x1111111111111111111111111111111111111111',onCopy:pendingCopy},
   receiving:true,onSubmit:jest.fn(),
  }));
  await act(async ()=>{
   node(tree,'swap-receive').props.onPress(event);
   await Promise.resolve();
  });
  update(h(SwapBlock,{
   tokens,receive:{address:'0x2222222222222222222222222222222222222222',onCopy:pendingCopy},
   receiving:true,onSubmit:jest.fn(),
  }));
  await act(async ()=>{
   resolveCopy();
   await Promise.resolve();
   await Promise.resolve();
  });
  expect(texts(tree)).not.toContain('Address copied');

  // Guard when receive.onCopy is cleared before press.
  const mutableReceive={address:'0x1234567890abcdef1234567890abcdef12345678',onCopy:jest.fn()};
  tree=mount(h(SwapBlock,{tokens,receive:mutableReceive,receiving:true,onSubmit:jest.fn()}));
  mutableReceive.onCopy=undefined;
  press(tree,'swap-receive');
 });

 it('covers chains prop, chainIcon, wallet header, token-to-usd mode switches, slippage fallback to settings, and missing balances',()=>{
  // Explicit chains prop.
  let tree=mount(h(SwapBlock,{
   tokens,chains:[{chainId:1,name:'Ethereum'}],defaultFrom:baseUsdc,defaultTo:usdc,onSubmit:jest.fn(),
  }));
  // baseUsdc has no balance -> covers (token.balance ?? 0) > 0 false in header.
  expect(has(tree,'swap-max')).toBe(false);
  // Pressing swap-slippage without onSlippageChange opens 'settings'.
  press(tree,'swap-slippage');
  expect(has(tree,'swap-view-settings')).toBe(true);

  // Derived chains with string chainIcon, wallet address in header, and token -> usd denomination switches.
  const ethWithChainIcon={...eth,chainIcon:'https://example.com/eth-chain.png'};
  tree=mount(h(SwapBlock,{
   tokens:[ethWithChainIcon,usdc],
   defaultFrom:ethWithChainIcon,defaultTo:usdc,
   wallet:{connected:true,address:'0x71C7656EC7ab88b098defB751B7401B5f6d8976F'},
   denomination:'token',onSubmit:jest.fn(),
  }));
  expect(texts(tree)).toContain('0x71C7…976F');
  press(tree,'swap-mode-from');
  expect(node(tree,'swap-amount-from').props.accessibilityValue.text).toBe('$0');
  press(tree,'swap-mode-to');
  expect(node(tree,'swap-amount-to').props.accessibilityValue.text).toBe('$0');

  // Account row with undefined balance + defensive balance ?? 0 fallback on Max press.
  const acctNoBal={...eth,caption:'Main account',balance:undefined};
  tree=mount(h(SwapBlock,{tokens:[acctNoBal,usdc],defaultFrom:acctNoBal,defaultTo:usdc,onSubmit:jest.fn()}));
  expect(has(tree,'swap-max')).toBe(false);

  const mutableAcct={...eth,caption:'Main account',balance:2};
  tree=mount(h(SwapBlock,{tokens:[mutableAcct,usdc],defaultFrom:mutableAcct,defaultTo:usdc,onSubmit:jest.fn()}));
  mutableAcct.balance=undefined;
  press(tree,'swap-max');
  expect(node(tree,'swap-amount-from').props.accessibilityValue.text).toBe('$0');

  const mutableTok={...eth,balance:2};
  tree=mount(h(SwapBlock,{tokens:[mutableTok,usdc],defaultFrom:mutableTok,defaultTo:usdc,onSubmit:jest.fn()}));
  mutableTok.balance=undefined;
  press(tree,'swap-max');
  expect(node(tree,'swap-amount-from').props.accessibilityValue.text).toBe('$0');
 });
});
