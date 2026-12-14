const React=require('react');
const {create,act}=require('react-test-renderer');
const {FlatList,Linking,Pressable,Text:RNText,TextInput,View}=require('react-native');
const {HIGProvider}=require('../../packages/hig/native/src/provider');
const {Button}=require('../../packages/hig/native/src/button');
const {Checkbox}=require('../../packages/hig/native/src/checkbox');
const {ListRow}=require('../../packages/hig/native/src/list-group');
const {SegmentedControl}=require('../../packages/hig/native/src/radio-group');
const {ClaimRewardBlock}=require('../../packages/hig/native/src/claim-reward-block');
const {ConfirmBlock}=require('../../packages/hig/native/src/confirm-block');
const {DepositBlock}=require('../../packages/hig/native/src/deposit-block');
const {LanguageBlock}=require('../../packages/hig/native/src/language-block');
const {LiveActivityBlock}=require('../../packages/hig/native/src/live-activity-block');
const {LiveStreamBlock}=require('../../packages/hig/native/src/live-stream-block');
const {LiveStreamChatBlock}=require('../../packages/hig/native/src/live-stream-chat-block');
const {LiveStreamFeedBlock}=require('../../packages/hig/native/src/live-stream-feed-block');
const {LoginBlock}=require('../../packages/hig/native/src/login-block');
const {ManagePositionBlock,PositionSummaryRow}=require('../../packages/hig/native/src/manage-position-block');
const {MarketRow}=require('../../packages/hig/native/src/market-row');
const {PositionBlock,PositionBlockHeader}=require('../../packages/hig/native/src/position-block');
const {PositionsBlock}=require('../../packages/hig/native/src/positions-block');
const {PresetPickerBlock}=require('../../packages/hig/native/src/preset-picker-block');
const {ProfileBlock}=require('../../packages/hig/native/src/profile-block');
const {ReferralCodeBlock}=require('../../packages/hig/native/src/referral-code-block');
const {RewardBlock}=require('../../packages/hig/native/src/reward-block');
const {SignalsBlock}=require('../../packages/hig/native/src/signals-block');
const {SoundHapticsBlock}=require('../../packages/hig/native/src/sound-haptics-block');
const {TargetBlock}=require('../../packages/hig/native/src/target-block');
const {TokenActionBlock}=require('../../packages/hig/native/src/token-action-block');
const {TradeEntry}=require('../../packages/hig/native/src/trade-entry');
const {TradeHistoryDetailBlock}=require('../../packages/hig/native/src/trade-history-detail-block');
const {TradeHistoryListBlock}=require('../../packages/hig/native/src/trade-history-list-block');
const {referralCopiedMs}=require('@bloxwap/hig/contracts/referral');

const h=React.createElement;
let root;
function mount(element,provider={reducedMotion:true}){
 if(root)act(()=>root.unmount());
 act(()=>{root=create(h(HIGProvider,provider,element));});
 return root.root;
}
function update(element,provider={reducedMotion:true}){
 act(()=>{root.update(h(HIGProvider,provider,element));});
 return root.root;
}
const pressablesWithStyle=(view,testID)=>view.findAll(n=>n.props.testID===testID&&typeof n.props.style==='function');
const flush=()=>act(async()=>{await Promise.resolve();await Promise.resolve();});

afterEach(()=>{
 if(root)act(()=>root.unmount());
 root=undefined;
 jest.restoreAllMocks();
 jest.useRealTimers();
});

describe('ClaimRewardBlock coverage',()=>{
 it('handles omitted details and attestation without links',()=>{
  const view=mount(h(ClaimRewardBlock,{
   amount:10,symbol:'USDC',walletAddress:'0x1111111111111111111111111111111111111111',chain:'HyperEVM',
   labels:{title:'Claim',claim:'Claim',cancel:'Cancel',wallet:'Wallet',chain:'Chain'},
   attestation:{label:'I agree',checked:false,onCheckedChange:jest.fn()},
   onClaim:jest.fn(),onCancel:jest.fn(),
  }));
  expect(view.findAll(n=>n.props.testID==='claim-reward-attestation').length).toBeGreaterThan(0);
 });
});

describe('ConfirmBlock coverage',()=>{
 it('covers omitted symbol/network warning fallback, numeric/element detail values without valueLabel, and children without points',()=>{
  const view=mount(h(ConfirmBlock,{
   amount:2.5,address:'0x1111111111111111111111111111111111111111',
   details:[{label:'Count',value:42},{label:'Node',value:h(RNText,null,'Custom')}],
   onConfirm:jest.fn(),
  },h(RNText,null,'Body only')));
  expect(view.findAll(n=>n.props.testID==='confirm-symbol')).toHaveLength(0);
  expect(view.findAll(n=>n.props.testID==='confirm-detail-0').length).toBeGreaterThan(0);
  expect(view.findAll(n=>n.props.testID==='confirm-detail-1').length).toBeGreaterThan(0);
 });
});

