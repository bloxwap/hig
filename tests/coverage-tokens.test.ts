import {describe,expect,it} from 'vitest';
import {brandMark} from '../packages/hig/tokens/src/brand';
import {depositIcon} from '../packages/hig/tokens/src/deposit-icons';
import {primaryButtonInk,resolvePrimaryColor} from '../packages/hig/tokens/src/theme';

describe('tokens coverage',()=>{
 it('exposes brandMark geometry and fills',()=>{
  expect(brandMark.viewBox).toBe('0 0 100 100');
  expect(brandMark.paths).toHaveLength(3);
  expect(brandMark.fill.srgb).toBe('#00ff3f');
 });

 it('looks up generated deposit icons by id and returns undefined when missing',()=>{
  for(const id of ['apple-pay','cash-app','exchange','crypto','bank','blink']){
   expect(depositIcon(id)).toContain('<svg');
  }
  expect(depositIcon('nonexistent-method')).toBeUndefined();
 });

 it('resolves primary colors in sRGB and Display P3 and lifts dark button ink',()=>{
  expect(()=>resolvePrimaryColor('not-hex')).toThrow();
  expect(()=>resolvePrimaryColor(123 as unknown as string)).toThrow();
  const bright=resolvePrimaryColor('#0f3');
  expect(bright.onAction).toBe('#000000');
  expect(primaryButtonInk(bright)).toBe('#00ff33');

  const dark=resolvePrimaryColor('#000000');
  expect(dark.onAction).toBe('#ffffff');
  expect(primaryButtonInk(dark)).toBe('#808080');

  const p3Black=resolvePrimaryColor('#000000','display-p3');
  expect(p3Black.action).toBe('#000000');
  const p3Bright=resolvePrimaryColor('#00ff3f','display-p3');
  expect(p3Bright.action).toMatch(/^#[0-9a-f]{6}$/);
  expect(primaryButtonInk({action:'#102030',onAction:'#ffffff'})).toBe('#889098');
  expect(primaryButtonInk({action:'#000',onAction:'#ffffff'})).toBe('#808080');
  expect(primaryButtonInk({action:'not-hex',onAction:'#ffffff'})).toBe('not-hex');
 });
});
