const React = require('react');
const { create, act } = require('react-test-renderer');
const {
 AccessibilityInfo,
 FlatList,
 Linking,
 Modal,
 Platform,
 ScrollView,
 StyleSheet,
 Switch: RNSwitch,
 Text: RNText,
 View,
} = require('react-native');
const RN = require('react-native');

const { AddressReadout, confirmAddressRows } = require('../../packages/hig/native/src/address-readout');
const { speak } = require('../../packages/hig/native/src/announce');
const { useAsyncResult } = require('../../packages/hig/native/src/async-result');
const { buttonTint, translucent } = require('../../packages/hig/native/src/button-tint');
const { Button, IconButton, Link } = require('../../packages/hig/native/src/button');
const { Field, Input, SearchInput, TextArea } = require('../../packages/hig/native/src/field');
const { HeaderInfo } = require('../../packages/hig/native/src/header-info');
const { EyeIcon, TrendIcon } = require('../../packages/hig/native/src/icons');
const { InstallCommand } = require('../../packages/hig/native/src/install-command');
const { ListGroup, ListRow } = require('../../packages/hig/native/src/list-group');
const { MarketingHero } = require('../../packages/hig/native/src/marketing-hero');
const { Accordion, BackButton, Navigation, Pagination, Search, Tabs } = require('../../packages/hig/native/src/navigation');
const { Dialog, HelpText, Menu } = require('../../packages/hig/native/src/overlay');
const { PresetGroup } = require('../../packages/hig/native/src/preset-group');
const { HIGProvider, Raised, useBrandColors, useControllable } = require('../../packages/hig/native/src/provider');
const { Filter, SegmentedControl } = require('../../packages/hig/native/src/radio-group');
const { ScreenHeader } = require('../../packages/hig/native/src/screen-header');
const { Select } = require('../../packages/hig/native/src/select');
const { SettingSwitch } = require('../../packages/hig/native/src/setting-switch');
const {
 GestureSheetHeaderContext,
 GestureSheetSurfaceContext,
 SheetHeaderScrim,
 sheetGripStyle,
 useBlockHorizontalInset,
} = require('../../packages/hig/native/src/sheet-header-glow');
const { Slider } = require('../../packages/hig/native/src/slider');
const {
 Alert,
 Badge,
 InlineNotice,
 StatusIndicator,
 Toast,
 ToastAction,
 ToastNotice,
 toastFrame,
 useTransientNotice,
} = require('../../packages/hig/native/src/status');
const { StickyHeaderSlot, useStickyHeaderScroll } = require('../../packages/hig/native/src/sticky-header');
const { Text } = require('../../packages/hig/native/src/surface');
const { SwitchRow } = require('../../packages/hig/native/src/switch-row');
const { Switch } = require('../../packages/hig/native/src/switch');
const { WalletAddress } = require('../../packages/hig/native/src/wallet-address-core');

let root = null;

afterEach(() => {
 if (root) {
  act(() => root.unmount());
  root = null;
 }
 jest.useRealTimers();
 jest.restoreAllMocks();
});

function mount(element, options) {
 if (root) {
  act(() => root.unmount());
  root = null;
 }
 act(() => {
  root = create(element, options);
 });
 return root.root;
}

function withPlatform(os, fn) {
 const descriptor = Object.getOwnPropertyDescriptor(Platform, 'OS');
 Object.defineProperty(Platform, 'OS', { value: os, configurable: true });
 try {
  return fn();
 } finally {
  Object.defineProperty(Platform, 'OS', descriptor);
 }
}

async function withPlatformAsync(os, fn) {
 const descriptor = Object.getOwnPropertyDescriptor(Platform, 'OS');
 Object.defineProperty(Platform, 'OS', { value: os, configurable: true });
 try {
  return await fn();
 } finally {
  Object.defineProperty(Platform, 'OS', descriptor);
 }
}

function pressEvent() {
 let prevented = false;
 return {
  stopPropagation: jest.fn(),
  preventDefault: jest.fn(() => {
   prevented = true;
  }),
  isDefaultPrevented: () => prevented,
 };
}

describe('address-readout.tsx', () => {
 it('splits hex and non-hex addresses into anchored rows and renders with/without monoFontFamily', () => {
  const hexRows = confirmAddressRows('0x1234567890abcdef');
  expect(hexRows).toHaveLength(2);
  expect(hexRows[0][0]).toEqual({ text: '0x1234', anchor: true });
  expect(hexRows[0][1].anchor).toBe(false);
  expect(hexRows[1][hexRows[1].length - 1]).toEqual({ text: 'cdef', anchor: true });

  const bechRows = confirmAddressRows('bc1qxy2kgdygjrsqtzq2');
  expect(bechRows[0][0]).toEqual({ text: 'bc1q', anchor: true });
  expect(bechRows[1][bechRows[1].length - 1]).toEqual({ text: 'tzq2', anchor: true });

  const defaultTree = mount(React.createElement(AddressReadout, { address: '0x1234567890abcdef' }));
  expect(defaultTree.findAllByType(RNText).length).toBeGreaterThan(2);

  const customTree = mount(
   React.createElement(
    HIGProvider,
    { monoFontFamily: 'CustomMono' },
    React.createElement(AddressReadout, { address: 'bc1qxy2kgdygjrsqtzq2' }),
   ),
  );
  const outerStyle = StyleSheet.flatten(customTree.findAllByType(RNText)[0].props.style);
  expect(outerStyle.fontFamily).toBe('CustomMono');
 });
});

describe('announce.ts', () => {
 it('skips web and empty messages, and falls back to announceForAccessibility on android', () => {
  const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
  const originalWithOptions = AccessibilityInfo.announceForAccessibilityWithOptions;
  const withOptions = (AccessibilityInfo.announceForAccessibilityWithOptions = jest.fn());
  try {
   withPlatform('web', () => {
    speak('Ignored on web', 'info');
   });
   speak('', 'info');
   expect(announce).not.toHaveBeenCalled();
   expect(withOptions).not.toHaveBeenCalled();

   withPlatform('android', () => {
    speak('Android message', 'info');
   });
   expect(announce).toHaveBeenCalledWith('Android message');
  } finally {
   announce.mockRestore();
   AccessibilityInfo.announceForAccessibilityWithOptions = originalWithOptions;
  }
 });
});

describe('async-result.ts', () => {
 it('invalidates prior tokens when the owner changes', () => {
  let begin;
  function Probe({ owner }) {
   begin = useAsyncResult(owner);
   return null;
  }
  mount(React.createElement(Probe, { owner: 'addr-1' }));
  const isCurrent = begin();
  expect(isCurrent()).toBe(true);
  act(() => root.update(React.createElement(Probe, { owner: 'addr-2' })));
  expect(isCurrent()).toBe(false);
 });
});

