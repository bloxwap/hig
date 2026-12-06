// @vitest-environment jsdom
import React,{useState} from 'react';
import {afterEach,describe,expect,it,vi} from 'vitest';
import {act,cleanup,fireEvent,render,screen,within} from '@testing-library/react';
import {SwapBlock,SwapAmountCard,type SwapBlockProps,type SwapToken} from '../packages/hig/react/src/blocks/swap-block';
import {SwapPicker} from '../packages/hig/react/src/blocks/swap/picker';
import {SwapSettings} from '../packages/hig/react/src/blocks/swap/settings';
import {TokenIcon,swapArt} from '../packages/hig/react/src/blocks/swap/shared';
import {registerNotifier} from '../packages/hig/react/src/notify';

const originalMatchMedia=window.matchMedia;
const originalPlatformDescriptor=Object.getOwnPropertyDescriptor(Navigator.prototype,'platform')??Object.getOwnPropertyDescriptor(navigator,'platform');

afterEach(()=>{
 cleanup();
 vi.restoreAllMocks();
 Object.defineProperty(window,'matchMedia',{value:originalMatchMedia,configurable:true,writable:true});
 if(originalPlatformDescriptor){
  Object.defineProperty(navigator,'platform',originalPlatformDescriptor);
 }else{
  delete (navigator as {platform?:string}).platform;
 }
});

const eth:SwapToken={id:'1-eth',symbol:'ETH',name:'Ether',chain:'Ethereum',chainId:1,balance:2,price:2000,decimals:6,icon:'https://example.com/eth.png',chainIcon:'https://example.com/chain-eth.png'};
const usdc:SwapToken={id:'1-usdc',symbol:'USDC',name:'USD Coin',chain:'Ethereum',chainId:1,balance:500,price:1,decimals:6};
const baseUsdc:SwapToken={id:'8453-usdc',symbol:'USDC',name:'USD Coin',chain:'Base',chainId:8453,price:1};
const tokens=[eth,usdc,baseUsdc];
const walletAddress='0x1234567890abcdef1234567890abcdef12345678';

