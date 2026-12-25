/**
 * Coverage tests for animated-number-model.ts, animated-number.tsx, data.tsx, bar-pnl.tsx, and bar-mark.tsx.
 */
const React = require('react');
const { create, act } = require('react-test-renderer');
const { Text: RNText, View: RNView, PixelRatio } = require('react-native');
const { HIGProvider } = require('../../packages/hig/native/src/provider');
const { NumberFlow } = require('../../packages/hig/native/src/animated-number');
const {
  createFormattedReelModel,
  createNumberFlowRoll,
  createNumberReelModel,
  formatNumberReadout,
  formatOptionsKey,
  numberFlowReelOffset,
  numberReelPlace,
  numberReelPlaces,
  numberTrendDirection,
  sampleReelEasing,
  sampleReelEasingSlope,
} = require('../../packages/hig/native/src/animated-number-model');
const {
  AddressLockup,
  HorizontalAddress,
  List,
  Metric,
  NumberReadout,
  Percent,
  Usd,
  VerticalAddress,
  addressRows,
} = require('../../packages/hig/native/src/data');
const { BarPnl, barPnlCompactOptions, barPnlLayout } = require('../../packages/hig/native/src/bar-pnl');
const { BarMark } = require('../../packages/hig/native/src/bar-mark');

const h = React.createElement;
let root;

beforeEach(() => {
  const state = global.__numberReanimated;
  state.values.length = 0;
  state.animations.length = 0;
  state.cancel.mockClear();
  state.timing.mockClear();
});

afterEach(() => {
  if (root) act(() => root.unmount());
  root = null;
  jest.restoreAllMocks();
});

function mount(element) {
  act(() => { root = create(element); });
  return root.root;
}
function update(element) {
  act(() => root.update(element));
}
function measure(tree, width = 12, height = 24) {
  const probes = tree.findAllByType(RNText).filter(node => typeof node.props.onLayout === 'function');
  expect(probes).toHaveLength(10);
  act(() => {
    for (const probe of probes) {
      probe.props.onLayout({ nativeEvent: { layout: { x: 0, y: 0, width, height } } });
    }
  });
}

function withNumberFormatMock(factory, run) {
  const spy = jest.spyOn(Intl, 'NumberFormat').mockImplementation(factory);
  try {
    return run();
  } finally {
    spy.mockRestore();
  }
}