describe('backdrop-blur-view.tsx', () => {
 it('handles Android view-manager lookup, missing blur peer, and available BlurView', () => {
  // Android with view manager present, but optional peer throws on require
  let androidHasConfig;
  let androidJson;
  jest.isolateModules(() => {
   const IsoReact = require('react');
   const { create: isoCreate, act: isoAct } = require('react-test-renderer');
   const rn = require('react-native');
   const osDesc = Object.getOwnPropertyDescriptor(rn.Platform, 'OS');
   const origHasConfig = rn.UIManager.hasViewManagerConfig;
   Object.defineProperty(rn.Platform, 'OS', { value: 'android', configurable: true });
   androidHasConfig = jest.fn(() => true);
   rn.UIManager.hasViewManagerConfig = androidHasConfig;
   jest.doMock(
    '@react-native-community/blur',
    () => {
     throw new Error('not installed');
    },
    { virtual: true },
   );
   try {
    const { BackdropBlur: AndroidBackdropBlur } = require('../../packages/hig/native/src/backdrop-blur-view');
    let isoRoot;
    isoAct(() => {
     isoRoot = isoCreate(IsoReact.createElement(AndroidBackdropBlur));
    });
    androidJson = isoRoot.toJSON();
    isoAct(() => isoRoot.unmount());
   } finally {
    Object.defineProperty(rn.Platform, 'OS', osDesc);
    rn.UIManager.hasViewManagerConfig = origHasConfig;
    jest.dontMock('@react-native-community/blur');
   }
  });
  expect(androidHasConfig).toHaveBeenCalledWith('AndroidBlurView');
  expect(androidJson).toBeNull();

  // iOS with view manager and peer available
  let iosHasConfig;
  let renderedProps;
  jest.isolateModules(() => {
   const IsoReact = require('react');
   const { create: isoCreate, act: isoAct } = require('react-test-renderer');
   const rn = require('react-native');
   const MockBlurView = function MockBlurView(props) {
    return IsoReact.createElement(rn.View, { testID: 'mock-blur', ...props });
   };
   const osDesc = Object.getOwnPropertyDescriptor(rn.Platform, 'OS');
   const origHasConfig = rn.UIManager.hasViewManagerConfig;
   Object.defineProperty(rn.Platform, 'OS', { value: 'ios', configurable: true });
   iosHasConfig = jest.fn(() => true);
   rn.UIManager.hasViewManagerConfig = iosHasConfig;
   jest.doMock(
    '@react-native-community/blur',
    () => ({ BlurView: MockBlurView }),
    { virtual: true },
   );
   try {
    const { BackdropBlur: AvailableBackdropBlur } = require('../../packages/hig/native/src/backdrop-blur-view');
    let isoRoot;
    isoAct(() => {
     isoRoot = isoCreate(IsoReact.createElement(AvailableBackdropBlur));
    });
    renderedProps = isoRoot.root.findByProps({ testID: 'mock-blur' }).props;
    isoAct(() => isoRoot.unmount());
   } finally {
    Object.defineProperty(rn.Platform, 'OS', osDesc);
    rn.UIManager.hasViewManagerConfig = origHasConfig;
    jest.dontMock('@react-native-community/blur');
   }
  });
  expect(iosHasConfig).toHaveBeenCalledWith('BlurView');
  expect(renderedProps.blurType).toBe('dark');
  expect(renderedProps.blurAmount).toBe(20);
 });
});

describe('backdrop-blur-view.web.tsx', () => {
 it('renders blur when matchMedia is absent or false, and returns null when reduced transparency matches', () => {
  const { BackdropBlur: WebBackdropBlur } = require('../../packages/hig/native/src/backdrop-blur-view.web.tsx');
  const descriptor = Object.getOwnPropertyDescriptor(global, 'matchMedia');
  try {
   delete global.matchMedia;
   mount(React.createElement(WebBackdropBlur));
   expect(root.toJSON()).not.toBeNull();

   global.matchMedia = jest.fn(() => ({ matches: false }));
   mount(React.createElement(WebBackdropBlur));
   expect(root.toJSON()).not.toBeNull();

   global.matchMedia = jest.fn(() => ({ matches: true }));
   mount(React.createElement(WebBackdropBlur));
   expect(root.toJSON()).toBeNull();
  } finally {
   if (descriptor) Object.defineProperty(global, 'matchMedia', descriptor);
   else delete global.matchMedia;
  }
 });
});

describe('button-tint.ts & button.tsx', () => {
 it('handles invalid colors in translucent/buttonTint/halo, pressed styles, IconButton style fn, and Link/Button web+error paths', async () => {
  expect(translucent('not-a-color', 0.5)).toBeUndefined();
  expect(translucent('#00ff3f', 2)).toBe('#00ff3fff');
  expect(translucent('#00ff3f', -1)).toBe('#00ff3f00');
  expect(translucent('#00ff3f', Number.NaN)).toBe('#00ff3f00');
  expect(translucent('green', 2)).toBe('rgba(0,128,0,1)');
  expect(translucent('green', Number.NaN)).toBe('rgba(0,128,0,0)');
  expect(buttonTint('not-a-color')).toBe('transparent');

  // Button halo undefined branch via unparseable market color + pressed style opacity (enabled & disabled)
  const haloTree = mount(
   React.createElement(
    HIGProvider,
    { marketColors: { up: 'not-a-color' } },
    React.createElement(
     React.Fragment,
     null,
     React.createElement(Button, { intent: 'up', glow: true, testID: 'glow-btn' }, 'Go'),
     React.createElement(Button, { disabled: true, testID: 'disabled-btn' }, 'Off'),
     React.createElement(
      IconButton,
      { label: 'Info', testID: 'icon-btn', style: ({ pressed }) => ({ marginLeft: pressed ? 4 : 0 }) },
      React.createElement(Text, null, 'i'),
     ),
    ),
   ),
  );
  const glowPressable = haloTree.findAll(n => n.props?.testID === 'glow-btn' && typeof n.props?.style === 'function')[0];
  const pressedStyle = StyleSheet.flatten(glowPressable.props.style({ pressed: true }));
  expect(pressedStyle.opacity).toBe(0.85);
  expect(pressedStyle.boxShadow).toBeUndefined();

  const disabledPressable = haloTree.findAll(n => n.props?.testID === 'disabled-btn' && typeof n.props?.style === 'function')[0];
  expect(StyleSheet.flatten(disabledPressable.props.style({ pressed: true })).opacity).toBe(1);

  const iconPressable = haloTree.findAll(n => n.props?.testID === 'icon-btn' && typeof n.props?.style === 'function' && n.props?.accessibilityRole === 'button')[0];
  expect(StyleSheet.flatten(iconPressable.props.style({ pressed: true })).marginLeft).toBe(4);

  // Button href rejection with default onError fallback & Link web href + preventDefault + rejection without onError
  const openURL = jest.spyOn(Linking, 'openURL').mockRejectedValue(new Error('blocked'));
  try {
   const btnTree = mount(React.createElement(Button, { href: 'https://example.com' }, 'Open'));
   const btnPressable = btnTree.findAll(n => n.props?.accessibilityRole === 'link' && typeof n.props?.onPress === 'function')[0];
   await act(async () => {
    btnPressable.props.onPress(pressEvent());
    await Promise.resolve();
   });
   expect(openURL).toHaveBeenCalledWith('https://example.com');

   await withPlatformAsync('web', async () => {
    const linkTree = mount(
     React.createElement(
      React.Fragment,
      null,
      React.createElement(Link, { href: 'https://example.com/a', testID: 'web-link' }, 'Docs'),
      React.createElement(Link, { href: 'https://example.com/b', disabled: true, testID: 'web-link-disabled' }, 'Disabled'),
     ),
    );
    const webLink = linkTree.findAll(n => n.props?.testID === 'web-link' && n.props?.accessibilityRole === 'link' && typeof n.props?.onPress === 'function')[0];
    const disabledLink = linkTree.findAll(n => n.props?.testID === 'web-link-disabled' && n.props?.accessibilityRole === 'link' && typeof n.props?.onPress === 'function')[0];
    expect(webLink.props.href).toBe('https://example.com/a');
    expect(disabledLink.props.href).toBeUndefined();

    const ev = pressEvent();
    await act(async () => {
     webLink.props.onPress(ev);
     await Promise.resolve();
    });
    expect(ev.preventDefault).toHaveBeenCalledTimes(1);
   });
  } finally {
   openURL.mockRestore();
  }
 });
});