describe('DepositBlock coverage',()=>{
 it('orders qr first, renders custom/qr/svg/missing icons, description, and handles selection',()=>{
  const onSelect=jest.fn();
  const methods=[
   {id:'apple-pay',label:'Apple Pay',description:'Instant'},
   {id:'qr',label:'QR Code',description:'Scan address'},
   {id:'custom',label:'Custom',description:'With artwork',icon:h(View,{testID:'custom-art'})},
   {id:'unknown-method',label:'Other',description:'No icon',disabled:true},
  ];
  const view=mount(h(DepositBlock,{title:'Deposit Funds',description:'Choose a funding method',methods,onSelect,onBack:jest.fn(),headingId:'dep-title'}));
  const rows=view.findAllByType(ListRow);
  expect(rows.map(r=>r.props.label)).toEqual(['QR Code','Apple Pay','Custom','Other']);
  act(()=>rows[0].props.onSelect());
  expect(onSelect).toHaveBeenCalledWith(methods[1]);

  const view2=mount(h(DepositBlock,{methods:[methods[0]],onSelect}));
  expect(view2.findAllByType(ListRow)).toHaveLength(1);
 });
});

describe('LanguageBlock coverage',()=>{
 const langs=[{code:'en',name:'English',description:'English'},{code:'fr',name:'Français',description:'French'}];
 it('covers pressed style, RTL back without testID, description without testID, sticky non-windowed, and windowed empty search',()=>{
  const view=mount(h(LanguageBlock,{languages:langs,onSelect:jest.fn(),onBack:jest.fn(),description:'Pick one'}),{direction:'rtl',reducedMotion:true});
  const radio=view.findAll(n=>n.props.accessibilityRole==='radio'&&typeof n.props.style==='function')[0];
  expect(radio.props.style({pressed:true}).backgroundColor).toBeTruthy();

  const stickyNoId=mount(h(LanguageBlock,{languages:langs,onSelect:jest.fn(),stickyHeader:true}));
  expect(stickyNoId.findAll(n=>n.props.testID==='language-sticky-header').length).toBeGreaterThan(0);
  const stickyWithId=mount(h(LanguageBlock,{languages:langs,onSelect:jest.fn(),stickyHeader:true,testID:'lang'}));
  expect(stickyWithId.findAll(n=>n.props.testID==='lang-sticky-header').length).toBeGreaterThan(0);

  const windowed=mount(h(LanguageBlock,{languages:langs,onSelect:jest.fn(),listComponent:FlatList,testID:'lang'}));
  act(()=>windowed.findByType(TextInput).props.onChangeText('zzzzzz'));
  expect(windowed.findAll(n=>n.props.testID==='lang-empty').length).toBeGreaterThan(0);
 });
});

describe('LiveActivityBlock coverage',()=>{
 it('covers default mode, display-p3, mono font, no title, zero progress arc, and empty minimal mode',()=>{
  const view=mount(h(LiveActivityBlock,{
   testID:'la',label:'Live',
   positions:[{id:'p0',symbol:'BTC',side:'long',leverage:5,trend:'up',progress:0}],
  }),{colorSpace:'display-p3',monoFontFamily:'Menlo',reducedMotion:true});
  expect(view.findAll(n=>n.props.testID==='la-item-p0').length).toBeGreaterThan(0);

  const emptyMin=mount(h(LiveActivityBlock,{testID:'la-min',mode:'minimal',label:'Empty',positions:[]}));
  expect(emptyMin.findAll(n=>n.props.testID==='la-min').length).toBeGreaterThan(0);
 });
});

describe('LiveStreamBlock coverage',()=>{
 const baseProps=({chat:chatOverrides,...rest}={})=>({
  title:'Live',description:'Stream live to viewers',
  streaming:{title:'Streaming',endpointLabel:'URL',keyLabel:'Key'},
  chat:{status:'signedOut',onConnect:jest.fn(),labels:{title:'Chat',connect:'Connect',disconnect:'Sign out',note:'Note',status:s=>s},...chatOverrides},
  appAudioLabel:'App audio',microphoneLabel:'Microphone',chatFeedLabel:'Chat feed',
  saveLabel:'Save',playLabel:'Play',onPlay:jest.fn(),...rest,
 });
 it('covers description, appAudio/chatFeed toggles, busy connect guard, and rejecting disconnect',async()=>{
  const onSettingsChange=jest.fn();
  const view=mount(h(LiveStreamBlock,{...baseProps(),onSettingsChange}));
  const rows=view.findAllByType(ListRow);
  act(()=>rows.find(r=>r.props.label==='App audio').props.onCheckedChange(false));
  act(()=>rows.find(r=>r.props.label==='Chat feed').props.onCheckedChange(false));
  expect(onSettingsChange).toHaveBeenCalledTimes(2);

  const onConnect=jest.fn();
  const busyView=mount(h(LiveStreamBlock,baseProps({chat:{status:'connecting',onConnect}})));
  act(()=>busyView.findAllByType(ListRow).find(r=>r.props.label==='Chat').props.onSelect());
  const connectBtn=busyView.findAllByType(Button).find(b=>b.props.children==='Connect');
  act(()=>connectBtn.props.onPress());
  expect(onConnect).not.toHaveBeenCalled();

  const onDisconnect=jest.fn(()=>Promise.reject(new Error('fail')));
  const discView=mount(h(LiveStreamBlock,baseProps({chat:{status:'connected',onDisconnect}})));
  act(()=>discView.findAllByType(ListRow).find(r=>r.props.label==='Chat').props.onSelect());
  const signOutBtn=discView.findAllByType(Button).find(b=>b.props.children==='Sign out');
  act(()=>signOutBtn.props.onPress());
  await flush();
  expect(onDisconnect).toHaveBeenCalledTimes(1);
 });
});

