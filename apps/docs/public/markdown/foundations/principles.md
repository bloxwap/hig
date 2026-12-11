# Principles and content

Design for a person making a decision on a small screen. Show what will happen, the data behind that decision and how to change course. The examples use sample actions. The host app owns routing, wallets, order submission and outcomes.

## Clear action hierarchy

Give each decision one primary action. In an amount form, use **Review order** and show the asset and amount before confirmation. Let people edit or cancel. Focusing a field must never submit an order.

Reserve destructive intent for irreversible changes. Buy and sell colors describe market direction. Pair them with words so the meaning survives a change of palette.

## Touch before density

Stack amount, available balance, validation and the next action on a phone. Reserve 48dp targets on native. Web buttons and single-line inputs keep at least 44px even in compact layouts. The [platform rules](https://bloxwap.github.io/hig/docs/guides/foundations/platform/#geometry-and-layout-8) explain target sizes and spacing.

Give keyboard users a visible focus indicator and a logical path through every control. Let code and wide tables scroll within their own regions while surrounding text reflows.

## State tells the truth

- **Unavailable** means the action cannot start. Explain why beside the control.
- **Busy** means work has started. Show progress, keep the action identifiable and prevent a second submission.
- **Stale** means the last value is still available. Show when it was updated. If the value is unknown, show an unavailable state instead of zero.
- **Error** names the failed action and offers a recovery step. Preserve any input that can be reused.
- **Success** requires confirmation from the host. Keep the result readable with sound, haptics and motion turned off.

## Content and precision

Use sentence case and concrete verbs such as **Copy install command**. Keep the host’s raw decimal string for transaction logic. Format only the displayed value, keeping its currency, units and precision clear. A percent component takes percentage points, so `2.5` means 2.5%.

Respect the locale when parsing input. If a separator is ambiguous, ask for a correction before accepting the amount. Use Sans for prose and controls, Mono for code and tabular figures, and Pixel for short decorative accents.

## Composition and progressive disclosure

Show common actions first. Put advanced options behind a labeled disclosure. Give sheets a visible close action, support Android back and return focus to the opener. Make essential help available without hover.

Use persistent messages for problems that require action. Reserve a toast for a brief acknowledgment. Announce meaningful changes once and keep routine price updates quiet.

## Concrete source and pattern references

The preceding rules map to Bloxwap-owned examples, without treating host demo outcomes as submitted trades:

- Clear action hierarchy: [pinned Bloxwap source](https://github.com/bloxwap/monorepo/blob/d47cef4c40363184bdfda8d8c263ead108ef9ff6/packages/ui-native/src/components/button.tsx), [HIG pattern](https://bloxwap.github.io/hig/docs/guides/components/actions-surfaces/). Source primary/secondary/destructive variants, busy activation policy and semibold labels.
- Touch before density: [pinned Bloxwap source](https://github.com/bloxwap/monorepo/blob/d47cef4c40363184bdfda8d8c263ead108ef9ff6/packages/tokens/src/spacing.ts), [HIG pattern](https://bloxwap.github.io/hig/docs/guides/components/blocks/). Source spacing aliases and 16-unit root; marketing CTA before-capture is before-bloxwap.com.png.
- State tells the truth: [pinned Bloxwap source](https://github.com/bloxwap/monorepo/blob/d47cef4c40363184bdfda8d8c263ead108ef9ff6/packages/ui-native/src/components/toast.tsx), [HIG pattern](https://bloxwap.github.io/hig/docs/guides/components/status/). Source notification severity and persistent readable outcomes; HIG preserves undismissed bursts.
- Content and precision: [pinned Bloxwap source](https://github.com/bloxwap/monorepo/blob/d47cef4c40363184bdfda8d8c263ead108ef9ff6/packages/ui-native/src/components/number-format.ts), [HIG pattern](https://bloxwap.github.io/hig/docs/guides/components/fields/). Source display formatting stays separate from raw amount input and host arithmetic.
- Composition and progressive disclosure: [pinned Bloxwap source](https://github.com/bloxwap/monorepo/blob/d47cef4c40363184bdfda8d8c263ead108ef9ff6/packages/ui-native/src/components/sheet.tsx), [HIG pattern](https://bloxwap.github.io/hig/docs/guides/components/overlays/). Source back/dismissal and safe-area behavior; basic HIG Modal alternative has an explicit close action.
