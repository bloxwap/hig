export type TradeHistoryCoachingKind = 'what-if' | 'advice';

/** The host supplies the note and both localized headings, including any punctuation.
 * A disclaimer key must be paired with the host's resolver. Only resolved copy is displayed.
 */
export type TradeHistoryCoaching = {
 kind: TradeHistoryCoachingKind;
 text: string;
 headings: Record<TradeHistoryCoachingKind, string>;
} & (
 | {disclaimerKey: string; resolveDisclaimer: (key: string) => string}
 | {disclaimerKey?: never; resolveDisclaimer?: never}
);

export function tradeHistoryCoachingCopy(coaching: TradeHistoryCoaching) {
 return {
  heading: coaching.headings[coaching.kind],
  text: coaching.text,
  disclaimer: coaching.resolveDisclaimer?.(coaching.disclaimerKey),
 };
}
