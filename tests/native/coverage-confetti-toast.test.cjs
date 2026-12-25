/**
 * Coverage tests for confetti.tsx and toast.tsx.
 */
const React = require('react');
const { create, act } = require('react-test-renderer');
const RN = require('react-native');

const mockUI = { timings: [], reactions: [], animations: [], cancels: [] };

jest.mock('react-native-reanimated', () => {
  const React = require('react'), RN = require('react-native');
  const shared = initial => {
    const ref = React.useRef(null);
    if (ref.current === null) {
      let current = initial;
      ref.current = {
        get value() { return current; },
        set value(next) {
          if (next && next.__animation) {
            mockUI.animations.push({ from: current, to: next.to, kind: next.kind, config: next.config });
            current = next.to;
          } else {
            current = next;
          }
        },
      };
    }
    return ref.current;
  };
  return {
    __esModule: true,
    default: { View: RN.View, Text: RN.Text, createAnimatedComponent: component => component },
    cancelAnimation: value => mockUI.cancels.push(value),
    Easing: { linear: 'linear', bezier: (...points) => points },
    ReduceMotion: { Always: 'always', System: 'system', Never: 'never' },
    runOnJS: fn => fn,
    useSharedValue: shared,
    useAnimatedStyle: updater => ({ __style: updater }),
    useAnimatedProps: updater => updater(),
    withTiming: (to, config, done) => {
      mockUI.timings.push({ to, config, done });
      return { __animation: true, kind: 'timing', to, config };
    },
    withSpring: (to, config) => ({ __animation: true, kind: 'spring', to, config }),
    useAnimatedReaction: (prepare, react) => {
      const ref = React.useRef({ previous: null });
      ref.current.prepare = prepare;
      ref.current.react = react;
      React.useEffect(() => {
        const reaction = ref.current;
        mockUI.reactions.push(reaction);
        return () => {
          const idx = mockUI.reactions.indexOf(reaction);
          if (idx >= 0) mockUI.reactions.splice(idx, 1);
        };
      }, []);
    },
  };
});

jest.mock('react-native-gesture-handler', () => {
  const pan = () => {
    const gesture = { config: {}, handlers: {} };
    for (const name of ['enabled', 'activeOffsetX', 'activeOffsetY']) {
      gesture[name] = value => { gesture.config[name] = value; return gesture; };
    }
    for (const name of ['onBegin', 'onStart', 'onChange', 'onEnd', 'onFinalize']) {
      gesture[name] = handler => { gesture.handlers[name] = handler; return gesture; };
    }
    return gesture;
  };
  return {
    Gesture: { Pan: pan },
    GestureDetector: function GestureDetector({ children }) { return children; },
  };
});

const { GestureDetector } = require('react-native-gesture-handler');
const { HIGProvider } = require('../../packages/hig/native/src/provider');
const { Confetti, confetti } = require('../../packages/hig/native/src/confetti');
const { Toaster, toast, dismissToast } = require('../../packages/hig/native/src/toast');

const h = React.createElement;
let root;
const swapped = [];
const swap = (object, name, value) => { swapped.push([object, name, object[name]]); object[name] = value; };

beforeEach(() => {
  let seed = 0x9e3779b9;
  jest.spyOn(Math, 'random').mockImplementation(() => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  });
});

afterEach(() => {
  if (root) act(() => root.unmount());
  root = null;
  act(() => dismissToast());
  act(() => confetti.reset());
  mockUI.timings.length = 0;
  mockUI.reactions.length = 0;
  mockUI.animations.length = 0;
  mockUI.cancels.length = 0;
  jest.useRealTimers();
  jest.restoreAllMocks();
  for (const [object, name, value] of swapped.splice(0)) object[name] = value;
  RN.AccessibilityInfo.isReduceMotionEnabled.mockImplementation(() => Promise.resolve(false));
});

const tick = async () => {
  await act(async () => {
    for (let i = 0; i < 6; i++) await Promise.resolve();
  });
};

const flush = () => act(() => {
  for (let pass = 0; pass < 3; pass++) {
    for (const reaction of [...mockUI.reactions]) {
      const next = reaction.prepare();
      reaction.react(next, reaction.previous);
      reaction.previous = next;
    }
  }
});