describe('field.tsx', () => {
 it('covers required default copy, iOS positive description announcement, TextArea, prefix layout/disabled/web RTL+LTR, and SearchInput refs/web/pressed clear', () => {
  const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
  try {
   // Default en.required + iOS positive description change announcement
   withPlatform('ios', () => {
    mount(
     React.createElement(
      Field,
      { label: 'Handle', required: true, description: 'Checking', descriptionTone: 'positive' },
      React.createElement(TextArea, { value: 'hello', testID: 'ta' }),
     ),
    );
    expect(announce).not.toHaveBeenCalled();
    act(() =>
     root.update(
      React.createElement(
       Field,
       { label: 'Handle', required: true, description: 'Available', descriptionTone: 'positive' },
       React.createElement(TextArea, { value: 'hello', testID: 'ta' }),
      ),
     ),
    );
    expect(announce).toHaveBeenCalledWith('Available');
   });
  } finally {
   announce.mockRestore();
  }

  // Prefix disabled + repeated onLayout with same width + web LTR/RTL for Input and SearchInput
  const disabledPrefixTree = mount(
   React.createElement(
    Field,
    { label: 'Handle', disabled: true },
    React.createElement(Input, { prefix: '@', testID: 'pref' }),
   ),
  );
  const prefixText = disabledPrefixTree.findByProps({ testID: 'pref-prefix' });
  expect(StyleSheet.flatten(prefixText.props.style).opacity).toBe(0.5);
  act(() => prefixText.props.onLayout({ nativeEvent: { layout: { width: 12 } } }));
  act(() => prefixText.props.onLayout({ nativeEvent: { layout: { width: 12 } } }));

  withPlatform('web', () => {
   for (const direction of ['ltr', 'rtl']) {
    const webTree = mount(
     React.createElement(
      HIGProvider,
      { direction },
      React.createElement(
       React.Fragment,
       null,
       React.createElement(Input, { prefix: '$', testID: `in-${direction}` }),
       React.createElement(SearchInput, {
        value: 'btc',
        onClear: jest.fn(),
        testID: `search-${direction}`,
       }),
      ),
     ),
    );
    const clearBtn = webTree.findByProps({ testID: `search-${direction}-clear` });
    expect(StyleSheet.flatten(clearBtn.props.style({ pressed: true })).opacity).toBe(0.6);
   }
  });

  // SearchInput ref attachment and cleanup: object ref, callback ref without cleanup, callback ref with cleanup
  const createNodeMock = () => ({ focus: jest.fn() });

  const objRef = React.createRef();
  mount(React.createElement(SearchInput, { value: 'a', onClear: jest.fn(), ref: objRef }), { createNodeMock });
  expect(objRef.current).not.toBeNull();
  act(() => root.unmount());
  root = null;
  expect(objRef.current).toBeNull();

  const cbCalls = [];
  mount(
   React.createElement(SearchInput, {
    value: 'a',
    onClear: jest.fn(),
    ref: node => {
     cbCalls.push(node);
    },
   }),
   { createNodeMock },
  );
  expect(cbCalls).toHaveLength(1);
  act(() => root.unmount());
  root = null;
  expect(cbCalls[cbCalls.length - 1]).toBeNull();

  const cleanupSpy = jest.fn();
  mount(
   React.createElement(SearchInput, {
    value: 'a',
    onClear: jest.fn(),
    ref: () => cleanupSpy,
   }),
   { createNodeMock },
  );
  act(() => root.unmount());
  root = null;
  expect(cleanupSpy).toHaveBeenCalledTimes(1);
 });
});

describe('header-info.tsx', () => {
 it('toggles popover, closes on popover press, and supports warning/negative tones and RTL', () => {
  const tree = mount(React.createElement(HeaderInfo, { label: 'About' }, 'Default info'));
  expect(tree.findAllByProps({ testID: 'header-info-popover' })).toHaveLength(0);
  const trigger = tree.findAll(n => n.props.testID === 'header-info' && typeof n.props.onPress === 'function')[0];
  act(() => trigger.props.onPress(pressEvent()));
  const popover = tree.findAll(n => n.props.testID === 'header-info-popover' && typeof n.props.onPress === 'function')[0];
  expect(StyleSheet.flatten(popover.props.style).right).toBe(0);
  act(() => popover.props.onPress());
  expect(tree.findAllByProps({ testID: 'header-info-popover' })).toHaveLength(0);

  const warnTree = mount(
   React.createElement(
    HIGProvider,
    { direction: 'rtl' },
    React.createElement(HeaderInfo, { label: 'Warn', tone: 'warning', testID: 'warn' }, 'Be careful'),
   ),
  );
  const warnTrigger = warnTree.findAll(n => n.props.testID === 'warn' && typeof n.props.onPress === 'function')[0];
  act(() => warnTrigger.props.onPress(pressEvent()));
  const warnPopover = warnTree.findAll(n => n.props.testID === 'warn-popover' && typeof n.props.onPress === 'function')[0];
  expect(StyleSheet.flatten(warnPopover.props.style).left).toBe(0);

  const negTree = mount(
   React.createElement(HeaderInfo, { label: 'Error', tone: 'negative', testID: 'neg' }, 'Critical'),
  );
  const negTrigger = negTree.findAll(n => n.props.testID === 'neg' && typeof n.props.onPress === 'function')[0];
  act(() => negTrigger.props.onPress(pressEvent()));
  expect(negTree.findAll(n => n.props.testID === 'neg-popover').length).toBeGreaterThan(0);
 });
});

describe('icons.tsx', () => {
 it('renders EyeIcon and TrendIcon in both directions', () => {
  mount(
   React.createElement(
    React.Fragment,
    null,
    React.createElement(EyeIcon, { color: '#fafafa' }),
    React.createElement(TrendIcon, { color: '#00ff3f', direction: 'up' }),
    React.createElement(TrendIcon, { color: '#ff479c', direction: 'down' }),
   ),
  );
  expect(root.toJSON()).toHaveLength(3);
 });
});

describe('install-command.tsx', () => {
 it('shows default and overridden error toast when onCopy rejects', async () => {
  const runReject = async providerProps => {
   const tree = mount(
    React.createElement(
     HIGProvider,
     providerProps,
     React.createElement(InstallCommand, {
      command: 'npm i @bloxwap/hig',
      onCopy: () => Promise.reject(new Error('clipboard unavailable')),
     }),
    ),
   );
   const btn = tree.findByType(Button);
   await act(async () => {
    btn.props.onPress(pressEvent());
    await Promise.resolve();
    await Promise.resolve();
   });
   return JSON.stringify(root.toJSON());
  };

  expect(await runReject({})).toContain('Copy failed');
  expect(await runReject({ messages: { copyFailed: 'Copy errored' } })).toContain('Copy errored');
 });
});

describe('list-group.tsx', () => {
 it('covers untitled/no-testID variants, element titles, numeric/element accessories, pressed action, grouped value node, and toggle row value', () => {
  const onSelect = jest.fn();
  const onAction = jest.fn();
  const onToggle = jest.fn();

  const tree = mount(
   React.createElement(
    React.Fragment,
    null,
    // No testID + element title + no accessory + no action
    React.createElement(
     ListGroup,
     { title: React.createElement(Text, null, 'Solo Element Title'), intro: React.createElement(Text, null, 'Intro') },
     React.createElement(ListRow, { label: 'Selected', selected: true }),
     React.createElement(ListRow, { label: 'External', onSelect, disclosure: 'external' }),
     React.createElement(ListRow, { label: 'Toggle', checked: false, onCheckedChange: onToggle, value: 'Off' }),
     React.createElement(ListRow, {
      label: 'Grouped',
      accessibilityLabel: 'Grouped item',
      value: React.createElement(View, null),
      trailing: React.createElement(View, null),
     }),
    ),
    // Element title + action only (no accessory)
    React.createElement(
     ListGroup,
     { title: React.createElement(Text, null, 'Action Element Title'), action: { label: 'Edit', onSelect: onAction } },
     React.createElement(ListRow, { label: 'Row' }),
    ),
    // Numeric accessory
    React.createElement(
     ListGroup,
     { title: 'Counts', titleAccessory: 5, action: { label: 'Clear', onSelect: onAction } },
     React.createElement(ListRow, { label: 'One' }),
    ),
    // Non-text element accessory (empty plainText -> joined heading accessibilityLabel undefined)
    React.createElement(
     ListGroup,
     { title: 'Iconic', titleAccessory: React.createElement(View, null) },
     React.createElement(ListRow, { label: 'Two' }),
    ),
   ),
  );

  const actionPressable = tree.findAll(n => n.props?.accessibilityLabel === 'Edit' && typeof n.props?.style === 'function')[0];
  expect(StyleSheet.flatten(actionPressable.props.style({ pressed: true })).opacity).toBe(0.6);
 });
});