describe('LiveStreamChatBlock coverage',()=>{
 it('tracks drag-based follow state and scrolls to end on layout/content changes only when following',()=>{
  const messages=[{id:'1',platform:'twitch',username:'alice',text:'hi'}];
  const view=mount(h(LiveStreamChatBlock,{title:'Chat',messages,emptyLabel:'Empty'}));
  const list=view.findByType(FlatList);
  act(()=>list.props.onLayout({nativeEvent:{layout:{height:200}}}));
  act(()=>list.props.onContentSizeChange(0,1000));
  act(()=>list.props.onScroll({nativeEvent:{contentSize:{height:1000},contentOffset:{y:800},layoutMeasurement:{height:200}}}));
  act(()=>list.props.onScrollBeginDrag());
  act(()=>list.props.onContentSizeChange(0,1000));
  act(()=>list.props.onScrollEndDrag({nativeEvent:{contentSize:{height:1000},contentOffset:{y:0},layoutMeasurement:{height:200}}}));
  act(()=>list.props.onMomentumScrollEnd({nativeEvent:{contentSize:{height:1000},contentOffset:{y:790},layoutMeasurement:{height:200}}}));
  act(()=>list.props.onContentSizeChange(0,1000));
  expect(list.props.data).toBe(messages);
 });
});

describe('LiveStreamFeedBlock coverage',()=>{
 it('covers reduced motion path and row onLayout measurement with positive and zero heights',()=>{
  const messages=[{id:'m1',platform:'twitch',username:'bob',text:'hello'}];
  const view=mount(h(LiveStreamFeedBlock,{label:'Feed',messages}),{reducedMotion:true});
  const measured=view.findAll(n=>typeof n.props.onLayout==='function');
  expect(measured.length).toBeGreaterThan(0);
  act(()=>measured[0].props.onLayout({nativeEvent:{layout:{height:48}}}));
  act(()=>measured[0].props.onLayout({nativeEvent:{layout:{height:0}}}));
 });
});

describe('LoginBlock coverage',()=>{
 it('covers lastUsed badge/accessibilityLabel and analytics info dialog trigger',()=>{
  const view=mount(h(LoginBlock,{
   onLogin:jest.fn(),onClose:jest.fn(),lastUsed:'google',
   analyticsEnabled:false,onAnalyticsChange:jest.fn(),testID:'login',
  }));
  const infoBtn=view.findAllByType(Button).find(b=>b.props.testID==='login-analytics-info');
  act(()=>infoBtn.props.onPress());
  expect(infoBtn).toBeTruthy();
 });
});

describe('ManagePositionBlock coverage',()=>{
 const labels={title:'Manage',margin:'Margin',notional:'Notional',liquidation:'Liq',toLiquidation:p=>`${p} to liq`,mark:'Mark',entry:'Entry',long:'Long',short:'Short'};
 it('covers unknown summary figures, pressed row style, RTL disclosure/back, and stickyHeader',()=>{
  const view=mount(h(ManagePositionBlock,{
   labels,side:'long',entry:100,mark:110,liquidation:80,margin:10,notional:100,actions:[],
   onBack:jest.fn(),stickyHeader:true,
   position:{name:'Bitcoin',size:null,pnl:null,pnlPercent:null,onSelect:jest.fn()},
  }),{direction:'rtl',reducedMotion:true});
  const row=pressablesWithStyle(view,'manage-position-row')[0];
  expect(row.props.style({pressed:true}).backgroundColor).toBeTruthy();

  const summary=mount(h(PositionSummaryRow,{
   position:{name:'Bitcoin',onSelect:jest.fn()},side:'long',labels,disclosure:true,
  }),{direction:'rtl',reducedMotion:true});
  expect(summary.findAll(n=>n.props.testID==='manage-position-row').length).toBeGreaterThan(0);
 });
});

