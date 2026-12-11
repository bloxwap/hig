'use client';

import {useEffect, useId, useState} from 'react';

export const PACKAGE = '@bloxwap/hig';
const packages = `${PACKAGE} @bloxwap/chart`;

const managers = [
  {name: 'bun', command: `bun add ${packages}`},
  {name: 'npm', command: `npm install ${packages}`},
  {name: 'pnpm', command: `pnpm add ${packages}`},
  {name: 'yarn', command: `yarn add ${packages}`},
];

function CopyIcon() {
  return <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>;
}

function CheckIcon() {
  return <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M20 6 9 17l-5-5"/></svg>;
}

/** Package-manager tabs and a copyable install command, matching the Bloxwap font and sfx landing pages. */
export function HomeInstallCommand() {
  const id = useId();
  const [selected, setSelected] = useState(0);
  const [state, setState] = useState<'idle' | 'ok' | 'failed'>('idle');
  const {command} = managers[selected]!;

  useEffect(() => {
    if (state === 'idle') return;
    const timer = window.setTimeout(() => setState('idle'), state === 'ok' ? 2000 : 5000);
    return () => window.clearTimeout(timer);
  }, [state]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(command);
      setState('ok');
    } catch {
      setState('failed');
    }
  }

  return <div className="package-install">
    <div className="seg seg--mono" role="tablist" aria-label="Package manager">
      {managers.map(({name}, index) => <button
        key={name}
        type="button"
        role="tab"
        id={`${id}-tab-${index}`}
        aria-controls={`${id}-command`}
        aria-selected={selected === index}
        tabIndex={selected === index ? 0 : -1}
        onClick={() => { setSelected(index); setState('idle'); }}
        onKeyDown={(event) => {
          let next: number;
          if (event.key === 'ArrowRight') next = (index + 1) % managers.length;
          else if (event.key === 'ArrowLeft') next = (index + managers.length - 1) % managers.length;
          else if (event.key === 'Home') next = 0;
          else if (event.key === 'End') next = managers.length - 1;
          else return;
          event.preventDefault();
          setSelected(next);
          setState('idle');
          document.getElementById(`${id}-tab-${next}`)?.focus();
        }}
      >{name}</button>)}
    </div>
    <div className="install-command" role="tabpanel" id={`${id}-command`} aria-labelledby={`${id}-tab-${selected}`} tabIndex={0}>
      <span className="install-prompt" aria-hidden="true">$</span>
      <code>{command}</code>
      <button
        type="button"
        className="hig-button hig-icon-button copy-btn"
        data-intent="ghost"
        data-state={state}
        aria-label="Copy install command"
        title={state === 'ok' ? 'Copied!' : 'Copy install command'}
        onClick={copy}
      >
        {state === 'ok' ? <CheckIcon/> : <CopyIcon/>}
      </button>
    </div>
    <span role="status" className={state === 'failed' ? 'copy-failure' : 'hig-sr-only'}>
      {state === 'ok' ? 'Copied to clipboard.' : state === 'failed' ? 'Could not copy. Select the command to copy it manually.' : ''}
    </span>
  </div>;
}