describe('marketing-hero.tsx', () => {
 it('renders title, description, and CTA link', () => {
  mount(
   React.createElement(MarketingHero, {
    title: 'Trade faster',
    description: 'Zero clutter',
    href: 'https://example.com',
    cta: 'Get started',
   }),
  );
  const json = JSON.stringify(root.toJSON());
  expect(json).toContain('Trade faster');
  expect(json).toContain('Zero clutter');
  expect(json).toContain('Get started');
 });
});

describe('navigation.tsx', () => {
 it('covers Tabs fallback/disabled/pressed, Accordion initial open + reducedMotion close + pressed, WindowedNavigation onLayout, Pagination previous + default copy, Search loading, and BackButton', () => {
  // Tabs: all disabled (no defaultValue), controlled missing value, uncontrolled invalid defaultValue -> falls back to first enabled, disabled press & pressed style
  const allDisabled = [
   { value: 'a', label: 'A', content: React.createElement(Text, null, 'A'), disabled: true },
  ];
  mount(React.createElement(Tabs, { label: 'AllOff', items: allDisabled }));
  mount(React.createElement(Tabs, { label: 'UncontrolledAllOff', items: allDisabled, defaultValue: 'missing' }));

  const mixed = [
   { value: 'a', label: 'A', content: React.createElement(Text, null, 'A'), disabled: true },
   { value: 'b', label: 'B', content: React.createElement(Text, null, 'B') },
   { value: 'c', label: 'C', content: React.createElement(Text, null, 'C') },
  ];
  mount(React.createElement(Tabs, { label: 'ControlledMissing', items: mixed, value: 'missing' }));

  const onTabChange = jest.fn();
  const tabTree = mount(
   React.createElement(Tabs, { label: 'Fallback', items: mixed, defaultValue: 'a', onValueChange: onTabChange }),
  );
  expect(onTabChange).toHaveBeenCalledWith('b');
  const tabs = tabTree.findAll(n => n.props.accessibilityRole === 'tab' && typeof n.props.style === 'function');
  // Disabled tab onPress does nothing; enabled tab switches and has pressed opacity 0.85
  act(() => tabs[0].props.onPress());
  expect(StyleSheet.flatten(tabs[0].props.style({ pressed: false })).opacity).toBe(0.5);
  expect(StyleSheet.flatten(tabs[2].props.style({ pressed: true })).opacity).toBe(0.85);
  act(() => tabs[2].props.onPress());
  expect(onTabChange).toHaveBeenLastCalledWith('c');

  // Accordion: initially open, reducedMotion close (sets Animated.Value to 0), pressed opacity
  const accTree = mount(
   React.createElement(
    HIGProvider,
    { reducedMotion: true },
    React.createElement(Accordion, { title: 'FAQ', open: true }, React.createElement(Text, null, 'Answer')),
   ),
  );
  const accBtn = accTree.findAll(n => n.props.accessibilityRole === 'button' && typeof n.props.style === 'function')[0];
  expect(StyleSheet.flatten(accBtn.props.style({ pressed: true })).opacity).toBe(0.85);
  act(() =>
   root.update(
    React.createElement(
     HIGProvider,
     { reducedMotion: true },
     React.createElement(Accordion, { title: 'FAQ', open: false }, React.createElement(Text, null, 'Answer')),
    ),
   ),
  );

  // WindowedNavigation onLayout
  const navItems = Array.from({ length: 60 }, (_, i) => ({
   id: `n-${i}`,
   label: `Item ${i}`,
   onNavigate: jest.fn(),
  }));
  const navTree = mount(React.createElement(Navigation, { label: 'Sections', items: navItems }));
  act(() => navTree.findByType(FlatList).props.onLayout({ nativeEvent: { layout: { height: 400 } } }));

  // Pagination: default en.pageOf + Previous button
  const onPageChange = jest.fn();
  const pageTree = mount(React.createElement(Pagination, { page: 2, total: 5, onPageChange }));
  const pageButtons = pageTree.findAllByType(Button);
  act(() => pageButtons[0].props.onPress(pressEvent()));
  expect(onPageChange).toHaveBeenCalledWith(1);

  // Search loading (default & custom message) + BackButton default copy
  mount(React.createElement(Search, { query: 'btc', onQueryChange: jest.fn(), results: [], loading: true }));
  expect(JSON.stringify(root.toJSON())).toContain('Searching');
  mount(
   React.createElement(
    HIGProvider,
    { messages: { searching: 'Looking up...' } },
    React.createElement(Search, { query: 'btc', onQueryChange: jest.fn(), results: [], loading: true }),
   ),
  );
  expect(JSON.stringify(root.toJSON())).toContain('Looking up...');

  const onBack = jest.fn();
  const backTree = mount(React.createElement(BackButton, { onBack }));
  act(() => backTree.findByType(Button).props.onPress(pressEvent()));
  expect(onBack).toHaveBeenCalledTimes(1);
 });
});