describe('animated-number-model coverage', () => {
  it('falls back to String(value) when Intl.NumberFormat throws in formatNumberReadout', () => {
    const reading = formatNumberReadout(42, 'en-US', { style: 'currency', currency: 'INVALID_CURRENCY' });
    expect(reading).toEqual({ known: true, core: '42', text: '42' });
  });

  it('returns 0 in numberTrendDirection for -0 to +0 when trend is undefined', () => {
    expect(numberTrendDirection(undefined, -0, 0)).toBe(0);
    expect(numberTrendDirection(undefined, 0, -0)).toBe(0);
  });

  it('evicts oldest cached format and refreshes LRU entry at 64 entries in formatFor', () => {
    // Order-independent canonical options key and skipping undefined values
    expect(formatOptionsKey({ minimumFractionDigits: 2, maximumFractionDigits: 4, currency: undefined }))
      .toBe(formatOptionsKey({ maximumFractionDigits: 4, minimumFractionDigits: 2 }));
    expect(formatOptionsKey(undefined)).toBe('');
    // Getter-backed options bypass WeakMap identity caching so getter reads stay observable
    let getterReads = 0;
    const getterOpts = { get maximumFractionDigits() { getterReads++; return 2; } };
    expect(formatNumberReadout(1.234, 'en-US', getterOpts).core).toBe('1.23');
    expect(formatNumberReadout(2.345, 'en-US', getterOpts).core).toBe('2.35');
    expect(getterReads).toBeGreaterThanOrEqual(2);

    for (let i = 0; i < 64; i++) {
      expect(formatNumberReadout(i, `en-US-x-fmt${i}`).core).toBe(String(i));
    }
    // Re-access an older cached entry when map size === 64 and kept !== latestFormat (LRU bump)
    expect(formatNumberReadout(5, 'en-US-x-fmt0').core).toBe('5');
    // Adding a 65th distinct format evicts the oldest entry
    expect(formatNumberReadout(64, 'en-US-x-fmt64').core).toBe('64');
  });

  it('covers createFormattedReelModel ASCII trailing literal, invalid inputs, and non-ASCII locale digits', () => {
    expect(createFormattedReelModel('', 'en-US', 'ltr')).toBeNull();
    expect(createFormattedReelModel('123', 'en-US', 'rtl')).toBeNull();

    const ascii = createFormattedReelModel('US$12.34 USD', 'en-US', 'ltr');
    expect(ascii.tokens.map(t => [t.kind, t.value])).toEqual([
      ['static', 'US$'],
      ['digit', '1'],
      ['digit', '2'],
      ['static', '.'],
      ['digit', '3'],
      ['digit', '4'],
      ['static', ' USD'],
    ]);

    const bn = createFormattedReelModel('৳১২,৩৪ টাকা', 'bn-BD', 'ltr');
    expect(bn).not.toBeNull();
    expect(bn.tokens.map(t => [t.kind, t.value])).toEqual([
      ['static', '৳'],
      ['digit', '১'],
      ['digit', '২'],
      ['static', ','],
      ['digit', '৩'],
      ['digit', '৪'],
      ['static', ' টাকা'],
    ]);
    // Cache hit in localeDigits
    expect(createFormattedReelModel('১২', 'bn-BD', 'ltr')).not.toBeNull();
    // No matching digits in text
    expect(createFormattedReelModel('abc', 'bn-BD', 'ltr')).toBeNull();
    // localeDigits catch block on invalid locale
    expect(createFormattedReelModel('১২', 'not_a_valid_locale_$$$', 'ltr')).toBeNull();

    // localeDigits cache clear at 64 entries
    for (let i = 0; i <= 64; i++) {
      expect(createFormattedReelModel('১২', `bn-BD-x-loc${i}`, 'ltr')).not.toBeNull();
    }
  });

  it('handles localeDigits rejecting multi-char and duplicate digit glyphs', () => {
    withNumberFormatMock(function () {
      return {
        resolvedOptions: () => ({ numberingSystem: 'custom' }),
        format: () => 'ab',
      };
    }, () => {
      expect(createFormattedReelModel('১২', 'bn-BD', 'ltr')).toBeNull();
    });

    withNumberFormatMock(function () {
      return {
        resolvedOptions: () => ({ numberingSystem: 'custom' }),
        format: () => '০',
      };
    }, () => {
      expect(createFormattedReelModel('০০', 'bn-BD', 'ltr')).toBeNull();
    });
  });

  it('handles reelDigits fallback to localeDigits and ASCII when numberingSystem is absent', () => {
    const bengali = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];
    withNumberFormatMock(function (_locale, opts) {
      if (opts && opts.minimumFractionDigits === 1 && opts.maximumFractionDigits === 1) {
        return { format: () => '১.৫', resolvedOptions: () => ({}) };
      }
      if (opts && opts.useGrouping === false && opts.maximumFractionDigits === 0) {
        return { format: d => bengali[d], resolvedOptions: () => ({}) };
      }
      return {
        format: () => '১২',
        resolvedOptions: () => ({}),
      };
    }, () => {
      const model = createNumberReelModel(12, 'bn-BD', undefined, undefined, 'ltr');
      expect(model).not.toBeNull();
      expect(model.digits).toEqual(bengali);
    });

    // Absent numberingSystem with ASCII text, negative sign in textParts, trailing symbol in decimalSeparator, and keptSeparators cache hit
    withNumberFormatMock(function (_locale, opts) {
      if (opts && opts.minimumFractionDigits === 1 && opts.maximumFractionDigits === 1) {
        return { format: () => '1.5%', resolvedOptions: () => ({}) };
      }
      return { format: v => `${v}`, resolvedOptions: () => ({}) };
    }, () => {
      const neg = createNumberReelModel(-12.5, 'en-US', { minimumFractionDigits: 1 }, undefined, 'ltr');
      expect(neg.tokens.find(t => t.type === 'minusSign').value).toBe('-');
      // Second distinct format sharing the same separator probe hits keptSeparators cache
      const second = createNumberReelModel(-12.5, 'en-US', { minimumFractionDigits: 2 }, undefined, 'ltr');
      expect(second.tokens.find(t => t.type === 'decimal').value).toBe('.');
    });
  });

  it('handles systemDigits failure modes and cache eviction at 64 entries', () => {
    for (let i = 0; i <= 64; i++) {
      expect(createNumberReelModel(1, `en-US-x-sys${i}`, undefined, undefined, 'ltr')).not.toBeNull();
    }

    // Multi-character formatted digit glyph in systemDigits
    withNumberFormatMock(function (_locale, opts) {
      if (opts && opts.numberingSystem) {
        return { resolvedOptions: () => ({ numberingSystem: 'bad' }), format: () => 'xx' };
      }
      return { resolvedOptions: () => ({ numberingSystem: 'bad' }), format: () => '12' };
    }, () => {
      expect(createNumberReelModel(12, 'en-US', undefined, undefined, 'ltr')).toBeNull();
    });

    // formatToParts returning non-integer part for a digit in systemDigits
    withNumberFormatMock(function (_locale, opts) {
      if (opts && opts.numberingSystem) {
        return {
          resolvedOptions: () => ({ numberingSystem: 'badparts' }),
          format: d => String(d),
          formatToParts: d => [{ type: 'literal', value: String(d) }],
        };
      }
      return { resolvedOptions: () => ({ numberingSystem: 'badparts' }), format: () => '12' };
    }, () => {
      expect(createNumberReelModel(12, 'en-US', undefined, undefined, 'ltr')).toBeNull();
    });

    // Duplicate digit glyphs in systemDigits (Set size !== 10)
    withNumberFormatMock(function (_locale, opts) {
      if (opts && opts.numberingSystem) {
        return {
          resolvedOptions: () => ({ numberingSystem: 'dup' }),
          format: () => '0',
          formatToParts: () => [{ type: 'integer', value: '0' }],
        };
      }
      return { resolvedOptions: () => ({ numberingSystem: 'dup' }), format: () => '12' };
    }, () => {
      expect(createNumberReelModel(12, 'en-US', undefined, undefined, 'ltr')).toBeNull();
    });
  });

  it('covers intlParts mismatches, throws, decimalSeparator options/null/cache, and multi-glyph textParts separator', () => {
    // intlParts startsWith mismatch and length mismatch via explicit `reading`
    expect(createNumberReelModel(12, 'en-US', undefined, undefined, 'ltr', false, '99')).not.toBeNull();
    expect(createNumberReelModel(12, 'en-US', { numberingSystem: 'latn' }, undefined, 'ltr', false, '12x')).not.toBeNull();
    // textParts with zero digits in `reading` -> returns null
    expect(createNumberReelModel(12, 'en-US', undefined, undefined, 'ltr', false, '---')).toBeNull();

    // keptSeparators cache clear at 64 entries
    for (let i = 0; i <= 64; i++) {
      expect(createNumberReelModel(1.5, `en-US-x-sep${i}`, undefined, undefined, 'ltr', false, '+1.5')).not.toBeNull();
    }

    // intlParts catch block (formatToParts throws) -> falls back to textParts
    const Original = Intl.NumberFormat;
    withNumberFormatMock(function (locale, opts) {
      const real = new Original(locale, opts);
      return {
        resolvedOptions: () => real.resolvedOptions(),
        format: v => real.format(v),
        formatToParts: v => {
          if (opts && opts.maximumFractionDigits === 0) return real.formatToParts(v);
          throw new Error('broken formatToParts');
        },
      };
    }, () => {
      expect(createNumberReelModel(12.3, 'en-US', undefined, undefined, 'ltr')).not.toBeNull();
    });

    // decimalSeparator returning null (no separator between digits of 1.5 -> separator === '')
    withNumberFormatMock(function (_locale, opts) {
      if (opts && opts.minimumFractionDigits === 1 && opts.maximumFractionDigits === 1) {
        return { resolvedOptions: () => ({ numberingSystem: 'latn' }), format: () => '15' };
      }
      return {
        resolvedOptions: () => ({ numberingSystem: 'latn' }),
        format: v => String(v),
      };
    }, () => {
      expect(createNumberReelModel(123, 'en-US', undefined, undefined, 'ltr')).not.toBeNull();
    });

    // textParts with non-ASCII text (characters is Array) and multi-glyph decimal separator '..'
    withNumberFormatMock(function (_locale, opts) {
      if (opts && opts.minimumFractionDigits === 1 && opts.maximumFractionDigits === 1) {
        return { resolvedOptions: () => ({ numberingSystem: 'latn' }), format: () => '1..5' };
      }
      if (opts && opts.maximumFractionDigits === 0) {
        return { resolvedOptions: () => ({ numberingSystem: 'latn' }), format: d => String(d) };
      }
      return {
        resolvedOptions: () => ({ numberingSystem: 'latn' }),
        format: () => '1\u00A0000..5',
      };
    }, () => {
      const multiSep = createNumberReelModel(1000.5, 'en-US', undefined, undefined, 'ltr');
      expect(multiSep).not.toBeNull();
      expect(multiSep.tokens.find(t => t.type === 'decimal').value).toBe('..');
      expect(multiSep.tokens.find(t => t.type === 'fraction').value).toBe('5');
    });
  });

  it('covers matchDecimalModel multi-char static match/mismatch, digit mismatch, animateFormatted, unsupported/invalid parts, and 8-model eviction', () => {
    // animateFormatted=true directly on createNumberReelModel
    const formatted = createNumberReelModel(12, 'en-US', undefined, '12.00', 'ltr', true);
    expect(formatted).not.toBeNull();
    expect(formatted.canonical).toBe('12.00');

    // matchDecimalModel multi-char static token ('USD') match, mismatch, and digit-slot mismatch
    const opts = { style: 'currency', currency: 'USD', currencyDisplay: 'code' };
    const m1 = createNumberReelModel(12, 'en-US', opts, undefined, 'ltr');
    const m2 = createNumberReelModel(34, 'en-US', opts, undefined, 'ltr');
    expect(m1.canonical).toMatch(/^USD/);
    expect(m2.canonical).toMatch(/^USD/);
    const sep = m1.canonical.slice(3, 4);
    expect(createNumberReelModel(34, 'en-US', opts, undefined, 'ltr', false, `EUR${sep}34.00`)).not.toBeNull();
    expect(createNumberReelModel(34, 'en-US', opts, undefined, 'ltr', false, `USD${sep}3X.00`)).not.toBeNull();

    // 8-entry decimalModels cache eviction (models.shift())
    for (let i = 0; i < 10; i++) {
      expect(createNumberReelModel(Math.pow(10, i), 'en-US', { useGrouping: false }, undefined, 'ltr')).not.toBeNull();
    }

    // Outer catch in createNumberReelModel
    expect(createNumberReelModel(1, 'invalid_locale_$$$', undefined, undefined, 'ltr')).toBeNull();

    const Original = Intl.NumberFormat;
    // Unsupported part type in createNumberReelModel
    withNumberFormatMock(function (locale, o) {
      const real = new Original(locale, o);
      if (o && o.maximumFractionDigits === 0) return real;
      return {
        resolvedOptions: () => ({ numberingSystem: 'latn' }),
        format: () => '1x',
        formatToParts: () => [{ type: 'integer', value: '1' }, { type: 'bogusType', value: 'x' }],
      };
    }, () => {
      expect(createNumberReelModel(1, 'en-US', undefined, undefined, 'ltr')).toBeNull();
    });

    // Non-digit char inside ASCII integer part
    withNumberFormatMock(function (locale, o) {
      const real = new Original(locale, o);
      if (o && o.maximumFractionDigits === 0) return real;
      return {
        resolvedOptions: () => ({ numberingSystem: 'latn' }),
        format: () => '1x',
        formatToParts: () => [{ type: 'integer', value: '1x' }],
      };
    }, () => {
      expect(createNumberReelModel(1, 'en-US', undefined, undefined, 'ltr')).toBeNull();
    });

    // Non-digit char inside non-ASCII integer part
    const bengali = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];
    withNumberFormatMock(function (_locale, o) {
      if (o && o.maximumFractionDigits === 0) {
        return {
          resolvedOptions: () => ({ numberingSystem: 'beng' }),
          format: d => bengali[d],
          formatToParts: d => [{ type: 'integer', value: bengali[d] }],
        };
      }
      return {
        resolvedOptions: () => ({ numberingSystem: 'beng' }),
        format: () => '১x',
        formatToParts: () => [{ type: 'integer', value: '১x' }],
      };
    }, () => {
      expect(createNumberReelModel(1, 'bn-BD', undefined, undefined, 'ltr')).toBeNull();
    });
    // Non-contiguous 1-code-unit digit set and supplementary-plane digits skip contiguousBmpDigits caching
    const gapped = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'z'];
    withNumberFormatMock(function (_locale, o) {
      if (o && o.maximumFractionDigits === 0) {
        return {
          resolvedOptions: () => ({ numberingSystem: 'gapped' }),
          format: d => gapped[d],
          formatToParts: d => [{ type: 'integer', value: gapped[d] }],
        };
      }
      return {
        resolvedOptions: () => ({ numberingSystem: 'gapped' }),
        format: () => 'ab',
        formatToParts: () => [{ type: 'integer', value: 'ab' }],
      };
    }, () => {
      expect(createNumberReelModel(1, 'en-US', undefined, undefined, 'ltr')).not.toBeNull();
    });
    expect(createNumberReelModel(12, 'en-US', { numberingSystem: 'mathbold' }, undefined, 'ltr')).not.toBeNull();
  });

  it('covers default place/digit fallbacks in numberReelPlace/numberReelPlaces and sampleReelEasingSlope', () => {
    expect(numberReelPlace({ type: 'integer' })).toBe(0);
    expect(numberReelPlace({ type: 'fraction' })).toBe(-1);
    expect(numberReelPlaces({
      canonical: '0',
      digits: ['0'],
      tokens: [{ key: 'integer:0', kind: 'digit', type: 'integer', value: '0', partIndex: 0 }],
    })).toEqual([{ key: 'integer:0', digit: 0, place: 0 }]);

    expect(sampleReelEasingSlope([], 0.5)).toBe(0);
    expect(sampleReelEasingSlope([0, 1], -0.1)).toBe(0);
    expect(sampleReelEasingSlope([0, 1], 1)).toBe(0);
    expect(sampleReelEasingSlope([0, 1], Number.NaN)).toBe(0);
    expect(sampleReelEasing([], 0.5)).toBe(0);
    expect(sampleReelEasing([0, 1], Number.NaN)).toBe(0);
    expect(numberFlowReelOffset(5, 0, 20)).toBe(0);
    expect(sampleReelEasingSlope([0, 0.25, 1], 0.25)).toBeCloseTo(0.5, 6);
    expect(sampleReelEasingSlope([0, 0.25, 1], 0.75)).toBeCloseTo(1.5, 6);

    // createNumberFlowRoll settles cleanly on NaN frame timestamps or degenerate curve tables.
    const nanRoll = createNumberFlowRoll(1, 500, [0, 0.5, 1]);
    nanRoll.onStart(nanRoll, 0, 1000, null);
    expect(nanRoll.onFrame(nanRoll, Number.NaN)).toBe(true);
    expect(nanRoll.current).toBe(1);

    const emptyCurveRoll = createNumberFlowRoll(1, 500, []);
    emptyCurveRoll.onStart(emptyCurveRoll, 0, 1000, null);
    expect(emptyCurveRoll.onFrame(emptyCurveRoll, 1100)).toBe(true);
    expect(emptyCurveRoll.current).toBe(1);
  });
});