function mockMatchMedia(predicate:(query:string)=>boolean){
 Object.defineProperty(window,'matchMedia',{
  configurable:true,
  writable:true,
  value:(query:string)=>({
   matches:predicate(query),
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

function setPlatform(value:string){
 Object.defineProperty(navigator,'platform',{value,configurable:true});
}

function ControlledSwap(props:Partial<SwapBlockProps>&{initialFrom?:SwapToken|null;initialTo?:SwapToken|null}){
 const {initialFrom=null,initialTo=null,...rest}=props;
 const [from,setFrom]=useState<SwapToken|null>(initialFrom);
 const [to,setTo]=useState<SwapToken|null>(initialTo);
 return <SwapBlock tokens={tokens} from={from} to={to} onFromChange={setFrom} onToChange={setTo} onSubmit={()=>{}} keypad='never' {...rest}/>;
}

describe('swap shared / amount-card / picker / settings coverage',()=>{
 it('covers swapArt string/element and lazy/className branches plus TokenIcon with icons',()=>{
  const {container}=render(
   <div>
    {swapArt('https://example.com/a.png','cls-a',true)}
    {swapArt('https://example.com/b.png','cls-b',false)}
    {swapArt(<svg data-testid='el-1'/>,'cls-el')}
    {swapArt(<svg data-testid='el-2'/>)}
    <TokenIcon token={eth}/>
    <TokenIcon token={{...eth,icon:<svg data-testid='tok-svg'/>,chainIcon:<svg data-testid='chain-svg'/>}}/>
   </div>
  );
  const imgs=container.querySelectorAll('img');
  expect(imgs.length).toBeGreaterThanOrEqual(4);
  expect(imgs[0]?.getAttribute('loading')).toBe('lazy');
  expect(imgs[1]?.getAttribute('loading')).toBeNull();
  expect(container.querySelector('.hig-swap-art.cls-el')).toBeTruthy();
  expect(screen.getByTestId('el-2')).toBeTruthy();
  expect(screen.getByTestId('tok-svg')).toBeTruthy();
  expect(screen.getByTestId('chain-svg')).toBeTruthy();
 });

 it('covers SwapAmountCard className, string icon, and chainIcon',()=>{
  const {container}=render(
   <SwapAmountCard name='Ether' symbol='ETH' icon='https://example.com/eth.png' chainIcon='https://example.com/chain.png' value={1.5} amountLabel='Amount' className='custom-card'/>
  );
  expect(container.querySelector('.hig-swap-card.custom-card')).toBeTruthy();
  expect(container.querySelectorAll('.hig-swap-stack img').length).toBe(2);
 });

 it('covers SwapPicker fine pointer branch and wallet address placeholder on to side',()=>{
  mockMatchMedia(q=>q==='(pointer: fine)');
  render(
   <SwapPicker
    side='to'
    onBack={()=>{}}
    tokens={tokens}
    chains={[]}
    selected={null}
    onSelect={()=>{}}
    wallet={{connected:true,address:walletAddress}}
    recipient=''
    onRecipientChange={()=>{}}
   />
  );
  const input=screen.getByRole('textbox',{name:'Recipient address'});
  expect(input.getAttribute('placeholder')).toBe('0x1234…5678');
 });

 it('covers SwapSettings quoteLoading and non-preset slippage value',()=>{
  const {rerender}=render(
   <SwapSettings view='settings' onViewChange={()=>{}} onBack={()=>{}} denomination='usd' slippage={0.025} quoteLoading/>
  );
  expect(screen.getByText('…')).toBeTruthy();
  rerender(
   <SwapSettings view='slippage' onViewChange={()=>{}} onBack={()=>{}} denomination='usd' slippage={0.025} onSlippageChange={()=>{}}/>
  );
  const radios=screen.getAllByRole('radio');
  expect(radios.every(radio=>!(radio as HTMLInputElement).checked)).toBe(true);
  // Reject invalid / out-of-range custom slippage (>50 or non-numeric)
  const customInput=screen.getByRole('textbox');
  fireEvent.change(customInput,{target:{value:'99'}});
  fireEvent.change(customInput,{target:{value:'abc'}});
  expect((customInput as HTMLInputElement).value).toBe('2.5');
 });
});

describe('SwapBlock coverage',()=>{
 it('ignores global keyboard events when hidden by display:none or visibility:hidden',()=>{
  const changed=vi.fn();
  const {container,rerender}=render(
   <div style={{display:'none'}}>
    <ControlledSwap initialFrom={eth} initialTo={usdc} captureKeyboard onAmountChange={changed}/>
   </div>
  );
  fireEvent.keyDown(window,{key:'5'});
  expect(changed).not.toHaveBeenCalled();

  rerender(
   <div style={{visibility:'hidden'}}>
    <ControlledSwap initialFrom={eth} initialTo={usdc} captureKeyboard onAmountChange={changed}/>
   </div>
  );
  fireEvent.keyDown(window,{key:'5'});
  expect(changed).not.toHaveBeenCalled();
  expect(container.querySelector('.hig-swap-panel')).toBeTruthy();
 });

 it('covers boundedUnits without decimals, initial amount without price, and sameAsset with zero price',()=>{
  const noDecimals:SwapToken={id:'1-nd',symbol:'ND',name:'NoDec',chain:'Ethereum',chainId:1,balance:2};
  render(<ControlledSwap initialFrom={noDecimals} initialTo={noDecimals} limitToBalance amount='10' className='custom-swap'/>);
  expect(document.querySelector('.hig-swap-panel.custom-swap')).toBeTruthy();
  // Same asset with price undefined/0 uses units directly and receivedUsd = sameAsset ? usd : 0
  expect(screen.getByRole('textbox',{name:'From amount'})).toBeTruthy();
 });

 it('shows mac and pc shortcut hints when fine pointer with hover is available',()=>{
  mockMatchMedia(q=>q==='(hover: hover) and (pointer: fine)');
  setPlatform('MacIntel');
  const {unmount}=render(<ControlledSwap/>);
  expect(screen.getByText('⌘ F')).toBeTruthy();
  expect(screen.getByText('⌘ K')).toBeTruthy();
  unmount();

  setPlatform('Linux x86_64');
  render(<ControlledSwap/>);
  expect(screen.getByText('Ctrl F')).toBeTruthy();
  expect(screen.getByText('Ctrl K')).toBeTruthy();
 });

 it('covers limitToBalance over() with negative balance, usd mode with and without decimals, and decimals=0 paste',()=>{
  const badBalance:SwapToken={...eth,balance:-1};
  const {rerender}=render(<ControlledSwap initialFrom={badBalance} initialTo={usdc} limitToBalance/>);
  const box=()=>screen.getByRole('textbox',{name:'From amount'});
  fireEvent.keyDown(box(),{key:'1'});
  expect(box().querySelector('.hig-sr-only')?.textContent).toBe('$0');

  // USD mode with decimals defined (6)
  rerender(<SwapBlock tokens={tokens} from={eth} to={usdc} onSubmit={()=>{}} keypad='never' limitToBalance/>);
  fireEvent.keyDown(box(),{key:'5'});
  expect(box().querySelector('.hig-sr-only')?.textContent).toBe('$5');

  // USD mode with decimals undefined (falls back to 18) and over(normalized) paste guard
  const noDecEth:SwapToken={...eth,decimals:undefined};
  const onAmountChange=vi.fn();
  rerender(<SwapBlock tokens={tokens} from={noDecEth} to={usdc} onSubmit={()=>{}} onAmountChange={onAmountChange} keypad='never' limitToBalance amount='0.5'/>);
  fireEvent.keyDown(box(),{key:'1'});
  fireEvent.paste(box(),{clipboardData:{getData:()=>'999999'}});
  // Resync amount prop both within balance and exceeding balance (clamps & notifies onAmountChange)
  rerender(<SwapBlock tokens={tokens} from={noDecEth} to={usdc} onSubmit={()=>{}} onAmountChange={onAmountChange} keypad='never' limitToBalance amount='1'/>);
  rerender(<SwapBlock tokens={tokens} from={noDecEth} to={usdc} onSubmit={()=>{}} onAmountChange={onAmountChange} keypad='never' limitToBalance amount='10'/>);
  expect(onAmountChange).toHaveBeenCalledWith('2');

  // Token mode with decimals=0 pasting a decimal strips fractional part completely
  const zeroDec:SwapToken={...eth,decimals:0};
  cleanup();
  render(<SwapBlock tokens={tokens} from={zeroDec} to={usdc} denomination='token' onSubmit={()=>{}} keypad='never'/>);
  fireEvent.paste(box(),{clipboardData:{getData:()=>'12.34'}});
  expect(box().querySelector('.hig-sr-only')?.textContent).toBe('12');
 });

 it('covers switchFromMode same-mode guard, denomination toggle both directions, and changeDenomination while submitting',()=>{
  render(<ControlledSwap initialFrom={eth} initialTo={usdc}/>);
  const toggleBtns=screen.getAllByRole('button',{name:'Switch between dollars and token units'});
  // From card: usd -> token -> usd -> token
  fireEvent.click(toggleBtns[0]!);
  fireEvent.click(toggleBtns[0]!);
  fireEvent.click(toggleBtns[0]!);
  // To card: usd -> token -> usd
  fireEvent.click(toggleBtns[1]!);
  fireEvent.click(toggleBtns[1]!);

  // Now fromMode is 'token' while defaultMode is 'usd': open settings and switch default to 'token'
  // -> changeDenomination('token') calls switchFromMode('token') when mode === fromMode!
  fireEvent.click(screen.getByRole('button',{name:'Settings'}));
  fireEvent.click(screen.getByRole('radio',{name:'Units'}));
  fireEvent.click(screen.getByRole('button',{name:'Back'}));

  // Verify changeDenomination returns early while submitting
  cleanup();
  const onDenom=vi.fn();
  render(<SwapBlock tokens={tokens} from={eth} to={usdc} view='settings' submitting onDenominationChange={onDenom} onSubmit={()=>{}} keypad='never'/>);
  const unitsRadio=screen.getByRole('radio',{name:'Units'}) as HTMLInputElement;
  fireEvent.change(unitsRadio,{target:{checked:true}});
  expect(onDenom).not.toHaveBeenCalled();
 });

 it('covers reset while receiving is active',()=>{
  const onReceivingChange=vi.fn();
  render(
   <ControlledSwap
    initialFrom={eth}
    initialTo={usdc}
    receive={{address:walletAddress}}
    receiving
    onReceivingChange={onReceivingChange}
   />
  );
  fireEvent.click(screen.getByRole('button',{name:'Reset'}));
  expect(onReceivingChange).toHaveBeenCalledWith(false);
 });

 it('covers copyAddress toasted success, stale resolution, current rejection, and stale rejection',async()=>{
  const notifier=vi.fn();
  const unregister=registerNotifier(notifier);
  try{
   let resolveFirst!:()=>void;
   let rejectFirst!:(err:Error)=>void;
   let mode:'resolve'|'reject'|'pending'='resolve';
   const onCopy=vi.fn(()=>{
    if(mode==='resolve')return Promise.resolve();
    if(mode==='reject')return Promise.reject(new Error('copy failed'));
    return new Promise<void>((res,rej)=>{resolveFirst=res;rejectFirst=rej;});
   });

   const {rerender}=render(
    <SwapBlock tokens={tokens} from={eth} to={usdc} receive={{address:walletAddress,onCopy}} receiving onSubmit={()=>{}} keypad='never'/>
   );
   const copyBtn=()=>screen.getByRole('button',{name:`Copy address: ${walletAddress}`});

   // 1. Toasted success (notify returns true)
   await act(async()=>{
    fireEvent.click(copyBtn());
    await Promise.resolve();
   });
   expect(notifier).toHaveBeenCalled();
   expect(screen.getByRole('status').textContent).toBe('Address copied');

   // 2. Current rejection resets copied to ''
   mode='reject';
   await act(async()=>{
    fireEvent.click(copyBtn());
    await Promise.resolve();
   });
   expect(screen.getByRole('status').textContent).toBe('');

   // 3. Stale resolution (address changes before promise resolves -> !current())
   mode='pending';
   await act(async()=>{
    fireEvent.click(copyBtn());
    await Promise.resolve();
   });
   rerender(<SwapBlock tokens={tokens} from={eth} to={usdc} receive={{address:'0xabcdefabcdefabcdefabcdefabcdefabcdefabcd',onCopy}} receiving onSubmit={()=>{}} keypad='never'/>);
   await act(async()=>{
    resolveFirst();
    await Promise.resolve();
   });

   // 4. Stale rejection (address changes before promise rejects -> !current())
   await act(async()=>{
    fireEvent.click(screen.getByRole('button',{name:'Copy address: 0xabcdefabcdefabcdefabcdefabcdefabcdefabcd'}));
    await Promise.resolve();
   });
   rerender(<SwapBlock tokens={tokens} from={eth} to={usdc} receive={{address:walletAddress,onCopy}} receiving onSubmit={()=>{}} keypad='never'/>);
   await act(async()=>{
    rejectFirst(new Error('late fail'));
    await Promise.resolve();
   });
  }finally{
   unregister();
  }
 });

 it('covers global keyboard non-amount key and paste event with and without clipboardData',()=>{
  render(<ControlledSwap initialFrom={eth} initialTo={usdc} captureKeyboard/>);
  fireEvent.keyDown(window,{key:'a'});
  const pasteEvent=new Event('paste',{bubbles:true,cancelable:true});
  document.dispatchEvent(pasteEvent);
  expect(pasteEvent.defaultPrevented).toBe(false);

  const validPaste=new Event('paste',{bubbles:true,cancelable:true});
  Object.defineProperty(validPaste,'clipboardData',{value:{getData:()=>'42'}});
  act(()=>{
   document.dispatchEvent(validPaste);
  });
  expect(validPaste.defaultPrevented).toBe(true);
 });

 it('covers account card without balance, header with wallet/icons, slippage pill both targets, amount-area hit button, warning note, and submitting picker views',()=>{
  const accountNoBalance:SwapToken={...eth,caption:'$0 available',balance:undefined};
  const {container,rerender}=render(
   <ControlledSwap
    initialFrom={accountNoBalance}
    initialTo={usdc}
    wallet={{connected:true,address:walletAddress}}
    note='Check slippage'
    noteTone='warning'
    onSlippageChange={()=>{}}
   />
  );
  expect(screen.getByRole('note').getAttribute('data-tone')).toBe('warning');

  // Switch from to token with wallet + icon + chainIcon
  rerender(
   <SwapBlock
    tokens={tokens}
    from={eth}
    to={usdc}
    wallet={{connected:true,address:walletAddress}}
    onSlippageChange={()=>{}}
    onSubmit={()=>{}}
    keypad='never'
   />
  );
  // Click amount-area hit button to open picker
  const amountHits=container.querySelectorAll('.hig-swap-amount-area .hig-swap-hit');
  expect(amountHits.length).toBeGreaterThan(0);
  fireEvent.click(amountHits[0]!);
  expect(container.querySelector('.hig-swap-panel')?.getAttribute('data-view')).toBe('from');
  fireEvent.click(screen.getByRole('button',{name:'Back'}));

  // Click slippage pill with onSlippageChange -> opens 'slippage'
  const toCard=container.querySelector('[data-side="to"]')!;
  const slippageBtn=within(toCard as HTMLElement).getAllByRole('button').find(btn=>btn.textContent?.includes('Slippage'))!;
  fireEvent.click(slippageBtn);
  expect(container.querySelector('.hig-swap-panel')?.getAttribute('data-view')).toBe('slippage');

  // Click slippage pill WITHOUT onSlippageChange -> opens 'settings'
  cleanup();
  const {container:c2}=render(
   <SwapBlock tokens={tokens} from={eth} to={usdc} onSubmit={()=>{}} keypad='never'/>
  );
  const toCard2=c2.querySelector('[data-side="to"]')!;
  const slippageBtn2=within(toCard2 as HTMLElement).getAllByRole('button').find(btn=>btn.textContent?.includes('Slippage'))!;
  fireEvent.click(slippageBtn2);
  expect(c2.querySelector('.hig-swap-panel')?.getAttribute('data-view')).toBe('settings');

  // Picker views while submitting disable connect/disconnect/scan callbacks
  cleanup();
  const {rerender:rerenderSub}=render(
   <SwapBlock tokens={tokens} view='from' submitting onConnect={()=>{}} onDisconnect={()=>{}} onScanRecipient={()=>{}} onSubmit={()=>{}} keypad='never'/>
  );
  expect(screen.queryByRole('button',{name:'Connect wallet'})).toBeNull();
  rerenderSub(
   <SwapBlock tokens={tokens} view='to' submitting recipient='' onRecipientChange={()=>{}} onScanRecipient={()=>{}} onSubmit={()=>{}} keypad='never'/>
  );
  expect(screen.queryByRole('button',{name:'Scan address'})).toBeNull();
 });
});
