// @vitest-environment jsdom
import React,{useRef} from 'react';
import {afterEach,describe,expect,it,vi} from 'vitest';
import {act,cleanup,fireEvent,render,screen,within} from '@testing-library/react';
import {HIGProvider} from '../packages/hig/react/src/provider';
import {registerNotifier} from '../packages/hig/react/src/notify';
import {AccountBlock,type AccountAsset,type AccountSection} from '../packages/hig/react/src/blocks/account-block';
import {AdvancedBlock} from '../packages/hig/react/src/blocks/advanced-block';
import {AssetsBlock,type AssetCategory,type AssetItem} from '../packages/hig/react/src/blocks/assets-block';
import {ClaimRewardBlock} from '../packages/hig/react/src/blocks/claim-reward-block';
import {ConfirmBlock} from '../packages/hig/react/src/blocks/confirm-block';
import {DepositBlock} from '../packages/hig/react/src/blocks/deposit-block';
import {InstallCommand} from '../packages/hig/react/src/blocks/install-command';
import {LanguageBlock,type LanguageOption} from '../packages/hig/react/src/blocks/language-block';
import {LiveStreamBlock} from '../packages/hig/react/src/blocks/live-stream-block';
import {LiveStreamFeedBlock} from '../packages/hig/react/src/blocks/live-stream-feed-block';
import {LoginBlock} from '../packages/hig/react/src/blocks/login-block';
import {ManagePositionBlock} from '../packages/hig/react/src/blocks/manage-position-block';
import {MarketRow} from '../packages/hig/react/src/blocks/market-row';
import {MarketingHero} from '../packages/hig/react/src/blocks/marketing-hero';
import {NotificationsBlock} from '../packages/hig/react/src/blocks/notifications-block';
import {FromPickerBlock,ToPickerBlock,type SwapToken} from '../packages/hig/react/src/blocks/pickers';
import {PositionBlock} from '../packages/hig/react/src/blocks/position-block';
import {PresetPickerBlock} from '../packages/hig/react/src/blocks/preset-picker-block';
import {ProfileBlock} from '../packages/hig/react/src/blocks/profile-block';
import {ReferralCodeBlock} from '../packages/hig/react/src/blocks/referral-code-block';
import {RewardBlock,type RewardEntry} from '../packages/hig/react/src/blocks/reward-block';
import {SignalsBlock} from '../packages/hig/react/src/blocks/signals-block';
import {SoundHapticsBlock} from '../packages/hig/react/src/blocks/sound-haptics-block';
import {stickyRestingInset,useStickyHeader} from '../packages/hig/react/src/blocks/sticky-header';
import {TargetBlock} from '../packages/hig/react/src/blocks/target-block';
import {TokenActionBlock} from '../packages/hig/react/src/blocks/token-action-block';
import {TradeEntry} from '../packages/hig/react/src/blocks/trade-entry';
import {TradeHistoryDetailBlock} from '../packages/hig/react/src/blocks/trade-history-detail-block';
import {TradeHistoryListBlock} from '../packages/hig/react/src/blocks/trade-history-list-block';
import {referralCopiedMs} from '@bloxwap/hig/contracts/referral';

const originalMatchMedia=window.matchMedia;
const originalAnimate=HTMLElement.prototype.animate;

afterEach(()=>{
 cleanup();
 vi.useRealTimers();
 vi.restoreAllMocks();
 Object.defineProperty(window,'matchMedia',{value:originalMatchMedia,configurable:true,writable:true});
 if(originalAnimate){
  Object.defineProperty(HTMLElement.prototype,'animate',{value:originalAnimate,configurable:true});
 }else{
  delete (HTMLElement.prototype as {animate?:unknown}).animate;
 }
});

function mockMatchMedia(matches:boolean){
 Object.defineProperty(window,'matchMedia',{
  configurable:true,
  writable:true,
  value:(query:string)=>({
   matches,
   media:query,
   onchange:null,
   addEventListener:vi.fn(),
   removeEventListener:vi.fn(),
   addListener:vi.fn(),
   removeListener:vi.fn(),
   dispatchEvent:vi.fn(),
  }),
 });
}

function triggerSameValueInput(input:HTMLInputElement,sameValue:string){
 const other=sameValue==='__other__'?'__diff__':'__other__';
 input.value=other;
 Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(input,sameValue);
 fireEvent.input(input);
}

describe('AccountBlock coverage',()=>{
 it('covers sum/section overflow, LargeWalletHoldings rAF release & pinnedId, mutated section miss, and className',()=>{
  const rafQueue:FrameRequestCallback[]=[];
  vi.spyOn(window,'requestAnimationFrame').mockImplementation(cb=>{
   rafQueue.push(cb);
   return rafQueue.length;
  });
  vi.spyOn(window,'cancelAnimationFrame').mockImplementation(()=>{});

  // Overflow sum in flat assets + className
  const {container,unmount}=render(
   <AccountBlock
    className='custom-account'
    assets={[
     {id:'a',name:'A',symbol:'A',value:Number.MAX_VALUE},
     {id:'b',name:'B',symbol:'B',value:Number.MAX_VALUE},
    ]}
   />
  );
  expect(container.querySelector('.hig-account-block.custom-account')).toBeTruthy();
  unmount();

  // Overflow sections total + >50 assets across 2 sections so section 2 has first >= initialWindowRows (16)
  const manyA:AccountAsset[]=Array.from({length:51},(_,i)=>({id:`a-${i}`,name:`Asset ${i}`,symbol:`A${i}`,value:10}));
  const manyB:AccountAsset[]=[{id:'b-0',name:'Late Asset',symbol:'LB',value:20}];
  const overflowSections:AccountSection[]=[
   {id:'s1',title:'Primary',total:Number.MAX_VALUE,assets:manyA},
   {id:'s2',title:'Secondary',total:Number.MAX_VALUE,assets:manyB},
  ];
  const {unmount:unmountSections}=render(<AccountBlock sections={overflowSections}/>);
  // Flush both nested requestAnimationFrame callbacks for section 2 (first = 51 >= 16)
  act(()=>{
   while(rafQueue.length){
    const batch=rafQueue.splice(0);
    for(const cb of batch)cb(0);
   }
  });
  expect(screen.getByText('Secondary')).toBeTruthy();
  unmountSections();

  // Flat >50 assets with pinnedId so LargeWalletHoldings initial deferred render checks pinnedId!==undefined
  const flat55:AccountAsset[]=Array.from({length:55},(_,i)=>({id:`f-${i}`,name:`Flat ${i}`,symbol:`F${i}`,value:i+1}));
  const {unmount:unmountFlat}=render(<AccountBlock assets={flat55} pinnedId='f-3'/>);
  expect(screen.getByRole('heading',{name:'Account'})).toBeTruthy();
  unmountFlat();

  // Mutate section id before clicking so current.sections.find(...) misses (implicit else)
  const onSelect=vi.fn();
  const mutableSections:AccountSection[]=[{id:'sec-1',title:'Spot',assets:[{id:'eth',name:'Ether',symbol:'ETH',value:100}]}];
  render(<AccountBlock sections={mutableSections} onAssetSelect={onSelect}/>);
  const btn=screen.getByRole('button',{name:/Ether/});
  mutableSections[0]!.id='changed';
  fireEvent.click(btn);
  expect(onSelect).not.toHaveBeenCalled();
 });
});