describe('overlay.tsx', () => {
 it('covers focusNative edge cases, stale rAF guard, onShow while closed, concentric=false, Close press, disabled Menu item, and HelpText', () => {
  const handleSpy = jest.spyOn(RN, 'findNodeHandle').mockReturnValue(null);
  const focusSpy = jest.spyOn(AccessibilityInfo, 'setAccessibilityFocus').mockImplementation(() => {});
  let queuedRaf = null;
  const rafSpy = jest.spyOn(global, 'requestAnimationFrame').mockImplementation(cb => {
   queuedRaf = cb;
   return 77;
  });
  const cafSpy = jest.spyOn(global, 'cancelAnimationFrame').mockImplementation(() => {});
  try {
   // onShow on web (early return) + onShow when open=false (if(latest.current.open) false)
   withPlatform('web', () => {
    const webTree = mount(
     React.createElement(
      Dialog,
      { open: true, onOpenChange: jest.fn(), title: 'Web', initialFocusRef: { current: { _nativeTag: 1 } } },
      null,
     ),
    );
    act(() => webTree.findByType(Modal).props.onShow());
   });
   expect(focusSpy).not.toHaveBeenCalled();

   // Closed dialog onShow + non-concentric + null findNodeHandle
   const onOpenChange = jest.fn();
   const tree = mount(
    React.createElement(
     Dialog,
     { open: false, onOpenChange, title: 'Closed', concentric: false, initialFocusRef: { current: { _nativeTag: 2 } } },
     null,
    ),
   );
   act(() => tree.findByType(Modal).props.onShow());
   expect(handleSpy).not.toHaveBeenCalled();

   // Open dialog -> onShow hits findNodeHandle returning null -> press Close button -> close without returnFocusRef (target=null)
   act(() =>
    root.update(
     React.createElement(
      Dialog,
      { open: true, onOpenChange, title: 'Open', concentric: false, initialFocusRef: { current: { _nativeTag: 2 } } },
      null,
     ),
    ),
   );
   act(() => tree.findByType(Modal).props.onShow());
   expect(handleSpy).toHaveBeenCalled();
   expect(focusSpy).not.toHaveBeenCalled();

   const closeBtn = tree.findByType(Button);
   act(() => closeBtn.props.onPress(pressEvent()));
   expect(onOpenChange).toHaveBeenCalledWith(false);

   // Close without returnFocusRef -> schedules rAF -> invoke rAF -> hits returnFocusRef?.current ?? null -> !target return
   act(() =>
    root.update(
     React.createElement(
      Dialog,
      { open: false, onOpenChange, title: 'Open', concentric: false },
      null,
     ),
    ),
   );
   expect(typeof queuedRaf).toBe('function');
   const firstRaf = queuedRaf;
   queuedRaf = null;
   act(() => firstRaf(0));
   expect(focusSpy).not.toHaveBeenCalled();

   // Reopen -> close -> reopen with child firing queued rAF during render (before effect cancels it) -> !latest.current.open is false
   let triggerDuringRender = false;
   function RaceChild() {
    if (triggerDuringRender && queuedRaf) {
     const fn = queuedRaf;
     queuedRaf = null;
     fn(0);
    }
    return null;
   }
   const raceTree = mount(
    React.createElement(
     Dialog,
     { open: true, onOpenChange, title: 'Race', returnFocusRef: { current: { _nativeTag: 5 } } },
     React.createElement(RaceChild),
    ),
   );
   void raceTree;
   act(() =>
    root.update(
     React.createElement(
      Dialog,
      { open: false, onOpenChange, title: 'Race', returnFocusRef: { current: { _nativeTag: 5 } } },
      React.createElement(RaceChild),
     ),
    ),
   );
   expect(typeof queuedRaf).toBe('function');
   triggerDuringRender = true;
   act(() =>
    root.update(
     React.createElement(
      Dialog,
      { open: true, onOpenChange, title: 'Race', returnFocusRef: { current: { _nativeTag: 5 } } },
      React.createElement(RaceChild),
     ),
    ),
   );
   expect(focusSpy).not.toHaveBeenCalled();
  } finally {
   handleSpy.mockRestore();
   focusSpy.mockRestore();
   rafSpy.mockRestore();
   cafSpy.mockRestore();
  }

  // Menu with disabled item directly invoked + HelpText
  const disabledSelect = jest.fn();
  const menuTree = mount(
   React.createElement(
    React.Fragment,
    null,
    React.createElement(Menu, {
     label: 'More',
     items: [{ label: 'Locked', disabled: true, onSelect: disabledSelect }],
    }),
    React.createElement(HelpText, null, 'Extra guidance'),
   ),
  );
  const buttons = menuTree.findAllByType(Button);
  act(() => buttons.find(b => b.props.children === 'More').props.onPress(pressEvent()));
  const locked = menuTree.findAllByType(Button).find(b => b.props.children === 'Locked');
  act(() => locked.props.onPress(pressEvent()));
  expect(disabledSelect).not.toHaveBeenCalled();
  expect(JSON.stringify(root.toJSON())).toContain('Extra guidance');
 });
});

describe('preset-group.tsx', () => {
 it('supports up/down selectedIntent and empty options', () => {
  mount(
   React.createElement(
    React.Fragment,
    null,
    React.createElement(PresetGroup, {
     label: 'Long',
     options: [{ value: '1', label: '1x' }],
     value: '1',
     selectedIntent: 'up',
    }),
    React.createElement(PresetGroup, {
     label: 'Short',
     options: [{ value: '1', label: '1x' }],
     value: '1',
     selectedIntent: 'down',
    }),
    React.createElement(PresetGroup, { label: 'Empty', options: [] }),
   ),
  );
  expect(root.toJSON()).toHaveLength(3);
 });
});

describe('provider.tsx', () => {
 it('swallows isReduceMotionEnabled rejection, supports Raised(false), useBrandColors, and suppresses ownership warning in production', async () => {
  const originalQuery = AccessibilityInfo.isReduceMotionEnabled;
  const originalSub = AccessibilityInfo.addEventListener;
  const remove = jest.fn();
  AccessibilityInfo.addEventListener = jest.fn(() => ({ remove }));
  AccessibilityInfo.isReduceMotionEnabled = jest.fn(() => Promise.reject(new Error('unavailable')));
  let brandColors;
  function Probe() {
   brandColors = useBrandColors();
   return null;
  }
  try {
   await act(async () => {
    root = create(
     React.createElement(
      HIGProvider,
      null,
      React.createElement(Raised, { raised: false }, React.createElement(Probe)),
     ),
    );
    await Promise.resolve();
    await Promise.resolve();
   });
   expect(brandColors.action).toBeTruthy();
   act(() => root.unmount());
   root = null;
  } finally {
   AccessibilityInfo.isReduceMotionEnabled = originalQuery;
   AccessibilityInfo.addEventListener = originalSub;
  }

  // Ownership change under NODE_ENV === 'production' suppresses console.warn
  const prevEnv = process.env.NODE_ENV;
  const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
  function Owner({ value }) {
   useControllable(value, 'a');
   return null;
  }
  try {
   process.env.NODE_ENV = 'production';
   mount(React.createElement(Owner, { value: 'a' }));
   act(() => root.update(React.createElement(Owner, { value: undefined })));
   expect(warn).not.toHaveBeenCalled();
  } finally {
   process.env.NODE_ENV = prevEnv;
   warn.mockRestore();
  }
 });
});

describe('radio-group.tsx', () => {
 it('covers SegmentedControl web LTR/RTL anchor and Filter bleed, onScroll, left/visible reveal, and non-activate action', () => {
  withPlatform('web', () => {
   for (const direction of ['ltr', 'rtl']) {
    const segTree = mount(
     React.createElement(
      HIGProvider,
      { direction },
      React.createElement(SegmentedControl, {
       label: 'Side',
       value: 'buy',
       options: [
        { value: 'buy', label: 'Buy' },
        { value: 'sell', label: 'Sell' },
       ],
      }),
     ),
    );
    const layoutView = segTree.findAllByType(View).find(v => typeof v.props.onLayout === 'function');
    act(() => layoutView.props.onLayout({ nativeEvent: { layout: { width: 200 } } }));
   }
  });

  const scrollTo = jest.fn();
  const CustomScroll = React.forwardRef(function CustomScroll(props, ref) {
   React.useImperativeHandle(ref, () => ({ scrollTo }));
   return React.createElement(ScrollView, props);
  });
  const filterTree = mount(
   React.createElement(Filter, {
    label: 'Category',
    value: 'a',
    bleed: 16,
    scrollComponent: CustomScroll,
    options: [
     { value: 'a', label: 'Alpha' },
     { value: 'b', label: 'Beta' },
    ],
   }),
  );
  const scroller = filterTree.findByType(ScrollView);
  const chips = filterTree.findAll(n => n.props?.accessibilityRole === 'radio' && typeof n.props?.onAccessibilityAction === 'function');

  // Non-activate accessibility action is ignored
  act(() => chips[1].props.onAccessibilityAction({ nativeEvent: { actionName: 'escape' } }));

  // Viewport width = 200, offset = 0; chip 'a' at x=30, width=50 -> fully visible -> x === null -> no scroll
  act(() => scroller.props.onLayout({ nativeEvent: { layout: { width: 200 } } }));
  act(() => chips[0].props.onLayout({ nativeEvent: { layout: { x: 30, width: 50 } } }));
  expect(scrollTo).not.toHaveBeenCalled();

  // Scroll right to offset=120, then chip 'a' (x=30, bleed=16 -> 14 < 120) reveals to left edge
  act(() => scroller.props.onScroll({ nativeEvent: { contentOffset: { x: 120 } } }));
  act(() => chips[0].props.onLayout({ nativeEvent: { layout: { x: 30, width: 50 } } }));
  expect(scrollTo).toHaveBeenCalledWith({ x: 14, animated: false });
 });
});

