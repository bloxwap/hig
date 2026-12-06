import {describe,expect,it} from 'vitest';
import {chainsOf,testAmount,trimNumber,type SwapToken} from '../packages/hig/react/src/blocks/swap/shared';
import {accountRows,accountSectionTotal} from '../packages/hig/react/src/blocks/account-block';
import {filterAssets} from '../packages/hig/react/src/blocks/assets-block';

describe('blocks pure helpers coverage',()=>{
 it('covers trimNumber default digits, explicit digits, and non-finite inputs',()=>{
  expect(trimNumber(1.230000)).toBe('1.23');
  expect(trimNumber(1.23456,2)).toBe('1.23');
  expect(trimNumber(Number.POSITIVE_INFINITY)).toBe('0');
  expect(trimNumber(Number.NaN,4)).toBe('0');
 });

 it('covers testAmount without price and chainsOf with string chainIcon',()=>{
  const noPrice:SwapToken={id:'1-tok',symbol:'TOK',name:'Token',chain:'Ethereum',chainId:1,balance:100,chainIcon:'https://example.com/eth.png'};
  expect(testAmount(noPrice)).toBe(1);
  expect(testAmount({...noPrice,price:null})).toBe(1);
  expect(chainsOf([noPrice])).toEqual([{chainId:1,name:'Ethereum',icon:'https://example.com/eth.png'}]);
 });

 it('covers accountRows uniform-value branch sorting by name',()=>{
  const result=accountRows([
   {id:'usdc',name:'USD Coin',symbol:'USDC',value:10},
   {id:'z',name:'Zeta',symbol:'ZET',value:50},
   {id:'a',name:'Alpha',symbol:'ALP',value:50},
  ]);
  expect(result.pinned.id).toBe('usdc');
  expect(result.rest.map(asset=>asset.id)).toEqual(['a','z']);
  expect(accountSectionTotal({id:'s',title:'Spot',assets:[{id:'a',name:'A',symbol:'A',value:10}]})).toBe(10);
 });

 it('covers filterAssets empty sections short-circuit',()=>{
  expect(filterAssets([{id:'btc',name:'Bitcoin',symbol:'BTC',category:'crypto'}],[])).toEqual([]);
  expect(filterAssets([{id:'btc',name:'Bitcoin',symbol:'BTC',category:'crypto'}],[{id:'crypto',label:'Crypto'}],{category:'missing'})).toEqual([]);
 });
});