describe('AdvancedBlock coverage',()=>{
 it('renders empty and populated tasks and wallets',()=>{
  const onSelect=vi.fn();
  const onExport=vi.fn();
  const onDelete=vi.fn();
  const {rerender}=render(
   <AdvancedBlock
    title='Advanced'
    exchangeLabel='Unified'
    unifiedExchange={false}
    onUnifiedExchangeChange={()=>{}}
    tasksTitle='Checklist'
    tasks={[]}
    completeLabel='Done'
    incompleteLabel='Todo'
    warningTitle='Caution'
    warningBody='Handle keys carefully.'
    accountTitle='Account'
    wallets={[{id:'w1',label:'Main',address:'0x1234567890abcdef1234567890abcdef12345678',onExport}]}
    deleteLabel='Delete account'
    onDeleteAccount={onDelete}
    testID='adv-block'
   />
  );
  expect(screen.queryByText('Checklist')).toBeNull();
  rerender(
   <AdvancedBlock
    title='Advanced'
    exchangeLabel='Unified'
    unifiedExchange
    onUnifiedExchangeChange={()=>{}}
    tasksTitle='Checklist'
    tasks={[
     {id:'t1',label:'Backup',detail:'Saved',complete:true,onSelect},
     {id:'t2',label:'Verify',detail:'Pending',complete:false,onSelect},
    ]}
    completeLabel='Done'
    incompleteLabel='Todo'
    warningTitle='Caution'
    warningBody='Handle keys carefully.'
    accountTitle='Account'
    wallets={[{id:'w1',label:'Main',address:'0x1234567890abcdef1234567890abcdef12345678',onExport}]}
    deleteLabel='Delete account'
    onDeleteAccount={onDelete}
    testID='adv-block'
   />
  );
  expect(screen.getByText('(1/2)')).toBeTruthy();
  expect(screen.getByRole('button',{name:'Backup, Saved, Done'})).toBeTruthy();
  expect(screen.getByRole('button',{name:'Verify, Pending, Todo'})).toBeTruthy();
  fireEvent.click(screen.getByRole('button',{name:/Main/}));
  expect(onExport).toHaveBeenCalledTimes(1);
 });
});

describe('AssetsBlock coverage',()=>{
 const cats:AssetCategory[]=[
  {id:'crypto',label:'Crypto',opensAt:Date.now()+60_000},
  {id:'stocks',label:'Stocks'},
 ];

 it('covers string icon, undefined signal, paused clock initial reading, className, empty arrow highlight, and non-row list keydown',()=>{
  const items:AssetItem[]=[
   {id:'btc',name:'Bitcoin',symbol:'BTC',category:'crypto',icon:'https://example.com/btc.png'},
   {id:'aapl',name:'Apple',symbol:'AAPL',category:'stocks',disabled:true},
  ];
  const {container}=render(
   <AssetsBlock
    className='custom-assets'
    assets={items}
    categories={cats}
    paused
    now={()=>1_000}
    onSelect={()=>{}}
   />
  );
  expect(container.querySelector('.hig-assets-block.custom-assets')).toBeTruthy();
  expect(container.querySelector('.hig-assets-icon img')?.getAttribute('src')).toBe('https://example.com/btc.png');
  expect(container.querySelector('.hig-assets-signal')).toBeNull();

  // Same-value input hits editQuery early return
  const search=screen.getByRole('searchbox') as HTMLInputElement;
  triggerSameValueInput(search,'');

  // ArrowDown when no matches -> candidates[next] undefined -> setHighlight(null)
  fireEvent.change(search,{target:{value:'zzzzz'}});
  fireEvent.keyDown(search,{key:'ArrowDown'});

  // Keydown directly on list (no .hig-assets-row ancestor) hits early return
  const list=container.querySelector('.hig-assets-list')!;
  fireEvent.keyDown(list,{key:'ArrowDown'});
 });

 it('covers large-list pending cancel on view change, stale timeout guard, and windowed list keyboard navigation',()=>{
  vi.useFakeTimers();
  const many:AssetItem[]=Array.from({length:55},(_,i)=>({
   id:`m-${i}`,
   name:`Market ${String(i).padStart(2,'0')}`,
   symbol:`M${i}`,
   category:'crypto',
   position:i===0,
   disabled:i>1,
  }));
  const {container}=render(<AssetsBlock assets={many} categories={[{id:'crypto',label:'Crypto'}]} onSelect={()=>{}}/>);
  const search=screen.getByRole('searchbox') as HTMLInputElement;

  // 1. Type while >50 assets -> sets pending; switch view before 150ms -> !waiting resets pending
  fireEvent.change(search,{target:{value:'Market'}});
  fireEvent.click(screen.getByRole('radio',{name:'Positions'}));
  fireEvent.click(screen.getByRole('radio',{name:'All'}));
  fireEvent.change(search,{target:{value:''}});

  // 2. Type -> batch ArrowDown (clears pending) + timer firing in same act so setPending updater sees current !== pending
  fireEvent.change(search,{target:{value:'Market 0'}});
  act(()=>{
   search.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true,cancelable:true}));
   vi.advanceTimersByTime(150);
  });
  fireEvent.change(search,{target:{value:''}});

  // 3. Windowed (>50 rows) list keydown branches:
  const firstRow=container.querySelector<HTMLButtonElement>('[data-asset-id="m-0"]')!;
  const secondRow=container.querySelector<HTMLButtonElement>('[data-asset-id="m-1"]')!;
  // Shift+Tab on first row -> tab && next === index returns early
  fireEvent.keyDown(firstRow,{key:'Tab',shiftKey:true});
  // ArrowUp on first row -> next === index && backward -> focuses search field
  fireEvent.keyDown(firstRow,{key:'ArrowUp'});
  expect(document.activeElement).toBe(search);
  // ArrowDown on first row -> next (1) !== index (0) -> focuses secondRow
  fireEvent.keyDown(firstRow,{key:'ArrowDown'});
  expect(document.activeElement).toBe(secondRow);
  // ArrowDown on second row (rest disabled) -> next === index && !backward (implicit else)
  fireEvent.keyDown(secondRow,{key:'ArrowDown'});
  // Remove data-market-index attribute -> position == null early return
  const li=firstRow.parentElement!;
  const savedIndex=li.getAttribute('data-market-index')!;
  li.removeAttribute('data-market-index');
  fireEvent.keyDown(firstRow,{key:'ArrowDown'});
  li.setAttribute('data-market-index',savedIndex);
 });
});

