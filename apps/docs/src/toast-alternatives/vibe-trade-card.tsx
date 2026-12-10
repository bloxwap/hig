import React from 'react';
import {ArrowDown} from '@bloxwap/icons/react/arrow-down';
import {ArrowUp} from '@bloxwap/icons/react/arrow-up';
import {basePath} from '../../lib/site';
import {dualActionShape} from './toast-layout';

type MarketSymbol = 'BTC' | 'ETH' | 'SOL' | 'HYPE';
type AssetPair = readonly [MarketSymbol, MarketSymbol];

function AssetLogos({assets}: {assets: AssetPair}) {
  return <span className="vibe-trade-assets flex min-w-0 items-center">
    {assets.map(symbol => <img key={symbol} src={`${basePath}/toast-alternatives/${symbol}.svg`}
      alt={symbol} title={symbol} width={28} height={28} className="h-auto w-7 min-w-0 rounded-full"/>)}
  </span>;
}

type VibeTradeCardProps = {
  shortAssets: AssetPair;
  longAssets: AssetPair;
  onTrade: () => void;
  onClose: () => void;
};

export function VibeTradeCard({shortAssets, longAssets, onTrade, onClose}: VibeTradeCardProps) {
  const arrowCircle = 'grid size-9 shrink-0 place-items-center self-start rounded-full bg-[color-mix(in_srgb,currentColor_15%,transparent)]';
  const buttonClass = 'inline-flex h-9 min-h-(--docs-target-size) w-full items-center justify-center rounded-full px-3 text-sm font-extrabold transition-colors';
  return <div className={`${dualActionShape} toast-tone toast-tone-vibe-trade flex flex-col gap-3 bg-background/95 text-foreground`}>
    <div role="status" className="grid min-h-9 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2">
      <span className="sr-only">Vibe Trade. Short {shortAssets.join(' and ')}. Long {longAssets.join(' and ')}.</span>
      <span aria-hidden="true" className="col-start-1 flex min-w-0 items-center self-stretch gap-1">
        <span className={`${arrowCircle} text-bloxwap-pink`}><ArrowDown size={20}/></span>
        <AssetLogos assets={shortAssets}/>
      </span>
      <strong aria-hidden="true" className="whitespace-nowrap text-sm">Vibe Trade</strong>
      <span aria-hidden="true" className="flex min-w-0 items-center justify-end self-stretch gap-1">
        <AssetLogos assets={longAssets}/>
        <span className={`${arrowCircle} text-bloxwap-green`}><ArrowUp size={20}/></span>
      </span>
    </div>
    <div className="grid grid-cols-2 gap-2">
      <button type="button" className={`${buttonClass} toast-tone-button`} onClick={onTrade}>Trade</button>
      <button type="button" className={`${buttonClass} toast-secondary-button`} onClick={onClose}>Close</button>
    </div>
  </div>;
}