describe('screen-header.tsx & sheet-header-glow.tsx', () => {
 it('renders SheetHeaderScrim fallbacks, RTL back rotation, useBlockHorizontalInset in sheet, and sheetGripStyle', () => {
  expect(sheetGripStyle('#00ff3f').backgroundColor).toBe('#00ff3f');

  let inset;
  function InsetProbe() {
   inset = useBlockHorizontalInset();
   return null;
  }

  // 1. sheetSurface provided + RTL back icon + useBlockHorizontalInset inside sheet
  mount(
   React.createElement(
    HIGProvider,
    { direction: 'rtl' },
    React.createElement(
     GestureSheetHeaderContext.Provider,
     { value: 'default' },
     React.createElement(
      GestureSheetSurfaceContext.Provider,
      { value: '#111111' },
      React.createElement(InsetProbe),
      React.createElement(ScreenHeader, {
       title: 'Sheet',
       stickyHeader: true,
       scrolled: true,
       onBack: jest.fn(),
      }),
     ),
    ),
   ),
  );
  expect(inset).toBe(0);

  // 2. stickyHeaderBackground fallback
  mount(
   React.createElement(
    GestureSheetHeaderContext.Provider,
    { value: 'default' },
    React.createElement(ScreenHeader, {
     title: 'Sheet',
     stickyHeader: true,
     scrolled: true,
     stickyHeaderBackground: '#222222',
    }),
   ),
  );

  // 3. colors.background fallback + direct SheetHeaderScrim
  mount(
   React.createElement(
    GestureSheetHeaderContext.Provider,
    { value: 'default' },
    React.createElement(ScreenHeader, { title: 'Sheet', stickyHeader: true, scrolled: true }),
    React.createElement(SheetHeaderScrim, { backdrop: '#0a0a0a' }),
   ),
  );
  expect(root.toJSON()).toBeTruthy();
 });
});

describe('select.tsx', () => {
 it('covers all-disabled options, controlled/uncontrolled fallback, choose copy, and LongSelect repeat selection', () => {
  // All options disabled -> first ?? ''
  mount(
   React.createElement(Select, {
    label: 'Empty',
    options: [{ value: 'a', label: 'A', disabled: true }],
   }),
  );

  // Controlled invalid value -> default en.choose & custom messages.choose
  mount(
   React.createElement(Select, {
    label: 'Pick',
    value: 'missing',
    options: [{ value: 'a', label: 'A' }],
   }),
  );
  expect(JSON.stringify(root.toJSON())).toContain('Choose');

  mount(
   React.createElement(
    HIGProvider,
    { messages: { choose: 'Pick one' } },
    React.createElement(Select, {
     label: 'Pick',
     value: 'missing',
     options: [{ value: 'a', label: 'A' }],
    }),
   ),
  );
  expect(JSON.stringify(root.toJSON())).toContain('Pick one');

  // Uncontrolled invalid defaultValue -> falls back to first enabled via useEffect
  const onChange = jest.fn();
  mount(
   React.createElement(Select, {
    label: 'Pick',
    defaultValue: 'missing',
    onValueChange: onChange,
    options: [
     { value: 'a', label: 'A', disabled: true },
     { value: 'b', label: 'B' },
    ],
   }),
  );
  expect(onChange).toHaveBeenCalledWith('b');

  // LongSelect (>50 options) pressing already-selected option hits choose(value) when value === current
  const longOptions = Array.from({ length: 55 }, (_, i) => ({ value: `v-${i}`, label: `Opt ${i}` }));
  const longChange = jest.fn();
  const longTree = mount(
   React.createElement(Select, {
    label: 'Many',
    value: 'v-0',
    onValueChange: longChange,
    options: longOptions,
   }),
  );
  act(() => longTree.findByType(Button).props.onPress(pressEvent()));
  const firstRadio = longTree.findAll(n => n.props.accessibilityRole === 'radio' && typeof n.props.onPress === 'function')[0];
  act(() => firstRadio.props.onPress());
  expect(longChange).not.toHaveBeenCalled();
 });
});

describe('setting-switch.tsx', () => {
 it('renders without testID alongside a labelAccessory', () => {
  const tree = mount(
   React.createElement(SettingSwitch, {
    label: 'Alerts',
    checked: false,
    onCheckedChange: jest.fn(),
    labelAccessory: React.createElement(Text, null, 'New'),
   }),
  );
  expect(tree.findAllByType(View).length).toBeGreaterThan(0);
 });
});

describe('slider.tsx', () => {
 it('covers unknown accessibility action, enabled backend onValueChange, and all web keyboard interactions', () => {
  const onChange = jest.fn();
  const nativeTree = mount(
   React.createElement(Slider, { label: 'Vol', value: 20, min: 0, max: 100, step: 5, onValueChange: onChange }),
  );
  const adjustable = nativeTree.findAll(n => n.props.accessibilityRole === 'adjustable' && n.props.onAccessibilityAction)[0];
  act(() => adjustable.props.onAccessibilityAction({ nativeEvent: { actionName: 'activate' } }));
  expect(onChange).not.toHaveBeenCalled();

  const backend = nativeTree.findAll(n => typeof n.props.onValueChange === 'function' && n.props.minimumValue === 0)[0];
  act(() => backend.props.onValueChange(40));
  expect(onChange).toHaveBeenCalledWith(40);

  // Web slider: enabled keyboard shortcuts + unknown key + disabled keyboard ignore
  withPlatform('web', () => {
   const webChange = jest.fn();
   const webTree = mount(
    React.createElement(Slider, { label: 'Vol', value: 50, min: 0, max: 100, step: 2, onValueChange: webChange }),
   );
   const webBackend = webTree.findAll(n => typeof n.props.onKeyDown === 'function')[0];
   expect(webBackend.props.tabIndex).toBe(0);

   const keys = [
    ['Home', 0],
    ['End', 100],
    ['ArrowRight', 52],
    ['ArrowUp', 52],
    ['ArrowLeft', 48],
    ['ArrowDown', 48],
    ['PageUp', 70],
    ['PageDown', 30],
   ];
   for (const [key, expected] of keys) {
    webChange.mockClear();
    const preventDefault = jest.fn();
    act(() => webBackend.props.onKeyDown({ key, preventDefault }));
    expect(preventDefault).toHaveBeenCalledTimes(1);
    expect(webChange).toHaveBeenCalledWith(expected);
   }
   webChange.mockClear();
   const noopPrevent = jest.fn();
   act(() => webBackend.props.onKeyDown({ key: 'Enter', preventDefault: noopPrevent }));
   expect(noopPrevent).not.toHaveBeenCalled();
   expect(webChange).not.toHaveBeenCalled();

   const disabledWebTree = mount(
    React.createElement(Slider, { label: 'Vol', value: 50, disabled: true, onValueChange: webChange }),
   );
   const disabledBackend = disabledWebTree.findAll(n => typeof n.props.onKeyDown === 'function')[0];
   expect(disabledBackend.props.tabIndex).toBe(-1);
   act(() => disabledBackend.props.onKeyDown({ key: 'ArrowRight', preventDefault: noopPrevent }));
   expect(webChange).not.toHaveBeenCalled();
  });
 });
});