describe('ClaimRewardBlock & ConfirmBlock coverage',()=>{
 it('covers ClaimRewardBlock attestation without links',()=>{
  render(
   <ClaimRewardBlock
    amount={50}
    symbol='USDC'
    walletAddress='0x1234567890abcdef1234567890abcdef12345678'
    chain='Base'
    labels={{title:'Claim',claim:'Claim',cancel:'Cancel',wallet:'Wallet',chain:'Chain'}}
    attestation={{label:'I agree',checked:false,onCheckedChange:()=>{}}}
    onClaim={()=>{}}
    onCancel={()=>{}}
   />
  );
  expect(document.querySelector('.hig-claim-links')).toBeNull();
 });

 it('covers ConfirmBlock address without symbol/network, className, and children without points',()=>{
  const {container}=render(
   <ConfirmBlock
    className='custom-confirm'
    address='0x1234567890abcdef1234567890abcdef12345678'
    onConfirm={()=>{}}
   >
    <p>Confirm details</p>
   </ConfirmBlock>
  );
  expect(container.querySelector('.hig-confirm.custom-confirm')).toBeTruthy();
  expect(container.querySelector('.hig-confirm-points')).toBeNull();
  expect(screen.getByText('Confirm details')).toBeTruthy();
 });
});

describe('DepositBlock coverage',()=>{
 it('covers title fallbacks, description, qr reordering, built-in/custom/plain icons, and onSelect',()=>{
  const onSelect=vi.fn();
  const {rerender}=render(
   <DepositBlock
    description='Choose how to fund'
    methods={[
     {id:'apple-pay',label:'Apple Pay',description:'Instant'},
     {id:'qr',label:'QR Code',description:'Scan address'},
     {id:'custom-icon',label:'Custom Icon',description:'With node',icon:<span data-testid='custom-ico'>*</span>},
     {id:'wire',label:'Wire',description:'Bank wire'},
    ]}
    onSelect={onSelect}
   />
  );
  expect(screen.getByRole('heading',{name:'Deposit'})).toBeTruthy();
  expect(screen.getByText('Choose how to fund')).toBeTruthy();
  const buttons=screen.getAllByRole('button');
  expect(buttons[0]!.textContent).toContain('QR Code');
  expect(screen.getByTestId('custom-ico')).toBeTruthy();
  fireEvent.click(buttons[0]!);
  expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({id:'qr'}));

  // Without qr method, without description, with provider message override, and with explicit title
  rerender(
   <HIGProvider messages={{deposit:'Add funds'}}>
    <DepositBlock
     methods={[{id:'bank',label:'Bank',description:'ACH'}]}
     onSelect={onSelect}
    />
   </HIGProvider>
  );
  expect(screen.getByRole('heading',{name:'Add funds'})).toBeTruthy();
  expect(document.querySelector('.hig-settings-description')).toBeNull();

  rerender(
   <DepositBlock
    title='Fund account'
    methods={[{id:'bank',label:'Bank',description:'ACH'}]}
    onSelect={onSelect}
   />
  );
  expect(screen.getByRole('heading',{name:'Fund account'})).toBeTruthy();
 });
});