describe('MarketRow coverage',()=>{
 it('covers all action, presentation, detail, figures, trailing, selected, disabled, and active variants',()=>{
  const onSelect=jest.fn();
  const v1=mount(h(MarketRow,{
   symbol:'BTC',name:'Bitcoin',price:65000,change:2.5,volume:h(RNText,null,'1.2B'),
   favorite:h(View,{testID:'fav'}),icon:h(View,{testID:'ico'}),detail:'40x max',
   trailing:h(RNText,null,'+$10'),selected:true,disabled:false,active:true,onSelect,testID:'m1',
  }));
  expect(v1.findAll(n=>n.props.testID==='m1-check').length).toBeGreaterThan(0);

  const v2=mount(h(MarketRow,{
   symbol:'ETH',name:'Ethereum',detail:20,trailing:h(RNText,null,'T'),
   selected:false,disabled:true,active:false,onSelect,
  }));
  expect(v2.findAllByType(Button).length).toBeGreaterThan(0);

  const v3=mount(h(MarketRow,{
   symbol:'SOL',name:'Solana',price:150,detail:h(View,null),trailing:false,
   selected:true,onSelect,
  }));
  expect(v3.findAllByType(Button).length).toBeGreaterThan(0);

  const v4=mount(h(MarketRow,{
   symbol:'HYPE',name:'Hyperliquid',change:-1.5,selected:true,disabled:true,onSelect,testID:'m4',
  }));
  expect(v4.findAll(n=>n.props.testID==='m4-select').length).toBeGreaterThan(0);

  const p1=mount(h(MarketRow,{mode:'presentation',symbol:'BTC',name:'Bitcoin',identity:h(RNText,null,'Custom ID'),selected:true,disabled:false,testID:'p1'}));
  expect(p1.findAll(n=>n.props.testID==='p1'&&typeof n.type==='string')[0].props.accessibilityState).toEqual({selected:true});

  const p2=mount(h(MarketRow,{mode:'presentation',symbol:'BTC',name:'Bitcoin',detail:'Perp',selected:false,disabled:true,testID:'p2'}));
  expect(p2.findAll(n=>n.props.testID==='p2'&&typeof n.type==='string')[0].props.accessibilityState).toEqual({disabled:true});

  const p3=mount(h(MarketRow,{mode:'presentation',symbol:'BTC',name:'Bitcoin',selected:false,disabled:false,testID:'p3'}));
  expect(p3.findAll(n=>n.props.testID==='p3'&&typeof n.type==='string')[0].props.accessibilityState).toBeUndefined();
 });
});

describe('PositionBlock coverage',()=>{
 it('covers PositionBlockHeader scrolled states, switch row disabled/figure/empty value, untoned struck detail, and stickyHeader',()=>{
  mount(h(PositionBlockHeader,{title:'Pos',scrolled:true,stickyHeaderBackground:'#111111'}));
  mount(h(PositionBlockHeader,{title:'Pos',scrolled:false}));

  const view=mount(h(PositionBlock,{
   title:'Position',stickyHeader:true,
   details:[{id:'fee',label:'Fee',value:'$1.00',struck:'Waived'}],
   groups:[[
    {id:'s1',label:'Auto',checked:false,disabled:true,value:{value:42},onCheckedChange:jest.fn()},
    {id:'s2',label:'Plain',checked:true,onCheckedChange:jest.fn()},
   ]],
  }));
  expect(view.findAll(n=>n.props.testID==='position-sticky-header').length).toBeGreaterThan(0);
 });
});

describe('PositionsBlock coverage',()=>{
 const labels={title:'Positions',all:'All',wins:'Wins',losses:'Losses',long:'Long',short:'Short',empty:'No positions',closeAll:n=>`Close ${n}`};
 it('covers wins filter and empty state',()=>{
  const positions=[
   {id:'1',name:'BTC',side:'long',pnl:12},
   {id:'2',name:'ETH',side:'short',pnl:-5},
  ];
  const view=mount(h(PositionsBlock,{labels,positions,onSelect:jest.fn(),onCloseAll:jest.fn()}));
  act(()=>view.findByType(SegmentedControl).props.onValueChange('wins'));
  expect(view.findAll(n=>n.props.testID==='manage-position-row'&&typeof n.type==='string')).toHaveLength(1);

  const empty=mount(h(PositionsBlock,{labels,positions:[],onSelect:jest.fn(),onCloseAll:jest.fn()}));
  expect(JSON.stringify(root.toJSON())).toContain('No positions');
 });
});

describe('PresetPickerBlock coverage',()=>{
 it('covers RTL chevron, empty presets, destructive selected/unselected custom pressed styles, and adjustable fallback ranges',()=>{
  const onPresetChange=jest.fn();
  const v1=mount(h(PresetPickerBlock,{
   title:'Size',value:50,presets:[],selected:null,onPresetChange,intent:'destructive',
   custom:{label:'Custom',value:'$50',onSelect:jest.fn()},onSubmit:jest.fn(),submitLabel:'Set',
  }),{direction:'rtl',reducedMotion:true});
  const c1=pressablesWithStyle(v1,'preset-picker-custom')[0];
  expect(c1.props.style({pressed:true}).opacity).toBe(0.9);

  const v2=mount(h(PresetPickerBlock,{
   title:'Size',value:10,presets:[{value:10,label:'10'}],selected:null,onPresetChange,
   custom:{label:'Custom',onSelect:jest.fn()},
   adjustable:{incrementLabel:'Inc',decrementLabel:'Dec'},
   onSubmit:jest.fn(),submitLabel:'Set',
  }));
  const c2=pressablesWithStyle(v2,'preset-picker-custom')[0];
  expect(c2.props.style({pressed:true}).backgroundColor).toBeTruthy();
  const adj=v2.findAll(n=>n.props.testID==='preset-picker-adjustable')[0];
  act(()=>adj.props.onAccessibilityAction({nativeEvent:{actionName:'decrement'}}));
  expect(onPresetChange).toHaveBeenCalledWith(10);

  const v3=mount(h(PresetPickerBlock,{
   title:'Mode',value:1,presets:[{value:'a',label:'A'}],selected:'a',onPresetChange,
   adjustable:{incrementLabel:'Inc',decrementLabel:'Dec',min:1,max:10},
   onSubmit:jest.fn(),submitLabel:'Set',
  }));
  expect(v3.findAll(n=>n.props.testID==='preset-picker-adjustable')[0].props.accessibilityValue).toEqual({min:1,max:10,text:'A'});
 });
});