describe('confetti.tsx coverage', () => {
  it('handles waiting queue overflow (>8 bursts before ready), rejected isReduceMotionEnabled, and stale end() callback', async () => {
    RN.AccessibilityInfo.isReduceMotionEnabled.mockImplementation(() => Promise.reject(new Error('unavailable')));
    act(() => { root = create(h(HIGProvider, null, h(Confetti, { testID: 'confetti' }))); });
    // Before ready: queue 9 bursts -> the 9th resolves immediately when waiting.length >= 8
    const promises = [];
    act(() => {
      for (let i = 0; i < 9; i++) promises.push(confetti({ particleCount: 1 }));
    });
    await expect(promises[8]).resolves.toBeUndefined();

    // Let rejected isReduceMotionEnabled settle -> hits catch `() => known(false)` -> begin()
    await tick();
    expect(mockUI.timings.length).toBeGreaterThanOrEqual(8);

    // Capture completion callback, reset everything, then invoke stale done(true)
    // Hits end(): current.some(...) false branch AND pending.current.get(id) falsy branch
    const staleDone = mockUI.timings[0].done;
    act(() => confetti.reset());
    act(() => staleDone(true));
    await Promise.all(promises);
  });

  it('re-enters ready effect via React.Activity without re-querying reduced motion', async () => {
    const Activity = React.Activity;
    if (Activity) {
      act(() => {
        root = create(h(HIGProvider, null, h(Activity, { mode: 'visible' }, h(Confetti, { testID: 'confetti' }))));
      });
      await tick();
      const callsBefore = RN.AccessibilityInfo.isReduceMotionEnabled.mock.calls.length;
      act(() => {
        root.update(h(HIGProvider, null, h(Activity, { mode: 'hidden' }, h(Confetti, { testID: 'confetti' }))));
      });
      act(() => {
        root.update(h(HIGProvider, null, h(Activity, { mode: 'visible' }, h(Confetti, { testID: 'confetti' }))));
      });
      await tick();
      expect(RN.AccessibilityInfo.isReduceMotionEnabled.mock.calls.length).toBe(callsBefore);
    }
  });

  it('maps unparseable colors to 0 in Android CanvasPieces', async () => {
    let AndroidConfetti, androidConfetti;
    try {
      jest.isolateModules(() => {
        jest.doMock('react', () => React);
        const InnerRN = require('react-native');
        const osDescriptor = Object.getOwnPropertyDescriptor(InnerRN.Platform, 'OS');
        const origHasConfig = InnerRN.UIManager.hasViewManagerConfig;
        Object.defineProperty(InnerRN.Platform, 'OS', { value: 'android', configurable: true });
        InnerRN.UIManager.hasViewManagerConfig = name => name === 'HIGConfettiCanvas';
        try {
          ({ Confetti: AndroidConfetti, confetti: androidConfetti } = require('../../packages/hig/native/src/confetti'));
        } finally {
          Object.defineProperty(InnerRN.Platform, 'OS', osDescriptor);
          InnerRN.UIManager.hasViewManagerConfig = origHasConfig;
        }
      });
      await act(async () => { root = create(h(AndroidConfetti)); });
      await tick();
      let burstPromise;
      act(() => { burstPromise = androidConfetti({ particleCount: 2, colors: ['not-a-color'] }); });
      const canvases = root.root.findAll(node => node.type === 'HIGConfettiCanvas');
      expect(canvases).toHaveLength(1);
      expect(canvases[0].props.burst.colors).toEqual([0]);
      act(() => androidConfetti.reset());
      await burstPromise;
    } finally {
      if (root) { act(() => root.unmount()); root = null; }
    }
  });
});

