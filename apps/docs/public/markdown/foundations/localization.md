# Numbers, currency, dates and built-in strings

Issue #47. Vocabulary is locked in the [trading glossary](https://bloxwap.github.io/hig/docs/guides/foundations/glossary/); agents consume [`docs/foundations/glossary.json`](https://bloxwap.github.io/hig/glossary.json). Machine-readable format profiles: [`docs/foundations/localization.json`](https://bloxwap.github.io/hig/localization.json). Host owns locale selection, parsing and time zone; HIG formats display only.

`HIGProvider` locale is a BCP 47 tag (`en-US` default). Direction (`ltr`/`rtl`) is independent. `de-DE` and `ar-EG` are Intl fixtures already covered by tests, not approved translation locales.

## Shared helpers

Use the display helpers from `@bloxwap/hig/contracts` and the data readouts. Do not hand-roll separators, currency symbols, compact suffixes, the leverage `×` or zone labels. Every helper returns `—` for `null`, `undefined` and non-finite input.

```ts
import {formatNumber, formatLeverage, formatTicker, formatZonedTime} from '@bloxwap/hig/contracts';
formatNumber(value, locale, options);             // Intl.NumberFormat
formatLeverage(10, locale);                        // '10×' (decimal style forced)
formatTicker(12.34, 'USDC', locale, {signDisplay: 'exceptZero'}); // '+12.34 USDC' (no-break space)
formatZonedTime(instant, locale, 'UTC');           // '4:00 PM UTC' / '16:00 UTC'
```

| Need | API |
| --- | --- |
| Decimal/grouped numbers | `formatNumber` / `NumberReadout` + host `minimumFractionDigits`/`maximumFractionDigits` |
| USD | `Usd` (`style:'currency', currency:'USD'`) |
| USDC | `formatTicker(amount, 'USDC', locale, options)` — decimal amount plus untranslated ticker, never `$` |
| Leverage | `formatLeverage(value, locale)` — `10×`, never percent |
| Percent points | `Percent` (5 means 5%; do not pass a ratio) |
| Signed PnL | `signDisplay:'exceptZero'` on `Usd`/`formatNumber`/`formatTicker` |
| Compact totals | `notation:'compact', compactDisplay:'short'` |
| Funding / expiry clocks | `formatZonedTime(instant, locale, timeZone)` — `Intl.DateTimeFormat` with the zone name always shown |
| Other dates | `Intl.DateTimeFormat` |
| Funding countdown | `Intl.RelativeTimeFormat` on a duration, not a zone-less clock |

Hermes in RN 0.81.5 and 0.83.10 provides `Intl`. Don’t polyfill, don’t concatenate `'$'+value`, and don’t parse a formatted string back into an order.

## Numbers

Grouping and decimal marks come from the locale: `1,234.5` in `en-US`, `1.234,5` in `de-DE`, Eastern Arabic numerals in `ar-EG`. Precision is host-supplied (tick size, `szDecimals`). Generic USD balances may use 2 fraction digits; prices, sizes, funding rates and fees do not share one precision table.

**Do** keep `0` for zero and — for unknown/non-finite; mark stale. **Don’t** use a rounded display value as transaction input, strip unfamiliar separators, or replace Eastern Arabic digits with Latin ones unless a dual readout is explicit.

Readout `prefix` and `suffix` are host-localized display strings, not parsers or substitutes for Intl currency, sign, percent, or compact formatting. Animated readouts generate digit glyphs from the active numbering system and always settle on the same canonical Intl reading as the static component.

## Currency, signed PnL and compact notation