describe('ProfileBlock coverage',()=>{
 it('covers RoundButton/avatar/edit pressed styles, switch row leading, stickyHeader, and empty sections',()=>{
  const view=mount(h(ProfileBlock,{
   name:'Alice',onShowAddress:jest.fn(),onClose:jest.fn(),onAvatarPress:jest.fn(),onEditName:jest.fn(),
   stickyHeader:true,
   sections:[{id:'s1',rows:[{id:'sw',label:'Mode',leading:h(View,{testID:'sw-lead'}),checked:true,onCheckedChange:jest.fn()}]}],
  }));
  expect(pressablesWithStyle(view,'profile-address')[0].props.style({pressed:true}).backgroundColor).toBeTruthy();
  expect(pressablesWithStyle(view,'profile-avatar-button')[0].props.style({pressed:true}).opacity).toBe(0.85);
  expect(pressablesWithStyle(view,'profile-edit')[0].props.style({pressed:true}).opacity).toBe(0.6);

  const empty=mount(h(ProfileBlock,{name:'Bob',sections:[]}));
  expect(empty.findAll(n=>n.props.testID==='profile-sections')).toHaveLength(0);
 });
});

describe('ReferralCodeBlock coverage',()=>{
 const labels={
  title:'Referral',volume:'Volume',goal:g=>`of ${g}`,remaining:r=>`${r} left`,
  progressNote:'Keep trading',unlocked:'Unlocked',unlockedNote:'Pick carefully',
  field:'Code',set:'Set',confirmTitle:c=>`Set ${c}`,oneTime:'Once',confirmWarning:'Permanent',
  acknowledge:'I agree',confirm:'Confirm',cancel:'Cancel',yourCode:'Your code',
  shareNote:'Share this',copy:'Copy',copied:'Copied',share:'Share',
 };
 const rewardLabels={title:'Rewards',claim:'Claim',minimum:m=>`Min ${m}`,note:'Paid weekly'};

 it('covers null volume, notes, input submit, cancel, reject onSetCode, copy timer & reject, and rewards edge cases',async()=>{
  mount(h(ReferralCodeBlock,{volume:null,goal:1000,labels,onSetCode:jest.fn()}));

  const rejectSet=jest.fn(()=>Promise.reject(new Error('taken')));
  const createView=mount(h(ReferralCodeBlock,{volume:2000,goal:1000,labels,error:'Invalid',onSetCode:rejectSet}));
  const input=()=>createView.findByProps({testID:'referral-code-input'});
  act(()=>input().props.onSubmitEditing());
  expect(createView.findAll(n=>n.props.testID==='referral-code-confirm')).toHaveLength(0);

  act(()=>input().props.onChangeText('blox'));
  act(()=>input().props.onSubmitEditing());
  expect(createView.findAll(n=>n.props.testID==='referral-code-confirm').length).toBeGreaterThan(0);

  act(()=>createView.findByProps({testID:'referral-code-cancel'}).props.onPress());
  expect(createView.findAll(n=>n.props.testID==='referral-code-create').length).toBeGreaterThan(0);

  act(()=>createView.findByProps({testID:'referral-code-set'}).props.onPress());
  act(()=>createView.findByType(Checkbox).props.onCheckedChange(true));
  act(()=>createView.findByProps({testID:'referral-code-confirm-button'}).props.onPress());
  await flush();
  expect(rejectSet).toHaveBeenCalledWith('BLOX');

  jest.useFakeTimers();
  const onCopy=jest.fn(()=>Promise.resolve());
  const shareView=mount(h(ReferralCodeBlock,{
   volume:2000,goal:1000,code:'BLOX',labels,onSetCode:jest.fn(),onCopy,
   rewards:{balance:null,onClaim:jest.fn(),error:'Try again',labels:rewardLabels},
  }));
  const copyBtn=()=>shareView.findAllByType(Button).find(b=>b.props.testID==='referral-code-copy');
  expect(copyBtn().props.children).toBe('Copy');
  act(()=>copyBtn().props.onPress());
  await flush();
  expect(copyBtn().props.children).toBe('Copied');
  act(()=>jest.advanceTimersByTime(referralCopiedMs));
  expect(copyBtn().props.children).toBe('Copy');

  // Start timer again and unmount before it fires to cover effect cleanup.
  act(()=>copyBtn().props.onPress());
  await flush();
  act(()=>root.unmount());
  root=undefined;
  jest.useRealTimers();

  const rejectCopy=jest.fn(()=>Promise.reject(new Error('no clipboard')));
  const rejectClaim=jest.fn(()=>Promise.reject(new Error('rpc error')));
  const share2=mount(h(ReferralCodeBlock,{
   volume:2000,goal:1000,code:'BLOX',labels,onSetCode:jest.fn(),onCopy:rejectCopy,
   rewards:{balance:50,onClaim:rejectClaim,labels:rewardLabels},
  }));
  act(()=>share2.findAllByType(Button).find(b=>b.props.testID==='referral-code-copy').props.onPress());
  act(()=>share2.findAllByType(Button).find(b=>b.props.testID==='referral-code-claim').props.onPress());
  await flush();
  expect(rejectCopy).toHaveBeenCalledTimes(1);
  expect(rejectClaim).toHaveBeenCalledTimes(1);
 });
});