describe('toast.tsx coverage', () => {
  it('covers rejected isScreenReaderEnabled, missing testID, and non-positive Toaster duration fallback', async () => {
    swap(RN.AccessibilityInfo, 'isScreenReaderEnabled', () => Promise.reject(new Error('unavailable')));
    act(() => { root = create(h(HIGProvider, null, h(Toaster, { duration: 0 }))); });
    await tick();
    // Toast without testID and with Toaster duration={0} (falls back to TOAST_DURATION)
    act(() => { toast('No testID'); });
    const cards = root.root.findAll(node => typeof node.props.onLayout === 'function');
    expect(cards.length).toBeGreaterThan(0);
    act(() => { cards[0].props.onLayout({ nativeEvent: { layout: { width: 200, height: 48 } } }); });
    flush();
  });

  it('covers double leave (already leaving), unplaced exit reaction, reducedMotion exit, horizontal swipe dismiss, reducedMotion swipe cancel, and post-exit pan guards', () => {
    jest.useFakeTimers();
    act(() => {
      root = create(h(HIGProvider, { reducedMotion: false }, h(Toaster, { testID: 't', position: 'bottom-right' })));
    });
    const cards = () => root.root.findAll(node => node.props.testID === 't-toast' && typeof node.type === 'string');
    const gestures = () => root.root.findAllByType(GestureDetector).map(node => node.props.gesture);

    // 1. Unplaced card dismissed before stack reaction runs -> hits `if (!placed) return;`
    act(() => { toast('Unplaced'); });
    act(() => { cards()[0].props.onLayout({ nativeEvent: { layout: { width: 200, height: 50 } } }); });
    act(() => { dismissToast(); });
    flush();
    act(() => { jest.advanceTimersByTime(300); });

    // 2. Double-close on a measured card -> second close hits `if (!entry || entry.leaving) return;`
    //    AND pan onChange with axis===0 (before onStart), then post-leave onChange & onEnd (phase===2)
    act(() => { toast('Close twice'); });
    act(() => { cards()[0].props.onLayout({ nativeEvent: { layout: { width: 200, height: 50 } } }); });
    flush();
    const g = gestures()[0];
    act(() => { g.handlers.onChange({ translationX: 10, translationY: 0 }); });
    const closeBtn = root.root.findAll(node => node.props.accessibilityLabel === 'Dismiss Close twice' && typeof node.props.onPress === 'function')[0];
    act(() => { closeBtn.props.onPress({ stopPropagation() {}, preventDefault() {}, isDefaultPrevented: () => false }); });
    flush();
    act(() => { closeBtn.props.onPress({ stopPropagation() {}, preventDefault() {}, isDefaultPrevented: () => false }); });
    act(() => { g.handlers.onChange({ translationX: 20, translationY: 0 }); });
    act(() => { g.handlers.onEnd({ velocityX: 0, velocityY: 0 }, true); });
    act(() => { jest.advanceTimersByTime(300); });

    // 3. Horizontal swipe dismiss (bottom-right allows right swipe) -> hits horizontal size.value.width & dragX withTiming
    act(() => { toast('Swipe right'); });
    act(() => { cards()[0].props.onLayout({ nativeEvent: { layout: { width: 220, height: 50 } } }); });
    flush();
    const gRight = gestures()[0];
    act(() => {
      gRight.handlers.onBegin();
      gRight.handlers.onStart({ translationX: 10, translationY: 0 });
      gRight.handlers.onChange({ translationX: 80, translationY: 0 });
      gRight.handlers.onEnd({ velocityX: 600, velocityY: 0 }, true);
      gRight.handlers.onFinalize();
    });
    act(() => { jest.advanceTimersByTime(300); });

    // 4. Reduced motion: swipe cancel (ReduceMotion.Always) and programmatic exit (FADE, skips y timing)
    act(() => {
      root.update(h(HIGProvider, { reducedMotion: true }, h(Toaster, { testID: 't', position: 'bottom-right' })));
    });
    act(() => { toast('Reduced exit'); });
    act(() => { cards()[0].props.onLayout({ nativeEvent: { layout: { width: 200, height: 50 } } }); });
    flush();
    const gRed = gestures()[0];
    act(() => {
      gRed.handlers.onBegin();
      gRed.handlers.onStart({ translationX: 10, translationY: 0 });
      gRed.handlers.onChange({ translationX: 12, translationY: 0 });
      gRed.handlers.onEnd({ velocityX: 0, velocityY: 0 }, true);
      gRed.handlers.onFinalize();
    });
    act(() => { dismissToast(); });
    flush();
    act(() => { jest.advanceTimersByTime(300); });
  });

  it('covers server snapshot via renderToStaticMarkup', () => {
    const { renderToStaticMarkup } = require('react-dom/server');
    expect(renderToStaticMarkup(h(HIGProvider, null, h(Toaster)))).toBe('');
  });

  it('covers NotificationVariant gallery presentations in ToastNotice and Toaster', () => {
    const { ToastNotice, ToastAction } = require('../../packages/hig/native/src/status');
    const onDismiss = jest.fn();
    const onPress = jest.fn();
    act(() => {
      root = create(h(HIGProvider, null, h(RN.View, null,
        h(ToastNotice, { variant: 'notification-pill', message: 'Pill plain' }),
        h(ToastNotice, { variant: 'notification-pill', message: 'Pill desc', description: 'Sub', onDismiss }),
        h(ToastNotice, { variant: 'notification-pill', message: 'Pill press', onPress, onDismiss }),
        h(ToastNotice, { variant: 'inline-action', message: 'Inline', action: h(ToastAction, { onPress }, 'Go'), onDismiss }),
        h(ToastNotice, { variant: 'dual-action', message: 'Dual', action: h(ToastAction, { onPress }, 'Yes'), secondaryAction: h(ToastAction, { onPress }, 'No'), onPress }),
        h(ToastNotice, { variant: 'dismissible-panel', message: 'Panel', description: 'Details', action: h(ToastAction, { onPress }, 'Open'), onDismiss }),
        h(ToastNotice, { variant: 'dismissible-panel', message: 'Panel no dismiss' }),
        h(Toaster, { testID: 'tv' }),
      )));
    });
    act(() => {
      toast('Pill toast', { variant: 'notification-pill', description: 'Detail' });
      toast('Panel toast', { variant: 'dismissible-panel', description: 'Body' });
      toast('Dual toast', { variant: 'dual-action', action: h(ToastAction, { onPress }, 'Act') });
    });
    expect(root.root.findAll(n => n.props.testID === 'tv-toast' && typeof n.type === 'string').length).toBeGreaterThanOrEqual(3);
  });
});
