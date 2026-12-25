// @vitest-environment jsdom
import React from 'react';
import {afterEach,describe,expect,it,vi} from 'vitest';
import {cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {HomeInstallCommand,PACKAGE} from '../apps/docs/components/home-install-command';

const restore:(()=>void)[]=[];
function setProp(target:object,key:PropertyKey,value:unknown){
 const had=Object.prototype.hasOwnProperty.call(target,key);
 const desc=Object.getOwnPropertyDescriptor(target,key);
 Object.defineProperty(target,key,{configurable:true,writable:true,value});
 restore.push(()=>{if(had&&desc)Object.defineProperty(target,key,desc);else delete (target as Record<PropertyKey,unknown>)[key];});
}

afterEach(()=>{cleanup();for(const undo of restore.splice(0).reverse())undo();vi.restoreAllMocks();});

describe('HomeInstallCommand',()=>{
 it('defaults to bun and switches package-manager tabs via click and keyboard',()=>{
  render(<HomeInstallCommand/>);
  const tabs=screen.getAllByRole('tab');
  expect(tabs.map(t=>t.textContent)).toEqual(['bun','npm','pnpm','yarn']);
  expect(tabs[0].getAttribute('aria-selected')).toBe('true');
  expect(tabs[0].tabIndex).toBe(0);
  expect(tabs[1].tabIndex).toBe(-1);
  expect(screen.getByRole('tabpanel').querySelector('code')?.textContent).toBe(`bun add ${PACKAGE} @bloxwap/chart`);

  fireEvent.click(tabs[1]);
  expect(tabs[1].getAttribute('aria-selected')).toBe('true');
  expect(screen.getByRole('tabpanel').querySelector('code')?.textContent).toBe(`npm install ${PACKAGE} @bloxwap/chart`);

  fireEvent.keyDown(tabs[1],{key:'ArrowRight'});
  expect(tabs[2].getAttribute('aria-selected')).toBe('true');
  expect(document.activeElement).toBe(tabs[2]);
  expect(screen.getByRole('tabpanel').querySelector('code')?.textContent).toBe(`pnpm add ${PACKAGE} @bloxwap/chart`);

  fireEvent.keyDown(tabs[2],{key:'End'});
  expect(tabs[3].getAttribute('aria-selected')).toBe('true');
  expect(screen.getByRole('tabpanel').querySelector('code')?.textContent).toBe(`yarn add ${PACKAGE} @bloxwap/chart`);

  fireEvent.keyDown(tabs[3],{key:'Home'});
  expect(tabs[0].getAttribute('aria-selected')).toBe('true');

  fireEvent.keyDown(tabs[0],{key:'ArrowLeft'});
  expect(tabs[3].getAttribute('aria-selected')).toBe('true');
 });

 it('copies the active install command and announces clipboard success and failure',async()=>{
  const writeText=vi.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('denied'));
  setProp(navigator,'clipboard',{writeText});
  render(<HomeInstallCommand/>);
  const button=screen.getByRole('button',{name:'Copy install command'});
  fireEvent.click(button);
  await waitFor(()=>expect(button.getAttribute('data-state')).toBe('ok'));
  expect(writeText).toHaveBeenCalledWith(`bun add ${PACKAGE} @bloxwap/chart`);
  expect(screen.getByRole('status').textContent).toBe('Copied to clipboard.');

  fireEvent.click(screen.getByRole('tab',{name:'npm'}));
  expect(button.getAttribute('data-state')).toBe('idle');
  fireEvent.click(button);
  await waitFor(()=>expect(button.getAttribute('data-state')).toBe('failed'));
  expect(writeText).toHaveBeenLastCalledWith(`npm install ${PACKAGE} @bloxwap/chart`);
  expect(screen.getByRole('status').classList.contains('hig-sr-only')).toBe(false);
  expect(screen.getByRole('status').textContent).toBe('Could not copy. Select the command to copy it manually.');
 });
});