describe('RewardBlock coverage',()=>{
 it('covers RTL rules/action, pressed rules, host figure without caption, drawing without streak, avatar URL, rejecting href, noop action, pagination without label, caption without goal/amount, and single-entry windowed list',async()=>{
  jest.spyOn(Linking,'openURL').mockRejectedValue(new Error('cannot open'));
  const entries=[
   {id:'e1',rank:1,name:'Alice',avatar:'https://example.com/a.png',score:100,action:{label:'Open',href:'https://example.com'}},
   {id:'e2',rank:2,name:'Bob',score:50,action:{label:'Noop'}},
  ];
  const view=mount(h(RewardBlock,{
   title:'Rewards',
   promo:{
    eyebrow:'Season 1',
    rules:{label:'Rules',onSelect:jest.fn()},
    figure:h(RNText,null,'$1,000'),
    drawing:{at:Date.now()+60000,label:'Ends in',endedLabel:'Ended'},
    action:{label:'Draws',onSelect:jest.fn()},
   },
   entries,
   pagination:{previous:{label:'Prev',onSelect:jest.fn()},next:{label:'Next',onSelect:jest.fn()}},
  }),{direction:'rtl',reducedMotion:true});
  expect(pressablesWithStyle(view,'reward-rules')[0].props.style({pressed:true}).opacity).toBe(0.6);
  const row1=view.findAll(n=>n.props.testID==='reward-row-e1'&&typeof n.props.onPress==='function')[0];
  const row2=view.findAll(n=>n.props.testID==='reward-row-e2'&&typeof n.props.onPress==='function')[0];
  act(()=>row1.props.onPress());
  act(()=>row2.props.onPress());
  await flush();

  // Caption function with undefined goal.
  mount(h(RewardBlock,{title:'Rewards',promo:{eyebrow:'S2',caption:g=>`of ${g}`}}));
  // String caption with undefined amount and no figure.
  mount(h(RewardBlock,{title:'Rewards',promo:{eyebrow:'S3',caption:'Top prize'}}));
  // Windowed with single entry (onlyStanding).
  const single=mount(h(RewardBlock,{title:'Rewards',listComponent:FlatList,entries:[entries[0]]}));
  expect(single.findAll(n=>n.props.testID==='reward-row-e1').length).toBeGreaterThan(0);
 });
});

describe('SignalsBlock coverage',()=>{
 it('covers stickyHeader and error without hint',()=>{
  const view=mount(h(SignalsBlock,{
   title:'Signals',stickyHeader:true,
   groups:[{id:'g1',title:'Trend',items:[{id:'i1',label:'Alerts',checked:false,error:'Denied',onCheckedChange:jest.fn()}]}],
  }));
  expect(view.findAll(n=>n.props.testID==='signals-sticky-header').length).toBeGreaterThan(0);
  expect(view.findAll(n=>n.props.testID==='signals-g1-i1-error').length).toBeGreaterThan(0);
 });
});

describe('SoundHapticsBlock coverage',()=>{
 it('covers level-only input, action spacing with choices/level, choices fallback label, RTL chevron, meter without volume, and stickyHeader',()=>{
  const view=mount(h(SoundHapticsBlock,{
   title:'Sound',stickyHeader:true,
   sections:[
    {id:'lvl',label:'Level Only',checked:true,onCheckedChange:jest.fn(),level:0.5,action:{label:'Test',onSelect:jest.fn()}},
    {id:'mic',label:'Mic',checked:true,onCheckedChange:jest.fn(),level:0.4,choices:{label:'Input device',options:[{value:'a',label:'Auto'}],value:'a',onValueChange:jest.fn()},action:{label:'Settings',onSelect:jest.fn()}},
   ],
  }),{direction:'rtl',reducedMotion:true});
  expect(view.findAll(n=>n.props.testID==='sound-sticky-header').length).toBeGreaterThan(0);
  expect(view.findAll(n=>n.props.testID==='sound-lvl-input').length).toBeGreaterThan(0);
  expect(view.findAll(n=>n.props.testID==='sound-mic-disclosure').length).toBeGreaterThan(0);
 });
});