describe('animated-number component coverage', () => {
  it('covers slide retargeting edge cases: non-finite position, destination===normalized, unchanged digit duration change, and sameGlyphs', () => {
    const view = mount(h(HIGProvider, { locale: 'en-US-u-nu-arab' }, h(NumberFlow, { motion: 'slide', value: 1, trend: 0, duration: 180 })));
    measure(view);
    const state = global.__numberReanimated;

    // Trigger first animated turn so SlideStrip mounts
    update(h(HIGProvider, { locale: 'en-US-u-nu-arab' }, h(NumberFlow, { motion: 'slide', value: 2, trend: 0, duration: 180 })));
    expect(state.animations).toHaveLength(1);
    const position = state.animations[0].value;

    // Same digit, changed duration -> hits `if (previousDigit.current === digit && motionDuration > 0) return;`
    update(h(HIGProvider, { locale: 'en-US-u-nu-arab' }, h(NumberFlow, { motion: 'slide', value: 2, trend: 0, duration: 250 })));
    expect(state.animations).toHaveLength(1);

    // Non-finite current position -> snaps directly to digit
    position.value = Number.NaN;
    update(h(HIGProvider, { locale: 'en-US-u-nu-arab' }, h(NumberFlow, { motion: 'slide', value: 3, trend: 0, duration: 250 })));
    expect(position.value).toBe(3);

    // destination === normalized (trend=0, position already at destination digit 4)
    position.value = 4;
    update(h(HIGProvider, { locale: 'en-US-u-nu-arab' }, h(NumberFlow, { motion: 'slide', value: 4, trend: 0, duration: 250 })));
    expect(position.value).toBe(4);

    // sameGlyphs: different array reference with identical glyphs (en-GB-u-nu-arab vs en-US-u-nu-arab)
    update(h(HIGProvider, { locale: 'en-GB-u-nu-arab' }, h(NumberFlow, { motion: 'slide', value: 4, trend: 0, duration: 250 })));
    // sameGlyphs: different array reference with different glyphs (bn-BD)
    update(h(HIGProvider, { locale: 'bn-BD' }, h(NumberFlow, { motion: 'slide', value: 4, trend: 0, duration: 250 })));
  });

  it('covers EnteringFlowStrip easing callback, FlowStrip no-op re-effect, column motionBlur ghost, FlowDigit memo tail, stale-only suffix, and animateFormatted', () => {
    const view = mount(h(HIGProvider, null, h(NumberFlow, { value: 9, stale: true, motionBlur: true, duration: 300 })));
    measure(view, 12, 24);

    // Trigger aligned onTextLayout so column === true AND non-1-line onTextLayout (hits baselines.delete)
    const textProbes = view.findAllByType(RNText).filter(node => typeof node.props.onTextLayout === 'function');
    act(() => {
      textProbes[0].props.onTextLayout({ nativeEvent: { lines: [] } });
      for (const probe of textProbes) {
        const glyphs = probe.props.children.split('\n');
        const lines = glyphs.map((text, index) => ({ text, y: index * 24, ascender: 18 }));
        probe.props.onTextLayout({ nativeEvent: { lines } });
      }
    });

    // Value 9 -> 10: ones turns with column===true & blur===true (ghost column), tens enters with fade (EnteringFlowStrip)
    update(h(HIGProvider, null, h(NumberFlow, { value: 10, stale: true, motionBlur: true, duration: 300 })));
    const fadeAnim = global.__numberReanimated.animations.find(a => a.config && typeof a.config.easing === 'function');
    expect(fadeAnim).toBeDefined();
    expect(fadeAnim.config.easing(0.5)).toBeGreaterThan(0);

    // Change `digits` ref so drawFlowParts recreates with motionBlur=false while keeping every earlier FlowDigit prop identical:
    // Hits FlowDigit memo comparator branches 55[11..15] through `blur`, AND FlowStrip L165 implicit-else!
    const stableDigits = {};
    update(h(HIGProvider, null, h(NumberFlow, { value: 10, digits: stableDigits, stale: true, motionBlur: false, duration: 300 })));

    // Cover sameShallowOptions(!a || !b): keep all other props identical, add then remove `options`
    update(h(HIGProvider, null, h(NumberFlow, { value: 10, digits: stableDigits, stale: true, motionBlur: false, duration: 300, options: { minimumFractionDigits: 1 } })));
    update(h(HIGProvider, null, h(NumberFlow, { value: 10, digits: stableDigits, stale: true, motionBlur: false, duration: 300 })));

    // Also test flow mode with animateFormatted + formattedValue (hits signature formattedValue ? 1 : 0)
    update(h(HIGProvider, null, h(NumberFlow, { value: 10, formattedValue: '10.0', animateFormatted: true, duration: 300 })));
    measure(view, 12, 24);
  });

  it('covers shared glyphGroups metrics cache hit, non-measuring reader unmount, tableId, samePlain edge cases, typography reuse, and PixelRatio.getFontScale catch', () => {
    const fontFamilies = { 400: 'SansRegular' };
    const fontFamiliesByScript = { ko: { 400: 'KoRegular' } };
    const letterSpacingByScript = { ko: 0.01 };
    const provider = { fontFamily: 'SansRegular', fontFamilies, fontFamiliesByScript, letterSpacingByScript, maxFontSizeMultiplier: 3 };
    const nullProtoA = Object.assign(Object.create(null), { fontSize: 20 });
    const nullProtoB = Object.assign(Object.create(null), { fontSize: 20 });

    const view = mount(h(HIGProvider, provider, h(RNView, null, h(NumberFlow, { value: 1, key: 'a', style: [{ fontSize: 20 }, { lineHeight: 28 }] }))));
    measure(view, 12, 24);
    // Warm sibling + tableId cache hits
    update(h(HIGProvider, provider, h(RNView, null,
      h(NumberFlow, { value: 1, key: 'a', style: [{ fontSize: 20 }, { lineHeight: 28 }] }),
      h(NumberFlow, { value: 2, key: 'b', style: [{ fontSize: 20 }, { lineHeight: 28 }] }),
    )));
    // Exercise samePlain array/object/null-proto/non-plain branches and typography ref reuse on non-typography change
    update(h(HIGProvider, provider, h(RNView, null, h(NumberFlow, { value: 1, key: 'a', style: [{ fontSize: 20 }, { lineHeight: 30 }] }))));
    update(h(HIGProvider, provider, h(RNView, null, h(NumberFlow, { value: 1, key: 'a', style: [{ fontSize: 20 }] }))));
    update(h(HIGProvider, provider, h(RNView, null, h(NumberFlow, { value: 1, key: 'a', style: { fontSize: 20, opacity: 1 } }))));
    update(h(HIGProvider, provider, h(RNView, null, h(NumberFlow, { value: 1, key: 'a', style: { fontSize: 20, opacity: 0.5 } }))));
    update(h(HIGProvider, provider, h(RNView, null, h(NumberFlow, { value: 1, key: 'a', style: [{ fontSize: 20 }] }))));
    update(h(HIGProvider, provider, h(RNView, null, h(NumberFlow, { value: 1, key: 'a', style: nullProtoA }))));
    update(h(HIGProvider, provider, h(RNView, null, h(NumberFlow, { value: 1, key: 'a', style: nullProtoB }))));
    update(h(HIGProvider, provider, h(RNView, null, h(NumberFlow, { value: 1, key: 'a', style: new Date() }))));
    update(h(HIGProvider, provider, h(RNView, null, h(NumberFlow, { value: 1, key: 'a', style: { fontSize: 20 } }))));

    jest.spyOn(PixelRatio, 'getFontScale').mockImplementation(() => { throw new Error('no scale'); });
    update(h(HIGProvider, null, h(NumberFlow, { value: 5 })));
  });

  it('covers useSyncExternalStore server snapshots via renderToStaticMarkup', () => {
    const errSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    try {
      jest.isolateModules(() => {
        const R = require('react');
        const { renderToStaticMarkup } = require('react-dom/server');
        const { HIGProvider: IsolatedProvider } = require('../../packages/hig/native/src/provider');
        const { NumberFlow: IsolatedFlow } = require('../../packages/hig/native/src/animated-number');
        const withValue = renderToStaticMarkup(R.createElement(IsolatedProvider, null, R.createElement(IsolatedFlow, { value: 123 })));
        expect(withValue).toContain('123');
        const withoutValue = renderToStaticMarkup(R.createElement(IsolatedProvider, null, R.createElement(IsolatedFlow, { value: null })));
        expect(withoutValue).toContain('—');
      });
    } finally {
      errSpy.mockRestore();
    }
  });
});