describe('status.tsx', () => {
 it('covers Badge neutral dot, Android Alert live regions, InlineNotice testID, toastFrame, ToastNotice variants, ToastAction, Toast web live region, useTransientNotice, and unknown StatusIndicator state', () => {
  // Badge neutral dot
  mount(React.createElement(Badge, { dot: true }, 'Neutral'));
  expect(JSON.stringify(root.toJSON())).toContain('Neutral');

  // Android Alert polite & assertive live regions (skips iOS speak)
  withPlatform('android', () => {
   const errTree = mount(React.createElement(Alert, { title: 'Err', severity: 'error' }, 'Failed'));
   expect(errTree.findAll(n => n.props.accessibilityLiveRegion === 'assertive').length).toBeGreaterThan(0);
   const infoTree = mount(React.createElement(Alert, { title: 'Info', severity: 'info' }, 'Ready'));
   expect(infoTree.findAll(n => n.props.accessibilityLiveRegion === 'polite').length).toBeGreaterThan(0);
  });

  // InlineNotice with testID
  const noticeTree = mount(
   React.createElement(InlineNotice, { testID: 'inline-n', title: 'Heads up', description: 'Check fee' }),
  );
  expect(noticeTree.findByProps({ testID: 'inline-n-title' })).toBeTruthy();
  expect(noticeTree.findByProps({ testID: 'inline-n-body' })).toBeTruthy();

  // toastFrame defaults, accent, described, stacked, and non-hex color
  const defaultFrame = toastFrame({ info: '#35b5ff', background: '#0a0a0a' }, {});
  expect(defaultFrame.style.borderRadius).toBe(9999);
  const nonHexFrame = toastFrame({ info: 'rgb(10, 20, 30)', background: '#0a0a0a' }, {});
  expect(nonHexFrame.style.boxShadow).toBeUndefined();
  const describedFrame = toastFrame({ up: '#00ff3f', background: '#0a0a0a' }, { accent: 'up', described: true });
  expect(describedFrame.style.borderRadius).toBe(16);
  const stackedFrame = toastFrame({ info: '#35b5ff', background: '#0a0a0a' }, { stacked: true });
  expect(stackedFrame.style.borderRadius).toBe(32);

  // ToastNotice variants + ToastAction (primary, secondary, standalone, non-string children) + non-hex alphaOf
  const onPress = jest.fn();
  const onDismiss = jest.fn();
  const onAct = jest.fn();
  mount(
   React.createElement(
    HIGProvider,
    { marketColors: { up: 'rgb(0, 200, 0)' } },
    React.createElement(
     React.Fragment,
     null,
     // Minimal inline, default severity, no onDismiss, icon=null, hug=true
     React.createElement(ToastNotice, { message: 'Saved', icon: null, hug: true }),
     // Inline with non-hex accent (exercises alphaOf non-hex fallback in tile)
     React.createElement(ToastNotice, { message: 'Market up', accent: 'up' }),
     // Inline with onDismiss (default messages), description, onPress with pressName & hug
     React.createElement(ToastNotice, {
      message: 'Filled',
      description: 'Order executed',
      onDismiss,
      onPress,
      pressName: 'Inspect order',
      hug: true,
     }),
     // Inline with onPress without pressName & hug=false
     React.createElement(ToastNotice, { message: 'Open me', onPress }),
     // Stacked with no actions, with onDismiss, hug=true, onPress
     React.createElement(ToastNotice, {
      message: 'Stacked plain',
      layout: 'stacked',
      onDismiss,
      onPress,
      hug: true,
     }),
     // Stacked with only primary action
     React.createElement(ToastNotice, {
      message: 'Stacked primary',
      layout: 'stacked',
      action: React.createElement(ToastAction, { onPress: onAct }, 'Retry'),
     }),
     // Stacked with only secondaryAction
     React.createElement(ToastNotice, {
      message: 'Stacked secondary',
      secondaryAction: React.createElement(ToastAction, { onPress: onAct }, 'Ignore'),
     }),
     // Stacked with both primary and secondary actions
     React.createElement(ToastNotice, {
      message: 'Stacked both',
      action: React.createElement(ToastAction, { onPress: onAct }, 'Confirm'),
      secondaryAction: React.createElement(ToastAction, { onPress: onAct }, 'Cancel'),
     }),
     // Standalone ToastAction outside ToastActionContext with element children
     React.createElement(ToastAction, { onPress: onAct }, React.createElement(Text, null, 'Node action')),
    ),
   ),
  );

  // ToastNotice with custom provider messages for dismissNotice & dismiss
  mount(
   React.createElement(
    HIGProvider,
    { messages: { dismiss: 'Hide', dismissNotice: (msg, label) => `${label}: ${msg}` } },
    React.createElement(ToastNotice, { message: 'Note', onDismiss }),
   ),
  );

  // Toast with closable: false
  mount(
   React.createElement(Toast, {
    notices: [{ id: 'c1', message: 'Sticky', severity: 'info', closable: false }],
    onDismiss,
   }),
  );

  // Toast web live-region timer: normal fire, rapid replace clearing previous timer, removal before timer fires, unmount cleanup
  jest.useFakeTimers();
  try {
   withPlatform('web', () => {
    const webToast = mount(
     React.createElement(Toast, { notices: [{ id: 'w1', message: 'First', severity: 'info' }] }),
    );
    // Replace before 25ms -> clears timer.current
    act(() =>
     root.update(React.createElement(Toast, { notices: [{ id: 'w2', message: 'Second', severity: 'info' }] })),
    );
    // Advance 25ms -> announces 'Second'
    act(() => jest.advanceTimersByTime(30));
    expect(webToast.findAll(n => n.props.accessibilityLiveRegion === 'polite')[0].props.children).toBe('Second');

    // Add w3 then clear notices before 25ms -> timer fires when previous.current no longer matches delta.next
    act(() =>
     root.update(React.createElement(Toast, { notices: [{ id: 'w3', message: 'Third', severity: 'info' }] })),
    );
    act(() => root.update(React.createElement(Toast, { notices: [] })));
    act(() => jest.advanceTimersByTime(30));

    // Add w4 then unmount before 25ms -> cleanup clears pending timer
    act(() =>
     root.update(React.createElement(Toast, { notices: [{ id: 'w4', message: 'Fourth', severity: 'info' }] })),
    );
    act(() => root.unmount());
    root = null;
   });

   // useTransientNotice: replace active timer, dismiss, and call show after unmount
   let api;
   function NoticeHost() {
    api = useTransientNotice(1000);
    return React.createElement(Text, null, api.notice ? api.notice.message : 'none');
   }
   mount(React.createElement(NoticeHost));
   act(() => api.show('First'));
   act(() => api.show('Second', 'warning'));
   expect(api.notice.message).toBe('Second');
   act(() => api.dismiss());
   expect(api.notice).toBeNull();
   const staleShow = api.show;
   act(() => root.unmount());
   root = null;
   staleShow('After unmount');
  } finally {
   jest.useRealTimers();
  }

  // StatusIndicator unknown runtime state fallback
  mount(React.createElement(StatusIndicator, { label: 'Feed', state: 'custom-state' }));
  expect(JSON.stringify(root.toJSON())).toContain('custom-state');
 });
});