describe('InstallCommand coverage',()=>{
 it('covers default & overridden messages, inline & toasted copy, failure, and stale async races',async()=>{
  let mode:'ok'|'fail'|'pending'='ok';
  let settle!:{resolve:()=>void;reject:(err:Error)=>void};
  const onCopy=vi.fn(()=>{
   if(mode==='ok')return Promise.resolve();
   if(mode==='fail')return Promise.reject(new Error('denied'));
   return new Promise<void>((resolve,reject)=>{settle={resolve,reject};});
  });

  // 1. Default messages, inline (not toasted), success + failure
  const {rerender}=render(<InstallCommand command='npm i @bloxwap/hig' onCopy={onCopy}/>);
  await act(async()=>{
   fireEvent.click(screen.getByRole('button',{name:'Copy install command'}));
   await Promise.resolve();
  });
  expect(screen.getByRole('status').textContent).toBe('Copied');
  expect(screen.getByRole('status').className).toBe('');

  mode='fail';
  await act(async()=>{
   fireEvent.click(screen.getByRole('button',{name:'Copy install command'}));
   await Promise.resolve();
  });
  expect(screen.getByRole('status').textContent).toContain('Copy failed');

  // 2. Overridden messages + registered notifier (toasted = true -> hig-sr-only)
  const notifier=vi.fn();
  const unregister=registerNotifier(notifier);
  try{
   mode='ok';
   rerender(
    <HIGProvider messages={{copyInstallCommand:'Copy cmd',copied:'Done!',copyFailed:'Oops!',dismiss:'Close',dismissNotice:(t,d)=>`${d}: ${t}`}}>
     <InstallCommand command='bun add @bloxwap/hig' onCopy={onCopy}/>
    </HIGProvider>
   );
   await act(async()=>{
    fireEvent.click(screen.getByRole('button',{name:'Copy cmd'}));
    await Promise.resolve();
   });
   expect(notifier).toHaveBeenCalled();
   expect(screen.getByRole('status').className).toBe('hig-sr-only');
   expect(screen.getByRole('status').textContent).toBe('Done!');

   mode='fail';
   await act(async()=>{
    fireEvent.click(screen.getByRole('button',{name:'Copy cmd'}));
    await Promise.resolve();
   });
   expect(screen.getByRole('status').textContent).toBe('Oops!');

   // 3. Stale resolve & stale reject (command changes before promise settles)
   mode='pending';
   await act(async()=>{
    fireEvent.click(screen.getByRole('button',{name:'Copy cmd'}));
    await Promise.resolve();
   });
   rerender(<InstallCommand command='pnpm add @bloxwap/hig' onCopy={onCopy}/>);
   await act(async()=>{
    settle.resolve();
    await Promise.resolve();
   });

   await act(async()=>{
    fireEvent.click(screen.getByRole('button',{name:'Copy install command'}));
    await Promise.resolve();
   });
   rerender(<InstallCommand command='yarn add @bloxwap/hig' onCopy={onCopy}/>);
   await act(async()=>{
    settle.reject(new Error('late'));
    await Promise.resolve();
   });
  }finally{
   unregister();
  }
 });
});

describe('LanguageBlock coverage',()=>{
 it('covers autoFocus with fine pointer, ArrowUp navigation, and className',()=>{
  mockMatchMedia(true);
  const langs:LanguageOption[]=[
   {code:'en',name:'English'},
   {code:'es',name:'Español',description:'Spanish'},
   {code:'fr',name:'Français',description:'French'},
  ];
  const {container}=render(<LanguageBlock className='custom-lang' languages={langs} autoFocus onSelect={()=>{}}/>);
  const input=screen.getByRole('searchbox');
  expect(document.activeElement).toBe(input);
  expect(container.querySelector('.hig-language-block.custom-lang')).toBeTruthy();

  fireEvent.keyDown(input,{key:'ArrowDown'});
  fireEvent.keyDown(input,{key:'ArrowDown'});
  fireEvent.keyDown(input,{key:'ArrowUp'});
  const radios=screen.getAllByRole('radio');
  expect(radios[0]!.getAttribute('data-active')).toBe('true');
 });
});

describe('LiveStreamBlock & LiveStreamFeedBlock coverage',()=>{
 it('covers LiveStreamBlock description, appAudio toggle, and rejected onDisconnect',async()=>{
  const onSettingsChange=vi.fn();
  const onDisconnect=vi.fn(()=>Promise.reject(new Error('offline')));
  render(
   <LiveStreamBlock
    title='Stream'
    description='Configure broadcast'
    saveLabel='Save'
    playLabel='Go live'
    appAudioLabel='App audio'
    microphoneLabel='Mic'
    chatFeedLabel='Chat feed'
    streaming={{title:'RTMP',endpointLabel:'Endpoint',keyLabel:'Key'}}
    chat={{
     status:'connected',
     onConnect:()=>Promise.resolve(),
     onDisconnect,
     labels:{title:'Chat',status:s=>`Status: ${s}`,connect:'Connect',disconnect:'Disconnect',note:'Note'},
    }}
    onSettingsChange={onSettingsChange}
    onPlay={()=>{}}
   />
  );
  expect(screen.getByText('Configure broadcast')).toBeTruthy();
  fireEvent.click(screen.getByRole('switch',{name:'App audio'}));
  expect(onSettingsChange).toHaveBeenCalledWith(expect.objectContaining({appAudio:false}));

  fireEvent.click(screen.getByRole('button',{name:/Chat/}));
  await act(async()=>{
   fireEvent.click(screen.getByRole('button',{name:'Disconnect'}));
   await Promise.resolve();
  });
  expect(onDisconnect).toHaveBeenCalledTimes(1);
 });

 it('covers LiveStreamFeedBlock no-entering return and non-positive rise guard',()=>{
  const animate=vi.fn(()=>({cancel:vi.fn()}));
  Object.defineProperty(HTMLElement.prototype,'animate',{value:animate,configurable:true});
  const m1={id:'1',source:'Twitch',username:'a',text:'hi'};
  const m2={id:'2',source:'Twitch',username:'b',text:'yo'};
  const m3={id:'3',source:'Twitch',username:'c',text:'hey'};

  const {rerender}=render(<LiveStreamFeedBlock label='Feed' messages={[m1,m2]}/>);
  // Removing a message changes ids with entering === 0
  rerender(<LiveStreamFeedBlock label='Feed' messages={[m1]}/>);
  expect(animate).not.toHaveBeenCalled();

  // Adding a message whose measured height cancels lineGap -> rise <= 0
  vi.spyOn(HTMLElement.prototype,'getBoundingClientRect').mockReturnValue({
   x:0,y:0,width:100,height:-4,top:0,left:0,bottom:-4,right:100,toJSON:()=>({}),
  });
  rerender(<LiveStreamFeedBlock label='Feed' messages={[m1,m3]}/>);
  expect(animate).not.toHaveBeenCalled();
 });
});