describe('data.tsx coverage', () => {
  const ethereum = '0x9e0fD0622874ca1ccBf79DA087BaF4622Faf7768';
  const solana = '6uRAouaynVhU87V9iMaWy616295tf2ZnZQv2YxAcPnhQ';
  const bitcoin = 'bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq';

  it('covers NumberReadout unregistered style id, Usd options, Percent null, Metric, and List default empty message', () => {
    const view = mount(h(HIGProvider, null, h(RNView, null,
      h(NumberReadout, { value: 10, style: 999999 }),
      h(Usd, { value: 12.34, options: { maximumFractionDigits: 0 } }),
      h(Percent, { value: null }),
      h(Metric, { label: 'Volume', value: h(RNText, null, '$1M') }),
      h(List, { items: [], keyFor: x => x, render: x => h(RNText, null, x) }),
    )));
    const texts = view.findAllByType(RNText).map(n => Array.isArray(n.props.children) ? n.props.children.join('') : String(n.props.children));
    expect(texts).toEqual(expect.arrayContaining(['10', '$12', '—', 'Volume', '$1M', 'No items']));
  });

  it('covers addressRows and VerticalAddress, HorizontalAddress, and AddressLockup variants', () => {
    expect(addressRows(ethereum)).toHaveLength(7);
    expect(addressRows(solana, 'ethereum')[0]).toHaveLength(6);

    mount(h(HIGProvider, null, h(RNView, null,
      h(AddressLockup, { address: solana }),
      h(VerticalAddress, { address: bitcoin, kind: 'bitcoin', testID: 'btc-v' }),
      h(HorizontalAddress, { address: bitcoin, kind: 'bitcoin', testID: 'btc-h' }),
    )));
    update(h(HIGProvider, { monoFontFamily: 'CustomMono' }, h(RNView, null,
      h(VerticalAddress, { address: ethereum, rowHeight: 28, testID: 'eth-v' }),
      h(HorizontalAddress, { address: ethereum, testID: 'eth-h' }),
    )));
  });
});