describe('TargetBlock coverage',()=>{
 const labels={title:'Target',submit:'Set',entry:'Entry',trigger:'Trigger',unit:'Unit',units:{dollar:'$',price:'Price',percent:'%'},custom:'Custom',info:'How it works'};
 it('covers unknown entry fallback, RTL back/chevrons, orderType-only/position-only headers, custom pressed states, stickyHeader, and sticky popover',()=>{
  const v1=mount(h(TargetBlock,{
   kind:'stop-loss',labels,entry:NaN,trigger:90,unit:'price',value:90,
   orderType:'Stop-market',note:'Fills at market',onBack:jest.fn(),
   onCustom:jest.fn(),customValue:null,stickyHeader:true,onSubmit:jest.fn(),
  }),{direction:'rtl',reducedMotion:true});
  const info=v1.findAll(n=>n.props.testID==='target-info'&&typeof n.props.onPress==='function')[0];
  act(()=>info.props.onPress());
  expect(v1.findAll(n=>n.props.testID==='target-popover').length).toBeGreaterThan(0);
  const custom1=pressablesWithStyle(v1,'target-custom')[0];
  expect(custom1.props.style({pressed:true}).backgroundColor).toBeTruthy();

  const v2=mount(h(TargetBlock,{
   kind:'take-profit',labels,entry:100,trigger:120,unit:'dollar',value:20,
   position:'BTC · Long',onCustom:jest.fn(),customValue:25,onSubmit:jest.fn(),
  }),{direction:'rtl',reducedMotion:true});
  const custom2=pressablesWithStyle(v2,'target-custom')[0];
  expect(custom2.props.style({pressed:true}).opacity).toBe(0.9);
 });
});

describe('TokenActionBlock coverage',()=>{
 it('covers units headline, negative inline note, RTL back, and stickyHeader',()=>{
  const view=mount(h(TokenActionBlock,{
   symbol:'BLOX',value:null,units:100,unitsSuffix:' BLOX',
   assets:[{id:'core',label:'Core',value:10}],
   note:'Transfers paused',noteTone:'negative',
   actions:[],onBack:jest.fn(),stickyHeader:true,
  }),{direction:'rtl',reducedMotion:true});
  expect(view.findAll(n=>n.props.testID==='token-sticky-header').length).toBeGreaterThan(0);
  expect(view.findAll(n=>n.props.testID==='token-units').length).toBeGreaterThan(0);
 });
});

describe('TradeEntry coverage',()=>{
 it('covers default confirmOrderDescription fallback and error display inside open review dialog',()=>{
  const props={asset:'BTC',amount:'1',available:'2 BTC',onAmountChange:jest.fn(),onConfirm:jest.fn()};
  const view=mount(h(TradeEntry,props));
  const reviewBtn=view.findAllByType(Button).find(b=>b.props.children==='Review order');
  act(()=>reviewBtn.props.onPress());
  update(h(TradeEntry,{...props,error:'Insufficient balance'}));
  expect(JSON.stringify(root.toJSON())).toContain('Insufficient balance');
 });
});

describe('TradeHistoryDetailBlock coverage',()=>{
 it('covers bar labels fallback when entry and exit labels are omitted',()=>{
  mount(h(TradeHistoryDetailBlock,{
   labels:{title:'Trade',netPnl:'Net PnL',onMargin:p=>`${p} on margin`,long:'Long',short:'Short'},
   name:'BTC',icon:h(View,{testID:'detail-art'}),iconOverflow:'visible',side:'long',pnl:10,entry:100,exit:110,details:[],
  }));
  const view=mount(h(TradeHistoryDetailBlock,{
   labels:{title:'Trade',netPnl:'Net PnL',onMargin:p=>`${p} on margin`,long:'Long',short:'Short'},
   name:'BTC',side:'long',pnl:10,entry:100,exit:110,details:[],
  }));
  expect(view.findAll(n=>n.props.testID==='trade-bar').length).toBeGreaterThan(0);
 });
});