describe('LoginBlock coverage',()=>{
 it('covers more options disclosure, email/wallet icons & clicks, and lastUsed badge',()=>{
  const onLogin=vi.fn();
  const onMoreLogin=vi.fn();
  render(<LoginBlock onLogin={onLogin} onMoreLogin={onMoreLogin} onClose={()=>{}} lastUsed='google'/>);
  expect(screen.getByText('Last used')).toBeTruthy();

  const moreBtn=screen.getByRole('button',{name:'More options'});
  expect(moreBtn.getAttribute('aria-expanded')).toBe('false');
  fireEvent.click(moreBtn);
  expect(moreBtn.getAttribute('aria-expanded')).toBe('true');

  fireEvent.click(screen.getByRole('button',{name:'Continue with Email'}));
  fireEvent.click(screen.getByRole('button',{name:'Connect a wallet'}));
  expect(onMoreLogin).toHaveBeenNthCalledWith(1,'email');
  expect(onMoreLogin).toHaveBeenNthCalledWith(2,'wallet');
 });
});

describe('ManagePositionBlock, MarketRow, MarketingHero, NotificationsBlock coverage',()=>{
 it('covers ManagePositionBlock element icon, className, and non-finite notional',()=>{
  const {container}=render(
   <ManagePositionBlock
    className='custom-manage'
    labels={{title:'Manage',margin:'Margin',notional:'Notional',liquidation:'Liq',toLiquidation:p=>`${p} left`,mark:'Mark',entry:'Entry',long:'Long',short:'Short'}}
    side='long'
    entry={100}
    mark={105}
    liquidation={80}
    margin={50}
    notional={Number.NaN}
    actions={[]}
    position={{name:'Bitcoin',symbol:'BTC',icon:<svg data-testid='pos-svg'/>,pnl:5,pnlPercent:0.1}}
   />
  );
  expect(container.querySelector('.hig-manage-position-block.custom-manage')).toBeTruthy();
  expect(screen.getByTestId('pos-svg')).toBeTruthy();
 });

 it('covers MarketRow favorite, presentation identity, and className',()=>{
  const {container}=render(
   <MarketRow
    className='custom-market'
    mode='presentation'
    symbol='BTC'
    name='Bitcoin'
    favorite={<span data-testid='fav'>★</span>}
    identity={<span data-testid='ident'>BTC/USD</span>}
    price={65000}
    change={1.2}
   />
  );
  expect(container.querySelector('.hig-market-row.custom-market')).toBeTruthy();
  expect(screen.getByTestId('fav')).toBeTruthy();
  expect(screen.getByTestId('ident')).toBeTruthy();
 });

 it('covers MarketingHero',()=>{
  render(<MarketingHero title='Build faster' description='Design system' href='/docs' cta='Read docs'/>);
  expect(screen.getByRole('heading',{name:'Build faster'})).toBeTruthy();
  expect(screen.getByRole('link',{name:'Read docs'}).getAttribute('href')).toBe('/docs');
 });

 it('covers NotificationsBlock className and description',()=>{
  const {container}=render(<NotificationsBlock className='custom-notif' title='Notifications' description='Choose alerts' items={[]}/>);
  expect(container.querySelector('.hig-settings-block.custom-notif')).toBeTruthy();
  expect(screen.getByText('Choose alerts')).toBeTruthy();
 });
});

describe('Pickers coverage',()=>{
 const baseTokens:SwapToken[]=[
  {id:'1-eth',symbol:'ETH',name:'Ether',chain:'Ethereum',chainId:1,balance:2,price:2000},
  {id:'1-usdc',symbol:'USDC',name:'USD Coin',chain:'Ethereum',chainId:1,balance:50,price:1},
 ];

 it('covers callback searchRef, autoFocus, pointerMove on active row, same-value input, searchInputProps preventDefault, className, and empty wallet/address',()=>{
  mockMatchMedia(true);
  const refSeen:Array<HTMLInputElement|null>=[];
  const onSelect=vi.fn();
  const {container,unmount}=render(
   <FromPickerBlock
    className='custom-from'
    tokens={baseTokens}
    autoFocus
    searchRef={node=>{refSeen.push(node);}}
    searchInputProps={{onKeyDown:e=>{if(e.key==='Escape')e.preventDefault();}}}
    wallet={{connected:true,address:null}}
    onSelect={onSelect}
   />
  );
  expect(container.querySelector('.hig-picker.custom-from')).toBeTruthy();
  const input=screen.getByRole('searchbox') as HTMLInputElement;
  expect(refSeen[0]).toBe(input);
  expect(document.activeElement).toBe(input);

  // PointerMove on already-active first row hits !active false branch
  const firstRow=container.querySelectorAll('.hig-swap-row')[0]!;
  fireEvent.pointerMove(firstRow);

  // Same-value input hits editQuery early return
  triggerSameValueInput(input,'');

  // searchInputProps.onKeyDown calling preventDefault skips list onKeyDown
  fireEvent.keyDown(input,{key:'Escape'});

  // Enter when no rows match hits Enter && currentRows[...] false branch
  fireEvent.change(input,{target:{value:'zzzzzz'}});
  fireEvent.keyDown(input,{key:'Enter'});
  expect(onSelect).not.toHaveBeenCalled();
  unmount();

  // ToPickerBlock className + undefined address with onAddressChange
  const {container:toContainer}=render(
   <ToPickerBlock className='custom-to' onAddressChange={()=>{}}/>
  );
  expect(toContainer.querySelector('.hig-picker.custom-to')).toBeTruthy();
  expect((screen.getByRole('textbox') as HTMLInputElement).value).toBe('');
 });

 it('covers large-list (>50 tokens) waiting keyboard nav, click filtering, and shrink cancellation',()=>{
  vi.useFakeTimers();
  const many:SwapToken[]=Array.from({length:55},(_,i)=>({
   id:`1-t${i}`,
   symbol:`T${i}`,
   name:`Token ${i}`,
   chain:'Ethereum',
   chainId:1,
  }));
  const onSelect=vi.fn();
  const {rerender}=render(<FromPickerBlock tokens={many} onSelect={onSelect}/>);
  const input=screen.getByRole('searchbox');

  // 1. ArrowDown while waiting
  fireEvent.change(input,{target:{value:'Token 1'}});
  fireEvent.keyDown(input,{key:'ArrowDown'});

  // 2. ArrowUp while waiting
  fireEvent.change(input,{target:{value:'Token 2'}});
  fireEvent.keyDown(input,{key:'ArrowUp'});

  // Reset to empty query so Token 0 is rendered again before testing waiting click filter
  fireEvent.change(input,{target:{value:''}});

  // 3. Click non-matching row while waiting -> selectVisible ignores click
  fireEvent.change(input,{target:{value:'Token 999'}});
  fireEvent.click(screen.getByRole('button',{name:/Token 0/}));
  expect(onSelect).not.toHaveBeenCalled();

  // Reset to empty query so Token 0 is rendered again before testing matching waiting click
  fireEvent.change(input,{target:{value:''}});

  // 4. Click matching row while waiting -> selectVisible calls onSelect
  fireEvent.change(input,{target:{value:'Token 0'}});
  fireEvent.click(screen.getByRole('button',{name:/Token 0/}));
  expect(onSelect).toHaveBeenCalledWith(many[0]);

  // 5. Shrink tokens to <=50 while previousQuery !== null -> !waiting clears previousQuery
  fireEvent.change(input,{target:{value:'Token 3'}});
  rerender(<FromPickerBlock tokens={baseTokens} onSelect={onSelect}/>);
 });
});