USD uses ISO `currency:'USD'`. Intl places the symbol (`$1,234.50` vs `1.234,50 $`). Intl's default `symbol` display can read `$US` or `US$` outside `en-US`; a host that writes dollars as `$` sets `HIGProvider numberFormat={{currencyDisplay:'narrowSymbol'}}` (and `useGrouping`, for example `'always'` for Spanish four-digit amounts), and every currency format HIG draws follows it, with a format's own options still winning ([blocks](https://bloxwap.github.io/hig/docs/guides/components/blocks/#shared-host-hooks)). USDC is a ticker, not a reliable ISO 4217 code: use `formatTicker(amount, 'USDC', locale)`, which formats the number without `style:'currency'` and appends `USDC` after a no-break space. Never show USDC as `$` or `USD`.

Signed PnL always includes a sign except at zero (`+$12.34`, `-$12.34`). Color is not a substitute for the sign. Don’t use accounting parentheses.

Compact notation is locale-owned. `1.2K` / `3.4M` is the `en-US` short form; `de-DE` yields `3,4 Mio.`, `ja-JP` may use `万`. Never hard-code `K`/`M`. Compact is for overview totals, not order tickets or review amounts.

USDC PnL follows the same sign rule: `+12.34 USDC`. Tabular nums on every readout.

## Dates, times and funding

`en-US` clocks are 12-hour (`4:00 PM`). Many other locales resolve `h23`. Use `Intl.DateTimeFormat` (`hourCycle` from the locale unless the host overrides). Store instants in UTC.

Funding and expiries: compute the next payment from UTC (Hyperliquid funding is hourly; the interval is protocol-owned). Display the instant with an explicit zone (`16:00 UTC` or a named device zone) using `formatZonedTime`. Pair a duration countdown (“in 12 min”) with that labeled clock. Perps have no expiry — don’t render an expiry field on a perp.

**Don’t** show a funding time without a zone or treat a local wall clock as UTC.

## Leverage and percentages

Leverage is a multiplier with the untranslated `×` suffix (`10×`, via `formatLeverage`), never `1000%` or percent styling. Percentages use the glossary’s rate terms (funding, builder fee as `5 bps (0.05%)`) and `Percent` for percent-point values (`+2.5%`, `-2.5%`). Keep `bps` untranslated.

## RTL and text expansion

Logical inline spacing, wrapping labels, no fixed-height clipping of translated text, Dynamic Type stays on. Plan for ~30–40% expansion (German/Finnish) and 200% text. Directional arrows mirror in RTL; brand, check marks and financial direction (`+`/`−`, buy/sell) do not. Preserve bidi isolates that Intl inserts around signed currency in Arabic. Native per-place motion uses the intact static reading whenever separate reels cannot preserve that bidi layout; it never reverses formatted parts. Mixed-script punctuation needs the required font scripts; a Latin-only fixture does not certify them.

Long translations, Arabic/Hebrew RTL and large text remain part of the [platform checklist](https://bloxwap.github.io/hig/docs/guides/foundations/platform/#accessibility-and-localization-10). Physical-device observations are still pending.

### Native direction from the host locale

Issue #86. On native, `HIGProvider` follows `I18nManager.isRTL` when `direction` is unset. React Native 0.82 and later, including 0.83.10, do not report an Android per-app RTL locale through `I18nManager` (Android 13+ `cmd locale set-app-locales ar-EG`, or a per-app language picker). `I18nManager.isRTL` stays `false`, so an Arabic or Hebrew user would get a left-to-right HIG tree. RN 0.81.5 and iOS are not affected.

Hosts that lay out right to left pass the locale's direction:

```tsx
import {getLocales} from 'expo-localization';
import {HIGProvider, localeDirection} from '@bloxwap/hig/native/provider';

const direction = localeDirection(getLocales()[0]); // 'rtl' for ar-EG; undefined keeps the I18nManager default
<HIGProvider locale={getLocales()[0]?.languageTag} direction={direction}>{children}</HIGProvider>;
```

`localeDirection` (also exported from `@bloxwap/hig/contracts`) returns expo-localization's `textDirection` when present. Otherwise it reads the tag's script, then its language: `ar_EG`, `he-IL` and `az-Arab-IR` give `rtl`; `en-US`, `ar-Latn` and `en-u-nu-arab` give `ltr`. It accepts BCP 47 tags, Android/Java identifiers and objects with `textDirection`/`languageTag`, and returns `undefined` for no language (`''`, `und`). Without expo-localization, React Native's `I18nManager.getConstants().localeIdentifier` is the app's configuration locale on Android (from the RN 0.83 source; the gallery verifies the expo-localization path).

- **Don't** pass a locale-derived direction in an app that disallows RTL (`I18nManager.allowRTL(false)`, or `android:supportsRtl="false"`). Leave `direction` unset so HIG follows the OS layout. HIG never derives direction on its own for this reason.
- **Don't** expect `I18nManager.isRTL` to change on RN 0.83 Android. Native views HIG does not draw keep the host's direction.

Upstream: [react/react-native#53417](https://github.com/react/react-native/pull/53417) (0.82.0) made `I18nUtil.isDevicePreferredLanguageRTL` read `Locale.getAvailableLocales()[0]` instead of the app's locale. The bug is reported in [#54938](https://github.com/react/react-native/issues/54938) and fixed by [#57635](https://github.com/react/react-native/pull/57635), first released in 0.88.0. 0.83.10, 0.84.1, 0.85.3, 0.86.3 and 0.87.1 still have the bug. The native gallery passes `localeDirection(getLocales()[0])`, and its `os-arabic` Android emulator step asserts `rtl` on RN 0.81.5 and 0.83.10 (`evidence/native-sim/issue-86-88-89/`). A system-wide Arabic locale and physical devices are not yet tested (#55).

## Built-in component strings

Issue #62. HIG components render a small amount of their own copy: the Close button on overlays, the Toast Dismiss button, the Button busy suffix, loading and empty states, and the block labels. None of it is hard-coded in `packages/hig/react/src` or `packages/hig/native/src`. Every string comes from a typed `HIGMessages` catalog (`@bloxwap/hig/contracts/messages`). Hosts translate it through `HIGProvider messages`. A few components also take a per-instance prop (`closeLabel`, `cancelLabel`, `dismissLabel`, `busyLabel`).

HIG ships the English (`en-US`) defaults only (`defaultMessages`). It does not ship or guess translations. The host's message catalog owns French, Korean and other copy, under the same rule as the [glossary](https://bloxwap.github.io/hig/docs/guides/foundations/glossary/): an unapproved locale is never filled by guessing.

```tsx
import {HIGProvider} from '@bloxwap/hig/react/provider'; // or '@bloxwap/hig/native/provider'
import type {HIGMessages} from '@bloxwap/hig/contracts/messages';

const fr: Partial<HIGMessages> = {
  close: t('hig.close'),             // from the host catalog, e.g. 'Fermer'
  dismiss: t('hig.dismiss'),
  dismissNotice: (message, dismiss) => `${dismiss} : ${message}`,
  busy: t('hig.busy'),
};

<HIGProvider locale='fr-FR' messages={fr}>…</HIGProvider>
<Dialog closeLabel={t('checkout.back')} …/>   // one instance
<Button busy busyLabel=''>…</Button>           // no busy text in the name; spinner and busy state stay
```

Resolution order, per key: the component prop, then the nearest `HIGProvider messages`, then any enclosing `HIGProvider messages`, then English. A nested provider for density or direction keeps the host's translations. `undefined` keys and values of the wrong type (a string where a function is expected, or the reverse) are ignored, so a partial catalog never blanks a label. `useMessages()` returns the complete resolved catalog; `useHIG().messages` holds only the host overrides. Each English default is also a named export of `@bloxwap/hig/contracts/messages`, and a component falls back per key (`messages.close ?? en.close`), so importing one component bundles only the copy it renders.

Rules:

- **Visible text and accessible names come from the same key.** The Close text is the button content, so it is also the accessible name. A busy Button draws a spinner and a Toast close button draws a symbol; their `busy` and `dismiss` wording lives in the accessible name only. The Toast close name is `dismissNotice(message, dismiss)`. A translation must keep the `dismiss` argument in it. `stale` and `required` are appended to both the visible text and the accessible name.
- **A busy Button keeps its name (#94).** When a native Button has text children and is busy, HIG sets its accessible name, because React Native Android otherwise announces only the busy state. On iOS the name is `{text} · {busy}` (the text alone when `busy` is `''`). On Android the name is `{text}`: Android appends its own localized busy state description, so the suffix would be spoken twice where the host's `busy` matches it (Korean `처리 중`). An explicit `accessibilityLabel` always wins.
- **Slider actions are labeled (#87).** The native Slider's increment and decrement accessibility actions carry `increase` and `decrease`. React Native 0.83 Android otherwise lists them with an empty label.
- **Close means dismissing an overlay.** `close` closes a dialog or sheet. It is not the glossary sense of closing a position (an exit order). Translate it with the platform's dismiss word, never with the trading term for closing a position.
- **Functions receive formatted arguments.** `pageOf` and `progressValue` receive numbers already formatted for the provider locale (Eastern Arabic digits in `ar-EG`). `resultCount` receives the raw count and the locale, so it can pick a plural form with `Intl.PluralRules`. Translations may reorder arguments. Component code never concatenates words.
- **RTL is a direction, not a translation.** Messages render inside the provider's `dir` (web) or `writingDirection` (native). The Unicode bidi algorithm places the ` · ` busy separator and parentheses. Do not add direction marks to messages.
- **Trading words stay with the host.** Default messages contain no glossary term. The TradeEntry block copy (`reviewAssetOrder`, `confirmOrder`, …) is generic order-review copy. The host supplies the asset ticker, which stays untranslated.

| Key | English default | Where | Prop override |
| --- | --- | --- | --- |
| `close` | Close | Dialog, Sheet, Popover (web), Menu and GestureSheet (native) close button | `closeLabel` |
| `cancel` | Cancel | AlertDialog (web) decline button | `cancelLabel` |
| `dismiss` | Dismiss | Toast dismiss button text | `dismissLabel` |
| `dismissNotice` `(message, dismiss)` | {dismiss} {message} | Toast dismiss accessible name; must contain the `dismiss` argument | — |
| `busy` | Working | Button busy text, appended to the accessible name as ` · {busy}` beside the visible spinner; `''` omits it | `busyLabel` |
| `notifications` | Notifications | Toast region name (web) | — |
| `loading` | Loading | Spinner label (web appends `…`) | `label` |
| `loadingContent` | Loading content | Skeleton label | `label` |
| `loadingItems` | Loading items | List loading row | — |
| `loadingChart` | Loading chart… | AltimeterChart and OutcomeChart waiting for data, and PriceChart fallback (web, `@bloxwap/hig/chart`) | — |
| `noItems` | No items | List empty text | `empty` |
| `noRows` | No rows | Table empty text (web) | — |
| `retry` | Retry | List retry button | — |
| `loadMore` | Load more | List load-more button | — |
| `stale` | (stale) | NumberReadout stale marker (visible and accessible) | — |
| `required` | (required) | Field required marker (visible and accessible) | — |
| `breadcrumb` | Breadcrumb | Breadcrumb landmark name (web) | — |
| `pagination` | Pagination | Pagination landmark name (web) | — |
| `previous` | Previous | Pagination previous button | — |
| `next` | Next | Pagination next button | — |
| `pageOf` `(page, total)` | Page {page} of {total} | Pagination position; numbers arrive locale-formatted | — |
| `search` | Search | Search field label | — |
| `searching` | Searching… | Search in-progress status | — |
| `noResults` | No results | Search empty status | — |
| `resultCount` `(count, locale)` | {count} result / {count} results | Search result count (native); use `Intl.PluralRules` for other plural forms | — |
| `back` | Back | BackButton (native) | — |
| `menuDescription` | Available actions | Menu sheet description (native) | — |
| `choose` | Choose | Select trigger before a choice (native) | — |
| `chooseOne` | Choose one option. | Select sheet description (native) | — |
| `inProgress` | In progress | Indeterminate Progress value text (native) | — |
| `progressValue` `(value, max)` | {value} of {max} | Determinate Progress value text (native); numbers arrive locale-formatted | — |
| `copied` | Copied | InstallCommand success status | — |
| `copyFailed` | Copy failed. Select the command and copy manually. | InstallCommand failure status | — |
| `copyInstallCommand` | Copy install command | InstallCommand button | — |
| `reviewAssetOrder` `(asset)` | Review {asset} order | TradeEntry heading | — |
| `amountInAsset` `(asset)` | Amount ({asset}) | TradeEntry amount label | — |
| `availableAmount` `(available)` | Available: {available} | TradeEntry amount description | — |
| `reviewOrder` | Review order | TradeEntry review button | — |
| `confirmOrder` | Confirm order | TradeEntry dialog title and confirm button | — |
| `confirmOrderDescription` `(amount, asset)` | Amount: {amount} {asset}. Verify the host-provided terms before submission. | TradeEntry dialog description | — |
| `orderUnavailable` | Order unavailable | TradeEntry error title (web) | — |
| `statusOnline` | online | StatusIndicator `online` | — |
| `statusOffline` | offline | StatusIndicator `offline` | — |
| `statusStale` | stale | StatusIndicator `stale` | — |
| `increase` | Increase | Slider increment accessibility action label (native; listed by Android accessibility services) | — |
| `decrease` | Decrease | Slider decrement accessibility action label (native) | — |
| `swapFrom` | From | SwapBlock: swap panel source side: card placeholder (with an ellipsis) and picker title | — |
| `swapTo` | To | SwapBlock: swap panel destination side: card placeholder (with an ellipsis) and picker title | — |
| `swapSelectToken` `(side)` | Select {side} token | SwapBlock: accessible name of a swap card's token slot; receives `swapFrom` or `swapTo` | — |
| `swapAmount` `(side)` | {side} amount | SwapBlock: accessible name of a swap card's amount; receives `swapFrom` or `swapTo` | — |
| `swapSwitchDenomination` | Switch between dollars and token units | SwapBlock: accessible name of the conversion capsule that switches an amount between dollars and token units | — |
| `swapFlip` | Swap direction | SwapBlock: accessible name of the button that exchanges the two tokens | — |
| `swapActionSend` | Send | SwapBlock: swap panel action when both sides are the same asset | — |
| `swapActionSwap` | Swap | SwapBlock: swap panel action for different assets on one chain | — |
| `swapActionBridge` | Bridge | SwapBlock: swap panel action for different assets across chains | — |
| `swapChooseToken` | Select a token | SwapBlock: swap panel action text while a side has no token | — |
| `swapChooseDestination` | Pick a destination | SwapBlock: action text while its destination is still to be chosen | — |
| `swapEnterAmount` | Enter an amount | SwapBlock: swap panel action text while the amount is zero | — |
| `swapInsufficient` `(symbol)` | Insufficient {symbol} | SwapBlock: swap panel action text when the amount exceeds the known balance | — |
| `swapSendFromWallet` | Send from your wallet | SwapBlock: swap panel action text in the receive view | — |
| `swapReset` | Reset | SwapBlock: accessible name of the swap panel reset button | — |
| `swapSettings` | Settings | SwapBlock: swap panel settings button and sheet title | — |
| `swapMax` | Max | SwapBlock: capsule that enters the whole balance | — |
| `swapTest` | Test | SwapBlock: capsule that enters a small trial amount | — |
| `swapSlippage` `(percent)` | Slippage {percent} | SwapBlock: slippage capsule on the destination card; receives a percent such as `0.5%` | — |
| `swapSlippageTitle` | Slippage | SwapBlock: slippage setting row, view title and preset group | — |
| `swapSlippageCustom` | Custom slippage (%) | SwapBlock: label of the custom slippage field | — |
| `swapFee` `(amount)` | Fee {amount} | SwapBlock: fee line on the destination card; receives a formatted amount, an ellipsis while loading, or a dash | — |
| `swapFees` | Fees | SwapBlock: fee breakdown setting row and view title | — |
| `swapFeeTotal` | Total | SwapBlock: total row of the fee breakdown | — |
| `swapDenomination` | Show amounts in | SwapBlock: label of the default amount denomination setting | — |
| `swapDollars` | Dollars | SwapBlock: dollar denomination option | — |
| `swapUnits` | Units | SwapBlock: token unit denomination option | — |
| `swapSearchTokens` | Search name or paste address | SwapBlock: token picker search placeholder and accessible name | — |
| `swapChains` | Chains | SwapBlock: accessible name of the token picker chain filter | — |
| `swapAllChains` | All | SwapBlock: chain filter option that clears the filter | — |
| `swapHot` | Hot | SwapBlock: token picker section of host-ranked tokens | — |
| `swapAllTokens` | All tokens | SwapBlock: token picker section after the hot tokens | — |
| `swapNoTokens` | No tokens found | SwapBlock: token picker empty state | — |
| `swapSelected` | Selected | SwapBlock: marks the token picker row that is already selected | — |
| `swapConnectWallet` | Connect wallet | SwapBlock: token picker button that asks the host to connect a wallet | — |
| `swapDisconnect` | Disconnect wallet | SwapBlock: accessible name of the token picker disconnect button | — |
| `swapGenerateAddress` | Generate address | FromPickerBlock and SwapBlock: switch that asks for a deposit address in place of a connected wallet | — |
| `swapRecipient` | Recipient address | SwapBlock: recipient address field placeholder and accessible name | — |
| `swapScan` | Scan QR code | SwapBlock: accessible name of the recipient QR scan button | — |
| `copyAddress` | Copy address | WalletAddress and the SwapBlock receive view: accessible name of an address that copies on press; the address follows it | — |
| `addressCopied` | Address copied | WalletAddress and the SwapBlock receive view: notice after the address is copied | — |
| `tapToCopy` | Tap to copy | WalletAddress: visible hint under an address that copies on press | — |
| `qrCode` | QR code | WalletAddress and QRCode: accessible name of the QR code | — |
| `swapControlKey` | Ctrl | SwapBlock: control key legend in the shortcut hint on non-Apple keyboards (`Ctrl K`); Apple keyboards show ⌘ | — |
| `swapKeypad` | Keypad | SwapBlock: accessible name of the swap panel keypad | — |
| `swapDelete` | Delete | SwapBlock: accessible name of the keypad delete key | — |
| `account` | Account | AccountBlock: default heading | — |
| `deposit` | Deposit | AccountBlock: default label of the deposit action | — |
| `accountBalance` | Total balance | AccountBlock: accessible label of the total balance | — |
| `profile` | Profile | ProfileBlock screen heading | — |
| `showAddress` | Show account address | AccountBlock: accessible name of the header button that shows the account address | — |
| `editName` | Edit name | ProfileBlock: accessible name of the control that edits the profile name | — |
| `changeProfilePicture` | Change profile picture | ProfileBlock: accessible name of the avatar button when the host gives neither `avatarLabel` nor `name` | — |
| `language` | Language | LanguageBlock: default heading | — |
| `searchLanguages` | Search languages | LanguageBlock: search placeholder and accessible name | — |
| `receive` | Receive | TokenActionBlock: built-in label of the `receive` action | — |
| `stake` | Stake | TokenActionBlock: built-in label of the `stake` action | — |
| `unstake` | Unstake | TokenActionBlock: built-in label of the `unstake` action | — |
| `clearSearch` | Clear search | SearchInput: accessible name of the clear button when the host gives no `clearLabel` | — |
| `assets` | Assets | AssetsBlock: the default heading | — |
| `searchMarkets` | Search markets | AssetsBlock: search placeholder (with a trailing ellipsis) and accessible name | — |
| `marketCategories` | Market categories | AssetsBlock: accessible name of the category filter | — |
| `assetsView` | View | AssetsBlock: accessible name of the All / Positions / Trend control | — |
| `assetsAll` | All | AssetsBlock: the unfiltered category capsule and view | — |
| `assetsPositions` | Positions | AssetsBlock: the view of markets with an open position | — |
| `assetsTrend` | Trend | AssetsBlock: the view of markets with a signal | — |
| `signalWatch` | Watch | AssetsBlock: a row's watch signal, read after the market | — |
| `signalUp` | Rising | AssetsBlock: a row's upward signal, read after the market | — |
| `signalDown` | Falling | AssetsBlock: a row's downward signal, read after the market | — |
| `signalExit` | Exit signal | SignalBlock: the yellow X shown for one active long signal | — |
| `noPositions` | No open positions | AssetsBlock: empty Positions view | — |
| `noTrend` | No trending markets | AssetsBlock: empty Trend view | — |
| `opensIn` | Opens in | AssetsBlock: before the countdown to when a closed legacy market opens | — |
| `confirmSend` | Confirm Send | ConfirmBlock: the default heading and confirming action | — |
| `sendTo` | To | ConfirmBlock: label of the destination address row | — |
| `sendNetwork` | Network | ConfirmBlock: label of the network row | — |
| `sendWarningTitle` | Double-check the address. | ConfirmBlock: heading of the warning above the actions | — |
| `sendWarning` `(symbol, network)` | {symbol} moves to this address on {network} instantly — there's no clawback if the address is wrong. | ConfirmBlock: body of the warning | `warning` |
| `scrollToBottom` | Scroll to bottom | LiveStreamChatBlock: the button under the log while the reader has scrolled back from the newest line | — |

`bun run lint` runs `scripts/check-built-in-strings.mjs`, and so does `tests/built-in-strings.test.ts`. The check fails when a component under `packages/hig/{react,chart,native}/src` adds a user-visible or accessible literal. That covers JSX text, a visible or accessibility attribute (`aria-label`, `accessibilityLabel`, `title`, `label`, `description`, …), a label-like default prop and a `set…()` status string. To add copy, add a key to `HIGMessages`, read it with `useMessages()`, and add a row to the table above. The test checks that every key is in this table with its English default.

## Validation

See `tests/tokens.test.ts`, `tests/data.dom.test.tsx`, `tests/glossary.test.ts`, `tests/built-in-strings.test.ts`, `tests/messages.dom.test.tsx`, `tests/native/messages.test.cjs`, `docs/foundations/localization.json` and the data chapter. Cite the [installed HIG version](https://bloxwap.github.io/hig/docs/guides/installation/#stable-citations-and-upgrades) and this chapter’s anchor.

The native Button shows a leading spinner while busy and draws no busy text. On iOS its accessible name remains `Action · Working`. Android speaks the action name and its localized busy state once.