describe('sticky-header.tsx', () => {
 it('covers missing contentOffset, duplicate scroll state, StickyHeaderSlot defaults, and PinnedScrim/SheetHeaderScrim backdrop fallbacks', () => {
  let scrollApi;
  const onScroll = jest.fn();
  function ScrollProbe() {
   scrollApi = useStickyHeaderScroll(onScroll);
   return null;
  }
  mount(React.createElement(ScrollProbe));
  act(() => scrollApi.onScroll({ nativeEvent: {} }));
  expect(scrollApi.scrolled).toBe(false);
  act(() => scrollApi.onScroll({ nativeEvent: { contentOffset: { y: 0 } } }));
  expect(scrollApi.scrolled).toBe(false);
  act(() => scrollApi.onScroll({ nativeEvent: { contentOffset: { y: 10 } } }));
  expect(scrollApi.scrolled).toBe(true);
  act(() => scrollApi.onScroll({ nativeEvent: { contentOffset: { y: 20 } } }));
  expect(scrollApi.scrolled).toBe(true);
  expect(onScroll).toHaveBeenCalledTimes(4);

  // Default horizontalInset on StickyHeaderSlot + inSheet scrolled with/without pinned across all 3 backdrop fallbacks
  const header = React.createElement(Text, null, 'Header');
  const pinned = React.createElement(Text, null, 'Pinned');

  mount(React.createElement(StickyHeaderSlot, { header, scrolled: false }));

  for (const withPinned of [true, false]) {
   mount(
    React.createElement(
     GestureSheetHeaderContext.Provider,
     { value: 'default' },
     React.createElement(
      GestureSheetSurfaceContext.Provider,
      { value: '#111111' },
      React.createElement(StickyHeaderSlot, { header, pinned: withPinned ? pinned : undefined, scrolled: true }),
     ),
    ),
   );
   mount(
    React.createElement(
     GestureSheetHeaderContext.Provider,
     { value: 'default' },
     React.createElement(StickyHeaderSlot, {
      header,
      pinned: withPinned ? pinned : undefined,
      background: '#222222',
      scrolled: true,
     }),
    ),
   );
   mount(
    React.createElement(
     GestureSheetHeaderContext.Provider,
     { value: 'default' },
     React.createElement(StickyHeaderSlot, { header, pinned: withPinned ? pinned : undefined, scrolled: true }),
    ),
   );
  }
 });
});

describe('surface.tsx', () => {
 it('covers scriptFont exact/cached/nearest/invalid/tie-break/empty lookups, caption-only size, and fontWeight normal', () => {
  const koFonts = { 400: 'KR-400', 700: 'KR-700', 300: '', invalid: 'KR-Bad' };
  const tieFonts = { '400.5': 'Tie-High', '399.5': 'Tie-Low' };
  const emptyFonts = {};

  const tree = mount(
   React.createElement(
    React.Fragment,
    null,
    React.createElement(
     HIGProvider,
     { fontFamiliesByScript: { ko: koFonts } },
     React.createElement(
      React.Fragment,
      null,
      // Exact match (400 via 'normal')
      React.createElement(Text, { testID: 'exact', style: { fontWeight: 'normal' } }, '안녕'),
      // Nearest fallback (600 -> 700), populates cache
      React.createElement(Text, { testID: 'near-1', style: { fontWeight: '600' } }, '안녕'),
      // Cached lookup (600 -> 700 from WeakMap cache)
      React.createElement(Text, { testID: 'cached', style: { fontWeight: '600' } }, '안녕'),
      // Different uncached weight on same table (500 -> 400, cache exists so !c is false, g < d and g > d)
      React.createElement(Text, { testID: 'near-2', style: { fontWeight: '500' } }, '안녕'),
      // Equal distance tie where later key has larger v (550 equidistant from 400 and 700 -> picks 400; v<n false)
      React.createElement(Text, { testID: 'tie-asc', style: { fontWeight: '550' } }, '안녕'),
      // Non-numeric requested weight (Number.isNaN(t) -> g = 0)
      React.createElement(Text, { testID: 'nan-w', style: { fontWeight: 'heavy' } }, '안녕'),
      // Caption without muted tone
      React.createElement(Text, { testID: 'caption', size: 'caption' }, 'Small'),
     ),
    ),
    // Tie-break where later key has smaller numeric weight (v < n true)
    React.createElement(
     HIGProvider,
     { fontFamiliesByScript: { ko: tieFonts } },
     React.createElement(Text, { testID: 'tie-desc', style: { fontWeight: '400' } }, '안녕'),
    ),
    // Empty companion table -> Number.isFinite(n) false -> undefined
    React.createElement(
     HIGProvider,
     { fontFamiliesByScript: { ko: emptyFonts } },
     React.createElement(Text, { testID: 'empty-table', style: { fontWeight: '600' } }, '안녕'),
    ),
   ),
  );

  const fontOf = id => StyleSheet.flatten(tree.findAllByType(RNText).find(n => n.props.testID === id).props.style).fontFamily;
  expect(fontOf('exact')).toBe('KR-400');
  expect(fontOf('near-1')).toBe('KR-700');
  expect(fontOf('cached')).toBe('KR-700');
  expect(fontOf('near-2')).toBe('KR-400');
  expect(fontOf('tie-asc')).toBe('KR-400');
  expect(fontOf('nan-w')).toBe('KR-400');
  expect(fontOf('tie-desc')).toBe('Tie-Low');
  expect(fontOf('empty-table')).toBeUndefined();
  expect(StyleSheet.flatten(tree.findAllByType(RNText).find(n => n.props.testID === 'caption').props.style).fontSize).toBe(12);
 });
});

describe('switch-row.tsx & switch.tsx', () => {
 it('covers non-space web keydown on SwitchRow/Switch, disabled Switch press, web disabled opacity, web RTL thumb, and native RNSwitch onValueChange', () => {
  withPlatform('web', () => {
   const rowChange = jest.fn();
   const rowTree = mount(
    React.createElement(
     SwitchRow,
     { label: 'Row', checked: false, onCheckedChange: rowChange },
     React.createElement(Text, null, 'Row'),
    ),
   );
   const rowPressable = rowTree.findAll(n => n.props.accessibilityRole === 'switch' && typeof n.props.onKeyDown === 'function')[0];
   act(() => rowPressable.props.onKeyDown({ key: 'Enter', preventDefault: jest.fn(), stopPropagation: jest.fn() }));
   expect(rowChange).not.toHaveBeenCalled();

   const swChange = jest.fn();
   const webSwTree = mount(
    React.createElement(
     HIGProvider,
     { direction: 'rtl' },
     React.createElement(
      React.Fragment,
      null,
      React.createElement(Switch, { label: 'RTL', checked: true, onCheckedChange: swChange, testID: 'rtl-sw' }),
      React.createElement(Switch, { label: 'Off', disabled: true, onCheckedChange: swChange, testID: 'dis-sw' }),
     ),
    ),
   );
   const rtlSw = webSwTree.findAll(n => n.props.testID === 'rtl-sw' && typeof n.props.onKeyDown === 'function')[0];
   act(() => rtlSw.props.onKeyDown({ key: 'Enter', preventDefault: jest.fn() }));
   const disSw = webSwTree.findAll(n => n.props.testID === 'dis-sw' && typeof n.props.onPress === 'function')[0];
   expect(StyleSheet.flatten(disSw.props.style).opacity).toBe(0.5);
   act(() => disSw.props.onPress());
   expect(swChange).not.toHaveBeenCalled();
  });

  // Native Switch: enabled RNSwitch onValueChange
  const nativeChange = jest.fn();
  const nativeTree = mount(
   React.createElement(Switch, { label: 'Sound', checked: false, onCheckedChange: nativeChange }),
  );
  act(() => nativeTree.findByType(RNSwitch).props.onValueChange(true));
  expect(nativeChange).toHaveBeenCalledWith(true);
 });
});

describe('wallet-address-core.tsx', () => {
 it('applies pressed opacity when copyable pressable is pressed', () => {
  const tree = mount(
   React.createElement(WalletAddress, {
    address: '0x1234567890abcdef1234567890abcdef12345678',
    qr: React.createElement(View, null),
    onCopy: jest.fn(),
   }),
  );
  const copyPressable = tree.findAll(n => n.props.testID === 'wallet-address-copy' && typeof n.props.style === 'function')[0];
  expect(StyleSheet.flatten(copyPressable.props.style({ pressed: true })).opacity).toBe(0.8);
 });
});