describe('PositionBlock, PresetPickerBlock, ProfileBlock, SignalsBlock coverage',()=>{
 it('covers PositionBlock className and switch row with value',()=>{
  const {container}=render(
   <PositionBlock
    className='custom-pos'
    title='Position'
    details={[]}
    groups={[[{id:'sw',label:'Auto',value:'2x',checked:true,onCheckedChange:()=>{}}]]}
   />
  );
  expect(container.querySelector('.hig-position-block.custom-pos')).toBeTruthy();
  expect(screen.getByText('2x')).toBeTruthy();
 });

 it('covers PresetPickerBlock, ProfileBlock, and SignalsBlock className',()=>{
  const {container}=render(
   <div>
    <PresetPickerBlock className='custom-preset' value={10} presets={[{value:10,label:'10'}]} selected={10} onPresetChange={()=>{}} onSubmit={()=>{}} submitLabel='Set'/>
    <ProfileBlock className='custom-profile' name='Ada' sections={[]}/>
    <SignalsBlock className='custom-signals' title='Signals' groups={[]}/>
   </div>
  );
  expect(container.querySelector('.hig-preset-picker.custom-preset')).toBeTruthy();
  expect(container.querySelector('.hig-profile-block.custom-profile')).toBeTruthy();
  expect(container.querySelector('.hig-settings-block.custom-signals')).toBeTruthy();
 });
});

describe('ReferralCodeBlock coverage',()=>{
 const labels={
  title:'Referral',
  volume:'Volume',
  goal:(v:string)=>`of ${v}`,
  remaining:(v:string)=>`${v} left`,
  progressNote:'Keep trading',
  unlocked:'Unlocked',
  unlockedNote:'Pick wisely',
  field:'Code',
  set:'Continue',
  confirmTitle:(c:string)=>`Confirm ${c}`,
  oneTime:'Permanent',
  confirmWarning:'Cannot change',
  acknowledge:'I understand',
  cancel:'Cancel',
  confirm:'Confirm',
  yourCode:'Your code',
  shareNote:'Earn fees',
  copy:'Copy',
  copied:'Copied',
  share:'Share',
 };

 it('covers progress null volume & notes, empty submit, confirm error/reject/cancel, share copy timer/reject, and claim reject',async()=>{
  // 1. Progress stage with volume=null and progressNote
  const {rerender,unmount}=render(
   <ReferralCodeBlock volume={null} goal={1000} labels={labels} onSetCode={()=>{}}/>
  );
  expect(screen.getByText('Keep trading')).toBeTruthy();
  expect(screen.getByRole('progressbar').getAttribute('aria-valuetext')).toBeNull();

  // 2. Create stage: unlockedNote, submit with empty draft (no-op), then enter code -> confirm with error -> reject -> cancel
  const onSetCode=vi.fn(()=>Promise.reject(new Error('taken')));
  rerender(<ReferralCodeBlock volume={1000} goal={1000} labels={labels} onSetCode={onSetCode} error='Code taken'/>);
  expect(screen.getByText('Pick wisely')).toBeTruthy();
  const form=document.querySelector('form')!;
  fireEvent.submit(form);
  expect(document.querySelector('[data-stage="create"]')).toBeTruthy();

  fireEvent.change(screen.getByRole('textbox',{name:'Code'}),{target:{value:'BLOX'}});
  fireEvent.submit(form);
  expect(screen.getByRole('alert').textContent).toBe('Code taken');
  fireEvent.click(screen.getByRole('checkbox',{name:'I understand'}));
  await act(async()=>{
   fireEvent.click(screen.getByRole('button',{name:'Confirm'}));
   await Promise.resolve();
  });
  expect(onSetCode).toHaveBeenCalledWith('BLOX');
  fireEvent.click(screen.getByRole('button',{name:'Cancel'}));
  expect(document.querySelector('[data-stage="create"]')).toBeTruthy();
  unmount();

  // 3. Share stage: shareNote, copy timeout resets copied, copy rejection, claim rejection
  vi.useFakeTimers();
  let failCopy=false;
  const onCopy=vi.fn(()=>failCopy?Promise.reject(new Error('no clipboard')):Promise.resolve());
  const onClaim=vi.fn(()=>Promise.reject(new Error('claim failed')));
  render(
   <ReferralCodeBlock
    volume={1000}
    goal={1000}
    code='BLOX'
    labels={labels}
    onSetCode={()=>{}}
    onCopy={onCopy}
    rewards={{
     balance:10,
     onClaim,
     labels:{title:'Rewards',claim:'Claim',minimum:m=>`Min ${m}`},
    }}
   />
  );
  expect(screen.getByText('Earn fees')).toBeTruthy();
  await act(async()=>{
   fireEvent.click(screen.getByRole('button',{name:'Copy'}));
   await Promise.resolve();
  });
  expect(screen.getByRole('button',{name:'Copied'})).toBeTruthy();
  act(()=>{
   vi.advanceTimersByTime(referralCopiedMs);
  });
  expect(screen.getByRole('button',{name:'Copy'})).toBeTruthy();

  failCopy=true;
  await act(async()=>{
   fireEvent.click(screen.getByRole('button',{name:'Copy'}));
   await Promise.resolve();
  });

  await act(async()=>{
   fireEvent.click(screen.getByRole('button',{name:'Claim'}));
   await Promise.resolve();
  });
  expect(onClaim).toHaveBeenCalledTimes(1);
 });
});