describe('bar-pnl.tsx coverage', () => {
  const labels = { liquidation: 'Liq', mark: 'Mark', entry: 'Entry' };

  it('covers barPnlCompactOptions default base, non-finite entry, short loss tie/ranking, header variants, no testID, and interior liquidation tick', () => {
    expect(barPnlCompactOptions(500)).toMatchObject({ style: 'currency', currency: 'USD', maximumFractionDigits: 2 });
    expect(barPnlCompactOptions(null)).toMatchObject({ style: 'currency', currency: 'USD', maximumFractionDigits: 2 });
    expect(barPnlLayout({ entry: Number.NaN, mark: 100 })).toEqual({ side: 'long', result: 'flat', positions: {}, order: [] });
    expect(barPnlLayout({ entry: 100, mark: 110, liquidation: 120 })).toMatchObject({ side: 'short', result: 'loss' });

    mount(h(HIGProvider, null, h(BarPnl, { entry: Number.NaN, labels })));

    update(h(HIGProvider, null, h(RNView, null,
      h(BarPnl, { entry: 100, mark: 60, liquidation: 80, labels, title: 'BTC Long', description: '-$40' }),
      h(BarPnl, { entry: 100, mark: 105, liquidation: 80, labels, title: 'Numeric', description: 42 }),
      h(BarPnl, { entry: 100, mark: 105, liquidation: 80, labels, title: 'FalseDesc', description: false }),
      h(BarPnl, { entry: 100, mark: 105, liquidation: 80, labels, title: 'TitleOnly' }),
      h(BarPnl, { entry: 100, mark: 105, liquidation: 80, labels, description: h(RNView, { testID: 'custom-desc' }) }),
    )));
  });
});

describe('bar-mark.tsx coverage', () => {
  it('covers missing testID on track/detail, missing element.id with testID on detail, and empty elements without legend', () => {
    const view = mount(h(HIGProvider, null, h(RNView, null,
      h(BarMark, { title: 'Empty', elements: [], legend: false }),
      h(BarMark, { title: 'NoTestID', elements: [{ label: 'A', value: 10, detail: '10 GB' }] }),
      h(BarMark, { title: 'NoElemID', testID: 'bm', elements: [{ label: 'A', value: 10, detail: { value: 5 } }] }),
    )));
    const detail = view.findAll(node => node.props.testID === 'bm-detail-0' && typeof node.type === 'string');
    expect(detail).toHaveLength(1);
  });
});