describe('TradeHistoryListBlock coverage',()=>{
 const labels={title:'History',long:'Long',short:'Short',empty:'No trades',emptyDescription:'Closed trades appear here'};
 const sample={id:'t1',name:'Bitcoin',icon:'https://example.com/btc.png',side:'long',leverage:10,leverageNote:'current',pnl:12.5,tag:'0x11'};
 it('covers pressed style, string icon, RTL disclosure, omitted testID paths, and windowed without notice/footer',()=>{
  const v1=mount(h(TradeHistoryListBlock,{labels,trades:[sample],onSelect:jest.fn(),notice:h(RNText,null,'Note')}),{direction:'rtl',reducedMotion:true});
  const row=v1.findAll(n=>n.props.accessibilityRole==='button'&&typeof n.props.style==='function')[0];
  expect(row.props.style({pressed:true}).backgroundColor).toBeTruthy();

  mount(h(TradeHistoryListBlock,{labels,trades:[sample]}));
  mount(h(TradeHistoryListBlock,{labels,trades:[],loading:true}));
  mount(h(TradeHistoryListBlock,{labels,trades:[],error:'Failed'}));
  mount(h(TradeHistoryListBlock,{labels,trades:[]}));
  mount(h(TradeHistoryListBlock,{labels:{...labels,emptyDescription:undefined},trades:[]}));

  const many=Array.from({length:55},(_,i)=>({id:`m${i}`,name:`Asset ${i}`,side:'long',pnl:i}));
  mount(h(TradeHistoryListBlock,{labels,trades:many,stickyHeader:true}));

  mount(h(TradeHistoryListBlock,{labels,trades:[sample],stickyHeader:true}));
  mount(h(TradeHistoryListBlock,{labels,trades:[sample],stickyHeader:true,renderList:list=>h(View,null,list.trades.map(item=>list.renderItem({item})))}));
  mount(h(TradeHistoryListBlock,{labels,trades:[sample],renderList:list=>h(View,null,list.trades.map(item=>list.renderItem({item})))}));
 });

 it('covers overlay sticky header layout, sheet scrim, and upstreamed iconOverflow/signalMark/short-address paths',()=>{
  const {GestureSheetHeaderContext,GestureSheetSurfaceContext}=require('../../packages/hig/native/src/sheet-header-glow');
  const {PositionBlockHeader}=require('../../packages/hig/native/src/position-block');
  const {confirmAddressRows}=require('../../packages/hig/native/src/address-readout');
  const {AssetsBlock}=require('../../packages/hig/native/src/assets-block');
  const {ManagePositionBlock}=require('../../packages/hig/native/src/manage-position-block');
  const {StickyHeaderSlot}=require('../../packages/hig/native/src/sticky-header');

  // Shortened address renders as a single row.
  expect(confirmAddressRows('0x9e0f…7768')).toHaveLength(1);

  // AssetsBlock iconOverflow + signalMark (with and without testID).
  mount(h(AssetsBlock,{
   assets:[{id:'btc',name:'Bitcoin',symbol:'BTC',category:'c',icon:h(View,{testID:'a-icon'}),iconOverflow:'visible',signalMark:h(View,{testID:'a-mark'})}],
   categories:[{id:'c',label:'Crypto'}],
   onSelect:jest.fn(),
   testID:'assets',
  }));
  mount(h(AssetsBlock,{
   assets:[{id:'eth',name:'Ethereum',symbol:'ETH',category:'c',signalMark:h(View,{testID:'a-mark-2'})}],
   categories:[{id:'c',label:'Crypto'}],
   onSelect:jest.fn(),
  }));

  // ManagePositionBlock iconOverflow.
  mount(h(ManagePositionBlock,{
   labels:{title:'Manage',margin:'Margin',notional:'Notional',liquidation:'Liq',toLiquidation:p=>p,mark:'Mark',entry:'Entry',long:'Long',short:'Short'},
   side:'long',entry:100,mark:101,liquidation:90,margin:10,notional:100,actions:[],
   position:{name:'Bitcoin',icon:h(View,{testID:'m-icon'}),iconOverflow:'visible'},
  }));

  // PositionBlockHeader + StickyHeaderSlot + TradeHistoryListBlock overlayHeader inside sheet context.
  let capturedList;
  const inSheetView=mount(
   h(GestureSheetHeaderContext.Provider,{value:'custom'},
    h(GestureSheetSurfaceContext.Provider,{value:'#111111'},
     h(View,null,
      h(PositionBlockHeader,{title:'Position',scrolled:true,testID:'pb-hdr'}),
      h(StickyHeaderSlot,{header:h(RNText,null,'H'),pinned:h(RNText,null,'P'),horizontalInset:0,scrolled:true,headerTestID:'sh-slot'}),
      h(TradeHistoryListBlock,{
       labels,trades:[sample],stickyHeader:true,listChrome:true,testID:'th',
       renderList:list=>{capturedList=list;return h(View,null,list.trades.map(item=>list.renderItem({item})));},
      }),
     ),
    ),
   ),
  );
  const pinnedHdr=inSheetView.findByProps({testID:'th-sticky-header'});
  act(()=>pinnedHdr.props.onLayout({nativeEvent:{layout:{height:0}}}));
  act(()=>pinnedHdr.props.onLayout({nativeEvent:{layout:{height:72}}}));
  act(()=>pinnedHdr.props.onLayout({nativeEvent:{layout:{height:72}}}));
  act(()=>capturedList.onScroll({nativeEvent:{contentOffset:{y:24}}}));
  // Outside sheet surface context with stickyHeaderBackground and default colors.background fallbacks.
  mount(h(GestureSheetHeaderContext.Provider,{value:'custom'},h(PositionBlockHeader,{title:'Position',scrolled:true,stickyHeaderBackground:'#222222'})));
  mount(h(GestureSheetHeaderContext.Provider,{value:'custom'},h(PositionBlockHeader,{title:'Position',scrolled:true})));
  mount(h(GestureSheetHeaderContext.Provider,{value:'custom'},h(PositionBlockHeader,{title:'Position',scrolled:false})));
  mount(h(GestureSheetHeaderContext.Provider,{value:'custom'},h(TradeHistoryListBlock,{labels,trades:[sample],stickyHeader:true,listChrome:true,testID:'th2',renderList:list=>h(View,null,list.trades.map(item=>list.renderItem({item})))})));
 });
});