describe('RewardBlock coverage',()=>{
 it('covers caption fn without goal, className, empty pagination, and >50 entries tabThrough verified marks',()=>{
  const entriesNoAction:RewardEntry[]=Array.from({length:55},(_,i)=>({
   id:`e-${i}`,
   rank:i+1,
   name:`Trader ${i}`,
   score:100-i,
   verified:i===0||i===54,
  }));
  const {container,rerender}=render(
   <RewardBlock
    className='custom-reward'
    title='Leaderboard'
    promo={{eyebrow:'S1',caption:g=>`of ${g}`}}
    entries={entriesNoAction}
    verifiedMark={<button type='button'>V</button>}
    verifiedMarkInteractive
    pagination={{}}
   />
  );
  expect(container.querySelector('.hig-reward-block.custom-reward')).toBeTruthy();
  expect(container.querySelector('.hig-reward-caption')).toBeNull();
  expect(container.querySelectorAll('.hig-reward-pagination > span').length).toBe(3);

  // Now mix entries with action and without action + verified to hit right side of !!entry.action || (marks && !!entry.verified)
  const mixedEntries:RewardEntry[]=entriesNoAction.map((entry,i)=>i===1?{...entry,action:{label:'Open',onSelect:()=>{}}}:entry);
  rerender(
   <RewardBlock
    title='Leaderboard'
    entries={mixedEntries}
    verifiedMark={<button type='button'>V</button>}
    verifiedMarkInteractive
   />
  );
  expect(screen.getByText('Trader 0')).toBeTruthy();
 });
});

describe('SoundHapticsBlock coverage',()=>{
 it('covers meter without volume/source/choices, choices without source, and className',()=>{
  const {container}=render(
   <SoundHapticsBlock
    className='custom-sound'
    title='Sound'
    sections={[
     {id:'meter-only',label:'Mic level',checked:true,onCheckedChange:()=>{},level:0.4,levelLabel:'Input level'},
     {id:'device-no-source',label:'Output',checked:true,onCheckedChange:()=>{},choices:{label:'Speaker',value:'a',options:[{value:'a',label:'Built-in'}],onValueChange:()=>{}}},
    ]}
   />
  );
  expect(container.querySelector('.hig-settings-block.custom-sound')).toBeTruthy();
  expect(screen.getByRole('meter',{name:'Input level'})).toBeTruthy();
  expect(screen.getByRole('button',{name:/Speaker/})).toBeTruthy();
 });
});

describe('sticky-header coverage',()=>{
 function DetachedSticky(){
  const ref=useRef<HTMLDivElement|null>(document.createElement('div'));
  useStickyHeader(ref,true);
  return null;
 }

 function TrailingSticky(){
  const ref=useRef<HTMLDivElement|null>(null);
  useStickyHeader(ref,true);
  return (
   <div data-testid='content'>
    <div data-testid='before'>Above</div>
    <div ref={ref} data-testid='hdr'>Header</div>
   </div>
  );
 }

 it('covers detached element guard, px undefined fallback, and non-leading window scroll',()=>{
  render(<DetachedSticky/>);

  const realGetComputedStyle=window.getComputedStyle;
  vi.spyOn(window,'getComputedStyle').mockImplementation((el:Element)=>{
   const style=realGetComputedStyle(el);
   return new Proxy(style,{
    get(target,prop,receiver){
     if(prop==='marginTop')return undefined;
     const value=Reflect.get(target,prop,receiver);
     return typeof value==='function'?value.bind(target):value;
    },
   });
  });

  const rectSpy=vi.spyOn(HTMLElement.prototype,'getBoundingClientRect').mockImplementation(function(this:HTMLElement){
   const testId=this.getAttribute('data-testid');
   if(testId==='before')return {x:0,y:0,width:100,height:40,top:0,left:0,bottom:40,right:100,toJSON:()=>({})};
   if(testId==='content')return {x:0,y:-10,width:100,height:200,top:-10,left:0,bottom:190,right:100,toJSON:()=>({})};
   return {x:0,y:0,width:100,height:44,top:0,left:0,bottom:44,right:100,toJSON:()=>({})};
  });

  render(<TrailingSticky/>);
  const hdr=screen.getByTestId('hdr');
  expect(hdr.hasAttribute('data-scrolled')).toBe(true);
  expect(stickyRestingInset(hdr,null)).toBeNull();
  rectSpy.mockRestore();
 });
});

describe('TargetBlock, TokenActionBlock, TradeHistory blocks coverage',()=>{
 it('covers TargetBlock internal blur, className, and customValue=null aria-pressed',()=>{
  const {container}=render(
   <TargetBlock
    className='custom-target'
    kind='take-profit'
    labels={{title:'TP',submit:'Set',entry:'Entry',trigger:'Trigger',unit:'Unit',units:{dollar:'$',price:'Price',percent:'%'},custom:'Custom',info:'Fill info'}}
    note='Limit fill'
    entry={100}
    trigger={120}
    unit='dollar'
    value={20}
    onCustom={()=>{}}
    customValue={null}
    onSubmit={()=>{}}
   />
  );
  expect(container.querySelector('.hig-target-block.custom-target')).toBeTruthy();
  const infoBtn=screen.getByRole('button',{name:'Fill info'});
  fireEvent.click(infoBtn);
  // Blur to element inside the same anchor -> relatedTarget contained -> stays open
  fireEvent.blur(infoBtn,{relatedTarget:infoBtn});
  expect(infoBtn.getAttribute('aria-expanded')).toBe('true');
  expect(screen.getByRole('button',{name:'Custom'}).getAttribute('aria-pressed')).toBe('false');
 });

 it('covers TokenActionBlock undefined assets fallback, non-held asset value, className, and negative note icon',()=>{
  const {container,rerender}=render(
   <TokenActionBlock className='custom-token' symbol='HYPE' actions={[]} note='Unavailable' noteTone='negative'/>
  );
  expect(container.querySelector('.hig-token-card.custom-token')).toBeTruthy();
  expect(screen.getByRole('note').getAttribute('data-tone')).toBe('negative');
  rerender(
   <TokenActionBlock symbol='HYPE' assets={[{id:'zero',label:'Core',value:0}]} actions={[]}/>
  );
  expect(screen.getByText('Core')).toBeTruthy();
 });

 it('covers TradeHistoryDetailBlock className & missing entry/exit labels, and TradeHistoryListBlock className',()=>{
  const {container}=render(
   <div>
    <TradeHistoryDetailBlock
     className='custom-detail'
     labels={{title:'Trade',netPnl:'PnL',onMargin:p=>`${p}`,long:'Long',short:'Short'}}
     name='Bitcoin'
     side='long'
     pnl={10}
     entry={100}
     exit={110}
     details={[]}
    />
    <TradeHistoryListBlock
     className='custom-list'
     labels={{title:'History',long:'Long',short:'Short',empty:'None'}}
     trades={[]}
    />
   </div>
  );
  expect(container.querySelector('.hig-trade-detail.custom-detail')).toBeTruthy();
  expect(container.querySelector('.hig-trade-history-list.custom-list')).toBeTruthy();
 });
});

describe('TradeEntry coverage',()=>{
 it('covers input onChange, custom confirmOrderDescription, and dialog error alert with default & custom messages',async()=>{
  const onAmountChange=vi.fn();
  const {rerender}=render(
   <HIGProvider>
    <TradeEntry asset='ETH' amount='1' onAmountChange={onAmountChange} onConfirm={()=>{}} available='5'/>
   </HIGProvider>
  );
  const input=screen.getByRole('textbox');
  fireEvent.change(input,{target:{value:'2'}});
  expect(onAmountChange).toHaveBeenCalledWith('2');

  fireEvent.click(screen.getByRole('button',{name:'Review order'}));
  expect(await screen.findByRole('dialog')).toBeTruthy();

  // Rerender with error while dialog is open -> renders Alert with default en.orderUnavailable
  rerender(
   <HIGProvider>
    <TradeEntry asset='ETH' amount='1' onAmountChange={onAmountChange} onConfirm={()=>{}} available='5' error='Paused'/>
   </HIGProvider>
  );
  expect(within(screen.getByRole('dialog')).getByRole('alert')).toBeTruthy();

  // Rerender with custom confirmOrderDescription & orderUnavailable
  rerender(
   <HIGProvider messages={{confirmOrderDescription:(amt,a)=>`Buy ${amt} ${a}`,orderUnavailable:'Blocked'}}>
    <TradeEntry asset='ETH' amount='1' onAmountChange={onAmountChange} onConfirm={()=>{}} available='5' error='Paused'/>
   </HIGProvider>
  );
  expect(screen.getByText('Buy 1 ETH')).toBeTruthy();
  expect(screen.getByText('Blocked')).toBeTruthy();
 });

 it('covers loadDialog rejection for both Error and non-Error reasons and prepareDialog catch',async()=>{
  class CatchBoundary extends React.Component<{children:React.ReactNode;onError:(err:Error)=>void},{err:Error|null}>{
   state:{err:Error|null}={err:null};
   static getDerivedStateFromError(err:Error){return {err};}
   componentDidCatch(err:Error){this.props.onError(err);}
   render(){return this.state.err?<p role='alert'>{this.state.err.message}</p>:this.props.children;}
  }
  const consoleSpy=vi.spyOn(console,'error').mockImplementation(()=>{});

  try{
   // 1. Reject with Error instance
   vi.resetModules();
   vi.doMock('../packages/hig/react/src/dialog.js',()=>{throw new Error('chunk-error');});
   const mod1=await import('../packages/hig/react/src/blocks/trade-entry');
   const caught1=vi.fn();
   const {unmount:u1}=render(
    <CatchBoundary onError={caught1}>
     <mod1.TradeEntry asset='ETH' amount='1' onAmountChange={()=>{}} onConfirm={()=>{}} available='5'/>
    </CatchBoundary>
   );
   const btn1=screen.getByRole('button',{name:'Review order'});
   // Trigger prepareDialog().catch(()=>{})
   await act(async()=>{
    fireEvent.focus(btn1);
    await new Promise(resolve=>setTimeout(resolve,0));
   });
   fireEvent.click(btn1);
   await screen.findByRole('alert');
   expect(caught1).toHaveBeenCalledTimes(1);
   u1();

   // 2. Reject with non-Error reason via thenable module export (bypassing Vitest's factory await)
   vi.resetModules();
   let thenReads=0;
   vi.doMock('../packages/hig/react/src/dialog.js',()=>({
    get then(){
     if(++thenReads===1)return undefined;
     return (_resolve:unknown,reject:(reason:unknown)=>void)=>{reject('raw-reason');};
    },
   }));
   const mod2=await import('../packages/hig/react/src/blocks/trade-entry');
   const caught2=vi.fn();
   render(
    <CatchBoundary onError={caught2}>
     <mod2.TradeEntry asset='ETH' amount='1' onAmountChange={()=>{}} onConfirm={()=>{}} available='5'/>
    </CatchBoundary>
   );
   fireEvent.click(screen.getByRole('button',{name:'Review order'}));
   await screen.findByRole('alert');
   expect(caught2).toHaveBeenCalledWith(expect.objectContaining({message:'raw-reason'}));
  }finally{
   vi.doUnmock('../packages/hig/react/src/dialog.js');
   vi.resetModules();
   consoleSpy.mockRestore();
  }
 });
});
